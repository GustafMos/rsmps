/**
 * The part of GPUDevice / GPUQueue / encoders / passes that src/engine/gpu/gpu.ts and render-pass nodes use, on WebGL2, so the
 * real engine and the real nodes run on a page in a browser without WebGPU. Shaders arrive already translated (see trace.ts).
 *
 * Coordinates: the translated vertex shaders flip clip space, so every texture here has the same layout as under WebGPU
 * (row 0 is the top of the picture): uploads, texelFetch, fragment positions, viewports and copies need no flipping. Only
 * `present` (to the canvas) turns the picture over, and front faces are reversed.
 *
 * Commands recorded by an encoder run at `queue.submit`, in order. Compute, storage and indirect draws throw.
 */
import './gpu-constants';
import { shaderKey } from './hash';
import type { LiveProgram } from './shader-book';
import type { Slot } from './translate';

export class LiveUnsupported extends Error {
  constructor(what: string) {
    super(`${what} is not available on a live web page (WebGL2)`);
    this.name = 'LiveUnsupported';
  }
}

type GL = WebGL2RenderingContext;

interface Format {
  internal: number;
  format: number;
  type: number;
  bytes: number;
  /** 'f' filterable float, 'F' 32-bit float, 'd' depth, 'u' unsigned integer, 'i' signed integer */
  kind: 'f' | 'F' | 'd' | 'u' | 'i';
}

function formatTable(gl: GL): Record<string, Format> {
  const f = (internal: number, format: number, type: number, bytes: number, kind: Format['kind'] = 'f'): Format => ({ internal, format, type, bytes, kind });
  const U8 = gl.UNSIGNED_BYTE;
  const HF = gl.HALF_FLOAT;
  const FL = gl.FLOAT;
  return {
    rgba8unorm: f(gl.RGBA8, gl.RGBA, U8, 4),
    'rgba8unorm-srgb': f(gl.SRGB8_ALPHA8, gl.RGBA, U8, 4),
    bgra8unorm: f(gl.RGBA8, gl.RGBA, U8, 4),
    r8unorm: f(gl.R8, gl.RED, U8, 1),
    rg8unorm: f(gl.RG8, gl.RG, U8, 2),
    r16float: f(gl.R16F, gl.RED, HF, 2),
    rg16float: f(gl.RG16F, gl.RG, HF, 4),
    rgba16float: f(gl.RGBA16F, gl.RGBA, HF, 8),
    r32float: f(gl.R32F, gl.RED, FL, 4, 'F'),
    rg32float: f(gl.RG32F, gl.RG, FL, 8, 'F'),
    rgba32float: f(gl.RGBA32F, gl.RGBA, FL, 16, 'F'),
    rgb10a2unorm: f(gl.RGB10_A2, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV, 4),
    rg11b10ufloat: f(gl.R11F_G11F_B10F, gl.RGB, gl.UNSIGNED_INT_10F_11F_11F_REV, 4),
    r8uint: f(gl.R8UI, gl.RED_INTEGER, U8, 1, 'u'),
    rgba8uint: f(gl.RGBA8UI, gl.RGBA_INTEGER, U8, 4, 'u'),
    r16uint: f(gl.R16UI, gl.RED_INTEGER, gl.UNSIGNED_SHORT, 2, 'u'),
    r32uint: f(gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT, 4, 'u'),
    rg32uint: f(gl.RG32UI, gl.RG_INTEGER, gl.UNSIGNED_INT, 8, 'u'),
    rgba32uint: f(gl.RGBA32UI, gl.RGBA_INTEGER, gl.UNSIGNED_INT, 16, 'u'),
    r32sint: f(gl.R32I, gl.RED_INTEGER, gl.INT, 4, 'i'),
    // a stencil-only texture is kept as depth and stencil: GL has no stencil-only texture
    stencil8: f(gl.DEPTH24_STENCIL8, gl.DEPTH_STENCIL, gl.UNSIGNED_INT_24_8, 4, 'd'),
    depth16unorm: f(gl.DEPTH_COMPONENT16, gl.DEPTH_COMPONENT, gl.UNSIGNED_SHORT, 2, 'd'),
    depth24plus: f(gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, 4, 'd'),
    'depth24plus-stencil8': f(gl.DEPTH24_STENCIL8, gl.DEPTH_STENCIL, gl.UNSIGNED_INT_24_8, 4, 'd'),
    depth32float: f(gl.DEPTH_COMPONENT32F, gl.DEPTH_COMPONENT, FL, 4, 'd'),
  };
}

const size3 = (s: GPUExtent3DStrict): [number, number, number] =>
  Array.isArray(s) || (typeof s === 'object' && Symbol.iterator in s)
    ? [Number((s as number[])[0]), Number((s as number[])[1] ?? 1), Number((s as number[])[2] ?? 1)]
    : [(s as GPUExtent3DDict).width, (s as GPUExtent3DDict).height ?? 1, (s as GPUExtent3DDict).depthOrArrayLayers ?? 1];
type GPUExtent3DStrict = GPUExtent3D;

const origin3 = (o?: GPUOrigin3D): [number, number, number] => {
  if (!o) return [0, 0, 0];
  if (Symbol.iterator in Object(o)) {
    const a = [...(o as Iterable<number>)];
    return [a[0] ?? 0, a[1] ?? 0, a[2] ?? 0];
  }
  const d = o as GPUOrigin3DDict;
  return [d.x ?? 0, d.y ?? 0, d.z ?? 0];
};

let ids = 0;

class Buffer {
  readonly id = ++ids;
  readonly size: number;
  readonly usage: number;
  readonly label: string;
  gl: WebGLBuffer;
  readonly index: boolean;
  /** Mapped bytes (mappedAtCreation or mapAsync). */
  private mapped: ArrayBuffer | null = null;
  private mappedWrite = false;
  mapState: 'unmapped' | 'pending' | 'mapped' = 'unmapped';

  constructor(
    private dev: Device,
    desc: GPUBufferDescriptor,
  ) {
    const gl = dev.gl;
    this.size = desc.size;
    this.usage = desc.usage;
    this.label = desc.label ?? '';
    if (desc.usage & GPUBufferUsage.STORAGE) throw new LiveUnsupported('A storage buffer');
    this.index = !!(desc.usage & GPUBufferUsage.INDEX);
    this.gl = gl.createBuffer()!;
    const target = this.bind();
    // padded: a std140 block may be a little larger than the WGSL struct that is bound to it
    gl.bufferData(target, desc.size + 256, this.usage & GPUBufferUsage.MAP_READ ? gl.STREAM_READ : gl.DYNAMIC_DRAW);
    if (desc.mappedAtCreation) {
      this.mapped = new ArrayBuffer(desc.size);
      this.mappedWrite = true;
      this.mapState = 'mapped';
    }
  }

  bind(): number {
    const gl = this.dev.gl;
    const target = this.index ? gl.ELEMENT_ARRAY_BUFFER : gl.COPY_WRITE_BUFFER;
    if (this.index) gl.bindVertexArray(null);
    gl.bindBuffer(target, this.gl);
    return target;
  }

  write(offset: number, bytes: Uint8Array): void {
    const target = this.bind();
    this.dev.gl.bufferSubData(target, offset, bytes);
  }

  async mapAsync(mode: number, offset = 0, size = this.size - offset): Promise<void> {
    this.mapState = 'pending';
    await this.dev.fence();
    const gl = this.dev.gl;
    this.mapped = new ArrayBuffer(this.size);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.gl);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, offset, new Uint8Array(this.mapped, offset, size));
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.mappedWrite = !!(mode & GPUMapMode.WRITE);
    this.mapState = 'mapped';
  }

  getMappedRange(offset = 0, size?: number): ArrayBuffer {
    if (!this.mapped) throw new Error('buffer is not mapped');
    if (offset === 0 && (size === undefined || size === this.size)) return this.mapped;
    if (this.mappedWrite) throw new LiveUnsupported('Writing a part of a mapped buffer');
    return this.mapped.slice(offset, offset + (size ?? this.size - offset));
  }

  unmap(): void {
    if (this.mapped && this.mappedWrite) this.write(0, new Uint8Array(this.mapped));
    this.mapped = null;
    this.mapState = 'unmapped';
  }

  destroy(): void {
    this.dev.gl.deleteBuffer(this.gl);
    this.mapped = null;
  }
}

