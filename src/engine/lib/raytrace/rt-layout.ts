/**
 * Raytraced 3D Scene, layer 1: the shared byte layout. Written from design.md section 5/6.
 * Briefs A (rt-scene), B (rt-trace, rt-wgsl), C (rt-denoise) and D (rt-render) import this file and never edit it.
 * All buffers are tightly packed, little-endian, every record a multiple of 16 bytes (storage-buffer friendly).
 *
 * Index words are u32 / i32 stored in the same slots as floats; typed-array views over one ArrayBuffer are used to write them.
 */
import type { CameraValue, ImageValue } from '../../types';

// ---------------------------------------------------------------- limits
/** Most triangles a traced scene may hold (above it the picture stays raster). */
/** Which text answers the two BVH questions (rtNearest, rtShadow) in the kernel. Only 'compute' exists; layer 2 adds a hardware ray-query one. */
export type RtBackend = 'compute';

export const RT_MAX_TRIANGLES = 2_000_000;
/** Most pixels of a traced picture (4K = 8.29 M; the accum buffer must stay under the 128 MiB binding limit). */
export const RT_MAX_PIXELS = 8_300_000;
/** Traversal stack entries per ray (per tree level). */
export const RT_STACK = 48;
/** Most bounces per path (a sun ray is added at each). */
export const RT_MAX_BOUNCES = 4;
/** Hard cap on traversal steps per ray (guards the watchdog). */
export const RT_MAX_STEPS = 4096;
/** Tile edge in pixels at the start; halves above RT_TILE_SLOW_MS, doubles under RT_TILE_FAST_MS; never below RT_TILE_MIN. */
export const RT_TILE_START = 64;
export const RT_TILE_MIN = 64;
export const RT_TILE_MAX = 1024;
export const RT_TILE_SLOW_MS = 30;
export const RT_TILE_FAST_MS = 8;
/**
 * Pictures: one texture array with only the layers in use. Up to 48 are 1024 px (192 MB at most); more are made smaller so that they still
 * fit: 512 px up to 128, 256 px up to 256 layers (every device has that many). Past that, the smallest parts go without theirs.
 */
export const RT_TEXTURE_SIZE = 1024;
export const RT_MAX_TEXTURE_LAYERS = 256;
export const rtTextureSize = (layers: number): number => (layers <= 48 ? RT_TEXTURE_SIZE : layers <= 128 ? 512 : 256);
/** Glass surfaces one path may cross (they do not use up a bounce; the path stops after this many). */
export const RT_MAX_GLASS = 8;
/** Most storage buffers the tracer binds (nodes, tris, attrs, insts, mats, accum, cover, lights). Step 3 may add textures only. */
export const RT_STORAGE_BUFFERS = 8;
/** The Sky's table of bright parts: this many columns and rows (row RT_SKY_ROWS holds the running sum over the rows). */
export const RT_SKY_COLS = 128;
export const RT_SKY_ROWS = 64;
/** Gas boxes the tracer holds (the biggest first; more keep the raster overlay). */
export const RT_MAX_VOLUMES = 4;
/** Scatters inside smoke one path may have (apart from the bounces and glass surfaces). */
export const RT_MAX_VOL_SCATTER = 4;
/** Sparks of fires drawn by the kernel for the camera ray, over all traced boxes. */
export const RT_MAX_SPARKS = 48;
/** One box in the RtVols uniform: 9 vec4. */
export const RT_VOL_BYTES = 144;
/** The RtVols uniform (binding 14): head vec4<u32>, 4 boxes, 48 sparks of 2 vec4. */
export const RT_VOLS_BYTES = 16 + RT_MAX_VOLUMES * RT_VOL_BYTES + RT_MAX_SPARKS * 32;

// ---------------------------------------------------------------- record sizes (bytes)
export const RT_NODE_BYTES = 32;
export const RT_TRI_BYTES = 48;
export const RT_ATTR_BYTES = 48;
export const RT_INST_BYTES = 128;
export const RT_MAT_BYTES = 288;
/** accum: one record per pixel, row-major, row 0 = top: rgb sum (f32 x3), brightness-squared sum (f32). */
export const RT_ACCUM_BYTES = 16;
/** cover: one f32 per pixel, row-major: how many passes ended the first segment on a surface (or on the Sky when Sky behind is on). */
export const RT_COVER_BYTES = 4;

