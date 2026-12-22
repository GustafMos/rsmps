/**
 * Live Depth's passes that keep everything on the graphics card: picture to model input, a few samples of the model's output for the
 * steadying maths (the only thing read back), and output to a depth texture that is kept between frames.
 *
 * Plain device calls, not the node's pass helpers: most of this runs after the model, when the node's render has long ended, so nothing
 * here may come from the per-frame pool.
 */
import { DEPTH_AI_INPUT, type DepthGpuOutput } from './depth-ai-bridge';
import { settleGpu } from '../gpu/gpu';
import type { NodeGpu } from '../types';
import { MOVED } from './depth-live-math';

/** The output is sampled on a SAMPLES x SAMPLES grid. */
export const SAMPLES = 32;

/**
 * Picture to NCHW float32, the same numbers as `rgbaToInput` on the picture's read-back: straight 8-bit values (un-premultiplied and
 * rounded as `Gpu.read` does), the same triangle filter, then mean / std.
 */
const PREPARE = /* wgsl */ `
struct U { dst: vec2u, pad: vec2u, mean: vec4f, dev: vec4f }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> out: array<f32>;
fn straight(p: vec2i) -> vec3f {
  var b = floor(clamp(textureLoad(src, p, 0), vec4f(0.0), vec4f(1.0)) * 255.0 + 0.5);
  if (b.a > 0.0 && b.a < 255.0) { b = vec4f(min(floor(b.rgb * 255.0 / b.a + 0.5), vec3f(255.0)), b.a); }
  return b.rgb;
}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u.dst.x || id.y >= u.dst.y) { return; }
  let size = vec2f(textureDimensions(src));
  let scale = size / vec2f(u.dst);
  let reach = max(scale, vec2f(1.0));
  let c = (vec2f(id.xy) + 0.5) * scale - 0.5;
  let lo = vec2i(max(ceil(c - reach), vec2f(0.0)));
  let hi = vec2i(min(floor(c + reach), size - 1.0));
  var acc = vec3f(0.0);
  var sum = 0.0;
  for (var y = lo.y; y <= hi.y; y++) {
    let wy = max(0.0, 1.0 - abs(f32(y) - c.y) / reach.y);
    for (var x = lo.x; x <= hi.x; x++) {
      let w = wy * max(0.0, 1.0 - abs(f32(x) - c.x) / reach.x);
      acc += w * straight(vec2i(x, y));
      sum += w;
    }
  }
  let v = (acc / max(sum, 1e-8) / 255.0 - u.mean.rgb) / u.dev.rgb;
  let n = u.dst.x * u.dst.y;
  let i = id.y * u.dst.x + id.x;
  out[i] = v.r;
  out[n + i] = v.g;
  out[2u * n + i] = v.b;
}`;

const rawAt = (half: boolean) => /* wgsl */ `
@group(0) @binding(1) var<storage, read> raw: array<${half ? 'u32' : 'f32'}>;
fn rawAt(i: u32) -> f32 { return ${half ? 'unpack2x16float(raw[i / 2u])[i % 2u]' : 'raw[i]'}; }`;

const sampleWgsl = (half: boolean) => /* wgsl */ `
struct U { size: vec2u }
@group(0) @binding(0) var<uniform> u: U;
${rawAt(half)}
@group(0) @binding(2) var<storage, read_write> out: array<f32>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= ${SAMPLES}u || id.y >= ${SAMPLES}u) { return; }
  let p = min(vec2u((vec2f(id.xy) + 0.5) * vec2f(u.size) / ${SAMPLES}.0), u.size - 1u);
  out[id.y * ${SAMPLES}u + id.x] = rawAt(p.y * u.size.x + p.x);
}`;

const applyWgsl = (half: boolean) => /* wgsl */ `
struct U { gain: f32, offset: f32, keep: f32, pad: f32 }
@group(0) @binding(0) var<uniform> u: U;
${rawAt(half)}
@group(0) @binding(2) var prev: texture_2d<f32>;
@group(0) @binding(3) var dst: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(dst);
  if (id.x >= size.x || id.y >= size.y) { return; }
  var v = clamp(rawAt(id.y * size.x + id.x) * u.gain + u.offset, 0.0, 1.0);
  if (u.keep > 0.0) {
    // as settle() in depth-live-math.ts: flicker is blended away, a pixel something moved over is not, or a ghost would trail behind it
    let past = textureLoad(prev, vec2i(id.xy), 0).r;
    v = mix(v, past, u.keep * (1.0 - smoothstep(${MOVED[0]}, ${MOVED[1]}, abs(v - past))));
  }
  textureStore(dst, vec2i(id.xy), vec4f(v, v, v, 1.0));
}`;

