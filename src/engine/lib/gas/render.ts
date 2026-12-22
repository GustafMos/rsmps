/**
 * Gas rendering: the box of smoke and fire is ray-marched through the node's camera (the same `makeRay` / `cameraUniforms` as 3D Object and
 * Liquid 3D, so it lines up with them in a Stack). One compute pass at a work size (at most `maxSide` on the long side), then a bilinear
 * upscale to the output size.
 *
 * Per ray: enter and leave the box (optionally stopping at a wired Depth, "Hide behind"), take steps; at each step read density and
 * temperature (trilinear), displace the sample point by a little animated noise (that is what turns a blobby 40-cell grid into flames and
 * billows), add light from hot gas (black body: dark red, orange, yellow, white; a tint for blue / green / purple flames) and shade smoke
 * (ambient + sun with a short self-shadow march toward the light). Front-to-back compositing. The output is premultiplied on a clear background.
 * The optional Depth is the distance along the ray to where the gas becomes half opaque (r = g = b = distance, a = 1), like 3D Object.
 */
import { FIRE_FACE_WGSL, LAMP_WGSL, LIGHT_FLOATS, LIGHT_VEC4, MAX_FIRE_LIGHTS } from '../lights';
import { SMOKE_LIGHT_WGSL } from '../smoke-light';
import { cameraBasis } from '../gen-camera';
import { cameraUniforms, FRAME_WGSL, RAY_WGSL } from '../gen-3d';
import type { CameraValue, ImageValue, NodeGpu } from '../../types';
import { GAS_DMAX, GAS_TMAX, onGasRunsCleared } from './sim';

export type Rgb = [number, number, number];

export interface GasLook {
  /** Smoke colour when lit (0..1 sRGB). */
  smoke: Rgb;
  /** Opacity of smoke per world unit per unit of density. */
  sigma: number;
  /** Brightness of glowing gas and how much it also blocks the view. */
  flameGain: number;
  fireSigma: number;
  /** Amount of noise detail (0 = none). */
  detail: number;
  /** Sky light on the smoke (0..1) and exposure. */
  ambient: number;
  exposure: number;
  /** Flame colours: cool, mid, hot, white-hot (sRGB 0..1). */
  flame: [Rgb, Rgb, Rgb, Rgb];
}

export const FLAME_COLORS: Record<string, [Rgb, Rgb, Rgb, Rgb]> = {
  natural: [[0.75, 0.07, 0.01], [1.0, 0.36, 0.04], [1.0, 0.72, 0.2], [1.0, 0.93, 0.75]],
  blue: [[0.03, 0.08, 0.6], [0.12, 0.35, 1.0], [0.45, 0.72, 1.0], [0.85, 0.93, 1.0]],
  green: [[0.02, 0.4, 0.08], [0.1, 0.8, 0.2], [0.55, 1.0, 0.45], [0.92, 1.0, 0.85]],
  purple: [[0.35, 0.03, 0.55], [0.6, 0.12, 0.95], [0.85, 0.5, 1.0], [0.97, 0.85, 1.0]],
};

const isRgb = (c: unknown): c is number[] => Array.isArray(c) && c.length >= 3 && c.slice(0, 3).every((v) => typeof v === 'number' && Number.isFinite(v));
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The four flame colours for a "Flame color" choice. Named choices are the fixed ramps above; 'custom' is built from the user's two colours:
 *  the coolest edge is the edge colour darkened, then the edge colour, then the core colour, then the core pushed toward white so the middle still glows. */
export function flameRamp(choice: string, inner: unknown, outer: unknown): [Rgb, Rgb, Rgb, Rgb] {
  if (choice !== 'custom') return FLAME_COLORS[choice] ?? FLAME_COLORS.natural;
  if (!isRgb(inner) || !isRgb(outer)) return FLAME_COLORS.natural;
  const c = (a: number[]): Rgb => [clamp01(a[0]), clamp01(a[1]), clamp01(a[2])];
  const i = c(inner);
  const o = c(outer);
  return [o.map((v) => v * 0.7) as Rgb, o, i, i.map((v) => v + (1 - v) * 0.65) as Rgb];
}

export interface GasSpark {
  /** World position, radius (world units) and brightness (0..1). */
  x: number;
  y: number;
  z: number;
  r: number;
  b: number;
}

export interface GasDraw {
  /** The field buffer: vec4f (density, temperature, fuel, burn) per cell. Give this or `atlas`. */
  field?: GPUBuffer;
  /** The field already turned into a picture of tiles (`gasToAtlas`), as a 3D Scene's model value carries it. */
  atlas?: GasAtlas;
  nx: number;
  ny: number;
  nz: number;
  /** World corners of the box. */
  lo: [number, number, number];
  hi: [number, number, number];
  camera: CameraValue;
  size: { width: number; height: number; unit: number };
  light: [number, number, number];
  /** Seconds, for the noise. */
  time: number;
  look: GasLook;
  /** A Depth picture (3D Object's encoding): gas behind it is hidden. */
  hide: ImageValue | null;
  wantDepth: boolean;
  /** Hot specks (at most 48). */
  sparks?: GasSpark[];
  /** Longest side of the work image. */
  maxSide?: number;
  /** Steps along a ray at most. */
  maxSteps?: number;
  /**
   * The 3D Scene's sun shadow map (depth32float) and its ShadowU buffer (lib/model-render.ts): the smoke is lit by the sun only where the
   * sun reaches it, so models throw shafts into the smoke. Left out = the smoke is lit as before (the stand-alone node's picture).
   */
  sun?: { map: GPUTexture; uniform: GPUBuffer };
  /** The 3D Scene's "Sunlight" (0..1). */
  sunStrength?: number;
  /** A 3D Scene's lamps lighting the smoke (atlas only): a lights buffer (lib/lights.ts) and, when the lamps cast shadows, their depth layers. */
  lamps?: { buffer: GPUBuffer; cube?: GPUTexture };
}

