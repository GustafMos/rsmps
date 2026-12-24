/**
 * Rain's water on things, on the graphics card: a deferred pass over the finished scene picture. Each pixel's surface point comes from the
 * scene's distance picture; the drops near it add a smooth field (pass 1, one quad a drop), and where the sum passes a threshold a low
 * water dome is shaded there (pass 2). So water lies ON what was drawn, merges like water, and cannot hang in the air.
 */
import { cameraUniforms, FRAME_WGSL, RAY_WGSL } from '../gen-3d';
import type { LightSpec } from '../lights';
import { cameraBasis } from '../gen-camera';
import type { CameraValue, ImageValue, NodeGpu, SkyValue, UniformValue } from '../../types';
import { FRAME_WGSL_STRUCT, PROJECT_WGSL, frameData } from './render';
import type { RainWet } from './wet';

/* ---- the numbers to tune ------------------------------------------------------------------------------------------------------- */

/** A drop's field reaches this many radii. */
const FIELD_REACH = 1.35;
/** Outlines bent by noise: how far (radii) and how fine. */
const BEND = 0.22;
const BEND_FREQ = 0.9;
/** How much a drop's distance along the surface normal counts (less than 1: forgives a surface point a little off the measured one). */
const NORMAL_SQUASH = 0.6;
/** On steep faces: the tail upward is longer than the belly below. */
const TAIL = 0.35;
const BELLY = 0.1;
/** Smallest drop drawn (pixels): smaller ones fade. */
const MIN_PX = 1.2;
/** A drop facing away from the eye by more than this is not drawn. */
const BACK_CULL = -0.1;
/** The thin body a trail has, against a drop's. */
const TRAIL_BODY = 0.35;
/** The field level that is water's edge. */
const THRESHOLD = 0.22;
/** Dome height against the radius, the steepest slope. */
const HEIGHT = 0.55;
const MAX_SLOPE = 1.7;
/** Lens: how far behind is taken from, against the dome height. */
const LENS = 0.6;
/** Wet surface under water, and under the thin film of a trail. */
const WET_DARK = 0.85;
const FILM_DARK = 0.15;
const FILM_SHINE = 0.5;
/** Sun and lamp glint: sharpness and strength. */
const GLINT_POWER = 1500;
const GLINT = 3;
/** Light gathered on the far side from the light, the dark thin rim, the shadow beside a drop. */
const GATHER = 1.7;
const RIM = 0.35;
const SHADOW = 0.22;
const SHADOW_FROM = 0.03;
/** How bright the sky's reflection is below the horizon. */
const GROUND = 0.12;
/** The sky's bright spots in a reflection, against what a mirror would show: water on dark things is seen mostly by them. */
const SHINE = 1.6;
/** On clear glass a drop shows the surroundings upside down: how far its slope turns the view, and how much of that is seen. */
const TURN = 1.15;
const THROUGH = 0.36;
const MAX_LAMPS = 4;

/**
 * The scene's distance at a pixel. The distance picture is in half floats, a step of two thousandths at an arm's length: too coarse for a drop
 * on a round thing. The guide holds the same distance in two parts (and whether it is clear glass); it is used where both see the same thing.
 */
const FINE_DISTANCE_WGSL = /* wgsl */ `
fn fineDistance(px: vec2f) -> vec4f {
  let d = textureLoad(D, vec2i(px), 0);
  let g = textureLoad(G, vec2i(px), 0);
  if (g.a > 0.5 && abs(g.r + g.g - d.r) < 0.003 * d.r) { return vec4f(g.r + g.g, 1.0, g.b, d.a); }
  return vec4f(d.r, 0.0, 0.0, d.a);
}
`;

/* ---- pass 1 -------------------------------------------------------------------------------------------------------------------- */

