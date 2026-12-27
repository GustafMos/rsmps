/**
 * Depth Fire & Smoke: a small gas simulation in a box round what a depth picture sees, on the GPU.
 *
 * SPACE (the same as Depth Smoke, so lamps, orbit and Turn 0 line up): units are picture heights, x right, y up, z AWAY from the camera, z = 0 in
 * the middle of the depth range, the camera that saw the depth map EYE heights in front of it; a pixel unprojects along its own ray.
 *
 * GRID: the box is the picture plus 0.1 each side, from the floor (y = -0.5) to y = 0.8, and from 0.3 in front of the depth range to 0.45 behind
 * it. Gas on cube cells (`rgba16float` 3D textures: r = density, g = heat, b = fuel); velocity (heights per second), pressure and light on a grid
 * of half that per axis. One step: forces, the body pushes, pressure projection, advect velocity, advect gas (MacCormack), emit and burn.
 *
 * COST (estimate, not measured on a 3080): normal quality, a 16:9 picture at 1280x720. Full grid 248 x 160 x 144 = 5.7 M cells, half grid 0.7 M.
 *   sim step   forces/curl/divergence 22 M, 20 pressure sweeps 110 M, advect velocity 1.4 M, gas advect + correct about 70 M (empty cells skip)
 *   light      0.7 M cells x 20 steps = 14 M, occupancy + soft shade 6 M, fire glow 4 M (only with Fire)
 *   picture    640 x 360 rays, about 60 steps that hit something, about 6 fetches each = 80 M, floor and beam 6 M
 *   on top    the flames' look (only with Fire: the flow, three noise reads and the gas read again at each step through hot gas, about 20 M;
 *             hot gas now reaches higher, so there are more such steps than a flame hugging the body would take), the smoke gathered at the
 *             body's foot (steps near the floor read the body 3 more times and no longer skip empty air: about +10 M), the finer outline (body
 *             pass and hit pixels: about +10 M)
 * In all about 360 M texel fetches a frame with Fire, about 13 % over 320 M (and about 175 MB of textures). These are counted by hand, not
 * measured. A 3080 fetches several hundred thousand million a second, so the target of 60 frames a second (about 6 ms for this node) is
 * plausible but the 20 pressure sweeps on 0.7 M cells and the march are what to measure first.
 */
import { settleGpu } from '../../gpu/gpu';
import type { NodeGpu } from '../../types';
import { EYE } from '../smoke-depth/sim';

/** Gas cells from the floor to the top of the box. */
export const GAS_DETAIL = { phone: 72, normal: 160, high: 208 } as const;
export type GasDetail = keyof typeof GAS_DETAIL;
/** Pressure sweeps per step. */
const SWEEPS = { phone: 10, normal: 20, high: 20 } as const;
export const WARM_STEPS = { phone: 24, normal: 40, high: 40 } as const;
const MAX_CELLS = 9_000_000;
export const FLOOR = -0.5;
const TOP = 0.8;
const MAX_RUNS = 2;
const NOISE_SIDE = 32;

export interface GasBox {
  /** Low corner and size in picture heights. */
  lo: [number, number, number];
  size: [number, number, number];
  /** Gas cells and the half grid. */
  n: [number, number, number];
  half: [number, number, number];
}

export function gasBox(aspect: number, near: number, far: number, relief: number, detail: GasDetail): GasBox {
  const deep = (Math.max(near - far, 0) * relief) / 2;
  const lo: [number, number, number] = [-aspect / 2 - 0.1, FLOOR, -deep - 0.3];
  const want = [aspect + 0.2, TOP - FLOOR, 2 * deep + 0.75];
  let ny: number = GAS_DETAIL[detail];
  const round = (v: number) => Math.max(8, Math.ceil(v / 8 - 1e-6) * 8);
  let n: [number, number, number];
  for (;;) {
    const h = (TOP - FLOOR) / ny;
    n = [round(want[0] / h), round(ny), round(want[2] / h)];
    if (n[0] * n[1] * n[2] <= MAX_CELLS || ny <= 8) break;
    ny -= 8;
  }
  // cube cells; the box is a few cells larger than asked, to one side only in z so the front stays put
  const h = (TOP - FLOOR) / n[1];
  const size: [number, number, number] = [n[0] * h, n[1] * h, n[2] * h];
  lo[0] = -size[0] / 2;
  return { lo, size, n, half: [n[0] / 2, n[1] / 2, n[2] / 2] };
}

export interface GasSettings {
  detail: GasDetail;
  aspect: number;
  near: number;
  far: number;
  relief: number;
  /** -1 (heavy, slides down) .. 1. */
  rise: number;
  wind: number;
  /** Degrees: 0 right, 90 away from the camera. */
  windDir: number;
  swirl: number;
  /** Seconds smoke lasts. */
  life: number;
  drag: number;
  fire: number;
  seed: number;
}

export interface GasClock {
  frame: number;
  fps: number;
  /** Time scale, 0.05..1. */
  speed: number;
  /** Frames of the loop; 0 = no loop. `frame` is already folded into it (or counted on over its seam) by `GasRun.unwrap`. */
  loopFrames: number;
  /** Preview or export: the other one starts the gas again. */
  pass?: string;
}

