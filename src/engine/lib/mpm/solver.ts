/**
 * MPM solver: GPU state and stepping. Everything lives on the card: no particle data is read back while simulating. `advance(n)` encodes
 * n substeps (4 dispatches each: mark, p2g, grid, g2p; the dense fallback has 3, no mark) into ONE command encoder / compute pass and ONE
 * queue.submit. The sparse grid keeps data only for the 4 x 4 x 4 blocks the material touches (see wgsl.ts), so a substep costs what the
 * material costs, not what the box costs. `copyToTextures` hands
 * the picture of the particles to the Points wire; `snapshot` / `restore` are the checkpoints.
 */
import { uncountedAlloc, settleGpu } from '../../gpu/gpu';
import type { PointsGpuTextures, SimAlloc } from '../points-sim/solver';
import { dispatchSize, packState } from '../points-sim/solver';
import { gpuPointsRows, gpuPointsWidth } from '../points-gpu';
import { EXPORT, EXPORT_REST, G2P, G2P_THINGS, GRID, GRID_THINGS, MATPACK, P2G, SPARSE, SPARSE_REST, UNIFORM_BYTES } from './wgsl';
import { MAX_THINGS, RECORD_V4, SHELL_HALF_CELLS, SKIN_CELLS, packAtlas, poseOf, sdfFor, sizeOf, voxelFor, writeRecords, type ThingFrames, type ThingPart } from './things';
import { MAT_COLOR, MAT_COUNT, MAX_POOL_BLOCKS, MPM_SPEED, blockCount, blocksOf, materialsPresent, mpmTiming, particleBounds, resolveGrid, restSpeeds, restSubsteps, volumeScale, type MpmGrid, type MpmSpec, type MpmTiming } from './spec';

export interface MpmParticles {
  count: number;
  /** xyz per particle. Seed them about 2 per cell per axis (spacing dx / 2): `solver.spacing` is that. */
  P: Float32Array;
  /** (type, a, b, c) per particle, see spec.ts. */
  mat: Float32Array;
  /** Straight sRGB rgba per particle (default: a colour per material). */
  color?: Float32Array;
  /** Point size per particle (default 0.6 x the cell size). */
  size?: Float32Array;
  /** Start velocity xyz per particle (default 0). */
  vel?: Float32Array;
  /** (toId or -1, rule + 4 x recolour, threshold, spread) per particle: what it turns into (default: nothing), see spec.ts. */
  matTo?: Float32Array;
}

/** Things in the way: the objects (their meshes, and where they are at the start), what they do to the material, and where they are at every frame. */
export interface MpmThings {
  parts: ThingPart[];
  frames: ThingFrames;
  /** 0 = the material slides along an object, 1 = it sticks. */
  grip: number;
  /** 1 = a moving object pushes the material as fast as it goes, 0 = it is only an obstacle. */
  push: number;
}

export interface MpmSnapshot {
  pv: GPUBuffer;
  md: GPUBuffer;
  cf: GPUBuffer;
  /** matTo and the colours: both change when a particle turns into another material. */
  mt: GPUBuffer;
  col: GPUBuffer;
  /** Resting particles: the block stamps, which belong to the state. */
  bs?: GPUBuffer;
  step: number;
}

/** GPU bytes of the per-particle state a checkpoint keeps: (2 + 2 + 6 + 1 + 1) vec4 slots. */
export const MPM_BYTES_PER_PARTICLE = 192;

const store = () => GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
/** Most substeps in one submit (a card has a watchdog: longer asks are split into several submits). */
const MAX_SUBSTEPS_PER_SUBMIT = 512;
/**
 * The most work one submit may hold, in "particles + active grid cells" per substep, times the substeps. A phone card has a watchdog (about a
 * second or less, then the device is lost) and a page that waits for one long submit cannot paint or take a touch. 24 million is about a
 * quarter of a second on a middle phone card, so a submit stays far under both. A frame that costs more is split over several
 * submits with the page given a turn in between.
 */
export const SUBMIT_BUDGET = 24_000_000;

/** How many substeps one submit may hold for this many particles and grid cells (at least 1: one substep is the smallest piece). */
export function substepsPerSubmit(count: number, cells: number, budget = SUBMIT_BUDGET): number {
  return Math.max(1, Math.min(MAX_SUBSTEPS_PER_SUBMIT, Math.floor(budget / Math.max(1, count + cells))));
}

/** Block table entries hold a 15 bit epoch (1 .. EPOCH_END - 1) above a 17 bit slot. */
const EPOCH_END = 32768;

/** How many 4 x 4 x 4 blocks the particles' stencils touch at the start (the active work, for the submit budget). */
function initialBlocks(p: MpmParticles, g: MpmGrid): number {
  const [bx, by, bz] = blocksOf(g.dims);
  const seen = new Uint8Array(bx * by * bz);
  let n = 0;
  for (let i = 0; i < p.count; i++) {
    const q = [0, 1, 2].map((k) => Math.floor((p.P[i * 3 + k] - g.origin[k]) / g.dx - 0.5));
    if (!q.every((v, k) => Number.isFinite(v) && v >= 0 && v + 2 < g.dims[k])) continue;
    for (let z = q[2] >> 2; z <= (q[2] + 2) >> 2; z++)
      for (let y = q[1] >> 2; y <= (q[1] + 2) >> 2; y++)
        for (let x = q[0] >> 2; x <= (q[0] + 2) >> 2; x++) {
          const k = x + bx * (y + by * z);
          if (!seen[k]) {
            seen[k] = 1;
            n++;
          }
        }
  }
  return n;
}

