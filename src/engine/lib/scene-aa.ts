/**
 * Antialiasing of the 3D Scene ("Antialiasing" setting).
 * A High or Best picture is the whole scene drawn several times with the camera moved inside the pixel (places taken from a
 * Blackman-Harris filter 1.5 px wide, as Cycles filters), averaged in linear light. Every frame uses the same places, so nothing flickers.
 * Depth is not averaged: a pixel gets the nearest surface found in it when that surface covers at least a fifth of the pixel, so a
 * depth-reading node (Defocus) keeps the soft outline instead of cutting it off.
 * Also here: the linear-light MSAA resolve and the mip chains of pictures on models.
 */
import type { CameraValue, ImageValue, NodeGpu } from '../types';

/** 'fast' is the picture as it always was (4x MSAA only). */
export interface AaPlan {
  /** Linear-light MSAA resolve, specular antialiasing, filtered textures. */
  improved: boolean;
  /** Camera shifts that are averaged (1 = none). */
  samples: number;
  /** While the view stands still it sharpens to this many (0 = it does not). */
  refineTo: number;
}

export const AA_FAST: AaPlan = { improved: false, samples: 1, refineTo: 0 };
const SHIFTS = { high: 4, best: 16 } as const;

/** What the setting means for this ask. Automatic: the view draws once and sharpens to Best while it stands, a render takes High. */
export function aaPlan(mode: unknown, quality: 'preview' | 'final'): AaPlan {
  if (mode !== 'auto' && mode !== 'high' && mode !== 'best') return AA_FAST;
  const want = mode === 'auto' ? (quality === 'final' ? SHIFTS.high : SHIFTS.best) : SHIFTS[mode];
  return quality === 'final' ? { improved: true, samples: want, refineTo: 0 } : { improved: true, samples: 1, refineTo: want };
}

/** The filter's full width in pixels (Cycles' default). */
export const AA_WIDTH = 1.5;

/** Where the fraction `u` (0..1) of a Blackman-Harris window of width 1 lies, -0.5..0.5 (the ray tracer has the same in WGSL). */
function blackmanHarrisAt(u: number): number {
  const a = 2 * Math.PI;
  const cdf = (t: number) => t - (0.48829 * Math.sin(a * t) / a - 0.14128 * Math.sin(2 * a * t) / (2 * a) + 0.01168 * Math.sin(3 * a * t) / (3 * a)) / 0.35875;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    if (cdf(m) < u) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2 - 0.5;
}

/** `n` places inside a pixel (in pixels from its centre), spread over the filter; the most central one first (its depth is the fallback). */
export function aaOffsets(n: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let k = i, f = 0.5; k > 0; k >>= 1, f /= 2) v += (k & 1) * f;
    out.push([blackmanHarrisAt((i + 0.5) / n) * AA_WIDTH, blackmanHarrisAt(v + 0.5 / n) * AA_WIDTH]);
  }
  return out.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
}

/** The camera moved by (dx, dy) pixels of a W x H picture, without changing its perspective. */
export function shiftedCamera(cam: CameraValue, dx: number, dy: number, width: number, height: number): CameraValue {
  const short = Math.min(width, height);
  return { ...cam, shift: [cam.shift[0] + dx / short, cam.shift[1] + dy / short] };
}

// colour: premultiplied sRGB in, premultiplied LINEAR summed (the sum of `count` pictures)
const ADD_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = vec2<i32>(floor(px));
  let s = textureLoad(S, p, 0);
  var lin = vec3f(0.0);
  if (s.a > 0.0) { lin = srgbToLinear(min(s.rgb / s.a, vec3f(1.0))) * s.a; }
  return textureLoad(P, p, 0) * u.keep + vec4f(lin, s.a);
}
`;
const OUT_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = textureLoad(P, vec2<i32>(floor(px)), 0) / u.count;
  if (s.a <= 0.0) { return vec4f(0.0); }
  return vec4f(linearToSrgb(clamp(s.rgb / s.a, vec3f(0.0), vec3f(1.0))) * s.a, s.a);
}
`;
// depth state: r = nearest distance so far (0 = none), g = how many samples found about that, b = the first sample's distance, a = 1
const DEPTH_ADD_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = vec2<i32>(floor(px));
  let s = textureLoad(S, p, 0);
  var o = textureLoad(P, p, 0) * u.keep;
  let d = select(0.0, s.r, s.a > 0.5);
  if (u.first > 0.5) { o.b = d; }
  if (d > 0.0) {
    if (o.r <= 0.0 || d < o.r * 0.99) { o = vec4f(d, 1.0, o.b, 1.0); }
    else if (d <= o.r * 1.01) { o = vec4f(min(o.r, d), o.g + 1.0, o.b, 1.0); }
  }
  return o;
}
`;
const DEPTH_OUT_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = textureLoad(P, vec2<i32>(floor(px)), 0);
  var d = s.b;
  if (s.r > 0.0 && s.g >= u.count * 0.2) { d = s.r; }
  if (d <= 0.0) { return vec4f(0.0); }
  return vec4f(d, d, d, 1.0);
}
`;