/** The pictures the gas reads: the body (r = front z, g = back z, b = inside), its motion and where it burns. */
export interface GasBodyTextures {
  body: GPUTexture;
  motion: GPUTexture;
  ignite: GPUTexture;
  /** The front surface's normal; a = how near the outline. */
  normal: GPUTexture;
}

export function gasPlan(c: GasClock): { dt: number; step: number } {
  const speed = Math.min(1, Math.max(0.05, c.speed));
  return { dt: Math.min(1 / 24, 1 / c.fps) * speed, step: Math.round(c.frame) };
}

/** Shared by every kernel and by light.ts and draw.ts: the box, the way from a point to the picture, noise. */
export const BOX_WGSL = /* wgsl */ `
const EYE = ${EYE.toFixed(1)};
const FLOOR = ${FLOOR.toFixed(2)};
/** Where a point of the gas is seen on the depth picture. */
fn uvOf(p: vec3f, aspect: f32) -> vec2f {
  let k = EYE / max(EYE + p.z, 0.2);
  return vec2f(p.x * k / aspect + 0.5, 0.5 - p.y * k);
}
/** How far a point is inside the body (picture heights, negative outside). b = the body texture at uvOf(p). The picture's bottom edge does not end it. */
fn depthInside(p: vec3f, uv: vec2f, b: vec4f) -> f32 {
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.3) { return -1.0; }
  return min(min(p.z - b.r, b.g - p.z), (b.b - 0.5) * 0.12);
}
/** A divergence-free swirl (ABC flow). */
fn swirlAt(p: vec3f, t: f32) -> vec3f {
  let a = p + vec3f(1.3, 4.1, 2.7) + vec3f(sin(t * 0.7), cos(t * 0.9), sin(t * 0.5));
  let b = vec3f(p.y, p.z, p.x) * 2.3 + vec3f(5.2, 0.4, 3.3) - vec3f(t * 0.6, t * 0.4, -t * 0.5);
  return (sin(a.zxy) + cos(a.yzx)) * 0.6 + (sin(b.zxy) + cos(b.yzx)) * 0.3;
}
`;

const HEADER = /* wgsl */ `
struct P {
  lo: vec3f, h: f32,
  n: vec3u, step: u32,
  dt: f32, time: f32, aspect: f32, seed: f32,
  rise: f32, windX: f32, windZ: f32, swirl: f32,
  life: f32, drag: f32, fire: f32, relief: f32,
}
@group(0) @binding(0) var<uniform> u: P;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
${BOX_WGSL}
fn hv() -> f32 { return u.h * 2.0; }
fn halfDims() -> vec3i { return vec3i(u.n / 2u); }
/** World point of the middle of a half-grid cell / a full cell. */
fn atHalf(c: vec3i) -> vec3f { return u.lo + (vec3f(c) + 0.5) * hv(); }
fn atFull(c: vec3i) -> vec3f { return u.lo + (vec3f(c) + 0.5) * u.h; }
fn tc(p: vec3f) -> vec3f { return (p - u.lo) / (vec3f(u.n) * u.h); }
fn within(t: vec3f) -> bool { return all(t >= vec3f(0.0)) && all(t <= vec3f(1.0)); }
`;

const WG = '@compute @workgroup_size(4, 4, 4)';
const HALF_GUARD = 'let c = vec3i(gid); if (any(c >= halfDims())) { return; }';

/** The body as the half grid sees it: how much the air there is the body's, and the way it moves. Kept for the step, so forces read it once. */
const K_BODY = /* wgsl */ `
@group(0) @binding(3) var bodyTex: texture_2d<f32>;
@group(0) @binding(4) var motionTex: texture_2d<f32>;
@group(0) @binding(5) var out: texture_storage_3d<rgba16float, write>;
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${HALF_GUARD}
  let p = atHalf(c);
  let uv = uvOf(p, u.aspect);
  let b = textureSampleLevel(bodyTex, smp, uv, 0.0);
  let sd = depthInside(p, uv, b);
  var r = vec4f(0.0);
  if (sd > -0.06) {
    let m = textureSampleLevel(motionTex, smp, uv, 0.0);
    let k = (EYE + p.z) / EYE;
    // (Drag 1.5, the usual, carries the smoke a little faster than the body: it is thrown ahead)
    let v = vec3f(m.x * k, -m.y * k, -m.z * u.relief) * (m.w * 0.75);
    // the way out of the body, for a little push
    let e = 0.02;
    let ex = vec2f(e / u.aspect, 0.0);
    let ey = vec2f(0.0, e);
    let gx = textureSampleLevel(bodyTex, smp, uv + ex, 0.0).b - textureSampleLevel(bodyTex, smp, uv - ex, 0.0).b;
    let gy = textureSampleLevel(bodyTex, smp, uv - ey, 0.0).b - textureSampleLevel(bodyTex, smp, uv + ey, 0.0).b;
    let front = select(0.0, -1.0, p.z - b.r < b.g - p.z);
    let out3 = vec3f(-gx, -gy, front * 0.6 + 0.01);
    let push = out3 / max(length(out3), 1e-3) * 0.07;
    let inside = smoothstep(-0.012, 0.006, sd);
    // moving things also drag the air a little way round them
    let near = smoothstep(-0.06, 0.0, sd) * smoothstep(0.05, 0.3, length(v)) * 0.6;
    r = vec4f(v * u.drag + push * inside, max(inside * 0.97, near));
  }
  // gusts off the outline and the top: they tear billows loose, here and there, now and then
  if (sd > -0.05 && r.a < 0.5) {
    let gust = smoothstep(0.35, 0.9, sin(p.x * 13.0 + u.time * 2.1 + u.seed) * sin(p.y * 11.0 - u.time * 1.7 + p.z * 9.0) + 0.5 * sin(p.y * 23.0 + p.x * 7.0 - u.time * 2.9));
    let e = 0.03;
    let side = vec2f(textureSampleLevel(bodyTex, smp, uv - vec2f(e / u.aspect, 0.0), 0.0).b - textureSampleLevel(bodyTex, smp, uv + vec2f(e / u.aspect, 0.0), 0.0).b,
      textureSampleLevel(bodyTex, smp, uv + vec2f(0.0, e), 0.0).b - textureSampleLevel(bodyTex, smp, uv - vec2f(0.0, e), 0.0).b);
    if (gust > 0.0 && length(side) > 0.2) {
      let away = normalize(vec3f(side, 0.15));
      r = vec4f(away * 0.55 + vec3f(0.0, 0.12, 0.0), gust * 0.55);
    }
  }
  textureStore(out, c, r);
}
`;

