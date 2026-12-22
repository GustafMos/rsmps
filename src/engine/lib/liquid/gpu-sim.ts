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
import { settleGpu } from '../../gpu/gpu';
import { MAX_FRAMES, MAXN, RAIN_AIRBORNE, RAIN_FLAT, RAIN_HEAVY, RAIN_SIDE, RAIN_SLIDE, RAIN_SPEED, VMAX, hash, rainAir, rainDrop, rainRate, rainSize, spacingOf, substepsOf, type ColliderFeed, type LiquidRunLike, type LiquidSpec } from './sim';
import { ACC, BODY0, BODY_V4, BODY_FLOATS, BOX_V4, CAP0, CAP_V4, CONTACT_PULL, RAIN_HOLD, RAIN_PULL, RAIN_REACH, EMPTY_SET, FIELD0, FIELD_NEAR, MAX_FLOATERS, PACK_FLOATS, SETTLED, SHAPE0, SHAPE_V4, Y_FIX, Y_OFF, V_FIX, initBodies, packColliders, type BodyWorld, type ColliderSet } from './colliders';
import { MAX_FIELD_FLOATS, TRACE_STEPS, type ShapeField } from './shapes';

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
const U_FLOATS = 48;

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
  lox: f32, loy: f32, loz: f32, invdt: f32, hix: f32, hiy: f32, hiz: f32, grid: f32,
  nbox: f32, ncap: f32, nbod: f32, cm: f32, bfloor: f32, bx0: f32, bx1: f32, bz0: f32, bz1: f32, d: f32, nshp: f32, rain: f32,
  wx: f32, wz: f32, bvx: f32, bvz: f32, fromx: f32, fromz: f32, areaw: f32, aread: f32, top: f32, spent: f32, again: f32, tick: f32 };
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
  col: '@group(0) @binding(13) var<storage, read_write> col: array<vec4f>;',
  bacc: '@group(0) @binding(14) var<storage, read_write> bacc: array<atomic<i32>>;',
};
const BIND: Record<string, number> = { u: 0, pos: 1, pp: 2, vel: 3, dlt: 4, lam: 5, cell: 6, cnt: 7, start: 8, sorted: 9, nl: 10, nc: 11, blk: 12, col: 13, bacc: 14 };