export interface AaView {
  image: ImageValue;
  depth: ImageValue | null;
}

/** A sum of pictures in progress. Lives inside one render; `Sharpening` below keeps one across asks. */
export class AaSum {
  colour: { texture: GPUTexture; width: number; height: number; unit: number } | null = null;
  depth: { texture: GPUTexture } | null = null;
  count = 0;
  constructor(private readonly gpu: NodeGpu) {}

  /** Add one view (consumed: its textures are recycled). */
  add(view: AaView): void {
    const gpu = this.gpu;
    const size = { width: view.image.width, height: view.image.height, unit: view.image.unit };
    const first = this.count === 0;
    const zero = first ? gpu.alloc(size.width, size.height, size.unit, 'rgba16float') : null;
    const next = gpu.pass({ label: 'scene aa add', size, format: 'rgba16float', textures: { S: view.image, P: this.colour ?? zero! }, uniforms: { keep: first ? 0 : 1 }, wgsl: ADD_WGSL });
    if (this.colour) gpu.recycle(this.colour);
    this.colour = next;
    gpu.recycle(view.image);
    if (view.depth) {
      const d = gpu.pass({ label: 'scene aa depth', size, format: 'rgba16float', textures: { S: view.depth, P: this.depth ?? zero! }, uniforms: { keep: first ? 0 : 1, first: first ? 1 : 0 }, wgsl: DEPTH_ADD_WGSL });
      if (this.depth) gpu.recycle(this.depth);
      this.depth = d;
      gpu.recycle(view.depth);
    }
    if (zero) gpu.recycle(zero);
    this.count++;
  }

  /** The average so far (new pictures, the caller's). */
  result(wantDepth: boolean): AaView {
    const c = this.colour!;
    const size = { width: c.width, height: c.height, unit: c.unit };
    const image = this.gpu.pass({ label: 'scene aa', size, format: 'rgba8unorm', textures: { P: c }, uniforms: { count: this.count }, wgsl: OUT_WGSL });
    const depth = wantDepth && this.depth ? this.gpu.pass({ label: 'scene aa depth out', size, format: 'rgba16float', textures: { P: this.depth }, uniforms: { count: this.count }, wgsl: DEPTH_OUT_WGSL }) : null;
    return { image, depth };
  }
}

/** `render(k)` = the picture with the camera at `offsets[k]`. Stops early (with fewer places) when the next one would pass `deadline`. */
export async function averaged(gpu: NodeGpu, samples: number, wantDepth: boolean, deadline: number | undefined, render: (offset: [number, number]) => Promise<AaView>): Promise<AaView> {
  const sum = new AaSum(gpu);
  const offsets = aaOffsets(samples);
  const started = performance.now();
  for (const o of offsets) {
    if (sum.count && deadline !== undefined && performance.now() + ((performance.now() - started) / sum.count) * 1.5 > deadline) break;
    sum.add(await render(o));
  }
  return sum.result(wantDepth);
}

// ---- a standing view: a few more places on every ask, kept on the card between asks ----
/** Places added per ask. */
const STEP = 4;
/** Sums in progress kept per device. The viewer, a feed to the Output and the background filling ask in turn. */
const KEPT = 4;
/** Pictures remembered as asked once (only their key, no texture). */
const SEEN = 48;
interface Standing { key: string; count: number; colour: GPUTexture | null; depth: GPUTexture | null }
const standing = new WeakMap<GPUDevice, Standing[]>();
const seen = new WeakMap<GPUDevice, Set<string>>();

const ids = new WeakMap<object, number>();
let idCounter = 0;
const idOf = (o: object): number => ids.get(o) ?? (ids.set(o, ++idCounter), idCounter);

