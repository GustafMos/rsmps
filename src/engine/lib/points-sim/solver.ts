/**
 * Simulate Points: the solver. State lives in four storage buffers (one vec4f per slot, see wgsl.ts). `advance(n)` runs n fixed steps;
 * `snapshot()` / `restore()` copy the state (checkpoints); `copyToTextures` hands the picture of the points to the Points wire.
 * It needs only a GPUDevice plus an allocator (the node passes the engine's counted one so memory stays accounted).
 */
import { uncountedAlloc, settleGpu } from '../../gpu/gpu';
import { BIRTH, BIRTH_LOOP, PACK, UNPACK, UNIFORM_BYTES, UNIFORM_STRIDE, stepCode } from './wgsl';
import { BLEND, BLEND_BYTES } from './blend';
import { colliderTexture, type ColliderData } from './collider';
import { GpuField, type FieldGeometry } from './field-gpu';
import type { ImageValue } from '../../types';
import { slowTexture, type SlowData } from './slow';
import { birthWindow, loopBirths, loopStep, shapeOmega, stepDt, type EmitterData, type PointsSimSpec, type ShapeData } from './spec';

export interface SimAlloc {
  create(d: GPUBufferDescriptor): GPUBuffer;
  destroy(b: GPUBuffer): void;
  /** Long-lived textures (the picture collider's field), counted like the buffers. Without them the device is used directly (tests). */
  createTexture?(d: GPUTextureDescriptor): GPUTexture;
  destroyTexture?(t: GPUTexture): void;
}

export interface PointsGpuTextures {
  width: number;
  pos: GPUTexture;
  col: GPUTexture;
  vel?: GPUTexture;
}

export interface PointsSnapshot {
  pos: GPUBuffer;
  vel: GPUBuffer;
  col: GPUBuffer;
  meta: GPUBuffer;
  step: number;
}

const SLICES = 32;
const store = () => GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
export const BYTES_PER_SLOT = 64;

const pipelines = new WeakMap<GPUDevice, Map<string, GPUComputePipeline>>();
/** The step with a picture wall or a shape reads r32float / rgba32float with textureLoad: a real browser wants the explicit 'unfilterable-float' sample type. */
function explicitLayout(device: GPUDevice, solid: boolean, shape: boolean, slow: boolean): GPUPipelineLayout {
  const C = GPUShaderStage.COMPUTE;
  const storage = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: C, buffer: { type: 'storage' } });
  const entries: GPUBindGroupLayoutEntry[] = [{ binding: 0, visibility: C, buffer: { type: 'uniform' } }, storage(1), storage(2), storage(3), storage(4)];
  if (solid) entries.push({ binding: 8, visibility: C, texture: { sampleType: 'unfilterable-float' } });
  if (shape) entries.push({ binding: 9, visibility: C, texture: { sampleType: 'unfilterable-float' } });
  if (slow) entries.push({ binding: 10, visibility: C, texture: { sampleType: 'unfilterable-float' } });
  return device.createPipelineLayout({ bindGroupLayouts: [device.createBindGroupLayout({ label: `points-sim ${solid ? 'solid ' : ''}${shape ? 'shape ' : ''}${slow ? 'slow' : ''}`, entries })] });
}

function pipeline(device: GPUDevice, name: string, code: string, entryPoint = 'main'): GPUComputePipeline {
  let m = pipelines.get(device);
  if (!m) pipelines.set(device, (m = new Map()));
  let p = m.get(name);
  if (!p) {
    p = device.createComputePipeline({ label: `points-sim-${name}`, layout: !name.startsWith('step-') ? 'auto' : explicitLayout(device, name.includes('solid'), name.includes('shape'), name.includes('slow')), compute: { module: device.createShaderModule({ label: `points-sim-${name}`, code }), entryPoint } });
    m.set(name, p);
  }
  return p;
}

/** Slots rounded up to whole rows of the output textures. */
export function slotLayout(maxPoints: number): { width: number; rows: number; cap: number } {
  const width = Math.max(1, Math.min(2048, Math.floor(maxPoints)));
  const rows = Math.max(1, Math.ceil(maxPoints / width));
  return { width, rows, cap: width * rows };
}

export function dispatchSize(slots: number): [number, number] {
  const groups = Math.max(1, Math.ceil(slots / 64));
  return [Math.min(groups, 65535), Math.ceil(groups / 65535)];
}

