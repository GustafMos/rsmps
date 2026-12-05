/**
 * An object standing in water (3D Object when its Motion wire carries a Water, see MotionValue.water): the part under the surface looks
 * under water (tinted toward the water's colors, more so the deeper it is and the murkier the water), a foam line sits where the object
 * meets the surface, and a splash sends foam rings across the water around the spot where the object first touched it.
 * All of it is generated only when a Water is carried, so an ordinary object costs nothing extra. The surface height is `waveAt` of
 * lib/water.ts (the very same maths Physics floats things on).
 */
import type { UniformValue, WaterValue } from '../types';
import { WATER_WAVES_WGSL, waveUniforms } from './water';

/** How long the splash rings last (seconds). */
export const SPLASH_LIFE = 2.2;
/** How long droplets and bubbles can still be drawn (seconds). */
export const SPLASH_FX_LIFE = 4.0;
/** How long the droplets of the crown fly before they are gone (seconds). */
export const DROPLET_LIFE = 1.6;

/** The uniforms of the water code. `age`: seconds since the splash (null = none). */
export function waterObjectUniforms(w: WaterValue): Record<string, UniformValue> {
  const sp = w.splash;
  const live = sp && sp.t !== null && sp.t >= 0 && sp.t < SPLASH_FX_LIFE;
  return {
    ...waveUniforms(w.waves),
    phase: w.waves.speed > 0 ? w.phase : 0,
    wLvl: w.level,
    wFinite: w.endless ? 0 : 1,
    wHalf: w.half,
    wCenter: [w.center[0], w.center[1]],
    wDeep: [...w.deep],
    wShallow: [...w.shallow],
    wFoamC: [...w.foamColor],
    wClar: w.clarity,
    wFoam: w.foam,
    wSink: live && sp!.sinks ? 1 : 0,
    wSplash: live ? [sp!.at[0], sp!.at[1], sp!.t!, sp!.strength] : [0, 0, -1, 0],
  };
}