/** Let the page paint and take input (a task of its own, not just a microtask). */
const breathe = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

const pipelines = new WeakMap<GPUDevice, Map<string, GPUComputePipeline>>();
function pipeline(device: GPUDevice, name: string, code: string): GPUComputePipeline {
  let m = pipelines.get(device);
  if (!m) pipelines.set(device, (m = new Map()));
  let p = m.get(name);
  if (!p) {
    p = device.createComputePipeline({ label: `mpm-${name}`, layout: 'auto', compute: { module: device.createShaderModule({ label: `mpm-${name}`, code }), entryPoint: 'main' } });
    m.set(name, p);
  }
  return p;
}

export class MpmSolver {
  readonly count: number;
  readonly grid: MpmGrid;
  readonly timing: MpmTiming;
  /** Frames are this many fixed substeps. Over a warn level the node can tell the user (it hits 64 on fine grids). */
  readonly substepsPerFrame: number;
  /** How far apart the particles are (the spec's spacing, or dx / 2: 2 per cell per axis). */
  readonly spacing: number;
  readonly width: number;
  readonly rows: number;
  readonly cap: number;
  /** True when the grid is sparse (the default); false = the dense fallback. */
  readonly sparse: boolean;
  /** True when still blocks go to sleep (the spec asks for it, the grid is sparse and the box is not huge). */
  readonly rest: boolean;
  /** Sparse: the most blocks (4 x 4 x 4 cells) the pool holds at once. 0 when dense. */
  readonly poolBlocks: number;
  /** Grid cells one substep works on, as far as the budget is concerned: the active cells (estimated from the start state), or the whole box when dense. */
  readonly workCells: number;
  /** Steps done since the start. */
  step = 0;
  /** Milliseconds spent in `advance` (encode + wait for the card). */
  stepMs = 0;
  /** Work allowed in one submit (see `SUBMIT_BUDGET`). Tests lower it; the numbers come out the same whatever it is. */
  budget = SUBMIT_BUDGET;
  /** The most substeps one submit held so far (tests, diagnostics). */
  maxSubmitSubsteps = 0;

  private readonly alloc: SimAlloc;
  private readonly pv: GPUBuffer;
  private readonly md: GPUBuffer;
  private readonly mt: GPUBuffer;
  private readonly cf: GPUBuffer;
  private readonly col: GPUBuffer;
  private readonly ga: GPUBuffer;
  private readonly gv: GPUBuffer;
  /** Sparse grid only: 8 control words (block count / indirect args / epoch / overflow / peak) then the block table; the active block list. */
  private readonly bt: GPUBuffer | null = null;
  private readonly list: GPUBuffer | null = null;
  /** Resting particles: one word per block of the box, the stamp (see MARK_REST). */
  private readonly bs: GPUBuffer | null = null;
  private readonly gMark: GPUBindGroup | null = null;
  private epoch = 1;
  private readonly uni: GPUBuffer;
  private readonly outPos: GPUBuffer;
  private readonly outVel: GPUBuffer;
  private readonly outCol: GPUBuffer;
  private readonly expUni: GPUBuffer[];
  private readonly bufs: GPUBuffer[];
  private readonly gP2g: GPUBindGroup;
  private readonly gGrid: GPUBindGroup;
  private readonly gG2p: GPUBindGroup;
  /** One bind group per export mode: 0 everything, 1 liquid only, 2 everything else. */
  private readonly gExport: GPUBindGroup[];
  /** Things in the way (null when none are wired: then no pass of the step changes). */
  private readonly things: { cfg: MpmThings; n: number; atlas: GPUTexture; stat: GPUBuffer; rec: GPUBuffer; ctr: GPUBuffer; recData: Float32Array; gGrid: GPUBindGroup; gG2p: GPUBindGroup; gP2g: GPUBindGroup | null } | null = null;
  private readonly initial: { pv: Float32Array; md: Float32Array; cf: Float32Array; mt: Float32Array; col: Float32Array };
  private gone = false;

