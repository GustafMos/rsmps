import { parseHdr } from './hdr';
import type { ImageValue, NodeGpu, SkyValue } from '../types';

/**
 * Skies: the light of a 360 degree picture, for the Sky node and the 3D Scene (docs/ENGINE.md "Sky wire").
 *
 * A sky is built ONCE per picture on the CPU (a mip chain of linear float16 levels, nine spherical-harmonics colours for the soft
 * light from all around, a small preview) and uploaded once per device; both are cached by `key`, so moving Brightness or Turn
 * never rebuilds anything. A wired picture may move, so all of its sky is made on the GPU (`pictureSky`). Directions:
 * u = atan2(x, z) / 2pi + 0.5, v = 0.5 - asin(y) / pi, y up (the convention of the Material node's environment picture).
 */

export interface SkyChoice {
  id: string;
  label: string;
  /** File under skies/ (public/skies). Absent for the studio, which is made in code. */
  file?: string;
}

export const SKY_CHOICES: readonly SkyChoice[] = [
  { id: 'studio', label: 'Studio' },
  { id: 'sunset', label: 'Sunset over water', file: 'venice_sunset_1k.hdr' },
  { id: 'quarry', label: 'Quarry', file: 'quarry_01_1k.hdr' },
  { id: 'sunrise', label: 'Sunrise field', file: 'spruit_sunrise_1k.hdr' },
  { id: 'beach', label: 'Beach sunrise', file: 'blouberg_sunrise_2_1k.hdr' },
  { id: 'night', label: 'Night', file: 'moonless_golf_1k.hdr' },
  { id: 'city', label: 'City bridge', file: 'pedestrian_overpass_1k.hdr' },
];

/** Direction of an equirect texel centre (u, v in 0..1). */
export function skyDirection(u: number, v: number): [number, number, number] {
  const lon = (u - 0.5) * 2 * Math.PI;
  const lat = (0.5 - v) * Math.PI;
  return [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
}

/** The nine real spherical-harmonics basis functions (l <= 2) at a unit direction. */
export function shBasis(x: number, y: number, z: number): number[] {
  return [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)];
}

/** Convolution of the radiance with a cosine lobe, divided by pi: so a sky of one colour c lights a surface with exactly c. */
const SH_LOBE = [1, 2 / 3, 2 / 3, 2 / 3, 1 / 4, 1 / 4, 1 / 4, 1 / 4, 1 / 4];

/** 9 rgb triples (27 numbers) of a panorama: `shEval` of them gives the soft light a surface facing that way receives. */
export function skyHarmonics(data: Float32Array, width: number, height: number): number[] {
  const sh = new Array<number>(27).fill(0);
  const dPhi = (2 * Math.PI) / width;
  const dTheta = Math.PI / height;
  for (let j = 0; j < height; j++) {
    const lat = (0.5 - (j + 0.5) / height) * Math.PI;
    const dw = Math.cos(lat) * dPhi * dTheta;
    for (let i = 0; i < width; i++) {
      const [x, y, z] = skyDirection((i + 0.5) / width, (j + 0.5) / height);
      const b = shBasis(x, y, z);
      const o = (j * width + i) * 4;
      for (let k = 0; k < 9; k++) {
        const w = b[k] * dw;
        sh[k * 3] += data[o] * w;
        sh[k * 3 + 1] += data[o + 1] * w;
        sh[k * 3 + 2] += data[o + 2] * w;
      }
    }
  }
  for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) sh[k * 3 + c] *= SH_LOBE[k];
  return sh;
}

/** Soft light (linear rgb) a surface with this normal receives from the sky's harmonics. */
export function shEval(sh: readonly number[], x: number, y: number, z: number): [number, number, number] {
  const b = shBasis(x, y, z);
  const out: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) out[c] += sh[k * 3 + c] * b[k];
  return out;
}

