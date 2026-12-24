/**
 * Depth Flight's drawing: one picture as a relief of its depth map, gathered out of soft cloud puffs and dust, seen sharp, melted into a
 * second picture and flown through. Everything is a pure function of Progress, the settings and the loop phase.
 */
import type { ImageValue, NodeGpu } from '../../types';
import { Frame, clamp01, depthBuffer, gridIndex, keptTexture, mix, noiseTexture, once, pipe, puffTexture, smooth, type Draw, type Tex } from './gpu';
import type { Prepared } from './prepare';
import { livePage } from '../device-class';
import { isBlank, wakeOf } from './quiet';

const TANH = 0.466;

export interface Framing {
  hx: number;
  hy: number;
  ox: number;
  oy: number;
  fu: number;
}

/** Where a picture of shape `a` sits on a screen of shape `A` (both width / height). `focus` keeps that column in view on a tall screen; `whole` 0..1 makes it smaller there until its full width shows. Pure. */
export function frameOf(a: number, A: number, focus: number, whole = 0): Framing {
  let hy: number;
  let ox = 0;
  let oy = 0;
  let fu = 0.5;
  if (A < 0.85) {
    hy = TANH * (a < 1 ? 0.86 : a < 1.3 ? 0.74 : 0.66);
    oy = TANH * 0.1;
    hy = mix(hy, Math.min(hy, (TANH * A * 1.04) / a), clamp01(whole));
    const half = TANH * A;
    const hx = hy * a;
    if (hx > half) {
      const m = half / hx / 2;
      fu = Math.min(1 - m * 0.9, Math.max(m * 0.9, focus));
    }
  } else if (a >= 1.25) hy = Math.max(TANH, (TANH * A) / a) * (a > 2 ? 0.9 : 1);
  else {
    hy = TANH * 1.06;
    ox = TANH * A * (a < 0.8 ? 0.3 : 0.2);
  }
  return { hx: hy * a, hy, ox, oy, fu };
}

export interface FlightTimes {
  /** Progress at which the form is whole, the picture is sharp, and it starts to blow away. */
  forms: number;
  sharp: number;
  leaves: number;
}

/** Everything the passage does at progress `p`. Pure. */
export function moment(p: number, t: FlightTimes) {
  const { forms: F, sharp: R, leaves: L } = t;
  const e = clamp01((p - (L - 0.17)) / 0.37);
  return {
    form: smooth(F - 0.42, F, p),
    colorR: p < 0.02 ? 0 : ((p - 0.02) / (0.19 * Math.max(0.2, (R - 0.02) / 0.25))) * 2.3 + 0.02,
    real: smooth(R - 0.15, R, p),
    tear: smooth(L, L + 0.23, p),
    alpha: 1 - smooth(L + 0.19, L + 0.23, p),
    /** 1 around the sharp moment: everything that would alter the picture stands still. */
    still: smooth(0.34, 0.46, p) * (1 - smooth(0.49, 0.6, p)),
    /** Camera depth before the pull through the point, the pull itself and how far the camera has turned to the point. */
    camZ: (p < 0 ? 1 - p * 5 : mix(1, 0, smooth(0, 0.47, p))) - 0.14 * smooth(0.48, 0.68, p),
    through: e * e * (1.9 - 0.9 * e),
    toPoint: smooth(L - 0.21, L + 0.11, p),
    roll: (p - 0.47) * 0.09 + e * e * 0.16,
    melt: smooth(0.49, 0.67, p),
    cut: smooth(0.3, 0.5, p),
  };
}

