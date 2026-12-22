/**
 * The Detailed (neural) cloth on the graphics card (design section 5.1 and 5.2): the buffers, the packed weights, the kernels `aero`,
 * `prepare`, `grad`, `reduce`, `encode`, `block`, `pool`, `scale`, `apply` and `finish`, and `NeuralClothGpu implements ClothStepper`: one
 * submit per small step (paced like Simulate Materials, lib/mpm/pace.ts) and one readback of the positions per frame. The stages can also be
 * driven one at a time (the tests do) and any buffer can be read back for inspection.
 *
 * Rules kept: every kernel reads at most 6 storage buffers (the WebGPU default is 8); one small WGSL module per kernel (wgsl.ts); pipelines
 * are compiled with `createComputePipelineAsync` and cached per device; every buffer comes from `gpu.scratch` and goes back in `dispose`;
 * buffer creation, pipeline creation and submits run inside error scopes, so a problem is a readable error, not a lost device.
 */
import { DeviceReplacedError, type Gpu, settleGpu } from '../../../gpu/gpu';
import { DutyPacer, type Pacer } from '../../mpm/pace';
import type { ClothStepper } from '../stepper';
import { MAX_COLLIDERS, type ClothCollider, type ClothFrame, type ClothSettings } from '../types';
import { lerpCollider, sampleWind } from './cpu';
import { STRAIN_ONSET } from './energy';
import { buildNeuralModel, type NeuralMaterial, type NeuralModel } from './model';
import { INITIAL_LOG_SCALE } from './network';
import { PACKED_LENGTH } from './pt';
import { f32, f64, packSnapshot, unpackSnapshot } from './snapshot';
import { KERNEL_SOURCES, NET_WIDTH, POOL_GROUP, WORKGROUP, type KernelName } from './wgsl';

/** Words per vertex in MESH_V (design said 14: the hinge list needs its own start and count). */
export const MESH_V_WORDS = 16;
/** The most mesh neighbours (self included) a vertex may have: the grid has at most 7. */
export const MAX_NEIGHBOURS = 8;
const NONE = 0xffffffff;
/** Collision surfaces kept per vertex. */
export const PLANES_PER_VERTEX = 4;

const U_HEADER = 28;
const U_FLOATS = U_HEADER + MAX_COLLIDERS * 8 * 4;

export type NeuralBufferName = 'x' | 'v' | 'vPrev' | 'y' | 'cand' | 'prop' | 'grad' | 'lastGrad' | 'lastUpdate' | 'dir' | 'planes' | 'wind' | 'pins' | 'globals' | 'hidden';

/** Which buffers each kernel binds (the binding numbers are fixed in wgsl.ts). */
const BINDINGS: Record<KernelName, readonly [number, 'mv' | 'me' | 'x' | 'c' | 'pl' | 'pin' | 'wind' | 'u' | 'w' | 'h' | 'g'][]> = {
  aero: [[0, 'mv'], [1, 'me'], [2, 'x'], [6, 'wind'], [7, 'u']],
  prepare: [[0, 'mv'], [2, 'x'], [3, 'c'], [4, 'pl'], [5, 'pin'], [7, 'u']],
  grad: [[0, 'mv'], [1, 'me'], [2, 'x'], [3, 'c'], [4, 'pl'], [7, 'u']],
  finish: [[2, 'x'], [3, 'c'], [7, 'u']],
  reduce: [[0, 'mv'], [3, 'c'], [10, 'g'], [7, 'u']],
  encode: [[0, 'mv'], [3, 'c'], [8, 'w'], [9, 'h'], [10, 'g'], [7, 'u']],
  block: [[0, 'mv'], [3, 'c'], [8, 'w'], [9, 'h'], [7, 'u']],
  pool: [[9, 'h'], [10, 'g'], [7, 'u']],
  scale: [[8, 'w'], [10, 'g'], [7, 'u']],
  apply: [[0, 'mv'], [3, 'c'], [5, 'pin'], [10, 'g'], [7, 'u']],
};

/** One iteration of the optimizer, in order (design 5.2). */
export const ITERATION: readonly KernelName[] = ['grad', 'reduce', 'encode', 'block', 'pool', 'scale', 'apply'];
const GROUPS: Partial<Record<KernelName, (n: number) => number>> = {
  reduce: () => 1,
  scale: () => 1,
  pool: (n) => Math.ceil(Math.ceil(n / POOL_GROUP) / WORKGROUP),
};

/** Milliseconds each kernel took to compile on this process (first use per device), for the report and the tests. */
export const neuralCompileMs: Record<string, number> = {};

const pipelines = new WeakMap<GPUDevice, Map<KernelName, Promise<GPUComputePipeline>>>();

/** The cached pipeline of a kernel (compiled once per device, asynchronously, inside an error scope). */
export function neuralPipeline(device: GPUDevice, name: KernelName): Promise<GPUComputePipeline> {
  let m = pipelines.get(device);
  if (!m) pipelines.set(device, (m = new Map()));
  let p = m.get(name);
  if (!p) {
    p = compile(device, name);
    m.set(name, p);
    p.catch(() => m!.delete(name)); // a failed compile is not cached
  }
  return p;
}