const SPLAT_WGSL = /* wgsl */ `${FRAME_WGSL_STRUCT}
struct S { offset: vec3f, pad: f32 };
@group(0) @binding(1) var<storage, read> P: array<vec4f>;
@group(0) @binding(2) var<uniform> s: S;
@group(0) @binding(3) var D: texture_2d<f32>;
@group(0) @binding(4) var W: texture_2d<f32>;
@group(0) @binding(5) var G: texture_2d<f32>;
${RAY_WGSL}
${FRAME_WGSL}
${PROJECT_WGSL}
${FINE_DISTANCE_WGSL}
struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) @interpolate(flat) a: vec3f,
  @location(1) @interpolate(flat) b: vec3f,
  // drop: radius, area share, seed. trail: width, fade, 0
  @location(2) @interpolate(flat) k: vec3f,
};
struct FOut {
  @location(0) t0: vec4f,
  @location(1) t1: vec4f,
  @location(2) t2: vec4f,
};
fn distOf(p: vec3f) -> f32 {
  if (i32(u.proj) == 0) { return dot(p - u.camPos, u.camFwd); }
  return length(p - u.camPos);
}
fn quad(vi: u32) -> vec2f {
  var c = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  return c[vi];
}

@vertex
fn vsDrop(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  var o: VOut;
  o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
  let c = P[ii * 2u].xyz + s.offset;
  var r = P[ii * 2u].w;
  let n = P[ii * 2u + 1u].xyz;
  let toEye = select(normalize(u.camPos - c), -u.camFwd, i32(u.proj) == 0);
  if (dot(n, toEye) < ${BACK_CULL}) { return o; }
  let least = ${MIN_PX} * pixAt(distOf(c));
  var area = 1.0;
  if (r < least) {
    area = (r / least) * (r / least);
    r = least;
  }
  var ndc = vec2f(0.0);
  var rn = vec2f(0.0);
  if (!projectSphere(c, r * ${FIELD_REACH * 1.9}, &ndc, &rn)) { return o; }
  o.pos = vec4f(ndc + quad(vi) * (rn * 1.05 + vec2f(2.0) / u.size), 0.5, 1.0);
  o.a = c;
  o.b = n;
  o.k = vec3f(r, area, P[ii * 2u + 1u].w);
  return o;
}

@vertex
fn vsTrail(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  var o: VOut;
  o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
  let a = P[ii * 2u].xyz + s.offset;
  let b = P[ii * 2u + 1u].xyz + s.offset;
  let w = max(P[ii * 2u].w, ${MIN_PX * 0.7} * pixAt(distOf(a)));
  var na = vec2f(0.0);
  var nb = vec2f(0.0);
  var ra = vec2f(0.0);
  var rb = vec2f(0.0);
  if (!projectSphere(a, w * 1.4, &na, &ra) || !projectSphere(b, w * 1.4, &nb, &rb)) { return o; }
  let half = max(ra, rb) + vec2f(2.0) / u.size;
  let q = quad(vi);
  let pa = na * u.size * 0.5;
  let pb = nb * u.size * 0.5;
  var dir = vec2f(1.0, 0.0);
  if (length(pb - pa) > 1e-3) { dir = normalize(pb - pa); }
  if (length(pb - pa) > 0.5 * max(u.size.x, u.size.y)) { return o; }
  let h = half * u.size * 0.5;
  let wide = max(h.x, h.y);
  let p = select(pa - dir * wide, pb + dir * wide, q.x > 0.0) + vec2f(-dir.y, dir.x) * q.y * wide;
  o.pos = vec4f(p / (u.size * 0.5), 0.5, 1.0);
  o.a = a;
  o.b = b;
  o.k = vec3f(w, P[ii * 2u + 1u].w, 0.0);
  return o;
}

fn bend(q: vec3f) -> vec3f {
  return vec3f(sin(q.y * 2.3 + q.z * 1.7), sin(q.z * 2.1 + q.x * 1.9), sin(q.x * 2.4 + q.y * 1.6));
}

fn splat(in: VOut) -> FOut {
  let dp = fineDistance(in.pos.xy);
  if (dp.a < 0.5) { discard; }
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  if (!rayAt(in.pos.xy, &ro, &rd)) { discard; }
  let c = in.a;
  let n = in.b;
  let r = in.k.x;
  // the distance picture is in half floats: where it agrees with the drop's own tangent plane, take the plane (no steps)
  var t = dp.r;
  let face = dot(rd, n);
  if (dp.y < 0.5 && abs(face) > 0.2) {
    let plane = dot(c - ro, n) / face;
    let tol = 0.0012 * dp.r + 1e-4;
    t = mix(plane, dp.r, smoothstep(tol, 3.0 * tol, abs(plane - dp.r)));
  }
  var v = ro + rd * t - c;
  v += bend(v / r * ${BEND_FREQ} + vec3f(in.k.z)) * (${BEND} * r);
  v -= n * dot(v, n) * ${1 - NORMAL_SQUASH};
  // on steep faces a drop hangs: longer upward, heavier below
  let down = vec3f(0.0, -1.0, 0.0) + n * n.y;
  if (dot(down, down) > 1e-4) {
    let g = normalize(down);
    let along = dot(v, g);
    v -= g * along * select(${BELLY}, ${TAIL}, along < 0.0) * (1.0 - n.y * n.y);
  }
  let R = r * ${FIELD_REACH};
  let q2 = dot(v, v) / (R * R);
  if (q2 >= 1.0) { discard; }
  let f = (1.0 - q2) * (1.0 - q2) * in.k.y;
  let grad = -4.0 * (1.0 - q2) * v / (R * R) * in.k.y;
  var o: FOut;
  o.t0 = vec4f(f, f * r, 0.0, 0.0);
  o.t1 = vec4f(grad, f);
  o.t2 = vec4f(n * f, 0.0);
  return o;
}

@fragment
fn fsDrop(in: VOut) -> FOut { return splat(in); }

// the fine mist, wiped where running water or a big drop is
@fragment
fn fsFine(in: VOut) -> FOut {
  var o = splat(in);
  let big = textureLoad(W, vec2i(in.pos.xy), 0);
  let keep = (1.0 - smoothstep(0.15, 0.35, big.z)) * (1.0 - smoothstep(0.03, 0.18, big.x));
  o.t0 *= keep;
  o.t1 *= keep;
  o.t2 *= keep;
  return o;
}

@fragment
fn fsTrail(in: VOut) -> FOut {
  let dp = fineDistance(in.pos.xy);
  if (dp.a < 0.5) { discard; }
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  if (!rayAt(in.pos.xy, &ro, &rd)) { discard; }
  let P0 = ro + rd * dp.r;
  let w = in.k.x;
  let ab = in.b - in.a;
  let h = dot(P0 - in.a, ab) / max(dot(ab, ab), 1e-12);
  var v = P0 - (in.a + ab * clamp(h, 0.0, 1.0));
  // the distance picture is in half floats: its steps along the view are not the surface's
  let step = select(0.0015 * dp.r, 0.0, dp.y > 0.5);
  v -= rd * clamp(dot(v, rd), -step, step);
  v += bend(P0 / w * 0.7) * (0.25 * w);
  let q2 = dot(v, v) / (w * w);
  if (q2 >= 1.0) { discard; }
  // two stretches meet end to end: past its end each counts half, so a joint is no thicker than the rest
  let cap = select(1.0, 0.5, h <= 0.0 || h >= 1.0);
  let f = (1.0 - q2) * (1.0 - q2) * cap * in.k.y;
  let body = f * ${TRAIL_BODY};
  let grad = -4.0 * (1.0 - q2) * v / (w * w) * cap * in.k.y * ${TRAIL_BODY};
  var o: FOut;
  o.t0 = vec4f(body, body * w, f, 0.0);
  o.t1 = vec4f(grad, body);
  o.t2 = vec4f(0.0);
  return o;
}
`;