/** Halve a panorama (2 x 2 box average) until its width is 1. Level 0 is the input. */
export function skyLevels(data: Float32Array, width: number, height: number): { width: number; height: number; data: Float32Array }[] {
  const levels = [{ width, height, data }];
  let cur = levels[0];
  while (cur.width > 1 || cur.height > 1) {
    const w = Math.max(1, cur.width >> 1);
    const h = Math.max(1, cur.height >> 1);
    const out = new Float32Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const x0 = Math.min(cur.width - 1, x * 2);
        const x1 = Math.min(cur.width - 1, x * 2 + 1);
        const y0 = Math.min(cur.height - 1, y * 2);
        const y1 = Math.min(cur.height - 1, y * 2 + 1);
        for (let c = 0; c < 4; c++) {
          out[(y * w + x) * 4 + c] = (cur.data[(y0 * cur.width + x0) * 4 + c] + cur.data[(y0 * cur.width + x1) * 4 + c] + cur.data[(y1 * cur.width + x0) * 4 + c] + cur.data[(y1 * cur.width + x1) * 4 + c]) / 4;
        }
      }
    }
    cur = { width: w, height: h, data: out };
    levels.push(cur);
  }
  return levels;
}

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
/** Float -> IEEE half (round to nearest, clamped to the largest finite half). */
export function toHalf(value: number): number {
  const v = Math.min(65504, Math.max(-65504, Number.isFinite(value) ? value : 0));
  f32[0] = v;
  const x = u32[0];
  const sign = (x >> 16) & 0x8000;
  let exp = ((x >> 23) & 0xff) - 112;
  let mant = x & 0x7fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant = (mant | 0x800000) >> (1 - exp);
    return sign | ((mant + 0x1000) >> 13);
  }
  if (exp >= 31) return sign | 0x7bff;
  const r = sign | (exp << 10) | (mant >> 13);
  return (mant & 0x1000) !== 0 ? r + 1 : r;
}

/** Filmic tone map (a standard fit) then the sRGB curve: linear HDR in, display 0..1 out. */
export function skyToDisplay(c: number): number {
  const x = Math.max(0, c);
  const t = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  const m = Math.min(1, Math.max(0, t));
  return m <= 0.0031308 ? m * 12.92 : 1.055 * Math.pow(m, 1 / 2.4) - 0.055;
}

/** Everything a sky needs that does not depend on the GPU. */
export interface SkyData {
  key: string;
  width: number;
  height: number;
  levels: { width: number; height: number; data: Float32Array }[];
  sh: number[];
  /** About 512 x 256 linear picture for previews. */
  preview: { width: number; height: number; data: Float32Array };
}

/** Build a sky from a linear float panorama (4 floats per pixel). */
export function buildSkyData(key: string, data: Float32Array, width: number, height: number): SkyData {
  const levels = skyLevels(data, width, height);
  // harmonics from a small level: 64 x 32 is plenty for nine numbers
  let small = levels[0];
  for (const l of levels) {
    small = l;
    if (l.width <= 64) break;
  }
  const pv = levels.find((l) => l.width <= 512) ?? levels[levels.length - 1];
  return { key, width, height, levels, sh: skyHarmonics(small.data, small.width, small.height), preview: pv };
}

/**
 * The built-in Studio: a dark grey room lit by three big soft white panels (a big one above and behind the camera on the left as the
 * main light, a taller cool one on the right as fill, a long strip far behind the models as a rim light). Pure maths, no file.
 */