const COMMON = /* wgsl */ `
struct U {
  frame: vec4f, // half width, half height, x, y of the picture one unit in front of the entry camera
  cam: vec4f,   // camera z before the pull, pull through 0..1, turn to the point 0..1, roll
  look: vec4f,  // look x, look y (camera sway), focus column, how far depth steps may open
  proj: vec4f,  // tanHalf * aspect, tanHalf, output width, output height
  a: vec4f,     // form, colour reach, tear, alpha
  b: vec4f,     // real, melt into the second, still, picture aspect
  c: vec4f,     // loop angle, breaths per loop, soft edge, 1 = behind layer
  d: vec4f,     // particle size in pixels, particle count, cloud size, dust
  e: vec4f,     // fly point u v, relief, has push map
  f: vec4f,     // light direction, is the main picture
  g: vec4f,     // the part of the picture the screen sees: u from, u width, streak lines, grid columns
  h: vec4f,     // grid rows, pixel scale of the output, colour level offset, only the loose dust
  o: vec4f,     // a project open beside: how far, how much the world curves, picture moved aside x, y
  q: vec4f,     // how still the camera and the loose motes are, 0, 0, 0
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@group(0) @binding(3) var depth1: texture_2d<f32>;
@group(0) @binding(4) var depth2: texture_2d<f32>;
@group(0) @binding(5) var noise: texture_2d<f32>;
@group(0) @binding(6) var color1: texture_2d<f32>;
@group(0) @binding(7) var color2: texture_2d<f32>;
@group(0) @binding(8) var bg: texture_2d<f32>;
@group(0) @binding(9) var push: texture_2d<f32>;
@group(0) @binding(10) var puff: texture_2d<f32>;
@group(0) @binding(11) var tint: texture_2d<f32>;
@group(0) @binding(12) var near: texture_2d<f32>;

const ZN: f32 = 1.55;
const ZF: f32 = 5.6;
const TAU: f32 = 6.28318530718;

fn depthAt(uv: vec2f) -> f32 {
  var a = textureSampleLevel(depth1, smp, uv, 0.0).r;
  if (u.b.y > 0.001) {
    let m = clamp(u.b.y * 2.2 - (1.0 - a) * 1.2, 0.0, 1.0);
    a = mix(a, textureSampleLevel(depth2, smp, uv, 0.0).r, m);
  }
  return a;
}
fn zOf(d: f32) -> f32 {
  return 1.0 / mix(1.0 / ZF, 1.0 / ZN, clamp(0.5 + (d - 0.5) * u.e.z, 0.0, 1.0));
}
fn relief(uv: vec2f, d: f32) -> vec3f {
  var p = vec3f((uv.x - u.look.z) * 2.0 * u.frame.x + u.frame.z, (0.5 - uv.y) * 2.0 * u.frame.y + u.frame.w, -1.0) * zOf(d);
  if (u.o.y > 0.001) {
    // the world stops, flattens a little and curves round you like a wall
    let x = p.x / -p.z;
    p *= mix(1.0, 2.5 / -p.z, clamp(u.o.y * 0.7, 0.0, 0.6));
    p.z *= 1.0 - u.o.y * 0.3 * min(x * x, 1.4);
  }
  return p;
}
/** The camera: x, y, z, roll. It turns to the fly point and passes through it. */
fn camera() -> vec4f {
  let zT = zOf(depthAt(u.e.xy));
  let target_ = vec2f((u.e.x - u.look.z) * 2.0 * u.frame.x + u.frame.z, (0.5 - u.e.y) * 2.0 * u.frame.y + u.frame.w) * zT;
  let z = mix(mix(u.cam.x, -(zT + 0.5), u.cam.y), 0.12, u.o.x);
  return vec4f(target_ * u.cam.z * 0.92 + vec2f(u.look.x * 0.085, u.look.y * 0.06), z, u.cam.w);
}
fn project(p: vec3f, cam: vec4f) -> vec4f {
  let PZ = -2.6;
  var v = p - cam.xyz;
  var q = v - vec3f(0.0, 0.0, PZ);
  let yaw = u.look.x * 0.05;
  let pitch = -u.look.y * 0.035;
  let cy = cos(yaw); let sy = sin(yaw); let cx = cos(pitch); let sx = sin(pitch);
  q = vec3f(cy * q.x + sy * q.z, q.y, -sy * q.x + cy * q.z);
  q = vec3f(q.x, cx * q.y - sx * q.z, sx * q.y + cx * q.z);
  v = q + vec3f(0.0, 0.0, PZ);
  let cr = cos(cam.w); let sr = sin(cam.w);
  v = vec3f(mat2x2f(cr, sr, -sr, cr) * v.xy, v.z);
  let n = 0.06;
  let f = 40.0;
  let w = -v.z;
  return vec4f(v.x / u.proj.x + u.o.z * w, v.y / u.proj.y + u.o.w * w, f / (f - n) * w - f * n / (f - n), w);
}
/** The push map at a screen place: wake, velocity right, velocity up. */
fn paintAt(clip: vec4f) -> vec3f {
  if (u.e.w < 0.5 || clip.w <= 0.05) { return vec3f(0.0); }
  let s = clip.xy / clip.w;
  let t = textureSampleLevel(push, smp, vec2f(s.x * 0.5 + 0.5, 0.5 - s.y * 0.5), 0.0).rgb;
  return vec3f(t.r, (t.g - 0.502) * 2.0, (t.b - 0.502) * 2.0);
}
fn air(i: i32) -> vec3f { return textureLoad(tint, vec2i(i, 0), 0).rgb; }
/** The colour of the air: pale while forming, deep once the picture is real. */
fn fogColor() -> vec3f { return mix(air(3), air(1), select(0.0, u.b.x, u.f.w > 0.5)); }
/** Dark pictures are lifted a little. */
fn gain() -> f32 { return clamp((0.3 - textureLoad(tint, vec2i(0, 0), 0).r) * 4.0, 0.0, 1.0) * (1.0 - u.b.z); }
`;

/** The pale plaster the relief is before the colour reaches it. */
const PLASTER = (width: string) => /* wgsl */ `
struct Plaster { c: vec3f, shade: f32 }
fn plaster(uv: vec2f, d: f32) -> Plaster {
  let e = vec2f(0.006, 0.0105);
  let dx = depthAt(uv + vec2f(e.x, 0.0)) - depthAt(uv - vec2f(e.x, 0.0));
  let dy = depthAt(uv - vec2f(0.0, e.y)) - depthAt(uv + vec2f(0.0, e.y));
  let nn = normalize(vec3f(-clamp(dx, -0.12, 0.12) * 14.0, -clamp(dy, -0.12, 0.12) * 14.0, 1.0));
  let l = dot(nn, u.f.xyz);
  let k = smoothstep(0.0, 1.0, d);
  let lo = vec3f(0.23, 0.20, 0.31); let mid = vec3f(0.58, 0.54, 0.64); let hi = vec3f(1.0, 0.975, 0.94);
  let t = clamp(l * 0.62 + k * 0.62 - 0.2, 0.0, 1.0);
  var c = select(mix(mid, hi, t * 2.0 - 1.0), mix(lo, mid, t * 2.0), t < 0.5);
  let f = d * 26.0;
  let line = 1.0 - smoothstep(0.0, max(${width} * 1.2, 0.02), abs(fract(f) - 0.5));
  c = mix(c, lo * 0.9, line * 0.26 * smoothstep(0.08, 0.3, d));
  return Plaster(c, l);
}
`;

/** How far the relief is open at a depth step, seen from where the camera is: 0 = whole. Straight on nothing opens. */
const GAP = /* wgsl */ `
fn gapAt(uv: vec2f, cam: vec4f) -> f32 {
  if (u.look.w <= 0.0) { return 0.0; }
  let e = vec2f(0.0045, 0.008);
  let gx = abs(depthAt(uv + vec2f(e.x, 0.0)) - depthAt(uv - vec2f(e.x, 0.0)));
  let gy = abs(depthAt(uv + vec2f(0.0, e.y)) - depthAt(uv - vec2f(0.0, e.y)));
  let g = max(gx, gy) * u.e.z;
  let at = vec2f((uv.x - u.look.z) * 2.0 * u.frame.x + u.frame.z, (0.5 - uv.y) * 2.0 * u.frame.y + u.frame.w);
  let move_ = length(cam.xy - at * min(cam.z, 0.0)) + length(vec2f(u.look.x * 0.05, u.look.y * 0.035)) * 2.0;
  let open = g * (1.0 / ZN - 1.0 / ZF) * move_ / (4.0 * e.x * u.frame.x);
  return smoothstep(0.7, 2.4, open) * smoothstep(0.1, 0.2, g) * u.look.w;
}
`;