/** Guide textures written by pass 0. Both rgba16float, size = picture size. */
export const RT_GUIDE_NORMAL_DEPTH_FORMAT = 'rgba16float'; // rgb = first-hit normal (scene space, -1..1), a = depth (distance along the ray, 0 = nothing hit)
export const RT_GUIDE_ALBEDO_FORMAT = 'rgba16float'; // rgb = first-hit albedo (linear), a = coverage (1 = surface hit, 0 = sky)

// ---------------------------------------------------------------- field offsets (bytes inside one record; the "Word" form is /4)
/**
 * nodes (32 B): vec4 {lo.xyz f32, a i32} then vec4 {hi.xyz f32, b i32}. Same meaning as TriangleBvh:
 * inner node: a = left child, b = right child; leaf: a = first slot, b = minus the number of items.
 * Mesh trees: child numbers and slots are LOCAL to the mesh (add inst.nodeOffset / inst.triOffset). Leaf slots index `tris`/`attrs`
 * (already in leaf order, so slot s = triangle triOffset + s).
 * The tree over placed parts (TLAS) sits after all mesh trees; its numbers are ABSOLUTE node numbers; its leaf `a` = first
 * instance number, `b` = minus the count (instances are stored in leaf order). Root = RtPacked.tlasRoot.
 */
export const RT_NODE = { loX: 0, loY: 4, loZ: 8, a: 12, hiX: 16, hiY: 20, hiZ: 24, b: 28 } as const;

/** tris (48 B): three vec4 corners p0 p1 p2 (xyz f32 each, mesh space). p0.w = material number (u32 bits, local to the mesh: add inst.matBase);
 *  p1.w = the source triangle number in the mesh (u32 bits); p2.w = 0. */
export const RT_TRI = { p0: 0, mat: 12, p1: 16, src: 28, p2: 32, pad: 44 } as const;

/** attrs (48 B) = 3 corners x 16 B, same triangle order as `tris`. Per corner: uv (f32 x2) at 0, normal (octahedral snorm16 x2, u32) at 8,
 *  colour (rgba8, r in the low byte, linear 0..1 * 255, vertex colour; 0xFFFFFFFF when the mesh has none) at 12. */
export const RT_ATTR_CORNER_BYTES = 16;
export const RT_ATTR_CORNER = { uv: 0, normal: 8, color: 12 } as const;

/**
 * insts (128 B): three vec4 rows of the scene-to-mesh 3x4 matrix (row r = [m_r0 m_r1 m_r2 t_r]) at 0, the mesh-to-scene 3x4 at 48,
 * then four u32 words and the tint.
 */
export const RT_INST = {
  toMesh: 0, // 48 B
  toScene: 48, // 48 B
  nodeOffset: 96, // u32: first node of this part's mesh tree in `nodes`
  triOffset: 100, // u32: first triangle of the mesh in `tris` / `attrs`
  matBase: 104, // u32: first material of the part in `mats`
  flags: 108, // u32: RT_INST_* bits
  tint: 112, // vec4 f32: rgb multiplier, a = opacity
} as const;

