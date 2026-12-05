/**
 * Liquid 3D on the graphics card: the same position based fluids solver as sim.ts (`LiquidWorld.substep`), as WGSL compute kernels.
 *
 * One substep (each line is one or a few dispatches, all on f32 storage buffers):
 *   predict      gravity + drag move every particle to a guess, clamp to the container, hash it into a cell and count the cell (atomics)
 *   scan         exclusive prefix sum of the cell counts (block scan, scan of the block sums, add back)
 *   scatter      every particle takes a slot in its cell (atomic cursor, so the order inside a cell is random) ...
 *   sort cells   ... which a pass with one thread per cell fixes by sorting each cell's slice by particle index: the neighbour order,
 *                and so every sum below, is the same on every run (scrubbing and the cache rely on that)
 *   neighbours   per particle, the (at most 44) particles within the kernel radius, scanning the 27 cells in the CPU's order
 *   3 x          lambda (density constraint, with cohesion for under-dense particles), delta p, apply (0.7 damping, 0.4 d cap, clamp)
 *   velocity     from the motion (capped), XSPH smoothing of it (normalised), then the guesses become the positions
 *
 * Differences to the CPU solver: float32 maths on the card (not float64), so numbers differ in the last digits and the two do not
 * match bit for bit; hash cells that collide are scanned like the CPU does (a neighbour can be seen twice in rare cases there too).
 *
 * TIME. Frames come from `LiquidGpuRun`: a window of the latest frames is kept as positions, and every N frames a checkpoint of the
 * whole state (positions, velocities, emitter) is kept in memory. A frame that left the window is rebuilt from the nearest earlier
 * checkpoint by simulating forward again (deterministic, so the same numbers), instead of storing every frame like the CPU run.
 */
import { MAX_FRAMES, MAXN, VMAX, hash, type LiquidRunLike, type LiquidSpec } from './sim';

/** What the solver needs of the app's GPU class (the node's `ctx.gpu` has all of it). */
export interface LiquidGpu {
  readonly device: GPUDevice;
  createBuffer(desc: GPUBufferDescriptor, category?: string): GPUBuffer;
  destroyBuffer(buffer: GPUBuffer): void;
  computePipeline(label: string, code: string, entryPoint?: string): GPUComputePipeline;
}

/** Set when a graphics card run could not be made (the node's summary line then says the processor is used). */
export const liquidGpuStatus = { unavailable: false };

/** Particles above which the graphics card path is needed (the processor path quietly uses this many instead). */
export const CPU_MAX_PARTICLES = 8000;

const WG = 64;
const BLOCK = 1024; // cells per scan block (64 threads x 16 cells)
const U_FLOATS = 24;

/** Hash grid size: a power of two of at least 2 x the particle count (and 8192), so cells stay small. */
export const gridFor = (count: number): number => {
  let g = 1 << 13;
  while (g < 2 * count && g < 1 << 24) g *= 2;
  return g;
};

/** Whether the card can hold a run of this many particles (buffer limits). */
export function canRunLiquidOnGpu(gpu: Pick<LiquidGpu, 'device'> | null | undefined, count: number): boolean {
  if (!gpu?.device) return false;
  const lim = gpu.device.limits;
  const n = Math.max(64, Math.round(count));
  if (!(n <= 4e6)) return false;
  const biggest = n * MAXN * 4;
  const grid = gridFor(n) * 4;
  return biggest <= lim.maxStorageBufferBindingSize && biggest <= lim.maxBufferSize && grid <= lim.maxStorageBufferBindingSize && lim.maxStorageBuffersPerShaderStage >= 6 && lim.maxComputeInvocationsPerWorkgroup >= WG;
}

/* ---- WGSL ---------------------------------------------------------------------------------------------------------------- */