  constructor(
    readonly device: GPUDevice,
    readonly spec: MpmSpec,
    particles: MpmParticles,
    alloc?: SimAlloc,
    things: MpmThings | null = null,
    opts: { dense?: boolean } = {},
  ) {
    this.alloc = alloc ?? uncountedAlloc(device);
    const n = Math.max(1, particles.count);
    this.count = particles.count;
    this.sparse = opts.dense !== true;
    this.rest = this.sparse && spec.rest === true;
    this.grid = resolveGrid(spec, particleBounds(particles.P, particles.count), { dense: !this.sparse });
    const present = materialsPresent(particles.mat, particles.count, particles.matTo);
    this.timing = mpmTiming(spec, this.grid, present);
    this.substepsPerFrame = this.timing.substepsPerFrame;
    this.spacing = spec.spacing > 0 ? spec.spacing : this.grid.dx / 2;
    const vscale = volumeScale(spec, this.grid);
    const pointSize = spec.spacing > 0 ? 1.2 * spec.spacing : 0.6 * this.grid.dx;
    this.width = gpuPointsWidth(n);
    this.rows = gpuPointsRows(n, this.width);
    this.cap = this.width * this.rows;
    const mk = (label: string, size: number, usage: number) => this.alloc.create({ label: `mpm ${label}`, size: Math.max(16, size), usage });
    const g = this.grid;
    this.pv = mk('pos vel', n * 32, store());
    this.md = mk('material', n * 32, store());
    this.cf = mk('C F stress', n * 96, store());
    this.mt = mk('material change', n * 16, store());
    this.col = mk('colour', this.cap * 16, store());
    let poolCells = g.cells;
    const restOn = this.rest && blockCount(g.dims) * 4 <= (device.limits?.maxStorageBufferBindingSize ?? 134217728);
    this.rest = restOn;
    if (this.sparse) {
      const limit = Math.floor((device.limits?.maxStorageBufferBindingSize ?? 134217728) / 2048);
      this.poolBlocks = Math.max(1, Math.min(blockCount(g.dims), particles.count * 8, MAX_POOL_BLOCKS, limit));
      poolCells = this.poolBlocks * 64;
      const initial = initialBlocks(particles, g);
      this.workCells = Math.min(g.cells, 64 * Math.min(this.poolBlocks, 4 * initial + 64));
      this.bt = mk('block table', (blockCount(g.dims) + 8) * 4, store() | GPUBufferUsage.INDIRECT);
      this.list = mk('active blocks', this.poolBlocks * 4, store());
    } else {
      this.poolBlocks = 0;
      this.workCells = g.cells;
    }
    this.ga = mk('grid momentum', poolCells * 32, store());
    this.gv = mk('grid velocity', poolCells * 32, store());
    this.uni = mk('uniforms', UNIFORM_BYTES, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    this.outPos = mk('out pos', this.cap * 16, store());
    this.outVel = mk('out vel', this.cap * 16, store());
    this.outCol = mk('out colour', this.cap * 16, store());
    this.expUni = [0, 1, 2].map((m) => mk(`export uniforms ${m}`, 16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST));
    this.bufs = [this.pv, this.md, this.cf, this.mt, this.col, this.ga, this.gv, this.uni, this.outPos, this.outVel, this.outCol, ...this.expUni];
    if (this.bt && this.list) this.bufs.push(this.bt, this.list);
    if (this.rest) {
      this.bs = mk('sleeping blocks', blockCount(g.dims) * 4, store());
      this.bufs.push(this.bs);
    }

    // initial state
    const pvA = new Float32Array(n * 8);
    const mdA = new Float32Array(n * 8);
    const cfA = new Float32Array(n * 24);
    const colA = new Float32Array(this.cap * 4);
    const mtA = new Float32Array(n * 4).fill(-1);
    for (let i = 0; i < particles.count; i++) {
      const type = Math.max(0, Math.min(MAT_COUNT - 1, Math.round(particles.mat[i * 4])));
      pvA[i * 8] = particles.P[i * 3];
      pvA[i * 8 + 1] = particles.P[i * 3 + 1];
      pvA[i * 8 + 2] = particles.P[i * 3 + 2];
      pvA[i * 8 + 3] = particles.size ? particles.size[i] : pointSize;
      if (particles.vel) {
        pvA[i * 8 + 4] = particles.vel[i * 3];
        pvA[i * 8 + 5] = particles.vel[i * 3 + 1];
        pvA[i * 8 + 6] = particles.vel[i * 3 + 2];
      }
      for (let k = 0; k < 4; k++) mdA[i * 8 + k] = particles.mat[i * 4 + k] ?? 0;
      if (this.rest) mdA[i * 8 + 3] = 0; // the last slot is the sleep flag
      mdA[i * 8 + 4] = 1; // Jp / damage
      mdA[i * 8 + 5] = vscale; // the volume this particle covers (units of (dx/2)^3)
      cfA[i * 24 + 12] = 1; // F = I (columns at slots 3..5)
      cfA[i * 24 + 17] = 1;
      cfA[i * 24 + 22] = 1;
      if (particles.matTo) for (let k = 0; k < 4; k++) mtA[i * 4 + k] = particles.matTo[i * 4 + k];
      for (let k = 0; k < 4; k++) colA[i * 4 + k] = particles.color ? particles.color[i * 4 + k] : MAT_COLOR[type][k];
    }
    this.initial = { pv: pvA, md: mdA, cf: cfA, mt: mtA, col: colA };
    const dtBits = new Uint32Array(new Float32Array([this.timing.dt]).buffer)[0];
    this.expUni.forEach((b, m) => this.device.queue.writeBuffer(b, 0, new Uint32Array([this.count, this.cap, m, this.rest ? dtBits : 0])));
    this.writeUniforms(present);

    const bg = (p: GPUComputePipeline, bufs: GPUBuffer[]) => device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: bufs.map((buffer, binding) => ({ binding, resource: { buffer } })) });
    if (this.sparse && this.rest) {
      const bt = this.bt!;
      const bs = this.bs!;
      this.gMark = bg(pipeline(device, 'rmark', SPARSE_REST.MARK), [this.uni, this.pv, bt, this.list!, this.md, this.cf, this.mt, bs]);
      this.gP2g = bg(pipeline(device, 'rp2g', SPARSE_REST.P2G), [this.uni, this.pv, this.md, this.cf, this.ga, bt]);
      this.gGrid = device.createBindGroup({
        layout: pipeline(device, 'rgrid', SPARSE_REST.GRID).getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: this.uni } }, { binding: 1, resource: { buffer: this.ga } }, { binding: 2, resource: { buffer: this.gv } }, { binding: 7, resource: { buffer: this.list! } }],
      });
      this.gG2p = device.createBindGroup({
        layout: pipeline(device, 'rg2p', SPARSE_REST.G2P).getBindGroupLayout(0),
        entries: [this.uni, this.pv, this.md, this.cf, this.gv, this.mt, this.col].map((buffer, binding) => ({ binding, resource: { buffer } })).concat([{ binding: 8, resource: { buffer: bt } }, { binding: 9, resource: { buffer: bs } }]),
      });
    } else if (this.sparse) {
      const bt = this.bt!;
      this.gMark = bg(pipeline(device, 'smark', SPARSE.MARK), [this.uni, this.pv, bt, this.list!]);
      this.gP2g = bg(pipeline(device, 'sp2g', SPARSE.P2G), [this.uni, this.pv, this.md, this.cf, this.ga, bt]);
      this.gGrid = device.createBindGroup({
        layout: pipeline(device, 'sgrid', SPARSE.GRID).getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: this.uni } }, { binding: 1, resource: { buffer: this.ga } }, { binding: 2, resource: { buffer: this.gv } }, { binding: 7, resource: { buffer: this.list! } }],
      });
      this.gG2p = device.createBindGroup({
        layout: pipeline(device, 'sg2p', SPARSE.G2P).getBindGroupLayout(0),
        entries: [this.uni, this.pv, this.md, this.cf, this.gv, this.mt, this.col].map((buffer, binding) => ({ binding, resource: { buffer } })).concat([{ binding: 8, resource: { buffer: bt } }]),
      });
    } else {
      this.gP2g = bg(pipeline(device, 'p2g', P2G), [this.uni, this.pv, this.md, this.cf, this.ga]);
      this.gGrid = bg(pipeline(device, 'grid', GRID), [this.uni, this.ga, this.gv]);
      this.gG2p = bg(pipeline(device, 'g2p', G2P), [this.uni, this.pv, this.md, this.cf, this.gv, this.mt, this.col]);
    }
    this.gExport = this.expUni.map((u) => bg(this.exportPipeline(), [u, this.pv, this.outPos, this.outVel, this.md, this.col, this.outCol, ...(this.rest ? [this.bt!, this.cf] : [])]));
    if (things && things.parts.length > 0) this.things = this.makeThings(things);
    this.reset();
  }

  /** Distance fields (built on the processor, cached by mesh), the atlas texture, the uniform, the substep records and the two bind groups. */
  private makeThings(cfg: MpmThings): NonNullable<MpmSolver['things']> {
    if (!this.alloc.createTexture) throw new Error('mpm: things in the way need the app GPU allocator');
    const device = this.device;
    const dx = this.grid.dx;
    const parts = cfg.parts.slice(0, MAX_THINGS);
    const sdfs = parts.map((part) => {
      const pose = poseOf(part.matrix);
      const scale = sizeOf(pose);
      const b = part.mesh.bounds;
      const longest = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
      return sdfFor(part.mesh, voxelFor(longest, dx / scale));
    });
    const atlasData = packAtlas(sdfs);
    const atlas = this.alloc.createTexture({ label: 'mpm things field', size: atlasData.size, dimension: '3d', format: 'r32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: atlas }, atlasData.data as unknown as BufferSource, { bytesPerRow: atlasData.size[0] * 4, rowsPerImage: atlasData.size[1] }, atlasData.size);
    const stat = this.alloc.create({ label: 'mpm things uniform', size: 16 * (1 + MAX_THINGS * 3), usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const rec = this.alloc.create({ label: 'mpm things records', size: MAX_SUBSTEPS_PER_SUBMIT * RECORD_V4 * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const ctr = this.alloc.create({ label: 'mpm things step counter', size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const st = new Float32Array(4 * (1 + MAX_THINGS * 3));
    st.set([parts.length, Math.max(0, Math.min(1, cfg.grip)), Math.max(0, Math.min(4, cfg.push)), SKIN_CELLS * dx], 0);
    sdfs.forEach((sdf, o) => {
      const k = 4 + o * 12;
      st.set([sdf.lo[0], sdf.lo[1], sdf.lo[2], sdf.voxel, sdf.dims[0], sdf.dims[1], sdf.dims[2], o * atlasData.slot, sdf.open ? SHELL_HALF_CELLS * dx : 0, 0, 0, 0], k);
    });
    device.queue.writeBuffer(stat, 0, st);
    const bg = (p: GPUComputePipeline, entries: GPUBindGroupEntry[]) => device.createBindGroup({ layout: p.getBindGroupLayout(0), entries });
    const sp = this.sparse;
    const rest = this.rest;
    const gridPipe = rest ? pipeline(device, 'rgrid-things', SPARSE_REST.GRID_THINGS) : sp ? pipeline(device, 'sgrid-things', SPARSE.GRID_THINGS) : pipeline(device, 'grid-things', GRID_THINGS);
    const gGrid = bg(gridPipe, [
      { binding: 0, resource: { buffer: this.uni } },
      { binding: 1, resource: { buffer: this.ga } },
      { binding: 2, resource: { buffer: this.gv } },
      { binding: 3, resource: { buffer: stat } },
      { binding: 4, resource: { buffer: rec } },
      ...(rest ? [] : [{ binding: 5, resource: { buffer: ctr } }]),
      { binding: 6, resource: atlas.createView({ dimension: '3d' }) },
      ...(sp ? [{ binding: 7, resource: { buffer: this.list! } }] : []),
      ...(rest ? [{ binding: 9, resource: { buffer: this.bt! } }] : []),
    ]);
    // with resting particles the step counter is the one in the block table, so the g2p pass has no counter of its own
    const g2pBufs: { binding: number; resource: { buffer: GPUBuffer } }[] = [this.uni, this.pv, this.md, this.cf, this.gv, this.mt, this.col].map((buffer, binding) => ({ binding, resource: { buffer } }));
    if (!rest) g2pBufs.push({ binding: 7, resource: { buffer: ctr } });
    if (sp) g2pBufs.push({ binding: 8, resource: { buffer: this.bt! } });
    if (rest) g2pBufs.push({ binding: 9, resource: { buffer: this.bs! } });
    const g2pPipe = rest ? pipeline(device, 'rg2p-things', SPARSE_REST.G2P_THINGS) : sp ? pipeline(device, 'sg2p-things', SPARSE.G2P_THINGS) : pipeline(device, 'g2p-things', G2P_THINGS);
    const gG2p = bg(g2pPipe, g2pBufs);
    // a sleeping particle close to a thing wakes its block: the p2g pass of the resting variant looks at the things
    const gP2g = rest
      ? bg(pipeline(device, 'rp2g-things', SPARSE_REST.P2G_THINGS), [
          { binding: 0, resource: { buffer: this.uni } },
          { binding: 1, resource: { buffer: this.pv } },
          { binding: 2, resource: { buffer: this.md } },
          { binding: 3, resource: { buffer: this.cf } },
          { binding: 4, resource: { buffer: this.ga } },
          { binding: 5, resource: { buffer: this.bt! } },
          { binding: 6, resource: { buffer: this.bs! } },
          { binding: 7, resource: { buffer: stat } },
          { binding: 8, resource: { buffer: rec } },
        ])
      : null;
    return { cfg, n: parts.length, atlas, stat, rec, ctr, recData: new Float32Array(MAX_SUBSTEPS_PER_SUBMIT * RECORD_V4 * 4), gGrid, gG2p, gP2g };
  }

  private exportPipeline(): GPUComputePipeline {
    return this.rest ? pipeline(this.device, 'rexport', EXPORT_REST) : pipeline(this.device, 'export', EXPORT);
  }

  /** How many objects are in the way (0 = none). */
  get thingCount(): number {
    return this.things?.n ?? 0;
  }

  private writeUniforms(present: number[]): void {
    const s = this.spec;
    const g = this.grid;
    const t = this.timing;
    const buf = new ArrayBuffer(UNIFORM_BYTES);
    const f = new Float32Array(buf);
    const u = new Uint32Array(buf);
    u.set([this.count, g.dims[0], g.dims[1], g.dims[2]], 0);
    f.set([g.origin[0], g.origin[1], g.origin[2], g.dx], 4);
    f.set([t.dt, MPM_SPEED * t.speedScale, s.floorY, s.floorOn ? 1 : 0], 8);
    f.set([0, -s.gravity, 0, Math.max(0, s.floorFriction)], 12);
    const anyFlip = present[0] > 0.001 ? 1 : 0;
    const ymin = s.floorOn ? Math.max(g.boxLo[1], s.floorY) : g.boxLo[1];
    f.set([g.boxLo[0], ymin, g.boxLo[2], anyFlip], 16);
    f.set([g.boxHi[0], g.boxHi[1], g.boxHi[2], (0.8 * g.dx) / t.dt], 20);
    if (this.sparse) {
      const [bx, by, bz] = blocksOf(g.dims);
      u.set([this.poolBlocks, bx, by, bz], 24);
    }
    if (this.rest) {
      const v = restSpeeds(s, g.dx);
      u.set([1, 0, restSubsteps(t.dt), 0], 28);
      f.set([v.solid, v.liquid, 0, 0], 32);
    }
    this.device.queue.writeBuffer(this.uni, 0, buf);
  }

  /** Back to the start state (step 0). The grid is already zero (the grid pass clears what it reads). */
  reset(): void {
    this.device.queue.writeBuffer(this.pv, 0, this.initial.pv as BufferSource);
    this.device.queue.writeBuffer(this.md, 0, this.initial.md as BufferSource);
    this.device.queue.writeBuffer(this.cf, 0, this.initial.cf as BufferSource);
    this.device.queue.writeBuffer(this.mt, 0, this.initial.mt as BufferSource);
    this.device.queue.writeBuffer(this.col, 0, this.initial.col as BufferSource);
    if (this.bs) {
      const enc = this.device.createCommandEncoder({ label: 'mpm reset sleepers' });
      enc.clearBuffer(this.bs);
      this.device.queue.submit([enc.finish()]);
    }
    this.step = 0;
    if (this.rest) this.device.queue.writeBuffer(this.bt!, 24, new Uint32Array([0, 0]));
  }

  /**
   * Run `n` more substeps. They are submitted in pieces that each stay inside the work budget (`SUBMIT_BUDGET`); between two pieces the
   * card is waited for and the page gets a turn. The pieces run in order on the same queue, so the result is the same however they are cut.
   * Resolves when the card is done.
   */
  async advance(n: number): Promise<void> {
    if (this.gone || n <= 0 || this.count === 0) return;
    const t0 = performance.now();
    const [px, py] = dispatchSize(this.count);
    const sp = this.sparse;
    const [gx, gy] = dispatchSize(sp ? 1 : this.grid.cells);
    const th = this.things;
    const rest = this.rest;
    const mark = rest ? pipeline(this.device, 'rmark', SPARSE_REST.MARK) : sp ? pipeline(this.device, 'smark', SPARSE.MARK) : null;
    const p2g = rest ? (th ? pipeline(this.device, 'rp2g-things', SPARSE_REST.P2G_THINGS) : pipeline(this.device, 'rp2g', SPARSE_REST.P2G)) : sp ? pipeline(this.device, 'sp2g', SPARSE.P2G) : pipeline(this.device, 'p2g', P2G);
    const grid = rest
      ? pipeline(this.device, th ? 'rgrid-things' : 'rgrid', th ? SPARSE_REST.GRID_THINGS : SPARSE_REST.GRID)
      : sp
        ? pipeline(this.device, th ? 'sgrid-things' : 'sgrid', th ? SPARSE.GRID_THINGS : SPARSE.GRID)
        : th
          ? pipeline(this.device, 'grid-things', GRID_THINGS)
          : pipeline(this.device, 'grid', GRID);
    const g2p = rest
      ? pipeline(this.device, th ? 'rg2p-things' : 'rg2p', th ? SPARSE_REST.G2P_THINGS : SPARSE_REST.G2P)
      : sp
        ? pipeline(this.device, th ? 'sg2p-things' : 'sg2p', th ? SPARSE.G2P_THINGS : SPARSE.G2P)
        : th
          ? pipeline(this.device, 'g2p-things', G2P_THINGS)
          : pipeline(this.device, 'g2p', G2P);
    const gGrid = th ? th.gGrid : this.gGrid;
    const gG2p = th ? th.gG2p : this.gG2p;
    const gP2g = th?.gP2g ?? this.gP2g;
    let left = n;
    const per = substepsPerSubmit(this.count, this.workCells, this.budget);
    while (left > 0) {
      const k = Math.min(per, MAX_SUBSTEPS_PER_SUBMIT, left);
      this.maxSubmitSubsteps = Math.max(this.maxSubmitSubsteps, k);
      if (th) {
        // one record per substep (where every object is and how fast it moves), and the counter that picks the record: both are written
        // before the submit, so each submit starts at record 0
        writeRecords(th.recData, th.cfg.frames, th.n, this.step, k, this.substepsPerFrame, this.timing.dt);
        this.device.queue.writeBuffer(th.rec, 0, th.recData as unknown as BufferSource, 0, k * RECORD_V4 * 4);
        this.device.queue.writeBuffer(th.ctr, 0, new Uint32Array([0, 0, 0, 0]));
      }
      const enc = this.device.createCommandEncoder({ label: 'mpm steps' });
      if (sp) {
        // block table entries carry a 15 bit epoch (one per substep): when it would wrap, start over on a cleared table
        if (this.epoch + k >= EPOCH_END) {
          enc.clearBuffer(this.bt!, 32);
          this.epoch = 1;
        }
        // count 0, indirect args (1, 1), epoch: the g2p pass of every substep zeroes the count and moves the epoch on
        this.device.queue.writeBuffer(this.bt!, 0, new Uint32Array([0, 1, 1, this.epoch]));
        this.epoch += k;
        // resting particles: the substep counters (see MARK_REST) and the step this submit started at (the things' records are indexed from it)
        if (rest) {
          this.device.queue.writeBuffer(this.bt!, 24, new Uint32Array([this.step, this.step]));
          this.device.queue.writeBuffer(this.uni, 116, new Uint32Array([this.step]));
        }
      }
      const pass = enc.beginComputePass({ label: 'mpm steps' });
      for (let j = 0; j < k; j++) {
        if (mark) {
          pass.setPipeline(mark);
          pass.setBindGroup(0, this.gMark!);
          pass.dispatchWorkgroups(px, py);
        }
        pass.setPipeline(p2g);
        pass.setBindGroup(0, gP2g);
        pass.dispatchWorkgroups(px, py);
        pass.setPipeline(grid);
        pass.setBindGroup(0, gGrid);
        if (sp) pass.dispatchWorkgroupsIndirect(this.bt!, 0);
        else pass.dispatchWorkgroups(gx, gy);
        pass.setPipeline(g2p);
        pass.setBindGroup(0, gG2p);
        pass.dispatchWorkgroups(px, py);
      }
      pass.end();
      this.device.queue.submit([enc.finish()]);
      this.step += k;
      left -= k;
      await this.device.queue.onSubmittedWorkDone();
      if (left > 0) await breathe();
    }
    this.stepMs += performance.now() - t0;
  }

  /**
   * Copy position (xyz size), colour and velocity (xyz age) into the output textures (`width` x `rows`, rgba32float). `t` gets everything;
   * `liquid` and `solids` (given only when those outputs are wired) get the liquid points and all the others, the rest of each at size 0
   * and alpha 0. The kind of a point is read from the live material state here, so a point that changed material moves with it. The
   * extra sets cost one more small pass each and nothing when not asked for.
   */
  copyToTextures(t: PointsGpuTextures, extra: { liquid?: PointsGpuTextures | null; solids?: PointsGpuTextures | null } = {}): void {
    const [x, y] = dispatchSize(this.cap);
    const enc = this.device.createCommandEncoder({ label: 'mpm output' });
    const bytesPerRow = this.rows > 1 ? this.width * 16 : undefined;
    const size = [this.width, this.rows, 1];
    const one = (buf: GPUBuffer, tex: GPUTexture) => enc.copyBufferToTexture({ buffer: buf, bytesPerRow, rowsPerImage: this.rows }, { texture: tex }, size);
    const set = (mode: number, tex: PointsGpuTextures) => {
      const pass = enc.beginComputePass({ label: 'mpm export' });
      pass.setPipeline(this.exportPipeline());
      pass.setBindGroup(0, this.gExport[mode]);
      pass.dispatchWorkgroups(x, y);
      pass.end();
      one(this.outPos, tex.pos);
      one(mode === 0 ? this.col : this.outCol, tex.col);
      if (tex.vel) one(this.outVel, tex.vel);
    };
    set(0, t);
    if (extra.liquid) set(1, extra.liquid);
    if (extra.solids) set(2, extra.solids);
    this.device.queue.submit([enc.finish()]);
  }

  /** Sparse grid diagnostics (tests, benchmarks): the most blocks active in one substep so far, and blocks that did not fit the pool (0 = nothing was lost). */
  async activity(): Promise<{ peakBlocks: number; overflow: number }> {
    if (!this.bt) return { peakBlocks: 0, overflow: 0 };
    const stage = this.alloc.create({ label: 'mpm control read', size: 32, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    try {
      const enc = this.device.createCommandEncoder({ label: 'mpm control read' });
      enc.copyBufferToBuffer(this.bt, 0, stage, 0, 32);
      this.device.queue.submit([enc.finish()]);
      await settleGpu(this.device, stage.mapAsync(GPUMapMode.READ));
      const w = new Uint32Array(stage.getMappedRange().slice(0));
      stage.unmap();
      return { peakBlocks: w[5], overflow: w[4] };
    } finally {
      this.alloc.destroy(stage);
    }
  }

  /** Cache form of the current picture: 12 bytes per slot (half floats x y z size, 8 bit rgba), same as Simulate Points stores. */
  async readPacked(): Promise<Uint32Array> {
    const [x, y] = dispatchSize(this.cap);
    const enc = this.device.createCommandEncoder({ label: 'mpm output for cache' });
    const pass = enc.beginComputePass({ label: 'mpm export' });
    pass.setPipeline(this.exportPipeline());
    pass.setBindGroup(0, this.gExport[0]);
    pass.dispatchWorkgroups(x, y);
    pass.end();
    this.device.queue.submit([enc.finish()]);
    return packState(this.device, this.alloc, this.outPos, this.col, this.cap);
  }

  /** What each particle is made of right now, for the cache: one byte per slot, four to a word (`ceil(cap / 4)` words). */
  async readMaterials(): Promise<Uint32Array> {
    const words = Math.ceil(this.cap / 4);
    const bytes = Math.max(16, words * 4);
    const mk = (label: string, usage: number) => this.alloc.create({ label: `mpm ${label}`, size: bytes, usage });
    const out = mk('material bytes', GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    const stage = mk('material bytes read', GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
    try {
      const p = pipeline(this.device, 'matpack', MATPACK);
      const group = this.device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [this.expUni[0], this.md, out].map((buffer, binding) => ({ binding, resource: { buffer } })) });
      const [x, y] = dispatchSize(words);
      const enc = this.device.createCommandEncoder({ label: 'mpm materials for cache' });
      const pass = enc.beginComputePass({ label: 'mpm material bytes' });
      pass.setPipeline(p);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(x, y);
      pass.end();
      enc.copyBufferToBuffer(out, 0, stage, 0, bytes);
      this.device.queue.submit([enc.finish()]);
      await settleGpu(this.device, stage.mapAsync(GPUMapMode.READ));
      const res = new Uint32Array(stage.getMappedRange().slice(0, words * 4));
      stage.unmap();
      return res;
    } finally {
      this.alloc.destroy(out);
      this.alloc.destroy(stage);
    }
  }

  snapshot(): MpmSnapshot {
    const mk = (label: string, size: number) => this.alloc.create({ label: `mpm checkpoint ${label}`, size: Math.max(16, size), usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    const n = Math.max(1, this.count);
    const s: MpmSnapshot = { pv: mk('pos vel', n * 32), md: mk('material', n * 32), cf: mk('C F stress', n * 96), mt: mk('material change', n * 16), col: mk('colour', n * 16), step: this.step };
    if (this.bs) s.bs = mk('sleeping blocks', this.bs.size);
    const enc = this.device.createCommandEncoder({ label: 'mpm checkpoint' });
    enc.copyBufferToBuffer(this.pv, 0, s.pv, 0, n * 32);
    enc.copyBufferToBuffer(this.md, 0, s.md, 0, n * 32);
    enc.copyBufferToBuffer(this.cf, 0, s.cf, 0, n * 96);
    enc.copyBufferToBuffer(this.mt, 0, s.mt, 0, n * 16);
    enc.copyBufferToBuffer(this.col, 0, s.col, 0, n * 16);
    if (this.bs && s.bs) enc.copyBufferToBuffer(this.bs, 0, s.bs, 0, this.bs.size);
    this.device.queue.submit([enc.finish()]);
    return s;
  }

  restore(s: MpmSnapshot): void {
    const n = Math.max(1, this.count);
    const enc = this.device.createCommandEncoder({ label: 'mpm restore' });
    enc.copyBufferToBuffer(s.pv, 0, this.pv, 0, n * 32);
    enc.copyBufferToBuffer(s.md, 0, this.md, 0, n * 32);
    enc.copyBufferToBuffer(s.cf, 0, this.cf, 0, n * 96);
    enc.copyBufferToBuffer(s.mt, 0, this.mt, 0, n * 16);
    enc.copyBufferToBuffer(s.col, 0, this.col, 0, n * 16);
    if (this.bs && s.bs) enc.copyBufferToBuffer(s.bs, 0, this.bs, 0, this.bs.size);
    this.device.queue.submit([enc.finish()]);
    this.step = s.step;
    if (this.rest) this.device.queue.writeBuffer(this.bt!, 24, new Uint32Array([s.step, s.step]));
  }

  /**
   * The whole particle state on the processor, packed in one block (`MPM_BYTES_PER_PARTICLE` bytes a particle: position and velocity,
   * material, C / F / stress, material change, colour). The step is not in it: the caller keeps it (`step`). With `writeState` this is how a
   * stored simulation continues on a new card after the old one was lost (a phone drops the card when the app is in the background).
   */
  async readState(): Promise<Uint8Array> {
    const n = Math.max(1, this.count);
    const parts = this.stateParts(n);
    const stages = parts.map(([, size]) => this.alloc.create({ label: 'mpm state read', size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }));
    try {
      const enc = this.device.createCommandEncoder({ label: 'mpm state read' });
      parts.forEach(([b, size], i) => enc.copyBufferToBuffer(b, 0, stages[i], 0, size));
      this.device.queue.submit([enc.finish()]);
      const out = new Uint8Array(this.stateBytes(n));
      let at = 0;
      for (let i = 0; i < stages.length; i++) {
        await settleGpu(this.device, stages[i].mapAsync(GPUMapMode.READ));
        out.set(new Uint8Array(stages[i].getMappedRange()), at);
        stages[i].unmap();
        at += parts[i][1];
      }
      return out;
    } finally {
      for (const s of stages) this.alloc.destroy(s);
    }
  }

  /** The buffers a stored state holds, in order (the resting blocks' records last, when resting is on). */
  private stateParts(n: number): [GPUBuffer, number][] {
    const parts: [GPUBuffer, number][] = [[this.pv, n * 32], [this.md, n * 32], [this.cf, n * 96], [this.mt, n * 16], [this.col, n * 16]];
    if (this.bs) parts.push([this.bs, this.bs.size]);
    return parts;
  }

  /** Bytes of a stored state (`readState`). */
  stateBytes(n = Math.max(1, this.count)): number {
    return n * MPM_BYTES_PER_PARTICLE + (this.bs ? this.bs.size : 0);
  }

  /** Put a state from `readState` back (same particles) and say which step it is. */
  writeState(data: Uint8Array, step: number): void {
    const n = Math.max(1, this.count);
    if (data.byteLength !== this.stateBytes(n)) throw new Error(`mpm: stored state has ${data.byteLength} bytes, expected ${this.stateBytes(n)}`);
    let at = 0;
    for (const [b, size] of this.stateParts(n)) {
      this.device.queue.writeBuffer(b, 0, data as unknown as BufferSource, at, size); // (offset and size count bytes of this Uint8Array view)
      at += size;
    }
    this.step = step;
  }

  freeSnapshot(s: MpmSnapshot): void {
    for (const b of [s.pv, s.md, s.cf, s.mt, s.col]) this.alloc.destroy(b);
    if (s.bs) this.alloc.destroy(s.bs);
  }

  /** GPU bytes one checkpoint holds beyond the particles' own (the sleeping blocks' records). */
  get snapshotExtraBytes(): number {
    return this.bs ? this.bs.size : 0;
  }

  /** How many particles are asleep right now (tests, benchmarks; reads the card). */
  async sleepers(): Promise<number> {
    if (!this.rest) return 0;
    const n = Math.max(1, this.count);
    const stage = this.alloc.create({ label: 'mpm sleep read', size: n * 32, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    try {
      const enc = this.device.createCommandEncoder({ label: 'mpm sleep read' });
      enc.copyBufferToBuffer(this.md, 0, stage, 0, n * 32);
      this.device.queue.submit([enc.finish()]);
      await settleGpu(this.device, stage.mapAsync(GPUMapMode.READ));
      const w = new Float32Array(stage.getMappedRange().slice(0));
      stage.unmap();
      let c = 0;
      for (let i = 0; i < this.count; i++) if (w[i * 8 + 3] < -0.5) c++;
      return c;
    } finally {
      this.alloc.destroy(stage);
    }
  }

  /** The particles on the processor (tests, cache, debugging): pos xyz size and vel xyz age per particle, plus the raw state bytes. */
  async read(): Promise<{ pos: Float32Array; vel: Float32Array; raw: Uint8Array }> {
    const n = Math.max(1, this.count);
    const sizes = [n * 32, n * 32, n * 96];
    const src = [this.pv, this.md, this.cf];
    const stages = sizes.map((s) => this.alloc.create({ label: 'mpm read', size: s, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }));
    try {
      const enc = this.device.createCommandEncoder({ label: 'mpm read' });
      src.forEach((b, i) => enc.copyBufferToBuffer(b, 0, stages[i], 0, sizes[i]));
      this.device.queue.submit([enc.finish()]);
      const parts: Uint8Array[] = [];
      for (const s of stages) {
        await settleGpu(this.device, s.mapAsync(GPUMapMode.READ));
        parts.push(new Uint8Array(s.getMappedRange().slice(0)));
        s.unmap();
      }
      const raw = new Uint8Array(parts[0].length + parts[1].length + parts[2].length);
      raw.set(parts[0], 0);
      raw.set(parts[1], parts[0].length);
      raw.set(parts[2], parts[0].length + parts[1].length);
      const pvF = new Float32Array(parts[0].buffer);
      const pos = new Float32Array(this.count * 4);
      const vel = new Float32Array(this.count * 4);
      for (let i = 0; i < this.count; i++)
        for (let k = 0; k < 4; k++) {
          pos[i * 4 + k] = pvF[i * 8 + k];
          vel[i * 4 + k] = pvF[i * 8 + 4 + k];
        }
      return { pos, vel, raw };
    } finally {
      for (const s of stages) this.alloc.destroy(s);
    }
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    for (const b of this.bufs) this.alloc.destroy(b);
    if (this.things) {
      for (const b of [this.things.stat, this.things.rec, this.things.ctr]) this.alloc.destroy(b);
      this.alloc.destroyTexture?.(this.things.atlas);
    }
  }
}