async function compile(device: GPUDevice, name: KernelName): Promise<GPUComputePipeline> {
  const t0 = performance.now();
  // The scope is popped in the same turn it is pushed (only the synchronous creates are inside it), so other users of the device are never
  // caught by it and several compiles in flight never interleave their scopes.
  device.pushErrorScope('validation');
  const module = device.createShaderModule({ label: `neural-cloth-${name}`, code: KERNEL_SOURCES[name] });
  const made = device.createComputePipelineAsync({ label: `neural-cloth-${name}`, layout: 'auto', compute: { module, entryPoint: 'main' } });
  made.catch(() => {});
  const scopeP = device.popErrorScope();
  let pipeline: GPUComputePipeline | null = null;
  let failure: unknown = null;
  try {
    pipeline = await made;
  } catch (e) {
    failure = e;
  }
  const scope = await scopeP;
  if (!pipeline || scope) {
    let detail = scope?.message ?? (failure instanceof Error ? failure.message : String(failure));
    try {
      const info = await module.getCompilationInfo();
      const errs = info.messages.filter((m) => m.type === 'error').map((m) => `line ${m.lineNum}: ${m.message}`);
      if (errs.length) detail = errs.slice(0, 4).join('; ');
    } catch { /* keep the first message */ }
    throw new Error(`Detailed cloth: the ${name} kernel did not compile (${detail})`);
  }
  neuralCompileMs[name] = performance.now() - t0;
  return pipeline;
}

const up16 = (n: number) => Math.max(16, Math.ceil(n / 16) * 16);

function writeCollider(f: Float32Array, base: number, c: ClothCollider): void {
  let kind = 0, radius = 0, offset = 0;
  let a: readonly number[] = [0, 0, 0], b: readonly number[] = [0, 0, 0], q: readonly number[] = [0, 0, 0, 1];
  switch (c.kind) {
    case 'sphere': kind = 0; radius = c.radius; a = c.center; break;
    case 'capsule': kind = 1; radius = c.radius; a = c.a; b = c.b; break;
    case 'box': kind = 2; a = c.center; b = c.half; q = c.rot ?? q; break;
    default: kind = 3; offset = c.offset; a = c.normal; break;
  }
  f.set([kind, radius, offset, 0, a[0], a[1], a[2], 0, b[0], b[1], b[2], 0, q[0], q[1], q[2], q[3]], base);
}

export interface NeuralGpuOptions {
  /** Network iterations per small step (shipped: 3 / 5 / 8 for Phone / Normal / High, see `NEURAL_ITERATIONS`; small steps: `neuralSubsteps`). Default 10. */
  iterations?: number;
  /** Override the fabric-derived material (look-gate tuning). */
  material?: NeuralMaterial;
  /** Keep the card's share of time under the live duty (lib/mpm/pace.ts) by waiting between small steps. Default true; it changes when steps run, never what they compute. */
  pace?: boolean;
  /** The pacer to use (default: the shared one of this device and duty). */
  pacer?: Pacer;
  /** The card's share of time (0..1) the default pacer allows. Default 0.5: a phone also has to draw the page. */
  duty?: number;
  /** Target time of one GPU submit in ms (default 12). Slices adapt to it: they start at one iteration and shrink or grow by the measured time. */
  sliceMs?: number;
  /** Fix the slice size to this many kernel passes (tests; 7 = one iteration). Absent: adaptive. */
  sliceKernels?: number;
  /** Clock for slice timing (tests). */
  clock?: () => number;
}

/** What the slicing measured (the panel's copyable line, the bench). */
export interface NeuralSliceStats {
  /** Submits made so far. */
  slices: number;
  /** The longest single submit, ms. */
  longestSliceMs: number;
  /** Mean ms per network run (one iteration of the optimizer), from all slices so far; 0 before the first. */
  msPerNetworkRun: number;
  /** The slice size now, in kernel passes. */
  sliceKernels: number;
}

const neuralPacers = new WeakMap<object, Map<number, DutyPacer>>();
function neuralPacer(device: object, duty: number): DutyPacer {
  let m = neuralPacers.get(device);
  if (!m) neuralPacers.set(device, (m = new Map()));
  let p = m.get(duty);
  if (!p) m.set(duty, (p = new DutyPacer(duty, 150)));
  return p;
}