const K_CURL = /* wgsl */ `
@group(0) @binding(3) var V: texture_3d<f32>;
@group(0) @binding(4) var out: texture_storage_3d<rgba16float, write>;
fn vf(c: vec3i) -> vec3f { return textureLoad(V, clamp(c, vec3i(0), halfDims() - 1), 0).xyz; }
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${HALF_GUARD}
  let x0 = vf(c - vec3i(1, 0, 0)); let x1 = vf(c + vec3i(1, 0, 0));
  let y0 = vf(c - vec3i(0, 1, 0)); let y1 = vf(c + vec3i(0, 1, 0));
  let z0 = vf(c - vec3i(0, 0, 1)); let z1 = vf(c + vec3i(0, 0, 1));
  let w = vec3f((y1.z - y0.z) - (z1.y - z0.y), (z1.x - z0.x) - (x1.z - x0.z), (x1.y - x0.y) - (y1.x - y0.x)) / (2.0 * hv());
  textureStore(out, c, vec4f(w, length(w)));
}
`;

const K_FORCE = /* wgsl */ `
@group(0) @binding(3) var V: texture_3d<f32>;
@group(0) @binding(4) var C: texture_3d<f32>;
@group(0) @binding(5) var S: texture_3d<f32>;
@group(0) @binding(6) var B: texture_3d<f32>;
@group(0) @binding(7) var out: texture_storage_3d<rgba16float, write>;
fn cm(c: vec3i) -> f32 { return textureLoad(C, clamp(c, vec3i(0), halfDims() - 1), 0).w; }
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${HALF_GUARD}
  let p = atHalf(c);
  var v = textureLoad(V, c, 0).xyz;
  let s = textureSampleLevel(S, smp, tc(p), 0.0);
  let dens = min(s.r, 1.2);
  let dt = u.dt;
  // heat always rises; smoke goes the way Rise says (under 0 it is heavy and slides down)
  // (the hottest gas rises faster still: it reaches high and draws the flames out)
  v.y += (s.g * 2.6 + max(s.g - 0.25, 0.0) * 2.2 + u.rise * 1.7 * dens) * dt;
  v *= exp(-0.5 * dt);
  let there = min(1.0, dens * 2.0 + s.g);
  let windy = vec2f(u.windX, u.windZ) * 0.6;
  let w = (1.0 - exp(-2.0 * dt)) * there;
  v.x += (windy.x - v.x) * w;
  v.z += (windy.y - v.z) * w;
  if (there > 0.01) {
    let eta = vec3f(cm(c + vec3i(1, 0, 0)) - cm(c - vec3i(1, 0, 0)), cm(c + vec3i(0, 1, 0)) - cm(c - vec3i(0, 1, 0)), cm(c + vec3i(0, 0, 1)) - cm(c - vec3i(0, 0, 1)));
    let l = length(eta);
    if (l > 1e-4) { v += cross(eta / l, textureLoad(C, c, 0).xyz) * (u.swirl * hv() * 2.2 * there * dt); }
    v += swirlAt(p * 9.0, u.time * 1.3 + u.seed) * (u.swirl * (0.45 + 0.2 * min(s.g, 1.0)) * there * dt);
  }
  let b = textureLoad(B, c, 0);
  v = mix(v, b.xyz, b.a);
  if (c.y == 0) { v.y = max(v.y, 0.0); }
  let sp = length(v);
  if (sp > 4.0) { v *= 4.0 / sp; }
  textureStore(out, c, vec4f(v, 0.0));
}
`;

