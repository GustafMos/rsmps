/**
 * The 3D Scene's "Reflections": one flat glossy surface (a polished floor, a wet street, a sea) mirrors what stands on it. The scene is
 * drawn once more, at half size, by the camera mirrored in that surface's plane, with everything under the plane cut away; the surface
 * reads that picture at the same place on the screen, upside down, pushed about by its waves and blurred by its roughness.
 * Which surface: decided by the Material on the wire (plastic or metal with roughness below 0.45, or with a roughness picture) and the
 * shape (flat and level), never by a name. A Mix Material with "Puddles mirror" mirrors whatever its ground is like (each place by its
 * own roughness). The largest one wins; others at the same height mirror with it.
 */
import type { CameraValue, ImageValue, ModelPart, NodeGpu } from '../types';

/** A surface smoother than this mirrors. */
export const MIRROR_ROUGHNESS = 0.45;
/** Flat: no taller than this share of its narrower side (a sea, whose box holds its waves, may be taller). */
const FLAT = 0.06;
const FLAT_SEA = 0.15;

export interface Box {
  min: readonly number[];
  max: readonly number[];
}
export interface Mirror {
  /** Height of the mirroring plane, scene units. */
  height: number;
  /** A point of a surface this far above or below the plane still mirrors. */
  tolerance: number;
  /** The parts that mirror. */
  members: Set<ModelPart>;
}

const glossy = (q: ModelPart): boolean => {
  const m = q.material;
  if (m?.model === 'physical' && m.flags.mirrors && !q.catcher && !q.lampBody && !m.pictureOnly) return true;
  if (m?.model === 'physical' && ((m.phys?.transmission ?? 0) > 0 || m.maps.relief)) return false; // glass, or a surface that is not flat
  return !!m && (m.model === 'pbr' || m.model === 'physical') && !q.catcher && !q.lampBody && !m.pictureOnly && (m.a[0] < MIRROR_ROUGHNESS || !!m.maps.roughnessMap);
};

/** The surface that mirrors, or null: nothing flat and glossy. `boxOf` = a part's box in the scene. */
export function findMirror(parts: readonly ModelPart[], boxOf: (q: ModelPart) => Box): Mirror | null {
  const flat = parts.filter(glossy).flatMap((q) => {
    const b = boxOf(q);
    const [w, h, d] = [0, 1, 2].map((i) => b.max[i] - b.min[i]);
    if (!(Math.min(w, d) > 0) || h > Math.min(w, d) * (q.sea ? FLAT_SEA : FLAT)) return [];
    // a sea mirrors about its calm level, the middle of its box; anything else about its top
    const height = q.sea ? (b.min[1] + b.max[1]) / 2 : b.max[1];
    return [{ q, height, area: w * d, tolerance: q.sea ? h / 2 + 1e-3 : Math.max(1e-3, Math.sqrt(w * d) * 0.002) }];
  });
  if (!flat.length) return null;
  const main = flat.reduce((a, b) => (b.area > a.area ? b : a));
  const near = flat.filter((f) => Math.abs(f.height - main.height) <= main.tolerance);
  return { height: main.height, tolerance: Math.max(...near.map((f) => f.tolerance)), members: new Set(near.map((f) => f.q)) };
}

/** What the mirrored view draws: all that is not the mirror itself and reaches above its plane (lamps and fires stay). */
export function mirroredParts(parts: readonly ModelPart[], mirror: Mirror, boxOf: (q: ModelPart) => Box): ModelPart[] {
  return parts.filter((q) => !mirror.members.has(q) && !q.liquid && !q.volume && !q.catcher && (q.mesh.triangleCount === 0 || boxOf(q).max[1] > mirror.height + mirror.tolerance));
}

/**
 * The camera seen in the plane y = `height`. It is an ordinary camera (nothing is turned inside out): its picture is the reflection
 * upside down, so a point at (u, v) of the main picture reads (u, 1 - v) there.
 */
export function mirroredCamera(cam: CameraValue, height: number): CameraValue {
  const flip = (p: readonly number[]): [number, number, number] => [p[0], 2 * height - p[1], p[2]];
  return { ...cam, position: flip(cam.position), target: flip(cam.target), roll: -cam.roll, shift: [cam.shift[0], -cam.shift[1]] };
}

/** Only a level mirror seen from above, through an ordinary lens. */
export const mirrorSeen = (cam: CameraValue, mirror: Mirror): boolean => (cam.projection === 'perspective' || cam.projection === 'orthographic') && cam.position[1] > mirror.height + mirror.tolerance;

const DOWN = 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0); }';