const DECL: Record<string, string> = {
  u: `struct U { n: f32, mask: f32, h: f32, h2: f32, c6: f32, cs: f32, rho0: f32, coh: f32,
  eps: f32, dt: f32, damp: f32, g: f32, cap: f32, xc: f32, invh: f32, vmax: f32,
  lox: f32, loy: f32, loz: f32, invdt: f32, hix: f32, hiy: f32, hiz: f32, grid: f32 };
@group(0) @binding(0) var<uniform> u: U;`,
  pos: '@group(0) @binding(1) var<storage, read_write> pos: array<vec4f>;',
  pp: '@group(0) @binding(2) var<storage, read_write> pp: array<vec4f>;',
  vel: '@group(0) @binding(3) var<storage, read_write> vel: array<vec4f>;',
  dlt: '@group(0) @binding(4) var<storage, read_write> dlt: array<vec4f>;',
  lam: '@group(0) @binding(5) var<storage, read_write> lam: array<f32>;',
  cell: '@group(0) @binding(6) var<storage, read_write> cell: array<u32>;',
  cnt: '@group(0) @binding(7) var<storage, read_write> cnt: array<atomic<u32>>;',
  start: '@group(0) @binding(8) var<storage, read_write> start: array<u32>;',
  sorted: '@group(0) @binding(9) var<storage, read_write> sorted: array<u32>;',
  nl: '@group(0) @binding(10) var<storage, read_write> nl: array<u32>;',
  nc: '@group(0) @binding(11) var<storage, read_write> nc: array<u32>;',
  blk: '@group(0) @binding(12) var<storage, read_write> blk: array<u32>;',
};
const BIND: Record<string, number> = { u: 0, pos: 1, pp: 2, vel: 3, dlt: 4, lam: 5, cell: 6, cnt: 7, start: 8, sorted: 9, nl: 10, nc: 11, blk: 12 };

const COMMON = /* wgsl */ `
const MAXN: u32 = ${MAXN}u;
fn clampP(p: vec3f) -> vec3f { return min(max(p, vec3f(u.lox, u.loy, u.loz)), vec3f(u.hix, u.hiy, u.hiz)); }
fn cellHash(c: vec3i) -> u32 {
  let a = bitcast<u32>(c.x) * 73856093u;
  let b = bitcast<u32>(c.y) * 19349663u;
  let d = bitcast<u32>(c.z) * 83492791u;
  return (a ^ b ^ d) & u32(u.mask);
}
fn cellOf(p: vec3f) -> vec3i { return vec3i(floor(p * u.invh)); }
`;

interface KernelDef {
  needs: string[];
  body: string;
}