const K_DIVERGE = /* wgsl */ `
@group(0) @binding(3) var V: texture_3d<f32>;
@group(0) @binding(4) var S: texture_3d<f32>;
@group(0) @binding(5) var out: texture_storage_3d<r32float, write>;
fn vf(c: vec3i) -> vec3f {
  if (c.y < 0) { return vec3f(0.0); }
  return textureLoad(V, clamp(c, vec3i(0), halfDims() - 1), 0).xyz;
}
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${HALF_GUARD}
  let div = 0.5 * ((vf(c + vec3i(1, 0, 0)).x - vf(c - vec3i(1, 0, 0)).x) + (vf(c + vec3i(0, 1, 0)).y - vf(c - vec3i(0, 1, 0)).y) + (vf(c + vec3i(0, 0, 1)).z - vf(c - vec3i(0, 0, 1)).z));
  // burning gas swells
  let s = textureSampleLevel(S, smp, tc(atHalf(c)), 0.0);
  textureStore(out, c, vec4f(div - min(s.b, 1.0) * u.h * 6.0, 0.0, 0.0, 0.0));
}
`;

/** Sides and top are open (pressure 0 outside), the floor is solid. */
const PRESSURE_AT = /* wgsl */ `
fn pf(c: vec3i, centre: f32) -> f32 {
  if (c.y < 0) { return centre; }
  if (any(c < vec3i(0)) || any(c >= halfDims())) { return 0.0; }
  return textureLoad(Pin, c, 0).r;
}
`;

const K_JACOBI = /* wgsl */ `
@group(0) @binding(3) var Pin: texture_3d<f32>;
@group(0) @binding(4) var D: texture_3d<f32>;
@group(0) @binding(5) var out: texture_storage_3d<r32float, write>;
${PRESSURE_AT}
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${HALF_GUARD}
  let p0 = textureLoad(Pin, c, 0).r;
  let sum = pf(c + vec3i(1, 0, 0), p0) + pf(c - vec3i(1, 0, 0), p0) + pf(c + vec3i(0, 1, 0), p0) + pf(c - vec3i(0, 1, 0), p0) + pf(c + vec3i(0, 0, 1), p0) + pf(c - vec3i(0, 0, 1), p0);
  textureStore(out, c, vec4f((sum - textureLoad(D, c, 0).r) / 6.0, 0.0, 0.0, 0.0));
}
`;

const K_PROJECT = /* wgsl */ `
@group(0) @binding(3) var V: texture_3d<f32>;
@group(0) @binding(4) var Pin: texture_3d<f32>;
@group(0) @binding(5) var out: texture_storage_3d<rgba16float, write>;
${PRESSURE_AT}
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${HALF_GUARD}
  let p0 = textureLoad(Pin, c, 0).r;
  let g = 0.5 * vec3f(pf(c + vec3i(1, 0, 0), p0) - pf(c - vec3i(1, 0, 0), p0), pf(c + vec3i(0, 1, 0), p0) - pf(c - vec3i(0, 1, 0), p0), pf(c + vec3i(0, 0, 1), p0) - pf(c - vec3i(0, 0, 1), p0));
  var v = textureLoad(V, c, 0).xyz - g;
  if (c.y == 0) { v.y = max(v.y, 0.0); }
  textureStore(out, c, vec4f(v, 0.0));
}
`;

const K_ADVV = /* wgsl */ `
@group(0) @binding(3) var V: texture_3d<f32>;
@group(0) @binding(4) var out: texture_storage_3d<rgba16float, write>;
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${HALF_GUARD}
  let p = atHalf(c);
  let v = textureLoad(V, c, 0).xyz;
  textureStore(out, c, textureSampleLevel(V, smp, tc(p - v * u.dt), 0.0) * 0.999);
}
`;

/** The speed the gas is carried with: the half-grid flow and, where it moves, small curls finer than that grid. */
const CARRY = /* wgsl */ `
fn carry(p: vec3f) -> vec3f {
  let v = textureSampleLevel(V, smp, tc(p), 0.0).xyz;
  let sp = min(length(v), 1.0);
  if (sp < 0.01) { return v; }
  return v + swirlAt(p * 27.0, u.time * 3.0 + u.seed) * (sp * 0.3 * u.swirl);
}
`;

const K_ADVS = /* wgsl */ `
@group(0) @binding(3) var V: texture_3d<f32>;
@group(0) @binding(4) var S: texture_3d<f32>;
@group(0) @binding(5) var out: texture_storage_3d<rgba16float, write>;
${CARRY}
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let c = vec3i(gid);
  if (any(c >= vec3i(u.n))) { return; }
  let p = atFull(c);
  let t = tc(p - carry(p) * u.dt);
  var s = vec4f(0.0);
  if (within(t)) { s = textureSampleLevel(S, smp, t, 0.0); }
  textureStore(out, c, s);
}
`;