/** `image` with its chain of smaller copies (for blur), in a scratch texture: give it back with `releaseScratchTexture`. */
export function withMips(gpu: NodeGpu, image: ImageValue): GPUTexture {
  const { width, height } = image;
  const levels = Math.min(7, Math.floor(Math.log2(Math.max(width, height))) + 1);
  const out = gpu.scratchTexture({ width, height, format: 'rgba8unorm', mips: levels, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST, label: 'scene mirror' });
  let prev = image;
  for (let level = 0; level < levels; level++) {
    if (level) {
      const next = gpu.pass({ label: 'scene mirror mip', size: { width: Math.max(1, width >> level), height: Math.max(1, height >> level), unit: 1 }, format: 'rgba8unorm', textures: { src: prev }, wgsl: DOWN });
      if (prev !== image) gpu.recycle(prev);
      prev = next;
    }
    const enc = gpu.device.createCommandEncoder({ label: 'scene mirror mip' });
    enc.copyTextureToTexture({ texture: prev.texture }, { texture: out, mipLevel: level }, [prev.width, prev.height]);
    gpu.device.queue.submit([enc.finish()]);
  }
  if (prev !== image) gpu.recycle(prev);
  return out;
}

/** The model shader's side (needs `fr` and `smpLinear`; group 0 binding 14). `fr.mirror` = mode (1 surfaces mirror, 2 the mirrored view), height, tolerance, levels of the picture. */
export const MIRROR_WGSL = /* wgsl */ `
@group(0) @binding(14) var mirrorTex: texture_2d<f32>;
// the mirrored view is cut at the plane: what lies under it would stand between the camera below and what is mirrored
fn mirrorCut(wp: vec3f) -> bool { return fr.mirror.x > 1.5 && wp.y < fr.mirror.y - fr.mirror.z; }
// the reflection read at uv, blurrier the rougher the surface; premultiplied
fn mirrorRead(uv: vec2f, rough: f32) -> vec4f {
  let lod = clamp(rough * 11.0 - 0.6, 0.0, fr.mirror.w);
  let texel = exp2(lod) / vec2f(textureDimensions(mirrorTex));
  let lo = texel * 0.5;
  var sum = textureSampleLevel(mirrorTex, smpLinear, clamp(uv, lo, 1.0 - lo), lod) * 2.0;
  for (var k = 0; k < 4; k++) {
    let th = f32(k) * 1.5708 + 0.6;
    // drawn out up and down, as reflections on a floor are
    sum += textureSampleLevel(mirrorTex, smpLinear, clamp(uv + vec2f(cos(th), sin(th) * 2.2) * texel, lo, 1.0 - lo), lod);
  }
  return sum / 6.0;
}
// the surface colour with what it mirrors: n = its normal here, level = the plane's, V = toward the camera, scr = place on the screen 0..1
fn mirrorOver(colour: vec3f, base: vec3f, n: vec3f, V: vec3f, scr: vec2f, rough: f32, metal: f32) -> vec3f {
  let tilt = n - vec3f(0.0, 1.0, 0.0);
  let off = vec2f(dot(tilt, fr.camRight.xyz) * 0.35, dot(tilt, fr.camFwd.xyz) * 0.7);
  let at = vec2f(scr.x, 1.0 - scr.y) + clamp(off, vec2f(-0.2), vec2f(0.2));
  // the rougher (the less wet) a floor, the more its reflections are drawn out up and down and soften, without an edge
  let sigma = 0.002 + clamp(rough - 0.03, 0.0, 0.5) * 0.2;
  var sum = vec4f(0.0);
  var total = 0.0;
  for (var j = 0; j < 9; j++) {
    let t = (f32(j) - 4.0) / 2.0;
    let w = exp(-0.5 * t * t);
    sum += mirrorRead(at + vec2f(0.0, t * sigma), rough) * w;
    total += w;
  }
  let r = sum / total;
  if (r.a <= 0.002) { return colour; }
  let ndv = clamp(dot(n, V), 0.0, 1.0);
  let k = mix(clamp(0.07 + 1.5 * pow(1.0 - ndv, 3.0), 0.0, 0.95), 1.0, metal) * (1.0 - smoothstep(0.08, 0.55, rough));
  return mix(colour, r.rgb / r.a * mix(vec3f(1.0), base, metal), k * r.a);
}
`;