/** What a picture is made of, as text: numbers and words by value, pictures, meshes' arrays and other card things by identity. */
export function signature(v: unknown, deep = 0): string {
  if (v === null || typeof v !== 'object') return typeof v === 'function' ? '' : String(v);
  if (Array.isArray(v)) return v.length > 4096 || deep > 6 ? `#${idOf(v)}` : `[${v.map((x) => signature(x, deep + 1)).join(',')}]`;
  const proto = Object.getPrototypeOf(v);
  if ((proto !== Object.prototype && proto !== null) || 'texture' in v || deep > 6) return `#${idOf(v)}`;
  return `{${Object.entries(v).map(([k, x]) => `${k}:${signature(x, deep + 1)}`).join(',')}}`;
}

/**
 * The next step of a standing view's sharpening. The first ask of a picture only remembers it (`picture` null: the caller draws the plain
 * view, so orbiting and dragging cost nothing extra); later asks add places until `target`, then forget it.
 */
export async function sharpen(gpu: NodeGpu, key: string, target: number, wantDepth: boolean, render: (offset: [number, number]) => Promise<AaView>): Promise<{ picture: AaView | null; count: number }> {
  const device = gpu.device;
  let list = standing.get(device);
  if (!list) standing.set(device, (list = []));
  const drop = (e: Standing) => {
    for (const t of [e.colour, e.depth]) if (t) gpu.destroyTexture(t);
    e.colour = e.depth = null;
  };
  // the first ask of a picture: only its key is noted, so a picture on the move never costs a sum another one is building
  let asked = seen.get(device);
  if (!asked) seen.set(device, (asked = new Set()));
  let entry = list.find((e) => e.key === key);
  if (!entry) {
    if (!asked.has(key)) {
      asked.add(key);
      if (asked.size > SEEN) asked.delete(asked.values().next().value!);
      return { picture: null, count: 0 };
    }
    entry = { key, count: 0, colour: null, depth: null };
  } else list.splice(list.indexOf(entry), 1);
  // most recently asked last
  list.push(entry);
  while (list.length > KEPT) drop(list.shift()!);
  const sum = new AaSum(gpu);
  const offsets = aaOffsets(target);
  if (entry.colour) sum.count = entry.count;
  for (let k = entry.count; k < Math.min(target, entry.count + STEP); k++) {
    const view = await render(offsets[k]);
    if (entry.colour && !sum.colour) {
      sum.colour = { texture: entry.colour, width: view.image.width, height: view.image.height, unit: view.image.unit };
      sum.depth = entry.depth ? { texture: entry.depth } : null;
    }
    sum.add(view);
  }
  const picture = sum.result(wantDepth);
  // evicted while drawing (another scene was asked): the picture is still this ask's answer
  if (!list.includes(entry)) return { picture, count: sum.count };
  if (sum.count >= target) {
    drop(entry);
    list.splice(list.indexOf(entry), 1);
    asked.delete(key);
    return { picture, count: sum.count };
  }
  const own = (old: GPUTexture | null, from: GPUTexture) => {
    const t = old ?? gpu.createTexture({ label: 'scene aa kept', size: [from.width, from.height], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    const enc = device.createCommandEncoder({ label: 'scene aa keep' });
    enc.copyTextureToTexture({ texture: from }, { texture: t }, [from.width, from.height]);
    device.queue.submit([enc.finish()]);
    return t;
  };
  entry.colour = own(entry.colour, sum.colour!.texture);
  if (sum.depth) entry.depth = own(entry.depth, sum.depth.texture);
  entry.count = sum.count;
  return { picture, count: sum.count };
}

// ---- the 4x MSAA samples averaged in linear light (the hardware resolve averages the sRGB numbers: a bright edge on dark stays stepped) ----
const RESOLVE_WGSL = /* wgsl */ `
@group(0) @binding(0) var ms: texture_multisampled_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32((i << 1u) & 2u) * 2.0 - 1.0, f32(i & 2u) * 2.0 - 1.0, 0.0, 1.0); }
fn toLin(c: vec3f) -> vec3f { return select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045)); }
fn toSrgb(c: vec3f) -> vec3f { return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308)); }
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = vec2<i32>(pos.xy);
  var sum = vec4f(0.0);
  var same = true;
  let s0 = textureLoad(ms, p, 0);
  for (var k = 0; k < 4; k++) {
    let s = textureLoad(ms, p, k);
    same = same && all(s == s0);
    if (s.a > 0.0) { sum += vec4f(toLin(min(s.rgb / s.a, vec3f(1.0))) * s.a, s.a); }
  }
  // inside a surface nothing is converted back and forth
  if (same) { return s0; }
  if (sum.a <= 0.0) { return vec4f(0.0); }
  let a = sum.a * 0.25;
  return vec4f(toSrgb(sum.rgb / sum.a) * a, a);
}
`;
const resolvers = new WeakMap<GPUDevice, GPURenderPipeline>();

/** Encode: `msaa` (4 samples, TEXTURE_BINDING, stored) resolved into `out` (rgba8unorm). */
export function encodeLinearResolve(gpu: NodeGpu, enc: GPUCommandEncoder, msaa: GPUTexture, out: GPUTexture): void {
  encodeResolve(gpu, enc, msaa, out, resolvers, RESOLVE_WGSL);
}

function encodeResolve(gpu: NodeGpu, enc: GPUCommandEncoder, msaa: GPUTexture, out: GPUTexture, kept: WeakMap<GPUDevice, GPURenderPipeline>, code: string): void {
  const device = gpu.device;
  let p = kept.get(device);
  if (!p) {
    const module = device.createShaderModule({ label: 'scene aa resolve', code });
    p = device.createRenderPipeline({ label: 'scene aa resolve', layout: 'auto', vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] } });
    kept.set(device, p);
  }
  const pass = enc.beginRenderPass({ colorAttachments: [{ view: gpu.view(out), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
  pass.setPipeline(p);
  pass.setBindGroup(0, device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ binding: 0, resource: gpu.view(msaa) }] }));
  pass.draw(3);
  pass.end();
}