/** mats (288 B). The part from `phys` on is read for RT_MAT_PHYSICAL only. */
export const RT_MAT = {
  color: 0, // vec4 f32: base rgb (linear), a = opacity
  emission: 16, // vec4 f32: rgb colour, w = strength; emits rgb * w
  params: 32, // vec4 f32: x = roughness, y = metal, z = f0 boost (`a.z` of the raster formula), w = alpha cut-off (0 = none)
  kind: 48, // u32: RT_MAT_*
  map: 52, // u32: colour map layer, RT_NO_MAP = none
  flags: 56, // u32: RT_MATF_*
  mapNormal: 60, // u32: normal map layer (read raw, no sRGB curve), RT_NO_MAP = none
  uv: 64, // vec4 f32: x = picture scale (Material d.x), yz = offset (d.yz), w = normal strength (f.z)
  second: 80, // vec4 f32: rgb = soft's shine-through colour (linear); w = soft: softness 0..1, glass: index of refraction
  rim: 96, // vec4 f32: rgb = rim colour x strength (linear), w = rim power; all 0 = no rim
  mapRough: 112, // u32: roughness map layer (raw)
  mapEmission: 116, // u32: emission map layer (sRGB)
  worn: 120, // f32: Worn edges' radius (Physical), 0 = none
  spare1: 124,
  phys: 128, // 7 x vec4 f32: the first seven of lib/gen-physical.ts physVectors (ph0..ph6)
  packA: 240, // u32: layers of the Physical material's painted settings (lib/mat-bake.ts, read raw), RT_NO_MAP = none
  packB: 244,
  packC: 248,
  spare2: 252,
  wrap: 256, // 2 x vec4 f32: lib/gen-phys-maps.ts wrapBounds (Physical, Wrapped box)
} as const;

// ---------------------------------------------------------------- flag bits
export const RT_INST_DOUBLE_SIDED = 1;
export const RT_INST_FLAT = 2; // shading flat: face normal
export const RT_INST_UNLIT = 4; // emits its colour, takes no light
export const RT_INST_CUTOUT = 8; // alpha cut-out: a hit below the cut-off lets the ray continue
export const RT_INST_HAS_UV = 16; // the mesh has UVs (else triplanar when it has a colour map)
export const RT_INST_HAS_VERTEX_COLOR = 32;
export const RT_INST_FLIP = 64; // the part's matrix mirrors (determinant < 0): flip the face normal
export const RT_INST_HIDDEN = 128; // not seen by camera rays; seen by bounce and shadow rays (used by brief G)
export const RT_INST_CATCHER = 256; // seen by camera rays only; shows shadow and fire light, not itself; tint.a = strength
export const RT_INST_LAMP = 512; // a shown lamp's body: seen by camera rays only, so it blocks and lights nothing

/** Material kinds, step 1. */
export const RT_MAT_MATTE = 0; // lambert, clay, picture-only, file material, soft
export const RT_MAT_PBR = 1; // GGX
export const RT_MAT_EMISSIVE = 2; // emits `emission`
export const RT_MAT_GLASS = 3; // real glass: bends with the index of refraction, Fresnel, colour once on entering
export const RT_MAT_SOFT = 4; // matte that lets a share of the light through (Material "soft")
/** The physical material (lib/gen-physical.ts). `second` = absorption per scene unit (rgb) and the index of refraction. */
export const RT_MAT_PHYSICAL = 5;
export type RtMatKind = typeof RT_MAT_MATTE | typeof RT_MAT_PBR | typeof RT_MAT_EMISSIVE | typeof RT_MAT_GLASS | typeof RT_MAT_SOFT | typeof RT_MAT_PHYSICAL;

/** "No colour map" in mats[].map. */
export const RT_NO_MAP = 0xffffffff;
export const RT_MATF_TRIPLANAR = 1; // colour map without UVs: project from the three axes
export const RT_MATF_DOUBLE_SIDED = 2;
export const RT_MATF_PLANAR = 4; // no UVs and the Material is not triplanar: project from the front
export const RT_MATF_ABSORB = 8; // glass whose colour deepens with thickness: second.rgb = absorption per scene unit
export const RT_MATF_FILE_COLOR = 16; // Physical: the colour picture is the model file's own (its UVs), not placed by the Material

// ---------------------------------------------------------------- types
/** One mesh's slice of the shared buffers (element numbers; bytes = number * the record size). */
export interface RtMeshRange {
  /** Cache key: the `liveKey` string when the mesh has one, else an identity key assigned by packMesh. */
  key: string;
  nodeOffset: number;
  nodeCount: number;
  triOffset: number;
  triCount: number;
  matOffset: number;
  matCount: number;
}

/** One colour picture copied into the texture array. */
export interface RtTexture {
  key: string;
  image: ImageValue;
  layer: number;
}

