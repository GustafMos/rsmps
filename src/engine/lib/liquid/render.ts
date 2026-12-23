/**
 * Liquid 3D rendering: screen-space liquid. The particles become a smooth surface in six small steps, all at a "work" size (the output
 * scaled down to at most 1024 on the long side), then one shading pass at the output size.
 *
 *   1. DEPTH  (raster, a real pipeline, one instanced quad per particle): every particle is a sphere impostor. The fragment shader casts the
 *             pixel's ray (the very same `makeRay` as 3D Object, so every camera type lines up) against the sphere and writes the distance
 *             along the ray, with a depth buffer so that the nearest surface wins. rgba32float: t - base.
 *   2. THICKNESS (raster, additive blend): the same quads add the length of the ray inside a slightly bigger soft sphere.
 *   3. SMOOTH (compute, f32): a bilateral blur of the depth, two rounds of horizontal + vertical, with a width that follows the on-screen
 *             size of a particle (so near and far liquid are smoothed alike) and a range term that keeps separate layers apart.
 *             The coverage is blurred too: the silhouette becomes the 0.5 contour of it, which merges neighbouring balls into one blob.
 *   4. NORMALS (compute): surface positions rebuilt from the smoothed depth along each pixel's ray, normal from the nearer neighbours.
 *   5. SHADE  (full-screen pass at output size, WGSL like the other nodes): reflection of the sky (Fresnel), colour that deepens with the
 *             thickness, sun glint, glow for lava. Premultiplied rgba on a transparent background.
 *   6. DEPTH OUTPUT: the distance along the ray in the encoding of 3D Object (r = g = b = distance, a = 1 on the liquid).
 *
 * The blur steps are compute shaders because f32 matters: depth stored in half floats is too coarse for normals (see ENGINE.md GPU notes).
 */
import { cameraBasis } from '../gen-camera';
import { cameraUniforms, FRAME_WGSL, RAY_WGSL } from '../gen-3d';
import { SHUTTER } from './streaks';
import type { CameraValue, ImageValue, NodeGpu, SkyValue, UniformValue } from '../../types';

export type Rgb = [number, number, number];

export interface LiquidLook {
  /** Colour of thin liquid and of what lights it (sRGB 0..1). */
  color: Rgb;
  /** Colour of thick liquid (sRGB 0..1). */
  deep: Rgb;
  /** Absorption: how quickly thickness turns the liquid from `color` to `deep` and opaque (per scene unit of thickness). */
  density: number;
  /** Opacity of the thinnest liquid (0..1). */
  minOpacity: number;
  /** Strength of the sky reflection (1 = water). */
  reflect: number;
  /** Strength of the sun glint. */
  glint: number;
  /** Sharpness of the glint (higher = a smaller, harder highlight). */
  gloss: number;
  /** Self-lit (lava): 0 = not. */
  glow: number;
}

export const LIQUID_LOOKS: Record<string, LiquidLook> = {
  water: { color: [0.32, 0.68, 0.9], deep: [0.03, 0.26, 0.5], density: 1.6, minOpacity: 0.5, reflect: 1.3, glint: 1, gloss: 260, glow: 0 },
  honey: { color: [1.0, 0.7, 0.14], deep: [0.62, 0.26, 0.02], density: 3.5, minOpacity: 0.86, reflect: 0.7, glint: 1.1, gloss: 120, glow: 0 },
  slime: { color: [0.55, 0.95, 0.25], deep: [0.1, 0.55, 0.1], density: 4, minOpacity: 0.92, reflect: 0.55, glint: 0.9, gloss: 70, glow: 0 },
  lava: { color: [1.0, 0.5, 0.08], deep: [0.55, 0.06, 0.02], density: 5, minOpacity: 0.98, reflect: 0.08, glint: 0.2, gloss: 30, glow: 1 },
  milk: { color: [0.97, 0.96, 0.92], deep: [0.8, 0.8, 0.78], density: 6, minOpacity: 0.96, reflect: 0.6, glint: 0.8, gloss: 150, glow: 0 },
};

const FRAME_BYTES = 128;
/** Rounds of wide blur (each a horizontal and a vertical dispatch). */
const ROUNDS = 3;

/** The frame struct shared by every shader here: the camera as in object-3d, plus what a stage needs. */
export const FRAME_WGSL_STRUCT = /* wgsl */ `
struct Frame {
  camPos: vec3f, proj: f32,
  camRight: vec3f, fovTan: f32,
  camUp: vec3f, fovRad: f32,
  camFwd: vec3f, orthoHalf: f32,
  shift: vec2f, size: vec2f,
  radius: f32, base: f32, far: f32, thickMul: f32,
  pixK: f32, thickNorm: f32, first: f32, sigK: f32,
  dir: vec2f, sigFix: f32, pad1: f32,
};
@group(0) @binding(0) var<uniform> u: Frame;
const PI = 3.14159265358979;
const TAU = 6.28318530717959;
`;

export const PROJECT_WGSL = /* wgsl */ `
// the particle's centre and radius in normalised device coordinates (the inverse of makeRay), x = -2 when it is not visible
fn projectSphere(c: vec3f, R: f32, ndc: ptr<function, vec2f>, rn: ptr<function, vec2f>) -> bool {
  let v = c - u.camPos;
  let x = dot(v, u.camRight);
  let y = dot(v, u.camUp);
  let z = dot(v, u.camFwd);
  let L = max(length(v), 1e-5);
  let short = min(u.size.x, u.size.y);
  let k = vec2f(short / u.size.x, short / u.size.y);
  let proj = i32(u.proj);
  if (proj <= 2) {
    var uf = vec2f(0.0);
    var rr = 0.0;
    if (proj == 0) {
      uf = vec2f(x, y) / u.orthoHalf;
      rr = R / u.orthoHalf;
    } else if (proj == 1) {
      if (z < 0.05) { return false; }
      uf = vec2f(x, y) / (z * u.fovTan);
      rr = R / (z * u.fovTan);
    } else {
      let th = acos(clamp(z / L, -1.0, 1.0));
      let xy = vec2f(x, y);
      let dl = length(xy);
      uf = select(vec2f(0.0), xy / dl, dl > 1e-6) * th / (u.fovRad * 0.5);
      rr = R / L / (u.fovRad * 0.5);
      if (length(uf) > 1.0 + rr) { return false; }
    }
    *ndc = (uf + u.shift * 2.0) * k;
    *rn = vec2f(rr) * k;
    return true;
  }
  let lon = atan2(x, z);
  var ff = vec2f(lon / PI, 0.0);
  var rn2 = vec2f(R / L / PI, 0.0);
  if (proj == 3) {
    ff.y = asin(clamp(y / L, -1.0, 1.0)) / (PI * 0.5);
    rn2.y = R / L / (PI * 0.5);
  } else {
    let hyp = max(length(vec2f(x, z)), 1e-5);
    let tn = tan(clamp(u.fovRad * 0.5, 0.01, 1.5));
    ff.y = (y / hyp) / tn;
    rn2.y = R / hyp / tn;
  }
  *ndc = ff + u.shift * 2.0 * k;
  *rn = rn2;
  return true;
}

`;