const SAMPLES = 5;
const DRAG = 4;
const SPIN_DRAG = 3;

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
fn rainHash(a: u32, b: u32, c: u32) -> f32 {
  var n = (a * 73856093u) ^ (b * 19349663u) ^ (c * 83492791u);
  n = (n ^ (n >> 16u)) * 0x45d9f3bu;
  n = (n ^ (n >> 16u)) * 0x45d9f3bu;
  return f32((n ^ (n >> 16u)) >> 8u) / 16777216.0;
}
`;


const COLFNS = /* wgsl */ `
const CAP0: u32 = ${CAP0}u;
const BODY0: u32 = ${BODY0}u;
struct Hit { sd: f32, n: vec3f, v: vec3f };
fn sgn(v: f32) -> f32 { return select(-1.0, 1.0, v >= 0.0); }
// distance to a box of hs sizes \`hs\` (local coordinates l) and the way out, in local axes
fn boxSd(l: vec3f, hs: vec3f) -> vec4f {
  let d = abs(l) - hs;
  let o = max(d, vec3f(0.0));
  let od = length(o);
  var n = vec3f(0.0);
  var sd = od;
  if (od > 1e-6) {
    n = (o / od) * vec3f(sgn(l.x), sgn(l.y), sgn(l.z));
  } else {
    sd = max(d.x, max(d.y, d.z));
    if (d.x >= d.y && d.x >= d.z) { n = vec3f(sgn(l.x), 0.0, 0.0); }
    else if (d.y >= d.z) { n = vec3f(0.0, sgn(l.y), 0.0); }
    else { n = vec3f(0.0, 0.0, sgn(l.z)); }
  }
  return vec4f(n, sd);
}
fn boxHit(o: u32, p: vec3f) -> Hit {
  let ax = col[o + 2u].xyz;
  let ay = col[o + 3u].xyz;
  let az = col[o + 4u].xyz;
  let q = p - col[o].xyz;
  let r = boxSd(vec3f(dot(q, ax), dot(q, ay), dot(q, az)), col[o + 1u].xyz);
  var h: Hit;
  h.sd = r.w;
  h.n = ax * r.x + ay * r.y + az * r.z;
  h.v = col[o + 5u].xyz + cross(col[o + 6u].xyz, q);
  return h;
}
fn capHit(o: u32, p: vec3f) -> Hit {
  let a = col[o].xyz;
  let b = col[o + 1u].xyz - a;
  let len2 = dot(b, b);
  var t = 0.0;
  if (len2 > 1e-12) { t = clamp(dot(p - a, b) / len2, 0.0, 1.0); }
  let dv = p - (a + b * t);
  let dl = length(dv);
  var h: Hit;
  h.sd = dl - col[o].w;
  h.n = vec3f(0.0, 1.0, 0.0);
  if (dl > 1e-6) { h.n = dv / dl; }
  h.v = mix(col[o + 2u].xyz, col[o + 3u].xyz, t);
  return h;
}
fn bodyHit(o: u32, p: vec3f) -> Hit {
  let q = p - col[o].xyz;
  var h: Hit;
  h.v = col[o + 2u].xyz + cross(col[o + 3u].xyz, q);
  if (col[o].w > 0.5) {
    let dl = length(q);
    h.sd = dl - col[o + 4u].x;
    h.n = vec3f(0.0, 1.0, 0.0);
    if (dl > 1e-6) { h.n = q / dl; }
    return h;
  }
  let a = col[o + 1u];
  let m0 = 1.0 - 2.0 * (a.y * a.y + a.z * a.z);
  let m1 = 2.0 * (a.x * a.y - a.z * a.w);
  let m2 = 2.0 * (a.x * a.z + a.y * a.w);
  let m3 = 2.0 * (a.x * a.y + a.z * a.w);
  let m4 = 1.0 - 2.0 * (a.x * a.x + a.z * a.z);
  let m5 = 2.0 * (a.y * a.z - a.x * a.w);
  let m6 = 2.0 * (a.x * a.z - a.y * a.w);
  let m7 = 2.0 * (a.y * a.z + a.x * a.w);
  let m8 = 1.0 - 2.0 * (a.x * a.x + a.y * a.y);
  let l = vec3f(q.x * m0 + q.y * m3 + q.z * m6, q.x * m1 + q.y * m4 + q.z * m7, q.x * m2 + q.y * m5 + q.z * m8);
  let r = boxSd(l, col[o + 4u].xyz);
  h.sd = r.w;
  h.n = vec3f(m0 * r.x + m1 * r.y + m2 * r.z, m3 * r.x + m4 * r.y + m5 * r.z, m6 * r.x + m7 * r.y + m8 * r.z);
  return h;
}
const SHAPE0: u32 = ${SHAPE0}u;
const FIELD0: u32 = ${FIELD0}u;
fn fld(i: u32) -> f32 { return col[FIELD0 + (i >> 2u)][i & 3u]; }
fn shapeHit(o: u32, p: vec3f) -> Hit {
  let c = col[o];
  let ax = col[o + 1u];
  let ay = col[o + 2u];
  let az = col[o + 3u];
  let lv = col[o + 6u];
  let dims = col[o + 7u].xyz;
  let q = p - c.xyz;
  let size = c.w;
  let l = vec3f(dot(q, ax.xyz), dot(q, ay.xyz), dot(q, az.xyz)) / size;
  let g = (l - lv.xyz) / lv.w - 0.5;
  let gc = clamp(g, vec3f(0.0), dims - 1.0);
  let half = select(0.0, max(u.cm, ax.w - 1.0), ax.w > 0.5);
  let out = length(g - gc) * lv.w;
  var h: Hit;
  h.v = col[o + 4u].xyz + cross(col[o + 5u].xyz, q);
  h.n = vec3f(0.0, 1.0, 0.0);
  h.sd = out * size - half;
  if (out * size > ${FIELD_NEAR} * u.cm + half) { return h; }
  let cell = min(vec3u(floor(gc)), vec3u(dims) - 2u);
  let f = gc - vec3f(cell);
  let nx = u32(dims.x);
  let a = u32(ay.w) + cell.x + nx * (cell.y + u32(dims.y) * cell.z);
  let b = a + nx;
  let cc = a + nx * u32(dims.y);
  let e = cc + nx;
  let da = fld(a); let da1 = fld(a + 1u); let db = fld(b); let db1 = fld(b + 1u);
  let dc = fld(cc); let dc1 = fld(cc + 1u); let de = fld(e); let de1 = fld(e + 1u);
  let v00 = da + (da1 - da) * f.x;
  let v10 = db + (db1 - db) * f.x;
  let v01 = dc + (dc1 - dc) * f.x;
  let v11 = de + (de1 - de) * f.x;
  let v0 = v00 + (v10 - v00) * f.y;
  let v1 = v01 + (v11 - v01) * f.y;
  h.sd = (v0 + (v1 - v0) * f.z + out) * size - half;
  let sx0 = da1 - da + (db1 - db - da1 + da) * f.y;
  let sx1 = dc1 - dc + (de1 - de - dc1 + dc) * f.y;
  let s = vec3f(sx0 + (sx1 - sx0) * f.z, v10 - v00 + (v11 - v01 - v10 + v00) * f.z, v1 - v0);
  let w = ax.xyz * s.x + ay.xyz * s.y + az.xyz * s.z;
  let wl = length(w);
  if (wl > 1e-9) { h.n = w / wl; }
  return h;
}
// the closest thing to a point, for tracing: the shapes, and for rain the boxes and capsules too
fn nearest(p: vec3f) -> Hit {
  var r: Hit;
  r.sd = 1e9;
  if (u.rain > 0.5) {
    for (var i = 0u; i < u32(u.nbox); i++) { let h = boxHit(i * ${BOX_V4}u, p); if (h.sd < r.sd) { r = h; } }
    for (var i = 0u; i < u32(u.ncap); i++) { let h = capHit(CAP0 + i * ${CAP_V4}u, p); if (h.sd < r.sd) { r = h; } }
  }
  for (var i = 0u; i < u32(u.nshp); i++) { let h = shapeHit(SHAPE0 + i * ${SHAPE_V4}u, p); if (h.sd < r.sd) { r = h; } }
  return r;
}
// a fast particle must not jump through a thin part (colliders.ts sweepShapes)
fn sweep(x: vec3f, p: vec3f) -> vec3f {
  let d = p - x;
  let len = length(d);
  if (!(len > 0.5 * u.cm)) { return p; }
  var t = 0.0;
  var h = nearest(x);
  for (var s = 1u; s < ${TRACE_STEPS}u; s++) {
    t += max(h.sd - u.cm, 0.5 * u.cm) / len;
    if (t >= 1.0) { return p; }
    let q = x + d * t;
    h = nearest(q);
    if (h.sd >= u.cm) { continue; }
    var r = p - q;
    r -= h.n * min(0.0, dot(r, h.n));
    return q + h.n * (u.cm - h.sd) + r;
  }
  return x + d * t;
}
fn pushOut(p0: vec3f) -> vec3f {
  var p = p0;
  for (var i = 0u; i < u32(u.nbox); i++) { let h = boxHit(i * ${BOX_V4}u, p); if (h.sd < u.cm) { p += h.n * (u.cm - h.sd); } }
  for (var i = 0u; i < u32(u.ncap); i++) { let h = capHit(CAP0 + i * ${CAP_V4}u, p); if (h.sd < u.cm) { p += h.n * (u.cm - h.sd); } }
  for (var i = 0u; i < u32(u.nshp); i++) { let h = shapeHit(SHAPE0 + i * ${SHAPE_V4}u, p); if (h.sd < u.cm) { p += h.n * (u.cm - h.sd); } }
  for (var i = 0u; i < u32(u.nbod); i++) { let h = bodyHit(BODY0 + i * ${BODY_V4}u, p); if (h.sd < u.cm) { p += h.n * (u.cm - h.sd); } }
  return p;
}
// the nearest collider within \`reach\` of p (sd stays at reach when there is none)
fn contact(p: vec3f, reach: f32) -> Hit {
  var r: Hit;
  r.sd = reach;
  for (var i = 0u; i < u32(u.nbox); i++) { let h = boxHit(i * ${BOX_V4}u, p); if (h.sd < r.sd) { r = h; } }
  for (var i = 0u; i < u32(u.ncap); i++) { let h = capHit(CAP0 + i * ${CAP_V4}u, p); if (h.sd < r.sd) { r = h; } }
  for (var i = 0u; i < u32(u.nshp); i++) { let h = shapeHit(SHAPE0 + i * ${SHAPE_V4}u, p); if (h.sd < r.sd) { r = h; } }
  for (var i = 0u; i < u32(u.nbod); i++) { let h = bodyHit(BODY0 + i * ${BODY_V4}u, p); if (h.sd < r.sd) { r = h; } }
  return r;
}
fn anyCol() -> bool { return u.nbox + u.ncap + u.nshp + u.nbod > 0.0; }
`;

interface KernelDef {
  needs: string[];
  body: string;
}

const KERNELS: Record<string, KernelDef> = {
  predict: {
    needs: ['u', 'pos', 'pp', 'vel', 'cell', 'cnt', 'col'],
    body: `
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  if (i >= u32(u.n)) { return; }
  var v = vel[i].xyz;
  var x = pos[i].xyz;
  if (u.rain > 0.5) {
    let t = u32(u.tick);
    if (x.y < u.spent && rainHash(i, t, 0u) < u.again * u.dt) {
      x = vec3f(u.fromx + (rainHash(i, t, 1u) - 0.5) * u.areaw, u.top + rainHash(i, t, 3u) * ${RAIN_SPEED}.0 * u.dt, u.fromz + (rainHash(i, t, 2u) - 0.5) * u.aread);
      pos[i] = vec4f(x, 0.0);
      v = vec3f(u.bvx, -${RAIN_SPEED}.0, u.bvz);
    }
    if (v.y < -${RAIN_AIRBORNE}.0) { v += vec3f(u.wx, 0.0, u.wz) * u.dt; }
  }
  v.y -= u.g * u.dt;
  v *= u.damp;
  vel[i] = vec4f(v, 0.0);
  var g1 = x + v * u.dt;
  if (u.nshp > 0.0 || (u.rain > 0.5 && u.nbox + u.ncap > 0.0)) { g1 = sweep(x, g1); }
  var p = clampP(g1);
  if (anyCol()) { p = clampP(pushOut(p)); }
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
    needs: ['u', 'pp', 'dlt', 'col'],
    body: `
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  if (i >= u32(u.n)) { return; }
  var e = dlt[i].xyz * 0.7;
  let l = length(e);
  if (l > u.cap) { e *= u.cap / l; }
  var p = clampP(pp[i].xyz + e);
  if (anyCol()) { p = clampP(pushOut(p)); }
  pp[i] = vec4f(p, 0.0);
}`,
  },
  velocity: {
    needs: ['u', 'pos', 'pp', 'vel', 'nc', 'col'],
    body: `
// a rain drop on a steep surface or under one creeps down it (sim.ts runDown)
fn runDown(i: u32, v: vec3f, c: Hit) -> vec3f {
  var r = v - c.v;
  var away = dot(r, c.n);
  r -= c.n * away;
  var k = 1.0;
  if (length(r) > 1.0) { k = 0.05; }
  let gd = u.g * u.dt;
  let gt = gd * (c.n.y * c.n - vec3f(0.0, 1.0, 0.0));
  let gl = length(gt);
  var along = 0.0;
  if (gl > 0.15 * gd) { along = max(0.0, dot(r, gt) / gl) / gl; }
  var s = (gt * along + (r - gt * along) * ${RAIN_SIDE}) * k + gt * ${RAIN_SLIDE};
  let run = 0.1 + 0.3 * rainHash(i >> 2u, 0u, 9u);
  let sp = length(s);
  if (sp > run) { s *= run / sp; }
  away *= 1.0 - ${RAIN_PULL};
  var hold = ${RAIN_HOLD};
  if (c.n.y < -0.3 && nc[i] > ${RAIN_HEAVY}u) { hold = 0.0; }
  if (away > 0.0 && away < hold) { away = -max(0.0, c.sd - u.cm) * u.invdt; }
  return c.v + s - gt + c.n * away;
}
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  if (i >= u32(u.n)) { return; }
  var v = (pp[i].xyz - pos[i].xyz) * u.invdt;
  let rainy = u.rain > 0.5;
  let sp2 = dot(v, v);
  if (sp2 > u.vmax * u.vmax) { v *= u.vmax / sqrt(sp2); }
  if (anyCol()) {
    let reach = u.cm * select(1.5, ${RAIN_REACH}, rainy);
    let c = contact(pp[i].xyz, reach);
    if (c.sd < reach) {
      if (rainy && c.n.y < ${RAIN_FLAT}) {
        v = runDown(i, v, c);
      } else {
        v += (c.v - v) * select(${CONTACT_PULL}, ${RAIN_PULL}, rainy);
        let away = dot(v - c.v, c.n);
        if (rainy && away > 0.0 && away < ${RAIN_HOLD}) { v -= c.n * (away + max(0.0, c.sd - u.cm) * u.invdt); }
      }
    }
  }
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
  // floaters: every settled particle near a body tells it the surface level and the flow (integer sums: the order does not matter)
  bodyLevel: {
    needs: ['u', 'pos', 'vel', 'nc', 'col', 'bacc'],
    body: `
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  if (i >= u32(u.n)) { return; }
  if (nc[i] < ${SETTLED}u) { return; }
  let p = pos[i].xyz;
  let v = vel[i].xyz;
  for (var b = 0u; b < u32(u.nbod); b++) {
    let o = BODY0 + b * ${BODY_V4}u;
    let dx = p.x - col[o].x;
    let dz = p.z - col[o].z;
    let r = col[o + 5u].x + 1.5 * u.h;
    if (dx * dx + dz * dz >= r * r) { continue; }
    let a = b * ${ACC}u;
    atomicMax(&bacc[a], i32((p.y + ${Y_OFF}.0) * ${Y_FIX}.0));
    atomicAdd(&bacc[a + 1u], i32(v.x * ${V_FIX}.0));
    atomicAdd(&bacc[a + 2u], i32(v.y * ${V_FIX}.0));
    atomicAdd(&bacc[a + 3u], i32(v.z * ${V_FIX}.0));
    atomicAdd(&bacc[a + 4u], 1);
  }
}`,
  },
  // one thread: gravity, buoyancy, drag, floor and walls for every floater (the same maths as colliders.ts stepBodies)
  bodyStep: {
    needs: ['u', 'col', 'bacc'],
    body: `
