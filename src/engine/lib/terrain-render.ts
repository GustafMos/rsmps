/**
 * TERRAIN RENDER: how Terrain 3D draws a height map as land. One full-screen pass per picture (like 3D Object and Water Surface): every pixel
 * sends a ray through the camera, walks it over the height map until it meets the ground, then colours the spot (colour by height and steepness,
 * sun, soft shadows, haze, sky). Because it uses the family's camera maths (`RAY_WGSL`) every camera works: perspective, orthographic, fisheye...
 *
 * The land is a solid block: the tile is `width` wide (x and z), its lowest ground (height 0) is at `baseY`, height 1 is `heightScale` higher,
 * and the block reaches `thick` below `baseY` with earth-coloured sides. Row 0 of the height map is the far edge (+z), column 0 the left (-x).
 *
 * Rule 24: every number is a uniform; the generated shader differs only by what is wired (water, colours picture, material).
 */
import type { CameraValue } from '../types';
import { orbitPosition } from './gen-camera';
import { FRAME_WGSL, RAY_WGSL } from './gen-3d';
import { materialWgsl } from './gen-material';
import { WATER_WAVES_WGSL } from './water';
import type { MaterialValue } from '../types';

type Rgb = [number, number, number];

/** Where Terrain 3D puts the lowest ground (height 0) when Move Y is 0. Everything that stands things on the land (Scatter on Terrain, Terrain to 3D Model) uses it too. */
export const TERRAIN_BASE_Y = -1.5;
/** The raymarch reads heights clamped to this range (terraces and carving can leave the 0..1 range a little). */
export const TERRAIN_H_MIN = -0.3;
export const TERRAIN_H_MAX = 1.6;

export interface TerrainLook {
  label: string;
  /** Colours are sRGB 0..1. */
  low: Rgb;
  mid: Rgb;
  rock: Rgb;
  high: Rgb;
  sand: Rgb;
  earth: Rgb;
  snowLine: number;
  snowAmt: number;
  lava: number;
  flat: boolean;
  skyZen: Rgb;
  skyHor: Rgb;
}

export const TERRAIN_LOOKS: Record<string, TerrainLook> = {
  natural: { label: 'Natural', low: [0.17, 0.33, 0.09], mid: [0.4, 0.44, 0.18], rock: [0.42, 0.37, 0.33], high: [0.96, 0.97, 1], sand: [0.74, 0.66, 0.46], earth: [0.38, 0.27, 0.18], snowLine: 0.62, snowAmt: 1, lava: 0, flat: false, skyZen: [0.2, 0.4, 0.8], skyHor: [0.74, 0.84, 0.94] },
  desert: { label: 'Desert', low: [0.8, 0.58, 0.32], mid: [0.9, 0.72, 0.45], rock: [0.74, 0.5, 0.3], high: [0.95, 0.84, 0.6], sand: [0.88, 0.75, 0.52], earth: [0.62, 0.38, 0.24], snowLine: 0.7, snowAmt: 0, lava: 0, flat: false, skyZen: [0.28, 0.5, 0.82], skyHor: [0.95, 0.85, 0.7] },
  snowy: { label: 'Snowy', low: [0.8, 0.86, 0.93], mid: [0.93, 0.96, 1], rock: [0.3, 0.31, 0.36], high: [1, 1, 1], sand: [0.78, 0.82, 0.88], earth: [0.42, 0.4, 0.4], snowLine: 0.12, snowAmt: 1, lava: 0, flat: false, skyZen: [0.38, 0.5, 0.7], skyHor: [0.82, 0.87, 0.93] },
  volcanic: { label: 'Volcanic', low: [0.12, 0.1, 0.1], mid: [0.25, 0.18, 0.15], rock: [0.1, 0.09, 0.09], high: [0.42, 0.36, 0.34], sand: [0.14, 0.12, 0.11], earth: [0.1, 0.09, 0.09], snowLine: 0.7, snowAmt: 0.6, lava: 1, flat: false, skyZen: [0.16, 0.14, 0.17], skyHor: [0.55, 0.38, 0.3] },
  clay: { label: 'Clay', low: [0.52, 0.52, 0.5], mid: [0.52, 0.52, 0.5], rock: [0.52, 0.52, 0.5], high: [0.52, 0.52, 0.5], sand: [0.52, 0.52, 0.5], earth: [0.62, 0.62, 0.6], snowLine: 2, snowAmt: 0, lava: 0, flat: true, skyZen: [0.5, 0.58, 0.68], skyHor: [0.84, 0.86, 0.88] },
};