const RASTER_WGSL = /* wgsl */ `${FRAME_WGSL_STRUCT}
@group(0) @binding(1) var<storage, read> P: array<vec4f>;
${RAY_WGSL}

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) @interpolate(flat) c: vec3f,
};

${PROJECT_WGSL}
@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  var o: VOut;
  let c = P[ii].xyz;
  var ndc = vec2f(0.0);
  var rn = vec2f(0.0);
  // w = 0 marks a particle that is not there (size 0 points from a Points texture): nothing is drawn for it
  if (P[ii].w <= 0.0 || !projectSphere(c, u.radius * u.thickMul, &ndc, &rn)) {
    o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
    o.c = c;
    return o;
  }
  let q = corners[vi];
  o.pos = vec4f(ndc + q * (rn * 1.15 + vec2f(2.0) / u.size), 0.5, 1.0);
  o.c = c;
  return o;
}

fn pixelRay(px: vec2f, ro: ptr<function, vec3f>, rd: ptr<function, vec3f>) -> bool {
  let short = min(u.size.x, u.size.y);
  let cc = u.size * 0.5;
  let p = vec2f(px.x - cc.x, -(px.y - cc.y));
  let uf = p / (short * 0.5) - u.shift * 2.0;
  let ff = vec2f(p.x / cc.x, p.y / cc.y) - vec2f(u.shift.x * 2.0 * short / u.size.x, u.shift.y * 2.0 * short / u.size.y);
  return makeRay(uf, ff, ro, rd);
}

struct FOut {
  @location(0) col: vec4f,
  @builtin(frag_depth) depth: f32,
};

@fragment
fn fsDepth(in: VOut) -> FOut {
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  var o: FOut;
  if (!pixelRay(in.pos.xy, &ro, &rd)) { discard; }
  let R = u.radius;
  let oc = in.c - ro;
  let tca = dot(oc, rd);
  let d2 = dot(oc, oc) - tca * tca;
  if (d2 >= R * R) { discard; }
  let t = tca - sqrt(R * R - d2);
  if (t < 0.001) { discard; }
  o.col = vec4f(t - u.base, 0.0, 0.0, 1.0);
  o.depth = clamp(t / u.far, 0.0, 1.0);
  return o;
}

@fragment
fn fsThick(in: VOut) -> @location(0) vec4f {
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  if (!pixelRay(in.pos.xy, &ro, &rd)) { discard; }
  let R = u.radius * u.thickMul;
  let oc = in.c - ro;
  let tca = dot(oc, rd);
  let d2 = dot(oc, oc) - tca * tca;
  if (d2 >= R * R || tca < 0.0) { discard; }
  let q = 1.0 - d2 / (R * R);
  return vec4f(2.0 * R * q * sqrt(q) * u.thickNorm, 0.0, 0.0, 0.0);
}
`;

/** Bilateral blur of the depth, one direction per dispatch. First dispatch reads the raster results (A depth, B thickness). */
const BLUR_WGSL = /* wgsl */ `${FRAME_WGSL_STRUCT}
@group(0) @binding(1) var A: texture_2d<f32>;
@group(0) @binding(2) var B: texture_2d<f32>;
@group(0) @binding(3) var O: texture_storage_2d<rgba32float, write>;
${RAY_WGSL}
${FRAME_WGSL}

// (depth - base, thickness, has depth, coverage)
fn tap(q: vec2i) -> vec4f {
  if (u.first > 0.5) {
    let d = textureLoad(A, q, 0);
    let th = textureLoad(B, q, 0).r;
    return vec4f(d.r, th, select(0.0, 1.0, d.a > 0.5), select(0.0, 1.0, d.a > 0.5));
  }
  return textureLoad(A, q, 0);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let dims = vec2i(u.size);
  if (i32(gid.x) >= dims.x || i32(gid.y) >= dims.y) { return; }
  let p = vec2i(gid.xy);
  let c = tap(p);
  let t0 = u.base + select(0.0, c.x, c.z > 0.5);
  let Rpx = u.radius / max(pixAt(max(t0, 0.01)), 1e-6);
  let sigma = select(clamp(0.6 * Rpx * u.sigK, 1.2, 16.0), u.sigFix, u.sigFix > 0.0);
  let step = max(1.0, round(sigma / 3.2));
  let range = 1.2 * u.radius;
  // the front-most depth around: the reference for taps when this pixel has none
  var rf = c.x;
  if (c.z < 0.5) {
    rf = 1e9;
    for (var i = -6; i <= 6; i++) {
      let q = p + vec2i(u.dir * (f32(i) * step));
      if (q.x < 0 || q.y < 0 || q.x >= dims.x || q.y >= dims.y) { continue; }
      let s = tap(q);
      if (s.z > 0.5) { rf = min(rf, s.x); }
    }
  }
  var cov = 0.0;
  var thk = 0.0;
  var ws = 0.0;
  var dsum = 0.0;
  var wd = 0.0;
  for (var i = -6; i <= 6; i++) {
    let q = p + vec2i(u.dir * (f32(i) * step));
    if (q.x < 0 || q.y < 0 || q.x >= dims.x || q.y >= dims.y) { continue; }
    let s = tap(q);
    let a = f32(i) * step / sigma;
    let w = exp(-0.5 * a * a);
    ws += w;
    cov += w * s.w;
    thk += w * s.y;
    if (s.z > 0.5) {
      let e = (s.x - rf) / range;
      let wr = w * exp(-e * e);
      dsum += wr * s.x;
      wd += wr;
    }
  }
  let has = wd > 1e-6;
  textureStore(O, p, vec4f(select(0.0, dsum / max(wd, 1e-6), has), thk / max(ws, 1e-6), select(0.0, 1.0, has), cov / max(ws, 1e-6)));
}
`;

/** Normals from the smoothed depth, and the resolve into half floats that the shading pass can sample with a filter. */
const NORMAL_WGSL = /* wgsl */ `${FRAME_WGSL_STRUCT}
@group(0) @binding(1) var S: texture_2d<f32>;
@group(0) @binding(2) var N: texture_storage_2d<rgba16float, write>;
@group(0) @binding(3) var T: texture_storage_2d<rgba16float, write>;
${RAY_WGSL}
${FRAME_WGSL}

fn okAt(q: vec2i) -> bool {
  let dims = vec2i(u.size);
  if (q.x < 0 || q.y < 0 || q.x >= dims.x || q.y >= dims.y) { return false; }
  let s = textureLoad(S, q, 0);
  return s.z > 0.5 && s.w > 0.3;
}
fn posAt(q: vec2i) -> vec3f {
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  _ = rayAt(vec2f(q) + vec2f(0.5), &ro, &rd);
  return ro + rd * (u.base + textureLoad(S, q, 0).x);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let dims = vec2i(u.size);
  if (i32(gid.x) >= dims.x || i32(gid.y) >= dims.y) { return; }
  let p = vec2i(gid.xy);
  let s = textureLoad(S, p, 0);
  let has = select(0.0, 1.0, s.z > 0.5);
  textureStore(T, p, vec4f(s.x * has, s.y, has, s.w));
  if (!okAt(p)) {
    textureStore(N, p, vec4f(0.0));
    return;
  }
  let pc = posAt(p);
  var dx = vec3f(0.0);
  var dy = vec3f(0.0);
  let l = okAt(p - vec2i(1, 0));
  let r = okAt(p + vec2i(1, 0));
  let up = okAt(p - vec2i(0, 1));
  let dn = okAt(p + vec2i(0, 1));
  var pl = vec3f(0.0);
  var pr = vec3f(0.0);
  var pu = vec3f(0.0);
  var pd = vec3f(0.0);
  // a two pixel baseline: steadier than neighbouring pixels (and still the nearer side at an edge)
  if (l) { pl = (pc - posAt(p - vec2i(1, 0))) * select(1.0, 0.5, okAt(p - vec2i(2, 0))) + select(vec3f(0.0), (pc - posAt(p - vec2i(2, 0))) * 0.25, okAt(p - vec2i(2, 0))); }
  if (r) { pr = (posAt(p + vec2i(1, 0)) - pc) * select(1.0, 0.5, okAt(p + vec2i(2, 0))) + select(vec3f(0.0), (posAt(p + vec2i(2, 0)) - pc) * 0.25, okAt(p + vec2i(2, 0))); }
  if (up) { pu = (pc - posAt(p - vec2i(0, 1))) * select(1.0, 0.5, okAt(p - vec2i(0, 2))) + select(vec3f(0.0), (pc - posAt(p - vec2i(0, 2))) * 0.25, okAt(p - vec2i(0, 2))); }
  if (dn) { pd = (posAt(p + vec2i(0, 1)) - pc) * select(1.0, 0.5, okAt(p + vec2i(0, 2))) + select(vec3f(0.0), (posAt(p + vec2i(0, 2)) - pc) * 0.25, okAt(p + vec2i(0, 2))); }
  if (l && r) { dx = select(pr, pl, dot(pl, pl) < dot(pr, pr)); } else if (r) { dx = pr; } else if (l) { dx = pl; }
  if (up && dn) { dy = select(pd, pu, dot(pu, pu) < dot(pd, pd)); } else if (dn) { dy = pd; } else if (up) { dy = pu; }
  var n = cross(dx, dy);
  if (dot(n, n) < 1e-18) {
    textureStore(N, p, vec4f(0.0));
    return;
  }
  n = normalize(n);
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  _ = rayAt(vec2f(p) + vec2f(0.5), &ro, &rd);
  if (dot(n, rd) > 0.0) { n = -n; }
  textureStore(N, p, vec4f(n, 1.0));
}
`;

