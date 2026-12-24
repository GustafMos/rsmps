import { cameraBasis, PROJECTION_ID, simpleCamera } from './gen-camera';
import { displaceParts } from './mesh-displace';
import { surfaceMaskParts } from './surface-mask-parts';
import { clearGlass } from './surface-near';
import { OVER_UNIFORM_BYTES, overExtraEntries, overShader, overUniformData, overVariantOf, overVariantKey, type OverVariant } from './surface-mask-over';
import { pieceParts } from './mesh-pieces';
import { spunRotation, rgba, rotationZYX, spinPhase } from './gen-common';
import { ModelError, type ParsedModel } from './gen-model';
import { parseModelBytes } from './gen-model-load';
import { PRELUDE } from '../gpu/prelude';
import { deformPhase, deformUniforms, type DeformFeat, type DeformP, deformFeatures } from './gen-deform';
import { physEnvWgsl } from './gen-physical';
import { materialKey, materialRasterData, materialRasterGroup, materialRasterLayout, materialRasterWgsl, MATERIAL_AMBIENT_OFFSET, MATERIAL_RASTER_BYTES } from './gen-material';
import { wrapBounds } from './gen-phys-maps';
import { cameraUniforms, FRAME_WGSL, groundUniforms, pivotedPos, RAY_WGSL, stretchOf, type GroundP, type StretchP } from './gen-3d';
import { skyEvenLight } from './sky';
import { renderRaytraced, rtTracedGases } from './raytrace/rt-render';
import { rtRole } from './raytrace/rt-scene';
import { drawStreaks, renderLiquid } from './liquid/render';
import { drawWet } from './liquid/wet-render';
import { encodeFireLights, renderGas } from './gas/render';
import { addLampAir } from './lamp-air';
import { contactShade } from './contact-shade';
import { findMirror, MIRROR_WGSL, RIPPLE_WGSL, SEA_MIRROR_WGSL, mirroredCamera, mirroredParts, mirrorSeen, withMips } from './scene-mirror';
import { AA_FAST, averaged, encodeHardResolve, encodeLinearResolve, MAP_GRAD_WGSL, Mips, patchWgsl, sharpen, shiftedCamera, signature, type AaPlan } from './scene-aa';
import { SPEC_AA_WGSL, withSpecularAA } from './specular-aa';
import { sunRgb, sunToLinear } from './sun-color';
import { shadowRegion, snapToTexel } from './shadow-region';
import { FIRE_FACE_WGSL, fitSunShadow, LAMP_WGSL, lampsKey, lampsOf, LIGHT_FLOATS, LIGHT_VEC4, MAX_FIRE_LIGHTS, MAX_LIGHTS, packLamps, packSunShadow, shadowLamps, shadowLayerCount, SUN_TAN, type SunShadow } from './lights';
import { drawFog } from './fog';
import type { CameraValue, Host, ImageValue, MaterialValue, ModelPart, NodeGpu, SeaDetail, SkyValue, TimeInfo } from '../types';

/**
 * 3D Model: renders an imported glTF (.glb / self-contained .gltf) or .obj mesh with the same camera system and lighting
 * as `object-3d`. A real rasteriser (vertex + index buffers, 4x MSAA, depth buffer) runs through `ctx.gpu.device`.
 *
 * LIMITS (mentioned in the description too): up to 2,000,000 triangles / 4,000,000 vertices.
 *
 * CACHING. The engine caches node RESULTS, not buffers, and a node must stay stateless (rule 9). Parsing a model and
 * uploading it to the GPU are expensive and the inputs never change between frames, so two WeakMaps hold DERIVED,
 * IMMUTABLE data:
 *   parsed:  ArrayBuffer returned by Host.assetBytes  ->  ParsedModel (or the error it produced)   (WeakMap: CPU memory only)
 *   gpuData: same ArrayBuffer -> vertex/index buffers (a small LRU of at most MAX_GPU_MODELS models / MAX_GPU_MODEL_BYTES)
 * This is safe because (a) both are pure functions of the file bytes (same bytes, same result, so the cache can never
 * change what a render produces) and (b) the host returns the SAME ArrayBuffer object for an asset until it is removed or
 * replaced (assumption stated by the host contract), so a changed file is a new key. GPU buffers are created through
 * ctx.gpu.createBuffer (counted in gpu.stats()) and DESTROYED when a model falls out of the LRU or its device is replaced:
 * nothing waits for garbage collection (Firefox frees the GPU memory behind a dropped wrapper only when it collects it).
 *
 * EXOTIC CAMERAS. Perspective and orthographic are exact. Fisheye, panoramic and cylindrical projections are applied per
 * VERTEX in the vertex shader, so straight triangle edges stay straight between vertices: dense meshes look right, huge
 * triangles distort, and a triangle straddling the panorama's back seam smears across the frame.
 */

const parsed = new WeakMap<ArrayBuffer, ParsedModel | { error: string }>();
interface GpuModel {
  vertex: GPUBuffer;
  index: GPUBuffer;
  wire: GPUBuffer | null;
  /** Number of indices in `wire` (two per line). */
  wireCount: number;
}
interface CachedModel extends GpuModel {
  device: GPUDevice;
  gpu: NodeGpu;
  bytes: number;
  /** Live (per-frame deformed) models only: the interleaved vertex data, kept so a frame rewrites positions and normals in place. */
  staging?: Float32Array;
  /** Surface mask reaches drawn with this mesh (4 numbers per vertex), one buffer per array. */
  reaches?: Map<Float32Array, GPUBuffer>;
  /** Live models: the mesh whose positions and normals the buffer holds now (skips the write when the same mesh is drawn twice). */
  written?: ParsedModel;
}
/** Keyed by the file's ArrayBuffer, or by the key object of a live model (a posed character: its vertices change every frame). */
const gpuData = new Map<object, CachedModel>();
const MAX_GPU_MODELS = 3;
/** Models the multi-part draw (`renderModelParts`) is using right now: never trimmed while its uploads run (they are all used by one submit). */
let framePins: Set<object> | null = null;
/** One key object per `ParsedModel.liveKey` (a posed character of the 3D Scene): its GPU buffers live under it and are rewritten every frame. */
const liveKeys = new Map<string, object>();
const MAX_GPU_MODEL_BYTES = 384 * 1024 * 1024;

function destroyModel(m: CachedModel): void {
  for (const b of [m.vertex, m.index, m.wire, ...(m.reaches?.values() ?? [])]) if (b) m.gpu.destroyBuffer(b);
}

/** Drop the least recently used models until the cache fits (never keep). */
function trimModels(keep: object | null): void {
  let total = 0;
  for (const m of gpuData.values()) total += m.bytes;
  const limit = Math.max(MAX_GPU_MODELS, framePins?.size ?? 0);
  for (const [k, m] of [...gpuData]) {
    if (gpuData.size <= limit && total <= MAX_GPU_MODEL_BYTES) break;
    if (k === keep || framePins?.has(k)) continue;
    total -= m.bytes;
    destroyModel(m);
    gpuData.delete(k);
    for (const [lk, obj] of liveKeys) if (obj === k) liveKeys.delete(lk);
  }
}

interface Pipelines {
  cull: GPURenderPipeline;
  both: GPURenderPipeline;
  wire: GPURenderPipeline;
  frameLayout: GPUBindGroupLayout;
  matLayout: GPUBindGroupLayout;
  /** Group 3 of the clear-glass draw: the picture behind the glass (with mips) and its sampler. */
  behindLayout: GPUBindGroupLayout;
  behindSampler: GPUSampler;
  white: GPUTexture;
  /** The Sky uniform of "no sky" (everything zero, `q.x` = 0). */
  noSky: GPUBuffer;
  /** Shadows off: a zero ShadowU, a 1x1 depth map and the comparison sampler (the frame layout always has them). */
  noShadow: GPUBuffer;
  /** Fire lights off: one zeroed light buffer (count 0). */
  noLights: GPUBuffer;
  dummyDepth: GPUTexture;
  shadowSampler: GPUSampler;
  /** Depth-only pipeline of the sun's shadow map. */
  shadow: GPURenderPipeline;
  /** Stand-ins for "no smoke shadow" (1x1) and "no fire shadow" (a 6 layer 1x1 depth array): the frame layout always has them. */
  noSmoke: GPUTexture;
  dummyCube: GPUTexture;
  /** Depth-only pipeline of the fire's depth cube (null if the device refused it: then no fire shadows). */
  cube: { pipeline: GPURenderPipeline; layout: GPUBindGroupLayout } | null;
  nearest: GPUSampler;
  linear: GPUSampler;
  aniso: GPUSampler;
}
const pipelines = new WeakMap<GPUDevice, Promise<Pipelines>>();

/** Bytes of the Sky uniform: nine vec4 of harmonics, then two vec4. */
const SKY_BYTES = 176;
/** Bytes of the ShadowU uniform: seven vec4. */
const SHADOW_BYTES = 112;
/** Side of the sun's shadow map. */
const SHADOW_MAP = 2048;
/** Side of the smoke shadow picture (512 at final quality) and of one face of the fire's depth cube (512 at final). */
const SMOKE_MAP = 256;
const FIRE_CUBE = 256;
/** Fire shadows are skipped above this many triangles in the solid parts (6 depth passes of the whole scene). */
const FIRE_SHADOW_MAX_TRIANGLES = 300_000;
const MAX_MSAA_BYTES = 700 * 1024 * 1024;
const MAX_WIRE_TRIANGLES = 300_000;

/** Filmic tone map + the sRGB curve (linear HDR in, display 0..1 out); the same curve is in lib/sky.ts `skyToDisplay`. Needs PRELUDE. */
export const TONE_WGSL = /* wgsl */ `
fn skyToDisplay(c: vec3f) -> vec3f {
  let x = max(c, vec3f(0.0));
  let t = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
  return select(1.055 * pow(t, vec3f(1.0 / 2.4)) - 0.055, t * 12.92, t <= vec3f(0.0031308));
}
`;

/** Depth of the fire's cube faces: a perspective of 90 degrees with the near plane at 2% of the reach and the far plane at the reach. */
const FIRE_CUBE_WGSL = /* wgsl */ `
struct Inst { model: mat4x4f, rot: mat4x4f, tint: vec4f, info: vec4f };
@group(0) @binding(0) var<uniform> fu: vec4f;
@group(0) @binding(1) var<storage, read> insts: array<Inst>;
@group(0) @binding(2) var<storage, read> lights: array<vec4f>;
${FIRE_FACE_WGSL}
@vertex fn vs(@location(0) pos: vec3f, @builtin(instance_index) ii: u32) -> @builtin(position) vec4f {
  let wp = (insts[ii].model * vec4f(pos, 1.0)).xyz;
  let at = 1u + u32(fu.y) * ${LIGHT_VEC4}u;
  let lp = lights[at];
  let kind = u32(lights[at + 1u].w);
  if (kind == 4u) {
    // a sun: one orthographic layer (eye and half width, direction, depth range, right axis: lib/lights.ts packSunShadow)
    let dir = lights[at + 2u].xyz;
    let right = lights[at + 4u].xyz;
    var s = wp - lp.xyz;
    var half = lp.w;
    let t = lights[at + 3u];
    // the second layer (sharp shadows): a smaller square around what the camera sees
    if (fu.x > 0.5) { s -= right * t.z + cross(dir, right) * t.w; half = t.y; }
    return vec4f(dot(s, right) / half, dot(s, cross(dir, right)) / half, dot(s, dir) / t.x, 1.0);
  }
  let b = fireFaceBasis(u32(fu.x));
  let d = wp - lp.xyz;
  let v = vec3f(dot(d, b[0]), dot(d, b[1]), dot(d, b[2]));
  let far = max(lp.w, 1e-3);
  // a lamp's near plane: nothing inside its own glowing size blocks it (so a bulb mesh can sit around it)
  var near = far * 0.02;
  if (kind == 3u) { near = 0.05; } else if (kind > 0u) { near = max(lights[at + 2u].w * 1.2, 0.02); }
  return vec4f(v.x, v.y, far * (v.z - near) / (far - near), v.z);
}
`;