const FRAME_FLOATS = 456;
const MAX_SPARKS = 48;

/** `field(g)` read from the atlas (needs u.pad0 = columns, u.dims, vol, volSmp). */
const ATLAS_FIELD_WGSL = `fn tileAt(xy: vec2f, z: f32) -> vec2f {
  let cols = u.pad0;
  let ty = floor(z / cols);
  let tx = z - ty * cols;
  let sz = vec2f(textureDimensions(vol));
  return textureSampleLevel(vol, volSmp, (vec2f(tx * u.dims.x, ty * u.dims.y) + xy) / sz, 0.0).xy;
}
fn field(g: vec3f) -> vec2f {
  let c = clamp(g + vec3f(0.5), vec3f(0.5), u.dims - vec3f(0.5));
  let zf = c.z - 0.5;
  let z0 = floor(zf);
  let z1 = min(z0 + 1.0, u.dims.z - 1.0);
  return mix(tileAt(c.xy, z0), tileAt(c.xy, z1), zf - z0);
}`;

/** The march's side of the lamp light volume (`lampVolumeWgsl`): one trilinear sample. */
const LAMP_SAMPLE_WGSL = `@group(0) @binding(9) var lampTex: texture_2d_array<f32>;
/** Strong lamps: smoke gets as bright as the picture can show, in the lamps' own colour, not white. Straight up to 0.6. */
fn keepHue(c: vec3f) -> vec3f {
  let m = max(c.r, max(c.g, c.b));
  if (m <= 0.6) { return c; }
  return c * ((0.6 + 0.9 * (1.0 - exp(-(m - 0.6) / 0.9))) / m);
}
fn lampAir(wp: vec3f) -> vec3f {
  let q = (wp - u.lo) / (u.hi - u.lo);
  let n = f32(textureNumLayers(lampTex));
  let z = clamp(q.z * n - 0.5, 0.0, n - 1.0);
  let z0 = i32(floor(z));
  let z1 = min(z0 + 1, i32(n) - 1);
  return mix(textureSampleLevel(lampTex, volSmp, q.xy, z0, 0.0).rgb, textureSampleLevel(lampTex, volSmp, q.xy, z1, 0.0).rgb, fract(z));
}
`;

/**
 * The march shader. `atlas` = the field is read from a flat picture of tiles (one tile per slice, see `gasToAtlas`) instead of a 3D texture:
 * a field that lives in a 3D Scene's model value must be a pooled picture so that it is kept and freed with the value. Only the way the field
 * is read differs; the old 3D-texture text is unchanged.
 */
export const gasWgsl = (atlas: boolean, sun = false, lamps = false) => /* wgsl */ `
struct F {
  camPos: vec3f, proj: f32,
  camRight: vec3f, fovTan: f32,
  camUp: vec3f, fovRad: f32,
  camFwd: vec3f, orthoHalf: f32,
  shift: vec2f, size: vec2f,
  lo: vec3f, maxSteps: f32,
  hi: vec3f, lightSteps: f32,
  dims: vec3f, time: f32,
  light: vec3f, ambient: f32,
  smoke: vec3f, sigma: f32,
  flameGain: f32, fireSigma: f32, detail: f32, exposure: f32,
  fA: vec4f, fB: vec4f, fC: vec4f, fD: vec4f,
  hide: vec4f,      // hasHide, wantDepth, hideW, hideH
  sparkInfo: vec4f, // count
  pixK: f32, pad0: f32, sunK: f32, pad2: f32,
  sparks: array<vec4f, ${MAX_SPARKS * 2}>,
};
@group(0) @binding(0) var<uniform> u: F;
${atlas ? '@group(0) @binding(1) var vol: texture_2d<f32>;' : '@group(0) @binding(1) var vol: texture_3d<f32>;'}
@group(0) @binding(5) var volSmp: sampler;
@group(0) @binding(2) var outImg: texture_storage_2d<rgba16float, write>;
@group(0) @binding(3) var outDepth: texture_storage_2d<rgba16float, write>;
@group(0) @binding(4) var hideTex: texture_2d<f32>;
${lamps ? LAMP_SAMPLE_WGSL : ''}${
  sun
    ? `// the scene's sun shadow map (same layout as ShadowU in lib/model-render.ts): 1 = the sun reaches this point, 0 = a model is in the way