export class PointsSolver {
  readonly cap: number;
  readonly width: number;
  readonly rows: number;
  readonly pos: GPUBuffer;
  readonly vel: GPUBuffer;
  readonly col: GPUBuffer;
  readonly meta: GPUBuffer;
  private emP!: GPUBuffer;
  private emN!: GPUBuffer;
  private emC!: GPUBuffer;
  /** Points the emitter buffers hold room for (they only grow). */
  private emCap = 0;
  /** What the birth shader is told about the emitter. Null = nothing wired: the fountain. */
  private em: Pick<EmitterData, 'count' | 'hasN' | 'hasCd' | 'hasSize'> | null;
  /** A wired source that changes (`setEmitter`): while it has no points nothing is born (no fountain in its place). */
  readonly movingEmitter: boolean;
  private readonly uni: GPUBuffer;
  private readonly birthGroups: GPUBindGroup[] = [];
  private readonly stepGroups: GPUBindGroup[] = [];
  private readonly uBytes = new ArrayBuffer(UNIFORM_STRIDE * SLICES);
  private readonly uF = new Float32Array(this.uBytes);
  private readonly uU = new Uint32Array(this.uBytes);
  private readonly alloc: SimAlloc;
  private fieldTex: GPUTexture | null = null;
  /** How the step reads the field: cell size and grid of `fieldTex`. */
  private fieldGeom: FieldGeometry | null = null;
  /** A wall from a picture that changes (`setPicture`): the field is made on the card and owned by `builder`. */
  private builder: GpuField | null = null;
  private lastPicture: object | null = null;
  readonly collider: ColliderData | null;
  readonly movingWall: boolean;
  private readonly baseEntries: GPUBindGroupEntry[][] = [];
  private shapeTex: GPUTexture | null = null;
  private slowTex: GPUTexture | null = null;
  /** How hard the shape pulls during step `i` (0..1). Set by the run, which owns the animated value; null = no pull. */
  pullAt: ((step: number) => number) | null = null;
  private gone = false;
  /** Steps done since the start. */
  step = 0;
  /** Milliseconds spent in `advance` waiting for the card (tests report it). */
  stepMs = 0;