export class NeuralClothGpu implements ClothStepper {
  readonly count: number;
  readonly model: NeuralModel;
  readonly pinList: Int32Array;
  readonly iterations: number;
  /** 3 numbers per particle (float32): the positions after the last `reset` / `step`. */
  readonly pos: Float32Array;
  /** Set when a position stopped being a number: the cloth then holds its last good frame. */
  unstable = false;
  frames = 0;
  /** Milliseconds the last frame took from the first submit to the readback (diagnostics, bench). */
  lastFrameMs = 0;
  /** GPU submits (slices) so far. */
  submits = 0;
  /** Small steps finished so far (tests: `substeps` per frame). */
  smallSteps = 0;
  /** Kernel passes dispatched so far (the fake clock of the tests counts them). */
  passes = 0;
  private sliceSize = ITERATION.length;
  private sliceTotalMs = 0;
  private networkRuns = 0;
  private longestMs = 0;

  private gpu: Gpu;
  private device: GPUDevice;
  private readonly settings: ClothSettings;
  private readonly weights: Float32Array;
  private readonly options: NeuralGpuOptions;
  private initing: Promise<void> | null = null;
  private readonly wind: Float64Array;
  private readonly goodPos: Float32Array;
  private pinPrev: Float64Array;
  private pinCur: Float64Array;
  private colPrev: ClothCollider[] = [];
  private colCur: ClothCollider[] = [];
  private readonly buf = new Map<string, GPUBuffer>();
  private readonly sizes = new Map<string, number>();
  private readonly groups = new Map<KernelName, GPUBindGroup>();
  private readonly pipes = new Map<KernelName, GPUComputePipeline>();
  private readonly ubuf = new ArrayBuffer(U_FLOATS * 4);
  private readonly uf = new Float32Array(this.ubuf);
  private readonly uu = new Uint32Array(this.ubuf);
  private uDirty = true;
  private gone = false;
  private readonly aero: boolean;

  /** Cheap and synchronous (the mesh model is built here); the buffers and kernels are made by `init()`, which `reset()` calls. */
  constructor(gpu: Gpu, settings: ClothSettings, weights: Float32Array, options: NeuralGpuOptions & { model?: NeuralModel } = {}) {
    if (weights.length !== PACKED_LENGTH) throw new Error(`The NeDO weights have ${weights.length} numbers, expected ${PACKED_LENGTH}`);
    this.gpu = gpu;
    this.device = gpu.device;
    this.weights = weights;
    this.options = options;
    const model = (this.model = options.model ?? buildNeuralModel(settings, options.material));
    this.settings = settings;
    this.count = model.count;
    this.iterations = Math.max(1, Math.round(options.iterations ?? 10));
    if (options.sliceKernels !== undefined) this.sliceSize = Math.max(1, Math.round(options.sliceKernels));
    this.pinList = Int32Array.from(settings.pins.filter((p) => p >= 0 && p < model.count));
    this.aero = settings.airDrag > 0 || settings.airLift > 0;
    this.pos = new Float32Array(model.count * 3);
    this.goodPos = new Float32Array(model.count * 3);
    this.wind = new Float64Array(model.count * 3);
    this.pinPrev = new Float64Array(this.pinList.length * 3);
    this.pinCur = new Float64Array(this.pinList.length * 3);
  }

  /** Build the buffers, upload the mesh and the weights, and compile (or fetch) the kernels. */
  static async create(gpu: Gpu, model: NeuralModel, weights: Float32Array, settings: ClothSettings, options: NeuralGpuOptions = {}): Promise<NeuralClothGpu> {
    const self = new NeuralClothGpu(gpu, settings, weights, { ...options, model });
    await self.init();
    return self;
  }

  getReady(): Promise<void> { return this.init(); }

  /** Make the buffers and fetch the kernels (once; later calls return the same promise). */
  init(): Promise<void> {
    this.initing ??= (async () => {
      this.checkDevice();
      try {
        await this.allocate(this.weights);
        const names = Object.keys(KERNEL_SOURCES) as KernelName[];
        const made = await Promise.all(names.map((k) => neuralPipeline(this.device, k)));
        names.forEach((k, i) => this.pipes.set(k, made[i]));
        this.bindAll();
        this.initUniform();
      } catch (e) {
        this.dispose();
        throw e;
      }
      if (this.gone) throw new Error('Detailed cloth: this solver was disposed');
    })();
    return this.initing;
  }

  /** What lives on the card belongs to the device it was made on: a replaced device means start again (the run does). */
  private checkDevice(): void {
    if (this.gpu.device !== this.device) throw new DeviceReplacedError();
  }

  // ---- buffers ----

  private make(name: string, bytes: number, usage: number): GPUBuffer {
    const size = up16(bytes);
    const b = this.gpu.scratch(size, usage | GPUBufferUsage.COPY_SRC, `neural-cloth ${name}`, { clear: true });
    this.buf.set(name, b);
    this.sizes.set(name, size);
    return b;
  }