@compute @workgroup_size(1) fn main() {
  let dt = u.dt;
  let g = u.g;
  for (var b = 0u; b < u32(u.nbod); b++) {
    let o = BODY0 + b * ${BODY_V4}u;
    let ao = b * ${ACC}u;
    let ball = col[o].w > 0.5;
    let q = col[o + 1u];
    let m0 = 1.0 - 2.0 * (q.y * q.y + q.z * q.z);
    let m1 = 2.0 * (q.x * q.y - q.z * q.w);
    let m2 = 2.0 * (q.x * q.z + q.y * q.w);
    let m3 = 2.0 * (q.x * q.y + q.z * q.w);
    let m4 = 1.0 - 2.0 * (q.x * q.x + q.z * q.z);
    let m5 = 2.0 * (q.y * q.z - q.x * q.w);
    let m6 = 2.0 * (q.x * q.z - q.y * q.w);
    let m7 = 2.0 * (q.y * q.z + q.x * q.w);
    let m8 = 1.0 - 2.0 * (q.x * q.x + q.y * q.y);
    let ratio = col[o + 3u].w;
    let hs = col[o + 4u].xyz;
    let vol = col[o + 4u].w;
    let invK = col[o + 6u].xyz;
    var p = col[o].xyz;
    var v = col[o + 2u].xyz;
    var w = col[o + 3u].xyz;
    let ymax = atomicLoad(&bacc[ao]);
    let has = ymax > 0;
    var level = -1e9;
    if (has) { level = f32(ymax) / ${Y_FIX}.0 - ${Y_OFF}.0 - 0.5 * u.d; }
    let cnt = atomicLoad(&bacc[ao + 4u]);
    var lv = vec3f(0.0);
    if (cnt > 0) { lv = vec3f(f32(atomicLoad(&bacc[ao + 1u])), f32(atomicLoad(&bacc[ao + 2u])), f32(atomicLoad(&bacc[ao + 3u]))) / ${V_FIX}.0 / f32(cnt); }
    for (var k = 0u; k < ${ACC}u; k++) { atomicStore(&bacc[ao + k], 0); }
    var inside = 0.0;
    for (var i = 0; i < ${SAMPLES}; i++) { for (var j = 0; j < ${SAMPLES}; j++) { for (var k = 0; k < ${SAMPLES}; k++) {
      let l = (vec3f(f32(i), f32(j), f32(k)) + 0.5) / ${SAMPLES}.0 * 2.0 - 1.0;
      let lp = l * hs;
      if (!ball || dot(lp, lp) <= hs.x * hs.x) { inside += 1.0; }
    } } }
    let vs = vol / max(1.0, inside);
    var fy = 0.0;
    var tx = 0.0;
    var tz = 0.0;
    var wet = 0.0;
    for (var i = 0; i < ${SAMPLES}; i++) { for (var j = 0; j < ${SAMPLES}; j++) { for (var k = 0; k < ${SAMPLES}; k++) {
      let l = (vec3f(f32(i), f32(j), f32(k)) + 0.5) / ${SAMPLES}.0 * 2.0 - 1.0;
      let lp = l * hs;
      if (ball && dot(lp, lp) > hs.x * hs.x) { continue; }
      let rx = m0 * lp.x + m1 * lp.y + m2 * lp.z;
      let ry = m3 * lp.x + m4 * lp.y + m5 * lp.z;
      let rz = m6 * lp.x + m7 * lp.y + m8 * lp.z;
      let s = clamp((level - (p.y + ry)) / u.h + 0.5, 0.0, 1.0);
      let f = g * vs * s;
      fy += f;
      tx += -rz * f;
      tz += rx * f;
      wet += s;
    } } }
    let sfrac = wet / max(1.0, inside);
    let mass = ratio * vol;
    let tl = vec3f(m0 * tx + m6 * tz, m1 * tx + m7 * tz, m2 * tx + m8 * tz);
    let al = vec3f(tl.x * invK.x, tl.y * invK.y, tl.z * invK.z) / mass;
    let ax = m0 * al.x + m1 * al.y + m2 * al.z;
    let ay = m3 * al.x + m4 * al.y + m5 * al.z;
    let az = m6 * al.x + m7 * al.y + m8 * al.z;
    let kd = 0.05 + ${DRAG} * sfrac;
    v.y += (-g + fy / mass) * dt;
    v = (v + kd * dt * lv * sfrac) / (1.0 + kd * dt);
    let ka = 0.05 + ${SPIN_DRAG} * sfrac;
    w = (w + vec3f(ax, ay, az) * dt) / (1.0 + ka * dt);
    p += v * dt;
    var ex = hs.x;
    var ey = hs.x;
    var ez = hs.x;
    if (!ball) {
      ex = abs(m0) * hs.x + abs(m1) * hs.y + abs(m2) * hs.z;
      ey = abs(m3) * hs.x + abs(m4) * hs.y + abs(m5) * hs.z;
      ez = abs(m6) * hs.x + abs(m7) * hs.y + abs(m8) * hs.z;
    }
    var touching = false;
    if (p.y - ey < u.bfloor) {
      p.y = u.bfloor + ey;
      if (v.y < 0.0) { v.y = 0.0; }
      let f = 1.0 / (1.0 + 6.0 * dt);
      v.x *= f;
      v.z *= f;
      w *= f;
      touching = true;
    }
    if (p.x - ex < u.bx0) { p.x = u.bx0 + ex; if (v.x < 0.0) { v.x = 0.0; } }
    else if (p.x + ex > u.bx1) { p.x = u.bx1 - ex; if (v.x > 0.0) { v.x = 0.0; } }
    if (p.z - ez < u.bz0) { p.z = u.bz0 + ez; if (v.z < 0.0) { v.z = 0.0; } }
    else if (p.z + ez > u.bz1) { p.z = u.bz1 - ez; if (v.z > 0.0) { v.z = 0.0; } }
    if (touching && !ball) {
      let ups = vec3f(m3, m4, m5);
      var best = 0u;
      if (abs(ups.y) > abs(ups.x)) { best = 1u; }
      if (abs(ups.z) > abs(ups[best])) { best = 2u; }
      let sg = select(-1.0, 1.0, ups[best] >= 0.0);
      let axw = vec3f(vec3f(m0, m1, m2)[best], vec3f(m3, m4, m5)[best], vec3f(m6, m7, m8)[best]) * sg;
      w += cross(axw, vec3f(0.0, 1.0, 0.0)) * 30.0 * dt;
    }
    let hx = 0.5 * dt;
    var nq = vec4f(
      q.x + hx * (w.x * q.w + w.y * q.z - w.z * q.y),
      q.y + hx * (w.y * q.w + w.z * q.x - w.x * q.z),
      q.z + hx * (w.z * q.w + w.x * q.y - w.y * q.x),
      q.w + hx * (-w.x * q.x - w.y * q.y - w.z * q.z));
    nq = nq / max(1e-12, length(nq));
    col[o] = vec4f(p, col[o].w);
    col[o + 1u] = nq;
    col[o + 2u] = vec4f(v, 0.0);
    col[o + 3u] = vec4f(w, ratio);
  }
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
const kernelCode = (k: KernelName) => KERNELS[k].needs.map((n) => DECL[n]).join('\n') + (KERNELS[k].needs.includes('u') ? COMMON : '') + (KERNELS[k].needs.includes('col') ? COLFNS : '') + KERNELS[k].body;

/* ---- the world ------------------------------------------------------------------------------------------------------------ */

/** The whole state of the liquid after some frame: what a checkpoint holds. Positions and velocities x y z interleaved per particle. */
export interface LiquidGpuState {
  na: number;
  emitAcc: number;
  emitted: number;
  steps: number;
  /** pos x y z, vel x y z for each particle */
  data: Float32Array;
  /** rain: particles born so far (the ring) */
  born?: number;
  /** the floaters (8 vec4 each), when there are any */
  bodies?: Float32Array<ArrayBuffer>;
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
  private born = 0;
  private tick = 0;
  private readonly air;
  private stream: [number, number][] = [];
  private readonly streamSpeed = 2.6;
  private readonly bufs: Record<string, GPUBuffer> = {};
  private readonly all: GPUBuffer[] = [];
  private readonly pipes = new Map<string, GPUComputePipeline>();
  private readonly groups = new Map<string, GPUBindGroup>();
  private stage: GPUBuffer | null = null;
  private bodyStage: GPUBuffer | null = null;
  /** floaters' state after each frame of the last `stepFrames` (8 vec4 per body) */
  lastBodies: Float32Array[] = [];
  readonly nFloaters: number;
  private readonly colHost = new Float32Array(PACK_FLOATS);
  private nbox = 0;
  private ncap = 0;
  private nshp = 0;
  /** where each field lies in the card's buffer (floats after FIELD0); a field stays while the things use it, then its place is free */
  private readonly fieldAt = new Map<string, { at: number; n: number }>();
  private fieldLast = new Set<string>();
  /** floats of the buffer set aside for fields */
  fieldRoom = 0;
  private readonly bodyWorld: BodyWorld;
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
    this.air = rainAir(spec);
    this.d = spacingOf(spec, n);
    this.h = this.d * 1.9;
    this.grid = gridFor(n);
    this.c6 = 315 / (64 * Math.PI * Math.pow(this.h, 9));
    this.cs = 45 / (Math.PI * Math.pow(this.h, 6));
    let rho = 0;
    const m = Math.ceil(this.h / this.d) + 1;
    for (let i = -m; i <= m; i++) for (let j = -m; j <= m; j++) for (let k = -m; k <= m; k++) rho += this.W((i * i + j * j + k * k) * this.d * this.d);
    this.rho0 = rho;
    this.substeps = substepsOf(spec.fps);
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
    mk('col', PACK_FLOATS * 4);
    mk('bacc', MAX_FLOATERS * ACC * 4);
    this.nFloaters = Math.min(MAX_FLOATERS, spec.floaters?.length ?? 0);
    if (this.nFloaters) this.device.queue.writeBuffer(this.bufs.col, BODY0 * 16, initBodies(spec.floaters!));
    const boxed = spec.container === 'box';
    this.bodyWorld = { dt: this.dt, g: spec.gravity, h: this.h, d: this.d, floor: spec.container === 'none' ? -1e4 : spec.floor, x0: boxed ? -spec.boxW / 2 : -1e4, x1: boxed ? spec.boxW / 2 : 1e4, z0: boxed ? -spec.boxD / 2 : -1e4, z1: boxed ? spec.boxD / 2 : 1e4 };
    this.seed();
    this.flush();
    const seed = new Float32Array(this.na * 3);
    const sd = new Float32Array(this.na * 6);
    this.seedPositions = seed;
    // the flushed pending data is gone: rebuild the seed copy from what `seed()` recorded
    this.seedState = { na: this.na, emitAcc: 0, emitted: 0, steps: 0, data: sd, ...(this.nFloaters ? { bodies: initBodies(spec.floaters!) } : {}) };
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
    if (s.start === 'rain') return;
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
    if (this.spec.start === 'rain') return this.rain(dt);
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

  /** The CPU's `rain`: drops into the ring. */
  private rain(dt: number): void {
    this.emitAcc += rainRate(this.spec, this.cap) * dt;
    while (this.emitAcc >= rainSize(this.emitted)) {
      const drop = rainDrop(this.emitted++, this.spec, this.d, dt);
      this.emitAcc -= drop.length;
      for (const [x, y, z] of drop) {
        const i = this.born++ % this.cap;
        this.pendPos.push(x, y, z, 0);
        this.pendVel.push(...this.air.birth, 0);
        if (i >= this.na) this.na = i + 1;
      }
    }
  }

  /** Write the particles added since the last flush into the card's buffers (one range, or two when the rain's ring wraps). */
  private flush(): void {
    const k = this.pendPos.length / 4;
    if (k > 0) {
      const pos = new Float32Array(this.pendPos);
      const vel = new Float32Array(this.pendVel);
      const first = Math.min(k, this.cap - this.pendFrom);
      this.device.queue.writeBuffer(this.bufs.pos, this.pendFrom * 16, pos, 0, first * 4);
      this.device.queue.writeBuffer(this.bufs.vel, this.pendFrom * 16, vel, 0, first * 4);
      if (k > first) {
        this.device.queue.writeBuffer(this.bufs.pos, 0, pos, first * 4, (k - first) * 4);
        this.device.queue.writeBuffer(this.bufs.vel, 0, vel, first * 4, (k - first) * 4);
      }
    }
    this.pendPos = [];
    this.pendVel = [];
    this.pendFrom = this.spec.start === 'rain' ? this.born % this.cap : this.na;
    this.seeding = false;
  }

  /** The end of the last field in the buffer (floats). */
  private fieldEnd(): number {
    let end = 0;
    for (const e of this.fieldAt.values()) end = Math.max(end, e.at + e.n);
    return end;
  }

  /**
   * Where the fields of this substep lie in the card's buffer, uploading the new ones. Fields of neither this substep nor the one
   * before give their place up (a live mesh makes a new field every frame), and the buffer grows when it has to.
   */
  private placeFields(fields: readonly ShapeField[]): number[] {
    const now = new Set(fields.map((f) => f.key));
    for (const k of [...this.fieldAt.keys()]) if (!now.has(k) && !this.fieldLast.has(k)) this.fieldAt.delete(k);
    this.fieldLast = now;
    for (let again = false; ; again = true) {
      const at = fields.map((f) => this.fieldOffset(f));
      if (!at.includes(-1) || again) return at.map((v) => Math.max(0, v));
      // no room between what is there: forget everything and upload this substep's fields anew
      this.fieldAt.clear();
    }
  }

  private fieldOffset(f: ShapeField): number {
    const had = this.fieldAt.get(f.key);
    if (had) return had.at;
    const n = Math.ceil(f.data.length / 4) * 4;
    let at = 0;
    for (const e of [...this.fieldAt.values()].sort((a, b) => a.at - b.at)) {
      if (e.at - at >= n) break;
      at = e.at + e.n;
    }
    if (at + n > MAX_FIELD_FLOATS) return -1;
    if (at + n > this.fieldRoom) {
      const room = Math.max(at + n, Math.min(MAX_FIELD_FLOATS, this.fieldRoom * 2));
      const old = this.bufs.col;
      const buf = this.gpu.createBuffer({ label: 'liquid-gpu col', size: (PACK_FLOATS + room) * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC }, 'liquid-buffer');
      const enc = this.device.createCommandEncoder();
      enc.copyBufferToBuffer(old, 0, buf, 0, (PACK_FLOATS + Math.min(this.fieldEnd(), this.fieldRoom)) * 4);
      this.device.queue.submit([enc.finish()]);
      this.all.splice(this.all.indexOf(old), 1, buf);
      this.gpu.destroyBuffer(old);
      this.bufs.col = buf;
      this.fieldRoom = room;
      this.groups.clear();
    }
    this.device.queue.writeBuffer(this.bufs.col, (PACK_FLOATS + at) * 4, f.data as Float32Array<ArrayBuffer>);
    this.fieldAt.set(f.key, { at, n });
    return at;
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
    const bw = this.bodyWorld;
    uni.set([this.nbox, this.ncap, this.nFloaters, this.d * 0.75, bw.floor, bw.x0, bw.x1, bw.z0, bw.z1, this.d, this.nshp, spec.start === 'rain' ? 1 : 0], 24);
    const a = this.air;
    uni.set([a.wind[0], a.wind[1], a.birth[0], a.birth[2], a.from[0], a.from[1], spec.boxW, spec.boxD, a.top, a.spent, a.again, this.tick], 36);
    this.device.queue.writeBuffer(this.bufs.u, 0, uni);
  }

  private substep(s: number, prev: ColliderSet | null, cur: ColliderSet): void {
    const [nb, nc, ns] = packColliders(prev, cur, (s + 1) / this.substeps, this.dt * this.substeps, this.colHost);
    const had = this.nbox + this.ncap > 0;
    this.nbox = nb;
    this.ncap = nc;
    this.nshp = ns;
    // (only the boxes and capsules are written from here; the floaters' block belongs to the card)
    if (nb + nc > 0 || had) this.device.queue.writeBuffer(this.bufs.col, 0, this.colHost.buffer, 0, BODY0 * 16);
    if (ns > 0) {
      const at = this.placeFields(cur.shapes!.map((x) => x.field));
      at.forEach((o, i) => (this.colHost[(SHAPE0 + i * SHAPE_V4) * 4 + 11] = o));
      this.device.queue.writeBuffer(this.bufs.col, SHAPE0 * 16, this.colHost.buffer, SHAPE0 * 16, ns * SHAPE_V4 * 16);
    }
    this.tick = this.steps * this.substeps + s;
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
    if (this.nFloaters) {
      run('bodyLevel', nWg);
      run('bodyStep', 1);
    }
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  /** One project frame (the work is queued on the card; nothing is read back). */
  step(prev: ColliderSet | null = null, cur: ColliderSet = EMPTY_SET): void {
    for (let s = 0; s < this.substeps; s++) this.substep(s, prev, cur);
    this.steps++;
  }

  private stageBuffer(): GPUBuffer {
    return (this.stage ??= this.gpu.createBuffer({ label: 'liquid-gpu readback', size: Math.max(this.batch * this.cap * 16, this.cap * 32, 16), usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }, 'readback-buffer'));
  }

  /** Step `count` (at most `batch`) frames and return the positions after each of them (x y z interleaved), with a single readback. */
  async stepFrames(count: number, setOf?: (frame: number) => ColliderSet | undefined): Promise<Float32Array[]> {
    const k = Math.max(1, Math.min(this.batch, count));
    const stage = this.stageBuffer();
    const counts: number[] = [];
    const nf = this.nFloaters;
    const bstage = nf ? this.bodyStageBuffer() : null;
    for (let f = 0; f < k; f++) {
      this.step(setOf?.(this.steps) ?? null, setOf?.(this.steps + 1) ?? EMPTY_SET);
      const enc = this.device.createCommandEncoder({ label: 'liquid-gpu copy' });
      if (this.na > 0) enc.copyBufferToBuffer(this.bufs.pos, 0, stage, f * this.cap * 16, this.na * 16);
      if (bstage) enc.copyBufferToBuffer(this.bufs.col, BODY0 * 16, bstage, f * BODY_FLOATS * 4, BODY_FLOATS * 4);
      this.device.queue.submit([enc.finish()]);
      counts.push(this.na);
    }
    const bytes = Math.max(16, (k - 1) * this.cap * 16 + counts[k - 1] * 16);
    if (bstage) {
      await settleGpu(this.device, bstage.mapAsync(GPUMapMode.READ, 0, k * BODY_FLOATS * 4));
      const bm = new Float32Array(bstage.getMappedRange(0, k * BODY_FLOATS * 4));
      this.lastBodies = Array.from({ length: k }, (_, f) => bm.slice(f * BODY_FLOATS, (f + 1) * BODY_FLOATS));
      bstage.unmap();
    }
    await settleGpu(this.device, stage.mapAsync(GPUMapMode.READ, 0, bytes));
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

  private bodyStageBuffer(): GPUBuffer {
    return (this.bodyStage ??= this.gpu.createBuffer({ label: 'liquid-gpu body readback', size: Math.max(16, this.batch * BODY_FLOATS * 4), usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }, 'readback-buffer'));
  }

  /** Positions of the active particles now, x y z interleaved. */
  async snapshot(): Promise<Float32Array> {
    this.flush();
    const stage = this.stageBuffer();
    if (this.na === 0) return new Float32Array(0);
    const enc = this.device.createCommandEncoder();
    enc.copyBufferToBuffer(this.bufs.pos, 0, stage, 0, this.na * 16);
    this.device.queue.submit([enc.finish()]);
    await settleGpu(this.device, stage.mapAsync(GPUMapMode.READ, 0, this.na * 16));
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
      await settleGpu(this.device, stage.mapAsync(GPUMapMode.READ, 0, na * 32));
      const m = new Float32Array(stage.getMappedRange(0, na * 32));
      for (let i = 0; i < na; i++) {
        for (let c = 0; c < 3; c++) {
          data[i * 6 + c] = m[i * 4 + c];
          data[i * 6 + 3 + c] = m[na * 4 + i * 4 + c];
        }
      }
      stage.unmap();
    }
    let bodies: Float32Array<ArrayBuffer> | undefined;
    if (this.nFloaters) {
      const bs = this.bodyStageBuffer();
      const enc = this.device.createCommandEncoder();
      enc.copyBufferToBuffer(this.bufs.col, BODY0 * 16, bs, 0, BODY_FLOATS * 4);
      this.device.queue.submit([enc.finish()]);
      await settleGpu(this.device, bs.mapAsync(GPUMapMode.READ, 0, BODY_FLOATS * 4));
      bodies = new Float32Array(bs.getMappedRange(0, BODY_FLOATS * 4)).slice();
      bs.unmap();
    }
    return { na, emitAcc: this.emitAcc, emitted: this.emitted, steps: this.steps, born: this.born, data, ...(bodies ? { bodies } : {}) };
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
    if (this.nFloaters) this.device.queue.writeBuffer(this.bufs.col, BODY0 * 16, s.bodies ?? initBodies(this.spec.floaters!));
    this.na = s.na;
    this.emitAcc = s.emitAcc;
    this.emitted = s.emitted;
    this.steps = s.steps;
    this.born = s.born ?? 0;
    this.pendPos = [];
    this.pendVel = [];
    this.pendFrom = this.spec.start === 'rain' ? this.born % this.cap : s.na;
  }

  bounds(): { lo: [number, number, number]; hi: [number, number, number] } {
    return { lo: this.lo, hi: this.hi };
  }

  dispose(): void {
    for (const b of this.all) this.gpu.destroyBuffer(b);
    if (this.stage) this.gpu.destroyBuffer(this.stage);
    if (this.bodyStage) this.gpu.destroyBuffer(this.bodyStage);
    this.all.length = 0;
    this.stage = null;
    this.bodyStage = null;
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
  private readonly poses = new Map<number, Float32Array>();
  private readonly sets = new Map<number, ColliderSet>();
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
    const init = this.world.initialState();
    this.checkpoints.set(0, init);
    if (init.bodies) this.poses.set(0, init.bodies);
  }

  setSig(frame: number): string | undefined {
    return this.sets.get(frame)?.sig;
  }

  bodies(frame: number): Float32Array | null {
    if (!this.world.nFloaters) return null;
    return this.poses.get(Math.max(0, Math.min(MAX_FRAMES - 1, Math.floor(frame)))) ?? null;
  }

  /** The frames from `frame` on are no longer right (the wired things changed): forget them; the next ask simulates again from the nearest earlier checkpoint. */
  invalidateFrom(frame: number): void {
    const f = Math.max(1, Math.floor(frame));
    for (const k of [...this.sets.keys()]) if (k >= f) this.sets.delete(k);
    if (this.cur < f) return;
    for (const k of [...this.checkpoints.keys()]) if (k >= f) this.checkpoints.delete(k);
    this.rewind(f - 1);
  }

  /** Back to the nearest checkpoint at or before `want`. */
  private rewind(want: number): void {
    let at = 0;
    for (const k of this.checkpoints.keys()) if (k <= want && k > at) at = k;
    const cp = this.checkpoints.get(at)!;
    this.world.restore(cp);
    this.cur = at;
    this.frames.clear();
    this.poses.clear();
    const p = new Float32Array(cp.na * 3);
    for (let i = 0; i < cp.na; i++) for (let c = 0; c < 3; c++) p[i * 3 + c] = cp.data[i * 6 + c];
    this.frames.set(at, p);
    if (cp.bodies) this.poses.set(at, cp.bodies);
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
  get(frame: number, feed?: ColliderFeed, opts?: { lookahead?: boolean }): Promise<Float32Array> {
    const want = Math.max(0, Math.min(MAX_FRAMES - 1, Math.floor(frame)));
    // Preview with no solid things wired (so nothing about the next frames is unknown): simulate a whole batch ahead in the one
    // readback, and keep the next batch coming in the background, so playing frame by frame never waits for the card.
    const ahead = !!opts?.lookahead && !feed;
    const job = this.chain.then(() => this.advance(want, feed, ahead));
    this.chain = job.catch(() => undefined);
    if (ahead) job.then(() => this.prefetch(want), () => undefined);
    return job;
  }

  /** How many awaited readbacks `advance` has made (tests: playing should make almost none). */
  awaitedReads = 0;
  private disposed = false;
  private prefetching = false;

  /** Start the next batch in the background when playback is about to run out of simulated frames. Never awaited by a frame. */
  private prefetch(want: number): void {
    if (this.disposed || this.prefetching || this.cur - want > 1 || this.cur >= MAX_FRAMES - 1) return;
    this.prefetching = true;
    const target = Math.min(MAX_FRAMES - 1, this.cur + this.world.batch);
    const job = this.chain.then(() => (this.disposed ? undefined : this.advance(target, undefined, false, true)));
    this.chain = job.then(
      () => { this.prefetching = false; },
      () => { this.prefetching = false; },
    );
  }

  async ensure(frame: number): Promise<number> {
    const want = Math.max(0, Math.min(MAX_FRAMES - 1, Math.floor(frame)));
    await this.get(want);
    return want;
  }

  dispose(): void {
    this.disposed = true;
    this.world.dispose();
    this.frames.clear();
    this.poses.clear();
    this.checkpoints.clear();
  }

  private async advance(want: number, feed?: ColliderFeed, ahead = false, background = false): Promise<Float32Array> {
    const hit = this.frames.get(want);
    if (hit) return hit;
    // one batch past what was asked for (same frames, same order: only the readback is shared)
    const stop = ahead ? Math.min(MAX_FRAMES - 1, want + this.world.batch - 1) : want;
    // left the window: restart from the nearest checkpoint at or before it
    if (want < this.cur) this.rewind(want);
    const every = CHECKPOINT_EVERY * this.stride;
    while (this.cur < want) {
      const toCheckpoint = (Math.floor(this.cur / every) + 1) * every - this.cur;
      const count = Math.min(this.world.batch, stop - this.cur, toCheckpoint);
      const t0 = now();
      // the solid things of the frames about to be stepped (remembered, so a rebuild from a checkpoint uses the same ones)
      for (let f = this.cur; f <= this.cur + count; f++) {
        if (this.sets.has(f)) continue;
        const set = feed?.get(f);
        if (set) this.sets.set(f, set);
      }
      if (!background) this.awaitedReads++;
      const snaps = await this.world.stepFrames(count, (f) => this.sets.get(f));
      this.stepMs += now() - t0;
      this.stepCount += snaps.length;
      snaps.forEach((s, i) => {
        this.frames.set(++this.cur, s);
        if (this.world.nFloaters) this.poses.set(this.cur, this.world.lastBodies[i]);
      });
      for (const k of this.frames.keys()) {
        if (k >= this.cur - this.windowFrames + 1) break;
        this.frames.delete(k);
        this.poses.delete(k);
      }
      const ev = CHECKPOINT_EVERY * this.stride;
      if (this.cur % ev === 0 && !this.checkpoints.has(this.cur)) {
        if (!background) this.awaitedReads++;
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
