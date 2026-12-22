/**
 * Simulate Points, "Bump into picture" with a picture that CHANGES: the same signed distance field as `colliderFromPixels` (collider.ts),
 * built on the graphics card from the picture texture, so nothing is read back. Same mask rule (transparency first, brightness when the
 * picture has none: the first pass notes any see-through pixel in a flag the second pass reads, so it is decided per picture on the card),
 * the same grid (at most 768 cells on the long side, a cell is solid when any of its pixels is) and the same [1 2 1] blur, twice. Distances
 * come from jump flooding instead of the exact transform (off by well under a cell, and only in rare spots).
 *
 * One submit per build: 1 occupancy + 1 seed + about 12 jump + 1 distance + 2 blur passes, all at the grid size. About 32 bytes per cell
 * of buffers and textures, made once per grid size and reused for every picture after that.
 */
import { PICTURE_WIDTH } from '../points';
import type { ImageValue } from '../../types';
import type { SimAlloc } from './solver';

export const FIELD_MAX_SIDE = 768;

/** What the step shader needs to read the field (the numbers of ColliderData without the processor side array). */
export interface FieldGeometry {
  gw: number;
  gh: number;
  cell: number;
  halfW: number;
  halfH: number;
}

export function fieldGeometry(width: number, height: number, maxSide = FIELD_MAX_SIDE): FieldGeometry & { block: number } {
  const block = Math.max(1, Math.ceil(Math.max(width, height) / maxSide));
  const unit = PICTURE_WIDTH / width;
  return { block, gw: Math.ceil(width / block), gh: Math.ceil(height / block), cell: block * unit, halfW: PICTURE_WIDTH / 2, halfH: (height * unit) / 2 };
}

/** Jump distances: from half the grid down to 1, then 2 and 1 again to clean up the rare misses. */
export function jumpSteps(gw: number, gh: number): number[] {
  const out: number[] = [];
  let k = 1;
  while (k * 2 < Math.max(gw, gh)) k *= 2;
  for (; k >= 1; k = Math.floor(k / 2)) out.push(k);
  out.push(2, 1);
  return out;
}

const HEAD = /* wgsl */ `
struct P { w: u32, h: u32, gw: u32, gh: u32, block: u32, jump: u32, cell: f32, pad: u32 }
@group(0) @binding(0) var<uniform> p: P;
const NONE = 0xffffffffu;
`;

// bit 0: solid by alpha, bit 1: solid by brightness, of the straight 8 bit pixels `gpu.read` would give
const OCCUPY = HEAD + /* wgsl */ `
@group(0) @binding(1) var pic: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> occ: array<u32>;
@group(0) @binding(3) var<storage, read_write> seeThrough: atomic<u32>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.gw || id.y >= p.gh) { return; }
  let x0 = id.x * p.block;
  let y0 = id.y * p.block;
  var bits = 0u;
  var holes = false;
  for (var y = y0; y < min(y0 + p.block, p.h); y++) {
    for (var x = x0; x < min(x0 + p.block, p.w); x++) {
      let c = clamp(textureLoad(pic, vec2i(i32(x), i32(y)), 0), vec4f(0.0), vec4f(1.0));
      let a = floor(c.a * 255.0 + 0.5);
      var rgb = floor(c.rgb * 255.0 + 0.5);
      if (a != 0.0 && a != 255.0) { rgb = min(floor(rgb * 255.0 / a + 0.5), vec3f(255.0)); }
      if (a < 250.0) { holes = true; }
      if (a > 127.0) { bits |= 1u; }
      if (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b > 127.0) { bits |= 2u; }
    }
  }
  occ[id.y * p.gw + id.x] = bits;
  if (holes) { atomicStore(&seeThrough, 1u); }
}`;

// per cell: x = nearest solid cell, y = nearest empty cell (packed x | y << 16)
const SEED = HEAD + /* wgsl */ `
@group(0) @binding(1) var<storage, read> occ: array<u32>;
@group(0) @binding(2) var<storage, read> seeThrough: array<u32>;
@group(0) @binding(3) var<storage, read_write> seeds: array<vec2u>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.gw || id.y >= p.gh) { return; }
  let i = id.y * p.gw + id.x;
  let bit = select(2u, 1u, seeThrough[0] != 0u);
  let me = id.x | (id.y << 16u);
  if ((occ[i] & bit) != 0u) { seeds[i] = vec2u(me, NONE); } else { seeds[i] = vec2u(NONE, me); }
}`;