  private async allocate(weights: Float32Array): Promise<void> {
    const m = this.model, n = m.count;
    const nf = m.faces.length / 3, nh = m.hinges.length / 4;
    const S = GPUBufferUsage.STORAGE;
    const device = this.device;
    device.pushErrorScope('out-of-memory');
    device.pushErrorScope('validation');

    // MESH_V
    const mv = new ArrayBuffer(n * MESH_V_WORDS * 4);
    const mvF = new Float32Array(mv), mvU = new Uint32Array(mv);
    const slot = new Int32Array(n).fill(-1);
    this.pinList.forEach((v, s) => { slot[v] = s; });
    for (let v = 0; v < n; v++) {
      const o = v * MESH_V_WORDS;
      mvF[o] = m.mass[v];
      mvU[o + 1] = m.pinned[v] ? 1 : 0;
      mvU[o + 2] = slot[v] >= 0 ? slot[v] : NONE;
      const a = m.nbrStart[v], b = m.nbrStart[v + 1];
      if (b - a > MAX_NEIGHBOURS) throw new Error(`Detailed cloth: vertex ${v} has ${b - a} neighbours, at most ${MAX_NEIGHBOURS} fit`);
      mvU[o + 3] = b - a;
      for (let k = a; k < b; k++) mvU[o + 4 + (k - a)] = m.nbrIdx[k];
      mvU[o + 12] = m.triStart[v];
      mvU[o + 13] = m.triStart[v + 1] - m.triStart[v];
      mvU[o + 14] = m.hingeStart[v];
      mvU[o + 15] = m.hingeStart[v + 1] - m.hingeStart[v];
    }

    // MESH_E: faces, hinges, incident triangles, incident hinges (entry = element << 2 | corner)
    const facesOff = 0, hingesOff = nf * 8, incTriOff = hingesOff + nh * 5, incHingeOff = incTriOff + m.triIdx.length;
    const total = incHingeOff + m.hingeIdx.length;
    const me = new ArrayBuffer(Math.max(4, total) * 4);
    const meF = new Float32Array(me), meU = new Uint32Array(me);
    for (let f = 0; f < nf; f++) {
      const o = facesOff + f * 8;
      meU[o] = m.faces[f * 3]; meU[o + 1] = m.faces[f * 3 + 1]; meU[o + 2] = m.faces[f * 3 + 2];
      meF[o + 3] = m.dmInv[f * 4]; meF[o + 4] = m.dmInv[f * 4 + 1]; meF[o + 5] = m.dmInv[f * 4 + 2]; meF[o + 6] = m.dmInv[f * 4 + 3];
      meF[o + 7] = m.area[f];
    }
    for (let h = 0; h < nh; h++) {
      const o = hingesOff + h * 5;
      for (let c = 0; c < 4; c++) meU[o + c] = m.hinges[h * 4 + c];
      meF[o + 4] = m.bendWeight[h];
    }
    for (let v = 0; v < n; v++) {
      for (let k = m.triStart[v]; k < m.triStart[v + 1]; k++) {
        const f = m.triIdx[k];
        let corner = 0;
        for (let c = 0; c < 3; c++) if (m.faces[f * 3 + c] === v) corner = c;
        meU[incTriOff + k] = (f << 2) | corner;
      }
      for (let k = m.hingeStart[v]; k < m.hingeStart[v + 1]; k++) {
        const h = m.hingeIdx[k];
        let corner = 0;
        for (let c = 0; c < 4; c++) if (m.hinges[h * 4 + c] === v) corner = c;
        meU[incHingeOff + k] = (h << 2) | corner;
      }
    }

    const q = this.device.queue;
    q.writeBuffer(this.make('mv', mv.byteLength, S), 0, mv);
    q.writeBuffer(this.make('me', me.byteLength, S), 0, me);
    this.make('x', 4 * n * 16, S);
    this.make('c', 6 * n * 16, S);
    this.make('h', 3 * n * NET_WIDTH * 4, S);
    this.make('g', (16 + Math.ceil(n / POOL_GROUP) * NET_WIDTH) * 4, S);
    this.make('pl', n * PLANES_PER_VERTEX * 3 * 16, S);
    this.make('pin', Math.max(1, this.pinList.length) * 16, S);
    this.make('wind', n * 16, S);
    this.make('u', this.ubuf.byteLength, GPUBufferUsage.UNIFORM);
    q.writeBuffer(this.make('w', Math.ceil(weights.byteLength / 16) * 16, S), 0, weights.buffer, weights.byteOffset, weights.byteLength);

    const dt = m.dt;
    const u = this.uu, f = this.uf;
    u[0] = n; u[1] = nf; u[2] = nh; u[3] = 0;
    f[4] = dt; f[5] = Math.exp(-m.damping * dt); f[6] = Math.max(0, -m.gravity[1]) * dt * dt; f[7] = 0.01 * dt;
    f[8] = m.gravity[0]; f[9] = m.gravity[1]; f[10] = m.gravity[2];
    f[12] = m.material.triKe; f[13] = m.bulk; f[14] = m.slope; f[15] = m.material.friction;
    f[16] = m.bodyRadius; f[17] = m.bodyStiffness;
    f[18] = 0.5 * 1.2 * this.settings.airDrag; f[19] = 0.5 * 1.2 * this.settings.airLift;
    u[20] = facesOff; u[21] = hingesOff; u[22] = incTriOff; u[23] = incHingeOff;
    u[24] = this.aero ? 1 : 0; u[25] = this.pinList.length; f[26] = m.material.strainK ?? 0; f[27] = STRAIN_ONSET;

    // errors from the creates above surface here, not later as a lost device
    const invalid = device.popErrorScope();
    const oom = device.popErrorScope();
    const [bad, full] = await Promise.all([invalid, oom]);
    if (full) throw new Error('Detailed cloth: the graphics card is out of memory');
    if (bad) throw new Error(`Detailed cloth: GPU buffer error (${bad.message})`);
  }

