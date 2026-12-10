import { cameraUniforms, FRAME_WGSL, RAY_WGSL } from './gen-3d';
import type { CameraValue, ImageValue, NodeGpu } from '../types';

/**
 * Fog (the Fog node): looks, uniforms and the WGSL of a real-time volumetric fog. No simulation state: the picture is a pure
 * function of the time, so it scrubs freely and loops. Units: scene units, y up, the floor at y = -1 (where a default 3D Object stands).
 */

export type Rgb = [number, number, number];
export interface FogLook {
  name: string;
  /** Fog colour (sRGB 0..1). */
  color: Rgb;
  /** How thick the fog is, at Density 1. */
  density: number;
  /** How high above the floor it reaches (scene units) at Height 1. */
  height: number;
  /** Roughly how far (scene units) until things are lost in it at Distance 1. */
  distance: number;
  /** 0..1: how patchy (clumps and gaps). */
  patchiness: number;
  /** 0..1: fine detail in the patches. */
  detail: number;
  /** 0..2: light shafts and glow toward the light. */
  shafts: number;
}

export const FOG_LOOKS: Record<string, FogLook> = {
  morning: { name: 'Morning mist', color: [0.86, 0.89, 0.94], density: 1.1, height: 1.2, distance: 14, patchiness: 0.6, detail: 0.5, shafts: 0.6 },
  thick: { name: 'Thick fog', color: [0.78, 0.8, 0.83], density: 1.5, height: 5, distance: 7, patchiness: 0.35, detail: 0.3, shafts: 0.3 },
  ground: { name: 'Ground mist', color: [0.9, 0.92, 0.95], density: 1.7, height: 0.5, distance: 12, patchiness: 0.8, detail: 0.6, shafts: 0.2 },
  haze: { name: 'Haze', color: [0.84, 0.82, 0.78], density: 0.5, height: 25, distance: 40, patchiness: 0.2, detail: 0.2, shafts: 1 },
  spooky: { name: 'Spooky', color: [0.42, 0.6, 0.56], density: 1.5, height: 1.8, distance: 9, patchiness: 0.9, detail: 0.7, shafts: 0.15 },
};
export const FOG_CUSTOM_BASE = FOG_LOOKS.morning;
export const FOG_STEPS = { phone: 16, normal: 28, high: 56 } as const;
export type FogQuality = keyof typeof FOG_STEPS;