/** MacCormack's correction, then what the body gives off, burning, cooling and fading. */
const K_EMIT = /* wgsl */ `
@group(0) @binding(3) var V: texture_3d<f32>;
@group(0) @binding(4) var S: texture_3d<f32>;
@group(0) @binding(5) var Hat: texture_3d<f32>;
@group(0) @binding(6) var bodyTex: texture_2d<f32>;
@group(0) @binding(7) var igniteTex: texture_2d<f32>;
@group(0) @binding(8) var noiseTex: texture_3d<f32>;
@group(0) @binding(9) var out: texture_storage_3d<rgba16float, write>;
@group(0) @binding(10) var motionTex: texture_2d<f32>;
@group(0) @binding(11) var normalTex: texture_2d<f32>;
${CARRY}
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let c = vec3i(gid);
  if (any(c >= vec3i(u.n))) { return; }
  let p = atFull(c);
  let here = textureLoad(S, c, 0);
  let hat = textureLoad(Hat, c, 0);
  var s = vec3f(0.0);
  if (dot(hat.rgb, hat.rgb) + dot(here.rgb, here.rgb) > 1e-7) {
    let v = carry(p) * u.dt;
    let back = tc(p - v);
    let ft = tc(p + v);
    s = hat.rgb;
    if (within(ft) && within(back)) {
      s += 0.5 * (here.rgb - textureSampleLevel(Hat, smp, ft, 0.0).rgb);
      // keep to what was round the place it came from
      let q = vec3i(floor(back * vec3f(u.n) - 0.5));
      var lo = vec3f(1e9);
      var hi = vec3f(-1e9);
      for (var i = 0; i < 8; i++) {
        let w = textureLoad(S, clamp(q + vec3i(i & 1, (i >> 1) & 1, i >> 2), vec3i(0), vec3i(u.n) - 1), 0).rgb;
        lo = min(lo, w);
        hi = max(hi, w);
      }
      s = clamp(s, lo, hi);
    }
  }
  var dens = s.x;
  var heat = s.y;
  var fuel = s.z;
  let dt = u.dt;
  // burning: fuel turns into heat and a little smoke
  let burn = fuel * (1.0 - exp(-7.0 * dt));
  fuel -= burn;
  // the hot core keeps its heat longer than the thin edges, so it reaches higher
  heat = heat * exp(-mix(4.2, 2.2, smoothstep(0.2, 0.85, heat)) * dt) + burn * 1.25;
  dens += burn * 0.1;
  // what has sunk to the floor stays longer: it piles up and spreads
  dens *= exp(-dt / max(u.life, 0.1) * select(1.2, 0.5, p.y < FLOOR + 0.14));
  let uv = uvOf(p, u.aspect);
  let b = textureSampleLevel(bodyTex, smp, uv, 0.0);
  let sd = depthInside(p, uv, b);
  if (sd > -0.08) {
    let n = textureSampleLevel(noiseTex, rep, p * (8.0 / 32.0) + vec3f(0.013 * u.seed, -u.time * 0.11, u.time * 0.07), 0.0);
    // the body's skin is full of smoke; great puffs of it stand out and roll off, most from the outline and the tops of the shoulders
    let nm = textureSampleLevel(normalTex, smp, uv, 0.0);
    let from_ = nm.a * (0.45 + 0.55 * smoothstep(-0.1, 0.6, nm.y));
    let big = textureSampleLevel(noiseTex, rep, p * (6.0 / 32.0) + vec3f(0.31, -u.time * 0.09, 0.013 * u.seed), 0.0).b;
    let puff = smoothstep(0.55, 0.68, mix(n.r, big, 0.55) + 0.11 * from_ - 0.04);
    let skin = smoothstep(0.008, 0.028, sd) * (0.4 + 0.45 * smoothstep(0.3, 0.6, n.g));
    let out1 = smoothstep(-0.058, -0.035, sd) * puff * (0.6 + 1.3 * from_);
    var ig = 0.0;
    if (u.fire > 0.0) { ig = textureSampleLevel(igniteTex, smp, uv, 0.0).r; }
    // where it burns it still smokes, a little less
    // a moving thing leaves its smoke behind all the way: it gives less at each place, so it is not buried in it
    let fast = smoothstep(0.1, 0.9, length(textureSampleLevel(motionTex, smp, uv, 0.0).xy));
    dens = max(dens, max(skin, out1 * 1.5) * 1.15 * (1.0 - 0.35 * ig) * (1.0 - 0.55 * fast));
    if (u.fire > 0.0) {
      let shell = smoothstep(-0.03, -0.008, sd) * (1.0 - smoothstep(0.012, 0.035, sd));
      let flick = smoothstep(0.52, 0.72, textureSampleLevel(noiseTex, rep, p * vec3f(17.0 / 32.0, 6.0 / 32.0, 17.0 / 32.0) + vec3f(0.3, -u.time * 0.45, 0.1), 0.0).b);
      // most fuel at the outline and the tops of the shoulders
      fuel = max(fuel, ig * shell * (0.01 + 1.6 * flick) * (0.3 + 1.5 * from_));
    }
  }
  // nothing comes in or piles up at the open sides and the top
  let d = vec3f(u.n);
  let e = min(min(f32(c.x), d.x - 1.0 - f32(c.x)), min(min(f32(c.z), d.z - 1.0 - f32(c.z)), d.y - 1.0 - f32(c.y)));
  let edge = smoothstep(0.0, d.y * 0.07, e);
  var r = vec3f(clamp(dens, 0.0, 4.0), clamp(heat, 0.0, 2.0), clamp(fuel, 0.0, 2.0)) * edge;
  r = select(r, vec3f(0.0), r < vec3f(0.002));
  textureStore(out, c, vec4f(r, 0.0));
}
`;