  private bindAll(): void {
    for (const [name, list] of Object.entries(BINDINGS) as [KernelName, (typeof BINDINGS)[KernelName]][]) {
      const pipe = this.pipes.get(name)!;
      this.groups.set(name, this.device.createBindGroup({
        label: `neural-cloth ${name}`,
        layout: pipe.getBindGroupLayout(0),
        entries: list.map(([binding, key]) => ({ binding, resource: { buffer: this.buf.get(key)!, size: this.sizes.get(key)! } })),
      }));
    }
  }

  private initUniform(): void {
    this.uDirty = true;
    this.flushUniform();
    // the optimizer's scale starts at ln(1e-4) on every axis (reset() puts it back)
    const g = new Float32Array(this.sizes.get('g')! / 4);
    g.fill(INITIAL_LOG_SCALE, 3, 6);
    this.device.queue.writeBuffer(this.buf.get('g')!, 0, g);
  }

  private flushUniform(): void {
    if (!this.uDirty) return;
    this.device.queue.writeBuffer(this.buf.get('u')!, 0, this.ubuf);
    this.uDirty = false;
  }

  // ---- inputs ----

  private pad4(src: ArrayLike<number>): Float32Array<ArrayBuffer> {
    const n = this.count, out = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[i * 4 + c] = Number(src[i * 3 + c]) || 0;
    return out;
  }

  /** Set positions (3 per vertex) and, optionally, velocity and previous velocity (default zero). */
  setState(pos: ArrayLike<number>, vel?: ArrayLike<number> | null, prevVel?: ArrayLike<number> | null): void {
    const n = this.count, q = this.device.queue, x = this.buf.get('x')!;
    const zero: Float32Array<ArrayBuffer> = new Float32Array(n * 4);
    q.writeBuffer(x, 0, this.pad4(pos));
    q.writeBuffer(x, n * 16, vel ? this.pad4(vel) : zero);
    q.writeBuffer(x, 2 * n * 16, prevVel ? this.pad4(prevVel) : zero);
  }

  /** Wind velocity at each vertex (3 per vertex), or null for still air. */
  setWind(wind: ArrayLike<number> | null): void {
    this.device.queue.writeBuffer(this.buf.get('wind')!, 0, wind ? this.pad4(wind) : new Float32Array(this.count * 4));
  }

  /** Where the pinned vertices go this small step: 3 numbers per entry of `settings.pins` (those that exist). */
  setPins(targets: ArrayLike<number>): void {
    const k = this.pinList.length;
    const out = new Float32Array(Math.max(1, k) * 4);
    for (let p = 0; p < k; p++) for (let c = 0; c < 3; c++) out[p * 4 + c] = Number(targets[p * 3 + c]) || 0;
    this.device.queue.writeBuffer(this.buf.get('pin')!, 0, out);
  }

  /**
   * The colliders at the start (`prev`) and at the end (`next`) of this small step, already blended by the caller (`lerpCollider` in cpu.ts).
   * Matched by list position; at most `MAX_COLLIDERS` count.
   */
  setColliders(prev: readonly ClothCollider[] | null | undefined, next: readonly ClothCollider[] | null | undefined): void {
    const list = (next ?? []).slice(0, MAX_COLLIDERS);
    this.uu[3] = list.length;
    for (let c = 0; c < list.length; c++) {
      writeCollider(this.uf, U_HEADER + (c * 2) * 16, prev?.[c] ?? list[c]);
      writeCollider(this.uf, U_HEADER + (c * 2 + 1) * 16, list[c]);
    }
    this.uDirty = true;
  }

  // ---- stages ----

  /** What the slicing measured so far. */
  get stats(): NeuralSliceStats {
    return {
      slices: this.submits,
      longestSliceMs: this.longestMs,
      msPerNetworkRun: this.networkRuns > 0 ? this.sliceTotalMs / this.networkRuns : 0,
      sliceKernels: this.sliceSize,
    };
  }

  /** The kernels of one small step in order: prepare, `iterations` network runs, finish. */
  private plan(): KernelName[] {
    const out: KernelName[] = [];
    if (this.aero) out.push('aero');
    out.push('prepare');
    for (let it = 0; it < this.iterations; it++) out.push(...ITERATION);
    out.push('finish');
    return out;
  }