const KERNELS: Record<string, KernelDef> = {
  predict: {
    needs: ['u', 'pos', 'pp', 'vel', 'cell', 'cnt'],
    body: `
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  if (i >= u32(u.n)) { return; }
  var v = vel[i].xyz;
  v.y -= u.g * u.dt;
  v *= u.damp;
  vel[i] = vec4f(v, 0.0);
  let p = clampP(pos[i].xyz + v * u.dt);
  pp[i] = vec4f(p, 0.0);
  let c = cellHash(cellOf(p));
  cell[i] = c;
  atomicAdd(&cnt[c], 1u);
}`,
  },
  // exclusive scan of 1024 cells per workgroup; the counts are zeroed afterwards (they become the scatter cursors, and are cleared again after the scatter)
  scanA: {
    needs: ['cnt', 'start', 'blk'],
    body: `
var<workgroup> ws: array<u32, ${WG}>;
@compute @workgroup_size(${WG}) fn main(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_id) l: vec3u) {
  let base = w.x * ${BLOCK}u + l.x * 16u;
  var s = 0u;
  for (var k = 0u; k < 16u; k++) { s += atomicLoad(&cnt[base + k]); }
  ws[l.x] = s;
  workgroupBarrier();
  for (var o = 1u; o < ${WG}u; o = o << 1u) {
    var t = 0u;
    if (l.x >= o) { t = ws[l.x - o]; }
    workgroupBarrier();
    ws[l.x] += t;
    workgroupBarrier();
  }
  var off = ws[l.x] - s;
  for (var k = 0u; k < 16u; k++) {
    let c = atomicLoad(&cnt[base + k]);
    start[base + k] = off;
    off += c;
    atomicStore(&cnt[base + k], 0u);
  }
  if (l.x == ${WG - 1}u) { blk[w.x] = ws[${WG - 1}]; }
}`,
  },
  scanB: {
    needs: ['u', 'start', 'blk'],
    body: `
@compute @workgroup_size(1) fn main() {
  var s = 0u;
  let nb = u32(u.grid) / ${BLOCK}u;
  for (var b = 0u; b < nb; b++) { let t = blk[b]; blk[b] = s; s += t; }
  start[u32(u.grid)] = s;
}`,
  },
  scanC: {
    needs: ['u', 'start', 'blk'],
    body: `
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) g: vec3u) {
  let c = g.x;
  if (c >= u32(u.grid)) { return; }
  start[c] += blk[c / ${BLOCK}u];
}`,
  },
  scatter: {
    needs: ['u', 'cell', 'cnt', 'start', 'sorted'],
    body: `
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  if (i >= u32(u.n)) { return; }
  let c = cell[i];
  let slot = start[c] + atomicAdd(&cnt[c], 1u);
  sorted[slot] = i;
}`,
  },
  // the scatter cursors are counts again: back to zero for the next substep's counting
  clearCnt: {
    needs: ['u', 'cnt'],
    body: `
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= u32(u.grid)) { return; }
  atomicStore(&cnt[g.x], 0u);
}`,
  },
  // one thread per cell: insertion sort of the cell's slice by particle index (cells are small), so the order is the same every run
  sortCells: {
    needs: ['u', 'start', 'sorted'],
    body: `
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) g: vec3u) {
  let c = g.x;
  if (c >= u32(u.grid)) { return; }
  let s = start[c];
  let e = start[c + 1u];
  for (var a = s + 1u; a < e; a++) {
    let v = sorted[a];
    var b = a;
    loop {
      if (b <= s) { break; }
      let pv = sorted[b - 1u];
      if (pv <= v) { break; }
      sorted[b] = pv;
      b--;
    }
    sorted[b] = v;
  }
}`,
  },
  nbrs: {
    needs: ['u', 'pp', 'start', 'sorted', 'nl', 'nc'],
    body: `
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  if (i >= u32(u.n)) { return; }
  let p = pp[i].xyz;
  let c0 = cellOf(p);
  var count = 0u;
  let base = i * MAXN;
  for (var a = -1; a <= 1; a++) {
    for (var b = -1; b <= 1; b++) {
      for (var c = -1; c <= 1; c++) {
        if (count >= MAXN) { break; }
        let k = cellHash(c0 + vec3i(a, b, c));
        let e = start[k + 1u];
        for (var q = start[k]; q < e; q++) {
          let j = sorted[q];
          if (j == i) { continue; }
          let d = p - pp[j].xyz;
          if (dot(d, d) < u.h2 && count < MAXN) { nl[base + count] = j; count++; }
        }
      }
    }
  }
  nc[i] = count;
}`,
  },
  lambda: {
    needs: ['u', 'pp', 'lam', 'nl', 'nc'],
    body: `
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  if (i >= u32(u.n)) { return; }
  let p = pp[i].xyz;
  let h = u.h;
  var rho = u.c6 * u.h2 * u.h2 * u.h2;
  var gr = vec3f(0.0);
  var gsum = 0.0;
  let base = i * MAXN;
  for (var q = 0u; q < nc[i]; q++) {
    let j = nl[base + q];
    let r = p - pp[j].xyz;
    let r2 = dot(r, r);
    if (r2 >= u.h2) { continue; }
    let t = u.h2 - r2;
    rho += u.c6 * t * t * t;
    let rl = sqrt(r2) + 1e-9;
    let k = (-u.cs * (h - rl) * (h - rl)) / (rl * u.rho0);
    let a = k * r;
    gr += a;
    gsum += dot(a, a);
  }
  var C = rho / u.rho0 - 1.0;
  if (C < 0.0) { C *= u.coh; }
  lam[i] = -C / (gsum + dot(gr, gr) + u.eps);
}`,
  },
  delta: {
    needs: ['u', 'pp', 'dlt', 'lam', 'nl', 'nc'],
    body: `
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  if (i >= u32(u.n)) { return; }
  let p = pp[i].xyz;
  let h = u.h;
  let li = lam[i];
  var s = vec3f(0.0);
  let base = i * MAXN;
  for (var q = 0u; q < nc[i]; q++) {
    let j = nl[base + q];
    let r = p - pp[j].xyz;
    let r2 = dot(r, r);
    if (r2 >= u.h2) { continue; }
    let rl = sqrt(r2) + 1e-9;
    let k = ((li + lam[j]) * -u.cs * (h - rl) * (h - rl)) / (rl * u.rho0);
    s += k * r;
  }
  dlt[i] = vec4f(s, 0.0);
}`,
  },
  apply: {
    needs: ['u', 'pp', 'dlt'],
    body: `
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  if (i >= u32(u.n)) { return; }
  var e = dlt[i].xyz * 0.7;
  let l = length(e);
  if (l > u.cap) { e *= u.cap / l; }
  pp[i] = vec4f(clampP(pp[i].xyz + e), 0.0);
}`,
  },
  velocity: {
    needs: ['u', 'pos', 'pp', 'vel'],
    body: `
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  if (i >= u32(u.n)) { return; }
  var v = (pp[i].xyz - pos[i].xyz) * u.invdt;
  let sp2 = dot(v, v);
  if (sp2 > u.vmax * u.vmax) { v *= u.vmax / sqrt(sp2); }
  vel[i] = vec4f(v, 0.0);
}`,
  },
  xsph: {
    needs: ['u', 'pp', 'vel', 'dlt', 'nl', 'nc'],
    body: `
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  if (i >= u32(u.n)) { return; }
  let p = pp[i].xyz;
  let vi = vel[i].xyz;
  var s = vec3f(0.0);
  var w = 0.0;
  let base = i * MAXN;
  for (var q = 0u; q < nc[i]; q++) {
    let j = nl[base + q];
    let r = p - pp[j].xyz;
    let r2 = dot(r, r);
    if (r2 >= u.h2) { continue; }
    let t = u.h2 - r2;
    let k = t * t * t;
    s += (vel[j].xyz - vi) * k;
    w += k;
  }
  var f = 0.0;
  if (w > 0.0) { f = u.xc / (w + u.h2 * u.h2 * u.h2); }
  dlt[i] = vec4f(s * f, 0.0);
}`,
  },
  finish: {
    needs: ['u', 'pos', 'pp', 'vel', 'dlt'],
    body: `
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  if (i >= u32(u.n)) { return; }
  vel[i] = vec4f(vel[i].xyz + dlt[i].xyz, 0.0);
  pos[i] = pp[i];
}`,
  },
};