/** "Hard pixels": the picture without antialiasing, one of the 4 samples per pixel as it is. */
const HARD_WGSL = /* wgsl */ `
@group(0) @binding(0) var ms: texture_multisampled_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32((i << 1u) & 2u) * 2.0 - 1.0, f32(i & 2u) * 2.0 - 1.0, 0.0, 1.0); }
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f { return textureLoad(ms, vec2<i32>(pos.xy), 0); }
`;
const hards = new WeakMap<GPUDevice, GPURenderPipeline>();

export function encodeHardResolve(gpu: NodeGpu, enc: GPUCommandEncoder, msaa: GPUTexture, out: GPUTexture): void {
  encodeResolve(gpu, enc, msaa, out, hards, HARD_WGSL);
}

// ---- mip chains for the pictures on models, so a fine texture seen small or at a low angle is averaged, not sampled here and there ----
const DOWN_WGSL = /* wgsl */ `
@group(0) @binding(0) var src: texture_2d<f32>;
override colour: bool = false;
override same: bool = false; // level 0: the picture as it is
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32((i << 1u) & 2u) * 2.0 - 1.0, f32(i & 2u) * 2.0 - 1.0, 0.0, 1.0); }
fn toLin(c: vec3f) -> vec3f { return select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045)); }
fn toSrgb(c: vec3f) -> vec3f { return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308)); }
// the four texels under this one; colours are averaged in linear light (as the eye sees them from far), other maps as they are stored
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  if (same) { return textureLoad(src, vec2<i32>(pos.xy), 0); }
  let size = vec2<i32>(textureDimensions(src));
  let p = vec2<i32>(pos.xy) * 2;
  var sum = vec4f(0.0);
  for (var k = 0; k < 4; k++) {
    let s = textureLoad(src, min(p + vec2<i32>(k & 1, k >> 1), size - 1), 0);
    if (colour) { if (s.a > 0.0) { sum += vec4f(toLin(min(s.rgb / s.a, vec3f(1.0))) * s.a, s.a); } } else { sum += s; }
  }
  if (!colour || sum.a <= 0.0) { return sum * 0.25; }
  let a = sum.a * 0.25;
  return vec4f(toSrgb(sum.rgb / sum.a) * a, a);
}
`;
const downs = new WeakMap<GPUDevice, Map<string, GPURenderPipeline>>();

/** Mipped copies kept between renders per device: at most this many bytes and pictures, the longest unused go first. */
const MIP_BYTES = 192 * 1024 * 1024;
const MIP_COUNT = 64;
interface Mipped { texture: GPUTexture; bytes: number }
type Picture = { texture: GPUTexture };
// keyed by the picture's VALUE: a picture that changed comes as a new value (every pass, upload and decode makes one), a picture that
// did not change is the same object, frame after frame
const mipped = new WeakMap<GPUDevice, Map<Picture, Mipped[]>>();
export const mipDebug = { built: 0 };

/** Mipped copies of pictures, made when the picture changes and kept; call `release` after the draw is submitted (it trims the store). */
export class Mips {
  constructor(private readonly gpu: NodeGpu) {}

  private store(): Map<Picture, Mipped[]> {
    let m = mipped.get(this.gpu.device);
    if (!m) mipped.set(this.gpu.device, (m = new Map()));
    return m;
  }