  private dispatch(enc: GPUCommandEncoder, name: KernelName): void {
    this.passes++;
    const pass = enc.beginComputePass({ label: `neural-cloth ${name}` });
    pass.setPipeline(this.pipes.get(name)!);
    pass.setBindGroup(0, this.groups.get(name)!);
    pass.dispatchWorkgroups(GROUPS[name]?.(this.count) ?? Math.ceil(this.count / WORKGROUP));
    pass.end();
  }

  private live(): void {
    if (this.gone) throw new Error('Detailed cloth: this solver was disposed');
    this.flushUniform();
  }

  /** Encode `prepare`: wind (when the cloth has air drag), y, the adaptive start, the pins and the collider planes. */
  encodePrepare(enc: GPUCommandEncoder): void {
    this.live();
    if (this.aero) this.dispatch(enc, 'aero');
    this.dispatch(enc, 'prepare');
  }
  /** Encode `grad`: the gradient of the energy at `cand` into the `grad` buffer (pinned rows zero). */
  encodeGrad(enc: GPUCommandEncoder): void {
    this.live();
    this.dispatch(enc, 'grad');
  }
  /** Encode `finish`: v_prev = v, v = (cand - x) / dt, x = cand. */
  encodeFinish(enc: GPUCommandEncoder): void {
    this.live();
    this.dispatch(enc, 'finish');
  }

  /** Encode one network iteration: grad, reduce, encode, block, pool, scale, apply (design 5.2). */
  encodeIteration(enc: GPUCommandEncoder): void {
    this.live();
    for (const k of ITERATION) this.dispatch(enc, k);
  }
  /** Encode any kernels by name, in one command buffer (tests drive the network stage by stage). */
  encodeKernels(enc: GPUCommandEncoder, names: readonly KernelName[]): void {
    this.live();
    for (const k of names) this.dispatch(enc, k);
  }
  /** Run the named kernels in one submit and wait for them. */
  kernels(names: readonly KernelName[]): Promise<void> { return this.run((e) => this.encodeKernels(e, names)); }
  /** One network iteration on its own (after `prepare`), waited for. */
  iterate(): Promise<void> { return this.run((e) => this.encodeIteration(e)); }

  private async run(encode: (e: GPUCommandEncoder) => void): Promise<void> {
    this.checkDevice();
    const d = this.device;
    d.pushErrorScope('validation');
    const enc = d.createCommandEncoder({ label: 'neural-cloth' });
    let thrown: unknown = null;
    try {
      encode(enc);
      d.queue.submit([enc.finish()]);
    } catch (e) {
      thrown = e;
    }
    const err = await d.popErrorScope();
    if (thrown) throw thrown;
    if (err) throw new Error(`Detailed cloth: GPU error (${err.message})`);
    await d.queue.onSubmittedWorkDone();
  }

  prepare(): Promise<void> { return this.run((e) => this.encodePrepare(e)); }
  grad(): Promise<void> { return this.run((e) => this.encodeGrad(e)); }
  finish(): Promise<void> { return this.run((e) => this.encodeFinish(e)); }

  // ---- the stepper ----

  /** Start from `positions` (3 per particle) at rest. Pinned particles start on their targets (`pins`, or where `positions` has them). */
  async reset(positions: ArrayLike<number>, pins?: ArrayLike<number> | null, velocities?: ArrayLike<number> | null): Promise<void> {
    await this.init();
    this.live();
    const n = this.count;
    for (let k = 0; k < n * 3; k++) {
      const v = Number(positions[k]);
      this.pos[k] = Number.isFinite(v) ? v : 0;
    }
    for (let p = 0; p < this.pinList.length; p++) {
      for (let c = 0; c < 3; c++) {
        const v = pins ? Number(pins[p * 3 + c]) : this.pos[this.pinList[p] * 3 + c];
        const x = Number.isFinite(v) ? v : this.pos[this.pinList[p] * 3 + c];
        this.pinPrev[p * 3 + c] = this.pinCur[p * 3 + c] = x;
        this.pos[this.pinList[p] * 3 + c] = x;
      }
    }
    this.goodPos.set(this.pos);
    this.unstable = false;
    this.frames = 0;
    this.part = null;
    this.colPrev = [];
    this.colCur = [];
    const vel = velocities ? Float64Array.from({ length: n * 3 }, (_, k) => (Number.isFinite(Number(velocities[k])) ? Number(velocities[k]) : 0)) : null;
    this.setState(this.pos, vel, vel);
    const q = this.device.queue;
    q.writeBuffer(this.buf.get('c')!, 0, new Float32Array(6 * n * 4));
    const g = new Float32Array(this.sizes.get('g')! / 4);
    g.fill(INITIAL_LOG_SCALE, 3, 6);
    q.writeBuffer(this.buf.get('g')!, 0, g);
    this.setWind(null);
  }