/**
 * What a sea mirrors (needs MIRROR_WGSL, RIPPLE_WGSL's `gRippleSlope` and `fr.ripple`). Water seen at a low angle draws reflections out
 * up and down: the many ripples inside a pixel each look at another height. So the mirrored picture is read at many places along the
 * vertical (a bell curve as wide as the ripples are steep) and pushed only a little sideways. Read at one place per pixel, pushed by one
 * normal, it breaks into islands with outlines. `n` = the waves' normal without the ripples. No noise: nothing flickers.
 */
export const SEA_MIRROR_WGSL = /* wgsl */ `
fn mirrorSea(colour: vec3f, n: vec3f, V: vec3f, scr: vec2f, rough: f32) -> vec3f {
  let tilt = n.xz - gRippleSlope * 0.25;
  let right = fr.camRight.xz / max(length(fr.camRight.xz), 1e-4);
  let ahead = fr.camFwd.xz / max(length(fr.camFwd.xz), 1e-4);
  // a slope moves a reflection far up and down, and sideways only as much as the eye looks down on it
  let off = vec2f(clamp(dot(tilt, right) * 0.35 * clamp(V.y * 2.0, 0.1, 1.0), -0.025, 0.025), clamp(dot(tilt, ahead) * 0.4, -0.05, 0.05));
  let sigma = min(0.005 + fr.ripple.x * 0.09 + rough * 0.05, 0.09);
  let size = vec2f(textureDimensions(mirrorTex));
  let lod = clamp(log2(max(sigma * size.y * 4.0 / 19.0, 1.0)), 0.0, fr.mirror.w);
  let lo = exp2(lod) * 0.5 / size;
  let at = vec2f(scr.x, 1.0 - scr.y) + off;
  var sum = vec4f(0.0);
  var total = 0.0;
  for (var k = 0; k < 20; k++) {
    let t = (f32(k) - 9.5) / 9.5 * 2.0;
    let w = exp(-0.5 * t * t);
    sum += textureSampleLevel(mirrorTex, smpLinear, clamp(at + vec2f(0.0, t * sigma), lo, 1.0 - lo), lod) * w;
    total += w;
  }
  let r = sum / total;
  if (r.a <= 0.002) { return colour; }
  let k = clamp(0.07 + 1.5 * pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 3.0), 0.0, 0.95) * (1.0 - smoothstep(0.3, 0.7, rough));
  return mix(colour, r.rgb / r.a, k * r.a);
}
`;

/**
 * A sea's fine ripples (needs `fr`): six short wave trains, bent so they do not line up into a pattern, added to the mesh's normal.
 * A train shorter than a few pixels fades out and what it would have scattered becomes roughness (`gRippleRough`), so far water is
 * calm and soft instead of speckled. Instance flag 2 asks for them; `fr.ripple` = amount, longest length, wind (radians), phase;
 * `fr.ripple2.x` = cycles of the longest in the phase, `.y` = 1 when they need not be whole.
 */
export const RIPPLE_WGSL = /* wgsl */ `
var<private> gRippleRough: f32;
var<private> gRippleSlope: vec2f;
fn rippled(n: vec3f, wp: vec3f, foot: f32) -> vec3f {
  var slope = vec2f(0.0);
  var lost = 0.0;
  let LEN = array<f32, 6>(1.0, 0.73, 0.52, 0.38, 0.27, 0.19);
  let TURN = array<f32, 6>(0.1, -0.75, 0.62, -0.28, 1.25, -1.35);
  for (var i = 0; i < 6; i++) {
    let L = fr.ripple.y * LEN[i];
    let a = fr.ripple.z + TURN[i];
    let d = vec2f(sin(a), -cos(a));
    let side = vec2f(-d.y, d.x);
    let k = 6.2831853 / L;
    var cyc = fr.ripple2.x * inverseSqrt(LEN[i]);
    if (fr.ripple2.y < 0.5) { cyc = round(cyc); }
    // bent along its crests, so each train is a row of short ridges and not one long stripe
    let bend = 1.9 * sin(dot(side, wp.xz) * k * 0.31 + f32(i) * 2.1) + 1.1 * sin(dot(d, wp.xz) * k * 0.23 + f32(i) * 4.7);
    let th = k * dot(d, wp.xz) + bend + f32(i) * 1.3 - 6.2831853 * fract(fr.ripple.w * cyc);
    let steep = fr.ripple.x * 0.085;
    let keep = 1.0 - smoothstep(0.12, 0.45, foot / L);
    slope += d * (cos(th) * steep * keep);
    lost += steep * steep * (1.0 - keep * keep);
  }
  gRippleRough = sqrt(lost) * 0.6;
  gRippleSlope = slope;
  return normalize(n - vec3f(slope.x, 0.0, slope.y) * n.y);
}
`;