  /** `colour`: the picture is a colour (not a normal or roughness map). */
  of(image: Picture, colour = true): GPUTexture {
    const src = image.texture;
    if (src.mipLevelCount > 1 || Math.max(src.width, src.height) < 4 || (src.format !== 'rgba8unorm' && src.format !== 'rgba16float')) return src;
    const store = this.store();
    const kept = store.get(image) ?? [];
    const at = colour ? 0 : 1;
    // most recently used last
    store.delete(image);
    store.set(image, kept);
    if (kept[at]) return kept[at].texture;
    mipDebug.built++;
    const gpu = this.gpu;
    const device = gpu.device;
    let cache = downs.get(device);
    if (!cache) downs.set(device, (cache = new Map()));
    const pipelineFor = (same: boolean): GPURenderPipeline => {
      const kind = `${src.format} ${colour} ${same}`;
      let p = cache!.get(kind);
      if (!p) {
        const module = device.createShaderModule({ label: 'scene aa mips', code: DOWN_WGSL });
        p = device.createRenderPipeline({ label: 'scene aa mips', layout: 'auto', vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', constants: { colour: colour ? 1 : 0, same: same ? 1 : 0 }, targets: [{ format: src.format }] } });
        cache!.set(kind, p);
      }
      return p;
    };
    const mips = Math.floor(Math.log2(Math.max(src.width, src.height))) + 1;
    const tex = gpu.createTexture({ label: 'scene aa mipped picture', size: [src.width, src.height], format: src.format, mipLevelCount: mips, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT });
    const enc = device.createCommandEncoder({ label: 'scene aa mips' });
    for (let level = 0; level < mips; level++) {
      const pipeline = pipelineFor(level === 0);
      const from = level === 0 ? gpu.view(src) : tex.createView({ baseMipLevel: level - 1, mipLevelCount: 1 });
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: tex.createView({ baseMipLevel: level, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store' }] });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: from }] }));
      pass.draw(3);
      pass.end();
    }
    device.queue.submit([enc.finish()]);
    kept[at] = { texture: tex, bytes: Math.ceil(src.width * src.height * (src.format === 'rgba16float' ? 8 : 4) * 4 / 3) };
    return tex;
  }

  release(): void {
    const store = this.store();
    let bytes = 0;
    let count = 0;
    for (const list of store.values()) for (const m of list) if (m) (bytes += m.bytes), count++;
    for (const [image, list] of store) {
      if (bytes <= MIP_BYTES && count <= MIP_COUNT) break;
      for (const m of list) {
        if (!m) continue;
        bytes -= m.bytes;
        count--;
        this.gpu.destroyTexture(m.texture);
      }
      store.delete(image);
    }
  }
}

/** What the model shaders need for filtered pictures: whether it is on and the pixel's footprint, set by the fragment stage. Include once per module. */
export const MAP_GRAD_WGSL = /* wgsl */ `
var<private> gAaOn: f32;
var<private> gAaMapDx: vec2f;
var<private> gAaMapDy: vec2f;
`;

/**
 * A shader changed by replacing one of its lines: throws when the line is not there, so a reworded shader cannot silently lose what
 * the change added.
 */
export function patchWgsl(wgsl: string, find: string | RegExp, replace: string | ((match: string, ...groups: string[]) => string)): string {
  const found = typeof find === 'string' ? wgsl.includes(find) : wgsl.search(find) >= 0;
  if (!found) throw new Error(`shader line to change was not found: ${String(find).slice(0, 80)}`);
  return wgsl.replace(find, replace as string);
}

/** The lines a Material's picture read gets (lib/gen-material.ts, `filtered`): through the picture's mip chain when `gAaOn` is set. */
export const filteredTap = (tex: string): string => `if (gAaOn > 0.5) {
    if (gMeshUv.z > 0.5) { return unpremul(textureSampleGrad(${tex}, smp, uv, gAaMapDx, gAaMapDy)); }
    return unpremul(textureSampleLevel(${tex}, smp, uv, log2(max(fp * max(dims.x, dims.y), 1.0))));
  }
  `;

/** The same change made to finished shader text; the 3D Scene asks the generator for it instead, this only guards old text. */
export function withFilteredMaps(wgsl: string): string {
  // a Material without pictures has no picture reads to change
  if (!wgsl.includes('textureSampleLevel(')) return wgsl;
  return patchWgsl(wgsl, /if \(fp \* max\(dims\.x, dims\.y\) <= 1\.0\) \{ return unpremul\(textureSampleLevel\((\w+), smp, uv, 0\.0\)\); \}/g, (line, tex) => filteredTap(tex) + line);
}