export function studioPanorama(width = 1024, height = 512): Float32Array {
  const data = new Float32Array(width * height * 4);
  const panels = [
    // direction (will be normalised), half size across and up in radians, brightness, tint
    { dir: [-0.5, 0.62, -0.6], hw: 0.75, hh: 0.5, power: 14, tint: [1, 0.97, 0.93] },
    { dir: [0.85, 0.2, -0.35], hw: 0.3, hh: 0.55, power: 6, tint: [0.85, 0.93, 1] },
    { dir: [0.1, 0.62, 0.8], hw: 0.9, hh: 0.16, power: 5, tint: [1, 1, 1] },
  ].map((p) => {
    const l = Math.hypot(p.dir[0], p.dir[1], p.dir[2]);
    const f = [p.dir[0] / l, p.dir[1] / l, p.dir[2] / l];
    // a frame facing the panel: right = up x f, up2 = f x right
    let rx = f[2];
    let rz = -f[0];
    const rl = Math.hypot(rx, rz) || 1;
    rx /= rl;
    rz /= rl;
    const r = [rx, 0, rz];
    const u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
    return { f, r, u, hw: p.hw, hh: p.hh, power: p.power, tint: p.tint };
  });
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const [x, y, z] = skyDirection((i + 0.5) / width, (j + 0.5) / height);
      // the room: dark grey, a touch lighter overhead and on the floor so shapes are never lost in black
      const g = 0.07 + 0.05 * Math.max(0, y) + (y < 0 ? 0.04 * -y : 0);
      let r = g;
      let gg = g;
      let b = g * 1.05;
      for (const p of panels) {
        const d = x * p.f[0] + y * p.f[1] + z * p.f[2];
        if (d <= 0) continue;
        // position on the panel plane (tangent space) in radians-ish
        const px = Math.atan2(x * p.r[0] + y * p.r[1] + z * p.r[2], d);
        const py = Math.atan2(x * p.u[0] + y * p.u[1] + z * p.u[2], d);
        const ex = Math.abs(px) / p.hw;
        const ey = Math.abs(py) / p.hh;
        // rounded box with a soft edge
        const edge = Math.max(ex, ey) * 0.7 + Math.hypot(ex, ey) * 0.3;
        const m = 1 - Math.min(1, Math.max(0, (edge - 0.72) / 0.28));
        const s = m * m * (3 - 2 * m);
        r += p.power * s * p.tint[0];
        gg += p.power * s * p.tint[1];
        b += p.power * s * p.tint[2];
      }
      const o = (j * width + i) * 4;
      data[o] = r;
      data[o + 1] = gg;
      data[o + 2] = b;
      data[o + 3] = 1;
    }
  }
  return data;
}

/** Linear float panorama from straight sRGB bytes (a user's own 360 picture: it is LDR, so it is only as bright as the picture). */
export function panoramaFromSrgb8(bytes: Uint8Array | Uint8ClampedArray, width: number, height: number): Float32Array {
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    lut[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  const out = new Float32Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    out[i * 4] = lut[bytes[i * 4]];
    out[i * 4 + 1] = lut[bytes[i * 4 + 1]];
    out[i * 4 + 2] = lut[bytes[i * 4 + 2]];
    out[i * 4 + 3] = 1;
  }
  return out;
}

/* ---------------------------------------------------------------------------------------------------------------------- */
/* Caches                                                                                                                  */
/* ---------------------------------------------------------------------------------------------------------------------- */

const dataCache = new Map<string, Promise<SkyData>>();
const MAX_DATA = 10;

/** The CPU side of a sky, built once per `key` (a failed build is forgotten, so the next frame retries). */
export function skyData(key: string, make: () => Promise<SkyData> | SkyData): Promise<SkyData> {
  let p = dataCache.get(key);
  if (p) {
    dataCache.delete(key);
    dataCache.set(key, p);
    return p;
  }
  p = Promise.resolve().then(make);
  dataCache.set(key, p);
  p.catch(() => dataCache.delete(key));
  while (dataCache.size > MAX_DATA) dataCache.delete(dataCache.keys().next().value as string);
  return p;
}

/** Where the built-in skies are served from (next to the page, like the shipped model files: also inside the desktop and phone apps). */
export function skyUrl(file: string): string {
  const base = typeof document !== 'undefined' ? document.baseURI : typeof self !== 'undefined' && self.location ? self.location.href : 'http://localhost/';
  return new URL(`skies/${file}`, base).href;
}

/** Fetch and read one built-in sky file. `fetchBytes` is for tests (the default is `fetch` of `skies/<file>`). */
export async function loadBuiltInSky(choice: SkyChoice, fetchBytes?: (file: string) => Promise<Uint8Array>): Promise<SkyData> {
  if (!choice.file) {
    const w = 1024;
    const h = 512;
    return buildSkyData(choice.id, studioPanorama(w, h), w, h);
  }
  const file = choice.file;
  let bytes: Uint8Array;
  if (fetchBytes) bytes = await fetchBytes(file);
  else {
    const res = await fetch(skyUrl(file));
    if (!res.ok) throw new Error(`The sky "${choice.label}" could not be loaded (${res.status}).`);
    bytes = new Uint8Array(await res.arrayBuffer());
  }
  const img = parseHdr(bytes);
  return buildSkyData(choice.id, img.data, img.width, img.height);
}