const SHADER = /* wgsl */ `
${PRELUDE}
${SPEC_AA_WGSL}${MAP_GRAD_WGSL}${FIRE_FACE_WGSL}
struct Frame {
  model: mat4x4f,
  rot: mat4x4f,
  camPos: vec4f,    // xyz, w = projection id
  camRight: vec4f,  // xyz, w = tan(fov/2)
  camUp: vec4f,     // xyz, w = fov in radians
  camFwd: vec4f,    // xyz, w = ortho half size
  view: vec4f,      // short/width, short/height, 2*shiftX, 2*shiftY
  depth: vec4f,     // near, far, wire depth nudge, how much of the sun is taken away (3D Scene "Sunlight": 0 = all of it shines)
  light: vec4f,     // xyz toward the light (world), w = ambient
  shade: vec4f,     // specular, gloss, cel bands (0 = smooth), shading (0 smooth, 1 flat, 2 unlit)
  tint: vec4f,      // rgb, a
  opts: vec4f,      // colour mode (0 model, 1 tint, 2 override), nearest texture, antialiasing: size of the pictures' filter footprint (0 = not filtered), specular (0 / 1)
  wire: vec4f,
  dfOrg: vec4f,     // deform: object position, object scale
  dfFit: vec4f,     // deform: model centre, fit scale
  dfA: vec4f,       // noise amount, noise scale, noise angle, picture amount
  dfB: vec4f,       // inflate, twist (rad per unit), bend, taper
  dfC: vec4f,       // morph, melt, explode, low-fi grid (cells across the screen, 0 = off)
  dfFlags: vec4f,   // x: bit set of the compiled-in features (0 = no deform at all); yzw: Scale X / Y / Z (0 = none)
  objc: vec4f,      // object centre in the world (xyz) and object scale (w): the object-space frame of materials
  mirror: vec4f,    // Reflections (lib/scene-mirror.ts): 0 off / 1 surfaces mirror / 2 the mirrored view, plane height, tolerance, picture levels
  ripple: vec4f,    // a sea's fine ripples (lib/scene-mirror.ts): amount, longest length, wind, phase
  ripple2: vec4f,   // cycles of the longest ripple in the phase, 1 = per second
  psx: vec4f,       // Retro 3D: lines the corners snap to (0 = off), texture warp 0..1, light per corner (0 / 1), 0
  sunCol: vec4f,    // the sun's colour (3D Scene "Sun color") as picked
  sunLin: vec4f,    // and in linear light
};
// One entry per drawn copy of a mesh (GPU instancing): the part's own matrices, tint and shading. A single model is a list of one.
// info: colour mode (0 model, 1 tint, 2 override), shading (0 smooth, 1 flat, 2 unlit), catcher (1 = draws only shadow and fire light), 0
struct Inst { model: mat4x4f, rot: mat4x4f, tint: vec4f, info: vec4f };
@group(0) @binding(9) var<storage, read> insts: array<Inst>;
struct Mat { color: vec4f, info: vec4f, speck: vec4f };  // info: alphaMode (0 opaque, 1 cutout), cutoff, hasTexture, has UV coordinates; speck: amount, cell size (scene units)
@group(0) @binding(0) var<uniform> fr: Frame;
@group(0) @binding(1) var smpNearest: sampler;
@group(0) @binding(2) var smpLinear: sampler;
@group(0) @binding(3) var dmap: texture_2d<f32>;
// The Sky wire (lib/sky.ts): nine light colours for soft light from all round, a panorama with a mip chain for reflections.
// sk.p = strength, cos(turn), sin(turn), mips - 1;  sk.q = on (0 / 1), reflectivity at a straight look, roughness 0..1, how much of the node's own light is added.
struct SkyU { sh: array<vec4f, 9>, p: vec4f, q: vec4f };
@group(0) @binding(4) var<uniform> sk: SkyU;
@group(0) @binding(5) var skyTex: texture_2d<f32>;
// Real cast shadows (3D Scene "Shadows"): the sun's depth map and the orthographic light camera that made it.
// pos = light camera position (w = on), right / up / fwd = its axes (w = half size, near, far), p = softness 0..1, map size in texels,
// the Shadows switch (1 = models shadow each other; 0 = catchers only), smoke map bound (1 = yes).
// t = the tight map's camera position (w = its half size: same axes, near and far); q = tight map bound, sharp shadows asked,
// widest blur in scene units, tangent of the sun's half angle.
struct ShadowU { pos: vec4f, right: vec4f, up: vec4f, fwd: vec4f, p: vec4f, t: vec4f, q: vec4f };
@group(0) @binding(6) var<uniform> shd: ShadowU;
@group(0) @binding(7) var shadowTex: texture_depth_2d;
@group(0) @binding(8) var smpCmp: sampler_comparison;
// "Shadow detail: Sharp": a second sun map, tight around what the camera sees (lib/shadow-region.ts).
@group(0) @binding(13) var nearTex: texture_depth_2d;
// this pixel's own turn of the sample discs (set before any sharp lookup)
var<private> gTurn: f32;
fn screenNoise(frag: vec2f) -> f32 { return fract(52.9829189 * fract(dot(frag, vec2f(0.06711056, 0.00583715)))); }
// 1 = in the light, 0 = in shadow: a soft (PCF) lookup with a bias that grows with the slope and the blur, so no acne and little peter-panning.
fn shadowVis(wp: vec3f, n: vec3f, L: vec3f, frag: vec2f) -> f32 {
  gTurn = screenNoise(frag) * 6.2831853;
  // shd.p.z = the scene's Shadows switch: with it off only a catcher (3D Object "Catch light and shadows") sees the shadows
  if (shd.p.z < 0.5) { return 1.0; }
  return shadowRaw(wp, n, L, frag, 0.0);
}
// The smoke's shadow (a Smoke & Fire 3D in the scene): a small picture in the sun camera's frame, r = how much light the smoke lets through,
// g / b = depth (the same 0..1 as the sun map) where the smoke starts / ends. shd.p.w = 1 when it is bound. Things on the sun side of the smoke stay lit.
@group(0) @binding(11) var smokeTex: texture_2d<f32>;
fn smokeVis(wp: vec3f) -> f32 {
  if (shd.p.w < 0.5) { return 1.0; }
  let half = shd.right.w; let near = shd.up.w; let far = shd.fwd.w;
  let d = wp - shd.pos.xyz;
  let uv = vec2f(dot(d, shd.right.xyz) / half * 0.5 + 0.5, 0.5 - dot(d, shd.up.xyz) / half * 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { return 1.0; }
  let z = (dot(d, shd.fwd.xyz) - near) / max(far - near, 1e-5);
  let s = textureSampleLevel(smokeTex, smpLinear, uv, 0.0);
  if (s.r > 0.9999) { return 1.0; }
  return mix(1.0, s.r, smoothstep(s.g, max(s.b, s.g + 1e-3), z));
}
// extra = more depth bias in shadow-map texels: a catcher receives shadows on a flat sheet that is also in the map, so it needs more.
fn shadowRaw(wp: vec3f, n: vec3f, L: vec3f, frag: vec2f, extra: f32) -> f32 {
  if (shd.q.y > 0.5) { return sunSharp(wp, n, frag, extra) * smokeVis(wp); }
  return sunMap(wp, n, L, frag, extra) * smokeVis(wp);
}
// One sun map, sharp: the bias follows the surface's own plane, so it stays about a texel however wide the blur (things touch their
// shadow); the blur is in scene units, small where the thing in the way is near the surface and wider farther from it.
fn sunTap(map: texture_depth_2d, eye: vec4f, wp: vec3f, n: vec3f, extra: f32) -> f32 {
  let half = eye.w; let near = shd.up.w; let range = max(shd.fwd.w - near, 1e-5);
  let size = shd.p.y;
  let texel = 2.0 * half / size;
  var nf = n;
  if (dot(nf, shd.fwd.xyz) > 0.0) { nf = -nf; }
  let d = wp + nf * texel - eye.xyz;
  let uv = vec2f(dot(d, shd.right.xyz) / half * 0.5 + 0.5, 0.5 - dot(d, shd.up.xyz) / half * 0.5);
  let z = (dot(d, shd.fwd.xyz) - near) / range;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || z > 1.0) { return 1.0; }
  let nl = vec3f(dot(nf, shd.right.xyz), dot(nf, shd.up.xyz), dot(nf, shd.fwd.xyz));
  let nz = min(nl.z, -0.2);
  let grad = vec2f(-nl.x, nl.y) / nz * (2.0 * half / range);
  let bias = texel * (0.7 + 0.5 * min(length(nl.xy) / -nz, 3.0) + extra) / range;
  let widest = max(shd.q.z, 1.2 * texel);
  var zsum = 0.0; var zn = 0.0;
  for (var k = 0; k < 16; k++) {
    let fk = f32(k) + 0.5;
    let th = fk * 2.399963 + gTurn;
    // closer together toward the middle, the first straight at the sun (as in lampVis)
    let off = vec2f(cos(th), sin(th)) * (f32(k) / 15.0) * widest / (2.0 * half);
    let s = textureLoad(map, vec2i(clamp((uv + off) * size, vec2f(0.0), vec2f(size - 1.0))), 0);
    let tilt = dot(grad, off);
    if (s < z + tilt - bias) { zsum += s - tilt; zn += 1.0; }
  }
  if (zn == 0.0) { return 1.0; }
  let wide = clamp((z - zsum / zn) * range * shd.q.w, 1.2 * texel, widest) / (2.0 * half);
  var sum = 0.0;
  for (var k = 0; k < 24; k++) {
    let fk = f32(k) + 0.5;
    let th = fk * 2.399963 + gTurn;
    let off = vec2f(cos(th), sin(th)) * sqrt(fk / 24.0) * wide;
    sum += textureSampleCompareLevel(map, smpCmp, uv + off, z + dot(grad, off) - bias);
  }
  return sum / 24.0;
}
// The tight map where it covers the point, fading into the whole-scene map at its rim.
fn sunSharp(wp: vec3f, n: vec3f, frag: vec2f, extra: f32) -> f32 {
  if (shd.pos.w < 0.5) { return 1.0; }
  gTurn = screenNoise(frag) * 6.2831853;
  let wide = vec4f(shd.pos.xyz, shd.right.w);
  if (shd.q.x > 0.5) {
    let d = wp - shd.t.xyz;
    let m = max(abs(dot(d, shd.right.xyz)), abs(dot(d, shd.up.xyz))) / shd.t.w;
    if (m < 1.0) {
      let v = sunTap(nearTex, shd.t, wp, n, extra);
      let w = smoothstep(0.85, 1.0, m);
      if (w <= 0.0) { return v; }
      return mix(v, sunTap(shadowTex, wide, wp, n, extra), w);
    }
  }
  return sunTap(shadowTex, wide, wp, n, extra);
}
fn sunMap(wp: vec3f, n: vec3f, L: vec3f, frag: vec2f, extra: f32) -> f32 {
  if (shd.pos.w < 0.5) { return 1.0; }
  let half = shd.right.w; let near = shd.up.w; let far = shd.fwd.w;
  let size = shd.p.y;
  let texel = 2.0 * half / size;
  let ndl = clamp(dot(n, L), 0.0, 1.0);
  let rt = 1.5 + 14.0 * shd.p.x;
  let q = wp + n * texel * (1.5 + 2.0 * (1.0 - ndl));
  let d = q - shd.pos.xyz;
  let uv = vec2f(dot(d, shd.right.xyz) / half * 0.5 + 0.5, 0.5 - dot(d, shd.up.xyz) / half * 0.5);
  let range = max(far - near, 1e-5);
  let tanT = min(sqrt(max(1.0 - ndl * ndl, 0.0)) / max(ndl, 0.15), 3.0);
  let z = (dot(d, shd.fwd.xyz) - near) / range - texel * (1.0 + rt * tanT + extra) / range;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || z > 1.0) { return 1.0; }
  let ign = fract(52.9829189 * fract(dot(frag, vec2f(0.06711056, 0.00583715))));
  var sum = 0.0;
  for (var k = 0; k < 24; k++) {
    let fk = f32(k) + 0.5;
    let r = sqrt(fk / 24.0) * rt / size;
    let th = fk * 2.399963 + ign * 6.2831853;
    sum += textureSampleCompareLevel(shadowTex, smpCmp, uv + vec2f(cos(th), sin(th)) * r, z);
  }
  return sum / 24.0;
}
// Fire lights (a Smoke & Fire 3D / Explosion 3D inside the scene) and lamps (3D Light): one list, see lib/lights.ts. A fire's place and colour are
// summed on the graphics card from this frame's fire. lights[0].y = 1 when the biggest fire (light 0) casts shadows: lights[0].z = side of
// a cube face; the cubes (6 depth layers each, see FIRE_CUBE_WGSL: the fire's first, then the lamps') are bound at 12.
@group(0) @binding(10) var<storage, read> lights: array<vec4f>;
@group(0) @binding(12) var fireCube: texture_depth_2d_array;
${LAMP_WGSL}
// 1 = the fire reaches this point, 0 = something is in the way. Four soft compare reads of the face the point lies in, with a bias along the normal.
fn fireVis(wp: vec3f, n: vec3f, lp: vec4f) -> f32 {
  if (lights[0].y < 0.5) { return 1.0; }
  let far = max(lp.w, 1e-3);
  let near = far * 0.02;
  let d0 = wp - lp.xyz;
  let a0 = abs(d0);
  let texel = 2.0 * max(a0.x, max(a0.y, a0.z)) / max(lights[0].z, 1.0);
  let ndl = clamp(dot(n, -normalize(d0 + vec3f(1e-6))), 0.0, 1.0);
  let d = d0 + n * texel * (1.5 + 2.5 * (1.0 - ndl));
  let ad = abs(d);
  var face = 4u; var vz = ad.z; var neg = d.z < 0.0;
  if (ad.x >= ad.y && ad.x >= ad.z) { face = 0u; vz = ad.x; neg = d.x < 0.0; }
  else if (ad.y >= ad.z) { face = 2u; vz = ad.y; neg = d.y < 0.0; }
  if (neg) { face += 1u; }
  if (vz < near || vz >= far) { return 1.0; }
  let b = fireFaceBasis(face);
  let v = vec2f(dot(d, b[0]), dot(d, b[1]));
  let uv = vec2f(v.x / vz * 0.5 + 0.5, 0.5 - v.y / vz * 0.5);
  let zr = far * (vz - near) / ((far - near) * vz);
  let o = 0.75 / max(lights[0].z, 1.0);
  var sum = textureSampleCompareLevel(fireCube, smpCmp, uv + vec2f(-o, -o), i32(face), zr);
  sum += textureSampleCompareLevel(fireCube, smpCmp, uv + vec2f(o, -o), i32(face), zr);
  sum += textureSampleCompareLevel(fireCube, smpCmp, uv + vec2f(-o, o), i32(face), zr);
  sum += textureSampleCompareLevel(fireCube, smpCmp, uv + vec2f(o, o), i32(face), zr);
  return sum * 0.25;
}
struct FireLit { d: vec3f, s: vec3f, ld: vec3f, ls: vec3f };
// ---- lamps' shadows: the lamp has a size, so the shadow is sharp where it touches and soft far from what casts it
struct CubeAt { face: u32, uv: vec2f, z: f32 }
// The direction d0 from the lamp, followed to the receiver's own plane (no acne however wide the blur): its face, place and depth.
fn cubeAt(d0: vec3f, n: vec3f, plane: f32, vz0: f32, near: f32, far: f32) -> CubeAt {
  let ad = abs(d0);
  var face = 4u; var neg = d0.z < 0.0;
  if (ad.x >= ad.y && ad.x >= ad.z) { face = 0u; neg = d0.x < 0.0; }
  else if (ad.y >= ad.z) { face = 2u; neg = d0.y < 0.0; }
  if (neg) { face += 1u; }
  let b = fireFaceBasis(face);
  let v = vec3f(dot(d0, b[0]), dot(d0, b[1]), dot(d0, b[2]));
  let nd = dot(n, d0);
  var t = vz0 / max(v.z, 1e-5);
  if (abs(nd) > 1e-5) { t = plane / nd; }
  let vz = clamp(v.z * t, vz0 * 0.6, vz0 * 1.4);
  let inv = 1.0 / max(v.z, 1e-5);
  return CubeAt(face, vec2f(v.x * inv * 0.5 + 0.5, 0.5 - v.y * inv * 0.5), far * (vz - near) / ((far - near) * vz));
}
// A sun's shadow: its one orthographic layer (two with sharp shadows); sharp where the thing touches, softer with the distance to what is in the way.
fn sunLayerVis(l: Lamp, wp: vec3f, n: vec3f, eye: vec3f, half: f32, layer: i32) -> f32 {
  let side = max(lights[0].z, 1.0);
  let range = l.cone.x;
  let up = cross(l.dir, l.right);
  let texel = 2.0 * half / side;
  let sharp = shd.q.y > 0.5;
  var nf = n;
  if (dot(nf, l.dir) > 0.0) { nf = -nf; }
  let d = wp + nf * texel * select(1.5, 1.0, sharp) - eye;
  let uv = vec2f(dot(d, l.right) / half * 0.5 + 0.5, 0.5 - dot(d, up) / half * 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { return 1.0; }
  let ndl = clamp(dot(nf, -l.dir), 0.0, 1.0);
  let slope = min(sqrt(max(1.0 - ndl * ndl, 0.0)) / max(ndl, 0.15), 3.0);
  let spread = l.size * ${SUN_TAN};
  let z = dot(d, l.dir) / range;
  var turn = fract(52.9829189 * fract(dot(wp.xy + wp.zz, vec2f(67.11056, 58.3715)))) * 6.2831853;
  // sharp: the bias follows the surface's own plane instead of growing with the blur
  var grad = vec2f(0.0);
  var bias = 0.0;
  if (sharp) {
    turn = gTurn;
    let nl = vec3f(dot(nf, l.right), dot(nf, up), dot(nf, l.dir));
    let nz = min(nl.z, -0.2);
    grad = vec2f(-nl.x, nl.y) / nz * (2.0 * half / range);
    bias = texel * (0.7 + 0.5 * min(length(nl.xy) / -nz, 3.0)) / range;
  }
  // what is in the way, on average
  var zsum = 0.0; var zn = 0.0;
  let look = max(spread * range * 0.5 / (2.0 * half), 2.0 / side);
  for (var k = 0; k < 8; k++) {
    let fk = f32(k) + 0.5;
    let th = fk * 2.399963 + turn;
    let px = vec2i(clamp((uv + vec2f(cos(th), sin(th)) * sqrt(fk / 8.0) * look) * side, vec2f(0.0), vec2f(side - 1.0)));
    let s = textureLoad(fireCube, px, layer, 0);
    if (sharp) {
      let tilt = dot(grad, vec2f(px) / side + 0.5 / side - uv);
      if (s < z + tilt - bias) { zsum += s - tilt; zn += 1.0; }
    } else if (s < z - texel * (1.0 + slope * (1.0 + length(vec2f(px) / side - uv) * side)) / range) { zsum += s; zn += 1.0; }
  }
  var wide = 1.2 / side;
  if (zn > 0.0) { wide = clamp((z - zsum / zn) * range * spread / (2.0 * half), 1.2 / side, 0.08); }
  let rt = wide * side;
  let zz = z - texel * (1.0 + rt * slope) / range;
  var sum = 0.0;
  for (var k = 0; k < 16; k++) {
    let fk = f32(k) + 0.5;
    let th = fk * 2.399963 + turn;
    let off = vec2f(cos(th), sin(th)) * sqrt(fk / 16.0) * wide;
    sum += textureSampleCompareLevel(fireCube, smpCmp, uv + off, layer, select(zz, z + dot(grad, off) - bias, sharp));
  }
  return sum / 16.0;
}
fn sunVis(l: Lamp, wp: vec3f, n: vec3f) -> f32 {
  let layer = i32(l.cube);
  // the tight layer (sharp shadows): cone.y = its half width, cone.z / .w = how far it sits along the right / up axes
  if (l.cone.y > 0.0) {
    let eye = l.pos + l.right * l.half.x + cross(l.dir, l.right) * l.half.y;
    let d = wp - eye;
    let m = max(abs(dot(d, l.right)), abs(dot(d, cross(l.dir, l.right)))) / l.cone.y;
    if (m < 1.0) {
      let v = sunLayerVis(l, wp, n, eye, l.cone.y, layer + 1);
      let w = smoothstep(0.85, 1.0, m);
      if (w <= 0.0) { return v; }
      return mix(v, sunLayerVis(l, wp, n, l.pos, l.reach, layer), w);
    }
  }
  return sunLayerVis(l, wp, n, l.pos, l.reach, layer);
}
fn lampVis(l: Lamp, wp: vec3f, n: vec3f) -> f32 {
  if (l.cube < 0.0) { return 1.0; }
  if (l.kind == 4u) { return sunVis(l, wp, n); }
  let far = max(l.reach, 1e-3);
  var near = max(l.size * 1.2, 0.02);
  if (l.kind == 3u) { near = 0.05; }
  let side = max(lights[0].z, 1.0);
  let dw = wp - l.pos;
  let texel = 2.0 * max(abs(dw.x), max(abs(dw.y), abs(dw.z))) / side;
  var nf = n;
  if (dot(nf, dw) > 0.0) { nf = -nf; }
  let d = dw + nf * texel * 1.5;
  let ad = abs(d);
  let vz = max(ad.x, max(ad.y, ad.z));
  if (vz < near || vz >= far) { return 1.0; }
  let dist = max(length(d), 1e-5);
  let q = d / dist;
  let axis = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(q.x) > 0.8);
  let t1 = normalize(cross(q, axis));
  let t2 = cross(q, t1);
  let plane = dot(nf, d);
  let wide = l.size / dist;
  let base = i32(l.cube);
  // what is in the way, on average (none: fully lit). Sharp shadows: more places, turned per pixel, so the width has no steps
  let sharp = shd.q.y > 0.5;
  var looks = 8; var taps = 16;
  if (sharp) { looks = 16; taps = 24; }
  var zsum = 0.0; var zn = 0.0;
  for (var k = 0; k < looks; k++) {
    let fk = f32(k) + 0.5;
    let th = fk * 2.399963 + select(0.0, gTurn, sharp);
    // sharp: closer together toward the middle, the first straight at the lamp (a thin thing near the surface is otherwise missed by some
    // pixels and not by others, which left a grid of lit dots inside its shadow)
    var out = sqrt(fk / f32(looks));
    if (sharp) { out = f32(k) / f32(looks - 1); }
    let cz = cubeAt(q + (t1 * cos(th) + t2 * sin(th)) * out * wide, nf, plane, vz, near, far);
    let px = vec2i(clamp(cz.uv * side, vec2f(0.0), vec2f(side - 1.0)));
    let z = textureLoad(fireCube, px, base + i32(cz.face), 0);
    if (z < cz.z) { zsum += near * far / (far - z * (far - near)); zn += 1.0; }
  }
  if (zn == 0.0) { return 1.0; }
  let zb = max(zsum / zn, near);
  let ang = clamp(wide * (vz - zb) / zb, 1.2 / side, max(wide, 1.2 / side) * 2.0);
  var turn = fract(52.9829189 * fract(dot(wp.xy + wp.zz, vec2f(67.11056, 58.3715)))) * 6.2831853;
  if (sharp) { turn = gTurn; }
  var sum = 0.0;
  for (var k = 0; k < taps; k++) {
    let fk = f32(k) + 0.5;
    let th = fk * 2.399963 + turn;
    let c = cubeAt(q + (t1 * cos(th) + t2 * sin(th)) * sqrt(fk / f32(taps)) * ang, nf, plane, vz, near, far);
    sum += textureSampleCompareLevel(fireCube, smpCmp, c.uv, base + i32(c.face), c.z);
  }
  return sum / f32(taps);
}
// One lamp on a surface: matte light (times the surface colour) and highlight.
fn lampLight(k: u32, wp: vec3f, n: vec3f, V: vec3f, r: ptr<function, FireLit>) {
  let l = lampAt(k);
  let a = lampIn(l, wp);
  let face = dot(n, a.L);
  let ndl = max((face + a.wrap) / (1.0 + a.wrap), 0.0);
  if (a.at * ndl <= 1e-5) { return; }
  let vis = lampVis(l, wp, n);
  (*r).ld += l.col * (a.at * ndl * vis);
  let Hf = normalize(a.L + V);
  (*r).ls += l.col * (a.at * vis * pow(max(dot(n, Hf), 0.0), fr.shade.y) * select(1.0, 0.0, face <= 0.0));
}
fn fireLight(wp: vec3f, n: vec3f, V: vec3f) -> FireLit {
  var r = FireLit(vec3f(0.0), vec3f(0.0), vec3f(0.0), vec3f(0.0));
  let count = u32(lights[0].x);
  for (var k = 0u; k < count; k++) {
    let lp = lights[1u + k * ${LIGHT_VEC4}u];
    let c1 = lights[2u + k * ${LIGHT_VEC4}u];
    if (c1.w > 0.5) { lampLight(k, wp, n, V, &r); continue; }
    let lc = c1.rgb;
    let to = lp.xyz - wp;
    let d2 = dot(to, to);
    let soft = lp.w * 0.06;
    let cut = clamp(1.0 - d2 / (lp.w * lp.w), 0.0, 1.0);
    let at = cut * cut / (d2 + soft * soft);
    let Lf = to * inverseSqrt(max(d2, 1e-6));
    let ndl = max(dot(n, Lf), 0.0);
    var vis = 1.0;
    if (k == 0u) { vis = fireVis(wp, n, lp); }
    r.d += lc * (at * ndl * vis);
    let Hf = normalize(Lf + V);
    r.s += lc * (at * vis * pow(max(dot(n, Hf), 0.0), fr.shade.y) * select(1.0, 0.0, ndl <= 0.0));
  }
  return r;
}
// Lamps add in linear light (as the raytraced picture does): a surface colour times what falls on it, on top of the picture so far.
fn addLamps(col: vec3f, base: vec3f, fl: FireLit) -> vec3f {
  if (max(fl.ld.r, max(fl.ld.g, fl.ld.b)) <= 0.0) { return col; }
  return linearToSrgb(clamp(srgbToLinear(col) + srgbToLinear(base) * fl.ld + fl.ls * (0.25 * fr.shade.x), vec3f(0.0), vec3f(1.0)));
}
@group(1) @binding(0) var<uniform> mt: Mat;
@group(1) @binding(1) var baseTex: texture_2d<f32>;
${MIRROR_WGSL}${RIPPLE_WGSL}${SEA_MIRROR_WGSL}
struct VIn { @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) col: vec4f };
struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) wpos: vec3f,
  @location(1) wnrm: vec3f,
  @location(2) uv: vec2f,
  @location(3) col: vec4f,
  @location(4) @interpolate(flat) inst: u32,
  // Retro 3D: the same places blended across the screen without perspective, and the light worked out at the corners
  @location(5) @interpolate(linear) uvA: vec2f,
  @location(6) @interpolate(linear) wposA: vec3f,
  @location(7) vSun: f32,
  @location(8) vLamp: vec3f,
  @location(9) vFire: vec3f,
};
fn warpUv(i: VOut) -> vec2f { return mix(i.uv, i.uvA, fr.psx.y); }
fn warpPos(i: VOut) -> vec3f { return mix(i.wpos, i.wposA, fr.psx.y); }
// A part's speckle: cells fixed in the scene, projected along the axis the face looks down most, so they stay square on any size of
// ground and never repeat. Each cell has its own tone, over slightly lighter and darker patches of 8 x 8 cells.
fn speckHash(c: vec2i, k: i32) -> f32 {
  var h = bitcast<u32>(c.x) * 0x8da6b343u + bitcast<u32>(c.y) * 0xd8163841u + bitcast<u32>(k) * 0xcb1ab31fu;
  h = (h ^ (h >> 13u)) * 0x5bd1e995u;
  return f32((h ^ (h >> 15u)) & 1023u) / 1023.0;
}
fn speckTone(p: vec3f, dx: vec3f, dy: vec3f) -> f32 {
  if (mt.speck.x <= 0.0) { return 1.0; }
  let size = max(mt.speck.y, 1e-6);
  let g = abs(cross(dx, dy));
  let q = p / size;
  var at = q.xz;
  var axis = 0;
  if (g.x > g.y && g.x > g.z) { at = q.zy; axis = 1; } else if (g.z > g.y) { at = q.xy; axis = 2; }
  let cell = vec2i(floor(at));
  var v = 0.75 * speckHash(cell, axis) + 0.25 * speckHash(vec2i(floor(at / 8.0)), axis + 3);
  // cells smaller than a pixel would shimmer: they go over into their average
  v = mix(v, 0.5, clamp(max(length(dx), length(dy)) / size - 0.7, 0.0, 1.0));
  return 1.0 - 0.7 * mt.speck.x * (1.0 - v);
}
// "Vertex light": the sun, the lamps (no shadows of their own) and a fire on one corner; the pixels between blend the three corners.
fn cornerLight(wp: vec3f, wn: vec3f, o: ptr<function, VOut>) {
  var V = normalize(fr.camPos.xyz - wp);
  if (i32(fr.camPos.w) == 0) { V = -fr.camFwd.xyz; }
  var n = wn;
  if (dot(n, V) < -0.35) { n = -n; }
  (*o).vSun = max(dot(n, normalize(fr.light.xyz)), 0.0);
  let count = u32(lights[0].x);
  for (var k = 0u; k < count; k++) {
    if (lights[2u + k * ${LIGHT_VEC4}u].w > 0.5) {
      let l = lampAt(k);
      let a = lampIn(l, wp);
      (*o).vLamp += l.col * (a.at * max((dot(n, a.L) + a.wrap) / (1.0 + a.wrap), 0.0));
    } else {
      let lp = lights[1u + k * ${LIGHT_VEC4}u];
      let to = lp.xyz - wp;
      let d2 = dot(to, to);
      let soft = lp.w * 0.06;
      let cut = clamp(1.0 - d2 / (lp.w * lp.w), 0.0, 1.0);
      (*o).vFire += lights[2u + k * ${LIGHT_VEC4}u].rgb * (cut * cut / (d2 + soft * soft) * max(dot(n, to * inverseSqrt(max(d2, 1e-6))), 0.0));
    }
  }
}

fn project(wp: vec3f) -> vec4f {
  let d = wp - fr.camPos.xyz;
  let v = vec3f(dot(d, fr.camRight.xyz), dot(d, fr.camUp.xyz), dot(d, fr.camFwd.xyz));
  let proj = i32(fr.camPos.w);
  let near = fr.depth.x; let far = fr.depth.y;
  let sw = fr.view.x; let sh = fr.view.y; let sx = fr.view.z; let sy = fr.view.w;
  let tanH = fr.camRight.w;
  if (proj == 1) {
    // perspective, with a real w so triangles behind the camera are clipped properly
    return vec4f((v.x / tanH + sx * v.z) * sw, (v.y / tanH + sy * v.z) * sh, far * (v.z - near) / (far - near), v.z);
  }
  if (proj == 0) {
    let h = fr.camFwd.w;
    return vec4f((v.x / h + sx) * sw, (v.y / h + sy) * sh, (v.z - near) / (far - near), 1.0);
  }
  // exotic lenses: per-vertex projection, depth = distance from the camera
  let l = max(length(v), 1e-6);
  let dir = v / l;
  var uf = vec2f(0.0);
  let z = clamp((l - near) / (far - near), 0.0, 1.0);
  if (proj == 2) {
    let th = acos(clamp(dir.z, -1.0, 1.0));
    let r = th / (fr.camUp.w * 0.5);
    let xy = v.xy;
    let xl = length(xy);
    var d2 = vec2f(0.0);
    if (xl > 1e-6) { d2 = xy / xl; }
    uf = d2 * r;
    return vec4f((uf.x + sx) * sw, (uf.y + sy) * sh, z, 1.0);
  }
  let lon = atan2(dir.x, dir.z);
  var ny = 0.0;
  if (proj == 3) {
    ny = asin(clamp(dir.y, -1.0, 1.0)) / (PI * 0.5);
  } else {
    let hr = max(length(dir.xz), 1e-6);
    ny = (dir.y / hr) / tan(clamp(fr.camUp.w * 0.5, 0.01, 1.5));
  }
  return vec4f(lon / PI + sx * sw, ny + sy * sh, z, 1.0);
}

// ---- Deform (the shared Deform group, see lib/gen-deform.ts). Forward version of what the raymarched nodes do to the domain.
fn hasF(bit: u32) -> bool { return (u32(fr.dfFlags.x) & bit) != 0u; }
fn dfLocal(p0: vec3f, n: vec3f) -> vec3f {
  var q = p0;
  var disp = 0.0;
  if (hasF(1u)) {
    let s = q * fr.dfA.y;
    let o = vec3f(cos(fr.dfA.z), sin(fr.dfA.z), 0.0) * 0.9;
    let nz = vnoise3(s + o) * 0.65 + vnoise3(s * 2.07 + o.yxz * 1.3 + vec3f(5.2, 1.3, 9.1)) * 0.35;
    disp += fr.dfA.x * (nz * 2.0 - 1.0) * 1.4;
  }
  if (hasF(2u)) {
    var m = 0.0;
    if (hasF(4u)) {
      m = luma(textureSampleLevel(dmap, smpLinear, vec2f(atan2(q.x, q.z) / TAU + 0.5, 0.5 - q.y * 0.5), 0.0).rgb);
    } else {
      let w = pow(abs(normalize(q + vec3f(1e-5))), vec3f(4.0));
      let ww = w / (w.x + w.y + w.z);
      m = luma(textureSampleLevel(dmap, smpLinear, q.yz * 0.5 + 0.5, 0.0).rgb) * ww.x + luma(textureSampleLevel(dmap, smpLinear, q.xz * 0.5 + 0.5, 0.0).rgb) * ww.y + luma(textureSampleLevel(dmap, smpLinear, q.xy * 0.5 + 0.5, 0.0).rgb) * ww.z;
    }
    disp += fr.dfA.w * (m - 0.5) * 2.0;
  }
  if (hasF(8u)) { disp += fr.dfB.x; }
  q = q + n * disp;
  if (hasF(128u)) { q = mix(q, normalize(q + vec3f(1e-6)) * 0.9, fr.dfC.x); }
  if (hasF(32u)) { let a = -fr.dfB.z * q.x; let c = cos(a); let s = sin(a); q = vec3f(c * q.x - s * q.y, s * q.x + c * q.y, q.z); }
  if (hasF(16u)) { let a = -fr.dfB.y * q.y; let c = cos(a); let s = sin(a); q = vec3f(c * q.x - s * q.z, q.y, s * q.x + c * q.z); }
  if (hasF(64u)) { let s = max(1.0 - fr.dfB.w * q.y * 0.5, 0.15); q = vec3f(q.x * s, q.y, q.z * s); }
  if (hasF(512u)) {
    let ctr = (floor(p0 / 0.5) + 0.5) * 0.5;
    q = q + normalize(ctr + vec3f(0.0013, 0.0021, 0.0017)) * fr.dfC.z * 0.8;
  }
  if (hasF(256u)) {
    let m = fr.dfC.y;
    let low = smoothstep(0.4, -1.0, q.y);
    q = vec3f(q.x * (1.0 + 0.7 * m * low), q.y - (m * 0.75 * smoothstep(-1.0, 1.0, q.y) + m * 0.2), q.z * (1.0 + 0.7 * m * low));
  }
  return q;
}
fn stretch() -> vec3f { return select(vec3f(1.0), fr.dfFlags.yzw, fr.dfFlags.y > 0.0); }
// A part's normals. A matrix with the same scale on all three axes uses its turn; a stretched one needs the inverse transpose (the cofactors).
fn worldNormal(ins: Inst, nrm: vec3f) -> vec3f {
  let a = ins.model[0].xyz; let b = ins.model[1].xyz; let c = ins.model[2].xyz;
  let l = vec3f(dot(a, a), dot(b, b), dot(c, c));
  let hi = max(l.x, max(l.y, l.z));
  if (hi - min(l.x, min(l.y, l.z)) <= hi * 0.001) { return (ins.rot * vec4f(nrm, 0.0)).xyz; }
  let bc = cross(b, c);
  return mat3x3f(bc, cross(c, a), cross(a, b)) * nrm * sign(dot(a, bc));
}
fn deformVertex(pos: vec3f, nrm: vec3f, rot: mat4x4f, wp: ptr<function, vec3f>, wn: ptr<function, vec3f>) {
  let p0 = (pos - fr.dfFit.xyz) * fr.dfFit.w;
  let n = normalize(nrm);
  let q = dfLocal(p0, n);
  // normals from the displaced neighbours (finite differences on the tangent plane)
  var axis = vec3f(0.0, 1.0, 0.0);
  if (abs(n.y) > 0.9) { axis = vec3f(1.0, 0.0, 0.0); }
  let t1 = normalize(cross(n, axis));
  let t2 = cross(n, t1);
  let e = 0.02;
  var nn = normalize(cross(dfLocal(p0 + t1 * e, n) - q, dfLocal(p0 + t2 * e, n) - q));
  if (dot(nn, n) < 0.0) { nn = -nn; }
  let k = stretch();
  *wp = fr.dfOrg.xyz + (rot * vec4f(q * fr.dfOrg.w * k, 0.0)).xyz;
  *wn = normalize((rot * vec4f(nn / k, 0.0)).xyz);
}

fn transform(i: VIn, ii: u32) -> VOut {
  var o: VOut;
  let ins = insts[ii];
  var wp = (ins.model * vec4f(i.pos, 1.0)).xyz;
  var wn = normalize(worldNormal(ins, i.nrm));
  if (fr.dfFlags.x > 0.5) { deformVertex(i.pos, i.nrm, ins.rot, &wp, &wn); }
  o.inst = ii;
  o.wpos = wp;
  o.wnrm = wn;
  o.uv = i.uv;
  o.col = i.col;
  o.uvA = i.uv;
  o.wposA = wp;
  if (fr.psx.z > 0.5) { cornerLight(wp, wn, &o); }
  o.clip = project(wp);
  if (fr.psx.x > 0.5 && o.clip.w > 0.0) {
    // "Vertex snap": the corner moves to the nearest crossing of a grid of square cells, psx.x of them up the picture
    let cell = vec2f(2.0 * fr.view.x / fr.view.y, 2.0) / fr.psx.x;
    o.clip = vec4f(floor(o.clip.xy / o.clip.w / cell + 0.5) * cell * o.clip.w, o.clip.zw);
  }
  if (fr.dfC.w > 0.5) {
    // low-fi: snap the projected vertex to a coarse screen grid
    o.clip = vec4f(floor(o.clip.xy / o.clip.w * fr.dfC.w + 0.5) / fr.dfC.w * o.clip.w, o.clip.zw);
  }
  return o;
}
@vertex fn vs(i: VIn, @builtin(instance_index) ii: u32) -> VOut { return transform(i, ii); }
@vertex fn vsWire(i: VIn, @builtin(instance_index) ii: u32) -> VOut {
  var o = transform(i, ii);
  o.clip.z = o.clip.z - fr.depth.z * o.clip.w;
  return o;
}

${TONE_WGSL}
fn skyRot(d: vec3f) -> vec3f { return vec3f(d.x * sk.p.y - d.z * sk.p.z, d.y, d.z * sk.p.y + d.x * sk.p.z); }
fn skyAt(d: vec3f, lod: f32) -> vec3f {
  let r = skyRot(d);
  let uv = vec2f(atan2(r.x, r.z) / TAU + 0.5, 0.5 - asin(clamp(r.y, -1.0, 1.0)) / PI);
  return textureSampleLevel(skyTex, smpLinear, uv, lod).rgb * sk.p.x;
}
fn skyLight(n0: vec3f) -> vec3f {
  let n = skyRot(n0);
  return max(sk.sh[0].rgb * 0.282095 + sk.sh[1].rgb * (0.488603 * n.y) + sk.sh[2].rgb * (0.488603 * n.z) + sk.sh[3].rgb * (0.488603 * n.x)
    + sk.sh[4].rgb * (1.092548 * n.x * n.y) + sk.sh[5].rgb * (1.092548 * n.y * n.z) + sk.sh[6].rgb * (0.315392 * (3.0 * n.z * n.z - 1.0))
    + sk.sh[7].rgb * (1.092548 * n.x * n.z) + sk.sh[8].rgb * (0.546274 * (n.x * n.x - n.y * n.y)), vec3f(0.0)) * sk.p.x;
}
// The soft light of the sky on a Material of this colour, as a factor the material multiplies its colour by. sh[0].w 0: the sky's
// light tone mapped by itself (the older look). 1: colour and light meet in linear light and are tone mapped together, as raytraced does.
fn skyFill(alb: vec3f, n: vec3f) -> vec3f {
  if (sk.sh[0].w < 0.5) { return skyToDisplay(skyLight(n)); }
  return skyToDisplay(srgbToLinear(alb) * skyLight(n) * 1.5) / max(alb, vec3f(0.004));
}
// What a Material sees of the sky: shown colours (already tone mapped), sharper for a shiny surface, blurrier for a rough one.
fn skyEnvM(rough: f32, dir: vec3f) -> vec3f { return skyToDisplay(skyAt(dir, sqrt(rough) * sk.p.w * 0.8)); }

fn toonLit(diff: f32) -> f32 {
  let st = fr.shade.z;
  if (st < 1.5) { return diff; }
  return min(floor(diff * st), st - 1.0) / (st - 1.0);
}

@fragment fn fs(i: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let ins = insts[i.inst];
  let dpx = dpdx(i.wpos); let dpy = dpdy(i.wpos); // before any branch on the instance: derivatives need uniform control flow
  let du1 = dpdx(i.uv); let du2 = dpdy(i.uv);
  let dn1 = dpdx(i.wnrm); let dn2 = dpdy(i.wnrm);
  gSpecVar = fr.opts.w * (dot(dn1, dn1) + dot(dn2, dn2));
  if (mirrorCut(i.wpos)) { discard; }
  var base = mt.color * i.col;
  if (mt.info.z > 0.5) {
    var t = textureSampleLevel(baseTex, smpLinear, warpUv(i), 0.0);
    if (fr.opts.z > 0.0) { t = textureSampleGrad(baseTex, smpLinear, warpUv(i), du1 * fr.opts.z, du2 * fr.opts.z); }
    if (fr.opts.y > 0.5) { t = textureSampleLevel(baseTex, smpNearest, warpUv(i), 0.0); }
    var rgb = vec3f(0.0);
    if (t.a > 0.00001) { rgb = t.rgb / t.a; }
    base = base * vec4f(rgb, t.a);
  }
  let mode = i32(ins.info.x);
  if (mode == 1) { base = base * ins.tint; }
  if (mode == 2) { base = vec4f(ins.tint.rgb, base.a * ins.tint.a); }
  if (mt.info.x > 0.5 && base.a < mt.info.y) { discard; }
  // opaque and cut-out materials are fully opaque; a tint / override colour may add transparency
  base.a = select(1.0, ins.tint.a, mode != 0);
  var col = base.rgb * speckTone(i.wpos, dpx, dpy);
  let shading = i32(ins.info.y);
  if (ins.info.z > 0.5) {
    // a catcher: not drawn itself; it only darkens (the sun's shadow, as much as the sun lights things) and brightens (fire light)
    var Vc = normalize(fr.camPos.xyz - i.wpos);
    if (i32(fr.camPos.w) == 0) { Vc = -fr.camFwd.xyz; }
    var nc = normalize(i.wnrm);
    if (dot(nc, Vc) < 0.0) { nc = -nc; }
    let Lc = normalize(fr.light.xyz);
    let dark = (1.0 - shadowRaw(i.wpos, nc, Lc, i.clip.xy, 6.0)) * (1.0 - fr.depth.w) * (1.0 - fr.light.w) * select(0.0, 1.0, shd.pos.w > 0.5);
    let flc = fireLight(i.wpos, nc, Vc);
    let add = vec3f(1.0) - exp(-(flc.d + flc.ld));
    if (dark < 0.003 && max(add.r, max(add.g, add.b)) < 0.003) { discard; }
    return vec4f(add, dark);
  }
  if (shading != 2) {
    var V = normalize(fr.camPos.xyz - i.wpos);
    if (i32(fr.camPos.w) == 0) { V = -fr.camFwd.xyz; }
    var n = normalize(i.wnrm);
    if (shading == 1) {
      n = normalize(cross(dpx, dpy));
      if (dot(n, V) < 0.0) { n = -n; }
    } else if (!front) {
      n = -n;
    }
    let L = normalize(fr.light.xyz);
    let diff = max(dot(n, L), 0.0);
    let H = normalize(L + V);
    var s = pow(max(dot(n, H), 0.0), specAAGloss(fr.shade.y)) * select(1.0, 0.0, diff <= 0.0);
    if (fr.shade.z > 1.5) { s = step(0.55, s); }
    let vis = shadowVis(i.wpos, n, L, i.clip.xy) * (1.0 - fr.depth.w);
    var lit = toonLit(diff) * vis;
    s = s * vis;
    var fl: FireLit;
    if (fr.psx.z > 0.5) {
      // light from the corners (a flat face is lit as one), no highlight
      if (shading == 0) { lit = toonLit(i.vSun) * vis; }
      s = 0.0;
      fl = FireLit(i.vFire, vec3f(0.0), i.vLamp, vec3f(0.0));
    } else {
      fl = fireLight(i.wpos, n, V);
    }
    col = base.rgb * (fr.light.w + (1.0 - fr.light.w) * lit * fr.sunCol.rgb) + vec3f(fr.shade.x * s) * fr.sunCol.rgb + base.rgb * (vec3f(1.0) - exp(-fl.d)) + fl.s * (0.5 * fr.shade.x);
    if (sk.q.x > 0.5) {
      // lit by the wired Sky: soft light from all round + the node's own light as an extra sun + a reflection of the sky, then a filmic tone map
      let ndv = clamp(dot(n, V), 0.0, 1.0);
      let F = (sk.q.y + (1.0 - sk.q.y) * pow(1.0 - ndv, 5.0)) * (1.0 - fr.psx.z);
      let refl = skyAt(reflect(-V, n), specAARough(sk.q.z) * sk.p.w * 0.8) * F;
      let lin = srgbToLinear(base.rgb) * (skyLight(n) + fr.sunLin.rgb * (sk.q.w * (1.0 - fr.light.w) * lit) + fl.d) + refl + fl.s * (0.5 * fr.shade.x);
      col = skyToDisplay(lin + srgbToLinear(base.rgb) * fl.ld + fl.ls * (0.25 * fr.shade.x));
    } else {
      col = addLamps(col, base.rgb, fl);
    }
  }
  col = clamp(col, vec3f(0.0), vec3f(1.0));
  return vec4f(col * base.a, base.a);
}
@fragment fn fsWire() -> @location(0) vec4f { return vec4f(fr.wire.rgb * fr.wire.a, fr.wire.a); }
`;