interface Pipes {
  layout: GPUBindGroupLayout;
  depth: GPURenderPipeline;
  thick: GPURenderPipeline;
}
const pipes = new WeakMap<GPUDevice, Pipes>();

function getPipes(device: GPUDevice): Pipes {
  let p = pipes.get(device);
  if (p) return p;
  const module = device.createShaderModule({ label: 'liquid-3d raster', code: RASTER_WGSL });
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
    ],
  });
  const pl = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const depth = device.createRenderPipeline({
    label: 'liquid-3d depth',
    layout: pl,
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fsDepth', targets: [{ format: 'rgba32float' }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
  });
  const add: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' };
  const thick = device.createRenderPipeline({
    label: 'liquid-3d thickness',
    layout: pl,
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fsThick', targets: [{ format: 'rgba16float', blend: { color: add, alpha: add } }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
  });
  p = { layout, depth, thick };
  pipes.set(device, p);
  return p;
}

/** The pos texture of a GPU points value (PointsValue.gpu.pos): point i is texel i, `width` texels a row, xyz position, w size (0 = not there). */
export interface LiquidGpuPoints {
  pos: GPUTexture;
  width: number;
  count: number;
}

/** Copies a points texture into the particle buffer (xyz, w = 1 when the point has a size, else 0) with no readback. */
const FROM_TEXTURE_WGSL = /* wgsl */ `
struct U { count: u32, width: u32, a: u32, b: u32 }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var posTex: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> outP: array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let i = gid.y * (nwg.x * 64u) + gid.x;
  if (i >= u.count) { return; }
  let t = textureLoad(posTex, vec2u(i % u.width, i / u.width), 0);
  let ok = t.w > 0.0 && all(abs(t.xyz) < vec3f(1e30));
  outP[i] = vec4f(select(vec3f(0.0), t.xyz, ok), select(0.0, 1.0, ok));
}
`;

export interface LiquidDraw {
  /** Particle positions, x y z interleaved. Not used when `points` is given. */
  positions: Float32Array;
  /** Take the particles straight from a Points texture on the card instead (no copy back; points of size 0 are skipped). */
  points?: LiquidGpuPoints;
  /** Particle spacing at rest (render radius derives from it). */
  spacing: number;
  /** Centre of the scene, to keep the stored depth small. */
  center: [number, number, number];
  camera: CameraValue;
  size: { width: number; height: number; unit: number };
  look: LiquidLook;
  /** Sun direction (world, unit). */
  light: [number, number, number];
  env: ImageValue | null;
  skyTop: Rgb;
  skyHorizon: Rgb;
  /** Also make the depth output. */
  wantDepth: boolean;
  /** How wide the smoothing blur is, as a multiple of the default (1). Bigger merges droplets into one body. */
  smooth?: number;
  /** Where the liquid stands: added to every particle at draw time (a placement, so moving it never restarts the simulation). */
  offset?: [number, number, number];
  /** A wired Sky (a 3D Scene's): the liquid reflects and is lit by it instead of `env` / the plain sky colours. */
  sky?: SkyValue | null;
  /**
   * Draw into a 3D Scene: the liquid is laid OVER `image` (the scene so far), hidden where `depth` (the scene's distance picture, rgba16float,
   * r = distance, a = 1 on a hit) is nearer. Both are left as they are (the caller recycles them). The result image is the combined picture
   * and the depth output (always made) is the nearer of the scene and the liquid.
   */
  scene?: { image: ImageValue; depth: ImageValue };
  /** Rain's falling drops, drawn over the surface (and hidden behind what is nearer in `scene`); they leave no depth. */
  streaks?: { data: Float32Array; width: number; look?: Float32Array };
  /** Rain's lone resting drops (not in `positions`), drawn one by one as little lenses: x y z and size (times `beadRadius`) of each; they leave no depth. */
  beads?: Float32Array;
  beadRadius?: number;
}

/* ---- streaks: rain's falling drops ------------------------------------------------------------------------------------------ */

/** A streak's strongest opacity (times its own brightness), and the thinnest it is drawn (pixels): thinner ones fade instead. */
const STREAK_ALPHA = 0.3;
const STREAK_MIN_PX = 1.2;
/** Lens blur: pixels of blur = this times the picture's height times |1/distance - 1/focus distance|. */
const STREAK_BLUR = 0.025;
/** The least a blurred streak keeps of its opacity. */
const STREAK_BLUR_FLOOR = 0.06;
/** How much the picture behind is brightened, how much of the sky's light is added. */
const STREAK_BEHIND = 1.25;
const STREAK_SKY = 0.45;
/** Drips and splashes: opacity of their body, and of their highlight. */
const DRIP_ALPHA = 0.22;
const DRIP_SPARK = 0.55;
/** A splash droplet's opacity against a drip's, and how long the shutter smears it (seconds). */
const SPLASH_ALPHA = 0.6;
const SPLASH_SHUTTER = 1 / 160;
/** vec4 per instance: head and brightness, tail and width, kind (0 streak, 1 drop) and radius. */
const INSTANCE = 12;