interface Pipes {
  drop: GPURenderPipeline;
  fine: GPURenderPipeline;
  trail: GPURenderPipeline;
  layout: GPUBindGroupLayout;
  fineLayout: GPUBindGroupLayout;
}
const pipes = new WeakMap<GPUDevice, Pipes>();

function getPipes(device: GPUDevice): Pipes {
  let p = pipes.get(device);
  if (p) return p;
  const module = device.createShaderModule({ label: 'rain wet', code: SPLAT_WGSL });
  const vf = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const base: GPUBindGroupLayoutEntry[] = [
    { binding: 0, visibility: vf, buffer: { type: 'uniform' } },
    { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
    { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
    { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
  ];
  const layout = device.createBindGroupLayout({ entries: base });
  const fineLayout = device.createBindGroupLayout({ entries: [...base, { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } }] });
  const add: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' };
  const target: GPUColorTargetState = { format: 'rgba16float', blend: { color: add, alpha: add } };
  const make = (vs: string, fs: string, l: GPUBindGroupLayout) =>
    device.createRenderPipeline({
      label: `rain wet ${fs}`,
      layout: device.createPipelineLayout({ bindGroupLayouts: [l] }),
      vertex: { module, entryPoint: vs },
      fragment: { module, entryPoint: fs, targets: [target, target, target] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
    });
  p = { layout, fineLayout, drop: make('vsDrop', 'fsDrop', layout), fine: make('vsDrop', 'fsFine', fineLayout), trail: make('vsTrail', 'fsTrail', layout) };
  pipes.set(device, p);
  return p;
}

/* ---- pass 2 -------------------------------------------------------------------------------------------------------------------- */

function shadeWgsl(sky: boolean): string {
  const lamps = Array.from({ length: MAX_LAMPS }, (_, i) => `if (u.lampCount > ${i}.5) { c += lampGlint(u.l${i}p, u.l${i}c, u.l${i}d, u.l${i}k, P, N, V, wide); }`).join('\n  ');
  return /* wgsl */ `
${RAY_WGSL}
${FRAME_WGSL}
${FINE_DISTANCE_WGSL}// the sky that way, as light; wide = the angle one pixel sees of it
fn around(d: vec3f, wide: f32) -> vec3f {
  ${
    sky
      ? `let r = vec3f(d.x * u.sCos - d.z * u.sSin, d.y, d.z * u.sCos + d.x * u.sSin);
  let suv = vec2f(atan2(r.x, r.z) / TAU + 0.5, 0.5 - asin(clamp(r.y, -1.0, 1.0)) / PI);
  let x = max(textureSampleLevel(env, smp, suv, clamp(log2(max(1.0, wide * f32(textureDimensions(env).x) / TAU)), min(1.0, u.sMax), u.sMax)).rgb * u.sStr, vec3f(0.0));
  let c = x;`
      : 'let c = mix(vec3f(0.5, 0.53, 0.58), vec3f(0.2, 0.3, 0.5), clamp(d.y, 0.0, 1.0));'
  }
  return c;
}
// as a reflection: below the horizon it stays dark, and what stands there is taken to look like the thing itself
fn skyAt(d: vec3f, wide: f32, near: vec3f) -> vec3f {
  let up = smoothstep(-0.15 - wide, 0.1 + wide, d.y);
  return around(d, wide) * mix(${GROUND}, 1.0, up) + near * (1.0 - up);
}
// a glint as wide as one pixel at least
fn glint(x: f32, wide: f32) -> f32 {
  let p = 1.0 / (1.0 / ${GLINT_POWER}.0 + 0.5 * wide * wide);
  return pow(max(x, 0.0), p) * ${GLINT}.0 * sqrt(p / ${GLINT_POWER}.0);
}
fn shown(x: vec3f) -> vec3f { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)); }
fn lampGlint(p: vec4f, col: vec4f, dir: vec4f, cone: vec2f, P: vec3f, N: vec3f, V: vec3f, wide: f32) -> vec3f {
  var L = -dir.xyz;
  var at = 1.0;
  if (p.w < 3.5) {
    let to = p.xyz - P;
    let d2 = dot(to, to);
    L = to * inverseSqrt(max(d2, 1e-6));
    let q = d2 / (col.w * col.w);
    let cut = clamp(1.0 - q * q, 0.0, 1.0);
    let soft = max(dir.w, 0.02);
    at = cut * cut / (d2 + soft * soft);
    if (p.w > 1.5 && p.w < 2.5) { at *= smoothstep(cone.y, max(cone.x, cone.y + 1e-4), dot(-L, dir.xyz)); }
  }
  let H = normalize(L + V);
  return col.rgb * at * step(0.0, dot(N, L)) * glint(dot(N, H), wide);
}
fn surface(px: vec2f, hit: ptr<function, bool>) -> vec3f {
  let q = clamp(px, vec2f(0.5), u.size - vec2f(0.5));
  let v = fineDistance(q);
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  *hit = rayAt(q, &ro, &rd) && v.a > 0.5;
  return ro + rd * v.r;
}
// the surface's own normal from the distance picture (a wide step: it is stored coarsely)
fn faceAt(px: vec2f, c: vec3f, rd: vec3f) -> vec3f {
  var h0 = false; var h1 = false; var h2 = false; var h3 = false;
  let r = surface(px + vec2f(4.0, 0.0), &h0);
  let l = surface(px - vec2f(4.0, 0.0), &h1);
  let b = surface(px + vec2f(0.0, 4.0), &h2);
  let t = surface(px - vec2f(0.0, 4.0), &h3);
  var dx = r - c;
  if (!h0 || (h1 && length(c - l) < length(dx))) { dx = c - l; }
  var dy = b - c;
  if (!h2 || (h3 && length(c - t) < length(dy))) { dy = c - t; }
  var n = cross(dy, dx);
  if (dot(n, n) < 1e-18) { return -rd; }
  n = normalize(n);
  if (dot(n, rd) > 0.0) { n = -n; }
  return n;
}
fn screenOf(v: vec3f) -> vec2f { return vec2f(dot(v, u.camRight), -dot(v, u.camUp)); }

// the picture at one place inside pixel px (at = px + a part of a pixel): colour (linear) and how much of it is lit water
fn waterAt(px: vec2f, at0: vec2f, bg: vec4f, dp: vec4f) -> vec4f {
  let fuv = at0 / u.size;
  let a0 = textureSampleLevel(A0, smp, fuv, 0.0);
  let b0 = textureSampleLevel(C0, smp, fuv, 0.0);
  let plain = vec4f(srgbToLinear(unpremul(bg).rgb), 0.0);
  let phi = a0.x + b0.x;
  let film = clamp(a0.z, 0.0, 1.0);
  if (phi < ${SHADOW_FROM} && film <= 0.001) { return plain; }
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  if (!rayAt(px, &ro, &rd)) { return plain; }
  let P = ro + rd * dp.r;
  let V = -rd;
  let pix = pixAt(dp.r);
  let r = (a0.y + b0.y) / max(phi, 1e-5);
  let grad = textureSampleLevel(A1, smp, fuv, 0.0).xyz + textureSampleLevel(C1, smp, fuv, 0.0).xyz;
  let ns = textureSampleLevel(A2, smp, fuv, 0.0).xyz + textureSampleLevel(C2, smp, fuv, 0.0).xyz;
  var n = ns;
  if (length(ns) < 0.05 || film > 0.05) {
    let face = faceAt(px, P, rd);
    n = ns + face * max(0.05, film);
  }
  n = normalize(n);
  let tang = grad - n * dot(grad, n);
  let gl = length(tang);
  let soft = clamp(gl * pix, 0.012, 0.12);
  let cover = smoothstep(${THRESHOLD} - soft, ${THRESHOLD} + soft, phi);
  let L = normalize(u.light);
  let across = L - n * dot(L, n);
  let away = -across / max(length(across), 1e-4);

  var back = plain.rgb;
  // the film a running drop leaves
  back *= 1.0 - ${FILM_DARK} * film;
  if (film > 0.001) {
    let Ff = 0.02 + 0.98 * pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 5.0);
    back += ${FILM_SHINE} * shown(Ff * ${SHINE} * skyAt(reflect(rd, n), 0.1, vec3f(0.0))) * film;
  }
  // a drop's shadow, beside it and away from the light
  if (phi > ${SHADOW_FROM} && gl > 1e-5) {
    let out_ = -tang / gl;
    back *= 1.0 - ${SHADOW} * smoothstep(${SHADOW_FROM}, ${THRESHOLD}, phi) * smoothstep(0.1, 0.8, dot(out_, away)) * (1.0 - cover);
  }
  var col = back;
  var lit = 0.0;
  if (cover > 0.0) {
    let v = max(0.02, (phi - ${THRESHOLD}) / ${1 - THRESHOLD});
    let w = v / (v + 0.5);
    let g = sqrt(w);
    let dg = 0.25 / (g * (v + 0.5) * (v + 0.5));
    var slope = tang * (${HEIGHT} * r * dg / ${1 - THRESHOLD});
    let steep = length(slope);
    if (steep > ${MAX_SLOPE}) { slope *= ${MAX_SLOPE} / steep; }
    let len = length(slope);
    let N = normalize(n - slope);
    let height = ${HEIGHT} * r * g;
    // how much the water's direction turns over one pixel: small drops shine softly instead of sparkling
    let wide = clamp(1.6 * pix / max(r, 1e-6), 0.004, 1.2);
    // a small lens: what is under it, taken a little to the side
    let s = screenOf(slope);
    var at = px + s / max(length(s), 1e-5) * min(1.0, len) * height * ${LENS} / pix;
    if (textureLoad(D, vec2i(clamp(at, vec2f(0.0), u.size - 1.0)), 0).a < 0.5) { at = px; }
    let under = textureSampleLevel(B, smp, at / u.size, 0.0);
    var base = srgbToLinear(unpremul(under).rgb) * ${WET_DARK};
    if (dp.z > 0.5) {
      let turned = shown(around(normalize(rd + slope * ${TURN}), max(wide, 0.06)));
      base = mix(base, turned, ${THROUGH});
    }
    let lean = -slope / max(len, 1e-5);
    base *= 1.0 + ${GATHER} * smoothstep(0.2, 0.9, dot(lean, away)) * min(1.0, len);
    base *= 1.0 - ${RIM} * smoothstep(1.0, ${MAX_SLOPE}, len);
    let F = 0.02 + 0.98 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
    var c = base * (1.0 - F) + shown(F * ${SHINE} * skyAt(reflect(rd, N), 2.0 * wide, base * 0.8));
    let H = normalize(L + V);
    c += vec3f(1.0, 0.96, 0.9) * step(0.0, dot(n, L)) * glint(dot(N, H), wide);
    ${lamps}
    col = mix(col, c, cover);
    lit = cover * clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0);
  }
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), lit);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let bg = textureLoad(B, vec2i(px), 0);
  let dp = fineDistance(px);
  if (dp.a < 0.5) { return bg; }
  let a = textureLoad(A0, vec2i(px), 0);
  if (a.x + textureLoad(C0, vec2i(px), 0).x + a.z < 0.004) { return bg; }
  // four places in the pixel: the fields are smooth, so the water's edges and glints come out smooth too
  let sum = waterAt(px, px + vec2f(-0.125, -0.375), bg, dp) + waterAt(px, px + vec2f(0.375, -0.125), bg, dp) + waterAt(px, px + vec2f(0.125, 0.375), bg, dp) + waterAt(px, px + vec2f(-0.375, 0.125), bg, dp);
  let alpha = max(bg.a, 0.25 * sum.a);
  return vec4f(linearToSrgb(0.25 * sum.rgb) * alpha, alpha);
}`;
}

/* ---- the pass ------------------------------------------------------------------------------------------------------------------ */

export interface WetDraw {
  image: ImageValue;
  /** The scene's distance picture (rgba16float, r = distance, a = 1 on a hit). */
  depth: ImageValue;
  /** The same distance finer (rgba16float: coarse part, the rest, 1 on clear glass, 1 on a hit); without it small drops are a little grainy and glass is not known. */
  guide?: ImageValue | null;
  camera: CameraValue;
  size: { width: number; height: number; unit: number };
  sky?: SkyValue | null;
  /** Sun direction (world, unit). */
  light: [number, number, number];
  /** Wired lamps, strongest first; the first MAX_LAMPS glint in the water. */
  lamps?: readonly LightSpec[];
  wet: Pick<RainWet, 'drops' | 'trails'>;
  fine: Float32Array;
  /** Where the liquid stands. */
  offset?: [number, number, number];
}

/** `image` with the water on things, as a new picture (`image` is left as it is); `image` itself when there is none. */
export function drawWet(gpu: NodeGpu, o: WetDraw): ImageValue {
  const sets = [
    { data: o.wet.drops, name: 'drop' as const },
    { data: o.wet.trails, name: 'trail' as const },
    { data: o.fine, name: 'fine' as const },
  ];
  const device = gpu.device;
  // the first time also with nothing to draw: its shaders are then ready before the first drop lands, in the middle of playing
  if (pipes.has(device) && !sets.some((s) => s.data.length >= 8)) return o.image;
  const { width: W, height: H, unit } = o.size;
  const p = getPipes(device);
  // (a distance picture read as a guide never agrees with itself: twice the distance)
  const guide = o.guide ?? o.depth;
  const big = [0, 1, 2].map(() => gpu.alloc(W, H, unit, 'rgba16float'));
  const mist = [0, 1, 2].map(() => gpu.alloc(W, H, unit, 'rgba16float'));
  const temp: GPUBuffer[] = [];
  const buffer = (data: Float32Array, usage: number): GPUBuffer => {
    const b = gpu.scratch(data.byteLength, usage, 'rain wet');
    device.queue.writeBuffer(b, 0, data as BufferSource);
    temp.push(b);
    return b;
  };
  const frame = buffer(frameData(o.camera, W, H), GPUBufferUsage.UNIFORM);
  const settings = buffer(new Float32Array([...(o.offset ?? [0, 0, 0]), 0]), GPUBufferUsage.UNIFORM);
  const enc = device.createCommandEncoder({ label: 'rain wet' });
  const passOf = (targets: ImageValue[]) => enc.beginRenderPass({ colorAttachments: targets.map((t) => ({ view: gpu.view(t.texture), loadOp: 'clear' as const, storeOp: 'store' as const, clearValue: [0, 0, 0, 0] })) });
  const draw = (pass: GPURenderPassEncoder, set: (typeof sets)[number]) => {
    const n = Math.floor(set.data.length / 8);
    if (!n) return;
    const entries: GPUBindGroupEntry[] = [
      { binding: 0, resource: { buffer: frame } },
      { binding: 1, resource: { buffer: buffer(set.data, GPUBufferUsage.STORAGE), size: n * 32 } },
      { binding: 2, resource: { buffer: settings, size: 16 } },
      { binding: 3, resource: gpu.view(o.depth.texture) },
      { binding: 5, resource: gpu.view(guide.texture) },
    ];
    if (set.name === 'fine') entries.push({ binding: 4, resource: gpu.view(big[0].texture) });
    pass.setPipeline(p[set.name]);
    pass.setBindGroup(0, device.createBindGroup({ layout: set.name === 'fine' ? p.fineLayout : p.layout, entries }));
    pass.draw(6, n);
  };
  const first = passOf(big);
  draw(first, sets[0]);
  draw(first, sets[1]);
  first.end();
  const second = passOf(mist);
  draw(second, sets[2]);
  second.end();
  device.queue.submit([enc.finish()]);
  for (const b of temp) gpu.releaseScratch(b);

  const sky = o.sky ?? null;
  const lamps = (o.lamps ?? []).slice(0, MAX_LAMPS);
  const lampU: Record<string, UniformValue> = { lampCount: lamps.length };
  const kinds = { point: 1, spot: 2, area: 3, sun: 4 } as const;
  for (let i = 0; i < MAX_LAMPS; i++) {
    const l = lamps[i];
    lampU[`l${i}p`] = l ? [...l.pos, kinds[l.kind]] : [0, 0, 0, 0];
    lampU[`l${i}c`] = l ? [...l.color, l.reach] : [0, 0, 0, 1];
    lampU[`l${i}d`] = l ? [...l.dir, l.size] : [0, -1, 0, 0];
    lampU[`l${i}k`] = l ? [l.coneCos[0], l.coneCos[1]] : [0, 0];
  }
  const textures: Record<string, ImageValue> = { G: guide, B: o.image, D: o.depth, A0: big[0], A1: big[1], A2: big[2], C0: mist[0], C1: mist[1], C2: mist[2] };
  if (sky) textures.env = { texture: sky.texture } as ImageValue;
  const out = gpu.pass({
    label: 'rain wet shade',
    size: o.size,
    format: o.image.texture.format as 'rgba8unorm',
    textures,
    uniforms: { ...cameraUniforms(o.camera, W, H), light: o.light, ...lampU, ...(sky ? { sStr: sky.strength, sCos: Math.cos(sky.turn), sSin: Math.sin(sky.turn), sMax: Math.max(0, sky.mips - 1) } : {}) },
    wgsl: shadeWgsl(!!sky),
  });
  for (const t of [...big, ...mist]) gpu.recycle(t);
  return out;
}