const JUMP = HEAD + /* wgsl */ `
@group(0) @binding(1) var<storage, read> src: array<vec2u>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec2u>;
fn d2(s: u32, at: vec2i) -> u32 {
  if (s == NONE) { return NONE; }
  let d = vec2i(i32(s & 0xffffu), i32(s >> 16u)) - at;
  return u32(d.x * d.x + d.y * d.y);
}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.gw || id.y >= p.gh) { return; }
  let at = vec2i(id.xy);
  let k = i32(p.jump);
  var best = src[id.y * p.gw + id.x];
  var dist = vec2u(d2(best.x, at), d2(best.y, at));
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let q = at + vec2i(i, j) * k;
      if ((i == 0 && j == 0) || q.x < 0 || q.y < 0 || q.x >= i32(p.gw) || q.y >= i32(p.gh)) { continue; }
      let s = src[u32(q.y) * p.gw + u32(q.x)];
      let a = d2(s.x, at);
      let b = d2(s.y, at);
      if (a < dist.x) { dist.x = a; best.x = s.x; }
      if (b < dist.y) { dist.y = b; best.y = s.y; }
    }
  }
  dst[id.y * p.gw + id.x] = best;
}`;

// signed distance in cells, the same numbers colliderFromPixels starts from
const DISTANCE = HEAD + /* wgsl */ `
@group(0) @binding(1) var<storage, read> seeds: array<vec2u>;
@group(0) @binding(2) var<storage, read_write> dist: array<f32>;
fn cells(s: u32, at: vec2i, none: f32) -> f32 {
  if (s == NONE) { return none; }
  return length(vec2f(vec2i(i32(s & 0xffffu), i32(s >> 16u)) - at));
}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.gw || id.y >= p.gh) { return; }
  let i = id.y * p.gw + id.x;
  let at = vec2i(id.xy);
  let s = seeds[i];
  if (s.x == (id.x | (id.y << 16u))) {
    dist[i] = -min(10000.0, cells(s.y, at, 20000.0) - 0.5);
  } else {
    dist[i] = min(10000.0, cells(s.x, at, 10000.0)) - 0.5;
  }
}`;

const BLUR_BODY = /* wgsl */ `
@group(0) @binding(1) var<storage, read> src: array<f32>;
fn at(x: i32, y: i32) -> f32 {
  return src[u32(clamp(y, 0, i32(p.gh) - 1)) * p.gw + u32(clamp(x, 0, i32(p.gw) - 1))];
}
fn blurred(x: i32, y: i32) -> f32 {
  let a = (at(x - 1, y - 1) + 2.0 * at(x, y - 1) + at(x + 1, y - 1)) / 4.0;
  let b = (at(x - 1, y) + 2.0 * at(x, y) + at(x + 1, y)) / 4.0;
  let c = (at(x - 1, y + 1) + 2.0 * at(x, y + 1) + at(x + 1, y + 1)) / 4.0;
  return (a + 2.0 * b + c) / 4.0;
}
`;
const BLUR = HEAD + BLUR_BODY + /* wgsl */ `
@group(0) @binding(2) var<storage, read_write> dst: array<f32>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.gw || id.y >= p.gh) { return; }
  dst[id.y * p.gw + id.x] = blurred(i32(id.x), i32(id.y));
}`;
const BLUR_OUT = HEAD + BLUR_BODY + /* wgsl */ `
@group(0) @binding(2) var out: texture_storage_2d<r32float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.gw || id.y >= p.gh) { return; }
  textureStore(out, vec2i(id.xy), vec4f(blurred(i32(id.x), i32(id.y)) * p.cell, 0.0, 0.0, 0.0));
}`;

const SHADERS = { occupy: OCCUPY, seed: SEED, jump: JUMP, distance: DISTANCE, blur: BLUR, out: BLUR_OUT } as const;
type Name = keyof typeof SHADERS;
const pipelines = new WeakMap<GPUDevice, Map<Name, GPUComputePipeline>>();
function pipeline(device: GPUDevice, name: Name): GPUComputePipeline {
  let m = pipelines.get(device);
  if (!m) pipelines.set(device, (m = new Map()));
  let p = m.get(name);
  if (!p) {
    p = device.createComputePipeline({ label: `points-sim field ${name}`, layout: 'auto', compute: { module: device.createShaderModule({ label: `points-sim field ${name}`, code: SHADERS[name] }), entryPoint: 'main' } });
    m.set(name, p);
  }
  return p;
}

interface Parts {
  geom: FieldGeometry & { block: number };
  width: number;
  height: number;
  texture: GPUTexture;
  buffers: GPUBuffer[];
  seeThrough: GPUBuffer;
  /** The occupancy pass needs the picture: its bind group is made per picture texture. */
  uni: GPUBuffer;
  occ: GPUBuffer;
  rest: { name: Name; group: GPUBindGroup }[];
  pictures: WeakMap<GPUTexture, GPUBindGroup>;
}