/** A camera-facing ribbon from each streak's tail to its head (both ends clear), premultiplied over the picture; drips are teardrops. */
const STREAK_WGSL = /* wgsl */ `${FRAME_WGSL_STRUCT}
struct S { peak: f32, minPx: f32, hide: f32, bias: f32, skyLod: f32, skyOn: f32, blur: f32, focus: f32 };
@group(0) @binding(1) var<storage, read> P: array<vec4f>;
@group(0) @binding(2) var<uniform> s: S;
@group(0) @binding(3) var D: texture_2d<f32>;
@group(0) @binding(4) var sky: texture_2d<f32>;
@group(0) @binding(5) var smp: sampler;
@group(0) @binding(6) var back: texture_2d<f32>;
${PROJECT_WGSL}
struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) along: f32,
  @location(1) across: f32,
  @location(2) dist: f32,
  @location(3) @interpolate(flat) half: f32,
  @location(4) @interpolate(flat) fade: f32,
  // brightness, kind
  @location(5) @interpolate(flat) what: vec2f,
  // its length, pixels
  @location(6) @interpolate(flat) span: f32,
};
fn distOf(p: vec3f) -> f32 {
  if (i32(u.proj) == 0) { return dot(p - u.camPos, u.camFwd); }
  return length(p - u.camPos);
}
fn toPx(ndc: vec2f) -> vec2f { return (ndc * vec2f(0.5, -0.5) + 0.5) * u.size; }
@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  var corners = array<vec2f, 6>(vec2f(0.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(0.0, -1.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  var o: VOut;
  o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
  let head = P[ii * 3u];
  let tail = P[ii * 3u + 1u];
  let what = P[ii * 3u + 2u];
  var nh = vec2f(0.0);
  var rh = vec2f(0.0);
  var nt = vec2f(0.0);
  var rt = vec2f(0.0);
  // a streak's width, a drip's own radius
  let rad = select(u.radius * tail.w, what.y, what.x > 0.5);
  if (!projectSphere(head.xyz, rad, &nh, &rh) || !projectSphere(tail.xyz, rad, &nt, &rt)) { return o; }
  let ph = toPx(nh);
  let pt = toPx(nt);
  let len = length(ph - pt);
  // (a streak across the seam of a panorama)
  if (len > 0.5 * max(u.size.x, u.size.y)) { return o; }
  var dir = vec2f(0.0, 1.0);
  if (len > 1e-4) { dir = (ph - pt) / len; }
  let nrm = vec2f(-dir.y, dir.x);
  let wide = rh.x * u.size.x;
  let drawn = max(wide, s.minPx);
  var half = 0.5 * drawn;
  var soft = 1.0;
  if (s.blur > 0.0 && i32(u.proj) != 0) {
    let coc = s.blur * abs(1.0 / max(distOf(0.5 * (head.xyz + tail.xyz)), 0.05) - 1.0 / max(s.focus, 0.05));
    let blurred = sqrt(half * half + coc * coc);
    soft = max(${STREAK_BLUR_FLOOR}, half / blurred);
    half = blurred;
  }
  let c = corners[vi];
  let across = c.y * (half + 0.75);
  let cap = select(0.5, half + 1.0, what.x > 0.5);
  let px = mix(pt - dir * cap, ph + dir * cap, c.x) + nrm * across;
  o.pos = vec4f(px / u.size * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.5, 1.0);
  o.along = mix(-cap, len + cap, c.x) / max(len, 1e-3);
  o.across = across;
  o.dist = mix(distOf(tail.xyz), distOf(head.xyz), c.x);
  o.half = half;
  o.fade = clamp(wide / s.minPx, 0.75, 1.0) * soft;
  o.what = vec2f(head.w, what.x);
  o.span = max(len, 1e-3);
  return o;
}
@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  if (s.hide > 0.5) {
    let d = textureLoad(D, vec2i(in.pos.xy), 0);
    if (d.a > 0.5 && in.dist > d.r + s.bias) { discard; }
  }
  var light = vec3f(0.8, 0.86, 0.95);
  if (s.skyOn > 0.5) {
    let x = max(textureSampleLevel(sky, smp, vec2f(0.25, 0.42), s.skyLod).rgb, vec3f(0.0));
    light = x / (x + 0.6);
  }
  // water shows what is behind it, a little brighter, and the sky
  let b = textureLoad(back, vec2i(in.pos.xy), 0);
  let behind = mix(light, b.rgb / max(b.a, 1e-4), b.a);
  var col = clamp(behind * ${STREAK_BEHIND} + light * ${STREAK_SKY} + vec3f(0.05), vec3f(0.0), vec3f(1.0));
  let h = clamp(in.along, 0.0, 1.0);
  var a = 0.0;
  if (in.what.y < 0.5) {
    let taper = pow(max(0.0, sin(3.14159265 * h)), 0.7);
    // a streak is a line, not a leaf: the ends fade, the width hardly changes
    let girth = mix(1.0, taper, 0.35);
    let edge = 1.0 - smoothstep(in.half * girth - max(0.6, 0.5 * in.half), in.half * girth + 0.6, abs(in.across));
    a = s.peak * in.what.x * in.fade * edge * taper;
  } else {
    // a teardrop: round at the head (leading), drawn out to a point behind it
    let len = max(in.half, 1e-3);
    let w = in.half * mix(0.12, 1.0, smoothstep(0.0, 1.0, h));
    let beyond = max(0.0, in.along - 1.0) * in.span;
    let edge = 1.0 - smoothstep(w - 0.8, w + 0.8, length(vec2f(in.across, beyond)));
    let spark = exp(-8.0 * ((h - 0.85) * (h - 0.85) * 4.0 + (in.across / len + 0.3) * (in.across / len + 0.3)));
    a = clamp(${DRIP_ALPHA} * edge * smoothstep(0.0, 0.4, h + 0.1) + ${DRIP_SPARK} * spark * edge, 0.0, 1.0) * in.fade * in.what.x;
    // less bright than a streak: a drop is seen through
    col = mix(mix(behind * 1.12 + light * 0.12, col, 0.3), vec3f(1.0), clamp(spark, 0.0, 1.0));
  }
  return vec4f(col * a, a);
}
`;

const streakPipes = new WeakMap<GPUDevice, Map<GPUTextureFormat, GPURenderPipeline>>();
function streakPipe(device: GPUDevice, format: GPUTextureFormat): GPURenderPipeline {
  let by = streakPipes.get(device);
  if (!by) streakPipes.set(device, (by = new Map()));
  let p = by.get(format);
  if (!p) {
    const module = device.createShaderModule({ label: 'liquid-3d streaks', code: STREAK_WGSL });
    const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
    p = device.createRenderPipeline({
      label: 'liquid-3d streaks',
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format, blend: { color: over, alpha: over } }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
    });
    by.set(format, p);
  }
  return p;
}

export interface StreakDraw {
  image: ImageValue;
  /** Distance picture (rgba16float, r = distance, a = 1 on a hit): streaks farther than it are hidden. */
  depth?: ImageValue | null;
  camera: CameraValue;
  size: { width: number; height: number; unit: number };
  /** Head x y z, tail x y z each; `look`: brightness and width (times `width`) of each. */
  streaks: { data: Float32Array; width: number; look?: Float32Array };
  /** Teardrops falling off rims, and droplets thrown up by hits: x y z, vx vy vz, radius each. */
  drips?: Float32Array;
  splashes?: Float32Array;
  offset?: [number, number, number];
  sky?: SkyValue | null;
  /** Distance the lens is focused at (the liquid's middle); without it nothing is blurred. */
  focus?: number;
}