type KernelName = keyof typeof KERNELS;
const kernelCode = (k: KernelName) => KERNELS[k].needs.map((n) => DECL[n]).join('\n') + (KERNELS[k].needs.includes('u') ? COMMON : '') + KERNELS[k].body;

/* ---- the world ------------------------------------------------------------------------------------------------------------ */

/** The whole state of the liquid after some frame: what a checkpoint holds. Positions and velocities x y z interleaved per particle. */
export interface LiquidGpuState {
  na: number;
  emitAcc: number;
  emitted: number;
  steps: number;
  /** pos x y z, vel x y z for each particle */
  data: Float32Array;
}

export class LiquidGpuWorld {
  readonly cap: number;
  na = 0;
  readonly d: number;
  readonly h: number;
  steps = 0;
  readonly grid: number;
  /** frames per readback batch */
  readonly batch: number;
  private readonly substeps: number;
  private readonly dt: number;
  private readonly rho0: number;
  private readonly c6: number;
  private readonly cs: number;
  private lo: [number, number, number] = [-1e4, -1e4, -1e4];
  private hi: [number, number, number] = [1e4, 1e4, 1e4];
  private emitAcc = 0;
  private emitted = 0;
  private stream: [number, number][] = [];
  private readonly streamSpeed = 2.6;
  private readonly bufs: Record<string, GPUBuffer> = {};
  private readonly all: GPUBuffer[] = [];
  private readonly pipes = new Map<string, GPUComputePipeline>();
  private readonly groups = new Map<string, GPUBindGroup>();
  private stage: GPUBuffer | null = null;
  private readonly uni = new Float32Array(U_FLOATS);
  private readonly device: GPUDevice;
  // particles waiting to be written into the card's buffers (emission and the seed)
  private pendPos: number[] = [];
  private pendVel: number[] = [];
  private pendFrom = 0;
  /** The seed's positions (frame 0), x y z interleaved. */
  seedPositions = new Float32Array(0);
  private seedState: LiquidGpuState | null = null;