const MESH = COMMON + PLASTER('fwidth(f)') + GAP + /* wgsl */ `
struct V {
  @builtin(position) pos: vec4f,
  // uv and 1 both times w: their ratio is the uv straight across the SCREEN, so seen straight on the relief is exactly the picture.
  // Once the camera pulls through, some corners fall behind it: there it is the ordinary uv, or long blades cross the picture
  @location(0) uvw: vec3f,
  @location(1) d: f32,
  @location(2) clip: vec4f,
  @location(3) @interpolate(flat) cam: vec4f,
}
@vertex fn vs(@builtin(vertex_index) vi: u32) -> V {
  let nx = u32(u.g.w);
  let uv = vec2f(f32(vi % (nx + 1u)) / u.g.w, f32(vi / (nx + 1u)) / u.h.x);
  var d: f32;
  if (u.c.w > 0.5) { d = textureSampleLevel(bg, smp, uv, 0.0).a; } else { d = depthAt(uv); }
  let dd = d + sin(u.c.x * u.c.y + d * 7.0) * 0.006 * u.b.x;
  var p = relief(uv, dd);
  if (u.c.w > 0.5) { p *= 1.035; }
  var o: V;
  o.cam = camera();
  o.pos = project(p, o.cam);
  o.clip = o.pos;
  o.uvw = vec3f(uv, 1.0) * select(o.pos.w, 1.0, u.cam.y > 0.0);
  o.d = d;
  return o;
}

struct Surface { col: vec4f, w: f32 }
/** Where and how much the relief covers this pixel, and the numbers the colour needs again. */
struct Cover { uv: vec2f, gx: vec2f, gy: vec2f, n: f32, n1: f32, n2: f32, d: f32, alpha: f32, paint: vec3f, wake: f32, form: f32, torn: f32 }

fn cover(i: V) -> Cover {
  let uv = i.uvw.xy / i.uvw.z;
  let gx = dpdx(uv);
  let gy = dpdy(uv);
  let asp = vec2f(u.b.w, 1.0);
  let drift = vec2f(cos(u.c.x), sin(u.c.x)) * 0.012;
  let n1 = textureSampleGrad(noise, rep, uv * asp * 0.9 + 0.13, gx * asp * 0.9, gy * asp * 0.9).b;
  let n2 = textureSampleGrad(noise, rep, uv * asp * 3.1 + drift, gx * asp * 3.1, gy * asp * 3.1).a;
  let n = n1 * 0.65 + n2 * 0.35;
  let back = u.c.w > 0.5;
  var d: f32;
  if (back) { d = i.d; } else { d = depthAt(uv); }
  var alpha = u.a.w;
  if (!back) { alpha *= 1.0 - gapAt(uv, i.cam); } // no rubber sheets: open softly where a depth step is pulled apart
  let paint = paintAt(i.clip);
  let wake = smoothstep(0.08, 0.75, paint.x + (n - 0.5) * 0.45);
  // condense out of fog, near parts first
  let form = u.a.x * 1.9 - (1.0 - d) * 0.55 - n * 0.6;
  alpha *= max(smoothstep(0.0, 0.35, form), wake);
  // soft torn border
  let soft = max(u.c.z, 0.0001);
  let edge = min(min(uv.x, 1.0 - uv.x) * u.b.w, min(uv.y, 1.0 - uv.y));
  var border = smoothstep(0.0, 0.16, edge / soft - select(0.0, 0.09, back) + (n - 0.55) * 0.22) * smoothstep(0.0, 0.07, edge / soft);
  if (u.c.z <= 0.0) { border = 1.0; }
  alpha *= border;
  // tearing back into smoke
  let torn = n * 0.75 + d * 0.7 - u.a.z * 1.4;
  if (u.a.z > 0.001) { alpha *= smoothstep(0.0, 0.07, torn); }
  alpha *= smoothstep(0.12, 0.7, i.clip.w + (n - 0.5) * 0.9 + (n2 - 0.5) * 0.5);
  if (alpha < 0.012) { discard; }
  return Cover(uv, gx, gy, n, n1, n2, d, alpha, paint, wake, form, torn);
}

fn surface(i: V) -> Surface {
  let cv = cover(i);
  let uv = cv.uv; let gx = cv.gx; let gy = cv.gy; let n = cv.n; let n1 = cv.n1; let n2 = cv.n2; let d = cv.d;
  let alpha = cv.alpha; let paint = cv.paint; let wake = cv.wake; let form = cv.form; let torn = cv.torn;
  let asp = vec2f(u.b.w, 1.0);
  let back = u.c.w > 0.5;
  let fog = fogColor();
  var grey: vec3f;
  var shade = 0.0;
  if (back) {
    grey = mix(fog, vec3f(0.46, 0.43, 0.54), smoothstep(0.0, 0.5, d) * 0.8);
  } else {
    let pl = plaster(uv, d);
    shade = pl.shade;
    grey = mix(fog, pl.c, smoothstep(0.02, 0.5, d) * 0.93 + 0.07);
    // under the cloud the relief already carries the picture's soft colours, so no gap shines through white
    grey = mix(grey, textureSampleLevel(color1, smp, uv, 3.5 + u.h.z).rgb, smoothstep(0.3, 0.8, u.a.x) * 0.92);
  }
  var col: vec3f;
  if (back) {
    col = textureSampleLevel(bg, smp, uv, 0.0).rgb;
    if (u.b.y > 0.001) { col = mix(col, textureSampleLevel(color2, smp, uv, 4.5 + u.h.z).rgb, u.b.y); }
  } else {
    col = textureSampleGrad(color1, smp, uv, gx, gy).rgb;
    if (u.b.y > 0.001) {
      let m = clamp(u.b.y * 2.2 - (1.0 - textureSampleLevel(depth1, smp, uv, 0.0).r) * 1.2 + (n - 0.5) * 0.5 * (1.0 - u.b.y), 0.0, 1.0);
      col = mix(col, textureSampleGrad(color2, smp, uv, gx, gy).rgb, m) + fog * m * (1.0 - m) * 0.5;
    }
  }
  let g = gain();
  col = pow(max(col, vec3f(0.0)), vec3f(mix(1.0, 0.78, g))) * (1.0 + g * 0.25);
  // colour bleeds from the nearest point like blood into milk
  let from_ = textureLoad(near, vec2i(0, 0), 0).xy;
  let dist = length((uv - from_) * asp);
  let reach = u.a.y - dist + (n1 - 0.5) * 0.55 + (n2 - 0.5) * 0.25 + (d - 0.5) * 0.18;
  let on = step(0.001, u.a.y);
  let bleed = max(smoothstep(-0.02, 0.1, reach) * on, wake);
  let rim = smoothstep(-0.16, 0.0, reach) * (1.0 - smoothstep(0.0, 0.16, reach)) * on * (1.0 - wake);
  let wrim = smoothstep(0.02, 0.3, paint.x) * (1.0 - wake);
  // a slow eye of light wandering over the living picture
  let lp = vec2f(0.5 + 0.34 * sin(u.c.x), 0.42 + 0.2 * cos(u.c.x));
  let eye = smoothstep(0.55, 0.0, length((uv - lp) * asp));
  let living = u.b.x * (1.0 - u.b.z);
  col *= 1.0 + eye * (d - 0.25) * 0.5 * living;
  col += max(shade, 0.0) * d * d * 0.05 * living;
  var c = mix(grey, col, bleed);
  var ink = textureSampleLevel(color1, smp, uv, 5.0 + u.h.z).rgb;
  c = mix(c, ink * ink * 1.9 + 0.04, rim * 0.75 + wrim * 0.5);
  if (u.a.z > 0.001) { c = mix(ink * 1.8 + 0.18, c, smoothstep(0.0, 0.13, torn)); }
  if (u.a.x < 0.99) { c = mix(fog * 1.08, c, max(smoothstep(0.0, 0.8, form), wake)); }
  // air between you and the far things
  let haze = (1.0 - smoothstep(0.0, 0.55, d)) * (1.0 - max(bleed * 0.82, smoothstep(0.3, 0.8, u.a.x) * 0.6)) * (1.0 - u.b.z);
  c = mix(c, fog, haze * 0.5);
  return Surface(vec4f(clamp(c, vec3f(0.0), vec3f(1.0)) * alpha, alpha), i.clip.w);
}
struct Out { @location(0) col: vec4f, @builtin(frag_depth) z: f32 }
@fragment fn fs(i: V) -> Out {
  let s = surface(i);
  // thin places count as far away, so a faint fold never hides what is behind it
  let w = mix(9.0, s.w, smoothstep(0.15, 0.95, s.col.a));
  return Out(s.col, clamp(40.0 / 39.94 - 2.4 / (39.94 * w), 0.0, 1.0));
}
/** The same surface as a depth map: bright is near, black is nothing. Thin places fade to black, never with a hard edge. */
@fragment fn fsDepth(i: V) -> @location(0) vec4f {
  let a = cover(i).alpha;
  let w = mix(9.0, i.clip.w, smoothstep(0.15, 0.95, a));
  let d = clamp((1.0 / w - 1.0 / ZF) / (1.0 / ZN - 1.0 / ZF), 0.0, 1.0);
  return vec4f(d, d, d, 1.0);
}
/** Nothing but the depth of the surface: laid over with nothing, it leaves the colours alone. */
@fragment fn fsNone(i: V) -> @location(0) vec4f {
  if (cover(i).alpha < 0.012) { discard; }
  return vec4f(0.0);
}
`;

