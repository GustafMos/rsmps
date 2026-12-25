/**
 * Cloud Tunnel's drawing: the sky you fall through (streams of cloud around a soft moon), a picture over it, and soft smoke sprites in
 * front that stay behind what a depth map says is near and are pushed by a push map.
 */
import type { ImageValue, NodeGpu } from '../../types';
import { livePage } from '../device-class';
import { Frame, type Draw, keptTexture, noiseTexture, pipe, puffTexture, kept, buildMips, blit, mipCount, type Tex } from './gpu';
import { tintTexture } from './tint';

const COMMON = /* wgsl */ `
struct U {
  light: vec4f,  // light colour, fall in sections
  shade: vec4f,  // shade colour, loop phase
  moon: vec4f,   // moon x, y (uv, y up), light amount, aspect
  k: vec4f,      // deep, blend to next, has tint, has next tint
  s: vec4f,      // smoke amount, count, repeat sections, drift cycles
  m: vec4f,      // light direction, has depth
  f: vec4f,      // has behind, has push, output width, height
  x: vec4f,      // how far the sky has drifted, softness of the moon
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@group(0) @binding(3) var noise: texture_2d<f32>;
@group(0) @binding(4) var puff: texture_2d<f32>;
@group(0) @binding(5) var tint1: texture_2d<f32>;
@group(0) @binding(6) var tint2: texture_2d<f32>;
@group(0) @binding(7) var depth: texture_2d<f32>;
@group(0) @binding(8) var push: texture_2d<f32>;
@group(0) @binding(9) var behind: texture_2d<f32>;
@group(0) @binding(10) var smoke: texture_2d<f32>;

const TAU: f32 = 6.28318530718;
const TANH: f32 = 0.466;

/** 0 pale light, 1 pale shade, 2 deep light, 3 deep shade of the air. */
fn tintAt(i: i32) -> vec3f {
  var at = array<i32, 4>(3, 4, 1, 2);
  let a = textureLoad(tint1, vec2i(at[i], 0), 0).rgb;
  if (i > 1 || u.k.w < 0.5) { return a; }
  return mix(a, textureLoad(tint2, vec2i(at[i], 0), 0).rgb, u.k.y);
}
struct Air { a: vec3f, b: vec3f }
fn airNow() -> Air {
  if (u.k.z < 0.5) { return Air(u.light.rgb, u.shade.rgb); }
  return Air(mix(tintAt(0), tintAt(2), u.k.x), mix(tintAt(1), tintAt(3), u.k.x));
}
/** How far the loop has turned, as a small circle: every slow movement goes around it and comes back exactly. */
fn around(r: f32, o: f32) -> vec2f { return vec2f(cos(u.shade.w * TAU + o), sin(u.shade.w * TAU + o)) * r; }
/** A rate per section made to repeat after the set number of sections. */
fn per(rate: f32) -> f32 { return max(1.0, round(rate * u.s.z)) / u.s.z; }
`;

const SKY = COMMON + /* wgsl */ `
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let sc = pos.xy / u.f.zw;
  let vUV = vec2f(sc.x, 1.0 - sc.y);
  let asp = vec2f(u.moon.w, 1.0);
  let p = (vUV - 0.5) * asp;
  let r = length(p);
  let a = atan2(p.y, p.x) / TAU;
  let fall = u.light.w;
  // a slow tunnel of cloud: falling makes it stream outward
  let t = vec2f(a * 3.0, (0.28 / (r + 0.24)) * 0.45 + fall * per(0.25) + u.x.x);
  let c1 = textureSampleLevel(noise, rep, vec2f(t.x, t.y), 0.0).b;
  let c2 = textureSampleLevel(noise, rep, p * 0.55 + around(0.02, 0.0) + vec2f(0.0, -fall * per(0.12)), 0.0).a;
  let c3 = textureSampleLevel(noise, rep, p * 1.7 + c1 * 0.35 + around(0.03, 2.0), 0.0).b;
  let cl = smoothstep(0.25, 0.8, c1 * 0.35 + c2 * 0.45 + c3 * 0.3);
  let air = airNow();
  var col = mix(air.b, air.a, clamp(cl * 0.95 + vUV.y * 0.3 - 0.12, 0.0, 1.0));
  let m = length((vUV - u.moon.xy) * asp);
  col += (vec3f(1.0, 0.96, 0.92) - col) * ((exp(-m * 3.2) * 0.55 + smoothstep(0.052 + 0.03 * u.x.y, 0.043 - 0.035 * u.x.y, m) * 0.6 * (1.0 - 0.4 * u.x.y) * (0.4 + c3)) * u.moon.z);
  if (u.f.x > 0.5) {
    let over = textureSampleLevel(behind, smp, sc, 0.0);
    col = over.rgb + col * (1.0 - over.a);
  }
  return vec4f(col, 1.0);
}
`;