type ViewKind = '2d' | '2d-array' | 'cube' | '3d';

class Texture {
  readonly id = ++ids;
  readonly width: number;
  readonly height: number;
  readonly depthOrArrayLayers: number;
  readonly mipLevelCount: number;
  readonly sampleCount: number;
  readonly format: GPUTextureFormat;
  readonly dimension: GPUTextureDimension;
  readonly usage: number;
  readonly label: string;
  readonly info: Format;
  readonly target: number;
  gl: WebGLTexture | null = null;
  rb: WebGLRenderbuffer | null = null;
  /** Counts writes: copies made for another view shape are redone when it moves. */
  version = 0;
  baseLevel = 0;
  maxLevel = 0;
  /** The smaller copies are out of date: made by the graphics card itself when somebody reads the texture (`Device.fresh`). */
  stale = false;
  copies = new Map<string, { texture: WebGLTexture; version: number }>();
  private view0: View | null = null;

  constructor(
    private dev: Device,
    desc: GPUTextureDescriptor,
  ) {
    const gl = dev.gl;
    [this.width, this.height, this.depthOrArrayLayers] = size3(desc.size);
    this.mipLevelCount = desc.mipLevelCount ?? 1;
    this.maxLevel = this.mipLevelCount - 1;
    this.sampleCount = desc.sampleCount ?? 1;
    this.format = desc.format;
    this.dimension = desc.dimension ?? '2d';
    this.usage = desc.usage;
    this.label = desc.label ?? '';
    const info = dev.formats[desc.format];
    if (!info) throw new LiveUnsupported(`The texture format ${desc.format}`);
    this.info = info;
    this.target = this.dimension === '3d' ? gl.TEXTURE_3D : this.depthOrArrayLayers > 1 ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D;
    if (this.width > dev.limits.maxTextureDimension2D || this.height > dev.limits.maxTextureDimension2D) throw new Error(`A ${this.width} x ${this.height} picture is too large for this graphics card`);
    if (this.sampleCount > 1) {
      this.rb = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.rb);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.sampleCount, info.internal, this.width, this.height);
      return;
    }
    this.gl = gl.createTexture()!;
    dev.bindForEdit(this.target, this.gl);
    if (this.target === gl.TEXTURE_2D) gl.texStorage2D(this.target, this.mipLevelCount, info.internal, this.width, this.height);
    else gl.texStorage3D(this.target, this.mipLevelCount, info.internal, this.width, this.height, this.depthOrArrayLayers);
    gl.texParameteri(this.target, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST);
    gl.texParameteri(this.target, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  }

  createView(desc: GPUTextureViewDescriptor = {}): View {
    const plain = !desc.dimension && !desc.baseMipLevel && !desc.mipLevelCount && !desc.baseArrayLayer && !desc.arrayLayerCount && !desc.aspect;
    if (plain && this.view0) return this.view0;
    const baseLayer = desc.baseArrayLayer ?? 0;
    const layers = desc.arrayLayerCount ?? this.depthOrArrayLayers - baseLayer;
    const dimension = (desc.dimension ?? (this.dimension === '3d' ? '3d' : this.depthOrArrayLayers > 1 ? '2d-array' : '2d')) as ViewKind;
    const baseMip = desc.baseMipLevel ?? 0;
    const view = new View(this, dimension, baseMip, desc.mipLevelCount ?? this.mipLevelCount - baseMip, baseLayer, layers);
    if (plain) this.view0 = view;
    return view;
  }

  destroy(): void {
    const gl = this.dev.gl;
    this.dev.dropFramebuffers(this.id);
    if (this.gl) gl.deleteTexture(this.gl);
    if (this.rb) gl.deleteRenderbuffer(this.rb);
    for (const c of this.copies.values()) gl.deleteTexture(c.texture);
    this.copies.clear();
    this.gl = null;
    this.rb = null;
  }
}

class View {
  constructor(
    readonly texture: Texture,
    readonly dimension: ViewKind,
    readonly baseMip: number,
    readonly mips: number,
    readonly baseLayer: number,
    readonly layers: number,
  ) {}
}

class Sampler {
  private nearestCopy: WebGLSampler | null = null;
  readonly gl: WebGLSampler;
  private readonly compare: boolean;
  constructor(
    private dev: Device,
    private desc: GPUSamplerDescriptor,
  ) {
    this.compare = !!desc.compare;
    this.gl = this.make(false);
  }