const PARTICLE = /* wgsl */ `
struct R { a: vec4f, uv: vec2f }
fn hashU(n: u32) -> u32 {
  var h = n * 747796405u + 2891336453u;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  return (h >> 22u) ^ h;
}
/** Particle i: its place (an even, never clumping sequence) and four fixed random numbers. */
fn particle(i: u32) -> R {
  let h1 = hashU(i * 4u + 7u); let h2 = hashU(h1 + 1u); let h3 = hashU(h2 + 2u); let h4 = hashU(h3 + 3u);
  let r = vec4f(vec4u(h1, h2, h3, h4) >> vec4u(8u)) / 16777216.0;
  let q = vec2u(i * 3242174889u + 2147483648u, i * 2447445414u + 2147483648u) >> vec2u(8u);
  let j = (vec2f(r.w, r.x) - 0.5) / sqrt(max(u.d.y, 1.0)) * 0.7;
  let at = fract(vec2f(q) / 16777216.0 + j);
  return R(r, vec2f(u.g.x + at.x * u.g.y, at.y));
}
fn drifting(R3: vec3f, r: vec4f) -> vec4f {
  let drift = vec2f(cos(u.c.x + r.y * TAU), sin(u.c.x + r.y * TAU)) * 0.006;
  return textureSampleLevel(noise, rep, R3.xy * 0.17 + r.y * 0.11 + drift, 0.0);
}
struct P {
  @builtin(position) pos: vec4f,
  @location(0) col: vec4f,
  @location(1) q: vec2f,
  @location(2) turn: vec2f,
}
/** A triangle that covers the unit circle. */
fn corner(vi: u32) -> vec2f {
  var c = array<vec2f, 3>(vec2f(0.0, -2.0), vec2f(1.7320508, 1.0), vec2f(-1.7320508, 1.0));
  return c[vi % 3u];
}
/** A particle of 'size' pixels around a clip place; q runs -1..1 with y down. */
fn place(clip: vec4f, size: f32, q: vec2f) -> vec4f {
  return clip + vec4f(q.x * size / u.proj.z * clip.w, -q.y * size / u.proj.w * clip.w, 0.0, 0.0);
}
`;