const KERNELS = { body: K_BODY, curl: K_CURL, force: K_FORCE, diverge: K_DIVERGE, jacobi: K_JACOBI, project: K_PROJECT, advv: K_ADVV, advs: K_ADVS, emit: K_EMIT };
type Kernel = keyof typeof KERNELS;

/** Value noise in a small tiled 3D texture: one fetch instead of eight hashes. */
function noiseData(): Uint8Array {
  const out = new Uint8Array(NOISE_SIDE ** 3 * 4);
  let s = 0x9e3779b9;
  for (let i = 0; i < out.length; i++) {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= (s << 5) >>> 0;
    s >>>= 0;
    out[i] = s >>> 24;
  }
  return out;
}

export interface GasTextures {
  box: GasBox;
  /** The gas now (full grid): r density, g heat, b fuel. */
  gas: GPUTexture;
  noise: GPUTexture;
  /** The gas's speed now (half grid, heights a second). */
  flow: GPUTexture;
}

/** One node's gas, kept between frames. */
export class GasRun {
  private box: GasBox | null = null;
  private S: GPUTexture[] = [];
  private V: GPUTexture[] = [];
  private Pr: GPUTexture[] = [];
  private D: GPUTexture | null = null;
  private C: GPUTexture | null = null;
  private B: GPUTexture | null = null;
  readonly noise: GPUTexture;
  private readonly uni: GPUBuffer;
  private si = 0;
  private cur: number | null = null;
  private built = '';
  private soft = '';
  private inputs = '';
  private queue: Promise<unknown> = Promise.resolve();
  private gone = false;
  /** Pictures worked out from the depth map, kept while they cannot have changed (`keep`). */
  private readonly kept = new Map<string, { texture: GPUTexture; key: string }>();
  detailFrame = -2;
  private lap = 0;
  private lastFrame = -1;
  lastUse = 0;
  /** Steps taken since the last start from empty (tests). */
  stepped = 0;
  /** The last `ensure` could not go on from the gas it had and began again from empty. */
  startedOver = false;
  /** What light.ts and draw.ts keep with this gas, freed with it. */
  readonly extra = new Map<string, { texture: GPUTexture; key: string }>();

  constructor(private readonly gpu: NodeGpu) {
    this.noise = gpu.createTexture({ label: 'depth gas noise', dimension: '3d', size: [NOISE_SIDE, NOISE_SIDE, NOISE_SIDE], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }, 'smoke');
    gpu.device.queue.writeTexture({ texture: this.noise }, noiseData() as BufferSource, { bytesPerRow: NOISE_SIDE * 4, rowsPerImage: NOISE_SIDE }, [NOISE_SIDE, NOISE_SIDE, NOISE_SIDE]);
    this.uni = gpu.createBuffer({ label: 'depth gas uniforms', size: 80, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }, 'smoke');
  }

  /**
   * The gas's own frame count for a project frame. A loop folds the frame into it; going over its seam with `carry` (playing, or a live depth
   * picture) counts straight on, so the gas takes its next step and its noise does not jump. Without `carry` (a scrub, an export) the seam is a
   * jump back, and the gas starts from empty as ever.
   */
  unwrap(frame: number, loopFrames: number, carry: boolean): number {
    if (loopFrames <= 0) {
      this.lap = 0;
      return frame;
    }
    const f = ((frame % loopFrames) + loopFrames) % loopFrames;
    if (f < this.lastFrame) {
      const forward = f - this.lastFrame + loopFrames;
      this.lap = carry && forward <= Math.max(3, Math.ceil(loopFrames * 0.1)) ? this.lap + 1 : 0;
    } else if (!carry && f !== this.lastFrame) this.lap = 0;
    this.lastFrame = f;
    return f + this.lap * loopFrames;
  }

  /** A 3D texture of this gas's picture side (light, occupancy ...), made again when `key` changes. */
  volume(slot: string, size: readonly number[], format: GPUTextureFormat = 'rgba16float'): GPUTexture {
    const key = `${size.join('x')}|${format}`;
    const had = this.extra.get(slot);
    if (had?.key === key) return had.texture;
    if (had) this.gpu.destroyTexture(had.texture);
    const texture = this.gpu.createTexture({ label: `depth gas ${slot}`, dimension: '3d', size: [size[0], size[1], size[2]], format, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING }, 'smoke');
    this.extra.set(slot, { texture, key });
    return texture;
  }