  private make(forceNearest: boolean): WebGLSampler {
    const gl = this.dev.gl;
    const d = this.desc;
    const s = gl.createSampler()!;
    const wrap = (m?: GPUAddressMode) => (m === 'repeat' ? gl.REPEAT : m === 'mirror-repeat' ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE);
    gl.samplerParameteri(s, gl.TEXTURE_WRAP_S, wrap(d.addressModeU));
    gl.samplerParameteri(s, gl.TEXTURE_WRAP_T, wrap(d.addressModeV));
    gl.samplerParameteri(s, gl.TEXTURE_WRAP_R, wrap(d.addressModeW));
    const linear = !forceNearest && d.minFilter === 'linear';
    const mipLinear = !forceNearest && d.mipmapFilter === 'linear';
    gl.samplerParameteri(s, gl.TEXTURE_MIN_FILTER, linear ? (mipLinear ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR_MIPMAP_NEAREST) : mipLinear ? gl.NEAREST_MIPMAP_LINEAR : gl.NEAREST_MIPMAP_NEAREST);
    gl.samplerParameteri(s, gl.TEXTURE_MAG_FILTER, !forceNearest && d.magFilter === 'linear' ? gl.LINEAR : gl.NEAREST);
    if (d.lodMinClamp !== undefined) gl.samplerParameterf(s, gl.TEXTURE_MIN_LOD, d.lodMinClamp);
    if (d.lodMaxClamp !== undefined) gl.samplerParameterf(s, gl.TEXTURE_MAX_LOD, d.lodMaxClamp);
    if (this.compare) {
      gl.samplerParameteri(s, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.samplerParameteri(s, gl.TEXTURE_COMPARE_FUNC, compareFunc(gl, d.compare!));
    }
    const max = d.maxAnisotropy ?? 1;
    if (max > 1 && this.dev.anisotropy && !forceNearest) gl.samplerParameterf(s, this.dev.anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(max, 16));
    return s;
  }

  /** The sampler to use with a texture of this kind: GL calls filtering an unfilterable texture incomplete (it reads black). */
  for(info: Format): WebGLSampler {
    const unfilterable = info.kind === 'u' || info.kind === 'i' || (info.kind === 'd' && !this.compare) || (info.kind === 'F' && !this.dev.floatLinear);
    if (!unfilterable) return this.gl;
    return (this.nearestCopy ??= this.make(true));
  }
}

function compareFunc(gl: GL, c: GPUCompareFunction): number {
  return { never: gl.NEVER, less: gl.LESS, equal: gl.EQUAL, 'less-equal': gl.LEQUAL, greater: gl.GREATER, 'not-equal': gl.NOTEQUAL, 'greater-equal': gl.GEQUAL, always: gl.ALWAYS }[c];
}

class BindGroupLayout {
  /** Bindings with a dynamic offset, in binding order. */
  readonly dynamic: number[];
  constructor(entries: Iterable<GPUBindGroupLayoutEntry> = []) {
    const list = [...entries];
    for (const e of list) if (e.storageTexture || (e.buffer?.type && e.buffer.type !== 'uniform')) throw new LiveUnsupported('A storage buffer or storage texture');
    this.dynamic = list.filter((e) => e.buffer?.hasDynamicOffset).map((e) => e.binding).sort((a, b) => a - b);
  }
}

class BindGroup {
  readonly entries = new Map<number, GPUBindingResource>();
  constructor(
    readonly layout: BindGroupLayout,
    entries: Iterable<GPUBindGroupEntry>,
  ) {
    for (const e of entries) this.entries.set(e.binding, e.resource);
  }
}

class ShaderModule {
  constructor(readonly code: string) {}
  getCompilationInfo(): Promise<{ messages: unknown[] }> {
    return Promise.resolve({ messages: [] });
  }
}

interface BlockUse extends Slot {
  point: number;
  size: number;
}

interface TextureUse {
  unit: number;
  texture: Slot;
  sampler: Slot | null;
  kind: ViewKind;
}

interface Program {
  gl: WebGLProgram;
  shaders: WebGLShader[];
  from: LiveProgram;
  linked: boolean;
  error: string | null;
  blocks: BlockUse[];
  textures: TextureUse[];
}

class RenderPipeline {
  constructor(
    readonly desc: GPURenderPipelineDescriptor,
    readonly program: Program | null,
    readonly error: string | null,
    readonly label: string,
  ) {}
  getBindGroupLayout(): BindGroupLayout {
    return new BindGroupLayout();
  }
}

type Command = () => void;

interface Bound {
  group: BindGroup;
  offsets: number[];
}

interface PassState {
  pipeline: RenderPipeline | null;
  groups: (Bound | undefined)[];
  vertex: ({ buffer: Buffer; offset: number } | undefined)[];
  index: { buffer: Buffer; offset: number; format: GPUIndexFormat } | null;
  depth: View | null;
}

class RenderPass {
  private state: PassState;
  constructor(
    private dev: Device,
    private out: Command[],
    desc: GPURenderPassDescriptor,
  ) {
    const colors = [...desc.colorAttachments].map((a) =>
      a ? { view: a.view as unknown as View | Texture, resolve: a.resolveTarget as unknown as View | Texture | undefined, load: a.loadOp, clear: a.clearValue ? colorOf(a.clearValue) : ([0, 0, 0, 0] as [number, number, number, number]) } : null,
    );
    const ds = desc.depthStencilAttachment;
    const depth = ds ? viewOf(ds.view as unknown as View | Texture) : null;
    this.state = { pipeline: null, groups: [], vertex: [], index: null, depth };
    out.push(() => dev.beginPass(colors.map((c) => (c ? { ...c, view: viewOf(c.view), resolve: c.resolve ? viewOf(c.resolve) : undefined } : null)), ds ? { view: depth!, loadDepth: ds.depthLoadOp, clearDepth: ds.depthClearValue ?? 1, loadStencil: ds.stencilLoadOp, clearStencil: ds.stencilClearValue ?? 0 } : null));
  }
  setPipeline(p: RenderPipeline): void {
    this.out.push(() => (this.state.pipeline = p));
  }
  setBindGroup(index: number, group: BindGroup, offsets?: Iterable<number>, start?: number, length?: number): void {
    const list = offsets ? (start === undefined ? [...offsets] : [...offsets].slice(start, start + (length ?? 0))) : [];
    this.out.push(() => (this.state.groups[index] = { group, offsets: list }));
  }
  setVertexBuffer(slot: number, buffer: Buffer, offset = 0): void {
    this.out.push(() => (this.state.vertex[slot] = { buffer, offset }));
  }
  setIndexBuffer(buffer: Buffer, format: GPUIndexFormat, offset = 0): void {
    this.out.push(() => (this.state.index = { buffer, offset, format }));
  }
  setViewport(x: number, y: number, w: number, h: number, near: number, far: number): void {
    this.out.push(() => {
      this.dev.begun();
      this.dev.gl.viewport(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
      this.dev.gl.depthRange(near, far);
    });
  }
  setScissorRect(x: number, y: number, w: number, h: number): void {
    this.out.push(() => {
      this.dev.begun();
      this.dev.gl.enable(this.dev.gl.SCISSOR_TEST);
      this.dev.gl.scissor(x, y, w, h);
    });
  }
  setBlendConstant(c: GPUColor): void {
    const [r, g, b, a] = colorOf(c);
    this.out.push(() => this.dev.gl.blendColor(r, g, b, a));
  }
  setStencilReference(ref: number): void {
    this.out.push(() => (this.dev.stencilRef = ref));
  }
  draw(vertices: number, instances = 1, firstVertex = 0, firstInstance = 0): void {
    if (firstInstance) throw new LiveUnsupported('firstInstance');
    this.out.push(() => this.dev.draw(this.state, vertices, instances, firstVertex, false));
  }
  drawIndexed(indices: number, instances = 1, firstIndex = 0, baseVertex = 0, firstInstance = 0): void {
    if (firstInstance || baseVertex) throw new LiveUnsupported('firstInstance or baseVertex');
    this.out.push(() => this.dev.draw(this.state, indices, instances, firstIndex, true));
  }
  drawIndirect(): never {
    throw new LiveUnsupported('An indirect draw');
  }
  drawIndexedIndirect(): never {
    throw new LiveUnsupported('An indirect draw');
  }
  executeBundles(): never {
    throw new LiveUnsupported('Render bundles');
  }
  pushDebugGroup(): void {}
  popDebugGroup(): void {}
  insertDebugMarker(): void {}
  end(): void {
    this.out.push(() => this.dev.endPass());
  }
}

const colorOf = (c: GPUColor): [number, number, number, number] => {
  if (Symbol.iterator in Object(c)) {
    const a = [...(c as Iterable<number>)];
    return [a[0], a[1], a[2], a[3]];
  }
  const d = c as GPUColorDict;
  return [d.r, d.g, d.b, d.a];
};

const viewOf = (v: View | Texture): View => (v instanceof Texture ? v.createView() : v);

interface CopyTexture {
  texture: GPUTexture;
  mipLevel?: number;
  origin?: GPUOrigin3D;
}

class CommandEncoder {
  private out: Command[] = [];
  constructor(private dev: Device) {}
  beginRenderPass(desc: GPURenderPassDescriptor): RenderPass {
    return new RenderPass(this.dev, this.out, desc);
  }
  beginComputePass(): never {
    throw new LiveUnsupported('A compute shader');
  }
  clearBuffer(buffer: Buffer, offset = 0, size = buffer.size - offset): void {
    this.out.push(() => buffer.write(offset, new Uint8Array(size)));
  }
  copyBufferToBuffer(src: Buffer, a: number | Buffer, b?: Buffer | number, c?: number, d?: number): void {
    // both call shapes: (src, srcOffset, dst, dstOffset, size) and (src, dst, size)
    const [srcOffset, dst, dstOffset, size] = typeof a === 'number' ? [a, b as Buffer, c!, d!] : [0, a, 0, (b as number) ?? src.size];
    this.out.push(() => {
      const gl = this.dev.gl;
      if (src.index || dst.index) throw new LiveUnsupported('Copying an index buffer');
      gl.bindBuffer(gl.COPY_READ_BUFFER, src.gl);
      gl.bindBuffer(gl.COPY_WRITE_BUFFER, dst.gl);
      gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, srcOffset, dstOffset, size);
    });
  }
  copyTextureToTexture(src: CopyTexture, dst: CopyTexture, size: GPUExtent3D): void {
    this.out.push(() => this.dev.copyTexture(src, dst, size3(size)));
  }
  copyTextureToBuffer(src: CopyTexture, dst: GPUTexelCopyBufferInfo, size: GPUExtent3D): void {
    this.out.push(() => this.dev.readTexture(src, dst, size3(size)));
  }
  copyBufferToTexture(src: GPUTexelCopyBufferInfo, dst: CopyTexture, size: GPUExtent3D): void {
    this.out.push(() => this.dev.bufferToTexture(src, dst, size3(size)));
  }
  pushDebugGroup(): void {}
  popDebugGroup(): void {}
  insertDebugMarker(): void {}
  resolveQuerySet(): never {
    throw new LiveUnsupported('A query');
  }
  finish(): { commands: Command[] } {
    return { commands: this.out };
  }
}

class Queue {
  constructor(private dev: Device) {}
  submit(buffers: Iterable<{ commands: Command[] }>): void {
    for (const b of buffers) for (const c of b.commands) c();
  }
  writeBuffer(buffer: Buffer, offset: number, data: BufferSource, dataOffset = 0, size?: number): void {
    const view = ArrayBuffer.isView(data);
    const unit = view ? ((data as unknown as { BYTES_PER_ELEMENT?: number }).BYTES_PER_ELEMENT ?? 1) : 1;
    const base = view ? (data as ArrayBufferView).buffer : (data as ArrayBuffer);
    const start = (view ? (data as ArrayBufferView).byteOffset : 0) + dataOffset * unit;
    const length = size !== undefined ? size * unit : (data as ArrayBuffer).byteLength - dataOffset * unit;
    buffer.write(offset, new Uint8Array(base as ArrayBuffer, start, length));
  }
  writeTexture(dst: CopyTexture, data: BufferSource, layout: GPUTexelCopyBufferLayout, size: GPUExtent3D): void {
    this.dev.writeTexture(dst, data, layout, size3(size));
  }
  copyExternalImageToTexture(src: GPUCopyExternalImageSourceInfo, dst: GPUCopyExternalImageDestInfo, size: GPUExtent3D): void {
    this.dev.copyImage(src, dst, size3(size));
  }
  onSubmittedWorkDone(): Promise<void> {
    return this.dev.fence();
  }
}

const PRESENT_VS = `#version 300 es
void main() { gl_Position = vec4(float((gl_VertexID << 1) & 2) * 2.0 - 1.0, float(gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0); }`;
const PRESENT_FS = `#version 300 es
precision highp float;
uniform sampler2D src;
uniform vec2 canvas;
out vec4 color;
void main() {
  // the canvas has its first row at the bottom: turn the picture over. A picture of another shape covers it, centred
  // (like object-fit: cover on the still underneath).
  vec2 size = vec2(textureSize(src, 0));
  float k = max(canvas.x / size.x, canvas.y / size.y);
  vec2 at = vec2(gl_FragCoord.x, canvas.y - gl_FragCoord.y);
  color = textureLod(src, (at - canvas * 0.5) / (size * k) + 0.5, 0.0);
}`;

export interface PipelineStage {
  code: string;
  entry: string;
  constants?: Record<string, number>;
}

export interface LiveDeviceOptions {
  /** The translated shaders for a pipeline, by `shaderKey`; undefined = not exported. The stages are there for tests that translate on the spot. */
  program(key: string, vertex: PipelineStage, fragment: PipelineStage | null): LiveProgram | undefined;
  /** Check gl.getError after every submit and throw (tests). */
  strict?: boolean;
}

interface ColorTarget {
  view: View;
  resolve?: View;
  load: GPULoadOp;
  clear: [number, number, number, number];
}

interface DepthTarget {
  view: View;
  loadDepth?: GPULoadOp;
  clearDepth: number;
  loadStencil?: GPULoadOp;
  clearStencil: number;
}

/** Call it between pieces of work: after some milliseconds of them it lets the page handle input and paint. */
function breather(): () => Promise<void> | void {
  let since = performance.now();
  return () => {
    if (performance.now() - since < 8) return;
    return new Promise<void>((go) => setTimeout(go, 0)).then(() => void (since = performance.now()));
  };
}

class Device {
  readonly gl: GL;
  readonly formats: Record<string, Format>;
  readonly queue: Queue;
  readonly features = new Set<string>();
  readonly limits: Record<string, number>;
  readonly label = 'webgl2';
  readonly lost: Promise<{ reason: string; message: string }>;
  readonly floatLinear: boolean;
  readonly anisotropy: EXT_texture_filter_anisotropic | null;
  private parallel: { COMPLETION_STATUS_KHR: number } | null;
  private programs = new Map<string, Program>();
  private byKey = new Map<string, Program>();
  private framebuffers = new Map<string, { fb: WebGLFramebuffer; textures: number[] }>();
  private scopes: { programs: Program[]; errors: string[] }[] = [];
  private vao: WebGLVertexArrayObject;
  private enabled = 0;
  private nearest: Sampler;
  private smooth: Sampler | null = null;
  private presenter: { program: WebGLProgram; canvas: WebGLUniformLocation } | null = null;
  private pass: { colors: (ColorTarget | null)[]; depth: DepthTarget | null; fb: WebGLFramebuffer | null; late: boolean } | null = null;
  stencilRef = 0;
  destroyed = false;
  /** Draw calls so far (the runtime watches the cost of a frame, tests print it). */
  draws = 0;