/** The picture as soft cloud: puffs drift in with its colours, settle as the relief, thin out once the picture stands and blow past. */
const DISC = COMMON + PARTICLE + GAP + /* wgsl */ `
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> P {
  let part = particle(ii);
  let uv = part.uv;
  let r = part.a;
  let d = depthAt(uv);
  let R3 = relief(uv, d);
  let cam = camera();
  let k = clamp(u.a.x * 1.8 - (1.0 - d) * 0.45 - r.x * 0.35, 0.0, 1.0);
  let e = 1.0 - pow(1.0 - k, 3.0);
  let nz = drifting(R3, r);
  let curl = nz.rg * 2.0 - 1.0;
  let far = R3 * vec3f(1.5, 1.5, 1.0) + vec3f(curl * 1.9 + (r.xy - 0.5) * 1.4, (r.z - 0.55) * 3.4);
  let t = clamp(u.a.z * 1.7 - d * 0.45 - r.y * 0.35 + 0.08 * (1.0 - u.b.z), 0.0, 1.0);
  let gap = gapAt(uv, cam);
  let edge = min(min(uv.x, 1.0 - uv.x) * u.b.w, min(uv.y, 1.0 - uv.y));
  let wisp = (1.0 - smoothstep(0.02, 0.3, edge + (nz.b - 0.5) * 0.2)) * min(u.c.z, 1.0);
  var p = mix(far, R3, e) * 0.992;
  p += vec3f(curl * (0.05 * gap + 0.34 * wisp * r.z + 0.03), 0.0);
  p += vec3f(curl * 1.1 + R3.xy * 0.3, 1.2 + r.z * 1.5) * t * t;
  var c = project(p, cam);
  let paint = paintAt(c);
  c = vec4f(c.xy + paint.yz * (0.04 + r.w * 0.14) * c.w, c.zw);
  // where the picture is solid a disc has nothing to do
  let solid = smoothstep(0.0, 1.0, clamp(u.b.x * 1.7 - r.x * 0.7, 0.0, 1.0));
  let grow = max(max(1.0 - solid, gap * 1.1), max(smoothstep(0.0, 0.3, t), smoothstep(0.1, 0.5, paint.x) * 0.8));
  let thin = smoothstep(-0.04, 0.2, edge + (nz.a - 0.5) * 0.3) * smoothstep(0.0, 0.4, k);
  var size = u.d.x * zOf(d) / max(c.w, 0.05) * (0.9 + r.z * r.z * 2.2) * mix(0.6, 1.0, grow) * (1.0 + (1.0 - e) * 1.2 + wisp * 1.1 + gap * 0.6 + (1.0 - solid) * 0.35);
  size = min(size, u.d.x * 12.0) * u.d.z;
  let turn = r.w * TAU + sin(u.c.x + r.x * TAU) * 0.35;
  let alpha = u.a.w * thin * smoothstep(0.0, 0.6, grow) * mix(1.0, 0.6, wisp) * (1.0 - t * 0.35) * smoothstep(0.12, 0.9, c.w);
  // (nothing to see: stop before the colours are fetched)
  if (size < 1.2 || alpha < 0.01 || c.w < 0.1) { return P(vec4f(2.0, 2.0, 2.0, 1.0), vec4f(0.0), vec2f(0.0), vec2f(0.0)); }
  var col = textureSampleLevel(color1, smp, uv, 2.0 + u.h.z).rgb;
  if (u.b.y > 0.001) { col = mix(col, textureSampleLevel(color2, smp, uv, 2.0 + u.h.z).rgb, clamp(u.b.y * 2.2 - (1.0 - d) * 1.2, 0.0, 1.0)); }
  let g = gain();
  col = pow(max(col, vec3f(0.0)), vec3f(mix(1.0, 0.78, g))) * (1.0 + g * 0.25);
  // first only the depth, pale as plaster, then the colours
  let pale = mix(fogColor() * 0.62, vec3f(1.0, 0.98, 0.95), d);
  col = mix(mix(pale, col, 0.45), col, smoothstep(0.3, 0.9, k + (nz.a - 0.5) * 0.3));
  let q = corner(vi);
  var o: P;
  o.pos = place(c, size, q);
  o.q = q;
  o.col = vec4f(min(col, vec3f(1.0)), alpha);
  o.turn = vec2f(cos(turn), sin(turn));
  return o;
}
@fragment fn fs(i: P) -> @location(0) vec4f {
  let r = dot(i.q, i.q);
  // a turned piece of the same smoke the sky is made of
  let s = mat2x2f(i.turn.x, i.turn.y, -i.turn.y, i.turn.x) * i.q;
  let pf = textureSampleLevel(puff, smp, s * 0.42 + 0.5, 2.0).r;
  var a = (1.0 - r) * (1.0 - r) * mix(0.55, 1.5, pf) * i.col.a;
  a = min(a, 0.95);
  if (r > 1.0) { discard; }
  return vec4f(min(i.col.rgb * (1.0 - 0.06 * i.q.y), vec3f(1.0)) * a, a);
}
`;

/** The same relief again as fine dust; 'streaks' draws the last of it as short lines. */
const DUST = COMMON + PARTICLE + PLASTER('0.05') + /* wgsl */ `
/** The numbers of the loose motes, 256 to a row. */
@group(0) @binding(13) var looseList: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> P {
  let line = u.g.z > 0.5;
  var id = ii;
  if (u.h.w > 0.5) {
    let t = vec3u(textureLoad(looseList, vec2i(i32(ii % 256u), i32(ii / 256u)), 0).rgb * 255.0 + 0.5);
    id = t.r + t.g * 256u + t.b * 65536u;
  }
  let part = particle(id);
  let uv = part.uv;
  let r = part.a;
  // once the picture stands (and nothing tears or pushes it) only the few loose motes and what still gathers can be seen
  let least = clamp(u.a.x * 1.75 - 0.5 - r.x * 0.3, 0.0, 1.0);
  let gathered = least * least * (3.0 - 2.0 * least);
  // (with a push map only those under its trail are worked out)
  if (u.a.z <= 0.0 && (r.w < 0.93 || u.q.x >= 1.0) && (1.0 - gathered) * 0.55 + (1.0 - u.b.x) * 0.41 < 0.012 && (u.e.w < 0.5 || paintAt(project(relief(uv, depthAt(uv)), camera())).x < 0.01)) {
    return P(vec4f(2.0, 2.0, 2.0, 1.0), vec4f(0.0), vec2f(0.0), vec2f(0.0));
  }
  let d = depthAt(uv);
  let R3 = relief(uv, d);
  let k = clamp(u.a.x * 1.75 - (1.0 - d) * 0.5 - r.x * 0.3, 0.0, 1.0);
  let e = k * k * (3.0 - 2.0 * k);
  let nz = drifting(R3, r);
  let curl = nz.rg * 2.0 - 1.0;
  let scatter = R3 + vec3f(curl * 1.5 + (r.xy - 0.5) * 0.9, (r.z - 0.4) * 2.0 + (nz.b - 0.5) * 2.0);
  var p = mix(scatter, R3, e);
  p += vec3f(curl * (0.012 + 0.2 * (1.0 - e) * e), 0.0);
  let lag = select(0.0, 0.2, line && (vi & 1u) == 1u);
  let t = clamp((u.a.z - lag) * 1.9 - d * 0.6 - r.y * 0.35 + 0.1 * (1.0 - u.b.z), 0.0, 1.0);
  let loose = step(0.93, r.w) * (1.0 - u.q.x);
  p += vec3f(curl * 1.7 + R3.xy * 0.35, 2.2 + r.z * 1.8) * t * t;
  p += vec3f(curl * 0.22, sin(u.c.x + r.x * 30.0) * 0.16) * loose;
  var c = project(p, camera());
  let paint = paintAt(c);
  c = vec4f(c.xy + paint.yz * (0.05 + r.w * r.w * 0.2) * c.w + vec2f(curl.y, -curl.x) * paint.x * 0.012 * c.w * r.z, c.zw);
  let edge = min(min(uv.x, 1.0 - uv.x) * u.b.w, min(uv.y, 1.0 - uv.y));
  let ef = select(1.0, smoothstep(0.0, 0.14, edge / max(u.c.z, 0.0001) + (nz.a - 0.5) * 0.2), u.c.z > 0.0);
  var vis = (1.0 - e) * 0.55 * step(0.35, r.x + d * 0.5) + e * (1.0 - u.b.x) * 0.3 * (0.35 + d) + loose * e * 0.55 + t * (1.0 - t * 0.55) * 2.2 + paint.x * (1.0 - paint.x) * 1.4;
  vis *= ef * u.a.w * smoothstep(0.1, 0.6, c.w);
  if (line) { vis *= smoothstep(0.0, 0.15, t); }
  if (d < 0.06 && e > 0.9 && t < 0.01) { vis *= 0.3; }
  // (nothing to see: stop before the colours are fetched)
  if (vis < 0.012) { return P(vec4f(2.0, 2.0, 2.0, 1.0), vec4f(0.0), vec2f(0.0), vec2f(0.0)); }
  let fog = fogColor();
  var grey = mix(fog, plaster(uv, d).c, smoothstep(0.02, 0.5, d) * 0.85 + 0.15);
  var col = textureSampleLevel(color1, smp, uv, 1.0 + u.h.z).rgb;
  col = pow(max(col, vec3f(0.0)), vec3f(mix(1.0, 0.75, gain()))) * mix(1.12, 1.0, u.b.z);
  let dist = length((uv - textureLoad(near, vec2i(0, 0), 0).xy) * vec2f(u.b.w, 1.0));
  let bleed = max(smoothstep(-0.02, 0.12, u.a.y - dist + (nz.a - 0.5) * 0.4) * step(0.001, u.a.y), smoothstep(0.1, 0.6, paint.x));
  grey = mix(grey, col, smoothstep(0.3, 0.8, u.a.x) * 0.9);
  var rgb = mix(mix(grey, fog * 0.85, (1.0 - e) * r.x), col, max(bleed, t));
  rgb = mix(rgb, rgb * 1.35 + 0.05, t);
  let size = clamp(u.d.x / c.w * (0.55 + r.z * 0.8) * (1.0 + (1.0 - e) * 1.3 + loose * 1.2 + t * 1.8 * r.w), 1.0, 26.0 * u.h.y);
  var o: P;
  o.col = vec4f(clamp(rgb, vec3f(0.0), vec3f(1.0)), clamp(vis, 0.0, 1.0));
  o.turn = vec2f(0.0);
  if (line) {
    o.pos = c;
    o.q = vec2f(0.0);
  } else {
    let q = corner(vi);
    o.pos = place(c, size, q);
    o.q = q;
  }
  return o;
}
@fragment fn fs(i: P) -> @location(0) vec4f {
  let a = i.col.a * max(0.0, 1.0 - dot(i.q, i.q));
  return vec4f(i.col.rgb * a, a);
}
`;