  constructor(
    readonly spec: LiquidSpec,
    private readonly gpu: LiquidGpu,
  ) {
    this.device = gpu.device;
    const n = Math.max(64, Math.round(spec.count));
    this.cap = n;
    this.d = Math.cbrt(Math.max(1e-6, spec.volume) / n);
    this.h = this.d * 1.9;
    this.grid = gridFor(n);
    this.c6 = 315 / (64 * Math.PI * Math.pow(this.h, 9));
    this.cs = 45 / (Math.PI * Math.pow(this.h, 6));
    let rho = 0;
    const m = Math.ceil(this.h / this.d) + 1;
    for (let i = -m; i <= m; i++) for (let j = -m; j <= m; j++) for (let k = -m; k <= m; k++) rho += this.W((i * i + j * j + k * k) * this.d * this.d);
    this.rho0 = rho;
    this.substeps = Math.max(1, Math.min(3, Math.round(60 / Math.max(1, spec.fps))));
    this.dt = 1 / Math.max(1, spec.fps) / this.substeps;
    this.batch = Math.max(1, Math.min(16, Math.floor(24e6 / (n * 16))));
    const f = spec.floor;
    const margin = this.d * 0.75;
    if (spec.container === 'box') {
      this.lo = [-spec.boxW / 2 + margin, f + margin, -spec.boxD / 2 + margin];
      this.hi = [spec.boxW / 2 - margin, 1e4, spec.boxD / 2 - margin];
    } else if (spec.container === 'open') {
      this.lo = [-60, f + margin, -60];
      this.hi = [60, 1e4, 60];
    }
    const st = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    const mk = (name: string, bytes: number, usage = st) => {
      const b = this.gpu.createBuffer({ label: `liquid-gpu ${name}`, size: Math.max(16, bytes), usage }, 'liquid-buffer');
      this.bufs[name] = b;
      this.all.push(b);
    };
    mk('u', U_FLOATS * 4, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    for (const k of ['pos', 'pp', 'vel', 'dlt']) mk(k, n * 16);
    mk('lam', n * 4);
    mk('cell', n * 4);
    mk('cnt', this.grid * 4);
    mk('start', (this.grid + 1) * 4);
    mk('sorted', n * 4);
    mk('nl', n * MAXN * 4);
    mk('nc', n * 4);
    mk('blk', (this.grid / BLOCK) * 4);
    this.seed();
    this.flush();
    const seed = new Float32Array(this.na * 3);
    const sd = new Float32Array(this.na * 6);
    this.seedPositions = seed;
    // the flushed pending data is gone: rebuild the seed copy from what `seed()` recorded
    this.seedState = { na: this.na, emitAcc: 0, emitted: 0, steps: 0, data: sd };
    this.fillSeed(seed, sd);
  }

  private seedLog: number[] = [];
  private fillSeed(pos: Float32Array, data: Float32Array): void {
    for (let i = 0; i < this.na; i++) {
      for (let c = 0; c < 3; c++) {
        pos[i * 3 + c] = this.seedLog[i * 3 + c];
        data[i * 6 + c] = this.seedLog[i * 3 + c];
      }
    }
    this.seedLog = [];
  }

  private W(r2: number): number {
    const t = this.h * this.h - r2;
    return t > 0 ? this.c6 * t * t * t : 0;
  }

  private add(x: number, y: number, z: number, vx: number, vy: number, vz: number): boolean {
    const i = this.na;
    if (i >= this.cap) return false;
    const j = 0.04 * this.d;
    const px = x + (hash(i * 3 + 1) - 0.5) * j;
    const py = y + (hash(i * 3 + 2) - 0.5) * j;
    const pz = z + (hash(i * 3 + 3) - 0.5) * j;
    if (this.seeding) this.seedLog.push(px, py, pz);
    this.pendPos.push(px, py, pz, 0);
    this.pendVel.push(vx, vy, vz, 0);
    this.na++;
    return true;
  }
  private seeding = true;

  /** Same starting states as `LiquidWorld.seed`. */
  private seed(): void {
    const s = this.spec;
    const d = this.d;
    const fl = s.container === 'none' ? s.floor : this.lo[1];
    if (s.start === 'pour') {
      const rs = 0.28;
      const m = Math.ceil(rs / d);
      for (let i = -m; i <= m; i++) for (let j = -m; j <= m; j++) if (i * i + j * j <= (rs / d) * (rs / d)) this.stream.push([i * d, j * d]);
      return;
    }
    if (s.start === 'drop') {
      const r = Math.cbrt((3 * s.volume) / (4 * Math.PI));
      const cy = s.floor + Math.max(s.height, r + 0.2);
      const m = Math.ceil(r / d);
      for (let k = -m; k <= m; k++) for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) {
        const dx = i * d;
        const dy = k * d;
        const dz = j * d;
        if (dx * dx + dy * dy + dz * dz <= r * r && !this.add(s.pour[0] + dx, cy + dy, s.pour[1] + dz, 0, 0, 0)) return;
      }
      return;
    }
    const depth = s.container === 'box' ? s.boxD - 1.5 * d : 2;
    const hgt = Math.max(0.3, Math.min(1.5, Math.cbrt(s.volume)));
    const w = s.volume / (depth * hgt);
    const x0 = (s.container === 'box' ? -s.boxW / 2 + 0.75 * d : -1) + d * 0.5;
    const nx = Math.max(1, Math.round(w / d));
    const nz = Math.max(1, Math.round(depth / d));
    const ny = Math.max(1, Math.round(hgt / d));
    for (let k = 0; k < ny; k++) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      if (!this.add(x0 + i * d, fl + d * 0.25 + k * d, -depth / 2 + d * 0.5 + j * d, 0, 0, 0)) return;
    }
  }

  /** New layers of the stream arrive as the nozzle's flow requires (the CPU's `emit`). */
  private emit(dt: number): void {
    if (this.spec.start !== 'pour' || this.na >= this.cap) return;
    const sp = this.streamSpeed;
    this.emitAcc += sp * dt;
    const y0 = this.spec.floor + this.spec.height;
    while (this.emitAcc >= this.d && this.na < this.cap) {
      this.emitAcc -= this.d;
      const yy = y0 + this.emitAcc;
      for (const [ox, oz] of this.stream) if (!this.add(this.spec.pour[0] + ox, yy, this.spec.pour[1] + oz, 0, -sp, 0)) break;
      this.emitted++;
    }
  }

  /** Write the particles added since the last flush into the card's buffers (one contiguous range). */
  private flush(): void {
    const k = this.pendPos.length / 4;
    if (k > 0) {
      this.device.queue.writeBuffer(this.bufs.pos, this.pendFrom * 16, new Float32Array(this.pendPos));
      this.device.queue.writeBuffer(this.bufs.vel, this.pendFrom * 16, new Float32Array(this.pendVel));
    }
    this.pendPos = [];
    this.pendVel = [];
    this.pendFrom = this.na;
    this.seeding = false;
  }

  private pipe(k: KernelName): GPUComputePipeline {
    let p = this.pipes.get(k);
    if (!p) this.pipes.set(k, (p = this.gpu.computePipeline(`liquid-gpu-${k}`, kernelCode(k))));
    return p;
  }

  private group(k: KernelName): GPUBindGroup {
    let g = this.groups.get(k);
    if (!g) {
      g = this.device.createBindGroup({
        label: `liquid-gpu ${k}`,
        layout: this.pipe(k).getBindGroupLayout(0),
        entries: KERNELS[k].needs.map((n) => ({ binding: BIND[n], resource: { buffer: this.bufs[n] } })),
      });
      this.groups.set(k, g);
    }
    return g;
  }

  private writeUniform(n: number): void {
    const { spec, uni } = this;
    const visc = spec.viscosity;
    const h = this.h;
    uni.set([n, this.grid - 1, h, h * h, this.c6, this.cs, this.rho0, Math.min(0.3, spec.cohesion * 0.3)], 0);
    uni.set([0.08 / (h * h), this.dt, Math.exp(-(0.05 + 3 * visc * visc) * this.dt), spec.gravity, 0.4 * this.d, 0.015 + 0.85 * visc, 1 / h, VMAX], 8);
    uni.set([this.lo[0], this.lo[1], this.lo[2], 1 / this.dt, this.hi[0], this.hi[1], this.hi[2], this.grid], 16);
    this.device.queue.writeBuffer(this.bufs.u, 0, uni);
  }

  private substep(): void {
    this.emit(this.dt);
    this.flush();
    const n = this.na;
    if (n === 0) return;
    this.writeUniform(n);
    const enc = this.device.createCommandEncoder({ label: 'liquid-gpu substep' });
    const pass = enc.beginComputePass({ label: 'liquid-gpu' });
    const nWg = Math.ceil(n / WG);
    const cWg = Math.ceil(this.grid / WG);
    const run = (k: KernelName, groups: number) => {
      pass.setPipeline(this.pipe(k));
      pass.setBindGroup(0, this.group(k));
      pass.dispatchWorkgroups(groups);
    };
    run('predict', nWg);
    run('scanA', this.grid / BLOCK);
    run('scanB', 1);
    run('scanC', cWg);
    run('scatter', nWg);
    run('clearCnt', cWg);
    run('sortCells', cWg);
    run('nbrs', nWg);
    for (let it = 0; it < 3; it++) {
      run('lambda', nWg);
      run('delta', nWg);
      run('apply', nWg);
    }
    run('velocity', nWg);
    run('xsph', nWg);
    run('finish', nWg);
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  /** One project frame (the work is queued on the card; nothing is read back). */
  step(): void {
    for (let s = 0; s < this.substeps; s++) this.substep();
    this.steps++;
  }

  private stageBuffer(): GPUBuffer {
    return (this.stage ??= this.gpu.createBuffer({ label: 'liquid-gpu readback', size: Math.max(this.batch * this.cap * 16, this.cap * 32, 16), usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }, 'readback-buffer'));
  }

  /** Step `count` (at most `batch`) frames and return the positions after each of them (x y z interleaved), with a single readback. */
  async stepFrames(count: number): Promise<Float32Array[]> {
    const k = Math.max(1, Math.min(this.batch, count));
    const stage = this.stageBuffer();
    const counts: number[] = [];
    for (let f = 0; f < k; f++) {
      this.step();
      const enc = this.device.createCommandEncoder({ label: 'liquid-gpu copy' });
      if (this.na > 0) enc.copyBufferToBuffer(this.bufs.pos, 0, stage, f * this.cap * 16, this.na * 16);
      this.device.queue.submit([enc.finish()]);
      counts.push(this.na);
    }
    const bytes = Math.max(16, (k - 1) * this.cap * 16 + counts[k - 1] * 16);
    await stage.mapAsync(GPUMapMode.READ, 0, bytes);
    const mapped = new Float32Array(stage.getMappedRange(0, bytes));
    const out = counts.map((na, f) => {
      const o = new Float32Array(na * 3);
      const base = f * this.cap * 4;
      for (let i = 0; i < na; i++) {
        o[i * 3] = mapped[base + i * 4];
        o[i * 3 + 1] = mapped[base + i * 4 + 1];
        o[i * 3 + 2] = mapped[base + i * 4 + 2];
      }
      return o;
    });
    stage.unmap();
    return out;
  }

  /** Positions of the active particles now, x y z interleaved. */
  async snapshot(): Promise<Float32Array> {
    this.flush();
    const stage = this.stageBuffer();
    if (this.na === 0) return new Float32Array(0);
    const enc = this.device.createCommandEncoder();
    enc.copyBufferToBuffer(this.bufs.pos, 0, stage, 0, this.na * 16);
    this.device.queue.submit([enc.finish()]);
    await stage.mapAsync(GPUMapMode.READ, 0, this.na * 16);
    const m = new Float32Array(stage.getMappedRange(0, this.na * 16));
    const o = new Float32Array(this.na * 3);
    for (let i = 0; i < this.na; i++) {
      o[i * 3] = m[i * 4];
      o[i * 3 + 1] = m[i * 4 + 1];
      o[i * 3 + 2] = m[i * 4 + 2];
    }
    stage.unmap();
    return o;
  }

  /** The state of frame 0 (the seed), for the first checkpoint. */
  initialState(): LiquidGpuState {
    return this.seedState!;
  }

  /** Copy the whole state out (a checkpoint). */
  async readState(): Promise<LiquidGpuState> {
    const stage = this.stageBuffer();
    const na = this.na;
    const data = new Float32Array(na * 6);
    if (na > 0) {
      const enc = this.device.createCommandEncoder();
      enc.copyBufferToBuffer(this.bufs.pos, 0, stage, 0, na * 16);
      enc.copyBufferToBuffer(this.bufs.vel, 0, stage, na * 16, na * 16);
      this.device.queue.submit([enc.finish()]);
      await stage.mapAsync(GPUMapMode.READ, 0, na * 32);
      const m = new Float32Array(stage.getMappedRange(0, na * 32));
      for (let i = 0; i < na; i++) {
        for (let c = 0; c < 3; c++) {
          data[i * 6 + c] = m[i * 4 + c];
          data[i * 6 + 3 + c] = m[na * 4 + i * 4 + c];
        }
      }
      stage.unmap();
    }
    return { na, emitAcc: this.emitAcc, emitted: this.emitted, steps: this.steps, data };
  }

  /** Go back to a checkpoint: the next `step` continues exactly as it did the first time. */
  restore(s: LiquidGpuState): void {
    const pos = new Float32Array(s.na * 4);
    const vel = new Float32Array(s.na * 4);
    for (let i = 0; i < s.na; i++) {
      for (let c = 0; c < 3; c++) {
        pos[i * 4 + c] = s.data[i * 6 + c];
        vel[i * 4 + c] = s.data[i * 6 + 3 + c];
      }
    }
    if (s.na > 0) {
      this.device.queue.writeBuffer(this.bufs.pos, 0, pos);
      this.device.queue.writeBuffer(this.bufs.vel, 0, vel);
    }
    this.na = s.na;
    this.emitAcc = s.emitAcc;
    this.emitted = s.emitted;
    this.steps = s.steps;
    this.pendPos = [];
    this.pendVel = [];
    this.pendFrom = s.na;
  }

  bounds(): { lo: [number, number, number]; hi: [number, number, number] } {
    return { lo: this.lo, hi: this.hi };
  }

  dispose(): void {
    for (const b of this.all) this.gpu.destroyBuffer(b);
    if (this.stage) this.gpu.destroyBuffer(this.stage);
    this.all.length = 0;
    this.stage = null;
    this.groups.clear();
  }
}