  constructor(
    gl: GL,
    private opts: LiveDeviceOptions,
  ) {
    this.gl = gl;
    if (!gl.getExtension('EXT_color_buffer_float')) gl.getExtension('EXT_color_buffer_half_float');
    this.floatLinear = !!gl.getExtension('OES_texture_float_linear');
    this.anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    this.formats = formatTable(gl);
    this.queue = new Queue(this);
    this.vao = gl.createVertexArray()!;
    this.nearest = new Sampler(this, {});
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    this.limits = {
      maxTextureDimension2D: max,
      maxTextureDimension3D: gl.getParameter(gl.MAX_3D_TEXTURE_SIZE) as number,
      maxTextureArrayLayers: gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) as number,
      maxColorAttachments: Math.min(8, gl.getParameter(gl.MAX_COLOR_ATTACHMENTS) as number),
      maxSampledTexturesPerShaderStage: Math.min(16, gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) as number),
      maxSamplersPerShaderStage: 16,
      maxUniformBuffersPerShaderStage: 12,
      maxUniformBufferBindingSize: gl.getParameter(gl.MAX_UNIFORM_BLOCK_SIZE) as number,
      minUniformBufferOffsetAlignment: Math.max(256, gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT) as number),
      maxBufferSize: 256 * 1024 * 1024,
      maxBindGroups: 4,
      maxVertexBuffers: 8,
      maxVertexAttributes: gl.getParameter(gl.MAX_VERTEX_ATTRIBS) as number,
      maxStorageBuffersPerShaderStage: 0,
      maxStorageTexturesPerShaderStage: 0,
      maxStorageBufferBindingSize: 0,
      maxComputeWorkgroupSizeX: 0,
      maxComputeWorkgroupSizeY: 0,
      maxComputeInvocationsPerWorkgroup: 0,
      maxComputeWorkgroupsPerDimension: 0,
    };
    this.lost = new Promise((resolve) => {
      (gl.canvas as HTMLCanvasElement).addEventListener?.('webglcontextlost', () => resolve({ reason: 'unknown', message: 'The graphics card was reset' }));
    });
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  }

  /* ------------------------------ resources ------------------------------ */

  createBuffer(desc: GPUBufferDescriptor): Buffer {
    return new Buffer(this, desc);
  }
  createTexture(desc: GPUTextureDescriptor): Texture {
    return new Texture(this, desc);
  }
  createSampler(desc: GPUSamplerDescriptor = {}): Sampler {
    return new Sampler(this, desc);
  }
  createBindGroupLayout(desc: GPUBindGroupLayoutDescriptor): BindGroupLayout {
    return new BindGroupLayout(desc.entries);
  }
  createPipelineLayout(desc: GPUPipelineLayoutDescriptor): { groups: unknown[] } {
    return { groups: [...desc.bindGroupLayouts] };
  }
  createBindGroup(desc: GPUBindGroupDescriptor): BindGroup {
    return new BindGroup(desc.layout as unknown as BindGroupLayout, desc.entries);
  }
  createShaderModule(desc: GPUShaderModuleDescriptor): ShaderModule {
    return new ShaderModule(desc.code);
  }
  createCommandEncoder(): CommandEncoder {
    return new CommandEncoder(this);
  }
  createComputePipeline(): never {
    throw new LiveUnsupported('A compute shader');
  }
  createComputePipelineAsync(): Promise<never> {
    return Promise.reject(new LiveUnsupported('A compute shader'));
  }
  createQuerySet(): never {
    throw new LiveUnsupported('A query');
  }
  createRenderBundleEncoder(): never {
    throw new LiveUnsupported('Render bundles');
  }
  importExternalTexture(): never {
    throw new LiveUnsupported('An external video texture');
  }

  createRenderPipeline(desc: GPURenderPipelineDescriptor): RenderPipeline {
    const stage = (s: GPUProgrammableStage | undefined, fallback: string) =>
      s ? { code: (s.module as unknown as ShaderModule).code, entry: s.entryPoint ?? fallback, constants: s.constants as Record<string, number> | undefined } : null;
    const vertex = stage(desc.vertex, 'vs_main')!;
    const fragment = stage(desc.fragment, 'fs_main');
    const key = shaderKey(vertex, fragment);
    const label = desc.label ?? '';
    let program = this.byKey.get(key) ?? null;
    let error: string | null = null;
    if (!program) {
      let from: LiveProgram | undefined;
      try {
        from = this.opts.program(key, vertex, fragment);
      } catch (e) {
        error = `${label || key}: ${(e as Error).message}`;
      }
      if (!from) error ??= `No translated shader for "${label || key}"`;
      else {
        program = this.compile(from);
        this.byKey.set(key, program);
      }
    }
    const scope = this.scopes[this.scopes.length - 1];
    if (scope) {
      if (program) scope.programs.push(program);
      if (error) scope.errors.push(error);
    }
    return new RenderPipeline(desc, program, error, label);
  }
  createRenderPipelineAsync(desc: GPURenderPipelineDescriptor): Promise<RenderPipeline> {
    const p = this.createRenderPipeline(desc);
    return p.program ? this.programReady(p.program).then(() => p) : Promise.reject(new Error(p.error ?? 'shader failed'));
  }

  /* ------------------------------- shaders ------------------------------- */

  private compile(from: LiveProgram): Program {
    const gl = this.gl;
    const vs = from.vs.glsl;
    const fs = from.fs?.glsl ?? '#version 300 es\nprecision highp float;\nvoid main() {}';
    const text = `${vs}\0${fs}`;
    const hit = this.programs.get(text);
    if (hit) return hit;
    const program = gl.createProgram()!;
    const shaders = [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ].map(([type, source]) => {
      const s = gl.createShader(type as number)!;
      gl.shaderSource(s, source as string);
      gl.compileShader(s);
      gl.attachShader(program, s);
      return s;
    });
    gl.linkProgram(program); // no status is asked here: that would wait for the compiler
    const made: Program = { gl: program, shaders, from, linked: false, error: null, blocks: [], textures: [] };
    this.programs.set(text, made);
    return made;
  }

  private done(p: Program): boolean {
    // (a lost context never completes anything: finish() then reports the failure)
    return p.linked || !!p.error || !this.parallel || !!this.gl.isContextLost?.() || !!this.gl.getProgramParameter(p.gl, this.parallel.COMPLETION_STATUS_KHR);
  }

  private async programReady(p: Program): Promise<void> {
    while (!this.done(p)) await new Promise((r) => setTimeout(r, 4));
    this.finish(p);
    if (p.error) throw new Error(p.error);
  }

  /** Start compiling every translated shader now, so that none is compiled in the middle of a scroll. */
  async warm(programs: Iterable<LiveProgram>): Promise<void> {
    const rest = breather();
    for (const p of programs) {
      await rest();
      this.compile(p);
    }
  }

  /** Resolves when every shader asked for so far is compiled, without blocking the page. Throws on the first that failed. */
  async compiled(): Promise<void> {
    const rest = breather();
    for (const p of this.programs.values()) {
      await rest();
      await this.programReady(p);
    }
  }

  private finish(p: Program): void {
    if (p.linked || p.error) return;
    const gl = this.gl;
    if (!gl.getProgramParameter(p.gl, gl.LINK_STATUS)) {
      const log = [...p.shaders.map((s) => gl.getShaderInfoLog(s)), gl.getProgramInfoLog(p.gl)].filter(Boolean).join(' ');
      p.error = `Shader failed to compile: ${log.slice(0, 400)}`;
      return;
    }
    for (const s of p.shaders) gl.deleteShader(s);
    gl.useProgram(p.gl);
    let unit = 0;
    let point = 0;
    for (const side of [p.from.vs, p.from.fs]) {
      if (!side) continue;
      for (const u of side.uniforms) {
        const index = gl.getUniformBlockIndex(p.gl, u.name);
        if (index === gl.INVALID_INDEX) continue;
        gl.uniformBlockBinding(p.gl, index, point);
        const size = gl.getActiveUniformBlockParameter(p.gl, index, gl.UNIFORM_BLOCK_DATA_SIZE) as number;
        p.blocks.push({ group: u.group, binding: u.binding, point: point++, size });
      }
      for (const t of side.textures) {
        const at = gl.getUniformLocation(p.gl, t.name);
        if (!at) continue;
        const type = new RegExp(`uniform\\s+\\w+\\s+([iu]?sampler\\w+)\\s+${t.name}\\b`).exec(side.glsl)?.[1] ?? 'sampler2D';
        const kind: ViewKind = /Cube/.test(type) ? 'cube' : /2DArray/.test(type) ? '2d-array' : /3D/.test(type) ? '3d' : '2d';
        gl.uniform1i(at, unit);
        p.textures.push({ unit: unit++, texture: t.texture, sampler: t.sampler, kind });
      }
    }
    if (unit > this.limits.maxSampledTexturesPerShaderStage) p.error = `A shader reads ${unit} textures; this graphics card takes ${this.limits.maxSampledTexturesPerShaderStage}`;
    p.linked = true;
  }

  /* ------------------------------- errors ------------------------------- */

  pushErrorScope(): void {
    this.scopes.push({ programs: [], errors: [] });
  }
  popErrorScope(): Promise<{ message: string } | null> {
    const scope = this.scopes.pop();
    if (!scope) return Promise.resolve(null);
    return (async () => {
      for (const e of scope.errors) return { message: e };
      for (const p of scope.programs) {
        try {
          await this.programReady(p);
        } catch (e) {
          return { message: (e as Error).message };
        }
      }
      return null;
    })();
  }
  addEventListener(): void {}
  removeEventListener(): void {}

  /* -------------------------------- sync -------------------------------- */

  fence(): Promise<void> {
    const gl = this.gl;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!sync) return Promise.resolve();
    return new Promise((resolve) => {
      const poll = () => {
        const s = gl.clientWaitSync(sync, 0, 0);
        if (s === gl.TIMEOUT_EXPIRED && !gl.isContextLost()) setTimeout(poll, 2);
        else {
          gl.deleteSync(sync);
          resolve();
        }
      };
      setTimeout(poll, 0);
    });
  }

  /* ------------------------------ textures ------------------------------ */

  /** Bind a texture to the spare unit, to change it (the units the programs use stay as they are until the next draw). */
  bindForEdit(target: number, texture: WebGLTexture): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + 31);
    gl.bindTexture(target, texture);
  }

  /**
   * Smaller copies of a picture (mip levels) are always made by the graphics card's own `generateMipmap`, never by drawing into level
   * n while level n - 1 is read: some phones leave every level drawn that way black. The engine's passes that would do it are
   * recognised in `draw` and only mark the texture.
   */
  private fresh(t: Texture): void {
    if (!t.stale) return;
    t.stale = false;
    this.bindForEdit(t.target, t.gl!);
    this.levels(t, 0, t.mipLevelCount - 1);
    this.gl.generateMipmap(t.target);
    t.version++;
  }

  /** Does this draw make level n of a texture from its level n - 1? */
  private makesLevel(program: { textures: readonly { texture: { group: number; binding: number } }[] }, state: PassState): Texture | null {
    const colors = this.pass!.colors;
    const to = colors.length === 1 ? colors[0]?.view : null;
    if (!to || to.baseMip === 0 || to.texture.target !== this.gl.TEXTURE_2D) return null;
    const reads = program.textures.some((use) => {
      const v = viewOf(state.groups[use.texture.group]!.group.entries.get(use.texture.binding) as unknown as View | Texture);
      return v.texture === to.texture && v.baseMip === to.baseMip - 1 && v.mips === 1;
    });
    return reads ? to.texture : null;
  }

  private levels(t: Texture, base: number, max: number): void {
    if (t.baseLevel === base && t.maxLevel === max) return;
    this.gl.texParameteri(t.target, this.gl.TEXTURE_BASE_LEVEL, base);
    this.gl.texParameteri(t.target, this.gl.TEXTURE_MAX_LEVEL, max);
    t.baseLevel = base;
    t.maxLevel = max;
  }

  private attach(target: number, point: number, t: Texture, level: number, layer: number): void {
    const gl = this.gl;
    if (t.rb) gl.framebufferRenderbuffer(target, point, gl.RENDERBUFFER, t.rb);
    else if (t.target === gl.TEXTURE_2D) gl.framebufferTexture2D(target, point, gl.TEXTURE_2D, t.gl, level);
    else gl.framebufferTextureLayer(target, point, t.gl, level, layer);
  }

  private depthPoint(t: Texture): number {
    return t.info.format === this.gl.DEPTH_STENCIL ? this.gl.DEPTH_STENCIL_ATTACHMENT : this.gl.DEPTH_ATTACHMENT;
  }

  private framebuffer(colors: (View | null)[], depth: View | null): WebGLFramebuffer {
    const gl = this.gl;
    const part = (v: View | null) => (v ? `${v.texture.id}.${v.baseMip}.${v.baseLayer}` : '-');
    const key = `${colors.map(part).join(',')}|${part(depth)}`;
    const hit = this.framebuffers.get(key);
    if (hit) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, hit.fb);
      return hit.fb;
    }
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    const buffers: number[] = [];
    colors.forEach((v, i) => {
      buffers.push(v ? gl.COLOR_ATTACHMENT0 + i : gl.NONE);
      if (v) this.attach(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, v.texture, v.baseMip, v.baseLayer);
    });
    if (depth) this.attach(gl.FRAMEBUFFER, this.depthPoint(depth.texture), depth.texture, depth.baseMip, depth.baseLayer);
    gl.drawBuffers(buffers.length ? buffers : [gl.NONE]);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`This graphics card cannot draw into ${colors.map((c) => c?.texture.format).join(', ') || depth?.texture.format} (${status})`);
    const textures = [...colors, depth].flatMap((v) => (v ? [v.texture.id] : []));
    this.framebuffers.set(key, { fb, textures });
    return fb;
  }

  dropFramebuffers(textureId: number): void {
    for (const [key, f] of this.framebuffers) {
      if (!f.textures.includes(textureId)) continue;
      this.gl.deleteFramebuffer(f.fb);
      this.framebuffers.delete(key);
    }
  }

  writeTexture(dst: CopyTexture, data: BufferSource, layout: GPUTexelCopyBufferLayout, size: [number, number, number]): void {
    const gl = this.gl;
    const t = dst.texture as unknown as Texture;
    const [x, y, z] = origin3(dst.origin);
    const level = dst.mipLevel ?? 0;
    const [w, h, d] = size;
    const bpp = t.info.bytes;
    const bytesPerRow = layout.bytesPerRow ?? w * bpp;
    const rows = layout.rowsPerImage ?? h;
    const base = ArrayBuffer.isView(data) ? data.buffer : data;
    const start = (ArrayBuffer.isView(data) ? data.byteOffset : 0) + (layout.offset ?? 0);
    const src = new Uint8Array(base as ArrayBuffer, start);
    // tightly packed, aligned to the element type
    const tight = new ArrayBuffer(w * h * d * bpp);
    const out = new Uint8Array(tight);
    for (let layer = 0; layer < d; layer++)
      for (let row = 0; row < h; row++) {
        const from = layer * rows * bytesPerRow + row * bytesPerRow;
        out.set(src.subarray(from, from + w * bpp), (layer * h + row) * w * bpp);
      }
    const typed = this.typed(t.info, tight);
    this.bindForEdit(t.target, t.gl!);
    if (t.target === gl.TEXTURE_2D) gl.texSubImage2D(t.target, level, x, y, w, h, t.info.format, t.info.type, typed);
    else gl.texSubImage3D(t.target, level, x, y, z, w, h, d, t.info.format, t.info.type, typed);
    t.version++;
  }

  private typed(f: Format, b: ArrayBuffer): ArrayBufferView {
    const gl = this.gl;
    if (f.type === gl.HALF_FLOAT || f.type === gl.UNSIGNED_SHORT) return new Uint16Array(b);
    if (f.type === gl.FLOAT) return new Float32Array(b);
    if (f.type === gl.INT) return new Int32Array(b);
    if (f.type === gl.UNSIGNED_BYTE) return new Uint8Array(b);
    return new Uint32Array(b);
  }

  copyImage(src: GPUCopyExternalImageSourceInfo, dst: GPUCopyExternalImageDestInfo, size: [number, number, number]): void {
    const gl = this.gl;
    const t = dst.texture as unknown as Texture;
    const [x, y, z] = origin3(dst.origin);
    const [w, h] = size;
    let source = src.source as TexImageSource;
    const premultiply = !!dst.premultipliedAlpha;
    // the unpack flags do not apply to an ImageBitmap: go through a canvas when it has to be premultiplied here
    if (premultiply && typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap) {
      const c = new OffscreenCanvas(source.width, source.height);
      c.getContext('2d')!.drawImage(source, 0, 0);
      source = c;
    }
    this.bindForEdit(t.target, t.gl!);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, !!src.flipY);
    const [sx, sy] = origin3(src.origin as GPUOrigin3D);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, sx);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, sy);
    if (t.target === gl.TEXTURE_2D) gl.texSubImage2D(t.target, dst.mipLevel ?? 0, x, y, w, h, t.info.format, t.info.type, source);
    else gl.texSubImage3D(t.target, dst.mipLevel ?? 0, x, y, z, w, h, 1, t.info.format, t.info.type, source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    t.version++;
  }

  private readFrom(t: Texture, level: number, layer: number): void {
    const gl = this.gl;
    if (level > 0) this.fresh(t);
    const fb = this.framebuffer(t.info.kind === 'd' ? [] : [new View(t, '2d', level, 1, layer, 1)], t.info.kind === 'd' ? new View(t, '2d', level, 1, layer, 1) : null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
    if (t.info.kind !== 'd') gl.readBuffer(gl.COLOR_ATTACHMENT0);
  }

  copyTexture(src: CopyTexture, dst: CopyTexture, size: [number, number, number]): void {
    const gl = this.gl;
    const a = src.texture as unknown as Texture;
    const b = dst.texture as unknown as Texture;
    const [sx, sy, sz] = origin3(src.origin);
    const [dx, dy, dz] = origin3(dst.origin);
    const [w, h, d] = size;
    for (let k = 0; k < d; k++) {
      this.readFrom(a, src.mipLevel ?? 0, sz + k);
      if (a.info.kind === 'd') {
        const to = this.framebuffer([], new View(b, '2d', dst.mipLevel ?? 0, 1, dz + k, 1));
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
        gl.disable(gl.SCISSOR_TEST);
        gl.depthMask(true);
        gl.blitFramebuffer(sx, sy, sx + w, sy + h, dx, dy, dx + w, dy + h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
        continue;
      }
      this.bindForEdit(b.target, b.gl!);
      if (b.target === gl.TEXTURE_2D) gl.copyTexSubImage2D(b.target, dst.mipLevel ?? 0, dx, dy, sx, sy, w, h);
      else gl.copyTexSubImage3D(b.target, dst.mipLevel ?? 0, dx, dy, dz + k, sx, sy, w, h);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    b.version++;
  }

  readTexture(src: CopyTexture, dst: GPUTexelCopyBufferInfo, size: [number, number, number]): void {
    const gl = this.gl;
    const t = src.texture as unknown as Texture;
    const buffer = dst.buffer as unknown as Buffer;
    const [x, y, z] = origin3(src.origin);
    const [w, h, d] = size;
    if (t.info.format !== gl.RGBA) throw new LiveUnsupported(`Reading back a ${t.format} picture`);
    const bytesPerRow = dst.bytesPerRow ?? w * t.info.bytes;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer.gl);
    gl.pixelStorei(gl.PACK_ROW_LENGTH, bytesPerRow / t.info.bytes);
    for (let k = 0; k < d; k++) {
      this.readFrom(t, src.mipLevel ?? 0, z + k);
      gl.readPixels(x, y, w, h, t.info.format, t.info.type, (dst.offset ?? 0) + k * bytesPerRow * (dst.rowsPerImage ?? h));
    }
    gl.pixelStorei(gl.PACK_ROW_LENGTH, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  }

  bufferToTexture(src: GPUTexelCopyBufferInfo, dst: CopyTexture, size: [number, number, number]): void {
    const gl = this.gl;
    const t = dst.texture as unknown as Texture;
    const buffer = src.buffer as unknown as Buffer;
    const [x, y, z] = origin3(dst.origin);
    const [w, h, d] = size;
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, buffer.gl);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, (src.bytesPerRow ?? w * t.info.bytes) / t.info.bytes);
    gl.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, src.rowsPerImage ?? h);
    this.bindForEdit(t.target, t.gl!);
    const level = dst.mipLevel ?? 0;
    if (t.target === gl.TEXTURE_2D) gl.texSubImage2D(t.target, level, x, y, w, h, t.info.format, t.info.type, src.offset ?? 0);
    else gl.texSubImage3D(t.target, level, x, y, z, w, h, d, t.info.format, t.info.type, src.offset ?? 0);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, 0);
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    t.version++;
  }

  /** GL has no views: a shader that wants another shape of a texture (layers, cube, one layer) gets a copy, redone when written. */
  private reshaped(v: View, kind: ViewKind): { texture: WebGLTexture; target: number } {
    const gl = this.gl;
    const t = v.texture;
    const target = kind === 'cube' ? gl.TEXTURE_CUBE_MAP : kind === '2d-array' ? gl.TEXTURE_2D_ARRAY : kind === '3d' ? gl.TEXTURE_3D : gl.TEXTURE_2D;
    const key = `${kind}:${v.baseLayer}:${v.layers}`;
    let copy = t.copies.get(key);
    if (!copy) {
      const texture = gl.createTexture()!;
      this.bindForEdit(target, texture);
      if (kind === '2d-array') gl.texStorage3D(target, t.mipLevelCount, t.info.internal, t.width, t.height, v.layers);
      else gl.texStorage2D(target, t.mipLevelCount, t.info.internal, t.width, t.height);
      gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST);
      gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      t.copies.set(key, (copy = { texture, version: -1 }));
    }
    if (copy.version !== t.version) {
      const layers = kind === 'cube' ? 6 : kind === '2d-array' ? v.layers : 1;
      for (let level = 0; level < t.mipLevelCount; level++) {
        const w = Math.max(1, t.width >> level);
        const h = Math.max(1, t.height >> level);
        for (let k = 0; k < layers; k++) {
          this.readFrom(t, level, v.baseLayer + k);
          this.bindForEdit(target, copy.texture);
          if (kind === '2d-array') gl.copyTexSubImage3D(target, level, 0, 0, k, 0, 0, w, h);
          else gl.copyTexSubImage2D(kind === 'cube' ? gl.TEXTURE_CUBE_MAP_POSITIVE_X + k : target, level, 0, 0, 0, 0, w, h);
        }
      }
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      copy.version = t.version;
    }
    return { texture: copy.texture, target };
  }

  /* ------------------------------- passes ------------------------------- */

  beginPass(colors: (ColorTarget | null)[], depth: DepthTarget | null): void {
    this.pass = { colors, depth, fb: null, late: true };
    // a pass into a smaller copy waits for its first draw: it may be one that only marks the texture
    if (!(colors.length === 1 && colors[0] && colors[0].view.baseMip > 0)) this.startPass();
  }

  /** The pass that is running has its framebuffer bound from here on. */
  begun(): void {
    if (this.pass?.late) this.startPass();
  }

  private startPass(): void {
    const gl = this.gl;
    const { colors, depth } = this.pass!;
    this.pass!.late = false;
    const fb = this.framebuffer(
      colors.map((c) => c?.view ?? null),
      depth?.view ?? null,
    );
    this.pass!.fb = fb;
    const first = colors.find((c) => c)?.view ?? depth!.view;
    gl.viewport(0, 0, Math.max(1, first.texture.width >> first.baseMip), Math.max(1, first.texture.height >> first.baseMip));
    gl.depthRange(0, 1);
    gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);
    colors.forEach((c, i) => {
      if (!c) return;
      c.view.texture.version++;
      if (c.resolve) c.resolve.texture.version++;
      if (c.load !== 'clear') return;
      if (c.view.texture.info.kind === 'u') gl.clearBufferuiv(gl.COLOR, i, c.clear);
      else if (c.view.texture.info.kind === 'i') gl.clearBufferiv(gl.COLOR, i, c.clear);
      else gl.clearBufferfv(gl.COLOR, i, c.clear);
    });
    if (depth) {
      depth.view.texture.version++;
      const stencil = depth.view.texture.info.format === gl.DEPTH_STENCIL;
      if (depth.loadDepth === 'clear') {
        gl.depthMask(true);
        gl.clearBufferfv(gl.DEPTH, 0, [depth.clearDepth]);
      }
      if (stencil && depth.loadStencil === 'clear') {
        gl.stencilMask(0xff);
        gl.clearBufferiv(gl.STENCIL, 0, [depth.clearStencil]);
      }
    }
  }

  endPass(): void {
    const gl = this.gl;
    const pass = this.pass;
    this.pass = null;
    if (!pass || pass.late) return;
    pass.colors.forEach((c, i) => {
      if (!c?.resolve) return;
      const to = this.framebuffer([c.resolve], null);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, pass.fb);
      gl.readBuffer(gl.COLOR_ATTACHMENT0 + i);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
      gl.disable(gl.SCISSOR_TEST);
      const { width, height } = c.view.texture;
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    });
  }

  draw(state: PassState, count: number, instances: number, first: number, indexed: boolean): void {
    const gl = this.gl;
    const pipeline = state.pipeline;
    if (!pipeline) throw new Error('draw without a pipeline');
    const program = pipeline.program;
    if (!program) throw new Error(pipeline.error ?? 'shader failed');
    this.finish(program);
    if (program.error) throw new Error(program.error);
    if (count <= 0 || instances <= 0) return;
    const made = this.makesLevel(program, state);
    if (made) {
      made.stale = true;
      return;
    }
    this.begun();
    this.draws++;
    const desc = pipeline.desc;
    gl.useProgram(program.gl);

    for (const b of program.blocks) {
      const bound = state.groups[b.group];
      const resource = bound?.group.entries.get(b.binding) as GPUBufferBinding | undefined;
      if (!bound || !resource?.buffer) throw new Error(`nothing bound at group ${b.group}, binding ${b.binding}`);
      const buffer = resource.buffer as unknown as Buffer;
      const at = bound.group.layout.dynamic.indexOf(b.binding);
      const offset = (resource.offset ?? 0) + (at >= 0 ? (bound.offsets[at] ?? 0) : 0);
      gl.bindBufferRange(gl.UNIFORM_BUFFER, b.point, buffer.gl, offset, Math.max(b.size, resource.size ?? buffer.size - offset));
    }

    for (const use of program.textures) {
      const view = viewOf(state.groups[use.texture.group]!.group.entries.get(use.texture.binding) as unknown as View | Texture);
      const sampler = use.sampler ? (state.groups[use.sampler.group]!.group.entries.get(use.sampler.binding) as unknown as Sampler) : this.nearest;
      const t = view.texture;
      if (t.rb) throw new LiveUnsupported('Reading a multisampled picture');
      this.fresh(t);
      const whole = use.kind === '2d' ? t.target === gl.TEXTURE_2D : use.kind === '2d-array' ? t.target === gl.TEXTURE_2D_ARRAY && view.baseLayer === 0 && view.layers === t.depthOrArrayLayers : use.kind === '3d';
      if (whole) {
        gl.activeTexture(gl.TEXTURE0 + use.unit);
        gl.bindTexture(t.target, t.gl);
        // a view that starts at the full size reads the texture as it is: changing the range of levels is slow, and wrong on some phones
        const own = this.pass!.colors.some((c) => c?.view.texture === t);
        if (view.baseMip === 0 && !own) this.levels(t, 0, t.mipLevelCount - 1);
        else this.levels(t, view.baseMip, view.baseMip + view.mips - 1);
      } else {
        const copy = this.reshaped(view, use.kind);
        gl.activeTexture(gl.TEXTURE0 + use.unit);
        gl.bindTexture(copy.target, copy.texture);
      }
      gl.bindSampler(use.unit, sampler.for(t.info));
    }
    // copies above read through the framebuffer binding: draw into the pass again
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pass!.fb);

    this.fixedState(desc, state);

    gl.bindVertexArray(this.vao);
    let used = 0;
    (desc.vertex.buffers ? [...desc.vertex.buffers] : []).forEach((layout, slot) => {
      if (!layout) return;
      const bound = state.vertex[slot];
      if (!bound) throw new Error(`no vertex buffer in slot ${slot}`);
      gl.bindBuffer(gl.ARRAY_BUFFER, bound.buffer.gl);
      for (const a of layout.attributes) {
        const [type, n, norm, integer] = attributeFormat(gl, a.format);
        const at = a.shaderLocation;
        used |= 1 << at;
        gl.enableVertexAttribArray(at);
        const offset = bound.offset + a.offset;
        if (integer) gl.vertexAttribIPointer(at, n, type, layout.arrayStride, offset);
        else gl.vertexAttribPointer(at, n, type, norm, layout.arrayStride, offset);
        gl.vertexAttribDivisor(at, layout.stepMode === 'instance' ? 1 : 0);
      }
    });
    for (let at = 0; at < 32; at++) if (this.enabled & (1 << at) && !(used & (1 << at))) gl.disableVertexAttribArray(at);
    this.enabled = used;

    const topology = desc.primitive?.topology ?? 'triangle-list';
    const mode = { 'point-list': gl.POINTS, 'line-list': gl.LINES, 'line-strip': gl.LINE_STRIP, 'triangle-list': gl.TRIANGLES, 'triangle-strip': gl.TRIANGLE_STRIP }[topology];
    if (indexed) {
      const index = state.index!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index.buffer.gl);
      const wide = index.format === 'uint32';
      gl.drawElementsInstanced(mode, count, wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, index.offset + first * (wide ? 4 : 2), instances);
    } else gl.drawArraysInstanced(mode, first, count, instances);
    gl.bindVertexArray(null);
  }

  private fixedState(desc: GPURenderPipelineDescriptor, state: PassState): void {
    const gl = this.gl;
    const cull = desc.primitive?.cullMode ?? 'none';
    if (cull === 'none') gl.disable(gl.CULL_FACE);
    else {
      gl.enable(gl.CULL_FACE);
      gl.cullFace(cull === 'front' ? gl.FRONT : gl.BACK);
    }
    // reversed: the flipped clip space mirrors every triangle
    gl.frontFace(desc.primitive?.frontFace === 'cw' ? gl.CCW : gl.CW);

    const ds = desc.depthStencil;
    if (ds && state.depth) {
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(compareFunc(gl, ds.depthCompare ?? 'always'));
      gl.depthMask(!!ds.depthWriteEnabled);
      if (ds.depthBias || ds.depthBiasSlopeScale) {
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(ds.depthBiasSlopeScale ?? 0, ds.depthBias ?? 0);
      } else gl.disable(gl.POLYGON_OFFSET_FILL);
      if (ds.stencilFront || ds.stencilBack) {
        gl.enable(gl.STENCIL_TEST);
        const op = (o: GPUStencilOperation = 'keep') =>
          ({ keep: gl.KEEP, zero: gl.ZERO, replace: gl.REPLACE, invert: gl.INVERT, 'increment-clamp': gl.INCR, 'decrement-clamp': gl.DECR, 'increment-wrap': gl.INCR_WRAP, 'decrement-wrap': gl.DECR_WRAP })[o];
        for (const [face, s] of [
          [gl.FRONT, ds.stencilFront ?? {}],
          [gl.BACK, ds.stencilBack ?? {}],
        ] as const) {
          gl.stencilFuncSeparate(face, compareFunc(gl, s.compare ?? 'always'), this.stencilRef, ds.stencilReadMask ?? 0xffffffff);
          gl.stencilOpSeparate(face, op(s.failOp), op(s.depthFailOp), op(s.passOp));
          gl.stencilMaskSeparate(face, ds.stencilWriteMask ?? 0xffffffff);
        }
      } else gl.disable(gl.STENCIL_TEST);
    } else {
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.STENCIL_TEST);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    const target = [...(desc.fragment?.targets ?? [])].find((t) => t) ?? null;
    const factor = (f: GPUBlendFactor) =>
      ({
        zero: gl.ZERO,
        one: gl.ONE,
        src: gl.SRC_COLOR,
        'one-minus-src': gl.ONE_MINUS_SRC_COLOR,
        'src-alpha': gl.SRC_ALPHA,
        'one-minus-src-alpha': gl.ONE_MINUS_SRC_ALPHA,
        dst: gl.DST_COLOR,
        'one-minus-dst': gl.ONE_MINUS_DST_COLOR,
        'dst-alpha': gl.DST_ALPHA,
        'one-minus-dst-alpha': gl.ONE_MINUS_DST_ALPHA,
        'src-alpha-saturated': gl.SRC_ALPHA_SATURATE,
        constant: gl.CONSTANT_COLOR,
        'one-minus-constant': gl.ONE_MINUS_CONSTANT_COLOR,
      })[f as 'one']!;
    const equation = (o: GPUBlendOperation = 'add') => ({ add: gl.FUNC_ADD, subtract: gl.FUNC_SUBTRACT, 'reverse-subtract': gl.FUNC_REVERSE_SUBTRACT, min: gl.MIN, max: gl.MAX })[o];
    const blend = target?.blend;
    if (!blend) gl.disable(gl.BLEND);
    else {
      gl.enable(gl.BLEND);
      const c = blend.color;
      const a = blend.alpha;
      gl.blendEquationSeparate(equation(c.operation), equation(a.operation));
      gl.blendFuncSeparate(factor(c.srcFactor ?? 'one'), factor(c.dstFactor ?? 'zero'), factor(a.srcFactor ?? 'one'), factor(a.dstFactor ?? 'zero'));
    }
    const mask = target?.writeMask ?? 15;
    gl.colorMask(!!(mask & 1), !!(mask & 2), !!(mask & 4), !!(mask & 8));
    if (desc.multisample?.alphaToCoverageEnabled) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    else gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
  }

  /* ------------------------------- canvas ------------------------------- */

  /** Draw a picture (premultiplied) over the whole canvas, covering it. */
  present(texture: GPUTexture): void {
    const gl = this.gl;
    const t = texture as unknown as Texture;
    if (!this.presenter) {
      const program = gl.createProgram()!;
      for (const [type, source] of [
        [gl.VERTEX_SHADER, PRESENT_VS],
        [gl.FRAGMENT_SHADER, PRESENT_FS],
      ] as const) {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, source);
        gl.compileShader(s);
        gl.attachShader(program, s);
      }
      gl.linkProgram(program);
      this.presenter = { program, canvas: gl.getUniformLocation(program, 'canvas')! };
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    for (const c of [gl.BLEND, gl.DEPTH_TEST, gl.STENCIL_TEST, gl.SCISSOR_TEST, gl.CULL_FACE]) gl.disable(c);
    gl.colorMask(true, true, true, true);
    gl.useProgram(this.presenter.program);
    gl.uniform2f(this.presenter.canvas, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(t.target, t.gl);
    this.fresh(t);
    this.levels(t, 0, t.mipLevelCount - 1);
    this.smooth ??= new Sampler(this, { magFilter: 'linear', minFilter: 'linear' });
    gl.bindSampler(0, this.smooth.for(t.info));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  destroy(): void {
    this.destroyed = true;
  }
}

function attributeFormat(gl: GL, format: GPUVertexFormat): [type: number, count: number, normalised: boolean, integer: boolean] {
  const m = /^(float|uint|sint|unorm|snorm)(8|16|32)(?:x(\d))?$/.exec(format);
  if (!m) throw new LiveUnsupported(`The vertex format ${format}`);
  const [, kind, bits, n] = m;
  const signed = kind === 'sint' || kind === 'snorm';
  const type =
    kind === 'float'
      ? bits === '16'
        ? gl.HALF_FLOAT
        : gl.FLOAT
      : bits === '8'
        ? signed
          ? gl.BYTE
          : gl.UNSIGNED_BYTE
        : bits === '16'
          ? signed
            ? gl.SHORT
            : gl.UNSIGNED_SHORT
          : signed
            ? gl.INT
            : gl.UNSIGNED_INT;
  return [type, Number(n ?? 1), kind === 'unorm' || kind === 'snorm', kind === 'uint' || kind === 'sint'];
}

export type LiveDevice = GPUDevice & {
  gl: WebGL2RenderingContext;
  /** Start compiling shaders ahead of need. */
  warm(programs: Iterable<LiveProgram>): Promise<void>;
  /** Resolves when the shaders asked for so far are compiled. */
  compiled(): Promise<void>;
  present(texture: GPUTexture): void;
  draws: number;
};

/** A WebGPU-shaped device on a WebGL2 context. */
export function createLiveDevice(gl: WebGL2RenderingContext, options: LiveDeviceOptions): LiveDevice {
  const device = new Device(gl, options);
  if (options.strict) {
    const submit = device.queue.submit.bind(device.queue);
    device.queue.submit = (buffers) => {
      submit(buffers);
      const e = gl.getError();
      if (e) throw new Error(`WebGL error 0x${e.toString(16)}`);
    };
  }
  return device as unknown as LiveDevice;
}