const SMOKE = COMMON + /* wgsl */ `
struct V {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) v: vec3f,     // distance, alpha, seed
  @location(2) rot: vec2f,
  // the two colours of the smoke are the same all over a piece: worked out once per corner, not per pixel
  @location(3) @interpolate(flat) lit: vec3f,
  @location(4) @interpolate(flat) dark: vec3f,
}
fn hashU(n: u32) -> u32 {
  var h = n * 747796405u + 2891336453u;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  return (h >> 22u) ^ h;
}
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> V {
  let h1 = hashU(ii * 6u + 11u); let h2 = hashU(h1 + 1u); let h3 = hashU(h2 + 2u); let h4 = hashU(h3 + 3u); let h5 = hashU(h4 + 4u); let h6 = hashU(h5 + 5u);
  let ra = vec4f(vec4u(h1, h2, h3, h4) >> vec4u(8u)) / 16777216.0;
  let rb = vec2f(vec2u(h5, h6) >> vec2u(8u)) / 16777216.0;
  let aP = vec4f(ra.x * 2.2 - 1.1, ra.y * 2.2 - 1.1, (f32(ii) + ra.z) / u.s.y, 0.5 + ra.w * 0.8);
  let aQ = vec2f(rb.x * 2.0 - 1.0, rb.y);
  let q = vec2f(f32(vi & 1u), f32(vi >> 1u));
  let z = fract(aP.z - u.light.w * per(2.4) - u.shade.w * u.s.w);
  let dist = 0.35 + z * 6.0;
  let hw = TANH * u.moon.w * dist; let hh = TANH * dist;
  var c = vec2f(aP.x * (hw + 0.5), aP.y * (hh + 0.3));
  c.x += sin(u.shade.w * TAU + aQ.y * 40.0) * 0.25;
  c.y += cos(u.shade.w * TAU + aQ.y * 17.0) * 0.14;
  var pt = vec3f(0.0, 0.502, 0.502);
  if (u.f.y > 0.5) { pt = textureSampleLevel(push, smp, vec2f(c.x / hw * 0.5 + 0.5, 0.5 - c.y / hh * 0.5), 0.0).rgb; }
  c += (pt.gb - 0.502) * 2.0 * dist * 0.16;
  let ang = aQ.x * sin(u.shade.w * TAU) * 0.6 + aQ.y * TAU;
  let cs = cos(ang); let sn = sin(ang);
  let size = aP.w * (0.55 + dist * 0.22);
  let at = c + mat2x2f(cs, sn, -sn, cs) * ((q - 0.5) * size);
  // smoke gathers at the rim so the middle stays clear
  let rim = smoothstep(0.1, 1.15, length(vec2f(aP.x, aP.y * 1.05)));
  var o: V;
  o.uv = q;
  o.v = vec3f(dist, u.s.x * smoothstep(0.0, 0.14, z) * (1.0 - smoothstep(0.82, 1.0, z)) * mix(0.3, 1.0, rim) * (1.0 - pt.r * 0.8), aQ.y);
  o.rot = vec2f(cs, sn);
  let air = airNow();
  var lit = mix(vec3f(1.0, 0.975, 0.965), air.a, 0.1);
  var dark = mix(air.b, vec3f(0.4, 0.36, 0.52), 0.35);
  if (u.k.z > 0.5) {
    lit = mix(mix(vec3f(1.0, 0.975, 0.965), mix(tintAt(0), tintAt(2), u.k.x), 0.1), clamp(tintAt(2) * 1.7 + 0.12, vec3f(0.0), vec3f(1.0)), u.k.x);
    dark = mix(mix(air.b, vec3f(0.4, 0.36, 0.52), 0.35), tintAt(3), u.k.x);
  }
  o.lit = lit;
  o.dark = dark;
  o.pos = vec4f(at.x / (TANH * u.moon.w), at.y / TANH, 0.0, dist);
  return o;
}
@fragment fn fs(i: V) -> @location(0) vec4f {
  let w = textureSampleLevel(noise, rep, i.uv * 0.6 + i.v.z + around(0.04, i.v.z * 20.0), 0.0).rg - 0.5;
  let t = textureSampleLevel(puff, smp, i.uv + w * 0.07, 0.0);
  var a = t.r * i.v.y;
  if (a < 0.008) { discard; }
  // the smoke stays behind what is near: the depth map is read as bright = near, black = endlessly far
  if (u.m.w > 0.5) {
    let d = textureSampleLevel(depth, smp, i.pos.xy / (u.f.zw * 0.5), 0.0).r;
    let scene = select(1.0 / mix(1.0 / 5.6, 1.0 / 1.55, d), 40.0, d < 0.004);
    a *= clamp((scene - i.v.x) * 1.6, 0.0, 1.0);
  }
  if (a < 0.008) { discard; }
  let nn = mat2x2f(i.rot.x, i.rot.y, -i.rot.y, i.rot.x) * (t.gb * 2.0 - 1.0);
  let l = clamp(dot(nn, u.m.xy) * 0.75 + 0.55 + (1.0 - t.r) * 0.25, 0.0, 1.0);
  let c = mix(i.dark, i.lit, l);
  return vec4f(c * a, a);
}
`;

