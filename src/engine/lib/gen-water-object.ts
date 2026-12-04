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

/** The uniforms of the water code. `age`: seconds since the splash (null = none). */
export function waterObjectUniforms(w: WaterValue): Record<string, UniformValue> {
  const sp = w.splash;
  const live = sp && sp.t !== null && sp.t >= 0 && sp.t < SPLASH_LIFE;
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
  let br = 0.35 + 0.5 * str;
  let nz = 0.55 + 0.45 * hash21(floor(P.xz * 22.0 + floor(age * 12.0)));
  let burst = (1.0 - smoothstep(0.0, 0.55, age)) * (1.0 - smoothstep(br * 0.4, br, d)) * nz;
  let a = clamp(max(ring * 1.2, burst) * (env * 1.6 + 0.15 * burst), 0.0, 0.92);
  return vec4f(mix(u.wFoamC, u.wShallow, 0.18), a);
}

// the object's own picture with the rings laid over the water around it
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let o = objFx(uv, px);
  if (u.wSplash.z < 0.0) { return o; }
  let f = frameUV(px);
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  if (!makeRay(f.xy, f.zw, &ro, &rd)) { return o; }
  let r = ringAt(ro, rd);
  if (r.a <= 0.002) { return o; }
  let to = trace(ro, rd);
  let rp = vec4f(r.rgb * r.a, r.a);
  if (to < 0.0 || gRingT < to) { return rp + o * (1.0 - r.a); }
  return o + rp * (1.0 - o.a);
}
`;