struct ShadowU { pos: vec4f, right: vec4f, up: vec4f, fwd: vec4f, p: vec4f };
@group(0) @binding(6) var<uniform> shd: ShadowU;
@group(0) @binding(7) var sunTex: texture_depth_2d;
@group(0) @binding(8) var sunSmp: sampler_comparison;
fn sunVis(wp: vec3f) -> f32 {
  if (shd.pos.w < 0.5 || shd.p.z < 0.5) { return 1.0; }
  let hs = shd.right.w; let near = shd.up.w; let far = shd.fwd.w;
  let d = wp - shd.pos.xyz;
  let uv = vec2f(dot(d, shd.right.xyz) / hs * 0.5 + 0.5, 0.5 - dot(d, shd.up.xyz) / hs * 0.5);
  let range = max(far - near, 1e-5);
  let texel = 2.0 * hs / shd.p.y;
  let z = (dot(d, shd.fwd.xyz) - near) / range - texel * 3.0 / range;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || z > 1.0) { return 1.0; }
  return textureSampleCompareLevel(sunTex, sunSmp, uv, z);
}`
    : 'fn sunVis(wp: vec3f) -> f32 { return 1.0; }'
}
const PI = 3.14159265358979;
const DMAX = ${GAS_DMAX.toFixed(1)};
const TMAX = ${GAS_TMAX.toFixed(1)};
${RAY_WGSL}
${FRAME_WGSL}
${SMOKE_LIGHT_WGSL}
fn srgbLin(c: vec3f) -> vec3f { return pow(max(c, vec3f(0.0)), vec3f(2.2)); }
fn linSrgb(c: vec3f) -> vec3f { return pow(max(c, vec3f(0.0)), vec3f(1.0 / 2.2)); }

// the field is a 3D texture (the hardware sampler does the trilinear blend: eight buffer reads per step in a loop made the software GPU
// compiler hang). Outside the box the clamped edge is zero (the outer shell of cells is kept clean) except the floor, which clamps to the first row.
${
  atlas
    ? ATLAS_FIELD_WGSL
    : `fn field(g: vec3f) -> vec2f {
  return textureSampleLevel(vol, volSmp, (g + vec3f(0.5)) / u.dims, 0.0).xy;
}`
}
fn hash3(p: vec3i) -> f32 {
  var h = u32(p.x) * 374761393u + u32(p.y) * 668265263u + u32(p.z) * 2147483647u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  h = h ^ (h >> 16u);
  return f32(h & 16777215u) / 16777216.0;
}
fn vnoise(p: vec3f) -> f32 {
  let i = vec3i(floor(p));
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  let a = mix(mix(hash3(i), hash3(i + vec3i(1, 0, 0)), s.x), mix(hash3(i + vec3i(0, 1, 0)), hash3(i + vec3i(1, 1, 0)), s.x), s.y);
  let b = mix(mix(hash3(i + vec3i(0, 0, 1)), hash3(i + vec3i(1, 0, 1)), s.x), mix(hash3(i + vec3i(0, 1, 1)), hash3(i + vec3i(1, 1, 1)), s.x), s.y);
  return mix(a, b, s.z);
}
fn fbm(p: vec3f) -> f32 { return vnoise(p) * 0.7 + vnoise(p * 2.07 + vec3f(5.2, 1.3, 7.1)) * 0.3; }

fn flameColor(x: f32) -> vec3f {
  var c = mix(srgbLin(u.fA.rgb), srgbLin(u.fB.rgb), smoothstep(0.0, 0.4, x));
  c = mix(c, srgbLin(u.fC.rgb), smoothstep(0.3, 0.75, x));
  c = mix(c, srgbLin(u.fD.rgb), smoothstep(0.7, 1.0, x));
  return c;
}

fn boxHit(ro: vec3f, rd: vec3f) -> vec2f {
  let inv = 1.0 / select(rd, vec3f(1e-6), abs(rd) < vec3f(1e-6));
  let a = (u.lo - ro) * inv;
  let b = (u.hi - ro) * inv;
  let tn = max(max(min(a.x, b.x), min(a.y, b.y)), min(a.z, b.z));
  let tf = min(min(max(a.x, b.x), max(a.y, b.y)), max(a.z, b.z));
  return vec2f(max(tn, 0.0), tf);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= u32(u.size.x) || gid.y >= u32(u.size.y)) { return; }
  let px = vec2f(gid.xy) + vec2f(0.5);
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  var rgb = vec3f(0.0);
  var alpha = 0.0;
  var depthT = 0.0;
  var depthDone = false;
  if (rayAt(px, &ro, &rd)) {
    var hit = boxHit(ro, rd);
    var hideT = 1e9;
    if (u.hide.x > 0.5) {
      let hp = vec2i(vec2f(gid.xy) / u.size * u.hide.zw);
      let d = textureLoad(hideTex, clamp(hp, vec2i(0), vec2i(u.hide.zw) - vec2i(1)), 0);
      if (d.a > 0.5) { hideT = d.r; }
    }
    hit.y = min(hit.y, hideT);
    if (hit.y > hit.x) {
      let cell = (u.hi - u.lo) / u.dims;
      let cmin = min(cell.x, min(cell.y, cell.z));
      let n = clamp(ceil((hit.y - hit.x) / (cmin * 0.75)), 4.0, u.maxSteps);
      let ds = (hit.y - hit.x) / n;
      let jit = hash3(vec3i(vec2i(gid.xy), 7));
      var Tr = 1.0;
      let L = normalize(u.light);
      let invCell = 1.0 / cell;
      let tScale = 2.2 / 0.9;
      for (var i = 0; i < i32(n); i++) {
        let t = hit.x + (f32(i) + jit) * ds;
        let wp = ro + rd * t;
        var g = (wp - u.lo) * invCell - vec3f(0.5);
        // a little noise moves the point we look at: wisps in flames, billows in smoke
        var dis = vec3f(0.0);
        if (u.detail > 0.0) {
          let np = g * 0.55 + vec3f(0.0, -u.time * 2.4, 0.0);
          dis = (vec3f(vnoise(np), vnoise(np + vec3f(17.0, 3.0, 9.0)), vnoise(np + vec3f(5.0, 31.0, 13.0))) - vec3f(0.5)) * (u.detail * 2.4);
        }
        let fv = field(g + dis);
        var dens = fv.x;
        var temp = fv.y;
        if (dens < 0.004 && temp < 0.02) { continue; }
        // fade near the open sides and top so the box edge never shows
        let e = min(min(g.x, u.dims.x - 1.0 - g.x), min(min(g.z, u.dims.z - 1.0 - g.z), u.dims.y - 1.0 - g.y));
        let edge = smoothstep(0.0, 7.0, e);
        dens *= edge;
        temp *= edge;
        if (u.detail > 0.0) {
          let nn = fbm(g * 0.9 + vec3f(0.0, -u.time * 1.6, 0.0));
          dens = dens * (0.55 + 0.9 * nn);
          temp = temp * (0.72 + 0.56 * nn);
        }
        let x = clamp((temp - 0.28) / 1.25, 0.0, 1.0);
        let fire = x * x * (3.0 - 2.0 * x);
        let sigS = dens * u.sigma * (1.0 - 0.7 * fire);
        let emit = flameColor(x) * (pow(x, 1.4) * u.flameGain);
        let sigF = fire * u.fireSigma;
        let sig = sigS + sigF;
        if (sig < 1e-4 && dot(emit, emit) < 1e-6) { continue; }
        // smoke light: sun through the smoke between here and the light, plus the sky
        var lit = u.ambient;
        if (sigS > 0.002) {
          var acc = 0.0;
          for (var k = 1; k <= 4; k++) {
            let lp = g + (L * invCell) * (f32(k) * 2.6 * cmin);
            acc += field(lp).x * 0.7;
          }
          let shadow = exp(-acc * u.sigma * 2.6 * cmin) * sunVis(wp);
          lit = u.ambient + (1.0 - u.ambient) * shadow * (u.sunK * smokePhase(dot(rd, L)));
        }
        let glow = flameColor(clamp(temp / 1.5, 0.0, 1.0)) * (smoothstep(0.25, 0.8, temp) * 0.5);
        let smokeC = srgbLin(u.smoke) * (lit * 1.25)${lamps ? ' + keepHue(srgbLin(u.smoke) * lampAir(wp))' : ''} + glow * 0.5 * clamp(dens, 0.0, 1.0);
        let src = smokeC * sigS + emit;
        let a = 1.0 - exp(-sig * ds);
        let fac = select(ds, a / sig, sig > 1e-5);
        rgb += Tr * src * fac;
        let before = alpha;
        Tr *= exp(-sig * ds);
        alpha = 1.0 - Tr;
        if (!depthDone && alpha > 0.5) {
          depthT = t;
          depthDone = true;
        }
        if (Tr < 0.01) { break; }
      }
      // sparks: small hot specks, additive, behind nothing (drawn over the gas, they are bright)
      let ns = i32(u.sparkInfo.x);
      for (var s = 0; s < ns; s++) {
        let sp = u.sparks[s * 2];
        let rel = sp.xyz - ro;
        let tt = dot(rel, rd);
        if (tt < 0.0 || tt > hideT) { continue; }
        let perp = length(rel - rd * tt);
        let rr = sp.w;
        let fall = exp(-(perp * perp) / (rr * rr));
        let col = flameColor(clamp(u.sparks[s * 2 + 1].x, 0.0, 1.0)) * (u.sparks[s * 2 + 1].y * fall * 2.5);
        rgb += col * Tr;
        alpha = max(alpha, clamp(fall * u.sparks[s * 2 + 1].y, 0.0, 1.0));
      }
    }
  }
  // premultiplied display colour: glow that is brighter than the gas is opaque is also made visible through alpha
  let lum = dot(rgb, vec3f(0.3, 0.55, 0.15));
  let aE = 1.0 - exp(-lum * 1.4);
  let aOut = clamp(1.0 - (1.0 - alpha) * (1.0 - aE), 0.0, 1.0);
  var outc = vec4f(0.0);
  if (aOut > 0.0005) {
    var c = rgb / aOut * u.exposure;
    c = c / (1.0 + c * 0.18);
    outc = vec4f(clamp(linSrgb(c), vec3f(0.0), vec3f(1.0)) * aOut, aOut);
  }
  textureStore(outImg, vec2i(gid.xy), outc);
  if (u.hide.y > 0.5) {
    textureStore(outDepth, vec2i(gid.xy), select(vec4f(0.0), vec4f(depthT, depthT, depthT, 1.0), depthDone));
  }
}
`;