const textures = new WeakMap<GPUDevice, Map<string, GPUTexture>>();

/**
 * The GPU side: an rgba16float texture with the whole mip chain, uploaded once per device and key. A few skies at most are kept
 * (least recently used destroyed first: a sky made of a moving picture is a new one every frame); `skyValue` asks again on use, so
 * a sky value that lives long in the engine's cache never holds a destroyed one. Created through the Gpu so it is counted.
 */
export function skyTexture(gpu: NodeGpu, d: SkyData): GPUTexture {
  const device = gpu.device;
  let byKey = textures.get(device);
  if (!byKey) textures.set(device, (byKey = new Map()));
  const have = byKey.get(d.key);
  if (have) {
    byKey.delete(d.key);
    byKey.set(d.key, have);
    return have;
  }
  const tex = gpu.createTexture({
    label: `sky ${d.key}`,
    size: [d.width, d.height],
    format: 'rgba16float',
    mipLevelCount: d.levels.length,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  }, 'sky-texture');
  d.levels.forEach((l, mip) => {
    const half = new Uint16Array(l.width * l.height * 4);
    for (let i = 0; i < half.length; i++) half[i] = toHalf(l.data[i]);
    device.queue.writeTexture({ texture: tex, mipLevel: mip }, half, { bytesPerRow: l.width * 8 }, [l.width, l.height]);
  });
  byKey.set(d.key, tex);
  while (byKey.size > 12) {
    const oldKey = byKey.keys().next().value as string;
    gpu.destroyTexture(byKey.get(oldKey)!);
    byKey.delete(oldKey);
  }
  return tex;
}

/** The wire value of a built sky. The texture is asked for on use: one that was let go meanwhile is uploaded again. */
export function skyValue(gpu: NodeGpu, d: SkyData, strength: number, turnDegrees: number): SkyValue {
  skyTexture(gpu, d);
  return {
    kind: 'sky',
    get texture() {
      return skyTexture(gpu, d);
    },
    width: d.width,
    height: d.height,
    strength,
    turn: (turnDegrees * Math.PI) / 180,
    key: d.key,
    sh: d.sh,
    mips: d.levels.length,
  };
}

const OWN_W = 1024;
const OWN_H = 512;
/**
 * `skyHarmonics` as a pass over a small level of the panorama: 9 texels of rgb (w unused), then one texel whose first number is the
 * even light a Material gets (`skyEvenLight`). As a 32-bit float row it can be copied straight into a uniform buffer.
 */
const LIGHT_WGSL = `const LOBE = array<f32, 9>(1.0, 0.6666667, 0.6666667, 0.6666667, 0.25, 0.25, 0.25, 0.25, 0.25);
fn basis(k: i32, d: vec3f) -> f32 {
  switch k {
    case 0: { return 0.282095; }
    case 1: { return 0.488603 * d.y; }
    case 2: { return 0.488603 * d.z; }
    case 3: { return 0.488603 * d.x; }
    case 4: { return 1.092548 * d.x * d.y; }
    case 5: { return 1.092548 * d.y * d.z; }
    case 6: { return 0.315392 * (3.0 * d.z * d.z - 1.0); }
    case 7: { return 1.092548 * d.x * d.z; }
    default: { return 0.546274 * (d.x * d.x - d.y * d.y); }
  }
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let k = i32(px.x);
  let term = select(k, 0, k == 9);
  let level = i32(u.level);
  let dim = vec2i(textureDimensions(src, level));
  let size = vec2f(dim);
  var sum = vec3f(0.0);
  for (var j = 0; j < dim.y; j++) {
    let lat = (0.5 - (f32(j) + 0.5) / size.y) * PI;
    let dw = cos(lat) * (2.0 * PI / size.x) * (PI / size.y);
    for (var i = 0; i < dim.x; i++) {
      let lon = ((f32(i) + 0.5) / size.x - 0.5) * 2.0 * PI;
      let d = vec3f(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
      sum += textureLoad(src, vec2i(i, j), level).rgb * (basis(term, d) * dw);
    }
  }
  sum *= LOBE[term];
  if (k < 9) { return vec4f(sum, 1.0); }
  let c = max((sum.r + sum.g + sum.b) / 3.0 * u.strength, 0.0);
  let t = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  return vec4f(clamp(linearToSrgb(vec3f(t)).r * 0.9, 0.3, 0.75), 0.0, 0.0, 1.0);
}`;