  /** A copy of a picture, kept under `slot` while `key` stays; `make` is only run when it changes (null key: every time). */
  keep(slot: string, key: string | null, make: (had: GPUTexture | null) => { texture: GPUTexture; width: number; height: number }, recycle: (made: { texture: GPUTexture }) => void): GPUTexture {
    const had = this.kept.get(slot);
    if (had && key !== null && had.key === key) return had.texture;
    const made = make(had?.texture ?? null);
    const { width, height } = made;
    let texture = had?.texture;
    if (!texture || texture.width !== width || texture.height !== height) {
      if (texture) this.gpu.destroyTexture(texture);
      texture = this.gpu.createTexture({ label: `depth gas ${slot}`, size: [width, height], format: made.texture.format, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC }, 'smoke');
    }
    const enc = this.gpu.device.createCommandEncoder({ label: 'depth gas keep' });
    enc.copyTextureToTexture({ texture: made.texture }, { texture }, [width, height]);
    this.gpu.device.queue.submit([enc.finish()]);
    recycle(made);
    this.kept.set(slot, { texture, key: key ?? '' });
    return texture;
  }

  private alloc(box: GasBox): void {
    this.free();
    const make = (label: string, size: number[], format: GPUTextureFormat = 'rgba16float') =>
      this.gpu.createTexture({ label: `depth gas ${label}`, dimension: '3d', size: [size[0], size[1], size[2]], format, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC }, 'smoke');
    this.S = [make('S0', box.n), make('S1', box.n), make('Shat', box.n)];
    this.V = [make('V0', box.half), make('V1', box.half)];
    this.Pr = [make('P0', box.half, 'r32float'), make('P1', box.half, 'r32float')];
    this.D = make('D', box.half, 'r32float');
    this.C = make('C', box.half);
    this.B = make('B', box.half);
    this.box = box;
    this.si = 0;
  }

  private free(): void {
    for (const t of [...this.S, ...this.V, ...this.Pr, this.D, this.C, this.B]) if (t) this.gpu.destroyTexture(t);
    this.S = [];
    this.V = [];
    this.Pr = [];
    this.D = this.C = this.B = null;
    this.box = null;
  }

  /** Bring the gas to the asked frame with these body pictures, then run `then` before anyone else touches it. */
  ensure<T>(s: GasSettings, c: GasClock, body: GasBodyTextures, inputs: string, then: (t: GasTextures) => T): Promise<T> {
    const job = this.queue.then(async () => {
      await this.advance(s, c, body, inputs);
      return then({ box: this.box!, gas: this.S[this.si], noise: this.noise, flow: this.V[0] });
    });
    this.queue = job.catch(() => undefined);
    return job;
  }

  private async advance(s: GasSettings, c: GasClock, body: GasBodyTextures, inputs: string): Promise<void> {
    const plan = gasPlan(c);
    const box = gasBox(s.aspect, s.near, s.far, s.relief, s.detail);
    const built = `${box.n.join('x')}|${plan.dt}|${c.loopFrames}|${c.pass ?? ''}|${s.aspect.toFixed(2)}|${s.seed}`;
    const soft = JSON.stringify([s.near, s.far, s.relief, s.rise, s.wind, s.windDir, s.swirl, s.life, s.drag, s.fire]);
    const warm = WARM_STEPS[s.detail];
    let delta = this.cur === null || built !== this.built ? null : plan.step - this.cur;
    // the same frame again with other settings or another depth map: start over. Playing on keeps the gas and uses the new ones.
    if (delta === 0 && (soft !== this.soft || inputs !== this.inputs)) delta = null;
    if (!this.box || this.box.n.join() !== box.n.join()) {
      this.alloc(box);
      delta = null;
    }
    // near and far move the box a little without changing its cells
    this.box = box;
    const device = this.gpu.device;
    this.startedOver = delta === null || delta < 0 || delta > warm;
    let todo: number;
    if (delta === null || delta < 0 || delta > warm) {
      // new textures are zero; old ones are cleared by allocating again
      if (this.cur !== null) this.alloc(box);
      todo = warm;
      this.stepped = 0;
    } else todo = delta;
    this.built = built;
    this.soft = soft;
    this.inputs = inputs;
    this.cur = plan.step;
    for (let i = 0; i < todo; i++) {
      this.step(s, plan.dt, plan.step - todo + i + 1, body);
      this.stepped++;
      if (i % 4 === 3 && i + 1 < todo) await settleGpu(device, device.queue.onSubmittedWorkDone());
    }
  }