export const GAS_WGSL = gasWgsl(false);

/** Lamp light on smoke, 1 = what Raytraced gives the same lamp and smoke at its first scatter. */
const LAMP_SMOKE_GAIN = 1;
/** Cells of the lamp light volume: about half the gas grid per axis, the longest side at most this. */
const LAMP_GRID_MAX = 48;

/**
 * Lamps in smoke: per cell of a small grid over the gas box, the light the cell sends to the eye (each lamp's arriving light, dimmed by the
 * smoke on the way to the lamp, times `smokePhase`). The march adds it times the smoke colour, so the cost does not grow with the pixels.
 * `shadows` = the lamps' depth layers are bound: models shadow the smoke (one hard compare per cell and lamp).
 */
const lampVolumeWgsl = (shadows: boolean) => /* wgsl */ `
struct LU { lo: vec3f, sigma: f32, hi: vec3f, ortho: f32, dims: vec3f, pad0: f32, camPos: vec3f, p1: f32, camFwd: vec3f, p2: f32 };
@group(0) @binding(0) var<uniform> u: LU;
@group(0) @binding(1) var vol: texture_2d<f32>;
@group(0) @binding(2) var volSmp: sampler;
@group(0) @binding(3) var outL: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(4) var<storage, read> lights: array<vec4f>;
${LAMP_WGSL}
${SMOKE_LIGHT_WGSL}
${ATLAS_FIELD_WGSL}
${
  shadows
    ? `@group(0) @binding(5) var cubes: texture_depth_2d_array;