/** Everything packScene returns: what uploadScene writes to the GPU and traceCpu reads. */
export interface RtPacked {
  /** f32 views over the buffers; make u32/i32 views with rtU32 / rtI32. Lengths = count * record bytes / 4. */
  nodes: Float32Array;
  tris: Float32Array;
  attrs: Float32Array;
  insts: Float32Array;
  mats: Float32Array;
  nodeCount: number;
  triCount: number;
  /** Only with layered materials: records in `attrs`, the triangles' first and then the layer numbers (rt-layers.ts). */
  attrCount?: number;
  instCount: number;
  matCount: number;
  /** Absolute node number of the tree over the placed parts. */
  tlasRoot: number;
  /** One range per distinct mesh, so a caller can rewrite just one. Instances point into these. */
  meshes: RtMeshRange[];
  /** Part number (input order) -> instance number, -1 when the part is not traced. */
  partInst: Int32Array;
  textures: RtTexture[];
  /** Pictures that did not fit in RT_MAX_TEXTURE_LAYERS: the smallest parts are drawn without them. */
  dropped?: number;
  /** Scene box [minx, miny, minz, maxx, maxy, maxz] in scene space. */
  bounds: [number, number, number, number, number, number];
  /** Content hash of everything above (same scene = same string); part of the picture key. */
  key: string;
  /** Levels of the deepest tree (every mesh tree and the tree over the parts; a single leaf = 1). Above RT_STACK - 2 the kernel's stack could overflow: stay raster. */
  maxDepth: number;
}

/** The first thing the traced path cannot draw yet, as a plain sentence for the node's note; null = all supported. */
export type RtUnsupported = string | null;

export interface RtSun {
  /** Unit vector pointing TO the sun. */
  dir: [number, number, number];
  /** Linear rgb times strength, already matched to the raster brightness. */
  color: [number, number, number];
  /** Angular radius of the sun disc, radians (Shadow softness 0..3 degrees, stored as radians). */
  radius: number;
}

export interface RtSky {
  /** Wired Sky picture (equirect, see SkyValue) or null = an even surrounding. */
  texture: GPUTexture | null;
  strength: number;
  /** Turn around the vertical axis, radians. */
  turn: number;
  /** Even surrounding colour (linear rgb x `ambient`) used when `texture` is null. */
  even: [number, number, number];
  /** Sky behind: show the sky where nothing is hit (else transparent). */
  showBehind: boolean;
  /** Table of the Sky's bright parts (skyTable in rt-trace.ts); null / absent = not used. */
  cdf?: GPUTexture | null;
}

/** One gas box for the tracer. Colours are LINEAR (the caller applies raster's pow 2.2). */
export interface RtVolume {
  /** The field as a picture of tiles (rgba16float, r = density, g = temperature): the atlas of `gasToAtlas`. */
  atlas: GPUTexture;
  cols: number;
  nx: number;
  ny: number;
  nz: number;
  lo: [number, number, number];
  hi: [number, number, number];
  /** Smoke colour = how much light it sends on; opacity per unit length per unit of density. */
  smoke: [number, number, number];
  sigma: number;
  /** Four flame colours, cool to white-hot. */
  flame: [number, number, number][];
  /** look.flameGain x look.exposure. */
  flameGain: number;
  fireSigma: number;
  detail: number;
  time: number;
  /** Steps along the camera ray; later rays use RtFrame.volLaterSteps. */
  steps: number;
  /** Sun and fire light on smoke, 1 = as bright as on a matte face. */
  lightGain: number;
  sparks?: { x: number; y: number; z: number; r: number; b: number; heat: number }[];
}

