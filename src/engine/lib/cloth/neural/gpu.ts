/**
 * The Detailed (neural) cloth on the graphics card, part 1 (design section 5.1 and 5.2, first two rows and the last): the buffers, the packed
 * weights, and the kernels `aero`, `prepare`, `grad` and `finish`. The network passes and `NeuralClothGpu implements ClothStepper` come in
 * the next brief; until then this class is driven one stage at a time (the tests do) and any buffer can be read back for inspection.
 *
 * Rules kept: every kernel reads at most 6 storage buffers (the WebGPU default is 8); one small WGSL module per kernel (wgsl.ts); pipelines
 * are compiled with `createComputePipelineAsync` and cached per device; every buffer comes from `gpu.scratch` and goes back in `dispose`;
 * buffer creation, pipeline creation and submits run inside error scopes, so a problem is a readable error, not a lost device.
 */
import type { Gpu } from '../../../gpu/gpu';
import { MAX_COLLIDERS, type ClothCollider, type ClothSettings } from '../types';
import type { NeuralModel } from './model';
import { PACKED_LENGTH } from './pt';
import { KERNEL_SOURCES, WORKGROUP, type KernelName } from './wgsl';

/** Words per vertex in MESH_V (design said 14: the hinge list needs its own start and count). */
export const MESH_V_WORDS = 16;
/** The most mesh neighbours (self included) a vertex may have: the grid has at most 7. */
export const MAX_NEIGHBOURS = 8;
const NONE = 0xffffffff;
/** Collision surfaces kept per vertex. */
export const PLANES_PER_VERTEX = 4;

const U_HEADER = 28;
const U_FLOATS = U_HEADER + MAX_COLLIDERS * 8 * 4;

export type NeuralBufferName = 'x' | 'v' | 'vPrev' | 'y' | 'cand' | 'prop' | 'grad' | 'lastGrad' | 'lastUpdate' | 'planes' | 'wind' | 'pins';

/** Which buffers each kernel binds (the binding numbers are fixed in wgsl.ts). */
const BINDINGS: Record<KernelName, readonly [number, 'mv' | 'me' | 'x' | 'c' | 'pl' | 'pin' | 'wind' | 'u'][]> = {
  aero: [[0, 'mv'], [1, 'me'], [2, 'x'], [6, 'wind'], [7, 'u']],
  prepare: [[0, 'mv'], [2, 'x'], [3, 'c'], [4, 'pl'], [5, 'pin'], [7, 'u']],
  grad: [[0, 'mv'], [1, 'me'], [2, 'x'], [3, 'c'], [4, 'pl'], [7, 'u']],
  finish: [[2, 'x'], [3, 'c'], [7, 'u']],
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
  /** Test hook: the label of the scratch buffers. */
  label?: string;
}

export class NeuralClothGpu {
  readonly count: number;
  readonly model: NeuralModel;
  readonly pinList: Int32Array;

  private readonly gpu: Gpu;
  private readonly device: GPUDevice;
  private readonly settings: ClothSettings;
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

  private constructor(gpu: Gpu, model: NeuralModel, settings: ClothSettings) {
    this.gpu = gpu;
    this.device = gpu.device;
    this.model = model;
    this.settings = settings;
    this.count = model.count;
    this.pinList = Int32Array.from(settings.pins.filter((p) => p >= 0 && p < model.count));
    this.aero = settings.airDrag > 0 || settings.airLift > 0;
  }

  /** Build the buffers, upload the mesh and the weights, and compile (or fetch) the four kernels. */
  static async create(gpu: Gpu, model: NeuralModel, weights: Float32Array, settings: ClothSettings): Promise<NeuralClothGpu> {
    if (weights.length !== PACKED_LENGTH) throw new Error(`The NeDO weights have ${weights.length} numbers, expected ${PACKED_LENGTH}`);
    const self = new NeuralClothGpu(gpu, model, settings);
    try {
      await self.allocate(weights);
      const names = Object.keys(KERNEL_SOURCES) as KernelName[];
      const made = await Promise.all(names.map((k) => neuralPipeline(gpu.device, k)));
      names.forEach((k, i) => self.pipes.set(k, made[i]));
      self.bindAll();
      self.initUniform();
    } catch (e) {
      self.dispose();
      throw e;
    }
    return self;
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
    this.make('c', 5 * n * 16, S);
    this.make('pl', n * PLANES_PER_VERTEX * 3 * 16, S);
    this.make('pin', Math.max(1, this.pinList.length) * 16, S);
    this.make('wind', n * 16, S);
    this.make('u', this.ubuf.byteLength, GPUBufferUsage.UNIFORM);
    q.writeBuffer(this.make('w', weights.byteLength, S), 0, weights.buffer, weights.byteOffset, weights.byteLength);

    const dt = m.dt;
    const u = this.uu, f = this.uf;
    u[0] = n; u[1] = nf; u[2] = nh; u[3] = 0;
    f[4] = dt; f[5] = Math.exp(-m.damping * dt); f[6] = Math.max(0, -m.gravity[1]) * dt * dt; f[7] = 0.01 * dt;
    f[8] = m.gravity[0]; f[9] = m.gravity[1]; f[10] = m.gravity[2];
    f[12] = m.material.triKe; f[13] = m.bulk; f[14] = m.slope; f[15] = m.material.friction;
    f[16] = m.bodyRadius; f[17] = m.bodyStiffness;
    f[18] = 0.5 * 1.2 * this.settings.airDrag; f[19] = 0.5 * 1.2 * this.settings.airLift;
    u[20] = facesOff; u[21] = hingesOff; u[22] = incTriOff; u[23] = incHingeOff;
    u[24] = this.aero ? 1 : 0; u[25] = this.pinList.length;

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

  private dispatch(enc: GPUCommandEncoder, name: KernelName): void {
    const pass = enc.beginComputePass({ label: `neural-cloth ${name}` });
    pass.setPipeline(this.pipes.get(name)!);
    pass.setBindGroup(0, this.groups.get(name)!);
    pass.dispatchWorkgroups(Math.ceil(this.count / WORKGROUP));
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

  private async run(encode: (e: GPUCommandEncoder) => void): Promise<void> {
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

  // ---- debug readback ----

  /** Read a buffer back: 4 floats (a vec4) per entry, `count` entries per piece; planes are 12 vec4 per vertex. For tests and diagnostics only. */
  async read(name: NeuralBufferName): Promise<Float32Array> {
    const n = this.count;
    const where: Record<NeuralBufferName, [string, number, number]> = {
      x: ['x', 0, n], v: ['x', n, n], vPrev: ['x', 2 * n, n], y: ['x', 3 * n, n],
      cand: ['c', 0, n], prop: ['c', n, n], grad: ['c', 2 * n, n], lastGrad: ['c', 3 * n, n], lastUpdate: ['c', 4 * n, n],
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
      await out.mapAsync(GPUMapMode.READ, 0, bytes);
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