@group(0) @binding(6) var smpCmp: sampler_comparison;
${FIRE_FACE_WGSL}
// the layers the models are drawn into (see lampVis / sunVis in lib/model-render.ts); a cell of air has no normal, so no offset along one
fn lampSeen(l: Lamp, wp: vec3f) -> f32 {
  if (l.cube < 0.0) { return 1.0; }
  let side = max(lights[0].z, 1.0);
  let d = wp - l.pos;
  if (l.kind == 4u) {
    // a sun's layer: vec4 0 = eye and half width, cone.x = depth range (lib/lights.ts packSunShadow)
    let uv = vec2f(dot(d, l.right) / l.reach * 0.5 + 0.5, 0.5 - dot(d, cross(l.dir, l.right)) / l.reach * 0.5);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { return 1.0; }
    return textureSampleCompareLevel(cubes, smpCmp, uv, i32(l.cube), (dot(d, l.dir) - 4.0 * l.reach / side) / l.cone.x);
  }
  let far = max(l.reach, 1e-3);
  var near = max(l.size * 1.2, 0.02);
  if (l.kind == 3u) { near = 0.05; }
  let ad = abs(d);
  var face = 4u; var neg = d.z < 0.0;
  if (ad.x >= ad.y && ad.x >= ad.z) { face = 0u; neg = d.x < 0.0; }
  else if (ad.y >= ad.z) { face = 2u; neg = d.y < 0.0; }
  if (neg) { face += 1u; }
  let b = fireFaceBasis(face);
  let v = vec3f(dot(d, b[0]), dot(d, b[1]), dot(d, b[2]));
  if (v.z < near || v.z >= far) { return 1.0; }
  let vz = v.z * (1.0 - 3.0 / side);
  let uv = vec2f(v.x / v.z * 0.5 + 0.5, 0.5 - v.y / v.z * 0.5);
  return textureSampleCompareLevel(cubes, smpCmp, uv, i32(l.cube) + i32(face), far * (vz - near) / ((far - near) * vz));
}`
    : 'fn lampSeen(l: Lamp, wp: vec3f) -> f32 { return 1.0; }'
}
// smoke thickness at a world point, scaled as the march does it (faded at the open sides and top), without the noise detail
fn densAt(wp: vec3f) -> f32 {
  let g = (wp - u.lo) / (u.hi - u.lo) * u.dims - vec3f(0.5);
  let e = min(min(g.x, u.dims.x - 1.0 - g.x), min(min(g.z, u.dims.z - 1.0 - g.z), u.dims.y - 1.0 - g.y));
  return field(g).x * smoothstep(0.0, 7.0, e);
}
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let n = vec3u(textureDimensions(outL), textureNumLayers(outL));
  if (gid.x >= n.x || gid.y >= n.y || gid.z >= n.z) { return; }
  let wp = u.lo + (vec3f(gid) + vec3f(0.5)) / vec3f(n) * (u.hi - u.lo);
  // the view ray through this cell: every camera but the flat one looks from its position
  var rd = u.camFwd;
  if (u.ortho < 0.5) { rd = normalize(wp - u.camPos); }
  let cell = (u.hi - u.lo) / u.dims;
  let cmin = min(cell.x, min(cell.y, cell.z));
  var sum = vec3f(0.0);
  // the lamps are the last lights[0].w of the list (fires come first)
  let count = u32(lights[0].x);
  for (var k = count - u32(lights[0].w); k < count; k++) {
    let l = lampAt(k);
    let a = lampIn(l, wp);
    if (a.at <= 1e-6) { continue; }
    let inv = 1.0 / select(a.L, vec3f(1e-6), abs(a.L) < vec3f(1e-6));
    let out3 = max((u.lo - wp) * inv, (u.hi - wp) * inv);
    var len = max(min(out3.x, min(out3.y, out3.z)), 0.0);
    if (l.kind != 4u) { len = min(len, distance(l.pos, wp)); }
    let steps = clamp(ceil(len / (cmin * 2.0)), 1.0, 8.0);
    let ds = len / steps;
    var thick = 0.0;
    for (var i = 0; i < i32(steps); i++) { thick += densAt(wp + a.L * ((f32(i) + 0.5) * ds)); }
    sum += l.col * (a.at * exp(-thick * u.sigma * ds) * smokePhase(dot(rd, a.L)) * lampSeen(l, wp));
  }
  textureStore(outL, vec2i(gid.xy), i32(gid.z), vec4f(sum * ${LAMP_SMOKE_GAIN.toFixed(3)}, 1.0));
}
`;

/** Fill the lamp light volume of one gas in `enc`. The caller gives the texture (and the returned buffer) back after the march was submitted. */
function encodeLampVolume(gpu: NodeGpu, enc: GPUCommandEncoder, o: GasDraw, cu: Record<string, number | number[]>): { texture: GPUTexture; ub: GPUBuffer } {
  const device = gpu.device;
  const lamps = o.lamps!;
  const k = Math.min(0.5, LAMP_GRID_MAX / Math.max(o.nx, o.ny, o.nz));
  const [gx, gy, gz] = [o.nx, o.ny, o.nz].map((n) => Math.max(2, Math.round(n * k)));
  const texture = gpu.scratchTexture({ width: gx, height: gy, layers: gz, format: 'rgba16float', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING, label: 'gas lamp light' });
  const ub = gpu.scratch(80, GPUBufferUsage.UNIFORM, 'gas lamp uniforms');
  const f = new Float32Array(20);
  f.set([...o.lo, o.look.sigma], 0);
  f.set([...o.hi, (cu.proj as number) === 0 ? 1 : 0], 4);
  f.set([o.nx, o.ny, o.nz, o.atlas!.cols], 8);
  f.set([...(cu.camPos as number[]), 0], 12);
  f.set([...(cu.camFwd as number[]), 0], 16);
  device.queue.writeBuffer(ub, 0, f);
  const pipe = gpu.computePipeline(lamps.cube ? 'gas lamp light shadowed' : 'gas lamp light', lampVolumeWgsl(!!lamps.cube));
  const pass = enc.beginComputePass({ label: 'gas lamp light' });
  pass.setPipeline(pipe);
  pass.setBindGroup(
    0,
    device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: ub, size: 80 } },
        { binding: 1, resource: gpu.view(o.atlas!.image.texture) },
        { binding: 2, resource: gasAtlasSampler(device) },
        { binding: 3, resource: gpu.view(texture) },
        { binding: 4, resource: { buffer: lamps.buffer, size: LIGHT_FLOATS * 4 } },
        ...(lamps.cube
          ? [
              { binding: 5, resource: gpu.view(lamps.cube) },
              { binding: 6, resource: sunSamplerFor(device, sunSamplers) },
            ]
          : []),
      ],
    }),
  );
  pass.dispatchWorkgroups(Math.ceil(gx / 4), Math.ceil(gy / 4), Math.ceil(gz / 4));
  pass.end();
  return { texture, ub };
}