function dispatch(gpu: NodeGpu, label: string, code: string, entries: GPUBindingResource[], x: number, y: number, after?: (enc: GPUCommandEncoder) => void): void {
  const pipeline = gpu.computePipeline(label, code);
  const bind = gpu.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: entries.map((resource, binding) => ({ binding, resource })) });
  const enc = gpu.device.createCommandEncoder({ label });
  const pass = enc.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bind);
  pass.dispatchWorkgroups(Math.ceil(x / 8), Math.ceil(y / 8));
  pass.end();
  after?.(enc);
  // the app's submit sends its own recorded passes first, so the picture this reads is finished
  gpu.device.queue.submit([enc.finish()]);
}

async function readFloats(gpu: NodeGpu, buffer: GPUBuffer, bytes: number): Promise<Float32Array> {
  await settleGpu(gpu.device, buffer.mapAsync(GPUMapMode.READ, 0, bytes));
  const out = new Float32Array(buffer.getMappedRange(0, bytes).slice(0));
  buffer.unmap();
  return out;
}

/** What freeing needs of the device (the node's facade and `Gpu` itself both have it). */
type Freer = Pick<NodeGpu, 'device' | 'destroyTexture' | 'destroyBuffer'>;

/** What `Engine.clear` calls per device, to let go of the kept depth pictures (the node registers, see depth-live.node.ts). */
const clears = new WeakMap<GPUDevice, Set<(gpu: Freer) => void>>();
export function onLiveDepthClear(device: GPUDevice, fn: (gpu: Freer) => void): void {
  let set = clears.get(device);
  if (!set) clears.set(device, (set = new Set()));
  set.add(fn);
}
export function clearLiveDepth(gpu: Freer): void {
  for (const fn of clears.get(gpu.device) ?? []) fn(gpu);
}

/** One depth texture of a surface. `serial` names what is in it now. */
interface Slot {
  tex: GPUTexture;
  serial: number;
  used: number;
}

/**
 * One node's buffers and its depth textures. Each result goes into the texture that has gone unused longest, never the one written last
 * (the steadying blends with it); `need` says how many are kept (2, more while results wait for a held picture). `serialOf` tells whether a
 * texture still holds the result it was handed out with. Belongs to one device. `destroy` frees all of it.
 */
export class LiveDepthSurface {
  /** Input buffers: one per model job in flight (a job reads its own after the next has been prepared). */
  private free: GPUBuffer[] = [];
  private busy = new Set<GPUBuffer>();
  private raw: GPUBuffer | null = null;
  private uniform: GPUBuffer | null = null;
  private grid: GPUBuffer | null = null;
  private gridRead: GPUBuffer | null = null;
  private slots: Slot[] = [];
  private last: Slot | null = null;
  private clock = 0;
  private dead = false;

  private buffer(gpu: NodeGpu, old: GPUBuffer | null, size: number, usage: number): GPUBuffer {
    if (old && old.size === size) return old;
    if (old) gpu.destroyBuffer(old);
    return gpu.createBuffer({ label: 'depth-live', size, usage }, 'depth-live');
  }

  private uniforms(gpu: NodeGpu, data: ArrayBuffer): GPUBindingResource {
    this.uniform ??= gpu.createBuffer({ label: 'depth-live uniforms', size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }, 'depth-live');
    gpu.device.queue.writeBuffer(this.uniform, 0, data);
    return { buffer: this.uniform, size: data.byteLength };
  }