export class GpuField {
  private parts: Parts | null = null;

  constructor(
    readonly device: GPUDevice,
    private readonly alloc: SimAlloc,
  ) {}

  /** Build the field of this picture. The texture is the same object as last time while the picture keeps its size. */
  build(image: Pick<ImageValue, 'texture' | 'width' | 'height'>): { texture: GPUTexture; geom: FieldGeometry } {
    let s = this.parts;
    if (!s || s.width !== image.width || s.height !== image.height) {
      this.dispose();
      s = this.parts = this.make(image.width, image.height);
    }
    let first = s.pictures.get(image.texture);
    if (!first) {
      first = this.group('occupy', [{ buffer: s.uni, size: 32 }, image.texture.createView(), { buffer: s.occ }, { buffer: s.seeThrough }]);
      s.pictures.set(image.texture, first);
    }
    const x = Math.ceil(s.geom.gw / 8);
    const y = Math.ceil(s.geom.gh / 8);
    const enc = this.device.createCommandEncoder({ label: 'points-sim field' });
    enc.clearBuffer(s.seeThrough);
    const pass = enc.beginComputePass({ label: 'points-sim field' });
    for (const step of [{ name: 'occupy' as Name, group: first }, ...s.rest]) {
      pass.setPipeline(pipeline(this.device, step.name));
      pass.setBindGroup(0, step.group);
      pass.dispatchWorkgroups(x, y);
    }
    pass.end();
    this.device.queue.submit([enc.finish()]);
    return { texture: s.texture, geom: s.geom };
  }

  private group(name: Name, resources: GPUBindingResource[]): GPUBindGroup {
    return this.device.createBindGroup({ layout: pipeline(this.device, name).getBindGroupLayout(0), entries: resources.map((resource, binding) => ({ binding, resource })) });
  }

  private make(width: number, height: number): Parts {
    const geom = fieldGeometry(width, height);
    const cells = geom.gw * geom.gh;
    if (!this.alloc.createTexture) throw new Error('points-sim: the collider texture needs the app GPU allocator');
    const buffers: GPUBuffer[] = [];
    const mk = (label: string, size: number, usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST) => {
      const b = this.alloc.create({ label: `points-sim field ${label}`, size: Math.max(16, size), usage });
      buffers.push(b);
      return b;
    };
    const jumps = jumpSteps(geom.gw, geom.gh);
    const uni = mk('uniforms', 256 * (jumps.length + 1), GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    for (let i = 0; i <= jumps.length; i++) {
      const u = new ArrayBuffer(32);
      new Uint32Array(u).set([width, height, geom.gw, geom.gh, geom.block, i ? jumps[i - 1] : 0]);
      new Float32Array(u)[6] = geom.cell;
      this.device.queue.writeBuffer(uni, i * 256, u);
    }
    const occ = mk('occupancy', cells * 4);
    const seeThrough = mk('see through', 4);
    const seeds = [mk('seeds a', cells * 8), mk('seeds b', cells * 8)];
    const dist = [mk('distance', cells * 4), mk('blur', cells * 4)];
    const texture = this.alloc.createTexture({ label: 'points-sim solid field', size: [geom.gw, geom.gh], format: 'r32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST });
    const u = (slice: number) => ({ buffer: uni, offset: slice * 256, size: 32 });
    const rest: Parts['rest'] = [{ name: 'seed', group: this.group('seed', [u(0), { buffer: occ }, { buffer: seeThrough }, { buffer: seeds[0] }]) }];
    for (let i = 0; i < jumps.length; i++) rest.push({ name: 'jump', group: this.group('jump', [u(i + 1), { buffer: seeds[i % 2] }, { buffer: seeds[1 - (i % 2)] }]) });
    rest.push({ name: 'distance', group: this.group('distance', [u(0), { buffer: seeds[jumps.length % 2] }, { buffer: dist[0] }]) });
    rest.push({ name: 'blur', group: this.group('blur', [u(0), { buffer: dist[0] }, { buffer: dist[1] }]) });
    rest.push({ name: 'out', group: this.group('out', [u(0), { buffer: dist[1] }, texture.createView()]) });
    return { geom, width, height, texture, buffers, seeThrough, uni, occ, rest, pictures: new WeakMap() };
  }

  dispose(): void {
    const s = this.parts;
    if (!s) return;
    this.parts = null;
    if (this.alloc.destroyTexture) this.alloc.destroyTexture(s.texture);
    else s.texture.destroy();
    for (const b of s.buffers) this.alloc.destroy(b);
  }
}