  /** Everything carried from one frame to the next (see `ClothStepper.snapshot`): state, optimizer memory, pins, colliders. Between frames only. */
  async snapshot(): Promise<Uint8Array> {
    await this.init();
    this.live();
    const n = this.count;
    const [x, c, g] = await Promise.all([this.readRaw(this.buf.get('x')!, 0, 4 * n * 16), this.readRaw(this.buf.get('c')!, 0, 6 * n * 16), this.readRaw(this.buf.get('g')!, 0, 64)]);
    return packSnapshot({ frames: this.frames, unstable: this.unstable, colPrev: this.colPrev, colCur: this.colCur }, [x, c, g, this.pos, this.goodPos, this.pinPrev, this.pinCur]);
  }

  async restore(data: Uint8Array): Promise<void> {
    await this.init();
    this.live();
    const { header, bytes } = unpackSnapshot(data);
    const [x, c, g] = bytes.slice(0, 3).map(f32);
    const n = this.count;
    if (x.length !== 4 * n * 4 || c.length !== 6 * n * 4 || f64(bytes[5]).length !== this.pinPrev.length) throw new Error('This saved cloth does not fit this cloth.');
    const q = this.device.queue;
    q.writeBuffer(this.buf.get('x')!, 0, x);
    q.writeBuffer(this.buf.get('c')!, 0, c);
    q.writeBuffer(this.buf.get('g')!, 0, g);
    this.pos.set(f32(bytes[3]));
    this.goodPos.set(f32(bytes[4]));
    this.pinPrev.set(f64(bytes[5]));
    this.pinCur.set(f64(bytes[6]));
    this.frames = Number(header.frames) || 0;
    this.unstable = header.unstable === true;
    this.colPrev = header.colPrev as ClothCollider[];
    this.colCur = header.colCur as ClothCollider[];
    this.part = null;
    this.uDirty = true;
  }

  /** Advance one project frame: `substeps` small steps, one submit each, then one readback of the positions. */
  async step(frame: ClothFrame = {}): Promise<void> {
    while (!(await this.stepSome(frame, () => false))) { /* paced inside */ }
  }

  /** A frame begun by `stepSome` and not finished: the next small step to make, and the time spent so far. */
  private part: { k: number; pass: number; ms: number } | null = null;

  /**
   * Advance one project frame in pieces: make small steps (at least one per call) until `over()` says stop, and resolve to whether the frame
   * is complete. A call that returns false is continued by the next call (its `frame` argument is then ignored: the frame begun is the one finished).
   * This is what lets a preview evaluation return within its budget even though one whole frame takes seconds on a slow card.
   */
  async stepSome(frame: ClothFrame, over: () => boolean): Promise<boolean> {
    await this.init();
    this.live();
    if (this.unstable) return true;
    const tCall = performance.now();
    const s = this.settings;
    if (!this.part) {
      this.part = { k: 0, pass: 0, ms: 0 };
      this.pinPrev.set(this.pinCur);
      if (frame.pins) {
        for (let k = 0; k < this.pinCur.length; k++) {
          const v = Number(frame.pins[k]);
          if (Number.isFinite(v)) this.pinCur[k] = v;
        }
      }
      const list = (frame.colliders ?? []).slice(0, MAX_COLLIDERS);
      const same = this.frames > 0 && this.colCur.length === list.length && list.every((c, i) => c.kind === this.colCur[i].kind);
      this.colPrev = same ? this.colCur : list;
      this.colCur = list;
      if (this.aero) {
        sampleWind(this.wind, frame.wind ?? null, (this.frames + 0.5) / s.fps, this.pos, s.seed);
        this.setWind(this.wind);
      }
    }
    const part = this.part;
    const { substeps } = this.model;
    const pacer = this.options.pace === false ? null : (this.options.pacer ?? neuralPacer(this.device, this.options.duty ?? 0.5));
    const clock = this.options.clock ?? (() => performance.now());
    const target = new Float64Array(this.pinList.length * 3);
    const readback = this.readbackBuffer();
    const plan = this.plan();
    for (let k = part.k; k < substeps; k++) {
      if (part.pass === 0) {
        const a0 = k / substeps, alpha = (k + 1) / substeps;
        for (let q = 0; q < target.length; q++) target[q] = this.pinPrev[q] + (this.pinCur[q] - this.pinPrev[q]) * alpha;
        this.setPins(target);
        this.setColliders(this.colPrev.map((c, i) => lerpCollider(c, this.colCur[i], a0)), this.colPrev.map((c, i) => lerpCollider(c, this.colCur[i], alpha)));
      }
      while (part.pass < plan.length) {
        if (pacer) {
          const w = pacer.wait();
          if (w > 0) await pacer.sleep(w);
        }
        const from = part.pass;
        const n = Math.max(1, Math.min(this.sliceSize, plan.length - from));
        const lastSlice = from + n >= plan.length;
        const t1 = clock();
        await this.run((enc) => {
          this.live();
          for (let i = 0; i < n; i++) this.dispatch(enc, plan[from + i]);
          if (lastSlice && k === substeps - 1) enc.copyBufferToBuffer(this.buf.get('x')!, 0, readback, 0, this.count * 16);
        });
        const ms = clock() - t1;
        this.submits++;
        part.pass = from + n;
        this.noteSlice(n, ms, plan.length);
        pacer?.spent(ms);
        this.live();
        if (!(lastSlice && k === substeps - 1) && over()) {
          part.ms += performance.now() - tCall;
          return false;
        }
      }
      part.k = k + 1;
      part.pass = 0;
      this.smallSteps++;
    }
    await settleGpu(this.device, readback.mapAsync(GPUMapMode.READ, 0, this.count * 16));
    const raw = new Float32Array(readback.getMappedRange(0, this.count * 16).slice(0));
    readback.unmap();
    let ok = true;
    for (let i = 0; i < this.count && ok; i++) for (let c = 0; c < 3; c++) if (!Number.isFinite(raw[i * 4 + c])) { ok = false; break; }
    if (ok) {
      for (let i = 0; i < this.count; i++) for (let c = 0; c < 3; c++) this.pos[i * 3 + c] = raw[i * 4 + c];
      this.goodPos.set(this.pos);
    } else {
      this.pos.set(this.goodPos);
      this.unstable = true;
    }
    this.frames++;
    this.lastFrameMs = part.ms + (performance.now() - tCall);
    this.part = null;
    return true;
  }