  private step(s: GasSettings, dt: number, at: number, body: GasBodyTextures): void {
    const box = this.box!;
    const gpu = this.gpu;
    const device = gpu.device;
    const data = new ArrayBuffer(80);
    const f = new Float32Array(data);
    const u = new Uint32Array(data);
    const rad = (s.windDir * Math.PI) / 180;
    f.set([...box.lo, box.size[1] / box.n[1]], 0);
    u.set([...box.n, at >>> 0], 4);
    f.set([dt, at * dt, s.aspect, s.seed % 97, s.rise, Math.cos(rad) * s.wind, Math.sin(rad) * s.wind, s.swirl, s.life, s.drag, s.fire, s.relief], 8);
    device.queue.writeBuffer(this.uni, 0, data);
    const smp = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    const rep = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat' });
    const enc = device.createCommandEncoder({ label: 'depth gas step' });
    const pass = enc.beginComputePass({ label: 'depth gas step' });
    const run = (k: Kernel, textures: GPUTexture[], cells: readonly number[]) => {
      const pipe = gpu.computePipeline(`depth-gas-${k}`, HEADER + KERNELS[k]);
      // a kernel that does not use a sampler has no binding for it in its automatic layout
      const code = KERNELS[k] + (k === 'advs' || k === 'emit' ? CARRY : '');
      const usesSmp = /textureSample\w*\([^,]+, smp/.test(code);
      const usesRep = /textureSample\w*\([^,]+, rep/.test(code);
      const entries: GPUBindGroupEntry[] = [{ binding: 0, resource: { buffer: this.uni } }];
      if (usesSmp) entries.push({ binding: 1, resource: smp });
      if (usesRep) entries.push({ binding: 2, resource: rep });
      textures.forEach((t, i) => entries.push({ binding: 3 + i, resource: gpu.view(t) }));
      pass.setPipeline(pipe);
      pass.setBindGroup(0, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries }));
      pass.dispatchWorkgroups(Math.ceil(cells[0] / 4), Math.ceil(cells[1] / 4), Math.ceil(cells[2] / 4));
    };
    const S = this.S[this.si];
    const Sn = this.S[1 - this.si];
    const Hat = this.S[2];
    const [V0, V1] = this.V;
    const [P0, P1] = this.Pr;
    // the flow ends every step in V0
    run('body', [body.body, body.motion, this.B!], box.half);
    run('curl', [V0, this.C!], box.half);
    run('force', [V0, this.C!, S, this.B!, V1], box.half);
    run('diverge', [V1, S, this.D!], box.half);
    for (let i = 0; i < SWEEPS[s.detail]; i += 2) {
      run('jacobi', [P0, this.D!, P1], box.half);
      run('jacobi', [P1, this.D!, P0], box.half);
    }
    run('project', [V1, P0, V0], box.half);
    run('advv', [V0, V1], box.half);
    run('advs', [V1, S, Hat], box.n);
    run('emit', [V1, S, Hat, body.body, body.ignite, this.noise, Sn, body.motion, body.normal], box.n);
    // V1 now holds the carried flow: it becomes the flow of the next step
    this.V = [V1, V0];
    pass.end();
    device.queue.submit([enc.finish()]);
    this.si = 1 - this.si;
  }

  /** The gas as floats (r density, g heat, b fuel per cell). Slow: tests only. */
  async read(): Promise<{ box: GasBox; data: Float32Array }> {
    const box = this.box!;
    const [nx, ny, nz] = box.n;
    const row = Math.ceil((nx * 8) / 256) * 256;
    const stage = this.gpu.createBuffer({ label: 'depth gas read', size: row * ny * nz, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }, 'smoke');
    try {
      const enc = this.gpu.device.createCommandEncoder({ label: 'depth gas read' });
      enc.copyTextureToBuffer({ texture: this.S[this.si] }, { buffer: stage, bytesPerRow: row, rowsPerImage: ny }, [nx, ny, nz]);
      this.gpu.device.queue.submit([enc.finish()]);
      await settleGpu(this.gpu.device, stage.mapAsync(GPUMapMode.READ));
      const half = new Uint16Array(stage.getMappedRange());
      const out = new Float32Array(nx * ny * nz * 4);
      const num = (h: number) => {
        const e = (h >> 10) & 31;
        const m = h & 1023;
        const v = e === 0 ? m * 2 ** -24 : (1 + m / 1024) * 2 ** (e - 15);
        return h & 0x8000 ? -v : v;
      };
      for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx * 4; x++) out[(z * ny + y) * nx * 4 + x] = num(half[((z * ny + y) * row) / 2 + x]);
      stage.unmap();
      return { box, data: out };
    } finally {
      this.gpu.destroyBuffer(stage);
    }
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    this.free();
    this.gpu.destroyTexture(this.noise);
    this.gpu.destroyBuffer(this.uni);
    for (const k of this.kept.values()) this.gpu.destroyTexture(k.texture);
    for (const k of this.extra.values()) this.gpu.destroyTexture(k.texture);
    this.kept.clear();
    this.extra.clear();
  }
}

const runs = new WeakMap<GPUDevice, Map<string, GasRun>>();
let useClock = 0;

/** The kept gas of one node (by its path). */
export function gasRun(gpu: NodeGpu, key: string): GasRun {
  let m = runs.get(gpu.device);
  if (!m) runs.set(gpu.device, (m = new Map()));
  let r = m.get(key);
  if (!r) m.set(key, (r = new GasRun(gpu)));
  r.lastUse = ++useClock;
  while (m.size > MAX_RUNS) {
    let oldest: [string, GasRun] | null = null;
    for (const e of m) if (e[1] !== r && (!oldest || e[1].lastUse < oldest[1].lastUse)) oldest = e;
    if (!oldest) break;
    oldest[1].dispose();
    m.delete(oldest[0]);
  }
  return r;
}

export function clearGasRuns(device: GPUDevice): void {
  const m = runs.get(device);
  if (!m) return;
  for (const r of m.values()) r.dispose();
  m.clear();
}

/** The kept runs of a device (tests). */
export const gasRunsOf = (device: GPUDevice): GasRun[] => [...(runs.get(device)?.values() ?? [])];