const UNDER = /* wgsl */ `
struct U { a: vec4f }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@group(0) @binding(3) var src: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  return textureSampleLevel(src, smp, pos.xy * u.a.xy, 0.0);
}
`;

function hashU(n: number): number {
  let h = (Math.imul(n >>> 0, 747796405) + 2891336453) >>> 0;
  h = Math.imul(((h >>> ((h >>> 28) + 4)) ^ h) >>> 0, 277803737) >>> 0;
  return ((h >>> 22) ^ h) >>> 0;
}

/** The particles with a number below `count` that the dust shader counts as loose (its fourth random number), in order. */
export function looseParticles(count: number): number[] {
  const out: number[] = [];
  const least = Math.fround(0.93);
  for (let i = 0; i < count; i++) {
    let h = hashU(i * 4 + 7);
    for (let k = 1; k <= 3; k++) h = hashU(h + k);
    if ((h >>> 8) / 16777216 >= least) out.push(i);
  }
  return out;
}

/** The most dust particles any picture draws. */
const MOST_DUST = 2 * 560 * Math.round(560 * 0.643);

function looseTable(gpu: NodeGpu, most: number): { texture: Tex; list: number[] } {
  return once(gpu, `loose ${most}`, () => {
    const list = looseParticles(most);
    const rows = Math.max(1, Math.ceil(list.length / 256));
    const data = new Uint8Array(256 * rows * 4);
    list.forEach((n, i) => data.set([n & 255, (n >> 8) & 255, (n >> 16) & 255, 255], i * 4));
    const texture = keptTexture(gpu, 256, rows);
    gpu.device.queue.writeTexture({ texture }, data, { bytesPerRow: 1024 }, [256, rows]);
    return { texture, list };
  });
}

export interface FlightSettings {
  progress: number;
  lookX: number;
  lookY: number;
  point: [number, number];
  relief: number;
  cloud: number;
  dust: number;
  softEdge: number;
  focus: number;
  /** 0..1: on a tall screen, show the whole width. */
  whole?: number;
  /** How far the second picture has melted in; null = by Progress. */
  melt?: number | null;
  times: FlightTimes;
  /** Loop phase 0..1 and the loop length in seconds. */
  phase: number;
  loopSeconds: number;
  /** Camera sway while nothing steers it, 0 = none. */
  sway: number;
  light: boolean;
  /** 0..1: below 1 the form is not complete yet. */
  gathered?: number;
  /** 0..1: at the sharp moment the camera goes on swaying and the loose motes stay. */
  restLife?: number;
  /** 0..1: a project is open beside the picture: the world flattens, curves and moves aside. */
  open?: number;
  /** 1..0.3: a slow machine draws fewer particles. */
  share?: number;
}

export interface FlightInput {
  first: Prepared;
  second: Prepared | null;
  push: ImageValue | null;
  /** Drawn first, under everything. */
  behind?: ImageValue | null;
  /** Width / height of the picture. */
  aspect: number;
}

/** An empty picture (and depth), for a moment at which nothing of the picture shows. */
export function drawNothing(gpu: NodeGpu, size: { width: number; height: number; unit: number }, wantDepth: boolean): { image: ImageValue; depth: ImageValue | null } {
  const image = gpu.alloc(size.width, size.height, size.unit);
  const depth = wantDepth ? gpu.alloc(Math.max(1, size.width >> 1), Math.max(1, size.height >> 1), size.unit / 2, 'rgba8unorm') : null;
  const frame = new Frame(gpu);
  frame.pass(image, []);
  if (depth) frame.pass(depth, []);
  frame.submit();
  return { image, depth };
}