  /** Record a slice and, unless the size is fixed, size the next one to the target time (shrink at once, at most double). */
  private noteSlice(n: number, ms: number, planLength: number): void {
    this.sliceTotalMs += ms;
    this.networkRuns += (n * this.iterations) / Math.max(1, planLength);
    this.longestMs = Math.max(this.longestMs, ms);
    if (this.options.sliceKernels !== undefined) {
      this.sliceSize = Math.max(1, Math.round(this.options.sliceKernels));
      return;
    }
    const target = this.options.sliceMs ?? 12;
    const perPass = ms / n;
    const want = perPass > 0 ? Math.floor(target / perPass) : this.sliceSize * 2;
    this.sliceSize = Math.max(1, Math.min(want, this.sliceSize * 2, 4096));
  }

  private readbackBuffer(): GPUBuffer {
    let b = this.buf.get('readback');
    if (!b) {
      b = this.gpu.scratch(this.count * 16, GPUBufferUsage.MAP_READ, 'neural-cloth frame readback');
      this.buf.set('readback', b);
    }
    return b;
  }

  // ---- debug readback ----

  /** Read a buffer back: 4 floats (a vec4) per entry, `count` entries per piece; planes are 12 vec4 per vertex. For tests and diagnostics only. */
  async read(name: NeuralBufferName): Promise<Float32Array> {
    const n = this.count;
    const where: Record<NeuralBufferName, [string, number, number]> = {
      x: ['x', 0, n], v: ['x', n, n], vPrev: ['x', 2 * n, n], y: ['x', 3 * n, n],
      cand: ['c', 0, n], prop: ['c', n, n], grad: ['c', 2 * n, n], lastGrad: ['c', 3 * n, n], lastUpdate: ['c', 4 * n, n], dir: ['c', 5 * n, n],
      globals: ['g', 0, this.sizes.get('g')! / 16], hidden: ['h', 0, (3 * n * NET_WIDTH) / 4],
      planes: ['pl', 0, n * PLANES_PER_VERTEX * 3], wind: ['wind', 0, n], pins: ['pin', 0, Math.max(1, this.pinList.length)],
    };
    const [key, first, entries] = where[name];
    return this.readRaw(this.buf.get(key)!, first * 16, entries * 16);
  }

  private async readRaw(src: GPUBuffer, offset: number, bytes: number): Promise<Float32Array> {
    if (this.gone) throw new Error('Detailed cloth: this solver was disposed');
    const out = this.gpu.scratch(bytes, GPUBufferUsage.MAP_READ, 'neural-cloth readback');
    try {
      const enc = this.device.createCommandEncoder();
      enc.copyBufferToBuffer(src, offset, out, 0, bytes);
      this.device.queue.submit([enc.finish()]);
      await settleGpu(this.device, out.mapAsync(GPUMapMode.READ, 0, bytes));
      const copy = new Float32Array(out.getMappedRange(0, bytes).slice(0));
      out.unmap();
      return copy;
    } finally {
      this.gpu.releaseScratch(out);
    }
  }

  /** Read the packed weights back (tests: proves the upload). */
  readWeights(): Promise<Float32Array> {
    return this.readRaw(this.buf.get('w')!, 0, PACKED_LENGTH * 4);
  }

  /** Storage buffers a kernel binds (tests check the limit). */
  static storageBuffersOf(name: KernelName): number {
    return BINDINGS[name].filter(([, k]) => k !== 'u').length;
  }

  /** Give every buffer back to the pool. The compiled kernels stay cached for the device. */
  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    for (const b of this.buf.values()) this.gpu.releaseScratch(b);
    this.buf.clear();
    this.groups.clear();
  }
}