  constructor(
    readonly device: GPUDevice,
    readonly spec: PointsSimSpec,
    emitter: EmitterData | 'moving' | null,
    alloc?: SimAlloc,
    collider: ColliderData | 'moving' | null = null,
    private shape: ShapeData | null = null,
    private slow: SlowData | null = null,
  ) {
    this.alloc = alloc ?? uncountedAlloc(device);
    this.movingWall = collider === 'moving';
    this.collider = collider === 'moving' ? null : collider;
    const l = slotLayout(spec.maxPoints);
    this.cap = l.cap;
    this.width = l.width;
    this.rows = l.rows;
    const bytes = this.cap * 16;
    const mk = (label: string, size: number, usage: number) => this.alloc.create({ label: `points-sim ${label}`, size: Math.max(16, size), usage });
    this.pos = mk('pos', bytes, store());
    this.vel = mk('vel', bytes, store());
    this.col = mk('col', bytes, store());
    this.meta = mk('meta', bytes, store());
    this.movingEmitter = emitter === 'moving';
    const first = emitter === 'moving' ? null : emitter;
    this.em = emitter === 'moving' ? { count: 0, hasN: false, hasCd: false, hasSize: false } : first;
    this.makeEmitterBuffers(first?.count ?? 0);
    if (first && first.count > 0) this.writeEmitter(first);
    this.uni = mk('uniforms', UNIFORM_STRIDE * SLICES, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    if (this.collider && spec.collide) {
      this.fieldTex = colliderTexture(device, this.collider, this.alloc);
      this.fieldGeom = this.collider;
    }
    if (shape && spec.shape) {
      if (!this.alloc.createTexture) throw new Error('points-sim: the shape texture needs the app GPU allocator');
      this.shapeTex = this.shapeTexture(shape);
    }
    if (slow && spec.slow) this.slowTex = slowTexture(device, slow, this.alloc);
    for (let i = 0; i < SLICES; i++) {
      const u = { binding: 0, resource: { buffer: this.uni, offset: i * UNIFORM_STRIDE, size: UNIFORM_BYTES } };
      const st = [u, { binding: 1, resource: { buffer: this.pos } }, { binding: 2, resource: { buffer: this.vel } }, { binding: 3, resource: { buffer: this.col } }, { binding: 4, resource: { buffer: this.meta } }];
      this.baseEntries.push(st);
    }
    this.buildBirthGroups();
    this.buildStepGroups();
    this.reset();
  }

  private birthPipeline(): GPUComputePipeline {
    return this.spec.loopSteps ? pipeline(this.device, 'birth-loop', BIRTH_LOOP) : pipeline(this.device, 'birth', BIRTH);
  }

  private makeEmitterBuffers(points: number): void {
    const mk = (label: string) => this.alloc.create({ label: `points-sim ${label}`, size: Math.max(16, points * 16), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.emP = mk('emitter pos');
    this.emN = mk('emitter normal');
    this.emC = mk('emitter colour');
    this.emCap = points;
  }

  private writeEmitter(e: EmitterData): void {
    const n = e.count * 4;
    this.device.queue.writeBuffer(this.emP, 0, e.pos as BufferSource, 0, n);
    this.device.queue.writeBuffer(this.emN, 0, e.nrm as BufferSource, 0, n);
    this.device.queue.writeBuffer(this.emC, 0, e.col as BufferSource, 0, n);
  }

  /** Make room for `points` emitter points; the buffers are only replaced when they are too small. */
  private growEmitter(points: number): void {
    if (points <= this.emCap) return;
    for (const b of [this.emP, this.emN, this.emC]) this.alloc.destroy(b);
    this.makeEmitterBuffers(2 ** Math.ceil(Math.log2(points)));
    this.buildBirthGroups();
  }

  /** Points born from now on come from these (the points alive carry on). Null or empty: see `movingEmitter`. */
  setEmitter(e: EmitterData | null): void {
    if (this.gone) return;
    if (!e || e.count <= 0) {
      this.em = this.movingEmitter ? { count: 0, hasN: false, hasCd: false, hasSize: false } : null;
      return;
    }
    this.growEmitter(e.count);
    this.writeEmitter(e);
    this.em = e;
  }

  /** The same from points that live on the card: position + size and colour are copied over there, nothing is read back. */
  setEmitterTextures(count: number, width: number, pos: GPUTexture, col: GPUTexture): void {
    if (this.gone) return;
    const rows = Math.ceil(count / width);
    this.growEmitter(width * rows);
    const enc = this.device.createCommandEncoder({ label: 'points-sim emitter' });
    const bytesPerRow = rows > 1 ? width * 16 : undefined;
    enc.copyTextureToBuffer({ texture: pos }, { buffer: this.emP, bytesPerRow, rowsPerImage: rows }, [width, rows]);
    enc.copyTextureToBuffer({ texture: col }, { buffer: this.emC, bytesPerRow, rowsPerImage: rows }, [width, rows]);
    this.device.queue.submit([enc.finish()]);
    this.em = { count, hasN: false, hasCd: true, hasSize: true };
  }

  /** Another picture to slow down on, for the steps that follow (only a run made with one). */
  setSlow(c: SlowData): void {
    if (this.gone || !this.slowTex || c === this.slow) return;
    if (c.gw === this.slowTex.width && c.gh === this.slowTex.height) this.device.queue.writeTexture({ texture: this.slowTex }, c.field as unknown as BufferSource, { bytesPerRow: c.gw * 4 }, [c.gw, c.gh]);
    else {
      this.drop(this.slowTex);
      this.slowTex = slowTexture(this.device, c, this.alloc);
      this.buildStepGroups();
    }
    this.slow = c;
  }

  /** Another shape to be pulled into, for the steps that follow (only a run made with one). Null: no pull until there is one again. */
  setShape(s: ShapeData | null): void {
    if (this.gone || !this.shapeTex || !this.shape || s === this.shape) return;
    if (!s) {
      this.shape = { ...this.shape, count: 0 };
      return;
    }
    this.shape = s;
    if (s.width <= this.shapeTex.width && s.rows <= this.shapeTex.height) this.writeShape(this.shapeTex, s);
    else {
      this.drop(this.shapeTex);
      this.shapeTex = this.shapeTexture(s);
      this.buildStepGroups();
    }
  }

  private shapeTexture(s: ShapeData): GPUTexture {
    const tex = this.alloc.createTexture!({ label: 'points-sim shape', size: [s.width, s.rows], format: 'rgba32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    this.writeShape(tex, s);
    return tex;
  }

  private writeShape(tex: GPUTexture, s: ShapeData): void {
    this.device.queue.writeTexture({ texture: tex }, s.texels as unknown as BufferSource, { bytesPerRow: s.width * 16 }, [s.width, s.rows]);
  }

  private drop(tex: GPUTexture): void {
    if (this.alloc.destroyTexture) this.alloc.destroyTexture(tex);
    else tex.destroy();
  }

  private buildBirthGroups(): void {
    const bp = this.birthPipeline();
    this.birthGroups.length = 0;
    for (const st of this.baseEntries) this.birthGroups.push(this.device.createBindGroup({ layout: bp.getBindGroupLayout(0), entries: [...st, { binding: 5, resource: { buffer: this.emP } }, { binding: 6, resource: { buffer: this.emN } }, { binding: 7, resource: { buffer: this.emC } }] }));
  }

  private buildStepGroups(): void {
    // a moving wall has no field until the first `setPicture`
    if (this.movingWall && this.spec.collide && !this.fieldTex) return;
    const sp = this.stepPipeline();
    this.stepGroups.length = 0;
    for (const st of this.baseEntries) {
      this.stepGroups.push(this.device.createBindGroup({ layout: sp.getBindGroupLayout(0), entries: [...st, ...(this.fieldTex ? [{ binding: 8, resource: this.fieldTex.createView() }] : []), ...(this.shapeTex ? [{ binding: 9, resource: this.shapeTex.createView() }] : []), ...(this.slowTex ? [{ binding: 10, resource: this.slowTex.createView() }] : [])] }));
    }
  }

  /**
   * A moving wall only: take the shape of this picture for the steps that follow. The field is built on the card, and only when the picture
   * is another one than last time (`force` for a live source). No picture: the last shape stays (none yet: no wall).
   */
  setPicture(image: ImageValue | null, force = false): void {
    if (this.gone || !this.movingWall || !this.spec.collide) return;
    if (image && image === this.lastPicture && !force) return;
    if (!image && this.fieldTex) return;
    this.builder ??= new GpuField(this.device, this.alloc);
    // nothing there yet: a small empty picture, which gives a field that is far from any wall everywhere
    let empty: GPUTexture | null = null;
    if (!image) empty = this.alloc.createTexture!({ label: 'points-sim no picture', size: [4, 4], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING });
    const made = this.builder.build(image ?? { texture: empty!, width: 4, height: 4 });
    if (empty) this.alloc.destroyTexture!(empty);
    this.lastPicture = image;
    this.fieldGeom = made.geom;
    if (made.texture !== this.fieldTex) {
      this.fieldTex = made.texture;
      this.buildStepGroups();
    }
  }

  private stepPipeline(): GPUComputePipeline {
    const solid = (!!this.collider || this.movingWall) && this.spec.collide;
    const shape = !!this.shape && this.spec.shape;
    const slow = !!this.slow && this.spec.slow;
    const loop = !!this.spec.loopSteps;
    const name = `step${solid ? '-solid' : ''}${shape ? '-shape' : ''}${slow ? '-slow' : ''}${loop ? '-loop' : ''}`;
    return pipeline(this.device, name, stepCode(solid, shape, slow, loop));
  }

  /** Empty state, step 0 (all-at-start mode: the points are born now). */
  reset(): void {
    const enc = this.device.createCommandEncoder({ label: 'points-sim reset' });
    for (const b of [this.pos, this.vel, this.col, this.meta]) enc.clearBuffer(b);
    this.device.queue.submit([enc.finish()]);
    this.step = 0;
    if (this.spec.born === 'start') {
      const count = Math.min(this.spec.maxPoints, Math.max(0, Math.round(this.spec.amount)));
      if (count > 0 && !(this.movingEmitter && !this.em?.count)) {
        this.writeSlice(0, 0, 0, count, 1);
        const enc2 = this.device.createCommandEncoder({ label: 'points-sim birth' });
        this.recordBirth(enc2, 0);
        this.device.queue.submit([enc2.finish()]);
      }
    }
  }

  /** Fill uniform slice `slot`: step number `i`, birth window [a, b) (b <= a: no births), `births` true when something is born. */
  private writeSlice(slot: number, i: number, a: number, b: number, _births: number): void {
    const s = this.spec;
    const f = this.uF;
    const u = this.uU;
    const o = (slot * UNIFORM_STRIDE) / 4;
    const dt = stepDt(s);
    const set = (k: number, ...v: number[]) => {
      for (let j = 0; j < 4; j++) f[o + k * 4 + j] = v[j] ?? 0;
    };
    // periodic fountain: time, births and the swirl blend all follow the step's position in the loop
    const loop = s.loopSteps ? loopStep(s, i) : null;
    set(0, dt, (loop ? loop.j : i) * dt, s.floorOn ? 1 : 0, s.floorY);
    set(1, s.bounce, s.friction, s.gravity, s.drag);
    set(2, s.wind[0], s.wind[1], s.wind[2], s.swirl);
    set(3, 1 / Math.max(1e-3, s.swirlSize), s.swirlChange, s.vortex, s.vortexAt[0]);
    set(4, s.vortexAt[1], s.attractAt[0], s.attractAt[1], s.attractAt[2]);
    set(5, s.attract, s.fadeOut ? 1 : 0, loop ? loopBirths(s) / (s.loopSteps! * dt) : Math.max(1e-6, s.rate), s.life);
    set(6, s.lifeSpread, s.speed, s.randomSpeed, s.size);
    set(7, s.color[0], s.color[1], s.color[2], s.color[3]);
    set(8, s.fountain[0], s.floorY + 0.02, s.fountain[1], s.fountain[2]);
    const e = this.em;
    const flags = (e && s.inherit && e.hasCd ? 1 : 0) | (e && s.inherit && e.hasSize ? 2 : 0) | (e && e.hasN ? 4 : 0);
    const q = (o + 9 * 4);
    u[q] = this.cap;
    u[q + 1] = e?.count ?? 0;
    u[q + 2] = a >>> 0;
    u[q + 3] = b >>> 0;
    const r = (o + 10 * 4);
    u[r] = (s.seed >>> 0) || 0;
    u[r + 1] = s.born === 'rate' ? 1 : 0;
    u[r + 2] = flags;
    u[r + 3] = loop ? loop.base : 0;
    const c = this.fieldTex ? this.fieldGeom : null;
    set(11, c ? c.cell : 1, Math.max(0, s.thickness), Math.max(0, Math.min(1, s.grip)), s.leave ? 1 : 0);
    set(12, c ? c.gw : 1, c ? c.gh : 1, c ? c.halfW : 1, c ? c.halfH : 1);
    const pull = this.shapeTex && this.pullAt ? Math.max(0, Math.min(1, this.pullAt(i))) : 0;
    set(13, pull, shapeOmega(s.shapeSnap), loop ? loop.swirlX : 0, loop ? loop.swirlY : 0);
    const w = o + 14 * 4;
    u[w] = this.shapeTex ? this.shape!.count : 0;
    u[w + 1] = this.shapeTex ? this.shape!.width : 1;
    u[w + 2] = loop ? loop.per : 0;
    u[w + 3] = loop ? loop.phase : 0;
    const sl = this.slowTex ? this.slow : null;
    set(15, sl ? sl.gw : 1, sl ? sl.gh : 1, sl ? sl.halfW : 1, sl ? sl.halfH : 1);
    set(16, sl ? sl.cell : 1, sl ? Math.max(0, Math.min(1, s.slowHold)) : 0, sl ? 3 * sl.cell : 0, 0);
    this.device.queue.writeBuffer(this.uni, slot * UNIFORM_STRIDE, this.uBytes, slot * UNIFORM_STRIDE, UNIFORM_BYTES);
  }

  private recordBirth(enc: GPUCommandEncoder, slot: number): void {
    const [x, y] = dispatchSize(this.cap);
    const pass = enc.beginComputePass({ label: 'points-sim birth' });
    pass.setPipeline(this.birthPipeline());
    pass.setBindGroup(0, this.birthGroups[slot]);
    pass.dispatchWorkgroups(x, y);
    pass.end();
  }

  /** Run `n` more steps. Resolves when the card has finished them. */
  async advance(n: number): Promise<void> {
    if (this.gone || n <= 0) return;
    const t0 = performance.now();
    const [x, y] = dispatchSize(this.cap);
    const sp = this.stepPipeline();
    let left = n;
    while (left > 0) {
      const k = Math.min(SLICES, left);
      const enc = this.device.createCommandEncoder({ label: 'points-sim steps' });
      for (let j = 0; j < k; j++) {
        const i = this.step + j;
        let a = 0;
        let b = 0;
        // a followed source with nothing in it yet gives no births (in either way of counting them)
        if (!(this.movingEmitter && !this.em?.count)) {
          if (this.spec.loopSteps) ({ a, b } = loopStep(this.spec, i));
          else if (this.spec.born === 'rate') [a, b] = birthWindow(this.spec, i);
        }
        this.writeSlice(j, i, a, b, 0);
        if (b > a) this.recordBirth(enc, j);
        const pass = enc.beginComputePass({ label: 'points-sim step' });
        pass.setPipeline(sp);
        pass.setBindGroup(0, this.stepGroups[j]);
        pass.dispatchWorkgroups(x, y);
        pass.end();
      }
      this.device.queue.submit([enc.finish()]);
      this.step += k;
      left -= k;
      await this.device.queue.onSubmittedWorkDone();
    }
    this.stepMs += performance.now() - t0;
  }

  private blend: { pos: GPUBuffer; col: GPUBuffer; vel: GPUBuffer; uni: GPUBuffer; groups: GPUBindGroup[]; from: PointsSnapshot | null } | null = null;

  /**
   * Make the dissolved picture of this state toward `from` (the copy of frame 0, made with `snapshot(true)`) at position `u` (0..1) of
   * the seam window, in buffers of its own; the simulation's state is not touched. `copyToTextures(t, true)` and `readPacked(true)` give it.
   */
  dissolve(from: PointsSnapshot, u: number): void {
    const bytes = Math.max(16, this.cap * 16);
    const pipes = [pipeline(this.device, 'blend', BLEND), pipeline(this.device, 'blend-velocity', BLEND, 'velocity')];
    let b = this.blend;
    if (!b) {
      const mk = (label: string) => this.alloc.create({ label: `points-sim seam ${label}`, size: bytes, usage: store() });
      const uni = this.alloc.create({ label: 'points-sim seam uniforms', size: BLEND_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      b = this.blend = { pos: mk('pos'), col: mk('col'), vel: mk('vel'), uni, groups: [], from: null };
    }
    if (b.from !== from) {
      const buffers = [b.uni, this.pos, this.col, from.pos, from.col, b.pos, b.col, this.vel, from.vel, b.vel];
      b.groups = [[0, 1, 2, 3, 4, 5, 6], [0, 7, 8, 9]].map((list, i) => this.device.createBindGroup({ layout: pipes[i].getBindGroupLayout(0), entries: list.map((binding) => ({ binding, resource: { buffer: buffers[binding] } })) }));
      b.from = from;
    }
    const data = new ArrayBuffer(BLEND_BYTES);
    new Uint32Array(data).set([this.cap, this.spec.seed >>> 0]);
    new Float32Array(data)[2] = u;
    this.device.queue.writeBuffer(b.uni, 0, data);
    const enc = this.device.createCommandEncoder({ label: 'points-sim seam' });
    const pass = enc.beginComputePass({ label: 'points-sim seam' });
    const [x, y] = dispatchSize(this.cap);
    pipes.forEach((pipe, i) => {
      pass.setPipeline(pipe);
      pass.setBindGroup(0, b.groups[i]);
      pass.dispatchWorkgroups(x, y);
    });
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  /** Copy position, colour and velocity into the output textures (they must be `width` x `rows` rgba32float). `blended`: the dissolved ones. */
  copyToTextures(t: PointsGpuTextures, blended = false): void {
    const enc = this.device.createCommandEncoder({ label: 'points-sim output' });
    const from = blended && this.blend ? this.blend : this;
    const bytesPerRow = this.rows > 1 ? this.width * 16 : undefined;
    const size = [this.width, this.rows, 1];
    const one = (buf: GPUBuffer, tex: GPUTexture) => enc.copyBufferToTexture({ buffer: buf, bytesPerRow, rowsPerImage: this.rows }, { texture: tex }, size);
    one(from.pos, t.pos);
    one(from.col, t.col);
    if (t.vel) one(from.vel, t.vel);
    this.device.queue.submit([enc.finish()]);
  }

  /** A copy of the whole state. `readable`: the blend over the loop seam can read it (the copy of frame 0). */
  snapshot(readable = false): PointsSnapshot {
    const bytes = this.cap * 16;
    const mk = (label: string) => this.alloc.create({ label: `points-sim checkpoint ${label}`, size: Math.max(16, bytes), usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST | (readable ? GPUBufferUsage.STORAGE : 0) });
    const snap = { pos: mk('pos'), vel: mk('vel'), col: mk('col'), meta: mk('meta'), step: this.step };
    const enc = this.device.createCommandEncoder({ label: 'points-sim checkpoint' });
    enc.copyBufferToBuffer(this.pos, 0, snap.pos, 0, bytes);
    enc.copyBufferToBuffer(this.vel, 0, snap.vel, 0, bytes);
    enc.copyBufferToBuffer(this.col, 0, snap.col, 0, bytes);
    enc.copyBufferToBuffer(this.meta, 0, snap.meta, 0, bytes);
    this.device.queue.submit([enc.finish()]);
    return snap;
  }

  restore(s: PointsSnapshot): void {
    const bytes = this.cap * 16;
    const enc = this.device.createCommandEncoder({ label: 'points-sim restore' });
    enc.copyBufferToBuffer(s.pos, 0, this.pos, 0, bytes);
    enc.copyBufferToBuffer(s.vel, 0, this.vel, 0, bytes);
    enc.copyBufferToBuffer(s.col, 0, this.col, 0, bytes);
    enc.copyBufferToBuffer(s.meta, 0, this.meta, 0, bytes);
    this.device.queue.submit([enc.finish()]);
    this.step = s.step;
  }

  freeSnapshot(s: PointsSnapshot): void {
    for (const b of [s.pos, s.vel, s.col, s.meta]) this.alloc.destroy(b);
  }

  /** The state on the processor: pos (x y z size), vel (x y z age), col, per slot. For tests and the cache. */
  async read(): Promise<{ pos: Float32Array; vel: Float32Array; col: Float32Array }> {
    const bytes = this.cap * 16;
    const stages = [this.pos, this.vel, this.col].map(() => this.alloc.create({ label: 'points-sim read', size: Math.max(16, bytes), usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }));
    try {
      const enc = this.device.createCommandEncoder({ label: 'points-sim read' });
      [this.pos, this.vel, this.col].forEach((b, i) => enc.copyBufferToBuffer(b, 0, stages[i], 0, bytes));
      this.device.queue.submit([enc.finish()]);
      const out: Float32Array[] = [];
      for (const s of stages) {
        await settleGpu(this.device, s.mapAsync(GPUMapMode.READ));
        out.push(new Float32Array(s.getMappedRange().slice(0, bytes)));
        s.unmap();
      }
      return { pos: out[0], vel: out[1], col: out[2] };
    } finally {
      for (const s of stages) this.alloc.destroy(s);
    }
  }

  /** Cache form of the current picture: 12 bytes per slot (half floats x y z size, 8 bit rgba). */
  async readPacked(blended = false): Promise<Uint32Array> {
    const from = blended && this.blend ? this.blend : this;
    return packState(this.device, this.alloc, from.pos, from.col, this.cap);
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    if (this.builder) {
      this.builder.dispose();
      this.fieldTex = null;
    }
    if (this.fieldTex) {
      if (this.alloc.destroyTexture) this.alloc.destroyTexture(this.fieldTex);
      else this.fieldTex.destroy();
    }
    this.fieldTex = null;
    if (this.shapeTex) {
      if (this.alloc.destroyTexture) this.alloc.destroyTexture(this.shapeTex);
      else this.shapeTex.destroy();
    }
    this.shapeTex = null;
    if (this.slowTex) {
      if (this.alloc.destroyTexture) this.alloc.destroyTexture(this.slowTex);
      else this.slowTex.destroy();
    }
    this.slowTex = null;
    if (this.blend) for (const b of [this.blend.pos, this.blend.col, this.blend.vel, this.blend.uni]) this.alloc.destroy(b);
    this.blend = null;
    for (const b of [this.pos, this.vel, this.col, this.meta, this.emP, this.emN, this.emC, this.uni]) this.alloc.destroy(b);
  }
}

export async function packState(device: GPUDevice, alloc: SimAlloc, pos: GPUBuffer, col: GPUBuffer, cap: number): Promise<Uint32Array> {
  const bytes = cap * 12;
  const dim = alloc.create({ label: 'points-sim pack n', size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const out = alloc.create({ label: 'points-sim packed', size: Math.max(16, bytes), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const stage = alloc.create({ label: 'points-sim pack read', size: Math.max(16, bytes), usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  try {
    device.queue.writeBuffer(dim, 0, new Uint32Array([cap, 0, 0, 0]));
    const p = pipeline(device, 'pack', PACK);
    const group = device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: dim } }, { binding: 1, resource: { buffer: pos } }, { binding: 2, resource: { buffer: col } }, { binding: 3, resource: { buffer: out } }] });
    const enc = device.createCommandEncoder({ label: 'points-sim pack' });
    const pass = enc.beginComputePass();
    pass.setPipeline(p);
    pass.setBindGroup(0, group);
    const [x, y] = dispatchSize(cap);
    pass.dispatchWorkgroups(x, y);
    pass.end();
    enc.copyBufferToBuffer(out, 0, stage, 0, bytes);
    device.queue.submit([enc.finish()]);
    await settleGpu(device, stage.mapAsync(GPUMapMode.READ));
    const res = new Uint32Array(stage.getMappedRange().slice(0, bytes));
    stage.unmap();
    return res;
  } finally {
    alloc.destroy(dim);
    alloc.destroy(out);
    alloc.destroy(stage);
  }
}

/** Plays stored frames: unpacks one into pos + col buffers and copies them to the output textures. */
export class PackedPlayer {
  readonly cap: number;
  readonly width: number;
  readonly rows: number;
  /** The unpacked frame (xyz size, rgba), for a caller that makes more from it (Material Solver' split outputs). */
  readonly pos: GPUBuffer;
  readonly col: GPUBuffer;
  private readonly src: GPUBuffer;
  private readonly dim: GPUBuffer;
  /** Run when the player is disposed (frees what a caller made for it). */
  readonly onDispose: Array<() => void> = [];

  constructor(
    readonly device: GPUDevice,
    maxPoints: number,
    private readonly alloc: SimAlloc = uncountedAlloc(device),
  ) {
    const l = slotLayout(maxPoints);
    this.cap = l.cap;
    this.width = l.width;
    this.rows = l.rows;
    const mk = (label: string, size: number, usage: number) => alloc.create({ label: `points-sim ${label}`, size: Math.max(16, size), usage });
    this.pos = mk('play pos', this.cap * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    this.col = mk('play col', this.cap * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    this.src = mk('play src', this.cap * 12, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    this.dim = mk('play n', 16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    device.queue.writeBuffer(this.dim, 0, new Uint32Array([this.cap, 0, 0, 0]));
  }

  /** Show the stored frame (`words`: 3 u32 per slot, starting at `offset` words of `data`). */
  show(data: Uint32Array, offset: number, t: PointsGpuTextures): void {
    this.device.queue.writeBuffer(this.src, 0, data as unknown as BufferSource, offset, this.cap * 3);
    const p = pipeline(this.device, 'unpack', UNPACK);
    const group = this.device.createBindGroup({
      layout: p.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.dim } }, { binding: 1, resource: { buffer: this.pos } }, { binding: 2, resource: { buffer: this.col } }, { binding: 3, resource: { buffer: this.src } }],
    });
    const enc = this.device.createCommandEncoder({ label: 'points-sim play' });
    const pass = enc.beginComputePass();
    pass.setPipeline(p);
    pass.setBindGroup(0, group);
    const [x, y] = dispatchSize(this.cap);
    pass.dispatchWorkgroups(x, y);
    pass.end();
    const bytesPerRow = this.rows > 1 ? this.width * 16 : undefined;
    const size = [this.width, this.rows, 1];
    enc.copyBufferToTexture({ buffer: this.pos, bytesPerRow, rowsPerImage: this.rows }, { texture: t.pos }, size);
    enc.copyBufferToTexture({ buffer: this.col, bytesPerRow, rowsPerImage: this.rows }, { texture: t.col }, size);
    this.device.queue.submit([enc.finish()]);
  }

  dispose(): void {
    for (const f of this.onDispose.splice(0)) f();
    for (const b of [this.pos, this.col, this.src, this.dim]) this.alloc.destroy(b);
  }
}