const TO_VOLUME_WGSL = /* wgsl */ `
@group(0) @binding(0) var<storage, read> S: array<vec4f>;
@group(0) @binding(1) var vol: texture_storage_3d<rgba16float, write>;
@group(0) @binding(2) var<uniform> dims: vec4u;
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= dims.x || gid.y >= dims.y || gid.z >= dims.z) { return; }
  let s = S[gid.x + dims.x * (gid.y + dims.y * gid.z)];
  textureStore(vol, gid, vec4f(s.x, s.y, 0.0, 0.0));
}
`;

/** The gas field as a flat picture: slice z sits in tile (z % cols, floor(z / cols)), each tile nx by ny cells; channels r = density, g = temperature. */
export interface GasAtlas {
  image: ImageValue;
  cols: number;
}

const atlasSamplers = new WeakMap<GPUDevice, GPUSampler>();

/** The linear clamp sampler the march shader reads a gas atlas with (one per device; the raytracer reads atlases with the same one). */
export function gasAtlasSampler(device: GPUDevice): GPUSampler {
  let smp = atlasSamplers.get(device);
  if (!smp) atlasSamplers.set(device, (smp = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' })));
  return smp;
}

const TO_ATLAS_WGSL = /* wgsl */ `
@group(0) @binding(0) var<storage, read> S: array<vec4f>;
@group(0) @binding(1) var atlas: texture_storage_2d<rgba16float, write>;
@group(0) @binding(2) var<uniform> dims: vec4u;
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= dims.x || gid.y >= dims.y || gid.z >= dims.z) { return; }
  let s = S[gid.x + dims.x * (gid.y + dims.y * gid.z)];
  let tile = vec2u(gid.z % dims.w, gid.z / dims.w);
  textureStore(atlas, vec2u(tile.x * dims.x + gid.x, tile.y * dims.y + gid.y), vec4f(s.x, s.y, 0.0, 0.0));
}
`;

/**
 * Copy a field buffer into a pooled picture of tiles (kept and freed like any picture, so a 3D Model value can carry it). The caller owns
 * the buffer. Tiles are laid out about square so the picture stays within the texture size limit.
 */
export function gasToAtlas(gpu: NodeGpu, field: GPUBuffer, nx: number, ny: number, nz: number, unit: number): GasAtlas {
  const device = gpu.device;
  const maxSide = device.limits.maxTextureDimension2D;
  let cols = Math.min(nz, Math.max(1, Math.round(Math.sqrt((nz * ny) / nx))));
  while (cols * nx > maxSide && cols > 1) cols--;
  const rows = Math.ceil(nz / cols);
  if (rows * ny > maxSide) throw new Error('The fire box is too large for this graphics card. Pick a lower Quality.');
  const image = gpu.alloc(cols * nx, rows * ny, unit, 'rgba16float');
  const dimsBuf = gpu.scratch(16, GPUBufferUsage.UNIFORM, 'gas atlas dims');
  device.queue.writeBuffer(dimsBuf, 0, new Uint32Array([nx, ny, nz, cols]));
  const conv = gpu.computePipeline('gas to atlas', TO_ATLAS_WGSL);
  const enc = device.createCommandEncoder({ label: 'gas to atlas' });
  const pass = enc.beginComputePass();
  pass.setPipeline(conv);
  pass.setBindGroup(
    0,
    device.createBindGroup({
      layout: conv.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: field } },
        { binding: 1, resource: gpu.view(image.texture) },
        { binding: 2, resource: { buffer: dimsBuf, size: 16 } },
      ],
    }),
  );
  pass.dispatchWorkgroups(Math.ceil(nx / 4), Math.ceil(ny / 4), Math.ceil(nz / 4));
  pass.end();
  device.queue.submit([enc.finish()]);
  gpu.releaseScratch(dimsBuf);
  return { image, cols };
}

/** How bright one unit of fire emission is as a light. Chosen so a fire as big as a 1-unit object lights it clearly without blowing it out. */
const FIRE_LIGHT_GAIN = 3;

// One workgroup adds up the whole picture of tiles: where the fire glows (weighted by how much) and how much light it gives, in the colours
// of the flame look. Same temperature -> colour as the march shader's own emission (`emit` in GAS_WGSL). Nothing is read back to the CPU.
const FIRE_LIGHT_WGSL = /* wgsl */ `
struct LU { lo: vec4f, hi: vec4f, dims: vec4f, fA: vec4f, fB: vec4f, fC: vec4f, fD: vec4f, misc: vec4f };
@group(0) @binding(0) var<uniform> u: LU;
@group(0) @binding(1) var vol: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> outL: array<vec4f>;
var<workgroup> sp: array<vec4f, 256>;
var<workgroup> sc: array<vec3f, 256>;
fn srgbLin(c: vec3f) -> vec3f { return pow(max(c, vec3f(0.0)), vec3f(2.2)); }
fn flameColor(x: f32) -> vec3f {
  var c = mix(srgbLin(u.fA.rgb), srgbLin(u.fB.rgb), smoothstep(0.0, 0.4, x));
  c = mix(c, srgbLin(u.fC.rgb), smoothstep(0.3, 0.75, x));
  c = mix(c, srgbLin(u.fD.rgb), smoothstep(0.7, 1.0, x));
  return c;
}
@compute @workgroup_size(256)
fn main(@builtin(local_invocation_index) li: u32) {
  let nx = u32(u.dims.x); let ny = u32(u.dims.y); let nz = u32(u.dims.z); let cols = u32(u.dims.w);
  let total = nx * ny * nz;
  let cell = (u.hi.xyz - u.lo.xyz) / u.dims.xyz;
  var accP = vec4f(0.0);
  var accC = vec3f(0.0);
  for (var i = li; i < total; i += 256u) {
    let x = i % nx; let y = (i / nx) % ny; let z = i / (nx * ny);
    let t = textureLoad(vol, vec2u((z % cols) * nx + x, (z / cols) * ny + y), 0).y;
    let h = clamp((t - 0.28) / 1.25, 0.0, 1.0);
    if (h <= 0.0) { continue; }
    let emit = flameColor(h) * (pow(h, 1.4) * u.misc.x);
    let w = emit.r + emit.g + emit.b;
    accP += vec4f((u.lo.xyz + (vec3f(f32(x), f32(y), f32(z)) + 0.5) * cell) * w, w);
    accC += emit;
  }
  sp[li] = accP;
  sc[li] = accC;
  workgroupBarrier();
  for (var s = 128u; s > 0u; s = s >> 1u) {
    if (li < s) { sp[li] += sp[li + s]; sc[li] += sc[li + s]; }
    workgroupBarrier();
  }
  if (li == 0u) {
    let slot = u32(u.misc.y);
    let mid = (u.lo.xyz + u.hi.xyz) * 0.5;
    let ext = u.hi.xyz - u.lo.xyz;
    let reach = max(ext.x, max(ext.y, ext.z)) * 2.0;
    let w = sp[0].w;
    if (w < 1e-6) {
      outL[1u + slot * ${LIGHT_VEC4}u] = vec4f(mid, reach);
      outL[2u + slot * ${LIGHT_VEC4}u] = vec4f(0.0);
    } else {
      outL[1u + slot * ${LIGHT_VEC4}u] = vec4f(sp[0].xyz / w, reach);
      outL[2u + slot * ${LIGHT_VEC4}u] = vec4f(sc[0] * (cell.x * cell.y * cell.z) * u.misc.z, 0.0);
    }
  }
}
`;