const COMPOSE = COMMON + /* wgsl */ `
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  return textureSampleLevel(smoke, smp, pos.xy / u.f.zw, 0.0);
}
`;

/** The half-size sky (in the smoke's place) with the picture over it. */
const LAID = COMMON + /* wgsl */ `
@group(0) @binding(11) var front: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let sc = pos.xy / u.f.zw;
  var col = textureSampleLevel(smoke, smp, sc, 0.0).rgb;
  if (u.f.x > 0.5) {
    let over = textureSampleLevel(behind, smp, sc, 0.0);
    col = over.rgb + col * (1.0 - over.a);
  }
  let near = textureSampleLevel(front, smp, sc, 0.0);
  return vec4f(near.rgb + col * (1.0 - near.a), 1.0);
}
`;

export interface TunnelSettings {
  light: number[];
  shade: number[];
  amount: number;
  moonAt: [number, number];
  moonLight: number;
  deep: number;
  blend: number;
  fall: number;
  repeat: number;
  drift: number;
  phase: number;
  lightDevice: boolean;
  /** How far the cloud of the sky has drifted by itself (it wraps at 1); absent = with the smoke. */
  sky?: number;
  /** 0..1: the moon's disc fades into its glow. */
  moonSoft?: number;
  /** Where the moon stands now (from the left, from the top), wander included; absent = a little around moonAt. */
  moonNow?: [number, number];
}

export interface TunnelInput {
  colors: ImageValue | null;
  nextColors: ImageValue | null;
  keyColors: string;
  keyNext: string;
  behind: ImageValue | null;
  depth: ImageValue | null;
  push: ImageValue | null;
}

function tintOfPicture(gpu: NodeGpu, key: string, picture: ImageValue): Tex {
  return kept(gpu, key && `tint ${key}`, (own) => {
    const f = new Frame(gpu);
    const [W, H] = [picture.width, picture.height];
    const small = keptTexture(gpu, Math.min(W, 256), Math.min(H, 256), 'rgba8unorm', mipCount(Math.min(W, 256), Math.min(H, 256)));
    f.submit();
    blit(gpu, f, picture.texture, small);
    buildMips(gpu, f, small);
    const t = own(tintTexture(gpu, f, small));
    f.submit();
    gpu.destroyTexture(small);
    return t;
  });
}