export function drawFlight(gpu: NodeGpu, size: { width: number; height: number; unit: number }, input: FlightInput, s: FlightSettings, wantDepth: boolean): { image: ImageValue; depth: ImageValue | null } {
  const W = size.width;
  const H = size.height;
  const A = W / H;
  const p = s.progress;
  const m = moment(p, s.times);
  const image = gpu.alloc(W, H, size.unit);
  // the depth picture only says where smoke goes behind what: half the size is plenty, and a quarter of the work (a live page: a quarter)
  const live = livePage(gpu.device);
  const down = live ? 4 : 2;
  const depthImage = wantDepth ? gpu.alloc(Math.max(1, Math.floor(W / down)), Math.max(1, Math.floor(H / down)), size.unit / down, 'rgba8unorm') : null;
  const frame = new Frame(gpu);
  const main = p >= 0;
  const framing = frameOf(input.aspect, A, s.focus, s.whole);
  const phase = s.phase * Math.PI * 2;
  const resting = m.still * (1 - clamp01(s.restLife ?? 0));
  const sway = s.sway * (1 - resting);
  const open = clamp01(s.open ?? 0);
  const tall = A < 0.85;
  const held = 1 - open * 0.6;
  const lx = (Math.sin(phase) * 0.35 * sway + s.lookX) * held;
  const ly = (Math.cos(phase) * 0.3 * sway + s.lookY) * held;
  const roll = (m.roll + Math.sin(phase + s.point[0] * 9) * 0.022 * sway) * (1 - open);
  const real = m.real * (1 - open);
  const cut = m.cut * (1 - clamp01(open * 2));
  const breaths = Math.max(1, Math.round((1.1 * s.loopSeconds) / (Math.PI * 2)));
  const moonL = Math.sin(phase);
  const moon = [0.55 + moonL * 0.25, 0.55, 0.62];
  const k = 1 / Math.hypot(...moon);
  const { fu, hx, hy, ox, oy } = framing;
  // only spend particles on the part of the picture the screen can see
  const half = TANH * A;
  const u0 = clamp01(fu + (-half * 1.25 - ox) / (2 * hx));
  const u1 = clamp01(fu + (half * 1.25 - ox) / (2 * hx));
  const light = s.light || W * H < 500_000;
  // a live page draws the picture that waits behind with fewer of both (as soon as it is the main one it has them all)
  const gathering = mix(0.55, 1, smooth(-0.3, 0, p));
  const slow = Math.min(1, Math.max(0.3, s.share ?? 1));
  const discShare = (live ? (main ? 1 : 0.6) : gathering) * slow;
  const dustShare = (live ? (main ? 1 : 0.5) : gathering) * slow;
  const phoneLive = live && s.light;
  const scale = H / 900;
  const melt = s.melt ?? m.melt;
  const second = input.second && melt > 0 ? input.second : null;
  const pic = input.first.color;
  const lodOffset = Math.max(0, Math.log2(pic.width / 1024));

  const nx = light ? 200 : 384;
  const ny = light ? 130 : 216;
  const grid = gridIndex(gpu, nx, ny);
  const backGrid = gridIndex(gpu, 128, 72);
  const textures: Tex[] = [
    input.first.depth,
    (second ?? input.first).depth,
    noiseTexture(gpu),
    pic,
    (second ?? input.first).color,
    input.first.bg,
    (input.push?.texture ?? pic) as Tex,
    puffTexture(gpu),
    input.first.tint,
    input.first.near,
  ];
  // a push map with no wake in it pushes nothing: it is not read
  const wake = input.push ? wakeOf(input.push) : 0;
  const pushed = input.push && wake > 0;
  const uni = (o: { back?: number; alpha?: number; px?: number; count?: number; line?: number; loose?: boolean; gx: number; gy: number }) =>
    new Float32Array([
      hx, hy, ox, oy,
      m.camZ, m.through, m.toPoint, roll,
      lx, ly, fu, cut,
      TANH * A, TANH, W, H,
      open > 0.5 ? 1 : m.form * (s.gathered ?? 1), mix(m.colorR, 4, open), m.tear * (1 - open), o.alpha ?? mix(m.alpha, 1, open),
      real, second ? melt : 0, resting, input.aspect,
      phase, breaths, s.softEdge, o.back ?? 0,
      o.px ?? 0, o.count ?? 0, s.cloud, s.dust,
      s.point[0], s.point[1], s.relief, pushed ? 1 : 0,
      moon[0] * k, moon[1] * k, moon[2] * k, main ? 1 : 0,
      u0, u1 - u0, o.line ?? 0, o.gx,
      o.gy, scale, lodOffset, o.loose ? 1 : 0,
      open, Math.min(1.1, open) * (tall ? 0.55 : 0.9), tall ? 0 : -0.5 * open, tall ? 0.5 * open : 0,
      resting, 0, 0, 0,
    ]);

  const spec = { textures: textures.length, format: image.texture.format, depth: { write: true }, blend: true };
  const meshPipe = pipe(gpu, { key: 'flight mesh', code: MESH, vs: 'vs', fs: 'fs', ...spec });
  const discPipe = pipe(gpu, { key: 'flight disc', code: DISC, vs: 'vs', fs: 'fs', ...spec, depth: { write: false } });
  const dustSpec = { ...spec, textures: textures.length + 1, depth: { write: false } };
  const dustPipe = pipe(gpu, { key: 'flight dust', code: DUST, vs: 'vs', fs: 'fs', ...dustSpec });
  const linePipe = pipe(gpu, { key: 'flight streaks', code: DUST, vs: 'vs', fs: 'fs', ...dustSpec, topology: 'line-list' });
  const zbuf = depthBuffer(gpu, W, H);

  // the far layer first; while the picture is still a grey ghost only the figure stands in the fog
  const behind = smooth(0.06, 0.2, p) * (1 - open) + (p > 0.06 ? open : 0);
  // whole-screen copies share the particles' pass: the picture given as Behind, and on a live page the far layer
  const under = (key: string, texture: Tex, blend: boolean): Draw => ({
    pipe: pipe(gpu, { key, code: UNDER, vs: 'vs', fs: 'fs', textures: 1, format: image.texture.format, depth: { write: false }, blend }),
    uniforms: new Float32Array([1 / W, 1 / H, 0, 0]),
    textures: [texture],
    verts: 3,
  });
  const first: Draw[] = input.behind && !isBlank(input.behind) ? [under('flight behind', input.behind.texture, false)] : [];
  // on a live page the far layer (soft colours, seen through gaps only) is drawn at half size and laid in first
  let far: ImageValue | null = null;
  let zFar: Tex | null = null;
  let started = false;
  if (behind > 0.01) {
    const draw: Draw = { pipe: meshPipe, uniforms: uni({ back: 1, alpha: mix(m.alpha, 1, open) * behind, gx: 128, gy: 72 }), textures, verts: backGrid.count, index: backGrid.buffer };
    if (live) {
      far = gpu.alloc(Math.max(1, W >> 1), Math.max(1, H >> 1), size.unit / 2);
      zFar = depthBuffer(gpu, far.width, far.height);
      frame.pass(far, [draw], { depth: zFar });
      first.push(under('flight far', far.texture, true));
    } else {
      frame.pass(image, [...first, draw], { depth: zbuf });
      first.length = 0;
      started = true;
    }
  }
  // a new depth buffer: the far layer only ever shows through gaps, it can never stand in front of the picture
  const draws: Draw[] = [...first, { pipe: meshPipe, uniforms: uni({ gx: nx, gy: ny }), textures, verts: grid.count, index: grid.buffer }];

  const maxDiscs = light ? 13000 : live ? 22000 : 34000;
  const discs = Math.floor(maxDiscs * discShare);
  // At the sharp moment no disc can be seen: the picture is solid, nothing tears, pushes or has been pulled apart. (Seen at most
  // as far as the camera has moved: the biggest a depth step could open, the same sum as gapAt.)
  const moved = Math.hypot(lx * 0.085, ly * 0.06) + Math.max(0, -m.camZ) * Math.hypot(2 * hx * Math.max(fu, 1 - fu) + Math.abs(ox), hy + Math.abs(oy)) + 2 * Math.hypot(lx * 0.05, ly * 0.035);
  const gaps = cut > 0 && (m.toPoint > 0.001 || moved * s.relief * (1 / 1.55 - 1 / 5.6) > 0.7 * 0.018 * hx);
  const discsSeen = open <= 0.97 && !(real >= 1 && m.tear <= 0 && m.still > 0.375 && wake <= 0.1 && !gaps);
  const area = (((u1 - u0) * hx) / half) * W * (hy / TANH) * H;
  // the puffs are soft and lie over each other many times: a phone's live page draws them at half size, behind the surface's depth
  let puffs: ImageValue | null = null;
  let zPuffs: Tex | null = null;
  if (s.cloud > 0.01 && discsSeen) {
    const puff: Draw = { pipe: discPipe, uniforms: uni({ px: Math.sqrt(area / Math.max(1, discs)) * 2.1, count: discs, alpha: m.alpha * (1 - open), gx: nx, gy: ny }), textures, verts: 3, instances: discs };
    if (live && s.light) {
      puffs = gpu.alloc(Math.max(1, W >> 1), Math.max(1, H >> 1), size.unit / 2);
      zPuffs = depthBuffer(gpu, puffs.width, puffs.height);
      const surface = pipe(gpu, { key: 'flight surface', code: MESH, vs: 'vs', fs: 'fsNone', ...spec });
      frame.pass(puffs, [{ pipe: surface, uniforms: uni({ gx: 128, gy: 72 }), textures, verts: backGrid.count, index: backGrid.buffer }, puff], { depth: zPuffs });
      draws.push(under('flight puffs', puffs.texture, true));
    } else draws.push(puff);
  }
  const columns = Math.min(light ? (live ? 225 : 250) : live ? 400 : 560, Math.max(64, Math.round(W * 0.39)));
  const all = columns * Math.round(columns * 0.643);
  const amount = Math.min(2, Math.max(0, s.dust));
  const count = open > 0.97 ? 0 : Math.floor(all * dustShare * amount);
  // around the sharp moment only the loose motes can be seen, and once the picture stands still not even those
  const least = smooth(0, 1, clamp01(m.form * (s.gathered ?? 1) * 1.75 - 0.8));
  const quiet = m.tear <= 0 && open <= 0 && wake < 0.01 && (1 - least) * 0.55 + (1 - real) * 0.41 < 0.012;
  if (count > 0 && !(quiet && resting >= 1)) {
    const spacing = (((u1 - u0) * hx) / half) * W;
    // a phone's live page: a particle covers as much as 250 columns at 1.75 times their spacing, whatever the count
    const px = phoneLive ? ((spacing / 250) * 1.75 * Math.sqrt(2 / Math.max(1, s.dust))) / Math.sqrt(slow) : ((spacing / columns) * 1.75) / Math.sqrt(Math.max(1, s.dust)) / Math.sqrt(slow);
    const table = looseTable(gpu, MOST_DUST);
    const withList = [...textures, table.texture];
    let instances = count;
    if (quiet) {
      let lo = 0;
      let hi = table.list.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (table.list[mid] < count) lo = mid + 1;
        else hi = mid;
      }
      instances = lo;
    }
    const alpha = m.alpha * (1 - open);
    if (instances > 0) draws.push({ pipe: dustPipe, uniforms: uni({ px, count, alpha, loose: quiet, gx: nx, gy: ny }), textures: withList, verts: 3, instances });
    if (m.tear * (1 - open) > 0.01) draws.push({ pipe: linePipe, uniforms: uni({ px, count: count >> 2, alpha, line: 1, gx: nx, gy: ny }), textures: withList, verts: 2, instances: count >> 2 });
  }
  frame.pass(image, draws, { depth: zbuf, clear: !started });
  if (depthImage) {
    const depthPipe = pipe(gpu, { key: 'flight depth', code: MESH, vs: 'vs', fs: 'fsDepth', textures: textures.length, format: depthImage.texture.format, depth: { write: true } });
    const zHalf = depthBuffer(gpu, depthImage.width, depthImage.height);
    frame.pass(depthImage, [{ pipe: depthPipe, uniforms: uni(live ? { gx: 128, gy: 72 } : { gx: nx, gy: ny }), textures, verts: (live ? backGrid : grid).count, index: (live ? backGrid : grid).buffer }], { depth: zHalf });
    frame.submit();
    gpu.releaseScratchTexture(zHalf);
  }
  frame.submit();
  gpu.releaseScratchTexture(zbuf);
  if (far) gpu.recycle(far);
  if (zFar) gpu.releaseScratchTexture(zFar);
  if (puffs) gpu.recycle(puffs);
  if (zPuffs) gpu.releaseScratchTexture(zPuffs);
  return { image, depth: depthImage };
}