/** What `encodeFireLights` needs of a gas: its picture of tiles, box and look. */
export interface FireLightSource {
  atlas: ImageValue;
  cols: number;
  nx: number;
  ny: number;
  nz: number;
  lo: [number, number, number];
  hi: [number, number, number];
  look: GasLook;
}

/**
 * Fill `buffer` (a storage buffer of LIGHT_FLOATS floats, lib/lights.ts; the caller wrote its header) with one light per fire, from this frame's field,
 * on the graphics card, in `enc` (so it runs before the pass that reads it). Returns scratch buffers to give back after the submit.
 */
export function encodeFireLights(gpu: NodeGpu, enc: GPUCommandEncoder, buffer: GPUBuffer, sources: FireLightSource[]): GPUBuffer[] {
  const device = gpu.device;
  const pipe = gpu.computePipeline('gas fire light', FIRE_LIGHT_WGSL);
  const temp: GPUBuffer[] = [];
  sources.slice(0, MAX_FIRE_LIGHTS).forEach((g, slot) => {
    const ub = gpu.scratch(128, GPUBufferUsage.UNIFORM, 'fire light uniforms');
    const f = new Float32Array(32);
    f.set([...g.lo, 0], 0);
    f.set([...g.hi, 0], 4);
    f.set([g.nx, g.ny, g.nz, g.cols], 8);
    g.look.flame.forEach((c, i) => f.set([...c, 0], 12 + i * 4));
    f.set([g.look.flameGain, slot, FIRE_LIGHT_GAIN, 0], 28);
    device.queue.writeBuffer(ub, 0, f);
    temp.push(ub);
    const pass = enc.beginComputePass({ label: 'gas fire light' });
    pass.setPipeline(pipe);
    pass.setBindGroup(
      0,
      device.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: ub, size: 128 } },
          { binding: 1, resource: gpu.view(g.atlas.texture) },
          { binding: 2, resource: { buffer: buffer, size: LIGHT_FLOATS * 4 } },
        ],
      }),
    );
    pass.dispatchWorkgroups(1);
    pass.end();
  });
  return temp;
}

const volumes = new WeakMap<GPUDevice, { gpu: NodeGpu; key: string; texture: GPUTexture; view: GPUTextureView; sampler: GPUSampler }>();

/** One reusable 3D texture per device (its size follows the box); queue order makes reuse between renders safe. */
function volumeFor(gpu: NodeGpu, nx: number, ny: number, nz: number) {
  const device = gpu.device;
  const key = `${nx}x${ny}x${nz}`;
  let v = volumes.get(device);
  if (!v || v.key !== key) {
    if (v) v.gpu.destroyTexture(v.texture);
    const texture = gpu.createTexture({ label: 'gas volume', size: [nx, ny, nz], dimension: '3d', format: 'rgba16float', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING }, 'gas-volume');
    const sampler = v?.sampler ?? device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', addressModeW: 'clamp-to-edge' });
    v = { gpu, key, texture, view: texture.createView({ dimension: '3d' }), sampler };
    volumes.set(device, v);
  }
  return v;
}

// Gas runs are cleared (device change, project close): free the volume with them (its sampler goes with the device).
onGasRunsCleared((device) => {
  const v = volumes.get(device);
  if (!v) return;
  v.gpu.destroyTexture(v.texture);
  volumes.delete(device);
});

const sunSamplers = new WeakMap<GPUDevice, GPUSampler>();

const UP_WGSL = 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(T, smp, uv, 0.0); }';

function sunSamplerFor(device: GPUDevice, cache: WeakMap<GPUDevice, GPUSampler>): GPUSampler {
  let smp = cache.get(device);
  if (!smp) cache.set(device, (smp = device.createSampler({ compare: 'less-equal', magFilter: 'linear', minFilter: 'linear' })));
  return smp;
}