/** What tracePasses needs per call. All numbers go to a uniform. */
export interface RtFrame {
  width: number;
  height: number;
  /** Perspective and orthographic only (others are RtUnsupported). */
  camera: Pick<CameraValue, 'projection' | 'fov' | 'orthoSize' | 'position' | 'target' | 'roll' | 'shift'>;
  sun: RtSun;
  sky: RtSky;
  /** Hash of the picture key; random numbers = hash(pixel, pass, seed). */
  seed: number;
  /** First pass number; tracePasses' `fromPass` argument overrides it. Callers pass 0. */
  pass: number;
  /** Bounces, 1..RT_MAX_BOUNCES (default RT_MAX_BOUNCES). */
  maxBounces?: number;
  /** Brightest light (luminance) the later part of one sample may carry, after the first bounce; 0 / left out = no limit. */
  lightClamp?: number;
  /** Fire lights and lamps in raster's layout (lib/lights.ts, LIGHT_FLOATS floats); null / absent = none. */
  lights?: GPUBuffer | null;
  /** Gas boxes to trace (at most RT_MAX_VOLUMES are read); null / absent / empty = none, and the picture is bit-identical to a scene without any. */
  volumes?: RtVolume[] | null;
  /** March steps of rays after the camera ray (default 24) and of shadow rays (default 16). */
  volLaterSteps?: number;
  volShadowSteps?: number;
  /** Antialiasing: samples spread by a filter, guides taken from the nearest of five places. Absent = as before. */
  aa?: boolean;
}

// ---------------------------------------------------------------- helpers
export const rtU32 = (a: Float32Array): Uint32Array => new Uint32Array(a.buffer, a.byteOffset, a.length);
export const rtI32 = (a: Float32Array): Int32Array => new Int32Array(a.buffer, a.byteOffset, a.length);

const sn16 = (v: number): number => Math.round(Math.max(-1, Math.min(1, v)) * 32767) & 0xffff;
const un16 = (w: number): number => ((w << 16) >> 16) / 32767;

/** Octahedral unit normal -> u32 (x in the low 16 bits). */
export function rtPackNormal(x: number, y: number, z: number): number {
  const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let u = x / l, v = y / l;
  if (z / l < 0) {
    const ou = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1);
    v = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1);
    u = ou;
  }
  return (sn16(u) | (sn16(v) << 16)) >>> 0;
}

export function rtUnpackNormal(p: number): [number, number, number] {
  const u = un16(p & 0xffff), v = un16(p >>> 16);
  let x = u, y = v;
  const z = 1 - Math.abs(u) - Math.abs(v);
  if (z < 0) {
    x = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1);
    y = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1);
  }
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/** rgba 0..1 -> u32 (r in the low byte). */
export function rtPackColor(r: number, g: number, b: number, a = 1): number {
  const q = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  return (q(r) | (q(g) << 8) | (q(b) << 16) | (q(a) << 24)) >>> 0;
}

export function rtUnpackColor(p: number): [number, number, number, number] {
  return [(p & 255) / 255, ((p >>> 8) & 255) / 255, ((p >>> 16) & 255) / 255, (p >>> 24) / 255];
}

// ---------------------------------------------------------------- WGSL
/** Struct declarations matching the layout above. Paste at the top of the kernel; rt-layout.test.ts checks their sizes and offsets. */
export const RT_WGSL_STRUCTS = /* wgsl */ `
struct RtNode { lo: vec3<f32>, a: i32, hi: vec3<f32>, b: i32 }
struct RtTri { p0: vec3<f32>, mat: u32, p1: vec3<f32>, src: u32, p2: vec3<f32>, pad: u32 }
struct RtCorner { uv: vec2<f32>, n: u32, c: u32 }
struct RtAttr { c0: RtCorner, c1: RtCorner, c2: RtCorner }
struct RtInst {
  m0: vec4<f32>, m1: vec4<f32>, m2: vec4<f32>,
  w0: vec4<f32>, w1: vec4<f32>, w2: vec4<f32>,
  nodeOffset: u32, triOffset: u32, matBase: u32, flags: u32,
  tint: vec4<f32>,
}
struct RtMat {
  color: vec4<f32>, emission: vec4<f32>, params: vec4<f32>,
  kind: u32, map: u32, flags: u32, mapNormal: u32,
  uv: vec4<f32>, second: vec4<f32>, rim: vec4<f32>,
  mapRough: u32, mapEmission: u32, worn: f32, spare1: u32,
  ph0: vec4<f32>, ph1: vec4<f32>, ph2: vec4<f32>, ph3: vec4<f32>, ph4: vec4<f32>, ph5: vec4<f32>, ph6: vec4<f32>,
  packA: u32, packB: u32, packC: u32, spare2: u32,
  wrapA: vec4<f32>, wrapB: vec4<f32>,
}
`;