/** The even light a Material gets from a sky: its overall brightness as shown, held to a sensible range. */
export function skyEvenLight(sh: readonly number[], strength: number): number {
  const avg = (sh[0] + sh[1] + sh[2]) / 3 * 0.282095 * 3.5449 * strength;
  return Math.min(0.75, Math.max(0.3, skyToDisplay(avg) * 0.9));
}

/**
 * A sky from a wired 360 picture. A moving one is a new sky every frame, so the linear picture and its mip chain are made on the GPU;
 * and so are the harmonics (`light`): nothing is read back, so playing never waits for the graphics card. Both textures are pooled ones
 * and belong to the value, like a picture's.
 */
export function pictureSky(gpu: NodeGpu, pic: ImageValue, key: string, strength: number, turnDegrees: number): SkyValue {
  const linear = gpu.pass({
    label: 'sky own picture',
    size: { width: OWN_W, height: OWN_H, unit: 1 },
    format: 'rgba16float',
    textures: { src: pic },
    wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = textureSampleLevel(src, smp, uv, 0.0);
  return vec4f(srgbToLinear(clamp(c.rgb / max(c.a, 1e-4), vec3f(0.0), vec3f(1.0))), 1.0);
}`,
  });
  const chain = gpu.mipped(linear);
  gpu.recycle(linear);
  const light = gpu.pass({
    label: 'sky own picture light',
    size: { width: 10, height: 1, unit: 1 },
    format: 'rgba32float',
    textures: { src: chain },
    uniforms: { level: 4, strength },
    wgsl: LIGHT_WGSL,
  });
  const turn = (turnDegrees * Math.PI) / 180;
  return { kind: 'sky', texture: chain.texture, light: light.texture, width: OWN_W, height: OWN_H, strength, turn, key, mips: Math.log2(OWN_W) + 1 };
}

/** `skyPreviewBytes` for a sky made of a wired picture, on the GPU: a video-speed sky is not worked out by the processor. */
export function pictureSkyPreview(gpu: NodeGpu, sky: SkyValue): ImageValue {
  return gpu.pass({
    label: 'sky preview',
    size: { width: sky.width >> 1, height: sky.height >> 1, unit: 1 },
    textures: { src: { texture: sky.texture } },
    uniforms: { strength: sky.strength, shift: Math.round(((sky.turn / (2 * Math.PI)) % 1) * (sky.width >> 1)) },
    wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let w = i32(textureDimensions(src, 1).x);
  let x = ((i32(px.x) - i32(u.shift)) % w + w) % w;
  let c = max(textureLoad(src, vec2i(x, i32(px.y)), 1).rgb * u.strength, vec3f(0.0));
  let t = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return vec4f(linearToSrgb(clamp(t, vec3f(0.0), vec3f(1.0))), 1.0);
}`,
  });
}

/** A tone-mapped 8-bit preview of the panorama (straight rgba, 512 x 256), as the Sky node shows it. Turn moves the picture sideways. */
export function skyPreviewBytes(d: SkyData, strength: number, turnRadians: number): { width: number; height: number; bytes: Uint8Array } {
  const { width, height, data } = d.preview;
  const bytes = new Uint8Array(width * height * 4);
  const shift = Math.round(((turnRadians / (2 * Math.PI)) % 1) * width);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sx = (((x - shift) % width) + width) % width;
      const s = (y * width + sx) * 4;
      const o = (y * width + x) * 4;
      bytes[o] = Math.round(skyToDisplay(data[s] * strength) * 255);
      bytes[o + 1] = Math.round(skyToDisplay(data[s + 1] * strength) * 255);
      bytes[o + 2] = Math.round(skyToDisplay(data[s + 2] * strength) * 255);
      bytes[o + 3] = 255;
    }
  }
  return { width, height, bytes };
}