/** Direction toward the light for an azimuth / elevation in degrees (the same convention as 3D Object's light). */
export function lightVector(azimuthDeg: number, elevationDeg: number): Rgb {
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (elevationDeg * Math.PI) / 180;
  return [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
}

export const FOG_WGSL = /* wgsl */ `
fn ign(px: vec2f) -> f32 { return fract(52.9829189 * fract(dot(px, vec2f(0.06711056, 0.00583715)))); }

// soft clumps: 3 layers of smooth noise, drifted by the wind. Seen twice (this loop's start and end) and blended when the project loops.
fn clumpAt(q: vec3f, detail: f32) -> f32 {
  let s = vec3f(0.62, 0.95, 0.62);
  var n = 0.58 * vnoise3(q * s) + 0.3 * vnoise3(q * s * 2.13 + vec3f(7.0, 3.0, 5.0));
  var w = 0.88;
  if (detail > 0.001) {
    n += detail * 0.2 * vnoise3(q * s * 4.7 + vec3f(13.0, 1.0, 9.0));
    w += detail * 0.2;
  }
  return clamp((n / w - 0.5) * 2.1 + 0.5, 0.0, 1.0);
}
fn clumps(p: vec3f, detail: f32) -> f32 {
  let a = clumpAt(p - u.offA, detail);
  if (u.blend < 0.0001) { return a; }
  let b = clumpAt(p - u.offB, detail);
  let wa = 1.0 - u.blend; let wb = u.blend;
  return clamp((wa * a + wb * b - 0.5) / sqrt(wa * wa + wb * wb) + 0.5, 0.0, 1.0);
}
// how much fog per unit length at a point. \`cheap\`: one layer of noise only (for the shade a patch throws toward the light)
fn fogDens(p: vec3f, t: f32, cheap: bool) -> f32 {
  let h = max(p.y - u.floorY, 0.0);
  var d = u.sig * mix(0.03, 1.0, exp(-h * 4.0 / u.hgt)) * exp(-max(u.floorY - p.y, 0.0) * 3.0);
  if (u.pat > 0.001) {
    var n = 0.5;
    if (cheap) {
      n = clamp((vnoise3((p - u.offA) * vec3f(0.62, 0.95, 0.62)) - 0.5) * 2.1 + 0.5, 0.0, 1.0);
    } else {
      // fine detail fades with distance (it would only shimmer)
      n = clumps(p, u.detail * (1.0 - smoothstep(6.0, 18.0, t)));
    }
    d *= max(0.0, 1.0 + u.pat * (n - 0.5) * 3.2);
  }
  return d;
}
fn hgPhase(c: f32) -> f32 {
  let g = 0.55;
  return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5);
}

struct Fogged { T: f32, S: vec3f };
// march from t0 to t1 along the ray: how much light gets through (T) and how much fog light is added (S, linear colour)
fn marchFog(ro: vec3f, rd: vec3f, t0: f32, t1: f32, px: vec2f) -> Fogged {
  var T = 1.0;
  var S = vec3f(0.0);
  let len = t1 - t0;
  if (len <= 0.0) { return Fogged(1.0, vec3f(0.0)); }
  let fc = srgbToLinear(u.fogCol);
  let L = normalize(u.light);
  let lc = vec3f(1.0, 0.93, 0.78) * u.shafts * 0.5 * hgPhase(dot(rd, L));
  let n = i32(u.steps);
  let j = 0.5 + (ign(px) - 0.5) * u.jit;
  let nf = f32(n);
  for (var i = 0; i < n; i++) {
    let fa = (f32(i) + j) / nf;
    let fb = (f32(i) + 1.0 + j) / nf;
    let ta = t0 + len * pow(fa, 1.7);
    let tb = min(t0 + len * pow(fb, 1.7), t1);
    let dt = tb - ta;
    if (dt <= 0.0) { break; }
    let p = ro + rd * (0.5 * (ta + tb));
    let d = fogDens(p, ta, false);
    let step = exp(-d * dt);
    var lit = fc;
    if (u.shafts > 0.001) {
      // a patch of fog between this point and the light puts it in shade
      let dl = fogDens(p + L * 0.9, ta, true);
      lit += (vec3f(1.0) - fc) * clamp(lc * exp(-dl * 1.6), vec3f(0.0), vec3f(1.0));
    }
    S += lit * (T * (1.0 - step));
    T *= step;
    if (T < 0.01) { T = 0.0; break; }
  }
  return Fogged(T, S);
}
`;


/** Everything about a fog except its camera and the picture it is drawn over (the numbers `FOG_WGSL` reads). */
export interface FogParams {
  sig: number;
  hgt: number;
  pat: number;
  detail: number;
  shafts: number;
  fogCol: Rgb;
  light: Rgb;
  floorY: number;
  t0: number;
  cap: number;
  bg: number;
  steps: number;
  offA: number[];
  offB: number[];
  blend: number;
  jit: number;
}

/**
 * Draw a fog over a picture (premultiplied; none = a clear background) with its Depth (none = the whole picture counts as far away).
 * Used by the Fog node and by the 3D Scene for a fog part (the scene's own picture, depth, camera and light).
 */
export function drawFog(gpu: NodeGpu, o: { fog: FogParams; camera: CameraValue; picture: ImageValue | null; depth: ImageValue | null; size: { width: number; height: number; unit?: number } }): ImageValue {
  const pic = o.picture;
  const depth = pic ? o.depth : null;
  const size = o.size;
  const uniforms = { ...cameraUniforms(o.camera, size.width, size.height), ...o.fog };
  const textures: Record<string, ImageValue> = {};
  if (pic) textures.picTex = pic;
  if (depth) textures.depthTex = depth;
  const wgsl = /* wgsl */ `
${RAY_WGSL}
${FRAME_WGSL}
${FOG_WGSL}

fn frameUV(px: vec2f) -> vec4f {
  let short = min(u.size.x, u.size.y);
  let c = u.size * 0.5;
  let p = vec2f(px.x - c.x, -(px.y - c.y));
  return vec4f(p / (short * 0.5) - u.shift * 2.0, vec2f(p.x / c.x, p.y / c.y) - vec2f(u.shift.x * 2.0 * short / u.size.x, u.shift.y * 2.0 * short / u.size.y));
}

fn fx(uv: vec2f, px: vec2f) -> vec4f {
  ${pic ? 'let pc = textureSampleLevel(picTex, smp, uv, 0.0);' : 'let pc = vec4f(0.0);'}
  let f = frameUV(px);
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  if (!makeRay(f.xy, f.zw, &ro, &rd)) { return pc; }
  // how far the fog is drawn along this pixel's ray
  var t1 = u.cap;
  var onScene = false;
  ${
    depth
      ? `
  var dp = textureSampleLevel(depthTex, smpNearest, uv, 0.0);
  if (dp.a < 0.5 && pc.a > 0.02) {
    // a soft silhouette pixel: borrow the depth of a solid neighbour
    let e = 1.0 / u.size;
    let d1 = textureSampleLevel(depthTex, smpNearest, uv + vec2f(e.x, 0.0), 0.0);
    let d2 = textureSampleLevel(depthTex, smpNearest, uv - vec2f(e.x, 0.0), 0.0);
    let d3 = textureSampleLevel(depthTex, smpNearest, uv + vec2f(0.0, e.y), 0.0);
    let d4 = textureSampleLevel(depthTex, smpNearest, uv - vec2f(0.0, e.y), 0.0);
    if (d1.a > 0.5) { dp = d1; } else if (d2.a > 0.5) { dp = d2; } else if (d3.a > 0.5) { dp = d3; } else if (d4.a > 0.5) { dp = d4; }
  }
  if (dp.a > 0.5) { t1 = min(dp.r, u.cap); onScene = true; }`
      : ''
  }
  // where nothing solid is: the fog lies on the floor, so a ray that reaches the floor stops there
  if (!onScene && rd.y < -1e-4 && ro.y > u.floorY) { t1 = min(t1, (u.floorY - 0.8 - ro.y) / rd.y); }
  var fg = marchFog(ro, rd, u.t0, t1, px);
  ${
    pic && !depth
      ? `
  // no Depth: the picture counts as far away and is fogged evenly
  let evenT = 1.0 - u.bg;
  let fc = srgbToLinear(u.fogCol);
  let L = normalize(u.light);
  let evenS = (fc + (vec3f(1.0) - fc) * clamp(vec3f(1.0, 0.93, 0.78) * u.shafts * 0.3 * hgPhase(dot(rd, L)), vec3f(0.0), vec3f(1.0))) * u.bg;
  fg = Fogged(fg.T * evenT, fg.S + evenS * fg.T);`
      : ''
  }
  let pu = unpremul(pc);
  let outA = clamp(pc.a * fg.T + (1.0 - fg.T), 0.0, 1.0);
  let lin = srgbToLinear(pu.rgb) * (pc.a * fg.T) + fg.S;
  let col = linearToSrgb(clamp(lin / max(outA, 1e-4), vec3f(0.0), vec3f(1.0)));
  return vec4f(col * outA, outA);
}`;
  return gpu.pass({ label: 'fog-3d', size, uniforms, textures, wgsl });
}