/** The built-in camera of Terrain 3D (used when no camera is wired): a three-quarter view of the whole tile, from the -z side by default. */
export function terrainCamera(o: { cx: number; cz: number; baseY: number; heightScale: number; width: number; turn: number; tilt: number; zoom: number; aspect?: number; shift?: [number, number] }): CameraValue {
  const fov = 32;
  const target: [number, number, number] = [o.cx, o.baseY + o.heightScale * 0.3, o.cz];
  // fit the turned tile (up to its diagonal, ~0.72 x width from the centre) in the narrower of the two picture directions
  const half = Math.tan((fov * Math.PI) / 360);
  const narrow = Math.min(half, half * (o.aspect ?? 16 / 9));
  const dist = (0.64 * o.width) / narrow / Math.max(0.05, o.zoom);
  return { kind: 'camera', projection: 'perspective', fov, orthoSize: 2, position: orbitPosition(target, dist, o.turn, o.tilt), target, roll: 0, shift: o.shift ?? [0, 0] };
}

export interface TerrainShaderOpts {
  water: boolean;
  colors: boolean;
  material: MaterialValue | null;
}

export function terrainShader(o: TerrainShaderOpts): string {
  const { water, colors, material: mat } = o;
  return /* wgsl */ `
${RAY_WGSL}
${FRAME_WGSL}
${water ? WATER_WAVES_WGSL : ''}
${mat ? materialWgsl(mat) : 'var<private> gFoot: f32;'}
var<private> gScr: vec2f;
var<private> gA: f32;
var<private> gEmis: vec3f;

fn tileUV(xz: vec2f) -> vec2f { return vec2f((xz.x - u.cx) / u.wid + 0.5, 0.5 - (xz.y - u.cz) / u.wid); }
fn rawH(xz: vec2f) -> f32 {
  let s = textureSampleLevel(terr, smp, clamp(tileUV(xz), vec2f(0.0), vec2f(1.0)), 0.0);
  return clamp(s.r + s.g, -0.3, 1.6);
}
fn H(xz: vec2f) -> f32 { return u.baseY + rawH(xz) * u.hs; }

fn aces(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + vec3f(0.03))) / (x * (2.43 * x + vec3f(0.59)) + vec3f(0.14)), vec3f(0.0), vec3f(1.0));
}

fn skyAt(d: vec3f) -> vec3f {
  let y = clamp(d.y, 0.0, 1.0);
  var c = mix(srgbToLinear(u.skyHor), srgbToLinear(u.skyZen), pow(y, 0.5));
  let L = normalize(u.light);
  let sd = max(dot(d, L), 0.0);
  c += vec3f(1.0, 0.85, 0.6) * (pow(sd, 8.0) * 0.1 + pow(sd, 256.0) * 1.2) * smoothstep(-0.05, 0.1, L.y);
  return c;
}
// what shows behind the land: a soft gradient, pale at the bottom of the picture and bluer at the top, whatever way the camera looks
fn backdropAt(rd: vec3f) -> vec3f {
  let y = clamp(rd.y + 0.62, 0.0, 1.0);
  return mix(srgbToLinear(u.skyHor), srgbToLinear(u.skyZen), pow(y, 0.7));
}
fn hazeColor(rd: vec3f) -> vec3f { return skyAt(normalize(vec3f(rd.x, 0.03, rd.z))); }

// ---- the ground ------------------------------------------------------------------------------------------------------------
fn surfNormal(xz: vec2f, foot: f32) -> vec3f {
  let e = max(u.texel, foot * 0.8);
  let hx = H(xz + vec2f(e, 0.0)) - H(xz - vec2f(e, 0.0));
  let hz = H(xz + vec2f(0.0, e)) - H(xz - vec2f(0.0, e));
  return normalize(vec3f(-hx, 2.0 * e, -hz));
}

// darker in hollows: how much higher the land around is than here (two rings)
fn occlusion(xz: vec2f) -> f32 {
  if (u.aoOn < 0.5) { return 1.0; }
  let h0 = H(xz);
  let r1 = u.wid * 0.02;
  let r2 = u.wid * 0.07;
  let a1 = (H(xz + vec2f(r1, 0.0)) + H(xz - vec2f(r1, 0.0)) + H(xz + vec2f(0.0, r1)) + H(xz - vec2f(0.0, r1))) * 0.25;
  let a2 = (H(xz + vec2f(r2, 0.0)) + H(xz - vec2f(r2, 0.0)) + H(xz + vec2f(0.0, r2)) + H(xz - vec2f(0.0, r2))) * 0.25;
  let o1 = clamp((a1 - h0) / r1, 0.0, 1.0);
  let o2 = clamp((a2 - h0) / r2 * 0.6, 0.0, 1.0);
  return 1.0 - 0.3 * o1 - 0.35 * o2;
}

// soft shadow from the land itself: walk toward the sun over the height map
fn shadow(p: vec3f, n: vec3f, L: vec3f, foot: f32) -> f32 {
  if (u.shOn < 0.5) { return 1.0; }
  var res = 1.0;
  let jit = 0.75 + 0.5 * fract(52.9829189 * fract(dot(gScr * u.size, vec2f(0.06711056, 0.00583715))));
  var t = max(u.texel * 2.0, foot * 2.0) * jit;
  let o = p + n * max(u.texel, foot) * 0.5;
  for (var i = 0; i < 96; i++) {
    if (f32(i) >= u.shSteps) { break; }
    let q = o + L * t;
    if (abs(q.x - u.cx) > u.hw || abs(q.z - u.cz) > u.hw || q.y > u.ymax) { break; }
    let d = q.y - H(q.xz);
    res = min(res, 10.0 * d / t);
    if (res < 0.02) { break; }
    t = t * u.shGrow + u.texel * 1.5;
  }
  res = clamp(res, 0.0, 1.0);
  return res * res * (3.0 - 2.0 * res);
}

// colour of the ground (linear). The look: grass in the valleys, rock where it is steep, snow high up.
fn albedo(xz: vec2f, n: vec3f) -> vec3f {
  let uv = tileUV(xz);
  let h = rawH(xz);
  let hN = clamp(h, 0.0, 1.0);
  gEmis = vec3f(0.0);
  var s = u.cMid;
  if (u.flatLook < 0.5) {
    let q = uv * 28.0;
    let n1 = vnoise(q);
    let n2 = vnoise(q * 2.7 + vec2f(7.1, 3.3));
    s = mix(u.cLow, u.cMid, smoothstep(0.05, 0.5, hN + (n1 - 0.5) * 0.2));
    s *= 0.9 + 0.2 * n2;
    let steep = smoothstep(0.24, 0.44, (1.0 - n.y) + (n2 - 0.5) * 0.12);
    let y = u.baseY + h * u.hs;
    ${water ? 'let shore = smoothstep(u.wLvl + 0.2, u.wLvl + 0.02, y) * (1.0 - steep);\n    s = mix(s, u.cSand * select(0.7, 1.0, y > u.wLvl), shore * 0.9);' : ''}
    let rock = u.cRock * (0.8 + 0.4 * n2) * (0.9 + 0.1 * sin(y * 30.0 + n1 * 8.0));
    s = mix(s, rock, steep);
    let sn = smoothstep(u.snowLine, u.snowLine + 0.14, hN + (n1 - 0.5) * 0.12) * (1.0 - steep * 0.75) * u.snowAmt;
    s = mix(s, u.cHigh, sn);
    if (u.lava > 0.01) {
      let low = 1.0 - smoothstep(0.04, 0.2, hN);
      let crack = 1.0 - smoothstep(0.0, 0.05, abs(vnoise(q * 1.3) - 0.5));
      gEmis = vec3f(1.0, 0.3, 0.04) * 1.6 * u.lava * low * crack * (0.6 + 0.8 * n2);
    }
  }
  var col = srgbToLinear(s);
  ${colors ? 'let pc = unpremul(textureSampleLevel(colorsTex, smp, clamp(uv, vec2f(0.0), vec2f(1.0)), 0.0));\n  col = mix(col, srgbToLinear(pc.rgb), pc.a);\n  gEmis = gEmis * (1.0 - pc.a);' : ''}
  return col;
}

fn sunLight() -> vec3f { return vec3f(1.0, 0.93, 0.8) * 3.0; }
fn ambientLight(n: vec3f) -> vec3f {
  return mix(vec3f(0.17, 0.14, 0.11), vec3f(0.26, 0.38, 0.68), 0.5 + 0.5 * n.y) * (u.ambient * 2.2);
}

fn groundColor(p: vec3f, rd: vec3f, t: f32) -> vec3f {
  let foot = pixAt(t);
  let n = surfNormal(p.xz, foot);
  let L = normalize(u.light);
  let sh = shadow(p, n, L, foot);
  let ao = occlusion(p.xz);
  ${
    mat
      ? `gFoot = foot / max(u.hw * 0.5, 1e-3);
  let q0 = (p - vec3f(u.cx, u.baseY, u.cz)) / max(u.hw * 0.5, 1e-3);
  let mc = matShade(vec3f(1.0), n, rd, ao, sh, q0, n, gScr);
  gA = mc.a;
  return srgbToLinear(mc.rgb);`
      : `let alb = albedo(p.xz, n);
  let diff = max(dot(n, L), 0.0) * sh * smoothstep(-0.02, 0.08, L.y);
  let c = alb * (sunLight() * diff + ambientLight(n) * ao) + gEmis;
  return aces(c);`
  }
}

// the earth the block is made of: layers of soil, a grass edge on top
fn wallColor(p: vec3f, n: vec3f) -> vec3f {
  let g = H(p.xz);
  let dd = max(g - p.y, 0.0);
  let li = floor(dd * 9.0 + vnoise(vec2f(p.x + p.z, 0.0) * 1.3) * 1.5);
  let hsh = hash21(vec2f(li, 3.7));
  var e = mix(u.cEarth, u.cEarth * vec3f(1.3, 1.18, 1.0), hsh) * (0.85 + 0.3 * hash21(vec2f(li, 9.1)));
  let strip = 1.0 - smoothstep(0.03, 0.07, dd);
  e = mix(e, mix(u.cLow, u.cMid, 0.3) * 0.85, strip);
  let alb = srgbToLinear(clamp(e, vec3f(0.0), vec3f(1.0)));
  let L = normalize(u.light);
  let diff = max(dot(n, L), 0.0) * smoothstep(-0.02, 0.08, L.y);
  let fade = 0.62 + 0.38 * clamp((p.y - u.ymin) / max(u.thick, 1e-3), 0.0, 1.0);
  return aces(alb * (sunLight() * diff * 0.9 + ambientLight(n) * 0.8) * fade);
}

// ---- finding the ground -----------------------------------------------------------------------------------------------------
// kind: 0 nothing, 1 ground, 2 earth side, 3 side of the water, 4 underside
struct Hit { t: f32, kind: f32, n: vec3f };

fn trace(ro: vec3f, rd: vec3f) -> Hit {
  let none = Hit(-1.0, 0.0, vec3f(0.0, 1.0, 0.0));
  let inv = 1.0 / select(rd, vec3f(1e-6), abs(rd) < vec3f(1e-6));
  let bmin = vec3f(u.cx - u.hw, u.ymin, u.cz - u.hw);
  let bmax = vec3f(u.cx + u.hw, u.ymax, u.cz + u.hw);
  let ta = (bmin - ro) * inv;
  let tb = (bmax - ro) * inv;
  let tn = min(ta, tb);
  let tf = max(ta, tb);
  let tEnter = max(max(tn.x, tn.y), tn.z);
  let tExit = min(min(tf.x, tf.y), tf.z);
  if (tExit <= max(tEnter, 0.0)) { return none; }
  var t = max(tEnter, 0.0);
  if (tEnter > 0.0) {
    let p0 = ro + rd * tEnter;
    var nrm = vec3f(0.0, -sign(rd.y), 0.0);
    if (tn.x >= tn.y && tn.x >= tn.z) { nrm = vec3f(-sign(rd.x), 0.0, 0.0); }
    else if (tn.z >= tn.y) { nrm = vec3f(0.0, 0.0, -sign(rd.z)); }
    if (nrm.y < -0.5) { return Hit(tEnter, 4.0, nrm); }
    if (nrm.y < 0.5) {
      if (p0.y <= H(p0.xz)) { return Hit(tEnter, 2.0, nrm); }
      ${water ? 'if (p0.y < u.wLvl) { return Hit(tEnter, 3.0, nrm); }' : ''}
    }
  }
  var tPrev = t;
  var hit = false;
  let rxz = length(rd.xz);
  for (var i = 0; i < 320; i++) {
    if (f32(i) >= u.maxSteps) { hit = true; break; }
    let p = ro + rd * t;
    let c = p.y - H(p.xz);
    if (c < 0.0) { hit = true; break; }
    // a step that cannot jump over land which climbs at most "slope" (rise over run)
    let dt = max(c * 0.7 / (u.slope * rxz + max(-rd.y, 0.0) + 1e-4), max(u.texel * 0.6, pixAt(t) * 0.5));
    tPrev = t;
    t += dt;
    if (t > tExit) { break; }
  }
  if (!hit) { return none; }
  var lo = tPrev;
  var hi = t;
  for (var k = 0; k < 6; k++) {
    let m = 0.5 * (lo + hi);
    let pm = ro + rd * m;
    if (pm.y - H(pm.xz) > 0.0) { lo = m; } else { hi = m; }
  }
  return Hit(0.5 * (lo + hi), 1.0, vec3f(0.0, 1.0, 0.0));
}

${
  water
    ? /* wgsl */ `
// ---- water inside the tile ---------------------------------------------------------------------------------------------------
fn waterColor(ro: vec3f, rd: vec3f, t: f32) -> vec3f {
  let P = ro + rd * t;
  let foot = pixAt(t) / max(-rd.y, 0.05);
  let w = waveAt(P.xz, foot);
  let n = normalize(vec3f(-w.y, 1.0, -w.z));
  let L = normalize(u.light);
  let floorH = H(P.xz);
  let dpth = max(u.wLvl - floorH, 0.0);
  let clar = 0.15 + u.wClar * u.wClar * 2.0;
  let rf = refract(rd, n, 0.75);
  let fl = P.xz + rf.xz * (dpth / max(-rf.y, 0.2));
  let fn0 = surfNormal(fl, foot);
  let floorCol = aces(albedo(fl, fn0) * (sunLight() * max(dot(fn0, L), 0.0) * 0.8 + ambientLight(fn0)));
  let deep = srgbToLinear(u.wDeep);
  let shal = srgbToLinear(u.wShallow);
  let tr = exp(-dpth / clar);
  let tr3 = exp(-dpth / clar * vec3f(2.4, 0.7, 0.4));
  let lit = 0.4 + 0.6 * clamp(L.y * 1.6 + 0.2, 0.0, 1.0);
  let tint = mix(shal, deep, 1.0 - tr) * lit;
  var col = floorCol * tr3 + tint * (1.0 - tr3);
  let cosV = clamp(dot(n, -rd), 0.0, 1.0);
  let fres = 0.03 + 0.97 * pow(1.0 - cosV, 4.0);
  var rr = reflect(rd, n);
  rr.y = max(abs(rr.y), 0.01);
  col = mix(col, skyAt(normalize(rr)), fres);
  let H2 = normalize(L - rd);
  let spec0 = pow(clamp(dot(n, H2), 0.0, 1.0), 300.0) * 300.0 * 0.004 * smoothstep(-0.02, 0.1, L.y);
  col += vec3f(1.0, 0.93, 0.8) * (spec0 / (1.0 + 0.8 * spec0)) * 0.8;
  // foam where the water meets the land
  let ph = TAU * fract(u.phase * 2.0);
  let nz = 0.5 + 0.5 * sin(P.x * 9.1 + sin(P.z * 6.3 + ph)) * sin(P.z * 8.7 + sin(P.x * 5.9 - ph));
  let f = (1.0 - smoothstep(0.0, 0.07, dpth + (nz - 0.5) * 0.05)) * u.wFoam;
  col = mix(col, vec3f(0.93, 0.96, 0.98) * lit, clamp(f, 0.0, 0.9));
  // the very edge is clear, so the shore line is soft
  return mix(floorCol, col, smoothstep(0.0, 0.015, dpth));
}
fn waterWallColor(p: vec3f, n: vec3f) -> vec3f {
  let dd = max(u.wLvl - p.y, 0.0);
  let deep = srgbToLinear(u.wDeep);
  let shal = srgbToLinear(u.wShallow);
  let L = normalize(u.light);
  let lit = 0.4 + 0.6 * clamp(L.y * 1.6 + 0.2, 0.0, 1.0);
  return mix(shal, deep, smoothstep(0.0, 1.2, dd)) * lit * 0.85;
}`
    : ''
}

// straight colour (sRGB) in rgb, coverage in a; hit distance in tOut
fn sampleAt(px: vec2f, tOut: ptr<function, f32>) -> vec4f {
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  *tOut = 0.0;
  gScr = px / u.size;
  gA = 1.0;
  if (!rayAt(px, &ro, &rd)) { return vec4f(0.0); }
  let h = trace(ro, rd);
  var tw = -1.0;
  ${
    water
      ? `if (ro.y > u.wLvl && rd.y < -1e-5) {
    let t2 = (u.wLvl - ro.y) / rd.y;
    let pw = ro + rd * t2;
    if (abs(pw.x - u.cx) < u.hw && abs(pw.z - u.cz) < u.hw && (h.kind < 0.5 || t2 < h.t) && h.kind < 2.5) { tw = t2; }
  }`
      : ''
  }
  let hz = hazeColor(rd);
  if (tw > 0.0) {
    *tOut = tw;
    if (u.depthMode > 0.5) { return vec4f(0.0, 0.0, 0.0, 1.0); }
    ${water ? 'let wc = mix(waterColor(ro, rd, tw), hz, 1.0 - exp(-tw * u.hazeK));\n    return vec4f(linearToSrgb(clamp(wc, vec3f(0.0), vec3f(1.0))), 1.0);' : ''}
  }
  if (h.kind < 0.5) {
    if (u.depthMode > 0.5) { return vec4f(0.0); }
    if (u.skyOn > 0.5) { return vec4f(linearToSrgb(backdropAt(rd)), 1.0); }
    return vec4f(0.0);
  }
  *tOut = h.t;
  if (u.depthMode > 0.5) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let p = ro + rd * h.t;
  var col = vec3f(0.0);
  if (h.kind < 1.5) { col = groundColor(p, rd, h.t); }
  else if (h.kind < 2.5) { col = wallColor(p, h.n); }
  else if (h.kind < 3.5) { ${water ? 'col = waterWallColor(p, h.n);' : ''} }
  else { col = srgbToLinear(u.cEarth) * 0.12; }
  col = mix(col, hz, 1.0 - exp(-h.t * u.hazeK));
  return vec4f(linearToSrgb(clamp(col, vec3f(0.0), vec3f(1.0))), gA);
}

fn solidPx(s: vec4f) -> bool { return s.a > 0.5; }

fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var t = 0.0;
  if (u.depthMode > 0.5) {
    let s = sampleAt(px, &t);
    return vec4f(t, t, t, s.a);
  }
  if (u.aa < 1.5) {
    let s = sampleAt(px, &t);
    return vec4f(s.rgb * s.a, s.a);
  }
  if (u.aa < 3.0) {
    let r0 = sampleAt(px + vec2f(-0.125, -0.375), &t);
    let r1 = sampleAt(px + vec2f(0.125, 0.375), &t);
    let sum2 = r0.a + r1.a;
    if (sum2 < 0.01) { return vec4f(0.0); }
    let col2 = (r0.rgb * r0.a + r1.rgb * r1.a) / sum2;
    let a2 = sum2 * 0.5;
    return vec4f(col2 * a2, a2);
  }
  let s0 = sampleAt(px + vec2f(-0.375, -0.125), &t);
  let s1 = sampleAt(px + vec2f(0.125, -0.375), &t);
  let s2 = sampleAt(px + vec2f(0.375, 0.125), &t);
  let s3 = sampleAt(px + vec2f(-0.125, 0.375), &t);
  let sum = s0.a + s1.a + s2.a + s3.a;
  if (sum < 0.01) { return vec4f(0.0); }
  let col = (s0.rgb * s0.a + s1.rgb * s1.a + s2.rgb * s2.a + s3.rgb * s3.a) / sum;
  let a = sum * 0.25;
  return vec4f(col * a, a);
}
`;
}