/** A copy of `image` to draw over. */
function copyOf(gpu: NodeGpu, image: ImageValue, size: StreakDraw['size']): ImageValue {
  return gpu.pass({ label: 'liquid-3d drops under', size, format: image.texture.format as 'rgba8unorm', textures: { S: image }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureLoad(S, vec2i(px), 0); }' });
}

/** The frame uniform of the drop shaders (the camera, the picture's size and a radius). */
export function frameData(camera: CameraValue, W: number, H: number, radius = 0): Float32Array<ArrayBuffer> {
  const cu = cameraUniforms(camera, W, H) as Record<string, number | number[]>;
  const f = new Float32Array(FRAME_BYTES / 4);
  const v = (k: string) => cu[k] as number[];
  f.set([...v('camPos'), cu.proj as number, ...v('camRight'), cu.fovTan as number, ...v('camUp'), cu.fovRad as number, ...v('camFwd'), cu.orthoHalf as number, ...v('shift'), W, H, radius]);
  f[24] = cu.pixK as number;
  return f;
}

/** `image` with the streaks over it, as a new picture (`image` is left as it is); `image` itself when there are none. */
export function drawStreaks(gpu: NodeGpu, o: StreakDraw): ImageValue {
  const lines = Math.floor(o.streaks.data.length / 6);
  const small = [
    { data: o.drips, shutter: SHUTTER, alpha: 1 },
    { data: o.splashes, shutter: SPLASH_SHUTTER, alpha: SPLASH_ALPHA },
  ];
  const n = lines + small.reduce((t, s) => t + Math.floor((s.data?.length ?? 0) / 7), 0);
  if (!n) return o.image;
  const device = gpu.device;
  const { width: W, height: H } = o.size;
  const format = o.image.texture.format;
  const out = copyOf(gpu, o.image, o.size);
  const off = o.offset ?? [0, 0, 0];
  const points = new Float32Array(n * INSTANCE);
  const { data, look } = o.streaks;
  for (let i = 0; i < lines; i++) {
    const at = i * INSTANCE;
    for (let c = 0; c < 3; c++) {
      points[at + c] = data[i * 6 + c] + off[c];
      points[at + 4 + c] = data[i * 6 + 3 + c] + off[c];
    }
    points[at + 3] = look ? look[i * 2] : 1;
    points[at + 7] = look ? look[i * 2 + 1] : 1;
  }
  let at = lines * INSTANCE;
  for (const { data: d, shutter, alpha } of small) {
    if (!d) continue;
    for (let i = 0; i + 7 <= d.length; i += 7, at += INSTANCE) {
      const radius = d[i + 6];
      const speed = Math.hypot(d[i + 3], d[i + 4], d[i + 5]);
      const length = Math.max(2 * radius, speed * shutter);
      for (let c = 0; c < 3; c++) {
        // at a standstill it hangs upright
        const way = speed > 1e-3 ? d[i + 3 + c] / speed : c === 1 ? -1 : 0;
        points[at + c] = d[i + c] + off[c];
        points[at + 4 + c] = d[i + c] + off[c] - way * length;
      }
      points[at + 3] = alpha;
      points[at + 8] = 1;
      points[at + 9] = radius;
    }
  }
  const f = frameData(o.camera, W, H, o.streaks.width / 2);
  const fbuf = gpu.scratch(FRAME_BYTES, GPUBufferUsage.UNIFORM, 'liquid-3d streak frame');
  const pbuf = gpu.scratch(points.byteLength, GPUBufferUsage.STORAGE, 'liquid-3d streak points');
  const sbuf = gpu.scratch(32, GPUBufferUsage.UNIFORM, 'liquid-3d streak settings');
  const none = gpu.scratchTexture({ width: 1, height: 1, format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING, label: 'liquid streak none' });
  device.queue.writeBuffer(fbuf, 0, f);
  device.queue.writeBuffer(pbuf, 0, points);
  device.queue.writeBuffer(sbuf, 0, new Float32Array([STREAK_ALPHA, STREAK_MIN_PX, o.depth ? 1 : 0, 0.01 + o.streaks.width, o.sky ? Math.max(0, o.sky.mips - 1) : 0, o.sky ? 1 : 0, o.focus ? STREAK_BLUR * H : 0, o.focus ?? 0]));
  const pipe = streakPipe(device, format);
  const enc = device.createCommandEncoder({ label: 'liquid-3d streaks' });
  const pass = enc.beginRenderPass({ colorAttachments: [{ view: gpu.view(out.texture), loadOp: 'load', storeOp: 'store' }] });
  pass.setPipeline(pipe);
  pass.setBindGroup(0, device.createBindGroup({
    layout: pipe.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: fbuf, size: FRAME_BYTES } },
      { binding: 1, resource: { buffer: pbuf, size: points.byteLength } },
      { binding: 2, resource: { buffer: sbuf, size: 32 } },
      { binding: 3, resource: gpu.view(o.depth ? o.depth.texture : none) },
      { binding: 4, resource: o.sky ? o.sky.texture.createView() : gpu.view(none) },
      { binding: 5, resource: device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat' }) },
      { binding: 6, resource: gpu.view(o.image.texture) },
    ],
  }));
  pass.draw(6, n);
  pass.end();
  device.queue.submit([enc.finish()]);
  gpu.releaseScratch(fbuf);
  gpu.releaseScratch(pbuf);
  gpu.releaseScratch(sbuf);
  gpu.releaseScratchTexture(none);
  return out;
}

/* ---- beads: rain's lone resting drops ---------------------------------------------------------------------------------------- */

/** The smallest radius a bead is drawn with (pixels): smaller ones fade instead. */
const BEAD_MIN_PX = 1.2;
/** A bead's radius in (drawn) particle spacings: about what a lone drop measures in the Raytraced surface. */
const BEAD_SIZE = 1.3;

/** One sphere per bead, cast per pixel at output size, shaded as a water lens over the picture behind. */
const BEAD_WGSL = /* wgsl */ `${FRAME_WGSL_STRUCT}
struct S { light: vec3f, minPx: f32, hide: f32, bias: f32, backOn: f32, skyOn: f32, sStr: f32, sCos: f32, sSin: f32, sMax: f32 };
@group(0) @binding(1) var<storage, read> P: array<vec4f>;
@group(0) @binding(2) var<uniform> s: S;
@group(0) @binding(3) var D: texture_2d<f32>;
@group(0) @binding(4) var sky: texture_2d<f32>;
@group(0) @binding(5) var smp: sampler;
@group(0) @binding(6) var back: texture_2d<f32>;
@group(0) @binding(7) var edge: sampler;
${RAY_WGSL}
${PROJECT_WGSL}
struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) @interpolate(flat) c: vec3f,
  // true radius on screen, pixels, and in the scene
  @location(1) @interpolate(flat) rpx: f32,
  @location(2) @interpolate(flat) rad: f32,
};
@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  var o: VOut;
  o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
  o.c = P[ii].xyz;
  var ndc = vec2f(0.0);
  var rn = vec2f(0.0);
  o.rad = u.radius * P[ii].w;
  if (!projectSphere(o.c, o.rad, &ndc, &rn)) { return o; }
  o.rpx = 0.5 * rn.x * u.size.x;
  let grow = max(1.0, s.minPx / max(o.rpx, 1e-4));
  o.pos = vec4f(ndc + corners[vi] * (rn * grow * 1.2 + vec2f(3.0) / u.size), 0.5, 1.0);
  return o;
}
fn toLinear(c: vec3f) -> vec3f { return select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045)); }
fn toSrgb(c: vec3f) -> vec3f { return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308)); }
fn skyAt(d: vec3f) -> vec3f {
  if (s.skyOn < 0.5) { return vec3f(0.6, 0.62, 0.65); }
  let r = vec3f(d.x * s.sCos - d.z * s.sSin, d.y, d.z * s.sCos + d.x * s.sSin);
  let suv = vec2f(atan2(r.x, r.z) / TAU + 0.5, 0.5 - asin(clamp(r.y, -1.0, 1.0)) / PI);
  let x = max(textureSampleLevel(sky, smp, suv, min(1.0, s.sMax)).rgb * s.sStr, vec3f(0.0));
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}
struct FOut {
  @location(0) col: vec4f,
  @builtin(frag_depth) depth: f32,
};
@fragment
fn fs(in: VOut) -> FOut {
  let short = min(u.size.x, u.size.y);
  let cc = u.size * 0.5;
  let p = vec2f(in.pos.x - cc.x, -(in.pos.y - cc.y));
  let uf = p / (short * 0.5) - u.shift * 2.0;
  let ff = p / cc - vec2f(u.shift.x * 2.0 * short / u.size.x, u.shift.y * 2.0 * short / u.size.y);
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  if (!makeRay(uf, ff, &ro, &rd)) { discard; }
  let rpx = max(in.rpx, s.minPx);
  let R = in.rad * rpx / max(in.rpx, 1e-4);
  let tca = dot(in.c - ro, rd);
  let d = length(ro + rd * tca - in.c);
  // about one pixel of soft rim around the silhouette
  let cover = clamp((R - d) * rpx / R + 0.5, 0.0, 1.0);
  let t = tca - sqrt(max(R * R - d * d, 0.0));
  if (cover <= 0.0 || t < 0.001) { discard; }
  if (s.hide > 0.5) {
    let dp = textureLoad(D, vec2i(in.pos.xy), 0);
    if (dp.a > 0.5 && t > dp.r + s.bias) { discard; }
  }
  let V = -rd;
  // water on a surface is a low dome, not a ball: the normal leans less than a ball's
  let n = normalize(normalize(ro + rd * t - in.c) + V * 0.7);
  let L = normalize(s.light);
  let rho = clamp(d / R, 0.0, 1.0);
  // the normal and the light as seen on the screen (y down)
  let ns = vec2f(dot(n, u.camRight), -dot(n, u.camUp));
  let ls = vec2f(dot(L, u.camRight), -dot(L, u.camUp));
  let away = -ls / max(length(ls), 1e-4);
  let crescent = smoothstep(0.35, 0.75, dot(ns, away)) * (1.0 - smoothstep(0.9, 1.0, rho));
  let F = 0.04 + 0.96 * pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 4.0);
  var r = reflect(rd, n);
  r.y = abs(r.y);
  let refl = skyAt(normalize(r));
  let H = normalize(L + V);
  let spec = pow(max(dot(n, H), 0.0), 900.0) * 1.5;
  var body = vec3f(0.55, 0.58, 0.62);
  var a = 0.16;
  if (s.backOn > 0.5) {
    // a lens: what is behind, taken from the other side of the bead
    let q = (in.pos.xy - ns * rpx * 1.2) / u.size;
    let b = textureSampleLevel(back, edge, q, 0.0);
    let behind = toLinear(clamp(b.rgb / max(b.a, 1e-4), vec3f(0.0), vec3f(1.0)));
    body = mix(body, behind, b.a) * 1.06 + vec3f(0.01);
    a = mix(a, 1.0, b.a);
  }
  body *= 1.0 - 0.35 * smoothstep(0.7, 1.0, rho);
  body += (body * 0.6 + vec3f(0.07)) * crescent;
  let col = mix(body, refl, min(F * 1.5, 1.0)) + vec3f(spec);
  a = clamp(a + F * 0.5 + spec + crescent * 0.3, 0.0, 1.0);
  a *= cover * clamp(in.rpx / s.minPx, 0.4, 1.0);
  var o: FOut;
  o.col = vec4f(toSrgb(clamp(col, vec3f(0.0), vec3f(1.0))) * a, a);
  o.depth = t / (t + 1.0);
  return o;
}
`;