/** Needs RAY_WGSL's helpers, the `u` uniforms above and (for the rings) `frameUV`, `makeRay`, `trace` and `objFx` defined by the caller. */
export const WATER_OBJECT_WGSL = /* wgsl */ `
${WATER_WAVES_WGSL}
fn wOver(xz: vec2f) -> bool {
  if (u.wFinite < 0.5) { return true; }
  let q = abs(xz - u.wCenter);
  return max(q.x, q.y) < u.wHalf;
}
fn wSurf(xz: vec2f) -> f32 { return u.wLvl + waveAt(xz, 0.0).x; }

// the colour of a surface point of the object: under the surface it takes on the water's colours, and foam sits on the waterline
fn wTint(p: vec3f, c: vec3f) -> vec3f {
  if (!wOver(p.xz)) { return c; }
  let depth = wSurf(p.xz) - p.y;
  let clarLen = 0.25 + u.wClar * u.wClar * 3.0;
  let under = smoothstep(-0.015, 0.02, depth);
  let far = 1.0 - exp(-max(depth, 0.0) / clarLen);
  let tint = mix(u.wShallow, u.wDeep, far);
  let k = under * clamp(0.42 + 0.5 * far + 0.25 * (1.0 - u.wClar), 0.0, 0.96);
  var col = mix(mix(c, c * vec3f(0.78, 0.9, 1.0) * 0.75, under), tint, k);
  // foam line: a band either side of the waterline, broken up so it reads as foam and not a stripe
  let w = 0.05 + 0.03 * clamp(u.objScale, 0.3, 2.0);
  let band = exp(-pow(depth / w, 2.0));
  let nz = 0.5 + 0.5 * sin(p.x * 31.0 + sin(p.z * 23.0 + u.phase * TAU) * 2.0) * sin(p.z * 27.0 - p.x * 11.0 + 1.3);
  let amt = clamp(max(u.wFoam, 0.6), 0.0, 1.0);
  let f = clamp(band * (0.45 + 0.55 * nz) * (0.6 + 0.6 * amt), 0.0, 0.92);
  return mix(col, u.wFoamC, f);
}

// splash rings: foam rings spreading over the water around the spot where the object first touched it
var<private> gRingT: f32;
fn ringAt(ro: vec3f, rd: vec3f) -> vec4f {
  gRingT = 1e9;
  let age = u.wSplash.z;
  if (age < 0.0 || rd.y >= -1e-4) { return vec4f(0.0); }
  let str = u.wSplash.w;
  let c = u.wSplash.xy;
  let sp = 1.5 + 1.5 * str;
  let reach = 0.8 + sp * age + 0.6;
  var tp = (u.wLvl - ro.y) / rd.y;
  if (tp <= 0.0) { return vec4f(0.0); }
  var P = ro + rd * tp;
  // the surface is not flat: take the height at the hit and aim again (twice)
  for (var i = 0; i < 2; i++) {
    tp = (wSurf(P.xz) - ro.y) / rd.y;
    P = ro + rd * tp;
  }
  let d = length(P.xz - c);
  if (d > reach + 1.0 || !wOver(P.xz)) { return vec4f(0.0); }
  gRingT = tp;
  let life = ${SPLASH_LIFE.toFixed(1)};
  let env = pow(clamp(1.0 - age / life, 0.0, 1.0), 1.4) * (0.45 + 0.55 * str);
  var ring = 0.0;
  for (var k = 0; k < 3; k++) {
    let rk = 0.22 + sp * age - f32(k) * (0.38 + 0.2 * str);
    let wd = 0.06 + 0.05 * age + 0.02 * f32(k);
    let amp = 1.0 - 0.28 * f32(k);
    ring = max(ring, exp(-pow((d - rk) / wd, 2.0)) * amp * smoothstep(0.1, 0.35, rk) / (1.0 + 0.25 * rk));
  }
  // the first moment: a burst of foam where it hit
  let br = 0.45 + 0.6 * str;
  let nz = 0.55 + 0.45 * hash21(floor(P.xz * 22.0 + floor(age * 12.0)));
  let burst = (1.0 - smoothstep(0.0, 0.9, age)) * (1.0 - smoothstep(br * 0.4, br, d)) * (0.55 + 0.45 * nz);
  let a = clamp(max(ring * 1.2, burst) * (env * 1.6 + 0.5 * burst), 0.0, 0.92);
  return vec4f(mix(u.wFoamC, u.wShallow, 0.18), a);
}

// a crown of droplets thrown up and out that fall back: each flies on its own arc, a pure function of the age, strength and spot
var<private> gDropT: f32;
fn dropAt(ro: vec3f, rd: vec3f) -> vec4f {
  gDropT = 1e9;
  let age = u.wSplash.z;
  if (age < 0.0 || age > ${DROPLET_LIFE.toFixed(1)}) { return vec4f(0.0); }
  let str = u.wSplash.w;
  let c = u.wSplash.xy;
  let s = clamp(u.objScale, 0.25, 3.0);
  var best = 1e9;
  var col = vec4f(0.0);
  for (var j = 0; j < 18; j++) {
    let fj = f32(j);
    let h1 = hash21(vec2f(fj, 1.7));
    let h2 = hash21(vec2f(fj, 5.3));
    let h3 = hash21(vec2f(fj, 9.1));
    let ang = TAU * (fj + h1 * 0.8) / 18.0;
    let hv = (0.3 + 1.0 * h2) * (0.5 + 0.9 * str) * (0.5 + s);
    let vy = (1.9 + 2.3 * h3) * (0.45 + 0.75 * str) * (0.6 + 0.6 * s);
    let ring = 0.95 * s;
    let xz = c + vec2f(cos(ang), sin(ang)) * (ring + hv * age);
    let y = wSurf(xz) + 0.05 + vy * age - 4.9 * age * age;
    if (y < wSurf(xz) + 0.01 && age > 0.12) { continue; }
    let r = (0.02 + 0.026 * h1) * (0.6 + 0.6 * str) * (0.5 + s);
    let p = vec3f(xz.x, y, xz.y);
    let oc = ro - p;
    let b = dot(oc, rd);
    let d2 = b * b - (dot(oc, oc) - r * r);
    if (d2 <= 0.0) { continue; }
    let t = -b - sqrt(d2);
    if (t <= 0.0 || t >= best) { continue; }
    best = t;
    let n = normalize(ro + rd * t - p);
    let lit = 0.88 + 0.12 * dot(n, normalize(vec3f(0.4, 0.8, 0.3)));
    let rim = pow(1.0 - abs(dot(n, rd)), 2.0);
    let glint = pow(max(dot(n, normalize(vec3f(0.4, 0.8, 0.3))), 0.0), 16.0);
    let base = mix(vec3f(1.0), u.wShallow, 0.3 + 0.3 * (1.0 - rim));
    col = vec4f(min(base * lit + vec3f(glint), vec3f(1.0)), (0.7 + 0.25 * rim) * (1.0 - smoothstep(1.1, ${DROPLET_LIFE.toFixed(1)}, age)));
  }
  if (best < 1e8) { gDropT = best; }
  return col;
}

// bubbles of a sinking object: small rings of light rising from it to the surface, for a few seconds after it went in
var<private> gBubT: f32;
fn bubbleAt(ro: vec3f, rd: vec3f) -> vec4f {
  gBubT = 1e9;
  let age = u.wSplash.z;
  if (u.wSink < 0.5 || age < 0.0 || age > ${SPLASH_FX_LIFE.toFixed(1)}) { return vec4f(0.0); }
  let s = clamp(u.objScale, 0.25, 3.0);
  let top = wSurf(u.objPos.xz);
  let low = u.objPos.y;
  if (low >= top - 0.05) { return vec4f(0.0); }
  var best = 1e9;
  var col = vec4f(0.0);
  for (var j = 0; j < 14; j++) {
    let fj = f32(j);
    let h1 = hash21(vec2f(fj, 2.9));
    let h2 = hash21(vec2f(fj, 7.7));
    let h3 = hash21(vec2f(fj, 3.3));
    let cyc = fract(age * (0.35 + 0.3 * h2) + h1);
    let y = mix(low + 0.9 * s, top, cyc);
    let w = 0.8 * s * (0.3 + h3);
    let xz = u.objPos.xz + vec2f(cos(fj * 2.4 + cyc * 5.0 * h3), sin(fj * 1.7 + cyc * 4.0)) * w;
    let r = (0.03 + 0.04 * h3) * (0.5 + s);
    let p = vec3f(xz.x, y, xz.y);
    let oc = ro - p;
    let b = dot(oc, rd);
    let d2 = b * b - (dot(oc, oc) - r * r);
    if (d2 <= 0.0) { continue; }
    let t = -b - sqrt(d2);
    if (t <= 0.0 || t >= best) { continue; }
    best = t;
    let n = normalize(ro + rd * t - p);
    let rim = pow(1.0 - abs(dot(n, rd)), 1.5);
    let glint = pow(max(dot(n, normalize(vec3f(0.4, 0.8, 0.3))), 0.0), 12.0);
    let fade = (1.0 - smoothstep(3.0, ${SPLASH_FX_LIFE.toFixed(1)}, age)) * smoothstep(0.0, 0.1, cyc) * (1.0 - smoothstep(0.9, 1.0, cyc));
    col = vec4f(mix(u.wShallow, vec3f(1.0), 0.5 + 0.5 * glint), clamp(0.25 + 0.55 * rim + glint, 0.0, 0.85) * fade);
  }
  if (best < 1e8) { gBubT = best; }
  return col;
}

fn lay(base: vec4f, l: vec4f, tl: f32, to: f32) -> vec4f {
  if (l.a <= 0.002) { return base; }
  let lp = vec4f(l.rgb * l.a, l.a);
  if (to < 0.0 || tl < to) { return lp + base * (1.0 - l.a); }
  return base + lp * (1.0 - base.a);
}

// the object's own picture with the rings, droplets and bubbles laid over the water around it
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let o = objFx(uv, px);
  if (u.wSplash.z < 0.0) { return o; }
  let f = frameUV(px);
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  if (!makeRay(f.xy, f.zw, &ro, &rd)) { return o; }
  let to = trace(ro, rd);
  var out = o;
  let r = ringAt(ro, rd);
  out = lay(out, r, gRingT, to);
  let dr = dropAt(ro, rd);
  out = lay(out, dr, gDropT, to);
  let bu = bubbleAt(ro, rd);
  out = lay(out, bu, gBubT, to);
  return out;
}
`;