/** The gas uniform (binding 14). rt-layout.test.ts checks its size. */
export const RT_WGSL_VOL_STRUCTS = /* wgsl */ `
struct RtVol {
  lo: vec4<f32>, hi: vec4<f32>, dims: vec4<f32>, smoke: vec4<f32>, k: vec4<f32>,
  fA: vec4<f32>, fB: vec4<f32>, fC: vec4<f32>, fD: vec4<f32>,
}
struct RtVols { head: vec4<u32>, vol: array<RtVol, ${RT_MAX_VOLUMES}>, sparks: array<vec4<f32>, ${RT_MAX_SPARKS * 2}> }
`;

/** WGSL constants for the flag bits and limits (values, not uniforms: they are layout, not user numbers). */
export const RT_WGSL_CONSTS = /* wgsl */ `
const RT_STACK: u32 = ${RT_STACK}u;
const RT_MAX_BOUNCES: u32 = ${RT_MAX_BOUNCES}u;
const RT_MAX_STEPS: u32 = ${RT_MAX_STEPS}u;
const RT_MAX_GLASS: u32 = ${RT_MAX_GLASS}u;
const RT_MAX_VOL_SCATTER: u32 = ${RT_MAX_VOL_SCATTER}u;
const RT_NO_MAP: u32 = 0xffffffffu;
const RT_INST_DOUBLE_SIDED: u32 = ${RT_INST_DOUBLE_SIDED}u;
const RT_INST_FLAT: u32 = ${RT_INST_FLAT}u;
const RT_INST_UNLIT: u32 = ${RT_INST_UNLIT}u;
const RT_INST_CUTOUT: u32 = ${RT_INST_CUTOUT}u;
const RT_INST_HAS_UV: u32 = ${RT_INST_HAS_UV}u;
const RT_INST_HAS_VERTEX_COLOR: u32 = ${RT_INST_HAS_VERTEX_COLOR}u;
const RT_INST_FLIP: u32 = ${RT_INST_FLIP}u;
const RT_INST_HIDDEN: u32 = ${RT_INST_HIDDEN}u;
const RT_INST_CATCHER: u32 = ${RT_INST_CATCHER}u;
const RT_INST_LAMP: u32 = ${RT_INST_LAMP}u;
const RT_MAT_MATTE: u32 = ${RT_MAT_MATTE}u;
const RT_MAT_PBR: u32 = ${RT_MAT_PBR}u;
const RT_MAT_EMISSIVE: u32 = ${RT_MAT_EMISSIVE}u;
const RT_MAT_GLASS: u32 = ${RT_MAT_GLASS}u;
const RT_MAT_SOFT: u32 = ${RT_MAT_SOFT}u;
const RT_MAT_PHYSICAL: u32 = ${RT_MAT_PHYSICAL}u;
const RT_MATF_TRIPLANAR: u32 = ${RT_MATF_TRIPLANAR}u;
const RT_MATF_DOUBLE_SIDED: u32 = ${RT_MATF_DOUBLE_SIDED}u;
const RT_MATF_PLANAR: u32 = ${RT_MATF_PLANAR}u;
const RT_MATF_ABSORB: u32 = ${RT_MATF_ABSORB}u;
const RT_MATF_FILE_COLOR: u32 = ${RT_MATF_FILE_COLOR}u;
`;

/** WGSL twin of rtUnpackNormal / rtUnpackColor. */
export const RT_WGSL_UNPACK = /* wgsl */ `
fn rtUnpackNormal(p: u32) -> vec3<f32> {
  let e = unpack2x16snorm(p);
  var n = vec3<f32>(e.x, e.y, 1.0 - abs(e.x) - abs(e.y));
  if (n.z < 0.0) {
    let s = select(vec2<f32>(-1.0), vec2<f32>(1.0), e >= vec2<f32>(0.0));
    n = vec3<f32>((vec2<f32>(1.0) - abs(vec2<f32>(e.y, e.x))) * s, n.z);
  }
  return normalize(n);
}
fn rtUnpackColor(p: u32) -> vec4<f32> { return unpack4x8unorm(p); }
`;