export function drawTunnel(gpu: NodeGpu, size: { width: number; height: number; unit: number }, input: TunnelInput, s: TunnelSettings): ImageValue {
  const W = size.width;
  const H = size.height;
  const noise = noiseTexture(gpu);
  const puff = puffTexture(gpu);
  const tint1 = input.colors ? tintOfPicture(gpu, input.keyColors, input.colors) : null;
  const tint2 = input.nextColors ? tintOfPicture(gpu, input.keyNext, input.nextColors) : null;
  const image = gpu.alloc(W, H, size.unit);
  const half = gpu.alloc(Math.max(1, W >> 1), Math.max(1, H >> 1), size.unit, 'rgba8unorm');
  const blank = gpu.alloc(1, 1, size.unit, 'rgba8unorm');
  const count = s.lightDevice ? 46 : 84;
  const ph = s.phase * Math.PI * 2;
  // the light turns a little around
  const ml = Math.sin(ph);
  const dir = [0.55 + ml * 0.25, 0.55, 0.62];
  const k = 1 / Math.hypot(...dir);
  const moon = s.moonNow ?? [s.moonAt[0] + Math.sin(ph) * 0.02, s.moonAt[1] - Math.cos(ph) * 0.015];
  const uni = new Float32Array([
    ...s.light.slice(0, 3), s.fall,
    ...s.shade.slice(0, 3), s.phase,
    moon[0], 1 - moon[1], s.moonLight, W / H,
    s.deep, s.blend, tint1 ? 1 : 0, tint2 ? 1 : 0,
    s.amount, count, s.repeat, s.drift,
    dir[0] * k, dir[1] * k, dir[2] * k, input.depth ? 1 : 0,
    input.behind ? 1 : 0, input.push ? 1 : 0, W, H,
    s.sky ?? s.phase * s.drift, s.moonSoft ?? 0, 0, 0,
  ]);
  const textures = (smoke: Tex): Tex[] => [noise, puff, tint1 ?? blank.texture, tint2 ?? tint1 ?? blank.texture, input.depth?.texture ?? blank.texture, input.push?.texture ?? blank.texture, input.behind?.texture ?? blank.texture, smoke];
  const skyPipe = pipe(gpu, { key: 'tunnel sky', code: SKY, vs: 'vs', fs: 'fs', textures: 8, format: image.texture.format });
  const smokePipe = pipe(gpu, { key: 'tunnel smoke', code: SMOKE, vs: 'vs', fs: 'fs', textures: 8, format: half.texture.format, topology: 'triangle-strip', blend: true });
  const overPipe = pipe(gpu, { key: 'tunnel over', code: COMPOSE, vs: 'vs', fs: 'fs', textures: 8, format: image.texture.format, blend: true });
  const frame = new Frame(gpu);
  const smokeDraw: Draw = { pipe: smokePipe, uniforms: uni, textures: textures(blank.texture), verts: 4, instances: count };
  // on a live page the sky (all soft) is worked out at half size; the picture over it stays full size
  let low: ImageValue | null = null;
  let none: ImageValue | null = null;
  if (livePage(gpu.device)) {
    low = gpu.alloc(Math.max(1, W >> 1), Math.max(1, H >> 1), size.unit / 2);
    const sky = uni.slice();
    sky[24] = 0; // no picture here
    sky[26] = low.width;
    sky[27] = low.height;
    const lowPipe = pipe(gpu, { key: 'tunnel sky', code: SKY, vs: 'vs', fs: 'fs', textures: 8, format: low.texture.format });
    // sky, picture and smoke are laid down in one pass
    const laidPipe = pipe(gpu, { key: 'tunnel laid', code: LAID, vs: 'vs', fs: 'fs', textures: 9, format: image.texture.format });
    frame.pass(low, [{ pipe: lowPipe, uniforms: sky, textures: textures(blank.texture), verts: 3 }]);
    if (s.amount > 0) frame.pass(half, [smokeDraw]);
    else {
      none = gpu.alloc(1, 1, size.unit, 'rgba8unorm');
      frame.pass(none, []);
    }
    frame.pass(image, [{ pipe: laidPipe, uniforms: uni, textures: [...textures(low.texture), (none ?? half).texture], verts: 3 }]);
  } else {
    frame.pass(image, [{ pipe: skyPipe, uniforms: uni, textures: textures(blank.texture), verts: 3 }]);
    if (s.amount > 0) {
      frame.pass(half, [smokeDraw]);
      frame.pass(image, [{ pipe: overPipe, uniforms: uni, textures: textures(half.texture), verts: 3 }], { clear: false });
    }
  }
  frame.submit();
  gpu.recycle(half);
  gpu.recycle(blank);
  if (low) gpu.recycle(low);
  if (none) gpu.recycle(none);
  return image;
}