  /** `picture` as the model's input at `dims`. The returned buffer is the caller's until `done`. */
  prepare(gpu: NodeGpu, picture: { texture: GPUTexture }, dims: { width: number; height: number }): GPUBuffer {
    const { width, height } = dims;
    const size = 3 * width * height * 4;
    let input = this.free.pop() ?? null;
    input = this.buffer(gpu, input, size, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
    this.busy.add(input);
    const data = new ArrayBuffer(48);
    new Uint32Array(data, 0, 2).set([width, height]);
    new Float32Array(data, 16, 3).set(DEPTH_AI_INPUT.mean);
    new Float32Array(data, 32, 3).set(DEPTH_AI_INPUT.std);
    try {
      dispatch(gpu, 'depth-live prepare', PREPARE, [this.uniforms(gpu, data), gpu.view(picture.texture), { buffer: input }], width, height);
    } catch (e) {
      this.done(gpu, input);
      throw e;
    }
    return input;
  }

  /** The job that read `input` is over: the buffer goes back for the next one. */
  done(gpu: NodeGpu, input: GPUBuffer): void {
    if (!this.busy.delete(input)) return;
    if (this.free.length < 3) this.free.push(input);
    else gpu.destroyBuffer(input);
  }

  /** The prepared input read back as a straight RGBA picture of the model's size: only for when the zero-copy run turns out not to work. */
  async inputPixels(gpu: NodeGpu, input: GPUBuffer, dims: { width: number; height: number }): Promise<Uint8ClampedArray> {
    const staging = gpu.createBuffer({ label: 'depth-live input read', size: input.size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }, 'depth-live');
    try {
      const enc = gpu.device.createCommandEncoder();
      enc.copyBufferToBuffer(input, 0, staging, 0, input.size);
      gpu.device.queue.submit([enc.finish()]);
      const v = await readFloats(gpu, staging, input.size);
      const n = dims.width * dims.height;
      const out = new Uint8ClampedArray(n * 4).fill(255);
      for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round((v[c * n + i] * DEPTH_AI_INPUT.std[c] + DEPTH_AI_INPUT.mean[c]) * 255);
      return out;
    } finally {
      gpu.destroyBuffer(staging);
    }
  }

  /** SAMPLES x SAMPLES values of the output (4 KB read back). */
  async sample(gpu: NodeGpu, out: Pick<DepthGpuOutput, 'buffer' | 'width' | 'height' | 'type'>): Promise<Float32Array> {
    const bytes = SAMPLES * SAMPLES * 4;
    this.grid = this.buffer(gpu, this.grid, bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    this.gridRead = this.buffer(gpu, this.gridRead, bytes, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
    const grid = this.grid;
    const read = this.gridRead;
    const half = out.type === 'float16';
    const data = new Uint32Array([out.width, out.height, 0, 0]).buffer;
    dispatch(gpu, `depth-live sample ${out.type}`, sampleWgsl(half), [this.uniforms(gpu, data), { buffer: out.buffer }, { buffer: grid }], SAMPLES, SAMPLES, (enc) => enc.copyBufferToBuffer(grid, 0, read, 0, bytes));
    return readFloats(gpu, read, bytes);
  }

  /** What the texture holds (0 = nothing of this surface's): changes when it is written again. */
  serialOf(tex: GPUTexture): number {
    return this.slots.find((s) => s.tex === tex)?.serial ?? 0;
  }

  /** The texture was shown: it is the last to be written over. */
  touch(tex: GPUTexture): void {
    const slot = this.slots.find((s) => s.tex === tex);
    if (slot) slot.used = ++this.clock;
  }

  private texture(gpu: NodeGpu, width: number, height: number): GPUTexture {
    return gpu.createTexture({ label: 'depth-live depth', size: [width, height], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC }, 'depth-live');
  }

  /** Write `clamp(raw * gain + offset)` blended with the last result (by `keep`) into a texture of its own and return it. */
  apply(gpu: NodeGpu, out: Pick<DepthGpuOutput, 'buffer' | 'width' | 'height' | 'type'>, line: { gain: number; offset: number; keep: number }, need = 2): GPUTexture {
    if (this.dead) throw new Error('Live Depth: this node was let go');
    const { width, height } = out;
    const want = Math.max(2, need);
    const last = this.last;
    const oldest = (not: Slot | null) => this.slots.filter((s) => s !== last && s !== not).sort((a, b) => a.used - b.used)[0];
    while (this.slots.length < 2) this.slots.push({ tex: this.texture(gpu, width, height), serial: 0, used: 0 });
    let slot: Slot;
    if (this.slots.length < want) this.slots.push((slot = { tex: this.texture(gpu, width, height), serial: 0, used: 0 }));
    else slot = oldest(null);
    while (this.slots.length > want) {
      const spare = oldest(slot);
      if (!spare) break;
      this.slots.splice(this.slots.indexOf(spare), 1);
      gpu.destroyTexture(spare.tex);
    }
    if (slot.tex.width !== width || slot.tex.height !== height) {
      gpu.destroyTexture(slot.tex);
      slot.tex = this.texture(gpu, width, height);
    }
    const prev = last && last !== slot ? last : this.slots.find((s) => s !== slot)!;
    const keep = prev === last && prev.tex.width === width && prev.tex.height === height ? line.keep : 0;
    const data = new Float32Array([line.gain, line.offset, keep, 0]).buffer;
    dispatch(gpu, `depth-live apply ${out.type}`, applyWgsl(out.type === 'float16'), [this.uniforms(gpu, data), { buffer: out.buffer }, gpu.view(prev.tex), gpu.view(slot.tex)], width, height);
    slot.used = slot.serial = ++this.clock;
    this.last = slot;
    return slot.tex;
  }

  /** The same texture for a depth map that is already finished on the processor (0..1). */
  upload(gpu: NodeGpu, depth: Float32Array, width: number, height: number, need = 2): GPUTexture {
    this.raw = this.buffer(gpu, this.raw, width * height * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    gpu.device.queue.writeBuffer(this.raw, 0, depth as Float32Array<ArrayBuffer>);
    return this.apply(gpu, { buffer: this.raw, width, height, type: 'float32' }, { gain: 1, offset: 0, keep: 0 }, need);
  }

  /** Let go of the depth pictures and the spare buffers (buffers a job is still reading stay). */
  release(gpu: Freer): void {
    for (const s of this.slots) gpu.destroyTexture(s.tex);
    for (const b of this.free) gpu.destroyBuffer(b);
    this.slots = [];
    this.free = [];
    this.last = null;
  }

  destroy(gpu: NodeGpu): void {
    this.release(gpu);
    for (const b of [...this.busy, this.raw, this.uniform, this.grid, this.gridRead]) if (b) gpu.destroyBuffer(b);
    this.busy.clear();
    this.raw = this.uniform = this.grid = this.gridRead = null;
    this.dead = true;
  }
}