/* ---- the run: a window of frames + checkpoints ------------------------------------------------------------------------------ */

const WINDOW_BYTES = 48e6;
const CHECKPOINT_BYTES = 200e6;
/** A checkpoint every this many frames (doubles when the checkpoints would use too much memory). */
const CHECKPOINT_EVERY = 30;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class LiquidGpuRun implements LiquidRunLike {
  private world: LiquidGpuWorld;
  private readonly frames = new Map<number, Float32Array>();
  private readonly checkpoints = new Map<number, LiquidGpuState>();
  private cur = 0;
  private stride = 1;
  private chain: Promise<unknown> = Promise.resolve();
  private readonly windowFrames: number;
  lastUse = 0;
  stepMs = 0;
  stepCount = 0;
  readonly maxFrames = MAX_FRAMES;
  readonly owner: object;

  constructor(
    readonly spec: LiquidSpec,
    gpu: LiquidGpu,
  ) {
    this.owner = gpu.device;
    this.world = new LiquidGpuWorld(spec, gpu);
    this.windowFrames = Math.max(24, Math.min(MAX_FRAMES, Math.floor(WINDOW_BYTES / (this.world.cap * 12))));
    this.frames.set(0, this.world.seedPositions);
    this.checkpoints.set(0, this.world.initialState());
  }

  get frontier(): number {
    return this.cur;
  }
  get spacing(): number {
    return this.world.d;
  }
  get live(): LiquidGpuWorld {
    return this.world;
  }
  /** Frames and checkpoints held in memory (tests). */
  get held(): { frames: number; checkpoints: number; checkpointBytes: number; stride: number } {
    return { frames: this.frames.size, checkpoints: this.checkpoints.size, checkpointBytes: this.checkpointBytes(), stride: this.stride };
  }

  private checkpointBytes(): number {
    let b = 0;
    for (const c of this.checkpoints.values()) b += c.data.byteLength;
    return b;
  }

  /** Frame `frame` (clamped to the run's limit): from memory, or simulated forward, or rebuilt from the nearest earlier checkpoint. */
  get(frame: number): Promise<Float32Array> {
    const want = Math.max(0, Math.min(MAX_FRAMES - 1, Math.floor(frame)));
    const job = this.chain.then(() => this.advance(want));
    this.chain = job.catch(() => undefined);
    return job;
  }

  async ensure(frame: number): Promise<number> {
    const want = Math.max(0, Math.min(MAX_FRAMES - 1, Math.floor(frame)));
    await this.get(want);
    return want;
  }

  dispose(): void {
    this.world.dispose();
    this.frames.clear();
    this.checkpoints.clear();
  }

  private async advance(want: number): Promise<Float32Array> {
    const hit = this.frames.get(want);
    if (hit) return hit;
    if (want < this.cur) {
      // left the window: restart from the nearest checkpoint at or before it
      let at = 0;
      for (const k of this.checkpoints.keys()) if (k <= want && k > at) at = k;
      const cp = this.checkpoints.get(at)!;
      this.world.restore(cp);
      this.cur = at;
      this.frames.clear();
      const p = new Float32Array(cp.na * 3);
      for (let i = 0; i < cp.na; i++) for (let c = 0; c < 3; c++) p[i * 3 + c] = cp.data[i * 6 + c];
      this.frames.set(at, p);
    }
    const every = CHECKPOINT_EVERY * this.stride;
    while (this.cur < want) {
      const toCheckpoint = (Math.floor(this.cur / every) + 1) * every - this.cur;
      const count = Math.min(this.world.batch, want - this.cur, toCheckpoint);
      const t0 = now();
      const snaps = await this.world.stepFrames(count);
      this.stepMs += now() - t0;
      this.stepCount += snaps.length;
      for (const s of snaps) this.frames.set(++this.cur, s);
      for (const k of this.frames.keys()) {
        if (k >= this.cur - this.windowFrames + 1) break;
        this.frames.delete(k);
      }
      const ev = CHECKPOINT_EVERY * this.stride;
      if (this.cur % ev === 0 && !this.checkpoints.has(this.cur)) {
        this.checkpoints.set(this.cur, await this.world.readState());
        this.thin();
      }
    }
    return this.frames.get(want)!;
  }

  /** Keep the checkpoints under the memory cap by keeping every second one (the interval doubles). */
  private thin(): void {
    while (this.checkpointBytes() > CHECKPOINT_BYTES && this.checkpoints.size > 2) {
      this.stride *= 2;
      const ev = CHECKPOINT_EVERY * this.stride;
      for (const k of [...this.checkpoints.keys()]) if (k % ev !== 0) this.checkpoints.delete(k);
    }
  }
}

/** Make a graphics card run, or null (and remember it) when the card cannot do it. */
export function makeLiquidGpuRun(spec: LiquidSpec, gpu: LiquidGpu): LiquidGpuRun | null {
  try {
    if (!canRunLiquidOnGpu(gpu, spec.count)) throw new Error('liquid: too many particles for this graphics card');
    return new LiquidGpuRun(spec, gpu);
  } catch {
    liquidGpuStatus.unavailable = true;
    return null;
  }
}