const beadPipes = new WeakMap<GPUDevice, Map<GPUTextureFormat, GPURenderPipeline>>();
function beadPipe(device: GPUDevice, format: GPUTextureFormat): GPURenderPipeline {
  let by = beadPipes.get(device);
  if (!by) beadPipes.set(device, (by = new Map()));
  let p = by.get(format);
  if (!p) {
    const module = device.createShaderModule({ label: 'liquid-3d beads', code: BEAD_WGSL });
    const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
    p = device.createRenderPipeline({
      label: 'liquid-3d beads',
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format, blend: { color: over, alpha: over } }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
    });
    by.set(format, p);
  }
  return p;
}

export interface BeadDraw {
  image: ImageValue;
  /** The picture without the liquid, seen through the beads; without it they are a pale see-through grey. */
  back?: ImageValue | null;
  /** Distance picture (rgba16float, r = distance, a = 1 on a hit): beads farther than it are hidden. */
  depth?: ImageValue | null;
  camera: CameraValue;
  size: { width: number; height: number; unit: number };
  /** Bead centres and sizes (times `radius`), x y z size interleaved. */
  beads: Float32Array;
  radius: number;
  offset?: [number, number, number];
  sky?: SkyValue | null;
  /** Sun direction (world, unit). */
  light: [number, number, number];
}

/** `image` with the beads over it, as a new picture (`image` is left as it is); `image` itself when there are none. */
export function drawBeads(gpu: NodeGpu, o: BeadDraw): ImageValue {
  const n = Math.floor(o.beads.length / 4);
  if (!n) return o.image;
  const device = gpu.device;
  const { width: W, height: H } = o.size;
  const out = copyOf(gpu, o.image, o.size);
  const off = o.offset ?? [0, 0, 0];
  const points = new Float32Array(n * 4);
  for (let i = 0; i < n * 4; i++) points[i] = o.beads[i] + (i % 4 < 3 ? off[i % 4] : 0);
  const fbuf = gpu.scratch(FRAME_BYTES, GPUBufferUsage.UNIFORM, 'liquid-3d bead frame');
  const pbuf = gpu.scratch(points.byteLength, GPUBufferUsage.STORAGE, 'liquid-3d bead points');
  const sbuf = gpu.scratch(48, GPUBufferUsage.UNIFORM, 'liquid-3d bead settings');
  const none = gpu.scratchTexture({ width: 1, height: 1, format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING, label: 'liquid bead none' });
  const zTex = gpu.scratchTexture({ width: W, height: H, format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'liquid bead z' });
  const sky = o.sky ?? null;
  device.queue.writeBuffer(fbuf, 0, frameData(o.camera, W, H, o.radius));
  device.queue.writeBuffer(pbuf, 0, points);
  device.queue.writeBuffer(sbuf, 0, new Float32Array([...o.light, BEAD_MIN_PX, o.depth ? 1 : 0, 0.002 + 0.1 * o.radius, o.back ? 1 : 0, sky ? 1 : 0, sky?.strength ?? 1, Math.cos(sky?.turn ?? 0), Math.sin(sky?.turn ?? 0), sky ? Math.max(0, sky.mips - 1) : 0]));
  const pipe = beadPipe(device, out.texture.format);
  const enc = device.createCommandEncoder({ label: 'liquid-3d beads' });
  const pass = enc.beginRenderPass({
    colorAttachments: [{ view: gpu.view(out.texture), loadOp: 'load', storeOp: 'store' }],
    depthStencilAttachment: { view: gpu.view(zTex), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
  });
  pass.setPipeline(pipe);
  pass.setBindGroup(0, device.createBindGroup({
    layout: pipe.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: fbuf, size: FRAME_BYTES } },
      { binding: 1, resource: { buffer: pbuf, size: points.byteLength } },
      { binding: 2, resource: { buffer: sbuf, size: 48 } },
      { binding: 3, resource: gpu.view(o.depth ? o.depth.texture : none) },
      { binding: 4, resource: sky ? sky.texture.createView() : gpu.view(none) },
      { binding: 5, resource: device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat' }) },
      { binding: 6, resource: gpu.view(o.back ? o.back.texture : none) },
      { binding: 7, resource: device.createSampler({ magFilter: 'linear', minFilter: 'linear' }) },
    ],
  }));
  pass.draw(6, n);
  pass.end();
  device.queue.submit([enc.finish()]);
  gpu.releaseScratch(fbuf);
  gpu.releaseScratch(pbuf);
  gpu.releaseScratch(sbuf);
  gpu.releaseScratchTexture(none);
  gpu.releaseScratchTexture(zTex);
  return out;
}