/** Draw the gas; returns the image (premultiplied, clear background) and optionally the depth. */
export function renderGas(gpu: NodeGpu, o: GasDraw): { image: ImageValue; depth: ImageValue | null } {
  const device = gpu.device;
  const { width: W, height: H, unit } = o.size;
  const scale = Math.min(1, (o.maxSide ?? 800) / Math.max(W, H));
  const wW = Math.max(8, Math.round(W * scale));
  const wH = Math.max(8, Math.round(H * scale));
  const cam = o.camera;
  const cu = cameraUniforms(cam, wW, wH) as Record<string, number | number[]>;
  const f = new Float32Array(FRAME_FLOATS);
  const v3 = (k: string) => cu[k] as number[];
  f.set([...v3('camPos'), cu.proj as number], 0);
  f.set([...v3('camRight'), cu.fovTan as number], 4);
  f.set([...v3('camUp'), cu.fovRad as number], 8);
  f.set([...v3('camFwd'), cu.orthoHalf as number], 12);
  f.set([...(cu.shift as number[]), wW, wH], 16);
  f.set([...o.lo, o.maxSteps ?? 120], 20);
  f.set([...o.hi, 4], 24);
  f.set([o.nx, o.ny, o.nz, o.time], 28);
  f.set([...o.light, o.look.ambient], 32);
  f.set([...o.look.smoke, o.look.sigma], 36);
  f.set([o.look.flameGain, o.look.fireSigma, o.look.detail, o.look.exposure], 40);
  o.look.flame.forEach((c, i) => f.set([...c, 0], 44 + i * 4));
  const hide = o.hide;
  f.set([hide ? 1 : 0, o.wantDepth ? 1 : 0, hide ? hide.width : 1, hide ? hide.height : 1], 60);
  const sparks = (o.sparks ?? []).slice(0, MAX_SPARKS);
  f.set([sparks.length, 0, 0, 0], 64);
  f.set([cu.pixK as number, o.atlas?.cols ?? 0, o.sunStrength ?? 1, 0], 68);
  // sparks start at float 72: the struct above has 17 vec4 before them
  sparks.forEach((s, i) => {
    f.set([s.x, s.y, s.z, s.r], 72 + i * 8);
    f.set([0.62 + s.b * 0.38, s.b, 0, 0], 72 + i * 8 + 4);
  });

  const ub = gpu.scratch(f.byteLength, GPUBufferUsage.UNIFORM, 'gas frame');
  device.queue.writeBuffer(ub, 0, f as BufferSource);
  const img = gpu.alloc(wW, wH, unit, 'rgba16float');
  const depthImg = o.wantDepth ? gpu.alloc(wW, wH, unit, 'rgba16float') : gpu.alloc(1, 1, unit, 'rgba16float');
  const dummy = hide ?? gpu.alloc(1, 1, unit, 'rgba16float');
  const sun = o.atlas ? o.sun : undefined;
  const lit = !!(o.atlas && o.lamps);
  const name = o.atlas ? `gas render atlas${sun ? ' sun' : ''}${lit ? ' lamps' : ''}` : 'gas render';
  const pipe = gpu.computePipeline(name, o.atlas ? gasWgsl(true, !!sun, lit) : GAS_WGSL);

  const enc = device.createCommandEncoder({ label: 'gas render' });
  let volView: GPUTextureView;
  let volSampler: GPUSampler;
  let dimsBuf: GPUBuffer | null = null;
  if (o.atlas) {
    volView = gpu.view(o.atlas.image.texture);
    volSampler = gasAtlasSampler(device);
  } else {
    const vol = volumeFor(gpu, o.nx, o.ny, o.nz);
    volView = vol.view;
    volSampler = vol.sampler;
    dimsBuf = gpu.scratch(16, GPUBufferUsage.UNIFORM, 'gas dims');
    device.queue.writeBuffer(dimsBuf, 0, new Uint32Array([o.nx, o.ny, o.nz, 0]));
    const conv = gpu.computePipeline('gas to volume', TO_VOLUME_WGSL);
    const cpass = enc.beginComputePass();
    cpass.setPipeline(conv);
    cpass.setBindGroup(
      0,
      device.createBindGroup({
        layout: conv.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: o.field! } },
          { binding: 1, resource: vol.view },
          { binding: 2, resource: { buffer: dimsBuf, size: 16 } },
        ],
      }),
    );
    cpass.dispatchWorkgroups(Math.ceil(o.nx / 4), Math.ceil(o.ny / 4), Math.ceil(o.nz / 4));
    cpass.end();
  }
  const lampVol = lit ? encodeLampVolume(gpu, enc, o, cu) : null;
  const pass = enc.beginComputePass();
  pass.setPipeline(pipe);
  pass.setBindGroup(
    0,
    device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: ub, size: f.byteLength } },
        { binding: 1, resource: volView },
        { binding: 5, resource: volSampler },
        { binding: 2, resource: gpu.view(img.texture) },
        { binding: 3, resource: gpu.view(depthImg.texture) },
        { binding: 4, resource: gpu.view(dummy.texture) },
        ...(sun
          ? [
              { binding: 6, resource: { buffer: sun.uniform, size: 80 } },
              { binding: 7, resource: gpu.view(sun.map) },
              { binding: 8, resource: sunSamplerFor(device, sunSamplers) },
            ]
          : []),
        ...(lampVol ? [{ binding: 9, resource: gpu.view(lampVol.texture) }] : []),
      ],
    }),
  );
  pass.dispatchWorkgroups(Math.ceil(wW / 8), Math.ceil(wH / 8));
  pass.end();
  device.queue.submit([enc.finish()]);
  gpu.releaseScratch(ub);
  if (dimsBuf) gpu.releaseScratch(dimsBuf);
  if (lampVol) {
    gpu.releaseScratch(lampVol.ub);
    gpu.releaseScratchTexture(lampVol.texture);
  }

  const out = { width: W, height: H, unit };
  let image = img;
  let depth: ImageValue | null = o.wantDepth ? depthImg : null;
  if (scale < 1) {
    image = gpu.pass({ label: 'gas upscale', size: out, textures: { T: img }, wgsl: UP_WGSL });
    gpu.recycle(img);
    if (depth) {
      const d2 = gpu.pass({ label: 'gas depth upscale', size: out, textures: { T: depth }, format: 'rgba16float', wgsl: UP_WGSL });
      gpu.recycle(depth);
      depth = d2;
    }
  }
  if (!o.wantDepth) gpu.recycle(depthImg);
  if (!hide) gpu.recycle(dummy as ImageValue);
  return { image, depth };
}

export { cameraBasis };