function getPipelines(device: GPUDevice, gpu: NodeGpu): Promise<Pipelines> {
  let p = pipelines.get(device);
  if (!p) {
    p = (async () => {
      const module = device.createShaderModule({ label: 'model-3d', code: SHADER });
      const info = await module.getCompilationInfo();
      const errors = info.messages.filter((m) => m.type === 'error');
      if (errors.length) throw new Error(`model-3d shader failed to compile: ${errors.map((e) => `line ${e.lineNum}: ${e.message}`).join('; ')}`);
      const frameLayout = device.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
          { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
          { binding: 2, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
          { binding: 3, visibility: GPUShaderStage.VERTEX, texture: { sampleType: 'float' } },
          { binding: 4, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
          { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
          { binding: 6, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
          { binding: 7, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
          { binding: 8, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
          { binding: 9, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
          { binding: 10, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
          { binding: 11, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
          { binding: 12, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth', viewDimension: '2d-array' } },
          { binding: 13, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
          { binding: 14, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        ],
      });
      const matLayout = device.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
          { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        ],
      });
      const behindLayout = device.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
          { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        ],
      });
      const layout = device.createPipelineLayout({ bindGroupLayouts: [frameLayout, matLayout] });
      const buffers: GPUVertexBufferLayout[] = [
        {
          arrayStride: 36,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x3' },
            { shaderLocation: 1, offset: 12, format: 'float32x3' },
            { shaderLocation: 2, offset: 24, format: 'float32x2' },
            { shaderLocation: 3, offset: 32, format: 'unorm8x4' },
          ],
        },
      ];
      const depthStencil: GPUDepthStencilState = { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less-equal' };
      // Async, and all asked for before any is awaited: the browser then compiles them side by side instead of one after another.
      const make = (cull: GPUCullMode, wire: boolean) =>
        device.createRenderPipelineAsync({
          label: wire ? 'model-3d wire' : `model-3d ${cull}`,
          layout,
          vertex: { module, entryPoint: wire ? 'vsWire' : 'vs', buffers },
          fragment: { module, entryPoint: wire ? 'fsWire' : 'fs', targets: [{ format: 'rgba8unorm' }] },
          primitive: { topology: wire ? 'line-list' : 'triangle-list', frontFace: 'ccw', cullMode: wire ? 'none' : cull },
          depthStencil: wire ? { ...depthStencil, depthWriteEnabled: false } : depthStencil,
          multisample: { count: 4 },
        });
      // Lives as long as the pipelines (one per device); created through the Gpu so it is counted.
      const white = gpu.scratchTexture({ width: 1, height: 1, format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST, label: 'model-3d white' });
      device.queue.writeTexture({ texture: white }, new Uint8Array([255, 255, 255, 255]), { bytesPerRow: 4 }, [1, 1]);
      const noSky = gpu.createBuffer({ label: 'model-3d no sky', size: SKY_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }, 'uniform-buffer');
      device.queue.writeBuffer(noSky, 0, new Float32Array(SKY_BYTES / 4));
      const noShadow = gpu.createBuffer({ label: 'model-3d no shadow', size: SHADOW_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }, 'uniform-buffer');
      device.queue.writeBuffer(noShadow, 0, new Float32Array(SHADOW_BYTES / 4));
      const noLights = gpu.createBuffer({ label: 'model-3d no fire lights', size: LIGHT_FLOATS * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }, 'scratch-buffer');
      device.queue.writeBuffer(noLights, 0, new Float32Array(LIGHT_FLOATS));
      const dummyDepth = gpu.scratchTexture({ width: 1, height: 1, format: 'depth32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT, label: 'model-3d no shadow map' });
      const shadowPipe = device.createRenderPipelineAsync({
        label: 'model-3d shadow map',
        layout: device.createPipelineLayout({ bindGroupLayouts: [frameLayout] }),
        vertex: { module, entryPoint: 'vs', buffers },
        primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: 'none' },
        depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
      });
      const mainPipes = Promise.all([shadowPipe, make('back', false), make('none', false), make('none', true)]);
      mainPipes.catch(() => undefined); // awaited below, after the fire cube was asked for too
      const noSmoke = gpu.scratchTexture({ width: 1, height: 1, format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT, label: 'model-3d no smoke shadow' });
      const dummyCube = gpu.scratchTexture({ width: 1, height: 1, format: 'depth32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT, layers: 6, label: 'model-3d no fire shadow' });
      // the fire's depth cube: its own small layout (the instances and the lights are read in the vertex stage). A device that refuses it just has no fire shadows.
      let cube: Pipelines['cube'] = null;
      try {
        const cubeModule = device.createShaderModule({ label: 'model-3d fire cube', code: FIRE_CUBE_WGSL });
        const cubeInfo = await cubeModule.getCompilationInfo();
        if (!cubeInfo.messages.some((m) => m.type === 'error')) {
          const cubeLayout = device.createBindGroupLayout({
            entries: [
              { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
              { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
              { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
            ],
          });
          cube = {
            layout: cubeLayout,
            pipeline: await device.createRenderPipelineAsync({
              label: 'model-3d fire cube',
              layout: device.createPipelineLayout({ bindGroupLayouts: [cubeLayout] }),
              vertex: { module: cubeModule, entryPoint: 'vs', buffers: [{ arrayStride: 36, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
              primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: 'none' },
              depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
            }),
          };
        }
      } catch {
        cube = null;
      }
      const [shadow, cull, both, wire] = await mainPipes;
      return {
        noSky,
        noShadow,
        noLights,
        dummyDepth,
        noSmoke,
        dummyCube,
        cube,
        shadow,
        shadowSampler: device.createSampler({ compare: 'less-equal', magFilter: 'linear', minFilter: 'linear' }),
        cull,
        both,
        wire,
        frameLayout,
        matLayout,
        behindLayout,
        behindSampler: device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' }),
        white,
        nearest: device.createSampler({ magFilter: 'nearest', minFilter: 'nearest', addressModeU: 'repeat', addressModeV: 'repeat' }),
        linear: device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' }),
        aniso: device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: 8 }),
      };
    })();
    pipelines.set(device, p);
    p.catch(() => pipelines.delete(device));
  }
  return p;
}

/** Fragment stage of a model with a Material: the base colour / texture logic of `fs`, then the family's `matShade` (lib/gen-material.ts). */
const FS_MATERIAL = /* wgsl */ `
// Open water takes its colour from the sky (with Reflections on): the body colour is greyed a little, dimmed and tinted by the
// sky's horizon, and the sky seen in the waves lies over it, more the lower the eye looks. So near and far water agree.
fn seaUnderSky(colour: vec3f, n: vec3f, V: vec3f) -> vec3f {
  let flatV = normalize(vec3f(-V.x, 0.05, -V.z));
  let hz = skyToDisplay(skyAt(flatV, sk.p.w * 0.6));
  let lum = vec3f(0.2126, 0.7152, 0.0722);
  let body = mix(vec3f(dot(colour, lum)), colour, 0.6) * mix(vec3f(dot(hz, lum)), hz, 0.8);
  // the waves are flattened for the look up: seen from above, full slopes read as busy stripes
  let soft = normalize(mix(vec3f(0.0, 1.0, 0.0), n, 0.5));
  var R = reflect(-V, soft);
  R.y = abs(R.y);
  let seen = skyToDisplay(skyAt(R, sk.p.w * 0.35));
  return mix(body, seen * 0.88, clamp(0.2 + 0.7 * pow(1.0 - clamp(dot(soft, V), 0.0, 1.0), 3.0), 0.0, 0.8));
}
@fragment fn fsMat(i: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let ins = insts[i.inst];
  let dpx = dpdx(i.wpos); let dpy = dpdy(i.wpos); // before any branch on the instance: derivatives need uniform control flow
  let du1 = dpdx(i.uv); let du2 = dpdy(i.uv);
  let dn1 = dpdx(i.wnrm); let dn2 = dpdy(i.wnrm);
  gSpecVar = fr.opts.w * (dot(dn1, dn1) + dot(dn2, dn2));
  if (mirrorCut(i.wpos)) { discard; }
  var base = mt.color * i.col;
  if (mt.info.z > 0.5) {
    var t = textureSampleLevel(baseTex, smpLinear, warpUv(i), 0.0);
    if (fr.opts.z > 0.0) { t = textureSampleGrad(baseTex, smpLinear, warpUv(i), du1 * fr.opts.z, du2 * fr.opts.z); }
    if (fr.opts.y > 0.5) { t = textureSampleLevel(baseTex, smpNearest, warpUv(i), 0.0); }
    var rgb = vec3f(0.0);
    if (t.a > 0.00001) { rgb = t.rgb / t.a; }
    base = base * vec4f(rgb, t.a);
  }
  let mode = i32(ins.info.x);
  if (mode == 1) { base = base * ins.tint; }
  if (mode == 2) { base = vec4f(ins.tint.rgb, base.a * ins.tint.a); }
  if (mt.info.x > 0.5 && base.a < mt.info.y) { discard; }
  base.a = select(1.0, ins.tint.a, mode != 0);
  var V = normalize(fr.camPos.xyz - i.wpos);
  if (i32(fr.camPos.w) == 0) { V = -fr.camFwd.xyz; }
  var n = normalize(i.wnrm);
  if (i32(ins.info.y) == 1) {
    n = normalize(cross(dpx, dpy));
    if (dot(n, V) < 0.0) { n = -n; }
  } else if (!front) {
    n = -n;
  }
  let smoothN = n;
  base = vec4f(base.rgb * speckTone(i.wpos, dpx, dpy), base.a);
  gRippleRough = 0.0;
  gRippleSlope = vec2f(0.0);
  if ((u32(ins.info.w) & 2u) != 0u) { n = rippled(n, i.wpos, max(length(dpx.xz), length(dpy.xz))); }
  let t0 = ins.rot[0].xyz; let t1 = ins.rot[1].xyz; let t2 = ins.rot[2].xyz;
  let wl = (warpPos(i) - fr.objc.xyz) / max(fr.objc.w, 1e-4);
  let pl = vec3f(dot(t0, wl), dot(t1, wl), dot(t2, wl)) / stretch();
  let nl = vec3f(dot(t0, n), dot(t1, n), dot(t2, n));
  gMeshUv = vec3f(warpUv(i).x * 2.0 - 1.0, 1.0 - warpUv(i).y * 2.0, mt.info.w);
  let dp1 = dpx; let dp2 = dpy;
  let r1 = cross(dp2, n); let r2 = cross(n, dp1);
  let tt = r1 * du1.x + r2 * du2.x;
  let bb = -(r1 * du1.y + r2 * du2.y);
  gMeshT = select(vec3f(0.0), tt / length(tt), length(tt) > 1e-12);
  gMeshB = select(vec3f(0.0), bb / length(bb), length(bb) > 1e-12);
  matSetup(fr.camRight.xyz, fr.camUp.xyz, fr.camFwd.xyz, t0, t1, t2);
  // antialiasing: the pictures' footprint, along the model's UVs and (without any) on the surface in the object's units
  gAaOn = select(0.0, 1.0, fr.opts.z > 0.0);
  gAaMapDx = du1 * 2.0 * u.mD.x * fr.opts.z; gAaMapDy = du2 * 2.0 * u.mD.x * fr.opts.z;
  gFoot = max(length(dpx), length(dpy)) * fr.opts.z / max(fr.objc.w, 1e-4);
  let sunVisible = shadowVis(i.wpos, n, normalize(fr.light.xyz), i.clip.xy) * (1.0 - fr.depth.w);
  gSun = fr.sunCol.rgb;
  var s = matShade(base.rgb, n, -V, 1.0, sunVisible, pl, nl, i.clip.xy / mb.v[11].zw);
  var fl: FireLit;
  if (fr.psx.z > 0.5 && gLamp.a > 0.5) {
    // "Vertex light": the surface's own colour under the light from the corners (looks that glow or are painted stay as they are)
    var sun = i.vSun;
    if (i32(ins.info.y) == 1) { sun = max(dot(n, normalize(fr.light.xyz)), 0.0); }
    sun = sun * sunVisible;
    if (u.cel > 0.5) { sun = min(floor(sun * u.steps), u.steps - 1.0) / (u.steps - 1.0); }
    var fill = vec3f(u.ambient);
    if (sk.q.x > 0.5) { fill = skyFill(gLamp.rgb, n); }
    s = vec4f(clamp(gLamp.rgb * (fill + (1.0 - u.ambient) * sun * fr.sunCol.rgb) + psxEmit(pl, nl), vec3f(0.0), vec3f(1.0)), s.a);
    fl = FireLit(i.vFire, vec3f(0.0), i.vLamp, vec3f(0.0));
  } else {
    fl = fireLight(i.wpos, n, V);
    fl.ls *= gLamp.a;
  }
  let a = clamp(base.a * s.a, 0.0, 1.0);
  var rgb = addLamps(clamp(s.rgb + base.rgb * (vec3f(1.0) - exp(-fl.d)) + fl.s * (0.5 * fr.shade.x), vec3f(0.0), vec3f(1.0)), gLamp.rgb, fl);
  if ((u32(ins.info.w) & 1u) != 0u && fr.mirror.x > 0.5 && abs(i.wpos.y - fr.mirror.y) <= fr.mirror.z && n.y > 0.5) {
    if ((u32(ins.info.w) & 4u) != 0u) {
      if (sk.p.x > 0.0) { rgb = seaUnderSky(rgb, n, V); }
      rgb = mirrorSea(rgb, smoothN, V, i.clip.xy / mb.v[11].zw, mirrorRough(pl, nl) + gRippleRough);
    } else {
      rgb = mirrorOver(rgb, gLamp.rgb, mirrorNormal(n, pl, nl), V, i.clip.xy / mb.v[11].zw, mirrorRough(pl, nl), clamp(u.mA.y, 0.0, 1.0));
    }
  }
  // a sea (with ripples: older seas keep their look) goes over into the sky over the last degrees before the horizon, so no line is left
  if ((u32(ins.info.w) & 2u) != 0u && sk.p.x > 0.0) {
    let level = normalize(vec3f(-V.x, 0.004, -V.z));
    rgb = mix(rgb, skyToDisplay(skyAt(level, 0.0)), 1.0 - smoothstep(0.002, 0.035, V.y));
  }
  return vec4f(rgb * a, a);
}
`;

/** The picture behind a clear pane (group 3), blurred by the pane's roughness. */
const BEHIND_WGSL = `@group(3) @binding(0) var behindTex: texture_2d<f32>;
@group(3) @binding(1) var behindSmp: sampler;
fn behindAt(uv: vec2f, rough: f32) -> vec4f {
  if (rough <= 0.031) { return textureSampleLevel(behindTex, behindSmp, uv, 0.0); }
  let size = vec2f(textureDimensions(behindTex));
  let radius = pow(rough, 1.5) * 0.08 * size.y;
  let lod = max(log2(radius * 0.5), 0.0);
  var sum = vec4f(0.0);
  for (var k = 0; k < 8; k++) {
    let fk = f32(k) + 0.5;
    let th = fk * 2.399963;
    sum += textureSampleLevel(behindTex, behindSmp, uv + vec2f(cos(th), sin(th)) * sqrt(fk / 8.0) * radius / size, lod);
  }
  return sum / 8.0;
}
`;

/**
 * Clear glass in the 3D Scene: the same pixel as `fsMat` (premultiplied colour and alpha), then what is behind it shows through, shifted by the
 * refraction and blurred by the roughness. The glass's stand-in for "behind" (the environment) gives way to the real picture where there is one;
 * with nothing behind, the pixel is exactly `fsMat`'s.
 */
const FS_GLASS = `${patchWgsl(FS_MATERIAL, '@fragment fn fsMat(i: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {', 'fn matPixel(i: VOut, front: bool) -> vec4f {')}
${BEHIND_WGSL}@fragment fn fsGlass(i: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let s = matPixel(i, front);
  let uv = i.clip.xy / vec2f(textureDimensions(behindTex));
  let b = behindAt(clamp(uv + gThOff, vec2f(0.0), vec2f(1.0)), gThRough);
  let seen = b.rgb * gThAlb;
  let rgb = s.rgb + seen * (1.0 - s.a) + (seen - b.a * gThRefr) * (s.a * (1.0 - gThF));
  let a = s.a + b.a * (1.0 - s.a);
  return vec4f(clamp(rgb, vec3f(0.0), vec3f(a)), a);
}
`;

/**
 * A Physical material on a model: the surface and its surroundings from lib/gen-physical.ts, lit here by the sun, every lamp and fire, and
 * the sky (or the Material's own three sky colours), all in linear light, then the display curve of the raytraced picture (filmic with a
 * Sky, plain sRGB without).
 */
const FS_PHYSICAL = /* wgsl */ `
/** The light coming from a direction: the wired Sky (blurred by how wide a sample is), else the Material's own surroundings. */
fn phSceneRad(d: vec3f, omega: f32) -> vec3f {
  if (sk.q.x < 0.5) { return phMatRad(d, omega); }
  let size = vec2f(textureDimensions(skyTex));
  // (0.2, not more: with few directions a wider blur washes the reflection out; a narrower one leaves dots)
  let lod = clamp(0.5 * log2(omega * size.x * size.y / (4.0 * PI)) + 0.2, 0.0, sk.p.w);
  var c = skyAt(d, lod);
  // straight down every column of the panorama meets in one point, which shows as a pinwheel of dots: there, average round the pole
  let pole = smoothstep(0.75, 0.97, -d.y);
  if (pole > 0.0) {
    var round = c;
    for (var k = 1; k < 8; k++) {
      let a = f32(k) * (TAU / 8.0);
      round += skyAt(vec3f(d.x * cos(a) - d.z * sin(a), d.y, d.x * sin(a) + d.z * cos(a)), lod);
    }
    c = mix(c, round / 8.0, pole);
  }
  return c;
}
fn phSceneIrr(n: vec3f) -> vec3f {
  if (sk.q.x < 0.5) { return phMatIrr(n); }
  return skyLight(n);
}
${physEnvWgsl('phEnvScene', 'phSceneRad', 'phSceneIrr')}
/** Every fire and lamp, each with the surface's own full answer. */
fn phLamps(S: PhSurf, v: vec3f, wp: vec3f, ng: vec3f) -> vec3f {
  var sum = vec3f(0.0);
  let count = u32(lights[0].x);
  for (var k = 0u; k < count; k++) {
    let c1 = lights[2u + k * ${LIGHT_VEC4}u];
    if (c1.w < 0.5) {
      let lp = lights[1u + k * ${LIGHT_VEC4}u];
      let to = lp.xyz - wp;
      let d2 = dot(to, to);
      let cut = clamp(1.0 - d2 / (lp.w * lp.w), 0.0, 1.0);
      let soft = lp.w * 0.06;
      let at = cut * cut / (d2 + soft * soft);
      if (at <= 0.0) { continue; }
      var vis = 1.0;
      if (k == 0u) { vis = fireVis(wp, ng, lp); }
      sum += phLit(S.P, S.F, v, to * inverseSqrt(max(d2, 1e-6))) * c1.rgb * (at * vis * PI);
      continue;
    }
    let l = lampAt(k);
    let a = lampIn(l, wp);
    if (a.at <= 1e-6) { continue; }
    sum += phLit(S.P, S.F, v, a.L) * l.col * (a.at * lampVis(l, wp, ng) * PI);
  }
  return sum;
}
/** Display colour (0..1) -> the linear light that shows as it, under the curve in use. */
fn phUndisplay(c: vec3f) -> vec3f {
  let t = srgbToLinear(clamp(c, vec3f(0.0), vec3f(1.0)));
  if (sk.q.x < 0.5) { return t; }
  let y = min(t, vec3f(0.995));
  let a = vec3f(2.51) - 2.43 * y;
  let b = vec3f(0.03) - 0.59 * y;
  return (-b + sqrt(b * b + 4.0 * a * 0.14 * y)) / (2.0 * a);
}
/** The pixel in linear light without what shows through it; for a transmissive one, the rest is left in gThT / gThEnv / gThOff / gThRough. */
var<private> gThT: vec3f;
var<private> gThEnv: vec3f;
var<private> gThOff: vec2f;
var<private> gThRough: f32;
struct PhPixel { lin: vec3f, alpha: f32 }
/** The surface at this pixel, for what it mirrors ("Reflections"): colour, normal, and roughness (the coat's where there is one). */
var<private> gPhBase: vec3f;
var<private> gPhN: vec3f;
var<private> gPhRough: f32;
var<private> gPhMetal: f32;
fn physPixel(i: VOut, front: bool) -> PhPixel {
  __PROLOGUE__
  // pictures are placed on the PART: measured from its own origin (not the scene's middle), in scene units or in the object's own
  let c0 = ins.model[0].xyz; let c1 = ins.model[1].xyz; let c2 = ins.model[2].xyz;
  let size = max(vec3f(length(c0), length(c1), length(c2)), vec3f(1e-6));
  let a0 = c0 / size.x; let a1 = c1 / size.y; let a2 = c2 / size.z;
  var k = vec3f(1.0);
  if ((u32(u.ph6.w + 0.5) & 1u) == 1u) { k = 1.0 / size; }
  let rel = i.wpos - ins.model[3].xyz;
  let plP = vec3f(dot(a0, rel), dot(a1, rel), dot(a2, rel)) * k;
  let nlP = vec3f(dot(a0, n), dot(a1, n), dot(a2, n));
  u.t0 = a0; u.t1 = a1; u.t2 = a2;
  gWrapSize = size * k;
  __GRADS__
  var S = phSurf(base.rgb, n, plP, nlP, a0);
  S.P.rough = specAARough(S.P.rough);
  let v = phView(S.F, V);
  let sunVis = shadowVis(i.wpos, S.F.n, normalize(fr.light.xyz), i.clip.xy);
  // the sun as strong as the raytraced picture has it
  let sun = select(1.0, sk.q.w, sk.q.x > 0.5) * (1.0 - fr.light.w) * (1.0 - fr.depth.w);
  var lin = phLit(S.P, S.F, v, normalize(fr.light.xyz)) * (PI * sun * sunVis) * fr.sunLin.rgb;
  lin += phLamps(S, v, i.wpos, n);
  lin += phEnvScene(S.P, S.F, v) + S.emis;
  if (S.P.trans > 0.0) {
    gThT = phThrough(S.P, v, u.ph7.rgb);
    gThEnv = phSceneRad(refract(-V, S.F.n, 1.0 / S.P.ior), S.P.rough * S.P.rough * 2.0);
    gThOff = vec2f(dot(S.F.n, fr.camRight.xyz), -dot(S.F.n, fr.camUp.xyz)) * ((S.P.ior - 1.0) / 3.75);
    gThRough = S.P.rough;
  } else {
    gThT = vec3f(0.0);
  }
  gPhBase = S.P.base; gPhN = S.F.n; gPhRough = clamp(mix(S.P.rough, S.P.coatRough, S.P.coat), 0.03, 1.0); gPhMetal = S.P.metal;
  return PhPixel(min(lin, vec3f(1e4)), clamp(base.a * S.alpha, 0.0, 1.0));
}
fn phShow(lin: vec3f, a: f32) -> vec4f {
  var c = linearToSrgb(clamp(lin, vec3f(0.0), vec3f(1.0)));
  if (sk.q.x > 0.5) { c = skyToDisplay(lin); }
  return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)) * a, a);
}
@fragment fn fsMat(i: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let p = physPixel(i, front);
  let c = phShow(p.lin + gThT * gThEnv, p.alpha);
  let ins = insts[i.inst];
  if ((u32(ins.info.w) & 1u) == 0u || fr.mirror.x <= 0.5 || abs(i.wpos.y - fr.mirror.y) > fr.mirror.z || gPhN.y <= 0.5 || c.a <= 0.0) { return c; }
  var V = normalize(fr.camPos.xyz - i.wpos);
  if (i32(fr.camPos.w) == 0) { V = -fr.camFwd.xyz; }
  let rgb = mirrorOver(c.rgb / c.a, linearToSrgb(gPhBase), gPhN, V, i.clip.xy / mb.v[11].zw, gPhRough, gPhMetal);
  return vec4f(rgb * c.a, c.a);
}
`;

/** The same for a transmissive one drawn after the rest: what is behind it, bent and blurred, shows through (the surroundings where nothing is). */
const FS_PHYSICAL_GLASS = `
@fragment fn fsGlass(i: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let p = physPixel(i, front);
  let uv = i.clip.xy / vec2f(textureDimensions(behindTex));
  let b = behindAt(clamp(uv + gThOff, vec2f(0.0), vec2f(1.0)), gThRough);
  var shown = vec3f(0.0);
  if (b.a > 0.001) { shown = phUndisplay(b.rgb / b.a); }
  return phShow(p.lin + gThT * mix(gThEnv, shown, b.a), p.alpha);
}
`;

/** The WGSL of a material's draw: a Physical one has its own fragment stage, the others are as they were. */
function materialDrawWgsl(m: MaterialValue, sky: boolean, through: boolean): string {
  if (m.model === 'physical') {
    // the prologue (colour, normal, object frame, maps, `matSetup`) is the one of the other materials
    const from = FS_MATERIAL.indexOf('  let ins = insts[i.inst];');
    const to = FS_MATERIAL.indexOf('  gSun = fr.sunCol.rgb;');
    return SHADER + sunMaterialWgsl(materialRasterWgsl(m, 2, true)) + FS_PHYSICAL.replace('__PROLOGUE__', () => FS_MATERIAL.slice(from, to).trim()).replace('__GRADS__', () => (['colorMap', 'normalMap', 'roughnessMap', 'emissionMap', 'packA', 'packB', 'packC'] as const).some((k) => m.maps[k]) ? 'gPlDx = vec3f(dot(a0, dpx), dot(a1, dpx), dot(a2, dpx)) * k;\n  gPlDy = vec3f(dot(a0, dpy), dot(a1, dpy), dot(a2, dpy)) * k;\n  gUvDx = du1; gUvDy = du2;' : '') + (through ? BEHIND_WGSL + FS_PHYSICAL_GLASS : '');
  }
  return SHADER + sunMaterialWgsl(withSpecularAA(sky ? skyMaterialWgsl(materialRasterWgsl(m, 2, true, through, true)) : materialRasterWgsl(m, 2, true, through, true))) + mirrorSurfaceWgsl(m) + (through ? FS_GLASS : FS_MATERIAL);
}

/** The Material shader with its environment replaced by the wired Sky (so shiny materials reflect it, rough ones show it blurred). */
function skyMaterialWgsl(wgsl: string): string {
  // the soft light of the sky replaces the flat ambient of lambert, plastic / metal and toon
  const own = wgsl.includes('matEnvAt(') ? patchWgsl(wgsl, /fn matEnvAt\(dir: vec3f\) -> vec3f \{[\s\S]*?\n\}/, '') : wgsl;
  return own.replaceAll('amb * ao * vec3f(1.0)', 'ao * skyFill(alb, n)').replaceAll('matEnvAt(', 'skyEnvM(rough, ');
}

/**
 * The sun's colour (3D Scene "Sun color") in a Material's shading: what the sun lights in `matShade` is times `gSun`, which the scene's
 * fragment sets. Done here so `materialWgsl` stays the same text for everyone else.
 */
function sunMaterialWgsl(wgsl: string): string {
  let out = wgsl;
  for (const [term, lit] of [
    ['(1.0 - amb) * lit)', '(1.0 - amb) * lit * gSun)'],
    ['(1.0 - amb) * wdc)', '(1.0 - amb) * wdc * gSun)'],
    ['(1.0 - amb) * band)', '(1.0 - amb) * band * gSun)'],
    ['sp * u.mA.z * 4.0', 'sp * u.mA.z * 4.0 * gSun'],
    ['u.mC.rgb * tr * 0.9 + vec3f(spw)', '(u.mC.rgb * tr * 0.9 + vec3f(spw)) * gSun'],
    ['vec3f(gl * (0.4 + u.mA.z))', 'vec3f(gl * (0.4 + u.mA.z)) * gSun'],
    ['vec3f(hl * u.mA.z)', 'vec3f(hl * u.mA.z) * gSun'],
  ]) out = out.replaceAll(term, lit);
  return `var<private> gSun: vec3f = vec3f(1.0);\n${out}`;
}

interface MaterialPipes {
  cull: GPURenderPipeline;
  both: GPURenderPipeline;
  layout: GPUBindGroupLayout;
}
const materialPipes = new WeakMap<GPUDevice, Map<string, Promise<MaterialPipes>>>();
// (a layered material takes one for the bottom and one for each different layer)
const MAX_MATERIAL_PIPES = 32;
/** Number of material pipelines created so far (tests: a slider must not add one). */
export const modelMaterialDebug = { pipelines: 0 };

/** The roughness and the bumped normal of a Material at this point, for its mirroring (the same maps `matShade` reads). */
function mirrorSurfaceWgsl(m: MaterialValue): string {
  const rough = m.maps.roughnessMap ? 'clamp(u.mA.x * luma(tri_matRough(pl, nl).rgb) * 2.0, 0.03, 1.0)' : 'clamp(u.mA.x, 0.03, 1.0)';
  // on a level surface the picture's x / y lie along the world's x / z
  const bump = m.maps.normalMap
    ? `var t = vec3f(0.0);
  if (gMeshUv.z > 0.5) {
    let tm = tap_matNormal(matUV(vec2f(gMeshUv.x, -gMeshUv.y))).rgb * 2.0 - 1.0;
    t = gMeshT * tm.x + gMeshB * tm.y;
  } else {
    let tm = tap_matNormal(matUV(vec2f(pl.x, ${m.flags.triplanar ? 'pl.z' : '-pl.y'}))).rgb * 2.0 - 1.0;
    t = vec3f(tm.x, 0.0, tm.y);
  }
  return normalize(n + t * u.mF.z);`
    : 'return n;';
  const emit = m.flags.emission ? `u.mB.rgb * u.mB.w${m.maps.emissionMap ? ' * tri_matEmit(pl, nl).rgb' : ''}` : 'vec3f(0.0)';
  return `\nfn psxEmit(pl: vec3f, nl: vec3f) -> vec3f { return ${emit}; }\nfn mirrorRough(pl: vec3f, nl: vec3f) -> f32 { return ${rough}; }\nfn mirrorNormal(n: vec3f, pl: vec3f, nl: vec3f) -> vec3f {\n  ${bump}\n}\n`;
}

/** One pipeline pair per material STRUCTURE (model + wired pictures + flags): every slider is a uniform, so moving one compiles nothing. */
function getMaterialPipelines(device: GPUDevice, m: MaterialValue, base: Pipelines, sky = false, through = false, over: OverVariant | null = null): Promise<MaterialPipes> {
  let byKey = materialPipes.get(device);
  if (!byKey) materialPipes.set(device, (byKey = new Map()));
  const key = materialKey(m) + (sky ? '|sky' : '') + (through ? '|through' : '') + (over ? overVariantKey(over) : '');
  let p = byKey.get(key);
  if (p) {
    byKey.delete(key); // refresh LRU position
    byKey.set(key, p);
    return p;
  }
  p = (async () => {
    modelMaterialDebug.pipelines++;
    const module = device.createShaderModule({ label: 'model-3d material ' + key, code: over ? overShader(materialDrawWgsl(m, sky, false), m, over) : materialDrawWgsl(m, sky, through) });
    const info = await module.getCompilationInfo();
    const errors = info.messages.filter((e) => e.type === 'error');
    if (errors.length) throw new Error('model-3d material shader failed to compile: ' + errors.map((e) => 'line ' + e.lineNum + ': ' + e.message).join('; '));
    const layout = materialRasterLayout(device, m, over ? overExtraEntries(over) : []);
    const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [base.frameLayout, base.matLayout, layout, ...(through ? [base.behindLayout] : [])] });
    const buffers: GPUVertexBufferLayout[] = [
      {
        arrayStride: 36,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x3' },
          { shaderLocation: 2, offset: 24, format: 'float32x2' },
          { shaderLocation: 3, offset: 32, format: 'unorm8x4' },
        ],
      },
      // a layer's surface mask: how far each rule reaches at every vertex
      ...(over ? [{ arrayStride: 16, attributes: [{ shaderLocation: 4, offset: 0, format: 'float32x4' }] } as GPUVertexBufferLayout] : []),
    ];
    // a layer is blended over its base, which already wrote the depth of these same triangles (the small pull toward the camera
    // keeps a graphics card that sums the two vertex shaders a hair differently from flickering)
    const blend: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
    const target: GPUColorTargetState = { format: 'rgba8unorm', ...(over ? { blend: { color: blend, alpha: blend } } : {}) };
    const depthStencil: GPUDepthStencilState = over
      ? { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal', depthBias: -2, depthBiasSlopeScale: -0.5 }
      : { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less-equal' };
    const make = (cull: GPUCullMode) =>
      device.createRenderPipelineAsync({
        label: 'model-3d material ' + cull,
        layout: pipelineLayout,
        vertex: { module, entryPoint: 'vs', buffers },
        fragment: { module, entryPoint: through ? 'fsGlass' : 'fsMat', targets: [target] },
        primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: cull },
        depthStencil,
        multisample: { count: 4 },
      });
    const [cull, both] = await Promise.all([make('back'), make('none')]);
    return { cull, both, layout };
  })();
  byKey.set(key, p);
  const entry = p;
  p.catch(() => {
    if (byKey!.get(key) === entry) byKey!.delete(key);
  });
  while (byKey.size > MAX_MATERIAL_PIPES) byKey.delete(byKey.keys().next().value as string);
  return p;
}

function uploadModel(gpu: NodeGpu, key: object, m: ParsedModel, wantWire: boolean, live = false): CachedModel {
  const device = gpu.device;
  let g = gpuData.get(key);
  if (g && g.device !== device) {
    // A device was replaced after a loss: the old buffers went with it.
    destroyModel(g);
    gpuData.delete(key);
    g = undefined;
  }
  if (g && live && g.staging && g.staging.length !== m.vertexCount * 9) {
    // a live key now names a model of another size (another file was chosen): start over
    destroyModel(g);
    gpuData.delete(key);
    g = undefined;
  }
  if (g) {
    gpuData.delete(key); // refresh LRU position
    gpuData.set(key, g);
  } else {
    const vBytes = m.vertexCount * 36;
    const iBytes = m.indices.length * 4;
    if (vBytes > device.limits.maxBufferSize || iBytes > device.limits.maxBufferSize) {
      throw new Error(`This model needs ${Math.round(Math.max(vBytes, iBytes) / 1048576)} MB in one GPU buffer, more than this graphics card allows. Reduce its size in your 3D tool.`);
    }
    const vertex = gpu.createBuffer({ label: 'model-3d vertices', size: vBytes, usage: live ? GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST : GPUBufferUsage.VERTEX, mappedAtCreation: true }, 'vertex-buffer');
    const mapped = new Float32Array(vertex.getMappedRange());
    const staging = live ? new Float32Array(m.vertexCount * 9) : undefined;
    const f = staging ?? mapped;
    const u = new Uint32Array(f.buffer);
    for (let i = 0; i < m.vertexCount; i++) {
      const o = i * 9;
      f[o] = m.positions[i * 3];
      f[o + 1] = m.positions[i * 3 + 1];
      f[o + 2] = m.positions[i * 3 + 2];
      f[o + 3] = m.normals[i * 3];
      f[o + 4] = m.normals[i * 3 + 1];
      f[o + 5] = m.normals[i * 3 + 2];
      f[o + 6] = m.uvs[i * 2];
      f[o + 7] = m.uvs[i * 2 + 1];
      u[o + 8] = (m.colors[i * 4] | (m.colors[i * 4 + 1] << 8) | (m.colors[i * 4 + 2] << 16) | (m.colors[i * 4 + 3] << 24)) >>> 0;
    }
    if (staging) mapped.set(staging);
    vertex.unmap();
    const index = gpu.createBuffer({ label: 'model-3d indices', size: Math.max(16, iBytes), usage: GPUBufferUsage.INDEX, mappedAtCreation: true }, 'index-buffer');
    new Uint32Array(index.getMappedRange()).set(m.indices);
    index.unmap();
    g = { vertex, index, wire: null, wireCount: 0, device, gpu, bytes: vBytes + iBytes, ...(staging ? { staging, written: m } : {}) };
    gpuData.set(key, g);
    trimModels(key);
  }
  if (wantWire && !g.wire) {
    if (m.triangleCount > MAX_WIRE_TRIANGLES) {
      throw new Error(`Wireframe is limited to ${MAX_WIRE_TRIANGLES.toLocaleString('en-US')} triangles; this model has ${m.triangleCount.toLocaleString('en-US')}. Turn Wireframe off.`);
    }
    let edges = m.wireIndices;
    if (!edges) {
      edges = new Uint32Array(m.indices.length * 2);
      for (let t = 0; t < m.indices.length; t += 3) {
        const [a, b, c] = [m.indices[t], m.indices[t + 1], m.indices[t + 2]];
        edges.set([a, b, b, c, c, a], t * 2);
      }
    }
    const wire = gpu.createBuffer({ label: 'model-3d wire', size: Math.max(16, edges.byteLength), usage: GPUBufferUsage.INDEX, mappedAtCreation: true }, 'index-buffer');
    new Uint32Array(wire.getMappedRange()).set(edges);
    wire.unmap();
    g.wire = wire;
    g.wireCount = edges.length;
    g.bytes += edges.byteLength;
  }
  return g;
}

/** The vertex buffer of one mask reach, kept beside the mesh it belongs to. `used` = those this picture draws with (never dropped). */
function reachBuffer(gpu: NodeGpu, g: CachedModel, reach: Float32Array, used: Set<GPUBuffer>): GPUBuffer {
  const map = (g.reaches ??= new Map());
  let b = map.get(reach);
  if (b) map.delete(reach);
  else {
    b = gpu.createBuffer({ label: 'model-3d mask reach', size: Math.max(16, reach.byteLength), usage: GPUBufferUsage.VERTEX, mappedAtCreation: true }, 'vertex-buffer');
    new Float32Array(b.getMappedRange()).set(reach);
    b.unmap();
    g.bytes += reach.byteLength;
  }
  map.set(reach, b);
  used.add(b);
  for (const [k, old] of map) {
    if (map.size <= 4) break;
    if (used.has(old)) continue;
    gpu.destroyBuffer(old);
    g.bytes -= k.byteLength;
    map.delete(k);
  }
  return b;
}

/** Copy the model's current (deformed) positions and normals into a live model's vertex buffer. Synchronous: call it right before submitting the frame. */
function writeLiveVertices(device: GPUDevice, g: CachedModel, m: ParsedModel): void {
  const f = g.staging;
  if (!f) return;
  g.written = m;
  const u = new Uint32Array(f.buffer, f.byteOffset, f.length);
  for (let i = 0, n = m.vertexCount; i < n; i++) {
    const o = i * 9;
    f[o] = m.positions[i * 3];
    f[o + 1] = m.positions[i * 3 + 1];
    f[o + 2] = m.positions[i * 3 + 2];
    f[o + 3] = m.normals[i * 3];
    f[o + 4] = m.normals[i * 3 + 1];
    f[o + 5] = m.normals[i * 3 + 2];
    if (m.liveColors) u[o + 8] = (m.colors[i * 4] | (m.colors[i * 4 + 1] << 8) | (m.colors[i * 4 + 2] << 16) | (m.colors[i * 4 + 3] << 24)) >>> 0;
  }
  device.queue.writeBuffer(g.vertex, 0, f.buffer, f.byteOffset, f.byteLength);
}

/**
 * A model whose vertices change every frame (a posed character). `key` identifies its GPU buffers (use one object per
 * source file); `model` is the model to draw (its `positions` / `normals` are read at draw time); `prepare` runs right
 * before the frame is submitted and must put the wanted pose into `model.positions` / `model.normals`.
 */
export interface LiveModel {
  key: object;
  model: ParsedModel;
  /** Omit for a model that does not change while `key` stays the same (the 3D Modeler: a new key for every edit): it is uploaded once. */
  prepare?(): void;
}

/** Parse (and remember) the model file behind an asset id. Throws readable errors, like `renderModel`. */
export async function loadParsedModel(host: Host, assetId: string): Promise<{ bytes: ArrayBuffer; model: ParsedModel }> {
  if (!host.assetBytes) throw new Error('This app build cannot load 3D model files (the host has no assetBytes).');
  const bytes = await host.assetBytes(assetId);
  if (!bytes) throw new Error('The 3D model file is missing. Choose it again in the node.');
  let model = parsed.get(bytes);
  if (!model) {
    try {
      model = parseModelBytes(bytes);
    } catch (e) {
      model = { error: e instanceof ModelError ? e.message : `Could not read this 3D model: ${e instanceof Error ? e.message : String(e)}` };
    }
    parsed.set(bytes, model);
  }
  if ('error' in model) throw new Error(model.error);
  return { bytes, model };
}

function mat4(m: number[][]): number[] {
  // column-major from rows
  const o: number[] = [];
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o.push(m[r][c]);
  return o;
}

/** The params that place a model (see `modelPlacement`). */
export interface ModelPlaceParams extends StretchP {
  autoFit: boolean;
  posX: number;
  posY: number;
  posZ: number;
  objectScale: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  spinAround?: unknown;
  pivotX?: number;
  pivotY?: number;
  pivotZ?: number;
}

/** Where one model stands in the scene: everything `renderModel` (and the 3D Model wire) needs to place it. */
export interface ModelPlacement {
  /** Rotation, row-major 3x3 (spin applied). */
  R: ArrayLike<number>;
  /** Where the middle of the object is (Move X/Y/Z with the pivot applied). */
  pe: number[];
  /** Centre of the file's box and half its diagonal. */
  bc: number[];
  radius: number;
  /** Fit-to-view scale (1 when Fit to view is off) and the centre that is moved to the origin first. */
  fit: number;
  c: number[];
  /** Rows of [R * scale] and the translation: world = rows * point + t. */
  rows: number[][];
  t: number[];
  /** Model -> scene, column-major 4x4. */
  modelM: number[];
  /** Rotation only, column-major 4x4. */
  rotM: number[];
  centerW: number[];
  radiusW: number;
}

/**
 * The ONE place that decides how a model file is placed in the scene: world = T(pos) * R * S(s * stretch) * T(-c) (Fit to view scales the
 * model's half diagonal to 0.95 and centres it; Move X/Y/Z, Object scale, Scale X/Y/Z, rotation, spin and pivot as in the node). `renderModel`
 * draws with it and the 3D Model wire (lib/model-value.ts) carries it, so a wired model lines up with the node's own picture.
 */
export function modelPlacement(bounds: ParsedModel['bounds'], p: ModelPlaceParams, time: Pick<TimeInfo, 'phase'>): ModelPlacement {
  const spinning = p.spinX !== 0 || p.spinY !== 0 || p.spinZ !== 0;
  const phase = spinning ? spinPhase(time, p) : 0;
  const R = spunRotation(p, phase);
  const pe = pivotedPos(p, R);
  const { min, max } = bounds;
  const bc = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const radius = 0.5 * Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1;
  const fit = p.autoFit ? 0.95 / radius : 1;
  const s = fit * p.objectScale;
  const c = p.autoFit ? bc : [0, 0, 0];
  const k = stretchOf(p);
  const rows = [0, 1, 2].map((r) => [R[r * 3] * (s * k[0]), R[r * 3 + 1] * (s * k[1]), R[r * 3 + 2] * (s * k[2])]);
  const t = [0, 1, 2].map((r) => pe[r] - (rows[r][0] * c[0] + rows[r][1] * c[1] + rows[r][2] * c[2]));
  const modelM = mat4([[...rows[0], t[0]], [...rows[1], t[1]], [...rows[2], t[2]], [0, 0, 0, 1]]);
  const rotM = mat4([[R[0], R[1], R[2], 0], [R[3], R[4], R[5], 0], [R[6], R[7], R[8], 0], [0, 0, 0, 1]]);
  const centerW = [0, 1, 2].map((r) => pe[r] + rows[r][0] * (bc[0] - c[0]) + rows[r][1] * (bc[1] - c[1]) + rows[r][2] * (bc[2] - c[2]));
  return { R, pe: [...pe], bc, radius, fit, c, rows, t, modelM, rotM, centerW, radiusW: radius * s * Math.max(...k) };
}

/** The params both `object-3d` (shape "Custom model…") and the legacy `model-3d` node feed to `renderModel`. */
export interface ModelRenderParams extends GroundP, ModelPlaceParams {
  model: string[];
  autoFit: boolean;
  posX: number;
  posY: number;
  posZ: number;
  objectScale: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  shading: string;
  colorMode: string;
  baseColor: readonly number[];
  nearestTexture: boolean;
  backFaces: boolean;
  wireframe: boolean;
  wireColor: readonly number[];
  cameraType: string;
  fov: number;
  x: number;
  y: number;
  scale: number;
  lightAzimuth: number;
  lightElevation: number;
  ambient: number;
  specular: number;
  gloss: number;
  cel: boolean;
  celSteps: number;
}

/** The slice of the node's RenderCtx that `renderModel` needs (pass the ctx itself so time/item reads stay lazy). */
export interface ModelRenderCtx {
  readonly gpu: NodeGpu;
  readonly host: Host;
  readonly time: TimeInfo;
  readonly item: { readonly index: number; readonly count: number };
  /** 'final' for export: the smoke and fire shadow pictures get twice the side. */
  readonly quality?: 'preview' | 'final';
  /** `RenderCtx.deadline`: the raytracer (and the antialiasing) stop adding samples in time. */
  readonly deadline?: number;
  /** The node's `RenderCtx.provisional` (the Raytraced 3D Scene asks for itself again while its picture sharpens). Absent in plain callers. */
  provisional?(note: string): void;
  /** The node's `RenderCtx.note`: a steady line on the node's face ("Raytraced pictures are made on a computer..."). */
  note?(text: string): void;
  /** The node's `RenderCtx.playbackOnly` (smoothing left out while playing). */
  playbackOnly?: () => void;
  /** The node's `RenderCtx.inputsKey`: what arrived on its inputs, the same after upstream nodes were only drawn again. */
  inputsKey?(): string | null;
}

const FLAG: Record<keyof DeformFeat, number> = { noise: 1, map: 2, cyl: 4, inflate: 8, twist: 16, bend: 32, taper: 64, morph: 128, melt: 256, explode: 512, lowfi: 1024 };

/**
 * Ground shadow of a rasterised model: its coverage seen from the light (an orthographic render, fitted to the model's bounding
 * sphere, into a small picture) is looked up for every floor point the camera sees, along the light, and blurred by Softness. This is
 * a projected ("blob") shadow: right shape and place, no contact darkening and no self shadow. The floor is invisible; the result is
 * the model's picture with black, transparent shadow pixels added behind it.
 */
const GROUND_SHADOW_WGSL = /* wgsl */ `
${RAY_WGSL}
${FRAME_WGSL}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let base = textureSampleLevel(src, smp, uv, 0.0);
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  if (!rayAt(px, &ro, &rd)) { return base; }
  if (ro.y <= u.gY + 1e-5 || rd.y > -1e-5 || u.gStr <= 0.0) { return base; }
  let t = (u.gY - ro.y) / rd.y;
  let p = vec3f(ro.x + rd.x * t, u.gY, ro.z + rd.z * t);
  let L = normalize(u.light);
  let R = max(u.gR, 0.05);
  let reach = 2.0 * R / max(L.y, 0.2);
  let dc = length(p.xz - u.gC.xz);
  let fade = 1.0 - smoothstep(1.5 * R + 0.6 * reach, 4.0 * R + 1.4 * reach, dc);
  let lit = smoothstep(0.0, 0.12, L.y);
  if (fade <= 0.0 || lit <= 0.0) { return base; }
  let d = p - u.gC;
  let c0 = vec2f(dot(d, u.lRight), dot(d, u.lUp)) / u.lSize;
  let rad = (0.01 + 0.2 * u.gSoft * u.gSoft + 0.05 * u.gSoft) * R / u.lSize;
  var cov = 0.0;
  for (var i = 0; i < 24; i++) {
    let fi = f32(i) + 0.5;
    let r = sqrt(fi / 24.0);
    let th = fi * 2.399963;
    let o = vec2f(cos(th), sin(th)) * r * rad;
    let q = vec2f(0.5 + c0.x + o.x, 0.5 - c0.y - o.y);
    cov += textureSampleLevel(sh, smp, q, 0.0).a;
  }
  cov = cov / 24.0;
  let a = clamp(u.gStr * cov * fade * lit, 0.0, 1.0);
  return vec4f(base.rgb, base.a + a * (1.0 - base.a));
}
`;

/** Add the ground shadow to the finished picture of a model (consumes `image`). */
async function addGroundShadow(
  ctx: ModelRenderCtx,
  p: GroundP,
  size: { width: number; height: number; unit?: number },
  image: ImageValue,
  cam: CameraValue,
  g: { bottom: number; center: number[]; radius: number; light: number[] },
  redo: (lightCam: CameraValue, side: number) => Promise<ImageValue>,
  surface: CameraValue | null,
): Promise<ImageValue> {
  const L = g.light;
  const lightCam: CameraValue = {
    kind: 'camera',
    projection: 'orthographic',
    fov: 40,
    orthoSize: 2 * g.radius * 1.12,
    position: [g.center[0] + L[0] * g.radius * 4, g.center[1] + L[1] * g.radius * 4, g.center[2] + L[2] * g.radius * 4],
    target: [g.center[0], g.center[1], g.center[2]],
    roll: 0,
    shift: [0, 0],
  };
  const lb = cameraBasis(lightCam);
  const sh = await redo(lightCam, 256);
  const out = ctx.gpu.pass({
    label: 'model-3d ground shadow',
    size,
    uniforms: {
      ...cameraUniforms(cam, size.width, size.height),
      ...groundUniforms(p, surface, { bottom: g.bottom, center: g.center, radius: g.radius }),
      light: L,
      lRight: lb.right,
      lUp: lb.up,
      lSize: lightCam.orthoSize,
    },
    textures: { src: image, sh },
    wgsl: GROUND_SHADOW_WGSL,
  });
  ctx.gpu.recycle(sh);
  ctx.gpu.recycle(image);
  return out;
}

/** The numbers of the `Frame` uniform of the model shader (one per drawn model: matrices, camera, light, shading, tint, deform). */
function frameArray(f: {
  modelM: number[]; rotM: number[]; basis: ReturnType<typeof cameraBasis>; cam: CameraValue; W: number; H: number; near: number; far: number;
  light: number[]; ambient: number; specular: number; gloss: number; celBands: number; shading: number;
  tint: number[]; mode: number; nearest: boolean; wireColor: number[]; deform: number[]; objc: number[]; sunOff?: number;
  /** Antialiasing: filtered pictures, specular. Left out = neither. */
  aa?: [number, number];
  /** Reflections: mode, plane height, tolerance, levels of the mirrored picture. Left out = none. */
  mirror?: [number, number, number, number];
  /** A sea's ripples in this scene (none: left out). */
  sea?: SeaDetail;
  /** Retro 3D (left out = off). */
  psx?: PsxLook;
  /** The sun's colour, sRGB (left out = white). */
  sunColor?: readonly number[];
}): Float32Array<ArrayBuffer> {
  const { basis, cam, W, H } = f;
  const sunCol = sunRgb(f.sunColor);
  const short = Math.min(W, H);
  return new Float32Array([
    ...f.modelM,
    ...f.rotM,
    ...basis.position, PROJECTION_ID[cam.projection] ?? 1,
    ...basis.right, Math.tan((Math.min(cam.projection === 'fisheye' ? 359 : 179, Math.max(1, cam.fov)) * Math.PI) / 360),
    ...basis.up, (Math.min(360, Math.max(1, cam.fov)) * Math.PI) / 180,
    ...basis.forward, Math.max(0.001, cam.orthoSize) / 2,
    short / W, short / H, cam.shift[0] * 2, cam.shift[1] * 2,
    f.near, f.far, 0.0004, f.sunOff ?? 0,
    ...f.light, f.ambient,
    f.specular, f.gloss, f.celBands, f.shading,
    ...f.tint,
    f.mode, f.nearest ? 1 : 0, ...(f.aa ?? [0, 0]),
    ...f.wireColor,
    ...f.deform,
    ...f.objc,
    ...(f.mirror ?? [0, 0, 0, 0]),
    ...(f.sea ? [f.sea.ripples, f.sea.size, (f.sea.windDeg * Math.PI) / 180, f.sea.phase, f.sea.cycles, f.sea.free ? 1 : 0, 0, 0] : [0, 0, 0, 0, 0, 0, 0, 0]),
    f.psx?.snap ?? 0, f.psx?.warp ?? 0, f.psx?.vertexLight ? 1 : 0, 0,
    ...sunCol, 0,
    ...sunCol.map(sunToLinear), 0,
  ]);
}

const IDENTITY16 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** One `Inst` of the shader: model matrix, rotation matrix, tint, then (colour mode, shading, 0, 0). */
const INST_FLOATS = 40;
const INST_BYTES = INST_FLOATS * 4;
function writeInstance(dst: Float32Array, at: number, modelM: number[], rotM: number[], tint: number[], mode: number, shading: number, catcher = 0, mirrors = 0): void {
  dst.set(modelM, at);
  dst.set(rotM, at + 16);
  dst.set(tint, at + 32);
  dst[at + 36] = mode;
  dst[at + 37] = shading;
  dst[at + 38] = catcher;
  dst[at + 39] = mirrors;
}
/** Parts of one mesh, Material and shading that are drawn together with one instanced draw per triangle group. */
interface SceneGroup {
  q: ModelPart;
  shading: 'smooth' | 'flat' | 'unlit';
  members: ModelPart[];
  /** 0 = a part itself; 1.. = the layer of a layered material, bottom to top (`ModelPart.over`). */
  layer: number;
}
const overIds = new WeakMap<object, number>();
let overId = 0;
const overIdOf = (o: object): number => {
  let n = overIds.get(o);
  if (n === undefined) overIds.set(o, (n = ++overId));
  return n;
};
/** How many layers of clear glass are told apart (see the draw): more share the farthest one. */
const CLEAR_LAYERS = 4;
/** Tests: `maxPerBuffer` caps instances per storage buffer (to exercise the chunking without 800k copies). */
export const modelInstanceDebug = { maxPerBuffer: Infinity };

/** The 24 floats appended to the frame uniform: deform state (all zero = no deform, the vertex shader takes its original path). */
function deformFrame(deform: { p: DeformP; map: ImageValue | null } | null, p: ModelRenderParams, fit: number, c: number[], ctx: ModelRenderCtx): number[] {
  const k = stretchOf(p);
  if (!deform) return [...new Array(21).fill(0), ...k];
  const f = deformFeatures(deform.p, !!deform.map);
  let flags = 0;
  for (const k of Object.keys(f) as (keyof DeformFeat)[]) if (f[k]) flags |= FLAG[k];
  if (flags === 0 || (flags & ~(FLAG.lowfi | FLAG.cyl)) === 0) flags &= FLAG.lowfi; // low-fi alone only snaps the screen grid
  const animated = (deform.p.dNoise !== 0 && deform.p.dNoiseCycles > 0) || (deform.p.dExplode !== 0 && deform.p.dExplodeCycles > 0);
  const du = deformUniforms(deform.p, animated ? deformPhase(ctx.time, deform.p) : 0) as Record<string, number[]>;
  const geo = flags & ~FLAG.lowfi & ~FLAG.cyl ? flags : 0;
  const dfC = [...du.dfC];
  dfC[3] = f.lowfi ? Math.round(deform.p.dLowFi) * 4 : 0;
  return [p.posX, p.posY, p.posZ, p.objectScale, c[0], c[1], c[2], fit, ...du.dfA, ...du.dfB, ...dfC, geo, ...k];
}

/** First 7 characters of the first chosen model's file name without extension ("spaceship.glb" -> "Spacesh"); null when none or unknown. */
export const modelNameSuffix = (model: readonly string[] | undefined, assetName: (id: string) => string | undefined): string | null => {
  const name = model?.length ? assetName(model[0]) : undefined;
  const base = name?.replace(/\.[^.]*$/, '').trim().slice(0, 7);
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : null;
};

/** One-line description of the chosen model files, for node summaries. */
export const modelFilesSummary = (p: { model: string[] }): string => (p.model.length === 0 ? 'no model chosen' : p.model.length === 1 ? '1 model' : `${p.model.length} models`);

/**
 * Render the chosen model file into a fresh image. No file chosen = a clear (transparent) frame.
 * Throws readable errors (missing file, unsupported file, frame too large) that the engine shows on the node.
 */
export async function renderModel(
  ctx: ModelRenderCtx,
  p: ModelRenderParams,
  size: { width: number; height: number; unit?: number },
  camera: CameraValue | null,
  textureOverride: ImageValue | null,
  deform: { p: DeformP; map: ImageValue | null } | null = null,
  material: MaterialValue | null = null,
  /** Internal: this render is the light's view for a ground shadow (no ground shadow, no wireframe). */
  lightView = false,
  /** A posed character instead of the chosen file (see LiveModel). */
  live: LiveModel | null = null,
): Promise<ImageValue> {
  const out = ctx.gpu.alloc(size.width, size.height, size.unit ?? 1, 'rgba8unorm');
  const device = ctx.gpu.device;
  const W = out.width;
  const H = out.height;

  const clearOnly = () => {
    const enc = device.createCommandEncoder();
    enc.beginRenderPass({ colorAttachments: [{ view: ctx.gpu.view(out.texture), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] }).end();
    device.queue.submit([enc.finish()]);
    return out;
  };
  if (!live && !p.model.length) return clearOnly();
  let bytes: object;
  let model: ParsedModel;
  if (live) {
    bytes = live.key;
    model = live.model;
  } else {
    const loaded = await loadParsedModel(ctx.host, p.model[ctx.item.index % p.model.length]);
    bytes = loaded.bytes;
    model = loaded.model;
  }

  if (W > device.limits.maxTextureDimension2D || H > device.limits.maxTextureDimension2D || W * H * 4 * 8 > MAX_MSAA_BYTES) {
    throw new Error(`The output (${W}x${H}) is too large to render a 3D model with anti-aliasing. Use a smaller frame.`);
  }

  // --- transforms -----------------------------------------------------
  const { R, pe, bc, radius, fit, c, rows, t, modelM, rotM, centerW, radiusW } = modelPlacement(model.bounds, p, ctx.time);
  const { min, max } = model.bounds;
  // a Material that runs along each piece: the mesh with those UVs (a still model only)
  if (material && !deform && !textureOverride && !live?.prepare && !model.liveKey) {
    const [q] = pieceParts([{ mesh: model, matrix: modelM, material }]);
    if (q.mesh !== model) {
      model = bytes = q.mesh;
      material = q.material!;
    }
  }

  // --- camera ---------------------------------------------------------
  const cam = camera ?? simpleCamera({ ortho: p.cameraType === 'orthographic', fovDeg: p.fov, frameSize: p.scale, x: p.x, y: p.y, width: W, height: H });
  const basis = cameraBasis(cam);
  const dist = Math.hypot(basis.position[0] - centerW[0], basis.position[1] - centerW[1], basis.position[2] - centerW[2]);
  const reach = radiusW * 1.15;
  const exotic = cam.projection !== 'perspective' && cam.projection !== 'orthographic';
  const near = cam.projection === 'perspective' ? Math.max(dist - reach, dist * 0.002, 1e-4) : exotic ? Math.max(dist - reach, 0) : dist - reach;
  const far = Math.max(dist + reach, near + 1e-3);
  const short = Math.min(W, H);
  const az = (p.lightAzimuth * Math.PI) / 180;
  const el = (p.lightElevation * Math.PI) / 180;
  const light = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
  const mode = { model: 0, tint: 1, override: 2 }[p.colorMode as 'model'] ?? 0;
  const frame = frameArray({
    modelM, rotM, basis, cam, W, H, near, far,
    light, ambient: p.ambient, specular: p.specular, gloss: p.gloss, celBands: p.cel ? Math.max(2, Math.round(p.celSteps)) : 0,
    shading: { smooth: 0, flat: 1, unlit: 2 }[p.shading as 'smooth'] ?? 0,
    tint: rgba(p.baseColor), mode, nearest: p.nearestTexture, wireColor: rgba(p.wireColor),
    deform: deformFrame(deform, { ...p, posX: pe[0], posY: pe[1], posZ: pe[2] }, fit, c, ctx),
    objc: [pe[0], pe[1], pe[2], p.objectScale],
  });

  // --- GPU resources ----------------------------------------------------
  const gpu = ctx.gpu;
  const pl = await getPipelines(device, gpu);
  const gm = uploadModel(gpu, bytes, model, p.wireframe, !!live?.prepare);
  const groundWanted = p.groundShadow === true && !lightView;
  const frameBuf = gpu.scratch(frame.byteLength, GPUBufferUsage.UNIFORM, 'model-3d frame');
  device.queue.writeBuffer(frameBuf, 0, frame);
  const instBuf = gpu.scratch(INST_BYTES, GPUBufferUsage.STORAGE, 'model-3d instance');
  const inst = new Float32Array(INST_FLOATS);
  writeInstance(inst, 0, modelM, rotM, rgba(p.baseColor), mode, { smooth: 0, flat: 1, unlit: 2 }[p.shading as 'smooth'] ?? 0);
  device.queue.writeBuffer(instBuf, 0, inst);
  const frameBind = device.createBindGroup({
    layout: pl.frameLayout,
    entries: [
      { binding: 0, resource: { buffer: frameBuf, size: frame.byteLength } },
      { binding: 1, resource: pl.nearest },
      { binding: 2, resource: pl.linear },
      { binding: 3, resource: gpu.view(deform?.map?.texture ?? pl.white) },
      { binding: 4, resource: { buffer: pl.noSky, size: SKY_BYTES } },
      { binding: 5, resource: gpu.view(pl.white) },
      { binding: 6, resource: { buffer: pl.noShadow, size: SHADOW_BYTES } },
      { binding: 7, resource: gpu.view(pl.dummyDepth) },
      { binding: 8, resource: pl.shadowSampler },
      { binding: 9, resource: { buffer: instBuf, size: INST_BYTES } },
      { binding: 10, resource: { buffer: pl.noLights, size: LIGHT_FLOATS * 4 } },
      { binding: 11, resource: gpu.view(pl.noSmoke) },
      { binding: 12, resource: gpu.view(pl.dummyCube) },
      { binding: 13, resource: gpu.view(pl.dummyDepth) },
      { binding: 14, resource: gpu.view(pl.white) },
    ],
  });
  const temp: GPUBuffer[] = [frameBuf, instBuf];
  const matBinds: GPUBindGroup[] = [];
  const mp = material ? await getMaterialPipelines(device, material, pl) : null;
  let materialBind: GPUBindGroup | null = null;
  if (material && mp) {
    const mbuf = gpu.scratch(MATERIAL_RASTER_BYTES, GPUBufferUsage.UNIFORM, 'model-3d material frame');
    device.queue.writeBuffer(mbuf, 0, materialRasterData(material, { light, ambient: p.ambient, cel: p.cel, steps: p.celSteps, width: W, height: H, wrap: wrapBounds(model) }));
    temp.push(mbuf);
    materialBind = materialRasterGroup(device, mp.layout, material, mbuf, pl.linear, (t) => gpu.view(t));
  }
  for (const mat of model.materials) {
    let tex: GPUTexture | null = textureOverride ? textureOverride.texture : null;
    if (!tex && mat.texture?.image) tex = mat.texture.image.texture;
    else if (!tex && mat.texture && ctx.host.decodeImageBytes) {
      // the host caches decoded textures per ArrayBuffer object (stable slice kept in the parsed model)
      tex = (await ctx.host.decodeImageBytes(mat.texture.data, mat.texture.mime))?.texture ?? null;
    }
    const ub = gpu.scratch(48, GPUBufferUsage.UNIFORM, 'model-3d material');
    device.queue.writeBuffer(ub, 0, new Float32Array([...mat.baseColor, mat.alphaMode === 'opaque' ? 0 : 1, mat.alphaCutoff, tex ? 1 : 0, model.hasUVs ? 1 : 0, 0, 0, 0, 0]));
    temp.push(ub);
    matBinds.push(
      device.createBindGroup({
        layout: pl.matLayout,
        entries: [
          { binding: 0, resource: { buffer: ub, size: 48 } },
          { binding: 1, resource: gpu.view(tex ?? pl.white) },
        ],
      }),
    );
  }

  // Multisampled colour + depth are 8x the frame in memory: pooled and reused instead of created and destroyed every render.
  const msaa = gpu.scratchTexture({ width: W, height: H, format: 'rgba8unorm', sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'model-3d msaa' });
  const depth = gpu.scratchTexture({ width: W, height: H, format: 'depth24plus', sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'model-3d depth' });
  if (live?.prepare) {
    // Pose and upload in the same synchronous run as the submit below: another node sharing this character's buffers cannot slip in between.
    live.prepare();
    writeLiveVertices(device, gm, model);
  }
  const enc = device.createCommandEncoder({ label: 'model-3d' });
  const rp = enc.beginRenderPass({
    colorAttachments: [{ view: gpu.view(msaa), resolveTarget: gpu.view(out.texture), loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 0] }],
    depthStencilAttachment: { view: gpu.view(depth), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
  });
  rp.setBindGroup(0, frameBind);
  rp.setVertexBuffer(0, gm.vertex);
  rp.setIndexBuffer(gm.index, 'uint32');
  for (const g of model.groups) {
    const mat = model.materials[g.material];
    const dbl = mat.doubleSided || p.backFaces;
    rp.setPipeline(mp ? (dbl ? mp.both : mp.cull) : dbl ? pl.both : pl.cull);
    rp.setBindGroup(1, matBinds[g.material]);
    if (materialBind) rp.setBindGroup(2, materialBind);
    rp.drawIndexed(g.count, 1, g.start);
  }
  if (p.wireframe && gm.wire) {
    rp.setPipeline(pl.wire);
    rp.setBindGroup(1, matBinds[0]);
    rp.setIndexBuffer(gm.wire, 'uint32');
    rp.drawIndexed(gm.wireCount);
  }
  rp.end();
  device.queue.submit([enc.finish()]);
  gpu.releaseScratchTexture(msaa);
  gpu.releaseScratchTexture(depth);
  for (const b of temp) gpu.releaseScratch(b);
  if (groundWanted) {
    // lowest world y of the model's bounding box: the floor of the shadow (a camera that knows the real floor overrides it)
    let bottom = Infinity;
    for (const cx of [min[0], max[0]]) for (const cy of [min[1], max[1]]) for (const cz of [min[2], max[2]]) bottom = Math.min(bottom, rows[1][0] * cx + rows[1][1] * cy + rows[1][2] * cz + t[1]);
    const lp = { ...p, groundShadow: false, wireframe: false };
    return addGroundShadow(ctx, p, { width: W, height: H, unit: size.unit }, out, cam, { bottom, center: centerW, radius: radiusW, light }, (lightCam, side) => renderModel(ctx, lp, { width: side, height: side, unit: 1 }, lightCam, textureOverride, deform, null, true, live), camera);
  }
  return out;
}

/** The drawing params of `renderModel` without the model files (for a model that is already in memory). */
export type ModelDrawParams = Omit<ModelRenderParams, 'model'>;

/** A model that is already in memory, with a stable object that stands for its content: the GPU upload is cached by it (a new object = a new upload). */
export interface ModelSource {
  model: ParsedModel;
  key: object;
}

/**
 * Render a model that is already in memory (the 3D Modeler builds its mesh from a param). Same drawing as `renderModel`.
 * Pass the same `src.key` every frame while the mesh is unchanged, and a new one when it changes. An empty model gives a clear frame.
 */
export function renderModelData(
  ctx: ModelRenderCtx,
  p: ModelDrawParams,
  size: { width: number; height: number; unit?: number },
  camera: CameraValue | null,
  src: ModelSource,
  textureOverride: ImageValue | null,
  deform: { p: DeformP; map: ImageValue | null } | null = null,
  material: MaterialValue | null = null,
): Promise<ImageValue> {
  if (!src.model.triangleCount) return renderModel(ctx, { ...p, model: [] }, size, camera, null); // nothing to draw: a clear frame
  return renderModel(ctx, { ...p, model: [] }, size, camera, textureOverride, deform, material, false, { key: src.key, model: src.model });
}

/** What the 3D Scene draws with besides the parts: light, and the built-in camera (used when no Camera is wired). */
export interface PartsDrawParams extends GroundP {
  lightAzimuth: number;
  lightElevation: number;
  ambient: number;
  /** How strongly the sun shines, 0..1 (left out = 1). */
  sun?: number;
  /** The sun's colour, sRGB (left out = white). */
  sunColor?: number[];
  specular: number;
  gloss: number;
  cel: boolean;
  celSteps: number;
  cameraType: string;
  fov: number;
  x: number;
  y: number;
  scale: number;
  /** Built-in camera only: how far around the models it looks from (0 = the front, 180 = from behind) and how far above. */
  viewAzimuth?: number;
  viewElevation?: number;
}

/**
 * Centre and radius the built-in camera of the 3D Scene frames. Each part counts with its box moved and scaled by its matrix but NOT
 * turned, so turning one object does not zoom or shift the view (and the other objects do not seem to move). Unturned parts frame
 * exactly as their true box.
 */
export function framingSphere(all: readonly ModelPart[]): { centerW: number[]; radiusW: number } {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const q of all) {
    const b = unturnedBox(q.matrix, q.liquid ? q.liquid.box : q.mesh.bounds);
    for (let r = 0; r < 3; r++) {
      lo[r] = Math.min(lo[r], b.min[r]);
      hi[r] = Math.max(hi[r], b.max[r]);
    }
  }
  const centerW = [0, 1, 2].map((r) => (lo[r] + hi[r]) / 2);
  const radiusW = 0.5 * Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1;
  return { centerW, radiusW };
}

/** A local box through the translation and per-axis scale of a column-major matrix, ignoring its rotation. */
function unturnedBox(m: readonly number[], bounds: { min: readonly number[]; max: readonly number[] }): { min: number[]; max: number[] } {
  const min: number[] = [];
  const max: number[] = [];
  for (let r = 0; r < 3; r++) {
    const s = Math.hypot(m[r * 4], m[r * 4 + 1], m[r * 4 + 2]);
    const a = m[12 + r] + s * bounds.min[r];
    const b = m[12 + r] + s * bounds.max[r];
    min.push(Math.min(a, b));
    max.push(Math.max(a, b));
  }
  return { min, max };
}

/** World-space box of a part: its mesh bounds through its matrix (column-major). */
function partBox(part: ModelPart): { min: number[]; max: number[] } {
  const m = part.matrix;
  const { min, max } = part.mesh.bounds;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) {
    for (let r = 0; r < 3; r++) {
      const w = m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r];
      lo[r] = Math.min(lo[r], w);
      hi[r] = Math.max(hi[r], w);
    }
  }
  return { min: lo, max: hi };
}

/** The rotation part of a part's matrix as its own 4x4 (columns divided by their length: the matrix may carry a uniform scale). */
function rotationOf(m: number[]): number[] {
  const out = new Array<number>(16).fill(0);
  for (let c = 0; c < 3; c++) {
    const l = Math.hypot(m[c * 4], m[c * 4 + 1], m[c * 4 + 2]) || 1;
    for (let r = 0; r < 3; r++) out[c * 4 + r] = m[c * 4 + r] / l;
  }
  out[15] = 1;
  return out;
}

/** What the 3D Scene can add to a draw of its parts. */
/** "Retro 3D": the look of an early 3D console. */
export interface PsxLook {
  /** Corners snap to a grid of this many lines of the picture (0 = off). */
  snap: number;
  /** Textures mapped without perspective, 0..1. */
  warp: number;
  /** Light worked out at the corners, no highlights. */
  vertexLight: boolean;
  /** Nearest textures, no antialiasing. */
  hard: boolean;
}

export interface PartsOptions {
  /** "Retro 3D" (left out = the picture as it always was). */
  psx?: PsxLook;
  /** A wired Sky: models are lit and reflect it. */
  sky?: SkyValue | null;
  /** Draw the sky as the background (only with `sky`). */
  skyBehind?: boolean;
  /** With `skyBehind`: a sun is warm white with a glow, and the sky is read smoothly. */
  sunGlow?: boolean;
  /** With `skyBehind`: draw a sun of this many degrees across where the light comes from (0 = none). */
  sunDisc?: number;
  /** Also make the depth picture (see `depth` in the result). */
  wantDepth?: boolean;
  /** Also make a normals picture (see `normal` in the result): made from the finished depth by one extra pass, so it needs and forces the depth, for the normal and the traced picture alike. Left out = nothing extra is drawn. */
  wantNormal?: boolean;
  /** Internal: told the camera the picture is drawn with (the wired one or the built-in one that frames the parts). */
  onCamera?: (camera: CameraValue) => void;
  /** Internal: the light's view for a ground shadow. */
  lightView?: boolean;
  /** Real cast shadows from the light: every part shadows every part (and itself). */
  shadows?: boolean;
  /** Blur of those shadow edges, 0..1. */
  shadowSoftness?: number;
  /** "Shadow detail: Sharp": a second, tight sun map around what the camera sees, bias and blur in scene units. Left out = as before. */
  sharp?: boolean;
  /** "Contact shading", 0..1: a soft darkening where things meet (lib/contact-shade.ts). Left out or 0 = no extra pass. */
  contact?: number;
  /** "Firm contact": the close darkening also under things that curve away from where they touch. */
  contactFirm?: boolean;
  /** "Sky light: Matched": the Sky's light on materials is added in linear light, as raytraced does. Left out = as before. */
  skyMatched?: boolean;
  /** The biggest fire in the scene casts shadows (6 small depth passes). Left out = off. Smoke shadows follow `shadows` and need no switch. */
  fireShadows?: boolean;
  /** "Antialiasing" (lib/scene-aa.ts). Left out = the picture as it always was: 4x MSAA only. */
  aa?: AaPlan;
  /** Internal, for antialiasing: what is laid over each view before they are averaged, and the mipped pictures shared by the views. */
  eachView?: (view: { image: ImageValue; depth: ImageValue | null }, cam: CameraValue) => { image: ImageValue; depth: ImageValue | null };
  /** Internal: this is one view of an antialiased picture (drawn as it is, not averaged again). */
  aaView?: { specular: boolean };
  mips?: Mips;
  /** Raytraced: the picture is traced (lib/raytrace/rt-render.ts); what it cannot draw yet stays the normal picture, with a note. Off = nothing changes. */
  raytraced?: boolean;
  /** Passes of a raytraced picture (16 / 64 / 256). */
  rtPasses?: number;
  /** "Reflections": the largest flat glossy surface mirrors what stands on it (lib/scene-mirror.ts). Left out = not one more pass. */
  reflections?: boolean;
  /** Internal: this is the mirrored view, cut at this plane. */
  mirrorClip?: { height: number; tolerance: number };
  /** "Light in the air", 0..1: the glow of the lamps is added along the view ray (lib/lamp-air.ts). 0 or left out = not one more pass. */
  air?: number;
}

/** What "Contact shading" reads: the face's normal toward the camera and the distance from the camera (0 = takes no part). */
const GEOM_FS = /* wgsl */ `
@fragment fn fsGeom(i: VOut) -> @location(0) vec4f {
  let dpx = dpdx(i.wpos); let dpy = dpdy(i.wpos);
  var a = mt.color.a * i.col.a;
  if (mt.info.z > 0.5) { a = a * textureSampleLevel(baseTex, smpLinear, warpUv(i), 0.0).a; }
  if (mt.info.x > 0.5 && a < mt.info.y) { discard; }
  // unlit things and catchers hide what is behind them but take no shading
  if (i32(insts[i.inst].info.y) == 2 || insts[i.inst].info.z > 0.5) { return vec4f(0.0); }
  var d = length(i.wpos - fr.camPos.xyz);
  var V = normalize(fr.camPos.xyz - i.wpos);
  if (i32(fr.camPos.w) == 0) { d = dot(i.wpos - fr.camPos.xyz, fr.camFwd.xyz); V = -fr.camFwd.xyz; }
  var n = normalize(cross(dpx, dpy));
  if (dot(n, V) < 0.0) { n = -n; }
  return vec4f(n, d);
}
@fragment fn fsNoGeom() -> @location(0) vec4f { return vec4f(0.0); }
`;

const DEPTH_FS = /* wgsl */ `
fn distanceAt(i: VOut) -> f32 {
  var a = mt.color.a * i.col.a;
  if (mt.info.z > 0.5) { a = a * textureSampleLevel(baseTex, smpLinear, warpUv(i), 0.0).a; }
  if (mt.info.x > 0.5 && a < mt.info.y) { discard; }
  var d = length(i.wpos - fr.camPos.xyz);
  if (i32(fr.camPos.w) == 0) { d = dot(i.wpos - fr.camPos.xyz, fr.camFwd.xyz); }
  return d;
}
@fragment fn fsDepth(i: VOut) -> @location(0) vec4f {
  let d = distanceAt(i);
  return vec4f(d, d, d, 1.0);
}
`;

/** The distance in two half floats (a coarse part that is exact in one, and the rest), z = 1 on clear glass: see lib/liquid/wet-render.ts. */
const GUIDE_FS = /* wgsl */ `
fn inTwo(i: VOut, glass: f32) -> vec4f {
  let d = distanceAt(i);
  let unit = exp2(floor(log2(max(d, 1e-6))) - 8.0);
  let coarse = floor(d / unit) * unit;
  return vec4f(coarse, d - coarse, glass, 1.0);
}
@fragment fn fsGuide(i: VOut) -> @location(0) vec4f { return inTwo(i, 0.0); }
@fragment fn fsGuideGlass(i: VOut) -> @location(0) vec4f { return inTwo(i, 1.0); }
`;

interface DepthPipes {
  cull: GPURenderPipeline;
  both: GPURenderPipeline;
  geomCull: GPURenderPipeline;
  geomBoth: GPURenderPipeline;
  /** Glass and lamp bodies: in front of things, but nothing for Contact shading to read. */
  noGeom: GPURenderPipeline;
}
const depthPipes = new WeakMap<GPUDevice, Promise<DepthPipes>>();

/** Makes depth pipelines from one shader module. */
async function depthPipelineMaker(device: GPUDevice, base: Pipelines, code: string) {
  const module = device.createShaderModule({ label: 'model-3d depth', code });
  const info = await module.getCompilationInfo();
  const errors = info.messages.filter((m) => m.type === 'error');
  if (errors.length) throw new Error(`model-3d depth shader failed to compile: ${errors.map((e) => `line ${e.lineNum}: ${e.message}`).join('; ')}`);
  const layout = device.createPipelineLayout({ bindGroupLayouts: [base.frameLayout, base.matLayout] });
  const buffers: GPUVertexBufferLayout[] = [
    {
      arrayStride: 36,
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x2' },
        { shaderLocation: 3, offset: 32, format: 'unorm8x4' },
      ],
    },
  ];
  return (cull: GPUCullMode, entryPoint = 'fsDepth') =>
    device.createRenderPipelineAsync({
      label: 'model-3d depth ' + cull,
      layout,
      vertex: { module, entryPoint: 'vs', buffers },
      fragment: { module, entryPoint, targets: [{ format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: cull },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less-equal' },
    });
}
interface GuidePipes {
  solid: { cull: GPURenderPipeline; both: GPURenderPipeline };
  glass: { cull: GPURenderPipeline; both: GPURenderPipeline };
}
const guidePipesOf = new WeakMap<GPUDevice, Promise<GuidePipes>>();
/** Pipelines for the guide of rain's water (GUIDE_FS); only made when it rains. */
function getGuidePipelines(device: GPUDevice, base: Pipelines): Promise<GuidePipes> {
  let p = guidePipesOf.get(device);
  if (!p) {
    p = (async () => {
      const make = await depthPipelineMaker(device, base, SHADER + DEPTH_FS + GUIDE_FS);
      const [a, b, c, d] = await Promise.all([make('back', 'fsGuide'), make('none', 'fsGuide'), make('back', 'fsGuideGlass'), make('none', 'fsGuideGlass')]);
      return { solid: { cull: a, both: b }, glass: { cull: c, both: d } };
    })();
    guidePipesOf.set(device, p);
    p.catch(() => guidePipesOf.delete(device));
  }
  return p;
}

/** Pipelines that write the distance from the camera (see "Depth encoding" in docs/ENGINE.md): no anti-aliasing, one value per pixel. */
function getDepthPipelines(device: GPUDevice, base: Pipelines): Promise<DepthPipes> {
  let p = depthPipes.get(device);
  if (!p) {
    p = (async () => {
      const make = await depthPipelineMaker(device, base, SHADER + DEPTH_FS + GEOM_FS);
      const [cull, both, geomCull, geomBoth, noGeom] = await Promise.all([make('back'), make('none'), make('back', 'fsGeom'), make('none', 'fsGeom'), make('none', 'fsNoGeom')]);
      return { cull, both, geomCull, geomBoth, noGeom };
    })();
    depthPipes.set(device, p);
    p.catch(() => depthPipes.delete(device));
  }
  return p;
}

/** The sky drawn behind the picture (premultiplied), through the same camera. Consumes `image`. */
/**
 * "Sun glow" of the sky behind. The sky is magnified many times there, so it is read smoothly (cubic, four reads). A sun is thousands
 * of times brighter than the sky and, one channel at a time, tone maps to a flat yellow blob: what is that bright goes to warm white
 * instead, and spills a soft glow (from a small mip) around itself.
 */
const SUN_SKY_WGSL = /* wgsl */ `
fn skySmooth(at: vec2f) -> vec3f {
  let size = vec2f(textureDimensions(sky));
  let p = at * size - 0.5;
  let i = floor(p);
  let f = p - i;
  let f2 = f * f;
  let f3 = f2 * f;
  let w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  let w1 = (3.0 * f3 - 6.0 * f2 + 4.0) / 6.0;
  let w3 = f3 / 6.0;
  let g0 = w0 + w1;
  let g1 = 1.0 - g0;
  let a = (i - 0.5 + w1 / g0) / size;
  let b = (i + 1.5 + w3 / g1) / size;
  return textureSampleLevel(sky, smp, vec2f(a.x, a.y), 0.0).rgb * g0.x * g0.y + textureSampleLevel(sky, smp, vec2f(b.x, a.y), 0.0).rgb * g1.x * g0.y
    + textureSampleLevel(sky, smp, vec2f(a.x, b.y), 0.0).rgb * g0.x * g1.y + textureSampleLevel(sky, smp, vec2f(b.x, b.y), 0.0).rgb * g1.x * g1.y;
}
fn sunSky(at: vec2f) -> vec3f {
  let c = skySmooth(at) * u.sStr;
  // the glow: what is far above 1 near this direction (a ring of reads of a small mip, so no texel squares show)
  var spill = vec3f(0.0);
  for (var k = 0; k < 13; k++) {
    let a = f32(k) * 2.39996;
    let r = sqrt(f32(k) / 13.0) * 0.012;
    let s = textureSampleLevel(sky, smp, at + vec2f(cos(a) * 0.5, sin(a)) * r, 2.5).rgb * u.sStr;
    let top = max(s.r, max(s.g, s.b));
    spill += s * (max(top - 6.0, 0.0) / max(top, 1e-4));
  }
  spill /= 13.0;
  let glow = 1.0 - exp(-max(spill.r, max(spill.g, spill.b)) * 0.012);
  let around = mix(skyToDisplay(c), vec3f(1.0, 0.86, 0.6) * u.sunT, glow * 0.85);
  let hot = smoothstep(60.0, 500.0, max(c.r, max(c.g, c.b)));
  return mix(around, vec3f(1.0, 0.985, 0.9) * u.sunT, hot);
}
`;

/** The drawn sun: the light's direction and the disc's radius in radians (0 = none). */
function discUniforms(p: { lightAzimuth: number; lightElevation: number; sunColor?: number[] }, diameter?: number): Record<string, number | number[]> {
  const az = (p.lightAzimuth * Math.PI) / 180;
  const el = (p.lightElevation * Math.PI) / 180;
  return { dX: Math.sin(az) * Math.cos(el), dY: Math.sin(el), dZ: -Math.cos(az) * Math.cos(el), dR: ((diameter ?? 0) * Math.PI) / 360, sunT: sunRgb(p.sunColor) };
}

const SKY_BACKGROUND_WGSL = /* wgsl */ `
${RAY_WGSL}
${FRAME_WGSL}
${TONE_WGSL}
${SUN_SKY_WGSL}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let base = textureSampleLevel(src, smp, uv, 0.0);
  if (base.a >= 0.999) { return base; }
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  if (!rayAt(px, &ro, &rd)) { return base; }
  let r = vec3f(rd.x * u.sCos - rd.z * u.sSin, rd.y, rd.z * u.sCos + rd.x * u.sSin);
  let suv = vec2f(atan2(r.x, r.z) / TAU + 0.5, 0.5 - asin(clamp(r.y, -1.0, 1.0)) / PI);
  var c = skyToDisplay(textureSampleLevel(sky, smp, suv, 0.0).rgb * u.sStr);
  if (u.sGlow > 0.5) { c = sunSky(suv); }
  if (u.dR > 0.0) {
    // the drawn sun, where the light comes from: warmer the lower it stands, with a glow round it. The models are in front of it.
    let a = acos(clamp(dot(normalize(rd), vec3f(u.dX, u.dY, u.dZ)), -1.0, 1.0));
    let warm = mix(vec3f(1.0, 0.56, 0.24), vec3f(1.0, 0.94, 0.78), smoothstep(0.0, 0.35, u.dY));
    c += (vec3f(1.0) - min(c, vec3f(1.0))) * warm * u.sunT * 0.65 * exp(-max(a - u.dR, 0.0) / (u.dR * 3.0));
    c = mix(mix(warm, vec3f(1.0), 0.45) * u.sunT, c, smoothstep(u.dR * 0.9, u.dR * 1.1, a));
  }
  return base + vec4f(c, 1.0) * (1.0 - base.a);
}
`;

/**
 * The smoke's shadow in the sun camera's frame, one picture per scene: for each texel a ray goes along the sun through the gas box (24 steps
 * through the picture of tiles) and writes r = light let through, g / b = where the smoke starts / ends (depth 0..1 of the sun map), a = 1.
 * Another gas is merged into the picture so far (`P`): lights multiply, the start is the nearer, the end the farther.
 */
const smokeShadowWgsl = (hasPrev: boolean) => /* wgsl */ `
fn tileAt(xy: vec2f, z: f32) -> f32 {
  let cols = u.dims.w;
  let ty = floor(z / cols);
  let tx = z - ty * cols;
  let sz = vec2f(textureDimensions(A));
  return textureSampleLevel(A, smp, (vec2f(tx * u.dims.x, ty * u.dims.y) + xy) / sz, 0.0).x;
}
fn dens(g: vec3f) -> f32 {
  let c = clamp(g + vec3f(0.5), vec3f(0.5), u.dims.xyz - vec3f(0.5));
  let zf = c.z - 0.5;
  let z0 = floor(zf);
  let z1 = min(z0 + 1.0, u.dims.z - 1.0);
  return mix(tileAt(c.xy, z0), tileAt(c.xy, z1), zf - z0);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let o = u.cpos + u.crt * ((uv.x * 2.0 - 1.0) * u.cs.x) + u.cup * ((1.0 - 2.0 * uv.y) * u.cs.x);
  let rd = u.cfw;
  let inv = 1.0 / select(rd, vec3f(1e-6), abs(rd) < vec3f(1e-6));
  let a = (u.lo - o) * inv;
  let b = (u.hi - o) * inv;
  let tn = max(max(min(a.x, b.x), min(a.y, b.y)), min(a.z, b.z));
  let tf = min(min(max(a.x, b.x), max(a.y, b.y)), max(a.z, b.z));
  var res = vec4f(1.0);
  let t0 = max(tn, 0.0);
  if (tf > t0) {
    let ds = (tf - t0) / 24.0;
    let invCell = u.dims.xyz / (u.hi - u.lo);
    let range = max(u.cs.z - u.cs.y, 1e-5);
    var od = 0.0;
    var s0 = 1e9;
    var s1 = -1e9;
    for (var i = 0; i < 24; i++) {
      let t = t0 + (f32(i) + 0.5) * ds;
      let g = (o + rd * t - u.lo) * invCell - vec3f(0.5);
      var d = dens(g);
      let e = min(min(g.x, u.dims.x - 1.0 - g.x), min(min(g.z, u.dims.z - 1.0 - g.z), u.dims.y - 1.0 - g.y));
      d = d * smoothstep(0.0, 7.0, e);
      let k = d * u.cs.w * ds;
      if (k > 0.004) { s0 = min(s0, t - 0.5 * ds); s1 = max(s1, t + 0.5 * ds); }
      od += k;
    }
    if (s1 > s0) { res = vec4f(exp(-od), clamp((s0 - u.cs.y) / range, 0.0, 1.0), clamp((s1 - u.cs.y) / range, 0.0, 1.0), 1.0); }
  }
  ${
    hasPrev
      ? `let pv = textureSampleLevel(P, smp, uv, 0.0);
  if (pv.r > 0.9999) { return res; }
  if (res.r > 0.9999) { return pv; }
  return vec4f(pv.r * res.r, min(pv.g, res.g), max(pv.b, res.b), 1.0);`
      : 'return res;'
  }
}
`;

const GAS_OVER_WGSL = 'fn fx(uv: vec2f, px: vec2f) -> vec4f { let g = textureSampleLevel(G, smp, uv, 0.0); let s = textureSampleLevel(S, smp, uv, 0.0); return g + s * (1.0 - g.a); }';
// the nearer of the scene's depth and the gas's (a = 1 where there is something)
const GAS_DEPTH_WGSL =
  'fn fx(uv: vec2f, px: vec2f) -> vec4f { let d = textureSampleLevel(D, smpNearest, uv, 0.0); let g = textureSampleLevel(G, smpNearest, uv, 0.0); if (g.a > 0.5 && (d.a < 0.5 || g.r < d.r)) { return g; } return d; }';

/** The gases that light the scene: biggest box first, at most MAX_FIRE_LIGHTS (the same list for the normal and the traced picture). */
function fireSourcesOf(gases: readonly ModelPart[]) {
  return gases
    .filter((q) => q.volume!.gas!.lights !== false)
    .map((q) => q.volume!.gas!)
    .sort((a, b) => (b.hi[0] - b.lo[0]) * (b.hi[1] - b.lo[1]) * (b.hi[2] - b.lo[2]) - (a.hi[0] - a.lo[0]) * (a.hi[1] - a.lo[1]) * (a.hi[2] - a.lo[2]))
    .slice(0, MAX_FIRE_LIGHTS);
}

// Raytraced, drawn on top (Toon, Matcap, Hologram, Wire): the overlay wins where it has a surface and the traced depth is 0 or not nearer (1 % slack)
const RT_OVER_TEST_WGSL = 'fn overWins(uv: vec2f) -> bool { let od = textureSampleLevel(OD, smpNearest, uv, 0.0); let td = textureSampleLevel(TD, smpNearest, uv, 0.0); return od.a > 0.5 && (td.a < 0.5 || od.r <= td.r * 1.01); }';
const RT_OVER_WGSL = RT_OVER_TEST_WGSL + 'fn fx(uv: vec2f, px: vec2f) -> vec4f { let t = textureSampleLevel(T, smp, uv, 0.0); if (!overWins(uv)) { return t; } let o = textureSampleLevel(O, smp, uv, 0.0); return o + t * (1.0 - o.a); }';
const RT_OVER_DEPTH_WGSL = RT_OVER_TEST_WGSL + 'fn fx(uv: vec2f, px: vec2f) -> vec4f { if (overWins(uv)) { return textureSampleLevel(OD, smpNearest, uv, 0.0); } return textureSampleLevel(TD, smpNearest, uv, 0.0); }';

/** The numbers a fire's light is made of (a changed fire starts a new traced picture). */
function fireLightsKey(sources: readonly NonNullable<NonNullable<ModelPart['volume']>['gas']>[]): string {
  return sources.map((g) => [...g.lo, ...g.hi, g.nx, g.ny, g.nz, g.cols, g.time, g.look.flameGain, ...g.look.flame.flat()].join(',')).join(';');
}

/**
 * Draw several meshes of a 3D Model wire (the 3D Scene node) into ONE picture. Every part is drawn with the shader and
 * pipelines of `renderModel`, into one shared multisampled depth buffer, so parts hide each other correctly.
 *
 * Without a wired camera the built-in camera frames ALL parts (centre and size of their joint bounding sphere), so a first
 * scene is in view without touching a setting. A part whose mesh has `liveKey` (a posed character) keeps one GPU buffer that is
 * rewritten when its mesh object changes; every other mesh is uploaded once per mesh object (LRU, shared with `renderModel`).
 * A part with a `material` is drawn with that Material's own shader (same code path as `renderModel`).
 * A wired sky (`opts.sky`): models are lit by it (nine soft-light colours) and reflect it (the panorama's mip chain: shiny = sharp,
 * rough = blurred), their own light stays as an extra sun, the colours are tone mapped; `skyBehind` then draws it as the background.
 * The depth picture (`opts.wantDepth`) is a second, non-multisampled pass: rgba16float, r = g = b = distance from the camera, a = 1 on a hit.
 * LIMITS: no wireframe or deform per part; a part's own scale must be uniform (normals use its rotation only).
 */
export async function renderModelPartsFull(
  ctx: ModelRenderCtx,
  p: PartsDrawParams,
  size: { width: number; height: number; unit?: number },
  camera: CameraValue | null,
  allParts: readonly ModelPart[],
  opts: PartsOptions = {},
): Promise<{ image: ImageValue; depth: ImageValue | null; normal: ImageValue | null; cam: CameraValue | null }> {
  // surfaces a Material moves get their finer mesh before anything looks at them (framing, shadows, rays, depth)
  // (Texture runs along: Each piece; first, so that displacement reads the new UVs)
  allParts = pieceParts(allParts);
  // (then layered materials become one part per layer, their shape read on the meshes from before the relief)
  allParts = await surfaceMaskParts(ctx, await displaceParts(ctx, allParts), allParts);
  const glowing = opts.lightView !== true && (opts.air ?? 0) > 0 ? lampsOf(allParts).filter((l) => l.kind !== 'sun') : [];
  const seen: { cam: CameraValue | null } = { cam: null };
  // the picture with the lamps' glow in the air over it (needs the depth and the camera)
  const withAir = async (wantDepth: boolean): Promise<{ image: ImageValue; depth: ImageValue | null }> => {
    if (!glowing.length) return renderModelPartsBase(ctx, p, size, camera, allParts, wantDepth ? { ...opts, wantDepth, onCamera: (c) => { seen.cam = c; } } : opts);
    // with antialiasing the glow goes over each view before they are averaged, so it ends where each view's things do
    const lay = (v: { image: ImageValue; depth: ImageValue | null }, cam: CameraValue) => {
      const image = addLampAir(ctx.gpu, v.image, v.depth!, cam, glowing, opts.air!);
      ctx.gpu.recycle(v.image);
      return { image, depth: v.depth };
    };
    const b = await renderModelPartsBase(ctx, p, size, camera, allParts, { ...opts, wantDepth: true, eachView: lay, onCamera: (c) => { seen.cam = c; } });
    const laid = b.laid || !seen.cam ? b : lay(b, seen.cam);
    if (!wantDepth) ctx.gpu.recycle(laid.depth!);
    return { image: laid.image, depth: wantDepth ? laid.depth : null };
  };
  if (opts.wantNormal !== true) return { ...(await withAir(opts.wantDepth === true)), normal: null, cam: null };
  const r = await withAir(true);
  const cam = seen.cam;
  const depth = r.depth!;
  // nothing drawn (no camera was needed): empty normals
  const normal = ctx.gpu.pass({
    label: 'model-3d normals',
    size: { width: depth.width, height: depth.height, unit: depth.unit },
    format: 'rgba16float',
    uniforms: cam ? cameraUniforms(cam, depth.width, depth.height) : {},
    textures: { D: depth },
    wgsl: cam ? NORMALS_FROM_DEPTH_WGSL : 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }',
  });
  // the depth was only made for the normals: give it back
  if (opts.wantDepth !== true) ctx.gpu.recycle(depth);
  return { image: r.image, depth: opts.wantDepth === true ? depth : null, normal, cam };
}

/**
 * Normals of the finished picture, from its depth (the Depth encoding of docs/ENGINE.md): each pixel's surface point is the camera ray times
 * the depth; the normal is the cross of the steps to the neighbours (the nearer neighbour on each axis, so an edge does not tilt it), turned
 * toward the camera. World space, stored as n * 0.5 + 0.5 (x right, y up, z forward), a = 1 where a surface was hit.
 */
const NORMALS_FROM_DEPTH_WGSL = /* wgsl */ `
${RAY_WGSL}
${FRAME_WGSL}
fn surfAt(px: vec2f, hit: ptr<function, bool>, rdOut: ptr<function, vec3f>) -> vec3f {
  let sz = vec2f(textureDimensions(D));
  let q = clamp(px, vec2f(0.5), sz - vec2f(0.5));
  let v = textureSampleLevel(D, smp, q / sz, 0.0);
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  let ok = rayAt(q, &ro, &rd);
  *hit = ok && v.a > 0.5;
  *rdOut = rd;
  return ro + rd * v.r;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var h0 = false; var h1 = false; var h2 = false; var h3 = false; var h4 = false;
  var rd = vec3f(0.0, 0.0, 1.0);
  var tmp = vec3f(0.0);
  let c = surfAt(px, &h0, &rd);
  if (!h0) { return vec4f(0.0); }
  let r = surfAt(px + vec2f(1.0, 0.0), &h1, &tmp);
  let l = surfAt(px - vec2f(1.0, 0.0), &h2, &tmp);
  let d = surfAt(px + vec2f(0.0, 1.0), &h3, &tmp);
  let t = surfAt(px - vec2f(0.0, 1.0), &h4, &tmp);
  var dx = r - c; var okx = h1;
  if (!h1 || (h2 && length(c - l) < length(r - c))) { dx = c - l; okx = h2; }
  var dy = d - c; var oky = h3;
  if (!h3 || (h4 && length(c - t) < length(d - c))) { dy = c - t; oky = h4; }
  if (!okx || !oky) { return vec4f(-rd * 0.5 + 0.5, 1.0); }
  var n = cross(dy, dx);
  let len = length(n);
  if (len < 1e-12) { return vec4f(-rd * 0.5 + 0.5, 1.0); }
  n = n / len;
  if (dot(n, rd) > 0.0) { n = -n; }
  return vec4f(n * 0.5 + 0.5, 1.0);
}
`;

/**
 * What the built-in camera and the light frame: the box of the solid parts, liquids and gases (`lo`, `hi`, the floor under the solid ones),
 * and the turn-proof sphere around them (so turning one object does not move the view).
 */
function frameParts(parts: readonly ModelPart[], solids: readonly ModelPart[], liquids: readonly ModelPart[], gases: readonly ModelPart[], fogs: readonly ModelPart[], allParts: readonly ModelPart[]) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  // a fog fills no box: with nothing else in the scene a plain box around the default floor and objects is framed
  const framed: ModelPart[] = [...solids, ...liquids, ...gases];
  if (!framed.length) {
    const any: ModelPart = fogs[0] ?? allParts.find((q) => q.light) ?? parts[0];
    framed.push({ ...any, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], mesh: { ...any.mesh, bounds: { min: [-1.5, -1.5, -1.5], max: [1.5, 1.5, 1.5] } } });
  }
  // the ground shadow lands under solid parts and liquids only, never under a gas or fog box
  let solidBottom = Infinity;
  for (const q of framed) {
    const b = q.liquid ? partBox({ ...q, mesh: { ...q.mesh, bounds: q.liquid.box } }) : partBox(q);
    if (solids.includes(q) || liquids.includes(q)) solidBottom = Math.min(solidBottom, b.min[1]);
    for (let r = 0; r < 3; r++) {
      lo[r] = Math.min(lo[r], b.min[r]);
      hi[r] = Math.max(hi[r], b.max[r]);
    }
  }
  // rain falls past the picture's edge: with models in the scene the camera frames them, not the whole shower
  const inView = solids.length ? framed.filter((q) => !q.liquid?.streaks) : framed;
  const { centerW, radiusW } = framingSphere(inView);
  return { lo, hi, solidBottom, centerW, radiusW: Math.max(radiusW, 1e-3) };
}

/** The built-in camera of a picture of parts: the node's Frame settings around the framing sphere. */
function builtinView(p: PartsDrawParams, centerW: readonly number[], radiusW: number, width: number, height: number): CameraValue {
  const unit = simpleCamera({ ortho: p.cameraType === 'orthographic', fovDeg: p.fov, frameSize: p.scale, x: p.x, y: p.y, width, height });
  const az = ((p.viewAzimuth ?? 0) * Math.PI) / 180;
  const el = ((p.viewElevation ?? 0) * Math.PI) / 180;
  const dd = -unit.position[2]; // the camera sits this far in front of the models (-z)
  const pos: [number, number, number] = [dd * Math.cos(el) * Math.sin(az), dd * Math.sin(el), -dd * Math.cos(el) * Math.cos(az)];
  return {
    ...unit,
    position: [centerW[0] + pos[0] * radiusW, centerW[1] + pos[1] * radiusW, centerW[2] + pos[2] * radiusW],
    target: [centerW[0], centerW[1], centerW[2]],
    orthoSize: unit.orthoSize * radiusW,
  };
}

/**
 * The camera a 3D Scene of these parts is drawn with when none is wired (the very code the renderer runs), and the box of what it
 * frames. The on-picture light handles (ui/viewer/LightOverlay.tsx) place themselves with it.
 */
export function sceneFraming(p: PartsDrawParams, allParts: readonly ModelPart[], width: number, height: number): { camera: CameraValue; min: [number, number, number]; max: [number, number, number] } {
  const parts = allParts.filter((q) => q.mesh.triangleCount > 0 && q.matrix.length === 16 && !q.liquid);
  const solids = parts.filter((q) => !q.lampBody);
  const liquids = allParts.filter((q) => q.liquid && q.matrix.length === 16);
  const gases = allParts.filter((q) => q.volume?.gas);
  const fogs = allParts.filter((q) => q.volume?.fog);
  if (!parts.length && !liquids.length && !gases.length && !fogs.length && !allParts.some((q) => q.light)) {
    return { camera: builtinView(p, [0, 0, 0], 1, width, height), min: [-1, -1, -1], max: [1, 1, 1] };
  }
  const f = frameParts(parts, solids, liquids, gases, fogs, allParts);
  return { camera: builtinView(p, f.centerW, f.radiusW, width, height), min: f.lo as [number, number, number], max: f.hi as [number, number, number] };
}

async function renderModelPartsBase(
  ctx: ModelRenderCtx,
  p: PartsDrawParams,
  size: { width: number; height: number; unit?: number },
  camera: CameraValue | null,
  allParts: readonly ModelPart[],
  opts: PartsOptions = {},
): Promise<{ image: ImageValue; depth: ImageValue | null; laid?: boolean }> {
  const { sky = null, lightView = false } = opts;
  const out = ctx.gpu.alloc(size.width, size.height, size.unit ?? 1, 'rgba8unorm');
  const gpu = ctx.gpu;
  const device = gpu.device;
  const W = out.width;
  const H = out.height;
  const parts = allParts.filter((q) => q.mesh.triangleCount > 0 && q.matrix.length === 16 && !q.liquid);
  // the bodies of shown lamps are drawn like any part, but they neither frame the view nor cast or catch a shadow. A layer of a
  // layered material is its base's own triangles again: only the colour passes draw it.
  const solids = parts.filter((q) => !q.lampBody && !q.over);
  const airAsked = (opts.air ?? 0) > 0 && !lightView && lampsOf(allParts).some((l) => l.kind !== 'sun');
  // liquids (a Liquid 3D's part) are drawn after the models, over them, by the liquid renderer (not in the light's view of a ground shadow)
  const liquids = lightView ? [] : allParts.filter((q) => q.liquid && q.matrix.length === 16);
  // gases and fogs (a Smoke & Fire 3D, Explosion 3D or Fog 3D part) are drawn after the liquids, over the picture so far, hidden behind nearer models
  const gases = lightView ? [] : allParts.filter((q) => q.volume?.gas);
  const fogs = lightView ? [] : allParts.filter((q) => q.volume?.fog);
  const wantDepth = opts.wantDepth === true;
  const clearImage = (img: ImageValue) => {
    const enc = device.createCommandEncoder();
    enc.beginRenderPass({ colorAttachments: [{ view: gpu.view(img.texture), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] }).end();
    device.queue.submit([enc.finish()]);
    return img;
  };
  if (!parts.length && !liquids.length && !gases.length && !fogs.length && !airAsked) {
    return { image: clearImage(out), depth: wantDepth ? clearImage(gpu.alloc(W, H, size.unit ?? 1, 'rgba16float')) : null };
  }
  if (W > device.limits.maxTextureDimension2D || H > device.limits.maxTextureDimension2D || W * H * 4 * 8 > MAX_MSAA_BYTES) {
    throw new Error(`The output (${W}x${H}) is too large to render a 3D scene with anti-aliasing. Use a smaller frame.`);
  }

  const { lo, hi, solidBottom, centerW, radiusW } = frameParts(parts, solids, liquids, gases, fogs, allParts);
  const cam = camera ?? builtinView(p, centerW, radiusW, W, H);
  opts.onCamera?.(cam);
  const basis = cameraBasis(cam);
  const dist = Math.hypot(basis.position[0] - centerW[0], basis.position[1] - centerW[1], basis.position[2] - centerW[2]);
  const reach = radiusW * 1.15;
  const exotic = cam.projection !== 'perspective' && cam.projection !== 'orthographic';
  const near = cam.projection === 'perspective' ? Math.max(dist - reach, dist * 0.002, 1e-4) : exotic ? Math.max(dist - reach, 0) : dist - reach;
  const far = Math.max(dist + reach, near + 1e-3);
  const az = (p.lightAzimuth * Math.PI) / 180;
  const el = (p.lightElevation * Math.PI) / 180;
  const light = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];

  // the distances again but finer, and where the clear glass is: what rain's water on things is laid on
  let wetGuide: ImageValue | null = null;
  // Rain's water on things, then what falls, over a picture whose distance picture is `depthT`; takes over `picture`
  const layRain = (q: ModelPart, picture: ImageValue, depthT: ImageValue | null): ImageValue => {
    const l = q.liquid!;
    if (!l.wet) return picture;
    const offset: [number, number, number] = [q.matrix[12], q.matrix[13], q.matrix[14]];
    const frameSize = { width: W, height: H, unit: size.unit ?? 1 };
    let image = picture;
    if (depthT) {
      const wetted = drawWet(gpu, { image, depth: depthT, guide: wetGuide, camera: cam, size: frameSize, sky, light: light as [number, number, number], lamps: lampsOf(allParts, 4), wet: l.wet, fine: l.wet.fine, offset });
      if (wetted !== image) gpu.recycle(image);
      image = wetted;
    }
    const mid = l.box.min.map((v, i) => (v + l.box.max[i]) / 2 + offset[i]);
    const eye = cameraBasis(cam).position;
    const drawn = drawStreaks(gpu, { image, depth: depthT, camera: cam, size: frameSize, streaks: l.streaks ?? { data: new Float32Array(0), width: l.spacing / 4 }, drips: l.wet.drips, splashes: l.wet.splashes, offset, sky, focus: Math.hypot(eye[0] - mid[0], eye[1] - mid[1], eye[2] - mid[2]) });
    if (drawn !== image) gpu.recycle(image);
    return drawn;
  };

  // Liquids, gases and fogs laid over a picture and hidden where a model (or an earlier one) is nearer. Used by the normal picture and the traced one.
  const layerVolumes = (picture: ImageValue, sceneDepthIn: ImageValue, sun: { map: GPUTexture; uniform: GPUBuffer } | undefined, gasList: readonly ModelPart[] = gases, liquidList: readonly ModelPart[] = liquids, lampLight?: { buffer: GPUBuffer; cube?: GPUTexture }): { image: ImageValue; depth: ImageValue | null } => {
    let image = picture;
    let sceneDepth = sceneDepthIn;
    const frameSize = { width: W, height: H, unit: size.unit ?? 1 };
    for (const q of liquidList) {
      const l = q.liquid!;
      const box = l.box;
      const r = renderLiquid(gpu, {
        positions: l.positions,
        spacing: l.spacing,
        center: [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2],
        offset: [q.matrix[12], q.matrix[13], q.matrix[14]],
        camera: cam,
        size: frameSize,
        look: l.look,
        light: light as [number, number, number],
        env: null,
        sky,
        skyTop: [0.16, 0.4, 0.88],
        skyHorizon: [0.92, 0.96, 1],
        wantDepth: true,
        scene: { image, depth: sceneDepth },
        streaks: l.wet ? undefined : l.streaks,
      });
      gpu.recycle(image);
      gpu.recycle(sceneDepth);
      image = r.image;
      sceneDepth = r.depth!;
      image = layRain(q, image, sceneDepth);
    }
    // lamps light the smoke too: the scene's own lights buffer and shadow layers, or (over a traced picture) one made here, without shadows
    let gasLamps = lampLight;
    let ownLamps: GPUBuffer | null = null;
    const bare = !gasLamps && gasList.length ? lampsOf(allParts) : [];
    if (bare.length) {
      ownLamps = gpu.scratch(LIGHT_FLOATS * 4, GPUBufferUsage.STORAGE, 'smoke lamps');
      const head = new Float32Array(LIGHT_FLOATS);
      packLamps(head, bare, 0, null);
      device.queue.writeBuffer(ownLamps, 0, head);
      gasLamps = { buffer: ownLamps };
    }
    for (const q of gasList) {
      const g = q.volume!.gas!;
      // marched with the scene's camera and sun, stopping where a model is nearer (the scene's depth)
      const r = renderGas(gpu, {
        atlas: { image: g.atlas, cols: g.cols },
        nx: g.nx,
        ny: g.ny,
        nz: g.nz,
        lo: g.lo,
        hi: g.hi,
        camera: cam,
        size: frameSize,
        light: light as [number, number, number],
        time: g.time,
        look: g.look,
        hide: sceneDepth,
        wantDepth: true,
        sparks: g.sparks,
        maxSteps: g.maxSteps,
        // the models' shadows reach into the smoke (only with the Shadows switch on: it is that switch that makes the sun map real)
        sun,
        sunStrength: Math.min(1, Math.max(0, p.sun ?? 1)),
        lamps: gasLamps,
      });
      const over = gpu.pass({ label: 'gas over scene', size: frameSize, textures: { S: image, G: r.image }, wgsl: GAS_OVER_WGSL });
      const nearest = gpu.pass({ label: 'gas depth merge', size: frameSize, format: 'rgba16float', textures: { D: sceneDepth, G: r.depth! }, wgsl: GAS_DEPTH_WGSL });
      gpu.recycle(image);
      gpu.recycle(sceneDepth);
      gpu.recycle(r.image);
      gpu.recycle(r.depth!);
      image = over;
      sceneDepth = nearest;
    }
    if (ownLamps) gpu.releaseScratch(ownLamps);
    for (const q of fogs) {
      // the fog drawn over the whole picture so far, by the distance of what is in it (the depth stays as it was)
      const fogged = drawFog(gpu, { fog: q.volume!.fog!, camera: cam, picture: image, depth: sceneDepth, size: frameSize });
      gpu.recycle(image);
      image = fogged;
    }
    if (!wantDepth) {
      gpu.recycle(sceneDepth);
      return { image, depth: null };
    }
    return { image, depth: sceneDepth };
  };

  // Raytraced: the traced picture, or (while it is not ready, or cannot be made) the normal one below. Never in the light's view of a ground shadow.
  if (opts.raytraced === true && !lightView && allParts.some((q) => { const k = rtRole(q); return k === 'traced' || k === 'standIn' || k === 'liquid'; })) { // a liquid is traced as a surface
    // what the tracer does not draw: Toon / Matcap (real look), Hologram, Wire go on top; smoke, fire and fog are marched over the picture
    const overlay = allParts.filter((q) => { const k = rtRole(q); return (k === 'standIn' || k === 'over') && q.mesh.triangleCount > 0 && q.matrix.length === 16; });
    // smoke and fire the tracer draws itself (the biggest boxes) are not marched again on top; any further box and the fogs are
    const tracedGas = new Set(rtTracedGases(allParts));
    const overGases = gases.filter((q) => !tracedGas.has(q));
    // rain's falling drops are not traced: they go on top, hidden by the traced distance
    const streaked = liquids.filter((q) => q.liquid!.streaks?.data.length || q.liquid!.wet);
    const needDepth = wantDepth || overlay.length > 0 || overGases.length > 0 || fogs.length > 0 || streaked.length > 0;
    // fire lights and lamps, made as the normal picture makes them, for this ask only
    const rtFire = fireSourcesOf(gases);
    const rtLamps = lampsOf(allParts, MAX_LIGHTS - rtFire.length);
    let rtLights: GPUBuffer | null = null;
    const rtTemp: GPUBuffer[] = [];
    if (rtFire.length || rtLamps.length) {
      rtLights = gpu.scratch(LIGHT_FLOATS * 4, GPUBufferUsage.STORAGE, 'raytraced fire lights');
      const head = new Float32Array(LIGHT_FLOATS);
      packLamps(head, rtLamps, rtFire.length, null);
      device.queue.writeBuffer(rtLights, 0, head);
      const lenc = device.createCommandEncoder({ label: 'raytraced fire lights' });
      rtTemp.push(rtLights, ...encodeFireLights(gpu, lenc, rtLights, rtFire));
      device.queue.submit([lenc.finish()]);
    }
    let answer: Awaited<ReturnType<typeof renderRaytraced>>;
    try {
      answer = await renderRaytraced(ctx, {
        p: { ...p, shadowSoftness: opts.shadowSoftness },
        width: W,
        height: H,
        unit: size.unit ?? 1,
        camera: cam,
        parts: allParts,
        light: light as [number, number, number],
        sky,
        skyBehind: opts.skyBehind === true,
        passes: opts.rtPasses ?? 64,
        // Ground shadow: a real catcher square under the models (raster adds it afterwards; a traced answer must not)
        ground: p.groundShadow === true ? ((g) => ({ y: g.gY as number, center: [centerW[0], centerW[1], centerW[2]] as [number, number, number], radius: radiusW, strength: g.gStr as number }))(groundUniforms(p, null, { bottom: Number.isFinite(solidBottom) ? solidBottom : lo[1], center: centerW, radius: radiusW })) : null,
        wantDepth: needDepth,
        lights: rtLights,
        lightsKey: rtFire.length || rtLamps.length ? `${fireLightsKey(rtFire)}${rtLamps.length ? `|${lampsKey(rtLamps)}` : ''}` : undefined,
        toneWgsl: TONE_WGSL,
        aa: opts.aa?.improved === true,
      });
    } finally {
      for (const b of rtTemp) gpu.releaseScratch(b);
    }
    if (answer.kind === 'picture') {
      gpu.recycle(out);
      let image = answer.image;
      let depthT = answer.depth;
      if (overlay.length && depthT) {
        // the normal draw of just those parts, laid over the traced picture where they are nearer
        const over = await renderModelPartsFull(ctx, { ...p, groundShadow: false }, size, cam, overlay, { sky, skyBehind: false, wantDepth: true, raytraced: false });
        const merged = gpu.pass({ label: 'raytraced over', size: { width: W, height: H, unit: size.unit ?? 1 }, textures: { T: image, O: over.image, TD: depthT, OD: over.depth! }, wgsl: RT_OVER_WGSL });
        const mergedDepth = gpu.pass({ label: 'raytraced over depth', size: { width: W, height: H, unit: size.unit ?? 1 }, format: 'rgba16float', textures: { TD: depthT, OD: over.depth! }, wgsl: RT_OVER_DEPTH_WGSL });
        gpu.recycle(image);
        gpu.recycle(depthT);
        gpu.recycle(over.image);
        gpu.recycle(over.depth!);
        image = merged;
        depthT = mergedDepth;
      }
      for (const q of streaked) {
        if (q.liquid!.wet) {
          image = layRain(q, image, depthT);
          continue;
        }
        const drawn = drawStreaks(gpu, { image, depth: depthT, camera: cam, size: { width: W, height: H, unit: size.unit ?? 1 }, streaks: q.liquid!.streaks!, offset: [q.matrix[12], q.matrix[13], q.matrix[14]], sky });
        if (drawn !== image) gpu.recycle(image);
        image = drawn;
      }
      if (overGases.length || fogs.length) {
        // the tracer drew the liquids itself: they are not drawn again
        const r = layerVolumes(image, depthT!, undefined, overGases, []);
        return r;
      }
      if (!wantDepth && depthT) {
        gpu.recycle(depthT);
        depthT = null;
      }
      return { image, depth: depthT };
    }
  }

  // Antialiasing: the normal picture drawn with the camera at several places inside the pixel and averaged (lib/scene-aa.ts).
  // The raytraced picture jitters its own rays; while it is not ready in the view, the plain normal picture stands in (it asks again itself).
  const hard = opts.psx?.hard === true && !lightView;
  const aa = hard ? AA_FAST : (opts.aa ?? AA_FAST);
  if (aa.improved && !lightView && !opts.aaView && (aa.samples > 1 || (aa.refineTo > 1 && opts.raytraced !== true))) {
    gpu.recycle(out);
    const mips = new Mips(gpu);
    const view = async (offset: [number, number] | null, specular = false) => {
      const at = offset ? shiftedCamera(cam, offset[0], offset[1], W, H) : cam;
      const v = await renderModelPartsBase(ctx, p, size, at, allParts, { ...opts, raytraced: false, onCamera: undefined, eachView: undefined, aaView: { specular }, mips });
      return opts.eachView ? opts.eachView(v, at) : v;
    };
    try {
      if (aa.samples > 1) return { ...(await averaged(gpu, aa.samples, wantDepth, ctx.deadline, view)), laid: true };
      // the view: the plain picture at once, and while it stands still (not playing) a few more places on every ask
      if (ctx.provisional && ctx.host.refineNow?.() === false) ctx.playbackOnly?.();
      else if (ctx.provisional) {
        // What the picture is made of: the engine's identity of the node's inputs (parts and sky come from them), which stays the same when
        // the same things arrive as new objects. Without it (plain callers, something upstream still catching up) the values themselves.
        const rest = { ...opts, aa: undefined, eachView: undefined, onCamera: undefined };
        const from = ctx.inputsKey?.();
        const key = signature(from != null ? [from, p, W, H, cam, { ...rest, sky: undefined }] : [p, W, H, cam, allParts, rest]);
        const s = await sharpen(gpu, key, aa.refineTo, wantDepth, view);
        if (!s.picture || s.count < aa.refineTo) ctx.provisional(`Smoothing edges · ${s.count} of ${aa.refineTo}`);
        if (s.picture) return { ...s.picture, laid: true };
      }
      return { ...(await view(null, true)), laid: true };
    } finally {
      mips.release();
    }
  }
  // one view: filtered pictures and the linear resolve; specular antialiasing only where nothing is averaged
  const improved = aa.improved && !lightView;
  const specular = improved && (opts.aaView ? opts.aaView.specular : true);
  const mips = opts.mips ?? new Mips(gpu);
  const filtered = (t: { texture: GPUTexture }, colour = true) => (improved ? mips.of(t, colour) : t.texture);

  // GPU instancing: parts that share one mesh object, one Material and one shading are ONE group, drawn with one drawIndexed per
  // triangle group of the mesh; each copy's matrices and tint ride in a storage buffer entry (see `Inst` in the shader). A part of a
  // live (posed) mesh is never merged (its vertices are rewritten per frame under a shared key). Nothing blends (no alpha blend state),
  // so merging cannot change an order that matters; only exactly coplanar surfaces of different parts may swap which one wins a tie.
  const sceneGroups: SceneGroup[] = [];
  {
    const byMesh = new Map<object, Map<unknown, Map<string, SceneGroup>>>();
    let layer = 0;
    for (const q of parts) {
      const shading = q.shading ?? 'smooth';
      // a part's layers follow it in the list, bottom to top
      layer = q.over ? layer + 1 : 0;
      let grp: SceneGroup | undefined;
      if (!q.mesh.liveKey) {
        let byMat = byMesh.get(q.mesh);
        if (!byMat) byMesh.set(q.mesh, (byMat = new Map()));
        const mk = q.material ?? null;
        let byShade = byMat.get(mk);
        if (!byShade) byMat.set(mk, (byShade = new Map()));
        const gk = (q.catcher ? `${shading}#catch` : q.lampBody ? `${shading}#lamp` : shading) + (q.speckle ? `#${q.speckle.amount},${q.speckle.size}` : '')
          + (q.over ? `#over${layer}:${overIdOf(q.over.reach)}:${overIdOf(q.over.under)}:${q.over.heightBlend}:${q.over.raise ?? 0}:${q.over.terms.map((t) => `${t.slot},${t.high},${t.numbers.join()}`).join(';')}` : '');
        grp = byShade.get(gk);
        if (!grp) byShade.set(gk, (grp = { q, shading, members: [], layer }));
      } else {
        grp = { q, shading, members: [], layer };
      }
      if (!grp.members.length) sceneGroups.push(grp);
      grp.members.push(q);
    }
  }
  const pl = await getPipelines(device, gpu);
  const needDepth = wantDepth || liquids.length > 0 || gases.length > 0 || fogs.length > 0;
  const contact = !lightView && sceneGroups.length > 0 ? Math.min(1, Math.max(0, opts.contact ?? 0)) : 0;
  const dp = needDepth || contact > 0 ? await getDepthPipelines(device, pl) : null;
  const guidePipes = liquids.some((q) => q.liquid!.wet) ? await getGuidePipelines(device, pl) : null;
  // clear glass (no Background picture of its own) is drawn after everything else, over it, so what is behind shows through
  // (a layer is never see-through itself; over a clear base it is drawn after the glass)
  const clear = sceneGroups.map(({ q }) => !lightView && !q.over && !!q.material && !q.catcher && clearGlass(q.material));
  const lateLayer = sceneGroups.map(({ q }) => !lightView && !!q.over && clearGlass(q.over.under));
  const hasClear = clear.includes(true);
  const variants = sceneGroups.map(({ q }) => (q.over ? overVariantOf(device, q.material!, q.over.under) : null));
  // pipelines of every group's Material (one per material structure)
  const matPipes = await Promise.all(sceneGroups.map((g, i) => (g.q.material && !g.q.material.pictureOnly && !g.q.catcher ? getMaterialPipelines(device, g.q.material, pl, !!sky, clear[i], variants[i]) : null)));
  const downsample = 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0); }';
  // textures of every material of every group's mesh (decoded once per file by the host)
  const textures: ({ texture: GPUTexture } | null)[][] = [];
  for (const { q } of sceneGroups) {
    const row: ({ texture: GPUTexture } | null)[] = [];
    // a part that carries a Material with a Color map (the Flag with a wired picture or video) is drawn with that picture on every material of its mesh
    const picture = q.material?.pictureOnly ? (q.material.maps.colorMap ?? null) : null;
    for (const mat of q.mesh.materials) {
      if (picture) row.push(picture);
      else row.push(mat.texture?.image ? mat.texture.image : mat.texture && ctx.host.decodeImageBytes ? ((await ctx.host.decodeImageBytes(mat.texture.data, mat.texture.mime)) ?? null) : null);
    }
    textures.push(row);
  }

  // Reflections: the scene once more from under the mirroring surface, at half size, before this picture's own uploads
  let mirror = opts.reflections && !lightView ? findMirror(solids, partBox) : null;
  if (mirror && !mirrorSeen(cam, mirror)) mirror = null;
  // the layers of a mirroring part mirror with it (they share its matrix)
  const mirrorPlaces = new Set<number[]>([...(mirror?.members ?? [])].map((q) => q.matrix));
  const isMirror = (q: ModelPart) => !!mirror && (mirror.members.has(q) || (!!q.over && mirrorPlaces.has(q.matrix)));
  let mirrorTex: GPUTexture | null = null;
  if (mirror) {
    const seen = mirroredParts(allParts, mirror, partBox).filter((q) => !(q.over && mirrorPlaces.has(q.matrix)));
    const half = { width: Math.max(1, Math.ceil(W / 2)), height: Math.max(1, Math.ceil(H / 2)), unit: size.unit ?? 1 };
    const view = await renderModelPartsBase(ctx, p, half, mirroredCamera(cam, mirror.height), seen, {
      sky, shadows: opts.shadows, shadowSoftness: opts.shadowSoftness, fireShadows: opts.fireShadows, skyMatched: opts.skyMatched, psx: opts.psx,
      mirrorClip: { height: mirror.height, tolerance: mirror.tolerance },
    });
    mirrorTex = withMips(gpu, view.image);
    gpu.recycle(view.image);
  }

  // ---- from here on nothing awaits: upload, write, encode and submit in one run, so nobody can free or rewrite what the pass uses ----
  const keys = sceneGroups.map(({ q }) => {
    if (!q.mesh.liveKey) return q.mesh as object;
    let k = liveKeys.get(q.mesh.liveKey);
    if (!k) liveKeys.set(q.mesh.liveKey, (k = {}));
    return k;
  });
  framePins = new Set(keys);
  const uploaded: CachedModel[] = [];
  try {
    sceneGroups.forEach((g, i) => uploaded.push(uploadModel(gpu, keys[i], g.q.mesh, false, !!g.q.mesh.liveKey)));
  } finally {
    framePins = null;
  }
  const temp: GPUBuffer[] = [];
  // buffers and pictures the gas still reads after the main pass is submitted (given back at the end)
  const late: GPUBuffer[] = [];
  // the Sky uniform (one for the whole scene)
  let skyBuf: GPUBuffer = pl.noSky;
  // a sky made of a wired picture has its light on the GPU: copied into the uniforms below, never read back
  let skyLightBuf: GPUBuffer | null = null;
  if (sky) {
    const f = new Float32Array(SKY_BYTES / 4);
    const sh = sky.sh;
    if (sh) for (let k = 0; k < 9; k++) f.set([sh[k * 3], sh[k * 3 + 1], sh[k * 3 + 2], 0], k * 4);
    const rough = Math.sqrt(2 / (Math.max(2, p.gloss) + 2));
    f.set([sky.strength, Math.cos(sky.turn), Math.sin(sky.turn), sky.mips - 1], 36);
    f.set([1, 0.04 + 0.12 * Math.min(1, Math.max(0, p.specular)), Math.min(1, rough), 0.7], 40);
    if (opts.skyMatched) f[3] = 1;
    skyBuf = gpu.scratch(SKY_BYTES, GPUBufferUsage.UNIFORM, 'model-3d sky');
    device.queue.writeBuffer(skyBuf, 0, f);
    temp.push(skyBuf);
    if (!sh && sky.light) {
      skyLightBuf = gpu.scratch(160, GPUBufferUsage.COPY_SRC, 'model-3d sky light');
      temp.push(skyLightBuf);
      const e = device.createCommandEncoder({ label: 'model-3d sky light' });
      e.copyTextureToBuffer({ texture: sky.light }, { buffer: skyLightBuf }, [10, 1]);
      e.copyBufferToBuffer(skyLightBuf, 0, skyBuf, 0, 144);
      device.queue.submit([e.finish()]);
      // the fourth number of the first harmonic is the switch of `skyFill`
      device.queue.writeBuffer(skyBuf, 12, new Float32Array([opts.skyMatched ? 1 : 0]));
    }
  }
  // with a sky, a Material gets the sky's overall brightness as its ambient light
  const skyAmbient = sky?.sh ? skyEvenLight(sky.sh, sky.strength) : p.ambient;
  // the sun's shadow map: an orthographic camera looking along the light, fitted to the box of all parts
  const shadowsOn = (opts.shadows === true || parts.some((q) => q.catcher)) && !lightView && light[1] > -0.999;
  let shadowCam: CameraValue | null = null;
  let shadowTex: GPUTexture | null = null;
  let shadowU: GPUBuffer = pl.noShadow;
  let shadowRange = { near: 0, far: 1 };
  let smokeImg: ImageValue | null = null;
  // sharp shadows: what the camera is on, and the tight sun map there (not made when it would be nearly the whole-scene one)
  const sharp = opts.sharp === true && !lightView;
  const region = sharp ? shadowRegion(cam, lo, hi, W, H) : null;
  const widest = region ? region.half * (0.006 + 0.05 * Math.min(1, Math.max(0, opts.shadowSoftness ?? 0.5))) : 0;
  let nearTex: GPUTexture | null = null;
  let nearCam: CameraValue | null = null;
  if (sharp) shadowU = gpu.scratch(SHADOW_BYTES, GPUBufferUsage.UNIFORM, 'model-3d shadow');
  if (shadowsOn) {
    const c0: CameraValue = { kind: 'camera', projection: 'orthographic', fov: 40, orthoSize: 1, position: [centerW[0] + light[0], centerW[1] + light[1], centerW[2] + light[2]], target: centerW as [number, number, number], roll: 0, shift: [0, 0] };
    const lb = cameraBasis(c0);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) {
      const d = [x - centerW[0], y - centerW[1], z - centerW[2]];
      const dot = (a: number[]) => d[0] * a[0] + d[1] * a[1] + d[2] * a[2];
      x0 = Math.min(x0, dot(lb.right)); x1 = Math.max(x1, dot(lb.right));
      y0 = Math.min(y0, dot(lb.up)); y1 = Math.max(y1, dot(lb.up));
      z0 = Math.min(z0, dot(lb.forward)); z1 = Math.max(z1, dot(lb.forward));
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const half = Math.max(x1 - x0, y1 - y0, 1e-3) / 2 * 1.04;
    // the camera sits one unit on the light side of the nearest point and looks away from the light
    const eye = centerW.map((c, r) => c + lb.right[r] * cx + lb.up[r] * cy + lb.forward[r] * (z0 - 1)) as [number, number, number];
    shadowCam = { ...c0, orthoSize: half * 2, position: eye, target: eye.map((e, r) => e + lb.forward[r]) as [number, number, number] };
    const pad = 0.02 * radiusW + 1e-3;
    shadowRange = { near: 1 - pad, far: 1 + (z1 - z0) + 0.05 * radiusW + pad };
    shadowTex = gpu.scratchTexture({ width: SHADOW_MAP, height: SHADOW_MAP, format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING, label: 'model-3d shadow map' });
    const sb = cameraBasis(shadowCam);
    // the smoke's shadow: one small picture in this same frame, made by marching every gas along the sun
    if (gases.length) {
      const side = ctx.quality === 'final' ? SMOKE_MAP * 2 : SMOKE_MAP;
      for (const q of gases) {
        const g = q.volume!.gas!;
        const next = gpu.pass({
          label: 'smoke shadow map',
          size: { width: side, height: side, unit: 1 },
          format: 'rgba16float',
          textures: smokeImg ? { A: g.atlas, P: smokeImg } : { A: g.atlas },
          uniforms: {
            cpos: eye, crt: sb.right, cup: sb.up, cfw: sb.forward,
            cs: [half, shadowRange.near, shadowRange.far, g.look.sigma],
            lo: g.lo, hi: g.hi, dims: [g.nx, g.ny, g.nz, g.cols],
          },
          wgsl: smokeShadowWgsl(!!smokeImg),
        });
        if (smokeImg) gpu.recycle(smokeImg);
        smokeImg = next;
      }
    }
    let tight = [0, 0, 0, 0];
    if (region && region.half < half * 0.6) {
      // the same axes, near and far as the whole-scene map (so casters toward the light are in), a smaller square moved a texel at a time
      const texel = (2 * region.half) / SHADOW_MAP;
      const dx = snapToTexel(region.center, sb.right, texel) - (eye[0] * sb.right[0] + eye[1] * sb.right[1] + eye[2] * sb.right[2]);
      const dy = snapToTexel(region.center, sb.up, texel) - (eye[0] * sb.up[0] + eye[1] * sb.up[1] + eye[2] * sb.up[2]);
      const at = eye.map((e, r) => e + sb.right[r] * dx + sb.up[r] * dy) as [number, number, number];
      nearCam = { ...c0, orthoSize: region.half * 2, position: at, target: at.map((e, r) => e + lb.forward[r]) as [number, number, number] };
      nearTex = gpu.scratchTexture({ width: SHADOW_MAP, height: SHADOW_MAP, format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING, label: 'model-3d tight shadow map' });
      tight = [...at, region.half];
    }
    if (!sharp) shadowU = gpu.scratch(SHADOW_BYTES, GPUBufferUsage.UNIFORM, 'model-3d shadow');
    device.queue.writeBuffer(shadowU, 0, new Float32Array([
      ...eye, 1,
      ...sb.right, half,
      ...sb.up, shadowRange.near,
      ...sb.forward, shadowRange.far,
      Math.min(1, Math.max(0, opts.shadowSoftness ?? 0.5)), SHADOW_MAP, opts.shadows === true ? 1 : 0, smokeImg ? 1 : 0,
      ...tight,
      nearTex ? 1 : 0, sharp ? 1 : 0, widest || half * 0.008, 0.02 + 0.2 * Math.min(1, Math.max(0, opts.shadowSoftness ?? 0.5)),
    ]));
    late.push(shadowU);
  } else if (sharp) {
    // no sun map, but the lamps' shadows are sharp too
    device.queue.writeBuffer(shadowU, 0, new Float32Array(SHADOW_BYTES / 4).fill(1, 25, 26));
    late.push(shadowU);
  }
  // one frame uniform for the whole scene (camera, light, shadow); everything that differs per part lives in the instance buffer
  const frame = frameArray({
    modelM: IDENTITY16, rotM: IDENTITY16, basis, cam: cam!, W, H, near, far,
    light, ambient: p.ambient, specular: p.specular, gloss: p.gloss, celBands: p.cel ? Math.max(2, Math.round(p.celSteps)) : 0,
    shading: 0, tint: [1, 1, 1, 1], mode: 0, nearest: hard, wireColor: [0, 0, 0, 0],
    deform: new Array(24).fill(0),
    objc: [centerW[0], centerW[1], centerW[2], 1],
    sunOff: 1 - Math.min(1, Math.max(0, p.sun ?? 1)),
    // several views averaged filter by themselves: their pictures are read half as blurred
    aa: [improved ? (opts.aaView && !opts.aaView.specular ? 0.5 : 1) : 0, specular ? 1 : 0],
    // one set of ripples per scene: the first sea's
    sea: parts.find((q) => q.sea && q.sea.ripples > 0)?.sea,
    psx: lightView ? undefined : opts.psx,
    sunColor: p.sunColor,
    mirror: opts.mirrorClip ? [2, opts.mirrorClip.height, opts.mirrorClip.tolerance, 0] : mirrorTex ? [1, mirror!.height, mirror!.tolerance, mirrorTex.mipLevelCount - 1] : undefined,
  });
  const frameBuf = gpu.scratch(frame.byteLength, GPUBufferUsage.UNIFORM, 'model-3d scene frame');
  device.queue.writeBuffer(frameBuf, 0, frame);
  temp.push(frameBuf);
  // the same scene seen by the light (its map is not bound: a map cannot be read while it is drawn into)
  let shadowFrameBuf: GPUBuffer | null = null;
  if (shadowCam) {
    const sf = frameArray({
      modelM: IDENTITY16, rotM: IDENTITY16, basis: cameraBasis(shadowCam), cam: shadowCam, W: SHADOW_MAP, H: SHADOW_MAP, near: shadowRange.near, far: shadowRange.far,
      light, ambient: 0, specular: 0, gloss: 1, celBands: 0, shading: 0, tint: [1, 1, 1, 1], mode: 0, nearest: false, wireColor: [0, 0, 0, 0],
      deform: new Array(24).fill(0), objc: [centerW[0], centerW[1], centerW[2], 1],
    });
    shadowFrameBuf = gpu.scratch(sf.byteLength, GPUBufferUsage.UNIFORM, 'model-3d shadow frame');
    device.queue.writeBuffer(shadowFrameBuf, 0, sf);
    temp.push(shadowFrameBuf);
  }
  let nearFrameBuf: GPUBuffer | null = null;
  if (nearCam) {
    const nf = frameArray({
      modelM: IDENTITY16, rotM: IDENTITY16, basis: cameraBasis(nearCam), cam: nearCam, W: SHADOW_MAP, H: SHADOW_MAP, near: shadowRange.near, far: shadowRange.far,
      light, ambient: 0, specular: 0, gloss: 1, celBands: 0, shading: 0, tint: [1, 1, 1, 1], mode: 0, nearest: false, wireColor: [0, 0, 0, 0],
      deform: new Array(24).fill(0), objc: [centerW[0], centerW[1], centerW[2], 1],
    });
    nearFrameBuf = gpu.scratch(nf.byteLength, GPUBufferUsage.UNIFORM, 'model-3d tight shadow frame');
    device.queue.writeBuffer(nearFrameBuf, 0, nf);
    temp.push(nearFrameBuf);
  }
  // fire lights: one per gas that lights the scene (biggest box first, at most MAX_FIRE_LIGHTS), summed on the graphics card in the same encoder
  const fireSources = fireSourcesOf(gases);
  const lamps = lightView ? [] : lampsOf(allParts, MAX_LIGHTS - fireSources.length);
  // shadows: the biggest fire (light 0) and the first few lamps that cast them get a depth cube (6 faces) of everything solid around them,
  // unless the solid parts are too heavy
  let fireCube: GPUTexture | null = null;
  // sharp shadows: an export gets twice the side for lamps (a far lamp's texel is otherwise wider than a small thing's gap to the table)
  const fireSide = ctx.quality === 'final' ? FIRE_CUBE * (sharp && lamps.length ? 4 : 2) : lamps.length ? FIRE_CUBE * 2 : FIRE_CUBE;
  // a sun lamp's layer is fitted to the box of the solid parts; with sharp shadows it has a second, tight one
  const sunLayers = region && lamps.some((l) => l.kind === 'sun' && region.half < fitSunShadow(l.dir, lo, hi).half * 0.6) ? 2 : 1;
  let fireShadowed = fireSources.length > 0 && opts.fireShadows === true;
  let shadowed = shadowLamps(lamps);
  if ((fireShadowed || shadowed.length) && pl.cube && !lightView) {
    let tris = 0;
    for (const grp of sceneGroups) if (!grp.q.over) tris += grp.members.length * grp.q.mesh.triangleCount;
    if (tris > 0 && tris <= FIRE_SHADOW_MAX_TRIANGLES) {
      const layers = (fireShadowed ? 6 : 0) + shadowed.reduce((n, i) => n + shadowLayerCount(lamps[i], sunLayers), 0);
      // at least two layers: one alone would be viewed as a plain texture, not as an array
      fireCube = gpu.scratchTexture({ width: fireSide, height: fireSide, format: 'depth32float', layers: Math.max(2, layers), usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING, label: 'model-3d fire depth cube' });
    }
  }
  if (!fireCube) {
    fireShadowed = false;
    shadowed = [];
  }
  // the shadow layers in order: which light each is seen from (the fire's first), which face, and whether clear glass blocks it
  const cubes = [...(fireShadowed ? [{ light: 0, lamp: -1, faces: 6 }] : []), ...shadowed.map((i) => ({ light: fireSources.length + i, lamp: i, faces: shadowLayerCount(lamps[i], sunLayers) }))];
  const faces = cubes.flatMap((c) => Array.from({ length: c.faces }, (_, face) => ({ light: c.light, lamp: c.lamp, face })));
  const suns: { slot: number; fit: SunShadow }[] = shadowed.filter((i) => lamps[i].kind === 'sun').map((i) => ({ slot: fireSources.length + i, fit: fitSunShadow(lamps[i].dir, lo, hi) }));
  // the light sits inside the fire's box and only lights what is within its reach (twice the box): a part farther off than that is not drawn into the cube
  const fireBox = fireSources[0];
  const fireReach = fireBox ? Math.max(fireBox.hi[0] - fireBox.lo[0], fireBox.hi[1] - fireBox.lo[1], fireBox.hi[2] - fireBox.lo[2]) * 2 : 0;
  const outsideReach = new Map<ModelPart, boolean>();
  const beyondLamp = (q: ModelPart, l: (typeof lamps)[number]): boolean => {
    const b = partBox(q);
    let d2 = 0;
    for (let r = 0; r < 3; r++) {
      const gap = Math.max(b.min[r] - l.pos[r], l.pos[r] - b.max[r], 0);
      d2 += gap * gap;
    }
    return d2 > l.reach * l.reach;
  };
  const beyondFire = (q: ModelPart): boolean => {
    let v = outsideReach.get(q);
    if (v === undefined) {
      const b = partBox(q);
      let d2 = 0;
      for (let r = 0; r < 3; r++) {
        const gap = Math.max(b.min[r] - fireBox.hi[r], fireBox.lo[r] - b.max[r], 0);
        d2 += gap * gap;
      }
      outsideReach.set(q, (v = d2 > fireReach * fireReach));
    }
    return v;
  };
  let lightsBuf: GPUBuffer = pl.noLights;
  if (fireSources.length || lamps.length) {
    lightsBuf = gpu.scratch(LIGHT_FLOATS * 4, GPUBufferUsage.STORAGE, 'model-3d fire lights');
    const head = new Float32Array(LIGHT_FLOATS);
    packLamps(head, lamps, fireSources.length, fireCube ? (fireShadowed ? 6 : 0) : null, sunLayers);
    head[1] = fireShadowed ? 1 : 0;
    head[2] = fireSide;
    for (const sun of suns) {
      let tight: { half: number; x: number; y: number } | undefined;
      if (sunLayers === 2 && region) {
        const dir = lamps[sun.slot - fireSources.length].dir;
        const r = sun.fit.right;
        const up = [dir[1] * r[2] - dir[2] * r[1], dir[2] * r[0] - dir[0] * r[2], dir[0] * r[1] - dir[1] * r[0]];
        const texel = (2 * region.half) / fireSide;
        const along = (a: readonly number[]) => snapToTexel(region.center, a, texel) - (sun.fit.eye[0] * a[0] + sun.fit.eye[1] * a[1] + sun.fit.eye[2] * a[2]);
        tight = { half: region.half, x: along(r), y: along(up) };
      }
      packSunShadow(head, sun.slot, sun.fit, tight);
    }
    device.queue.writeBuffer(lightsBuf, 0, head);
    late.push(lightsBuf); // the smoke's lamp light reads it too
  }
  const frameBindFor = (uniform: GPUBuffer, instances: GPUBuffer, instBytes: number, shadowPass: boolean): GPUBindGroup =>
    device.createBindGroup({
      layout: pl.frameLayout,
      entries: [
        { binding: 0, resource: { buffer: uniform, size: frame.byteLength } },
        { binding: 1, resource: pl.nearest },
        { binding: 2, resource: hard ? pl.nearest : improved ? pl.aniso : pl.linear },
        { binding: 3, resource: gpu.view(pl.white) },
        { binding: 4, resource: { buffer: shadowPass ? pl.noSky : skyBuf, size: SKY_BYTES } },
        { binding: 5, resource: gpu.view(!shadowPass && sky ? sky.texture : pl.white) },
        { binding: 6, resource: { buffer: shadowPass ? pl.noShadow : shadowU, size: SHADOW_BYTES } },
        { binding: 7, resource: gpu.view(!shadowPass && shadowTex ? shadowTex : pl.dummyDepth) },
        { binding: 8, resource: pl.shadowSampler },
        { binding: 9, resource: { buffer: instances, size: instBytes } },
        { binding: 10, resource: { buffer: shadowPass ? pl.noLights : lightsBuf, size: LIGHT_FLOATS * 4 } },
        { binding: 11, resource: gpu.view(!shadowPass && smokeImg ? smokeImg.texture : pl.noSmoke) },
        { binding: 12, resource: gpu.view(!shadowPass && fireCube ? fireCube : pl.dummyCube) },
        { binding: 13, resource: gpu.view(!shadowPass && nearTex ? nearTex : pl.dummyDepth) },
        { binding: 14, resource: !shadowPass && mirrorTex ? mirrorTex.createView() : gpu.view(pl.white) },
      ],
    });

  // per group: its mesh upload, material binds and Material bind (shared by all copies)
  const reachesUsed = new Set<GPUBuffer>();
  const groupRes = sceneGroups.map((grp, i) => {
    const q = grp.q;
    const g = uploaded[i];
    if (q.mesh.liveKey && g.written !== q.mesh) writeLiveVertices(device, g, q.mesh);
    const matBinds = q.mesh.materials.map((mat, mi) => {
      const tex = textures[i][mi];
      const ub = gpu.scratch(48, GPUBufferUsage.UNIFORM, 'model-3d scene material');
      device.queue.writeBuffer(ub, 0, new Float32Array([...mat.baseColor, mat.alphaMode === 'opaque' ? 0 : 1, mat.alphaCutoff, tex ? 1 : 0, q.mesh.hasUVs ? 1 : 0, q.speckle?.amount ?? 0, q.speckle?.size ?? 0, 0, 0]));
      temp.push(ub);
      return device.createBindGroup({
        layout: pl.matLayout,
        entries: [
          { binding: 0, resource: { buffer: ub, size: 48 } },
          { binding: 1, resource: gpu.view(tex ? filtered(tex) : pl.white) },
        ],
      });
    });
    // the part's own Material (its pictures + numbers), drawn by the Material shader
    const mp = matPipes[i];
    let materialBind: GPUBindGroup | null = null;
    if (q.material && !q.material.pictureOnly && mp) {
      const mbuf = gpu.scratch(MATERIAL_RASTER_BYTES, GPUBufferUsage.UNIFORM, 'model-3d scene material frame');
      device.queue.writeBuffer(mbuf, 0, materialRasterData(q.material, { light, ambient: skyAmbient, cel: p.cel, steps: p.celSteps, width: W, height: H, wrap: wrapBounds(q.mesh) }));
      if (skyLightBuf) {
        const e = device.createCommandEncoder({ label: 'model-3d sky light' });
        e.copyBufferToBuffer(skyLightBuf, 144, mbuf, MATERIAL_AMBIENT_OFFSET, 4);
        device.queue.submit([e.finish()]);
      }
      temp.push(mbuf);
      const variant = variants[i];
      let extra: GPUBindGroupEntry[] = [];
      if (variant && q.over) {
        const ub = gpu.scratch(OVER_UNIFORM_BYTES, GPUBufferUsage.UNIFORM, 'model-3d layer mask');
        device.queue.writeBuffer(ub, 0, overUniformData(q.over, q.material, variant));
        temp.push(ub);
        extra = [{ binding: 13, resource: { buffer: ub, size: OVER_UNIFORM_BYTES } }];
        if (variant.underHeight) extra.push({ binding: 14, resource: gpu.view(q.over.under.maps.height!.texture) });
        if (variant.ownHeight) extra.push({ binding: 15, resource: gpu.view(q.material.maps.height!.texture) });
      }
      materialBind = materialRasterGroup(device, mp.layout, q.material, mbuf, hard ? pl.nearest : improved ? pl.aniso : pl.linear, (t) => {
        if (q.material!.model === 'physical') return gpu.view(t); // its pictures have their own mips (lib/mat-bake.ts)
        const maps = q.material!.maps;
        const image = Object.values(maps).find((m) => m?.texture === t);
        return gpu.view(image ? filtered(image, image !== maps.normalMap && image !== maps.roughnessMap) : t);
      }, extra);
    }
    const reach = q.over ? reachBuffer(gpu, g, q.over.reach, reachesUsed) : null;
    return { q, g, matBinds, mp, materialBind, reach };
  });

  // instance buffers: every copy of every group in order, split into buffers the device can bind
  const perBuffer = Math.max(1, Math.min(modelInstanceDebug.maxPerBuffer, Math.floor(Math.min(device.limits.maxStorageBufferBindingSize, device.limits.maxBufferSize) / INST_BYTES)));
  interface Chunk { list: ModelPart[]; draws: { gi: number; first: number; count: number }[]; frameBind: GPUBindGroup; shadowBind: GPUBindGroup | null; nearBind: GPUBindGroup | null; cubeBinds: GPUBindGroup[] }
  const chunks: Chunk[] = [];
  // one tiny uniform per cube face (its number)
  const cubeFaceBufs: GPUBuffer[] = [];
  for (const face of faces) {
    const fb = gpu.scratch(16, GPUBufferUsage.UNIFORM, 'model-3d fire cube face');
    device.queue.writeBuffer(fb, 0, new Float32Array([face.face, face.light, 0, 0]));
    cubeFaceBufs.push(fb);
    temp.push(fb);
  }
  {
    type Open = { list: ModelPart[]; draws: { gi: number; first: number; count: number }[] };
    const open: Open[] = [];
    let cur: Open | null = null;
    sceneGroups.forEach((grp, gi) => {
      let at = 0;
      while (at < grp.members.length) {
        const c: Open = cur && cur.list.length < perBuffer ? cur : { list: [], draws: [] };
        if (c !== cur) open.push((cur = c));
        const take = Math.min(perBuffer - c.list.length, grp.members.length - at);
        c.draws.push({ gi, first: c.list.length, count: take });
        for (let k = 0; k < take; k++) c.list.push(grp.members[at + k]);
        at += take;
      }
    });
    for (const c of open) {
      const bytes = c.list.length * INST_BYTES;
      const data = new Float32Array(c.list.length * INST_FLOATS);
      c.list.forEach((q, k) => {
        const tint = q.tint ?? { mode: 'model' as const, color: [1, 1, 1, 1] as [number, number, number, number] };
        let color = rgba(tint.color);
        let mode = { model: 0, tint: 1, override: 2 }[tint.mode];
        const v = q.vary;
        if (v) {
          // a copy's own shade: "as the file" becomes a tint of white, a tint or flat colour is multiplied
          color = mode === 0 ? [v[0], v[1], v[2], 1] : [color[0] * v[0], color[1] * v[1], color[2] * v[2], color[3]];
          mode = mode || 1;
        }
        writeInstance(data, k * INST_FLOATS, q.matrix, rotationOf(q.matrix), color, mode, { smooth: 0, flat: 1, unlit: 2 }[q.shading ?? 'smooth'], q.catcher ? 1 : 0, (isMirror(q) ? 1 : 0) + (q.sea && q.sea.ripples > 0 ? 2 : 0) + (q.sea ? 4 : 0));
      });
      const ibuf = gpu.scratch(bytes, GPUBufferUsage.STORAGE, 'model-3d instances');
      device.queue.writeBuffer(ibuf, 0, data);
      temp.push(ibuf);
      chunks.push({
        list: c.list,
        draws: c.draws,
        frameBind: frameBindFor(frameBuf, ibuf, bytes, false),
        shadowBind: shadowFrameBuf ? frameBindFor(shadowFrameBuf, ibuf, bytes, true) : null,
        nearBind: nearFrameBuf ? frameBindFor(nearFrameBuf, ibuf, bytes, true) : null,
        cubeBinds: fireCube ? cubeFaceBufs.map((fb) => device.createBindGroup({ layout: pl.cube!.layout, entries: [{ binding: 0, resource: { buffer: fb, size: 16 } }, { binding: 1, resource: { buffer: ibuf, size: bytes } }, { binding: 2, resource: { buffer: lightsBuf, size: LIGHT_FLOATS * 4 } }] })) : [],
      });
    }
  }

  const msaa = gpu.scratchTexture({ width: W, height: H, format: 'rgba8unorm', sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT | (improved || hard ? GPUTextureUsage.TEXTURE_BINDING : 0), label: 'model-3d msaa' });
  const depth = gpu.scratchTexture({ width: W, height: H, format: 'depth24plus', sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'model-3d depth' });
  let enc = device.createCommandEncoder({ label: 'model-3d scene' });
  if (fireSources.length) temp.push(...encodeFireLights(gpu, enc, lightsBuf, fireSources));
  if (fireCube) {
    // the depth cubes: six passes each, the solid parts seen from the light position (read from the lights on the card) along one axis
    for (let f = 0; f < faces.length; f++) {
      const lamp = faces[f].lamp;
      const cp = enc.beginRenderPass({
        colorAttachments: [],
        depthStencilAttachment: { view: fireCube.createView({ dimension: '2d', baseArrayLayer: f, arrayLayerCount: 1 }), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
      });
      cp.setPipeline(pl.cube!.pipeline);
      for (const c of chunks) {
        cp.setBindGroup(0, c.cubeBinds[f]);
        for (const d of c.draws) {
          // a lamp's light goes through clear glass; a shown lamp never blocks a light
          if ((lamp >= 0 && clear[d.gi]) || sceneGroups[d.gi].q.lampBody || sceneGroups[d.gi].q.over) continue;
          const list = c.list.slice(d.first, d.first + d.count);
          if (lamp < 0 ? list.every(beyondFire) : list.every((q) => beyondLamp(q, lamps[lamp]))) continue;
          const r = groupRes[d.gi];
          cp.setVertexBuffer(0, r.g.vertex);
          cp.setIndexBuffer(r.g.index, 'uint32');
          for (const grp of r.q.mesh.groups) cp.drawIndexed(grp.count, d.count, grp.start, 0, d.first);
        }
      }
      cp.end();
    }
  }
  for (const map of [shadowTex, nearTex]) {
    if (!map) continue;
    const sp = enc.beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: { view: gpu.view(map), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
    });
    sp.setPipeline(pl.shadow);
    for (const c of chunks) {
      sp.setBindGroup(0, (map === nearTex ? c.nearBind : c.shadowBind)!);
      for (const d of c.draws) {
        if (sceneGroups[d.gi].q.lampBody || sceneGroups[d.gi].q.over) continue;
        const r = groupRes[d.gi];
        sp.setVertexBuffer(0, r.g.vertex);
        sp.setIndexBuffer(r.g.index, 'uint32');
        for (const grp of r.q.mesh.groups) sp.drawIndexed(grp.count, d.count, grp.start, 0, d.first);
      }
    }
    sp.end();
  }
  // one part's draw (or `count` copies of it), with its own shader and binds
  const drawPart = (pass: GPURenderPassEncoder, gi: number, first: number, count: number) => {
    const r = groupRes[gi];
    pass.setVertexBuffer(0, r.g.vertex);
    pass.setIndexBuffer(r.g.index, 'uint32');
    if (r.reach) pass.setVertexBuffer(1, r.reach);
    for (const grp of r.q.mesh.groups) {
      const dbl = r.q.mesh.materials[grp.material].doubleSided || r.q.catcher === true;
      pass.setPipeline(r.mp ? (dbl ? r.mp.both : r.mp.cull) : dbl ? pl.both : pl.cull);
      pass.setBindGroup(1, r.matBinds[grp.material]);
      if (r.materialBind) pass.setBindGroup(2, r.materialBind);
      pass.drawIndexed(grp.count, count, grp.start, 0, first);
    }
  };
  const keep: GPUStoreOp = hasClear ? 'store' : 'discard';
  const rp = enc.beginRenderPass({
    colorAttachments: [{ view: gpu.view(msaa), resolveTarget: gpu.view(out.texture), loadOp: 'clear', storeOp: improved || hard ? 'store' : keep, clearValue: [0, 0, 0, 0] }],
    depthStencilAttachment: { view: gpu.view(depth), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: keep },
  });
  for (const c of chunks) {
    rp.setBindGroup(0, c.frameBind);
    for (const d of c.draws) if (!clear[d.gi] && !sceneGroups[d.gi].q.over) drawPart(rp, d.gi, d.first, d.count);
  }
  // then the layers over them, the lowest first
  const layerDraws = chunks.flatMap((c) => c.draws.filter((d) => sceneGroups[d.gi].q.over).map((d) => ({ c, d }))).sort((x, y) => sceneGroups[x.d.gi].layer - sceneGroups[y.d.gi].layer);
  for (const { c, d } of layerDraws) {
    if (lateLayer[d.gi]) continue;
    rp.setBindGroup(0, c.frameBind);
    drawPart(rp, d.gi, d.first, d.count);
  }
  rp.end();
  if (hasClear) {
    // ---- clear glass, in layers from far to near: each sees the picture so far (and the sky behind it) through itself
    device.queue.submit([enc.finish()]);
    const eye = basis.position;
    const items = chunks.flatMap((c) => c.draws.filter((d) => clear[d.gi]).flatMap((d) => c.list.slice(d.first, d.first + d.count).map((q, k) => {
      const b = partBox(q);
      const to = [0, 1, 2].map((r) => (b.min[r] + b.max[r]) / 2 - eye[r]);
      const dist = cam!.projection === 'orthographic' ? to[0] * basis.forward[0] + to[1] * basis.forward[1] + to[2] * basis.forward[2] : Math.hypot(to[0], to[1], to[2]);
      return { c, gi: d.gi, at: d.first + k, dist };
    }))).sort((x, y) => y.dist - x.dist);
    // the nearest three get a layer of their own, all farther ones share the first
    const shared = Math.max(1, items.length - (CLEAR_LAYERS - 1));
    const layers = [items.slice(0, shared), ...items.slice(shared).map((it) => [it])];
    const mips = Math.floor(Math.log2(Math.max(W, H))) + 1;
    const behind = gpu.scratchTexture({ width: W, height: H, format: 'rgba8unorm', mips, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST, label: 'model-3d behind glass' });
    const behindBind = device.createBindGroup({ layout: pl.behindLayout, entries: [{ binding: 0, resource: gpu.view(behind) }, { binding: 1, resource: pl.behindSampler }] });
    const copy = (from: ImageValue, level: number) => {
      const e = device.createCommandEncoder({ label: 'model-3d behind glass' });
      e.copyTextureToTexture({ texture: from.texture }, { texture: behind, mipLevel: level }, [from.width, from.height]);
      device.queue.submit([e.finish()]);
    };
    for (const [li, layer] of layers.entries()) {
      let prev = out;
      if (sky && opts.skyBehind) {
        prev = gpu.pass({
          label: 'model-3d sky behind glass',
          size: { width: W, height: H, unit: size.unit ?? 1 },
          format: 'rgba8unorm',
          uniforms: { ...cameraUniforms(cam!, W, H), sStr: sky.strength, sCos: Math.cos(sky.turn), sSin: Math.sin(sky.turn), sGlow: opts.sunGlow ? 1 : 0, ...discUniforms(p, opts.sunDisc) },
          textures: { src: out, sky: { texture: sky.texture } },
          wgsl: SKY_BACKGROUND_WGSL,
        });
      }
      copy(prev, 0);
      for (let level = 1; level < mips; level++) {
        const next = gpu.pass({ label: 'model-3d behind glass mip', size: { width: Math.max(1, W >> level), height: Math.max(1, H >> level), unit: 1 }, format: 'rgba8unorm', textures: { src: prev }, wgsl: downsample });
        if (prev !== out) gpu.recycle(prev);
        prev = next;
        copy(prev, level);
      }
      if (prev !== out) gpu.recycle(prev);
      const e = device.createCommandEncoder({ label: 'model-3d clear glass' });
      const last: GPUStoreOp = li === layers.length - 1 ? 'discard' : 'store';
      const gp = e.beginRenderPass({
        colorAttachments: [{ view: gpu.view(msaa), resolveTarget: gpu.view(out.texture), loadOp: 'load', storeOp: improved || hard ? 'store' : last }],
        depthStencilAttachment: { view: gpu.view(depth), depthLoadOp: 'load', depthStoreOp: last },
      });
      gp.setBindGroup(3, behindBind);
      // copies that lie next to each other in the instance buffer go in one draw (inside a layer the order does not matter: depth decides)
      const runs: { c: Chunk; gi: number; at: number; count: number }[] = [];
      for (const it of [...layer].sort((x, y) => chunks.indexOf(x.c) - chunks.indexOf(y.c) || x.at - y.at)) {
        const r = runs[runs.length - 1];
        if (r && r.c === it.c && r.gi === it.gi && r.at + r.count === it.at) r.count++;
        else runs.push({ c: it.c, gi: it.gi, at: it.at, count: 1 });
      }
      for (const r of runs) {
        gp.setBindGroup(0, r.c.frameBind);
        drawPart(gp, r.gi, r.at, r.count);
      }
      // the layers over the panes of this step
      const panes = new Set(layer.map((it) => it.c.list[it.at].matrix));
      for (const { c, d } of layerDraws) {
        if (!lateLayer[d.gi]) continue;
        for (let k = 0; k < d.count; k++) {
          if (!panes.has(c.list[d.first + k].matrix)) continue;
          gp.setBindGroup(0, c.frameBind);
          drawPart(gp, d.gi, d.first + k, 1);
        }
      }
      gp.end();
      device.queue.submit([e.finish()]);
    }
    gpu.releaseScratchTexture(behind);
    enc = device.createCommandEncoder({ label: 'model-3d scene depth' });
  }
  if (hard) encodeHardResolve(gpu, enc, msaa, out.texture);
  else if (improved) encodeLinearResolve(gpu, enc, msaa, out.texture);
  let depthOut: ImageValue | null = null;
  let depthTex: GPUTexture | null = null;
  // Contact shading: normals and distances of the surfaces, seen by the same camera
  let geom: ImageValue | null = null;
  let geomDepth: GPUTexture | null = null;
  const reachRegion = contact > 0 ? (region ?? shadowRegion(cam, lo, hi, W, H)) : null;
  if (dp && reachRegion) {
    geom = gpu.alloc(W, H, size.unit ?? 1, 'rgba16float');
    geomDepth = gpu.scratchTexture({ width: W, height: H, format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'model-3d contact depth' });
    const gpass = enc.beginRenderPass({
      colorAttachments: [{ view: gpu.view(geom.texture), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
      depthStencilAttachment: { view: gpu.view(geomDepth), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    for (const c of chunks) {
      gpass.setBindGroup(0, c.frameBind);
      for (const d of c.draws) {
        const r = groupRes[d.gi];
        if (r.q.over) continue;
        const none = clear[d.gi] || r.q.lampBody === true;
        gpass.setVertexBuffer(0, r.g.vertex);
        gpass.setIndexBuffer(r.g.index, 'uint32');
        for (const grp of r.q.mesh.groups) {
          gpass.setPipeline(none ? dp.noGeom : r.q.mesh.materials[grp.material].doubleSided ? dp.geomBoth : dp.geomCull);
          gpass.setBindGroup(1, r.matBinds[grp.material]);
          gpass.drawIndexed(grp.count, d.count, grp.start, 0, d.first);
        }
      }
    }
    gpass.end();
  }
  if (dp && needDepth) {
    depthOut = gpu.alloc(W, H, size.unit ?? 1, 'rgba16float');
    depthTex = gpu.scratchTexture({ width: W, height: H, format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'model-3d depth pass' });
    const dpass = enc.beginRenderPass({
      colorAttachments: [{ view: gpu.view(depthOut.texture), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
      depthStencilAttachment: { view: gpu.view(depthTex), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    const drawDistances = (pass: GPURenderPassEncoder, pipesOf: (gi: number) => { cull: GPURenderPipeline; both: GPURenderPipeline }) => {
      for (const c of chunks) {
        pass.setBindGroup(0, c.frameBind);
        for (const d of c.draws) {
          const r = groupRes[d.gi];
          if (r.q.over) continue;
          const p2 = pipesOf(d.gi);
          pass.setVertexBuffer(0, r.g.vertex);
          pass.setIndexBuffer(r.g.index, 'uint32');
          for (const grp of r.q.mesh.groups) {
            pass.setPipeline(r.q.mesh.materials[grp.material].doubleSided ? p2.both : p2.cull);
            pass.setBindGroup(1, r.matBinds[grp.material]);
            pass.drawIndexed(grp.count, d.count, grp.start, 0, d.first);
          }
        }
      }
    };
    drawDistances(dpass, () => dp);
    dpass.end();
    if (guidePipes) {
      wetGuide = gpu.alloc(W, H, size.unit ?? 1, 'rgba16float');
      const guidePass = enc.beginRenderPass({
        colorAttachments: [{ view: gpu.view(wetGuide.texture), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
        depthStencilAttachment: { view: gpu.view(depthTex), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
      });
      drawDistances(guidePass, (gi) => (clear[gi] ? guidePipes.glass : guidePipes.solid));
      guidePass.end();
    }
  }
  device.queue.submit([enc.finish()]);
  gpu.releaseScratchTexture(msaa);
  gpu.releaseScratchTexture(depth);
  if (depthTex) gpu.releaseScratchTexture(depthTex);
  if (geomDepth) gpu.releaseScratchTexture(geomDepth);
  if (smokeImg) gpu.recycle(smokeImg);
  for (const b of temp) gpu.releaseScratch(b);
  if (!opts.mips) mips.release();

  let image = out;
  if (geom) {
    image = contactShade(gpu, out, geom, cam, contact, reachRegion!.half * 0.09, opts.contactFirm);
    gpu.recycle(out);
    gpu.recycle(geom);
  }
  if (liquids.length || gases.length || fogs.length) {
    const sun = shadowTex && shadowsOn && opts.shadows === true ? { map: shadowTex, uniform: shadowU } : undefined;
    const r = layerVolumes(image, depthOut!, sun, gases, liquids, lamps.length ? { buffer: lightsBuf, cube: fireCube ?? undefined } : undefined);
    image = r.image;
    depthOut = r.depth;
    if (wetGuide) gpu.recycle(wetGuide);
  }
  // the sun map and its uniform were still read by the gas marches above
  if (shadowTex) gpu.releaseScratchTexture(shadowTex);
  if (nearTex) gpu.releaseScratchTexture(nearTex);
  if (fireCube) gpu.releaseScratchTexture(fireCube);
  if (mirrorTex) gpu.releaseScratchTexture(mirrorTex);
  for (const b of late) gpu.releaseScratch(b);
  if (p.groundShadow === true && !lightView) {
    const bottom = Number.isFinite(solidBottom) ? solidBottom : lo[1];
    image = await addGroundShadow(ctx, p, { width: W, height: H, unit: size.unit }, image, cam, { bottom, center: centerW, radius: radiusW, light }, async (lightCam, side) => (await renderModelPartsFull(ctx, { ...p, groundShadow: false }, { width: side, height: side, unit: 1 }, lightCam, solids, { lightView: true })).image, null);
  }
  if (sky && opts.skyBehind) {
    const src = image;
    image = gpu.pass({
      label: 'model-3d sky background',
      size: { width: W, height: H, unit: size.unit },
      uniforms: { ...cameraUniforms(cam, W, H), sStr: sky.strength, sCos: Math.cos(sky.turn), sSin: Math.sin(sky.turn), sGlow: opts.sunGlow ? 1 : 0, ...discUniforms(p, opts.sunDisc) },
      textures: { src, sky: { texture: sky.texture } },
      wgsl: SKY_BACKGROUND_WGSL,
    });
    gpu.recycle(src);
  }
  return { image, depth: depthOut };
}

/** `renderModelPartsFull` without the extras: the picture only. */
export async function renderModelParts(
  ctx: ModelRenderCtx,
  p: PartsDrawParams,
  size: { width: number; height: number; unit?: number },
  camera: CameraValue | null,
  allParts: readonly ModelPart[],
  /** Internal: the light's view for a ground shadow. */
  lightView = false,
): Promise<ImageValue> {
  return (await renderModelPartsFull(ctx, p, size, camera, allParts, { lightView })).image;
}