/** Render the liquid; returns the image (premultiplied, transparent background) and optionally the depth. */
export function renderLiquid(gpu: NodeGpu, o: LiquidDraw): { image: ImageValue; depth: ImageValue | null } {
  const device = gpu.device;
  const { width: W, height: H, unit } = o.size;
  const scale = Math.min(1, 1024 / Math.max(W, H));
  const wW = Math.max(8, Math.round(W * scale));
  const wH = Math.max(8, Math.round(H * scale));
  const cam = o.camera;
  const basis = cameraBasis(cam);
  const R = o.spacing * 1.05;
  const off = o.offset ?? [0, 0, 0];
  const center: [number, number, number] = [o.center[0] + off[0], o.center[1] + off[1], o.center[2] + off[2]];
  const base = Math.hypot(basis.position[0] - center[0], basis.position[1] - center[1], basis.position[2] - center[2]);
  const far = base + 60;
  const thickMul = 1.35;
  // thickness of the liquid a ray crosses ~ the sum of chords * this (the chords overlap about 4 pi R^3 / (3 d^3) times)
  const thickNorm = (3 * o.spacing ** 3) / (4 * Math.PI * (R * thickMul) ** 3);
  const n = o.points ? o.points.count : Math.floor(o.positions.length / 3);

  const stageFrame = (w: number, h: number, extra: Partial<{ first: number; dir: [number, number]; sigK: number; sigFix: number }> = {}) => {
    const cu = cameraUniforms(cam, w, h) as Record<string, number | number[]>;
    const f = new Float32Array(FRAME_BYTES / 4);
    const camPos = cu.camPos as number[];
    const right = cu.camRight as number[];
    const up = cu.camUp as number[];
    const fwd = cu.camFwd as number[];
    const sh = cu.shift as number[];
    f.set([camPos[0], camPos[1], camPos[2], cu.proj as number], 0);
    f.set([right[0], right[1], right[2], cu.fovTan as number], 4);
    f.set([up[0], up[1], up[2], cu.fovRad as number], 8);
    f.set([fwd[0], fwd[1], fwd[2], cu.orthoHalf as number], 12);
    f.set([sh[0], sh[1], w, h], 16);
    f.set([R, base, far, thickMul], 20);
    f.set([cu.pixK as number, thickNorm, extra.first ?? 0, extra.sigK ?? 1], 24);
    f.set([extra.dir?.[0] ?? 0, extra.dir?.[1] ?? 0, extra.sigFix ?? 0, 0], 28);
    return f;
  };
  const ubuf = (data: Float32Array): GPUBuffer => {
    const b = gpu.scratch(data.byteLength, GPUBufferUsage.UNIFORM, 'liquid-3d frame');
    device.queue.writeBuffer(b, 0, data as BufferSource);
    return b;
  };

  const temp: GPUBuffer[] = [];
  const texTemp: GPUTexture[] = [];
  const depthTex = gpu.scratchTexture({ width: wW, height: wH, format: 'rgba32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING, label: 'liquid depth' });
  const zTex = gpu.scratchTexture({ width: wW, height: wH, format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'liquid z' });
  const thick = gpu.alloc(wW, wH, unit, 'rgba16float');
  texTemp.push(depthTex, zTex);

  // ---- 1 + 2: raster -----------------------------------------------------------------------------------------------------
  const pp = getPipes(device);
  const pbuf = gpu.scratch(Math.max(16, n * 16), GPUBufferUsage.STORAGE, 'liquid-3d particles');
  temp.push(pbuf);
  if (n > 0 && !o.points) {
    const padded = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      padded[i * 4] = o.positions[i * 3] + off[0];
      padded[i * 4 + 1] = o.positions[i * 3 + 1] + off[1];
      padded[i * 4 + 2] = o.positions[i * 3 + 2] + off[2];
      padded[i * 4 + 3] = 1;
    }
    device.queue.writeBuffer(pbuf, 0, padded as BufferSource);
  }
  const fbuf = ubuf(stageFrame(wW, wH));
  temp.push(fbuf);
  const bind = device.createBindGroup({
    layout: pp.layout,
    entries: [
      { binding: 0, resource: { buffer: fbuf, size: FRAME_BYTES } },
      { binding: 1, resource: { buffer: pbuf, size: Math.max(16, n * 16) } },
    ],
  });
  const enc = device.createCommandEncoder({ label: 'liquid-3d' });
  if (o.points && n > 0) {
    const fp = gpu.computePipeline('liquid-3d from points', FROM_TEXTURE_WGSL);
    const ub = gpu.scratch(16, GPUBufferUsage.UNIFORM, 'liquid-3d from points frame');
    temp.push(ub);
    device.queue.writeBuffer(ub, 0, new Uint32Array([n, o.points.width, 0, 0]));
    const cp = enc.beginComputePass({ label: 'liquid-3d from points' });
    cp.setPipeline(fp);
    cp.setBindGroup(0, device.createBindGroup({ layout: fp.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: ub, size: 16 } }, { binding: 1, resource: gpu.view(o.points.pos) }, { binding: 2, resource: { buffer: pbuf, size: Math.max(16, n * 16) } }] }));
    const gx = Math.min(Math.ceil(n / 64), 65535);
    cp.dispatchWorkgroups(gx, Math.ceil(n / 64 / gx));
    cp.end();
  }
  const r1 = enc.beginRenderPass({
    colorAttachments: [{ view: gpu.view(depthTex), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
    depthStencilAttachment: { view: gpu.view(zTex), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
  });
  if (n > 0) {
    r1.setPipeline(pp.depth);
    r1.setBindGroup(0, bind);
    r1.draw(6, n);
  }
  r1.end();
  const r2 = enc.beginRenderPass({ colorAttachments: [{ view: gpu.view(thick.texture), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
  if (n > 0) {
    r2.setPipeline(pp.thick);
    r2.setBindGroup(0, bind);
    r2.draw(6, n);
  }
  r2.end();

  // ---- 3: smooth (two rounds of H + V) -----------------------------------------------------------------------------------
  const mkS = () => gpu.scratchTexture({ width: wW, height: wH, format: 'rgba32float', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING, label: 'liquid smooth' });
  const s1 = mkS();
  const s2 = mkS();
  texTemp.push(s1, s2);
  const blur = gpu.computePipeline('liquid-3d blur', BLUR_WGSL);
  const groups = [Math.ceil(wW / 8), Math.ceil(wH / 8)] as const;
  const dispatch = (pipe: GPUComputePipeline, entries: GPUBindGroupEntry[]) => {
    const pass = enc.beginComputePass();
    pass.setPipeline(pipe);
    pass.setBindGroup(0, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries }));
    pass.dispatchWorkgroups(groups[0], groups[1]);
    pass.end();
  };
  const blurStep = (src: GPUTexture, srcB: GPUTexture, dst: GPUTexture, dir: [number, number], first: boolean, sigFix = 0) => {
    const b = ubuf(stageFrame(wW, wH, { first: first ? 1 : 0, dir, sigK: (0.8 / Math.sqrt(ROUNDS)) * Math.max(0.1, o.smooth ?? 1), sigFix }));
    temp.push(b);
    dispatch(blur, [
      { binding: 0, resource: { buffer: b, size: FRAME_BYTES } },
      { binding: 1, resource: gpu.view(src) },
      { binding: 2, resource: gpu.view(srcB) },
      { binding: 3, resource: gpu.view(dst) },
    ]);
  };
  // a small blur first (a plain pre-filter, so that the wide blurs below do not alias the creases between spheres), then wide rounds
  blurStep(depthTex, thick.texture, s1, [1, 0], true, 1.3);
  blurStep(s1, thick.texture, s2, [0, 1], false, 1.3);
  for (let i = 0; i < ROUNDS; i++) {
    blurStep(s2, thick.texture, s1, [1, 0], false);
    blurStep(s1, thick.texture, s2, [0, 1], false);
  }

  // ---- 4: normals + resolve ----------------------------------------------------------------------------------------------
  const nImg = gpu.alloc(wW, wH, unit, 'rgba16float');
  const tImg = gpu.alloc(wW, wH, unit, 'rgba16float');
  const nPipe = gpu.computePipeline('liquid-3d normals', NORMAL_WGSL);
  const nb = ubuf(stageFrame(wW, wH));
  temp.push(nb);
  dispatch(nPipe, [
    { binding: 0, resource: { buffer: nb, size: FRAME_BYTES } },
    { binding: 1, resource: gpu.view(s2) },
    { binding: 2, resource: gpu.view(nImg.texture) },
    { binding: 3, resource: gpu.view(tImg.texture) },
  ]);
  device.queue.submit([enc.finish()]);
  for (const b of temp) gpu.releaseScratch(b);
  for (const t of texTemp) gpu.releaseScratchTexture(t);

  // ---- 5 + 6: shade and depth at the output size -------------------------------------------------------------------------
  const out = { width: W, height: H, unit };
  const camU = cameraUniforms(cam, W, H);
  const common: Record<string, UniformValue> = {
    ...camU,
    base,
    thickNorm: 1,
  };
  const look = o.look;
  const envOn = !!o.env;
  const textures: Record<string, ImageValue> = { T: tImg, N: nImg };
  const sky = o.sky ?? null;
  const sc = o.scene ?? null;
  if (sky) textures.envTex = { texture: sky.texture } as ImageValue;
  else if (o.env) textures.envTex = o.env;
  if (sc) {
    textures.B = sc.image;
    textures.S = sc.depth;
  }
  const bias = 0.01 + 0.3 * o.spacing;
  const skyU: Record<string, UniformValue> = sky ? { sStr: sky.strength, sCos: Math.cos(sky.turn), sSin: Math.sin(sky.turn), sMax: Math.max(0, sky.mips - 1) } : {};
  const shadeWgsl = /* wgsl */ `
${RAY_WGSL}
${FRAME_WGSL}
fn skyAt(d: vec3f, lod: f32) -> vec3f {
  ${
    sky
      ? `let r = vec3f(d.x * u.sCos - d.z * u.sSin, d.y, d.z * u.sCos + d.x * u.sSin);
  let suv = vec2f(atan2(r.x, r.z) / TAU + 0.5, 0.5 - asin(clamp(r.y, -1.0, 1.0)) / PI);
  let x = max(textureSampleLevel(envTex, smp, suv, min(lod, u.sMax)).rgb * u.sStr, vec3f(0.0));
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));`
      : envOn
      ? `let uv = vec2f(atan2(d.x, d.z) / TAU + 0.5, 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI);
  return srgbToLinear(unpremul(textureSampleLevel(envTex, smp, uv, 0.0)).rgb);`
      : `let top = srgbToLinear(u.skyT);
  let hor = srgbToLinear(u.skyH);
  var c = mix(hor, top, pow(clamp(d.y, 0.0, 1.0), 0.5));
  let L = normalize(u.light);
  let sd = max(dot(d, L), 0.0);
  c += vec3f(1.0, 0.9, 0.7) * (pow(sd, 6.0) * 0.07 + pow(sd, 64.0) * 0.3 + smoothstep(0.9996, 0.9999, sd) * 6.0);
  return c;`
  }
}
fn liquidFx(uv: vec2f, px: vec2f) -> vec4f {
  let tt = textureSampleLevel(T, smp, uv, 0.0);
  let alpha = smoothstep(0.36, 0.56, tt.a);
  if (alpha <= 0.0 || tt.b <= 0.0) { return vec4f(0.0); }
  let nn = textureSampleLevel(N, smp, uv, 0.0);
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  if (!rayAt(px, &ro, &rd)) { return vec4f(0.0); }
  var n = nn.xyz / max(nn.w, 1e-3);
  if (dot(n, n) < 0.25) { n = -rd; }
  n = normalize(n);
  let V = -rd;
  let thk = max(tt.g, 0.0);
  let L = normalize(u.light);
  let cosv = clamp(dot(n, V), 0.0, 1.0);
  let F = 0.04 + 0.96 * pow(1.0 - cosv, 4.0);
  var r = reflect(rd, n);
  r.y = abs(r.y);
  let refl = skyAt(normalize(r), 0.0) * u.reflectK;
  // colour: thin liquid is the light colour, thick liquid the deep colour; light wraps round the body
  let col0 = srgbToLinear(u.colorA);
  let col1 = srgbToLinear(u.colorB);
  let absorb = 1.0 - exp(-thk * u.density);
  var body = mix(col0, col1, absorb);
  let wrap = clamp(0.55 + 0.45 * dot(n, L), 0.0, 1.0);
  let skyL = skyAt(normalize(vec3f(n.x, abs(n.y) * 0.6 + 0.4, n.z)), 5.0);
  body = body * (0.22 + 0.78 * wrap * wrap) + body * skyL * 0.22;
  var c = body * (1.0 - F * u.reflectK * 0.9) + refl * F;
  if (u.glow > 0.5) {
    var heat = mix(vec3f(0.62, 0.04, 0.01), vec3f(1.0, 0.4, 0.04), smoothstep(0.1, 0.75, cosv));
    heat = mix(heat, vec3f(1.0, 0.78, 0.2), smoothstep(0.88, 1.0, cosv) * 0.8);
    c = c * 0.2 + srgbToLinear(heat) * (0.9 + 0.7 * cosv);
  }
  let H = normalize(L + V);
  let sp = pow(max(dot(n, H), 0.0), u.gloss) * u.glint;
  c += vec3f(1.0, 0.96, 0.88) * sp * (1.0 + 2.0 * step(0.0, dot(n, L)));
  var a = u.minOpacity + (1.0 - u.minOpacity) * absorb;
  a = max(a, F * u.reflectK);
  a = clamp(max(a, clamp(sp, 0.0, 1.0)), 0.0, 1.0) * alpha;
  let o = linearToSrgb(clamp(c, vec3f(0.0), vec3f(4.0)));
  return vec4f(clamp(o, vec3f(0.0), vec3f(1.0)) * a, a);
}
${
  sc
    ? `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let tt = textureSampleLevel(T, smp, uv, 0.0);
  let bg = textureLoad(B, vec2i(px), 0);
  let sd = textureLoad(S, vec2i(px), 0);
  let t = u.base + tt.r / max(tt.b, 1e-3);
  var l = liquidFx(uv, px);
  if (sd.a > 0.5 && t > sd.r + u.bias) { l = vec4f(0.0); }
  return l + bg * (1.0 - l.a);
}`
    : `fn fx(uv: vec2f, px: vec2f) -> vec4f { return liquidFx(uv, px); }`
}`;
  let image = gpu.pass({
    label: 'liquid-3d shade',
    size: out,
    textures,
    uniforms: {
      ...common,
      colorA: look.color,
      colorB: look.deep,
      density: look.density,
      minOpacity: look.minOpacity,
      reflectK: look.reflect,
      glint: look.glint,
      gloss: look.gloss,
      glow: look.glow,
      light: o.light,
      skyT: o.skyTop,
      skyH: o.skyHorizon,
      bias,
      ...skyU,
    },
    wgsl: shadeWgsl,
  });
  let depth: ImageValue | null = null;
  if (o.wantDepth || sc) {
    depth = gpu.pass({
      label: sc ? 'liquid-3d depth out (scene)' : 'liquid-3d depth out',
      size: out,
      textures: sc ? { T: tImg, S: sc.depth } : { T: tImg },
      uniforms: { ...common, bias },
      format: 'rgba16float',
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let tt = textureSampleLevel(T, smp, uv, 0.0);
  ${sc ? 'let sd = textureLoad(S, vec2i(px), 0);' : ''}
  if (smoothstep(0.36, 0.56, tt.a) < 0.5 || tt.b <= 0.0) { return ${sc ? 'sd' : 'vec4f(0.0)'}; }
  let t = u.base + tt.r / max(tt.b, 1e-3);
  ${sc ? 'if (sd.a > 0.5 && t > sd.r + u.bias) { return sd; }' : ''}
  return vec4f(t, t, t, 1.0);
}`,
    });
  }
  gpu.recycle(nImg);
  gpu.recycle(tImg);
  gpu.recycle(thick);
  if (o.beads) {
    const beaded = drawBeads(gpu, { image, back: sc?.image, depth: sc?.depth, camera: cam, size: o.size, beads: o.beads, radius: o.beadRadius ?? o.spacing * BEAD_SIZE, offset: off, sky, light: o.light });
    if (beaded !== image) gpu.recycle(image);
    image = beaded;
  }
  if (o.streaks) {
    const streaked = drawStreaks(gpu, { image, depth: sc?.depth, camera: cam, size: o.size, streaks: o.streaks, offset: off, sky, focus: base });
    if (streaked !== image) gpu.recycle(image);
    image = streaked;
  }
  return { image, depth };
}
