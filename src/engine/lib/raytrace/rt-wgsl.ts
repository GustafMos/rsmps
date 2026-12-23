/**
 * Raytraced 3D Scene, layer 1: the path tracing kernel (WGSL). One compute dispatch = one sample per pixel of one tile.
 *
 * Only `rtNearest` and `rtShadow` (both thin wrappers over `rtTrace`, in RT_BACKENDS) walk `nodes` and `tris`; layer 2 swaps exactly these two. rtShadow answers how much light arrives (a colour): clear glass lets it through, tinted.
 * Random numbers come from hash(pixel, pass, seed) only, so the sum buffer is bit-identical however passes and tiles were split.
 * Every user-facing number arrives in the `U` uniform (rule 24); the only literals are layout constants from rt-layout.ts.
 *
 * Bindings (group 0): 0 uniform, 1 nodes, 2 tris, 3 attrs, 4 insts, 5 mats, 6 accum (read_write),
 * 7 guide normal+depth (storage texture), 8 guide albedo+coverage (storage texture), 9 sky (sampled, level 0), 10 colour pictures (array),
 * 11 cover (read_write, one f32 per pixel: how many passes ended the first segment on a surface), 12 the Sky's table of bright parts (r32float, 128 x 65, read with
 * textureLoad), 13 fire lights (storage, read: raster's list), 14 the gas boxes (uniform RtVols: smoke and fire, step 3), 15 to 18 their four atlases
 * (sampled, filterable), 19 the linear clamp sampler they are read with.
 * That is 8 storage buffers, 2 storage textures, 2 uniform buffers and 7 sampled textures: inside the default limits (8, 4, 12, 16).
 */
import { physWgsl } from '../gen-physical';
import { PH_WRAP_WGSL } from '../gen-phys-maps';
import { LAMP_WGSL, LIGHT_VEC4, SUN_TAN } from '../lights';
import { SMOKE_LIGHT_WGSL } from '../smoke-light';
import { RT_MAX_SPARKS, RT_WGSL_CONSTS, RT_WGSL_STRUCTS, RT_WGSL_VOL_STRUCTS, RT_WGSL_UNPACK, RT_GUIDE_ALBEDO_FORMAT, RT_GUIDE_NORMAL_DEPTH_FORMAT, type RtBackend } from './rt-layout';

/** Floats of the `U` uniform (14 vec4). Field order is written by rt-trace.ts `frameUniform`. */
export const RT_UNIFORM_FLOATS = 56;
/** First float of the part of the uniform that changes per tile (tile, size, pass: 12 words). */
export const RT_UNIFORM_TILE_AT = 44;
export const RT_UNIFORM_BYTES = RT_UNIFORM_FLOATS * 4;

/**
 * Layer 2 hook: the ONLY WGSL that reads the BVH (`nodes`, and `tris` while walking). `rtNearest` = the nearest hit, `rtShadow` = how much
 * light arrives (any-hit). The rest of the kernel reaches the BVH through these two and reads a hit's triangle only through `rtSurface`.
 * To add a hardware ray-query backend: add a value to `RtBackend` (rt-layout.ts) and a text here that defines the same two functions
 * (plus `rtTrace`'s outputs `gVis`, `gThick`, `gAbs` used by rtShadow's callers), then switch `RT_BACKEND`. Only 'compute' exists.
 */
const RT_BACKEND_COMPUTE = /* wgsl */ `
/** Light that gets through the glass met by the last any-hit walk (rtShadow). */
var<private> gVis: vec3<f32>;
/** Absorbing glass met by the last any-hit walk: thickness crossed (front -t, back +t) and the absorption of the last one met. */
var<private> gThick: f32;
var<private> gAbs: vec3<f32>;

fn rtTrace(o: vec3<f32>, d: vec3<f32>, tmax: f32, anyHit: bool, cull: bool) -> Hit {
  var h: Hit;
  h.t = tmax;
  h.tri = -1;
  h.inst = -1;
  h.bu = 0.0;
  h.bv = 0.0;
  h.front = 1u;
  let eps = u.sunDir.w;
  let invD = safeInv(d);
  var tstack: array<i32, RT_STACK>;
  var mstack: array<i32, RT_STACK>;
  var tsp = 1u;
  tstack[0] = i32(u.pas.z);
  var steps = 0u;
  loop {
    if (tsp == 0u || steps > RT_MAX_STEPS) { break; }
    tsp = tsp - 1u;
    steps = steps + 1u;
    let nd = nodes[u32(tstack[tsp])];
    if (!slab(nd.lo, nd.hi, o, invD, h.t)) { continue; }
    if (nd.b >= 0) {
      if (tsp + 2u <= RT_STACK) {
        tstack[tsp] = nd.b;
        tstack[tsp + 1u] = nd.a;
        tsp = tsp + 2u;
      }
      continue;
    }
    for (var k = 0; k < -nd.b; k = k + 1) {
      let ii = u32(nd.a + k);
      let I = insts[ii];
      // camera rays do not see hidden parts; every other ray does not see catchers
      // nor a shown lamp's body
      if ((I.flags & select(RT_INST_CATCHER | RT_INST_LAMP, RT_INST_HIDDEN, cull)) != 0u) { continue; }
      let om = vec3<f32>(dot(I.m0.xyz, o) + I.m0.w, dot(I.m1.xyz, o) + I.m1.w, dot(I.m2.xyz, o) + I.m2.w);
      let dm = vec3<f32>(dot(I.m0.xyz, d), dot(I.m1.xyz, d), dot(I.m2.xyz, d));
      let invM = safeInv(dm);
      let flip = (I.flags & RT_INST_FLIP) != 0u;
      var msp = 1u;
      mstack[0] = 0;
      while (msp > 0u && steps <= RT_MAX_STEPS) {
        msp = msp - 1u;
        steps = steps + 1u;
        let n = nodes[I.nodeOffset + u32(mstack[msp])];
        if (!slab(n.lo, n.hi, om, invM, h.t)) { continue; }
        if (n.b >= 0) {
          if (msp + 2u <= RT_STACK) {
            mstack[msp] = n.b;
            mstack[msp + 1u] = n.a;
            msp = msp + 2u;
          }
          continue;
        }
        for (var j = 0; j < -n.b; j = j + 1) {
          let gt = I.triOffset + u32(n.a + j);
          let tr = tris[gt];
          let e1 = tr.p1 - tr.p0;
          let e2 = tr.p2 - tr.p0;
          let pv = cross(dm, e2);
          let det = dot(e1, pv);
          if (abs(det) < 1e-20) { continue; }
          let inv = 1.0 / det;
          let tv = om - tr.p0;
          let bu = dot(tv, pv) * inv;
          if (bu < 0.0 || bu > 1.0) { continue; }
          let qv = cross(tv, e1);
          let bv = dot(dm, qv) * inv;
          if (bv < 0.0 || bu + bv > 1.0) { continue; }
          let t = dot(e2, qv) * inv;
          if (t <= eps || t >= h.t) { continue; }
          // The engine's space is left-handed (x right, y up, z into the screen) and its meshes wind counter-clockwise as seen from outside, so the
          // algebraic face normal e1 x e2 points INTO the model: a face looks at the ray when e1 x e2 points along it, which is det < 0 here.
          let front = (det < 0.0) != flip;
          let m = mats[I.matBase + tr.mat];
          if (cull && !front && (m.flags & RT_MATF_DOUBLE_SIDED) == 0u) { continue; }
          // cut out only where this material has a cut-off (raster decides per material, too)
          if ((I.flags & RT_INST_CUTOUT) != 0u && m.params.w > 0.0) {
            if (hitAlpha(I, m, attrs[gt], tr, bu, bv, o + d * t) < m.params.w) { continue; }
          }
          // glass lets a shadow ray on, a little dimmer, tinted when the ray meets its front; it does not block
          // (a physical material lets through its transmission's share)
          var clear = select(0.0, 1.0, m.kind == RT_MAT_GLASS);
          if (m.kind == RT_MAT_PHYSICAL) { clear = m.ph1.w * (1.0 - clamp(m.params.y, 0.0, 1.0)); }
          if (anyHit && clear > 0.0) {
            gVis = gVis * (0.96 * clear);
            if (front) { gVis = gVis * m.color.rgb * I.tint.rgb; }
            if ((m.flags & RT_MATF_ABSORB) != 0u) {
              gThick = gThick + select(t, -t, front);
              gAbs = m.second.rgb;
            }
            continue;
          }
          h.t = t;
          h.tri = i32(gt);
          h.inst = i32(ii);
          h.bu = bu;
          h.bv = bv;
          h.front = select(0u, 1u, front);
          if (anyHit) { return h; }
        }
      }
    }
  }
  return h;
}

fn rtNearest(o: vec3<f32>, d: vec3<f32>, tmax: f32, cull: bool) -> Hit { return rtTrace(o, d, tmax, false, cull); }
/** How much light arrives along the ray: 1 = all, 0 = blocked. One any-hit walk; clear or tinted glass on the way only dims it. */
fn rtShadow(o: vec3<f32>, d: vec3<f32>, tmax: f32) -> vec3<f32> {
  gVis = vec3<f32>(1.0);
  gThick = 0.0;
  gAbs = vec3<f32>(0.0);
  if (rtTrace(o, d, tmax, true, false).tri >= 0) { return vec3<f32>(0.0); }
  // colour that deepens: the thickness of absorbing glass on the way (a ray that ends inside it has met a front and no back)
  var thick = gThick;
  if (thick < 0.0) { thick = thick + select(0.0, tmax, tmax < 1e29); }
  if (lum(gAbs) > 0.0) { return gVis * exp(-gAbs * max(thick, 0.0)); }
  return gVis;
}
`;

export const RT_BACKENDS: Record<RtBackend, string> = { compute: RT_BACKEND_COMPUTE };
/** The backend the kernel is built with. */
export const RT_BACKEND: RtBackend = 'compute';

export const RT_KERNEL = /* wgsl */ `
${RT_WGSL_STRUCTS}
${RT_WGSL_VOL_STRUCTS}
${RT_WGSL_CONSTS}
${RT_WGSL_UNPACK}

const PI: f32 = 3.14159265358979;
const TAU: f32 = 6.28318530717959;
${physWgsl()}
${PH_WRAP_WGSL}

struct U {
  camPos: vec4<f32>,    // xyz, w = 1 perspective / 0 orthographic
  camRight: vec4<f32>,  // xyz, w = tan(fov / 2)
  camUp: vec4<f32>,     // xyz, w = orthographic half height
  camFwd: vec4<f32>,    // xyz, w = brightest light the part of a sample after the first bounce may carry (0 = no limit)
  view: vec4<f32>,      // W / short, H / short, 2 * shiftX, 2 * shiftY
  sunDir: vec4<f32>,    // xyz toward the sun, w = ray offset (epsilon)
  sunCol: vec4<f32>,    // rgb (matte face square to the sun reads base * rgb), w = tan(angular radius)
  skyEven: vec4<f32>,   // rgb even surrounding, w = sky strength
  skyP: vec4<f32>,      // cos(turn), sin(turn), 1 = Sky picture, 1 = sky behind
  sunMir: vec4<f32>,    // x = tan(radius of the sun disc as seen in mirrors: never smaller than a quarter of a degree), yzw = middle of the scene
  ext: vec4<u32>,       // x = Sky table width, y = its height (rows + 1), 0 = no table; z = 1 when fire lights are bound; w = 1 antialiasing (filtered jitter, edge guides)
  tile: vec4<u32>,      // x0, y0, tile width, tile height
  size: vec4<u32>,      // W, H, 0, 0
  pas: vec4<u32>,      // pass number, seed, tlas root, max bounces
}

@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> nodes: array<RtNode>;
@group(0) @binding(2) var<storage, read> tris: array<RtTri>;
@group(0) @binding(3) var<storage, read> attrs: array<RtAttr>;
@group(0) @binding(4) var<storage, read> insts: array<RtInst>;
@group(0) @binding(5) var<storage, read> mats: array<RtMat>;
@group(0) @binding(6) var<storage, read_write> accum: array<vec4<f32>>;
@group(0) @binding(7) var guideND: texture_storage_2d<${RT_GUIDE_NORMAL_DEPTH_FORMAT}, write>;
@group(0) @binding(8) var guideAlb: texture_storage_2d<${RT_GUIDE_ALBEDO_FORMAT}, write>;
@group(0) @binding(9) var skyTex: texture_2d<f32>;
@group(0) @binding(10) var colTex: texture_2d_array<f32>;
@group(0) @binding(11) var<storage, read_write> cover: array<f32>;
@group(0) @binding(12) var skyCdf: texture_2d<f32>;
@group(0) @binding(13) var<storage, read> lights: array<vec4<f32>>;
${LAMP_WGSL}
${SMOKE_LIGHT_WGSL}
@group(0) @binding(14) var<uniform> vv: RtVols;
@group(0) @binding(15) var vtex0: texture_2d<f32>;
@group(0) @binding(16) var vtex1: texture_2d<f32>;
@group(0) @binding(17) var vtex2: texture_2d<f32>;
@group(0) @binding(18) var vtex3: texture_2d<f32>;
@group(0) @binding(19) var vsmp: sampler;

// ------------------------------------------------------------------ random numbers
var<private> rngState: u32;
fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn rand() -> f32 {
  rngState = pcg(rngState);
  return f32(rngState >> 8u) * (1.0 / 16777216.0);
}

// ------------------------------------------------------------------ pictures
fn srgbToLinear(c: vec3<f32>) -> vec3<f32> {
  return select(pow((c + vec3<f32>(0.055)) / 1.055, vec3<f32>(2.4)), c / 12.92, c <= vec3<f32>(0.04045));
}

fn texelLoad(layer: u32, p: vec2<i32>, dims: vec2<i32>, raw: bool) -> vec4<f32> {
  let q = vec2<i32>(((p.x % dims.x) + dims.x) % dims.x, ((p.y % dims.y) + dims.y) % dims.y);
  let c = textureLoad(colTex, q, i32(layer), 0);
  let rgb = select(c.rgb / max(c.a, 0.0001), vec3<f32>(0.0), c.a <= 0.0001);
  return vec4<f32>(select(srgbToLinear(rgb), rgb, raw), c.a);
}

/** Bilinear, repeating, straight alpha, linear rgb. */
fn sampleMap(layer: u32, uv: vec2<f32>, raw: bool) -> vec4<f32> {
  let dims = vec2<i32>(textureDimensions(colTex));
  let p = uv * vec2<f32>(dims) - vec2<f32>(0.5);
  let f = floor(p);
  let fr = p - f;
  let i = vec2<i32>(f);
  let a = texelLoad(layer, i, dims, raw);
  let b = texelLoad(layer, i + vec2<i32>(1, 0), dims, raw);
  let c = texelLoad(layer, i + vec2<i32>(0, 1), dims, raw);
  let d = texelLoad(layer, i + vec2<i32>(1, 1), dims, raw);
  return mix(mix(a, b, fr.x), mix(c, d, fr.x), fr.y);
}

/** The Material's picture scale and offset, the same as raster's matUV. */
fn matUV(m: RtMat, q: vec2<f32>) -> vec2<f32> { return q * m.uv.x + vec2<f32>(0.5) + m.uv.yz; }
fn matTriW(nl: vec3<f32>) -> vec3<f32> {
  let w0 = pow(abs(nl) + vec3<f32>(1e-4), vec3<f32>(4.0));
  return w0 / (w0.x + w0.y + w0.z);
}
/** The part's turn without its size, as raster's rot (columns of the mesh-to-scene matrix, unit length). */
fn partAxis(I: RtInst, k: u32) -> vec3<f32> {
  var c = vec3<f32>(I.w0.x, I.w1.x, I.w2.x);
  if (k == 1u) { c = vec3<f32>(I.w0.y, I.w1.y, I.w2.y); }
  if (k == 2u) { c = vec3<f32>(I.w0.z, I.w1.z, I.w2.z); }
  return c / max(length(c), 1e-12);
}
/** Scene space -> the part's own frame (raster's pl and nl: the part's turn only; the position is measured from the scene's middle). */
fn toLocal(I: RtInst, v: vec3<f32>) -> vec3<f32> { return vec3<f32>(dot(partAxis(I, 0u), v), dot(partAxis(I, 1u), v), dot(partAxis(I, 2u), v)); }
fn fromLocal(I: RtInst, v: vec3<f32>) -> vec3<f32> { return partAxis(I, 0u) * v.x + partAxis(I, 1u) * v.y + partAxis(I, 2u) * v.z; }

// ---- where a Physical material's pictures sit: the same rules as the normal picture (lib/gen-phys-maps.ts)
/** The position a picture is placed by: a Physical material measures from the part's own origin, the others from the scene's middle. */
fn mapPos(I: RtInst, m: RtMat, wp: vec3<f32>) -> vec3<f32> {
  if (m.kind != RT_MAT_PHYSICAL) { return toLocal(I, wp - u.sunMir.yzw); }
  var p = toLocal(I, wp - vec3<f32>(I.w0.w, I.w1.w, I.w2.w));
  if ((u32(m.ph6.w + 0.5) & 1u) == 1u) {
    p = p / max(vec3<f32>(length(vec3<f32>(I.w0.x, I.w1.x, I.w2.x)), length(vec3<f32>(I.w0.y, I.w1.y, I.w2.y)), length(vec3<f32>(I.w0.z, I.w1.z, I.w2.z))), vec3<f32>(1e-6));
  }
  return p;
}
/** Up to three projections: where to read, the weight, and the picture's right and up (part frame). uvs = the model's own layout instead. */
struct PhFaces { a: vec2<f32>, b: vec2<f32>, c: vec2<f32>, w: vec3<f32>, U: mat3x3<f32>, V: mat3x3<f32>, uvs: bool }
fn physWraps(m: RtMat) -> bool { return (u32(m.ph6.w + 0.5) / 2u) % 4u == 3u && m.wrapB.z > 0.5; }
fn physFaces(I: RtInst, m: RtMat, uv: vec2<f32>, pl: vec3<f32>, nl: vec3<f32>) -> PhFaces {
  let code = u32(m.ph6.w + 0.5);
  let place = (code / 2u) % 4u;
  let grain = code / 8u;
  let cs = cos(m.ph6.z);
  let sn = sin(m.ph6.z);
  var F: PhFaces;
  if (place == 1u && (I.flags & RT_INST_HAS_UV) != 0u) {
    let q = 2.0 * uv - vec2<f32>(1.0);
    let ab = vec2<f32>(q.x * cs - q.y * sn, -q.y * cs - q.x * sn);
    F.a = matUV(m, vec2<f32>(ab.x, -ab.y));
    F.w = vec3<f32>(1.0, 0.0, 0.0);
    F.uvs = true;
    return F;
  }
  let X = vec3<f32>(1.0, 0.0, 0.0);
  let Y = vec3<f32>(0.0, 1.0, 0.0);
  let Z = vec3<f32>(0.0, 0.0, 1.0);
  var Ux = Z; var Vx = Y; var Uy = X; var Vy = -Z; var Uz = X; var Vz = Y;
  if (grain == 1u) { Ux = Y; Vx = -Z; Uz = Y; Vz = -X; }
  if (grain == 2u) { Uy = Z; Vy = -X; }
  F.U = mat3x3<f32>(Ux * cs + Vx * sn, Uy * cs + Vy * sn, Uz * cs + Vz * sn);
  F.V = mat3x3<f32>(Vx * cs - Ux * sn, Vy * cs - Uy * sn, Vz * cs - Uz * sn);
  F.a = matUV(m, vec2<f32>(dot(pl, F.U[0]), -dot(pl, F.V[0])));
  F.b = matUV(m, vec2<f32>(dot(pl, F.U[1]), -dot(pl, F.V[1])));
  F.c = matUV(m, vec2<f32>(dot(pl, F.U[2]), -dot(pl, F.V[2])));
  if (place == 2u) {
    F.a = F.c;
    F.U[0] = F.U[2];
    F.V[0] = F.V[2];
    F.w = vec3<f32>(1.0, 0.0, 0.0);
    return F;
  }
  var w = pow(abs(nl) + vec3<f32>(1e-4), vec3<f32>(12.0));
  w = w / (w.x + w.y + w.z);
  w = select(w, vec3<f32>(0.0), w < vec3<f32>(0.004));
  F.w = w / (w.x + w.y + w.z);
  // Wrapped box: the same weights, each side's picture shifted and turned (lib/gen-phys-maps.ts phWrapTap)
  if (physWraps(m)) {
    var size = vec3<f32>(1.0);
    if ((code & 1u) == 0u) { size = vec3<f32>(length(vec3<f32>(I.w0.x, I.w1.x, I.w2.x)), length(vec3<f32>(I.w0.y, I.w1.y, I.w2.y)), length(vec3<f32>(I.w0.z, I.w1.z, I.w2.z))); }
    let A = m.wrapA * size.xzxz;
    let y = m.wrapB.xy * size.y;
    let f = phWrapStretch(A, m.uv.x, m.ph6.z);
    let at = phWornPos(pl, A, y, m.worn);
    for (var i = 0u; i < 3u; i++) {
      let W = phWrapFace(i, nl, A, y);
      var U0 = W.P * f; var a = W.s.x * f;
      var V0 = W.Q; var b = W.s.y;
      if (grain == 1u) {
        U0 = W.Q; a = W.s.y;
        V0 = -W.P * f; b = -W.s.x * f;
      }
      let U = U0 * cs + V0 * sn;
      let V = V0 * cs - U0 * sn;
      let q = matUV(m, vec2<f32>(dot(at, U) + a * cs + b * sn, -(dot(at, V) + b * cs - a * sn)));
      if (i == 0u) { F.a = q; }
      if (i == 1u) { F.b = q; }
      if (i == 2u) { F.c = q; }
      F.U[i] = normalize(U);
      F.V[i] = normalize(V);
    }
  }
  return F;
}
fn physAt(layer: u32, raw: bool, F: PhFaces) -> vec4<f32> {
  var acc = vec4<f32>(0.0);
  for (var i = 0u; i < 3u; i++) {
    if (F.w[i] > 0.0) {
      var uv = F.a;
      if (i == 1u) { uv = F.b; }
      if (i == 2u) { uv = F.c; }
      acc += sampleMap(layer, uv, raw) * F.w[i];
    }
  }
  return acc;
}

/**
 * Where a surface's pictures are read, the way raster reads them (gen-material.ts tri_*): a mesh with UVs through its UVs, a Material
 * with triplanar and no UVs from the three axes, any other from the front. All three go through the Material's scale and offset.
 * pl / nl: position and (viewer-facing) normal in the part's frame. Worked out ONCE per surface and handed to physAt for every picture:
 * graphics compilers copy a function into every place that calls it, and one copy per picture made the kernel take half a minute to build.
 */
fn mapFaces(I: RtInst, m: RtMat, uv: vec2<f32>, pl: vec3<f32>, nl: vec3<f32>) -> PhFaces {
  if (m.kind == RT_MAT_PHYSICAL) { return physFaces(I, m, uv, pl, nl); }
  var F: PhFaces;
  F.w = vec3<f32>(1.0, 0.0, 0.0);
  if ((I.flags & RT_INST_HAS_UV) != 0u) {
    F.a = matUV(m, vec2<f32>(2.0 * uv.x - 1.0, 2.0 * uv.y - 1.0));
    return F;
  }
  F.a = matUV(m, vec2<f32>(pl.x, -pl.y));
  if ((m.flags & RT_MATF_TRIPLANAR) != 0u) {
    F.c = F.a;
    F.a = matUV(m, vec2<f32>(pl.z, -pl.y));
    F.b = matUV(m, vec2<f32>(pl.x, pl.z));
    F.w = matTriW(nl);
  }
  return F;
}

fn skyRadiance(d: vec3<f32>) -> vec3<f32> {
  if (u.skyP.z < 0.5) { return u.skyEven.rgb; }
  let r = vec3<f32>(d.x * u.skyP.x - d.z * u.skyP.y, d.y, d.z * u.skyP.x + d.x * u.skyP.y);
  let uv = vec2<f32>(atan2(r.x, r.z) / TAU + 0.5, 0.5 - asin(clamp(r.y, -1.0, 1.0)) / PI);
  let dims = vec2<i32>(textureDimensions(skyTex));
  let p = uv * vec2<f32>(dims) - vec2<f32>(0.5);
  let f = floor(p);
  let fr = p - f;
  let i = vec2<i32>(f);
  let x0 = ((i.x % dims.x) + dims.x) % dims.x;
  let x1 = (((i.x + 1) % dims.x) + dims.x) % dims.x;
  let y0 = clamp(i.y, 0, dims.y - 1);
  let y1 = clamp(i.y + 1, 0, dims.y - 1);
  let a = textureLoad(skyTex, vec2<i32>(x0, y0), 0).rgb;
  let b = textureLoad(skyTex, vec2<i32>(x1, y0), 0).rgb;
  let c = textureLoad(skyTex, vec2<i32>(x0, y1), 0).rgb;
  let e = textureLoad(skyTex, vec2<i32>(x1, y1), 0).rgb;
  return mix(mix(a, b, fr.x), mix(c, e, fr.x), fr.y) * u.skyEven.w;
}

// ------------------------------------------------------------------ the Sky's bright parts (table made by rt-trace.ts skyTable)
fn tableOn() -> bool { return u.ext.x > 0u && u.skyP.z > 0.5; }
fn cdfAt(x: i32, y: i32) -> f32 { return textureLoad(skyCdf, vec2<i32>(x, y), 0).r; }
/** The direction of a point of the Sky picture (the inverse of skyRadiance's lookup, turn undone). */
fn skyDirOf(uv: vec2<f32>) -> vec3<f32> {
  let lon = (uv.x - 0.5) * TAU;
  let lat = (0.5 - uv.y) * PI;
  let r = vec3<f32>(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
  return vec3<f32>(r.x * u.skyP.x + r.z * u.skyP.y, r.y, r.z * u.skyP.x - r.x * u.skyP.y);
}
/** Chance density (per steradian) with which skySample picks this direction. */
fn skyPdf(d: vec3<f32>) -> f32 {
  let r = vec3<f32>(d.x * u.skyP.x - d.z * u.skyP.y, d.y, d.z * u.skyP.x + d.x * u.skyP.y);
  let uv = vec2<f32>(atan2(r.x, r.z) / TAU + 0.5, 0.5 - asin(clamp(r.y, -1.0, 1.0)) / PI);
  let W = i32(u.ext.x);
  let H = i32(u.ext.y) - 1;
  let x = clamp(i32(uv.x * f32(W)), 0, W - 1);
  let y = clamp(i32(uv.y * f32(H)), 0, H - 1);
  let py = cdfAt(y, H) - select(0.0, cdfAt(y - 1, H), y > 0);
  let px = cdfAt(x, y) - select(0.0, cdfAt(x - 1, y), x > 0);
  let cl = max(sqrt(max(1.0 - r.y * r.y, 0.0)), 1e-3);
  return py * px / (TAU / f32(W) * PI / f32(H) * cl);
}
/** A direction picked in proportion to the Sky's brightness (two binary searches in the table); pdf = its density. */
fn skySample(pdf: ptr<function, f32>) -> vec3<f32> {
  let W = i32(u.ext.x);
  let H = i32(u.ext.y) - 1;
  let u1 = rand();
  let u2 = rand();
  var lo = 0;
  var hi = H - 1;
  for (var i = 0; i < 8; i = i + 1) {
    if (lo >= hi) { break; }
    let mid = (lo + hi) / 2;
    if (cdfAt(mid, H) >= u1) { hi = mid; } else { lo = mid + 1; }
  }
  let y = lo;
  var lx = 0;
  var hx = W - 1;
  for (var i = 0; i < 8; i = i + 1) {
    if (lx >= hx) { break; }
    let mid = (lx + hx) / 2;
    if (cdfAt(mid, y) >= u2) { hx = mid; } else { lx = mid + 1; }
  }
  let uv = vec2<f32>((f32(lx) + rand()) / f32(W), (f32(y) + rand()) / f32(H));
  let d = skyDirOf(uv);
  *pdf = skyPdf(d);
  return d;
}

// ------------------------------------------------------------------ the BVH: the only code that reads nodes and tris
struct Hit { t: f32, tri: i32, inst: i32, bu: f32, bv: f32, front: u32 }

fn safeInv(d: vec3<f32>) -> vec3<f32> {
  return 1.0 / select(d, vec3<f32>(1e-20), abs(d) < vec3<f32>(1e-20));
}

fn slab(lo: vec3<f32>, hi: vec3<f32>, o: vec3<f32>, inv: vec3<f32>, tmax: f32) -> bool {
  let t0 = (lo - o) * inv;
  let t1 = (hi - o) * inv;
  let tn = min(t0, t1);
  let tf = max(t0, t1);
  let a = max(max(tn.x, tn.y), max(tn.z, 0.0));
  let b = min(min(tf.x, tf.y), min(tf.z, tmax));
  return a <= b;
}

/** The places of the colour picture: a file's own colour picture on a Physical material goes by the mesh's UVs as they are. */
fn colorFaces(m: RtMat, uv: vec2<f32>, F: PhFaces) -> PhFaces {
  if (m.kind != RT_MAT_PHYSICAL || (m.flags & RT_MATF_FILE_COLOR) == 0u) { return F; }
  var G = F;
  G.a = uv;
  G.w = vec3<f32>(1.0, 0.0, 0.0);
  return G;
}

/** Alpha of a hit for the cut-out test. */
fn hitAlpha(I: RtInst, m: RtMat, at: RtAttr, tr: RtTri, bu: f32, bv: f32, wp: vec3<f32>) -> f32 {
  let w = 1.0 - bu - bv;
  var a = m.color.a * I.tint.a;
  if ((I.flags & RT_INST_HAS_VERTEX_COLOR) != 0u) {
    a = a * (rtUnpackColor(at.c0.c).a * w + rtUnpackColor(at.c1.c).a * bu + rtUnpackColor(at.c2.c).a * bv);
  }
  if (m.map != RT_NO_MAP) {
    let uv = at.c0.uv * w + at.c1.uv * bu + at.c2.uv * bv;
    let ngm = cross(tr.p1 - tr.p0, tr.p2 - tr.p0);
    let ng = I.m0.xyz * ngm.x + I.m1.xyz * ngm.y + I.m2.xyz * ngm.z;
    a = a * physAt(m.map, false, colorFaces(m, uv, mapFaces(I, m, uv, mapPos(I, m, wp), toLocal(I, ng / max(length(ng), 1e-12))))).a;
  }
  return a;
}

${RT_BACKENDS[RT_BACKEND]}

// ------------------------------------------------------------------ surfaces
struct Surf {
  p: vec3<f32>, n: vec3<f32>, ng: vec3<f32>, base: vec3<f32>, alpha: f32,
  emis: vec3<f32>, rough: f32, metal: f32, f0: vec3<f32>, kind: u32, flags: u32,
  second: vec4<f32>, rim: vec4<f32>, front: bool, cs: f32, mflags: u32,
  ph: Phys, tan: vec3<f32>,
}

fn safeUnit(v: vec3<f32>, fallback: vec3<f32>) -> vec3<f32> {
  let l = length(v);
  if (!(l > 1e-12 && l < 1e30)) { return fallback; }
  let r = v / l;
  if (!(length(r) > 0.5)) { return fallback; }
  return r;
}

fn rtSurface(h: Hit, o: vec3<f32>, d: vec3<f32>) -> Surf {
  let I = insts[u32(h.inst)];
  let tr = tris[u32(h.tri)];
  let at = attrs[u32(h.tri)];
  let m = mats[I.matBase + tr.mat];
  let w = 1.0 - h.bu - h.bv;
  var S: Surf;
  S.p = o + d * h.t;
  S.front = h.front == 1u;
  let uv = at.c0.uv * w + at.c1.uv * h.bu + at.c2.uv * h.bv;
  let ngm = cross(tr.p1 - tr.p0, tr.p2 - tr.p0);
  var nm = ngm;
  if ((I.flags & RT_INST_FLAT) == 0u) {
    nm = rtUnpackNormal(at.c0.n) * w + rtUnpackNormal(at.c1.n) * h.bu + rtUnpackNormal(at.c2.n) * h.bv;
    if (dot(nm, nm) < 1e-8) { nm = ngm; }
  }
  var col = m.color.rgb * I.tint.rgb;
  var alpha = m.color.a * I.tint.a;
  if ((I.flags & RT_INST_HAS_VERTEX_COLOR) != 0u) {
    let vc = rtUnpackColor(at.c0.c) * w + rtUnpackColor(at.c1.c) * h.bu + rtUnpackColor(at.c2.c) * h.bv;
    col = col * vc.rgb;
    alpha = alpha * vc.a;
  }
  // a zero or broken normal must never reach the guides or the filter: the face normal stands in, and for that the way back along the ray
  var gW = safeUnit(I.m0.xyz * ngm.x + I.m1.xyz * ngm.y + I.m2.xyz * ngm.z, -d);
  var nW = safeUnit(I.m0.xyz * nm.x + I.m1.xyz * nm.y + I.m2.xyz * nm.z, gW);
  if (dot(gW, d) > 0.0) { gW = -gW; }
  if (dot(nW, d) > 0.0) { nW = -nW; }
  // the part's own frame, as raster measures it for the pictures
  let pl = mapPos(I, m, S.p);
  let nl = toLocal(I, nW);
  let phys = m.kind == RT_MAT_PHYSICAL;
  var metal = m.params.y;
  var kc = vec3<f32>(0.0);
  var kb = vec3<f32>(0.0);
  let F = mapFaces(I, m, uv, pl, nl);
  if (m.map != RT_NO_MAP) {
    let tc = physAt(m.map, false, colorFaces(m, uv, F));
    col = col * tc.rgb;
    alpha = alpha * tc.a;
  }
  var rough = clamp(m.params.x, 0.0, 1.0);
  var trans = m.ph1.w;
  if (phys) {
    if (m.packA != RT_NO_MAP) {
      let ka = physAt(m.packA, true, F).rgb;
      rough = ka.r;
      metal = ka.g;
      trans = ka.b;
    }
    if (m.packB != RT_NO_MAP) { kb = physAt(m.packB, true, F).rgb; }
    if (m.packC != RT_NO_MAP) { kc = physAt(m.packC, true, F).rgb; }
  }
  if (m.mapRough != RT_NO_MAP) { rough = clamp(select(m.params.x, rough, phys) * lum(physAt(m.mapRough, true, F).rgb) * 2.0, 0.03, 1.0); }
  var emis = m.emission.rgb * m.emission.w;
  if (m.mapEmission != RT_NO_MAP) { emis = emis * physAt(m.mapEmission, false, F).rgb; }
  // the mesh's tangent and bitangent, where it has UVs
  var meshT = vec3<f32>(0.0);
  var meshB = vec3<f32>(0.0);
  if (phys && (I.flags & RT_INST_HAS_UV) != 0u) {
    let e1 = tr.p1 - tr.p0;
    let e2 = tr.p2 - tr.p0;
    let E1 = vec3<f32>(dot(I.w0.xyz, e1), dot(I.w1.xyz, e1), dot(I.w2.xyz, e1));
    let E2 = vec3<f32>(dot(I.w0.xyz, e2), dot(I.w1.xyz, e2), dot(I.w2.xyz, e2));
    let du1 = at.c1.uv - at.c0.uv;
    let du2 = at.c2.uv - at.c0.uv;
    let r1 = cross(E2, nW);
    let r2 = cross(nW, E1);
    let sg = select(-1.0, 1.0, dot(cross(E1, E2), nW) > 0.0);
    let tt = (r1 * du1.x + r2 * du2.x) * sg;
    let bb = -(r1 * du1.y + r2 * du2.y) * sg;
    if (dot(tt, tt) > 1e-20) { meshT = normalize(tt); }
    if (dot(bb, bb) > 1e-20) { meshB = normalize(bb); }
  }
  // a Physical material's baked normal picture (lib/mat-bake.ts), laid on every face the way its other pictures are
  if (phys && m.mapNormal != RT_NO_MAP && m.uv.w != 0.0) {
    var z = 0.0;
    var side = vec3<f32>(0.0);
    for (var i = 0u; i < 3u; i++) {
      if (F.w[i] > 0.0) {
        var at_ = F.a;
        if (i == 1u) { at_ = F.b; }
        if (i == 2u) { at_ = F.c; }
        let tm = sampleMap(m.mapNormal, at_, true).rgb * 2.0 - vec3<f32>(1.0);
        var U = fromLocal(I, F.U[i]);
        var V = fromLocal(I, F.V[i]);
        if (F.uvs) {
          U = meshT * cos(m.ph6.z) + meshB * sin(m.ph6.z);
          V = meshB * cos(m.ph6.z) - meshT * sin(m.ph6.z);
        }
        side += (U * tm.x + V * tm.y) * F.w[i];
        z += tm.z * F.w[i];
      }
    }
    let nn = safeUnit(nW * z + side * m.uv.w, nW);
    if (dot(nn, d) < 0.0) { nW = nn; }
  }
  // normal map (raster's: OpenGL, green up); a result that faces away from the viewer or is not a number keeps the plain normal
  if (!phys && m.mapNormal != RT_NO_MAP && m.uv.w != 0.0) {
    var nn = nW;
    if ((I.flags & RT_INST_HAS_UV) != 0u) {
      let tm = sampleMap(m.mapNormal, matUV(m, vec2<f32>(2.0 * uv.x - 1.0, 2.0 * uv.y - 1.0)), true).rgb * 2.0 - vec3<f32>(1.0);
      let e1 = tr.p1 - tr.p0;
      let e2 = tr.p2 - tr.p0;
      let E1 = vec3<f32>(dot(I.w0.xyz, e1), dot(I.w1.xyz, e1), dot(I.w2.xyz, e1));
      let E2 = vec3<f32>(dot(I.w0.xyz, e2), dot(I.w1.xyz, e2), dot(I.w2.xyz, e2));
      let du1 = at.c1.uv - at.c0.uv;
      let du2 = at.c2.uv - at.c0.uv;
      let r1 = cross(E2, nW);
      let r2 = cross(nW, E1);
      // raster's screen derivatives always run so that dpx x dpy faces the viewer; a triangle's two edges may run the other way round
      let sg = select(-1.0, 1.0, dot(cross(E1, E2), nW) > 0.0);
      let tt = (r1 * du1.x + r2 * du2.x) * sg;
      let bb = -(r1 * du1.y + r2 * du2.y) * sg;
      let T = select(vec3<f32>(0.0), tt / length(tt), length(tt) > 1e-12);
      let B = select(vec3<f32>(0.0), bb / length(bb), length(bb) > 1e-12);
      nn = nW + (T * tm.x + B * tm.y) * m.uv.w;
    } else {
      var pert = vec3<f32>(0.0);
      if ((m.flags & RT_MATF_TRIPLANAR) != 0u) {
        let wt = matTriW(nl);
        let tx = sampleMap(m.mapNormal, matUV(m, vec2<f32>(pl.z, -pl.y)), true).rgb * 2.0 - vec3<f32>(1.0);
        let ty = sampleMap(m.mapNormal, matUV(m, vec2<f32>(pl.x, pl.z)), true).rgb * 2.0 - vec3<f32>(1.0);
        let tz = sampleMap(m.mapNormal, matUV(m, vec2<f32>(pl.x, -pl.y)), true).rgb * 2.0 - vec3<f32>(1.0);
        pert = wt.x * vec3<f32>(0.0, tx.y, tx.x) + wt.y * vec3<f32>(ty.x, 0.0, ty.y) + wt.z * vec3<f32>(tz.x, tz.y, 0.0);
      } else {
        let tz = sampleMap(m.mapNormal, matUV(m, vec2<f32>(pl.x, -pl.y)), true).rgb * 2.0 - vec3<f32>(1.0);
        pert = vec3<f32>(tz.x, tz.y, 0.0);
      }
      nn = fromLocal(I, normalize(nl + pert * m.uv.w));
    }
    nn = safeUnit(nn, nW);
    if (dot(nn, d) < 0.0) { nW = nn; }
  }
  if (phys) {
    S.ph = phUnpack(col, metal, rough, m.ph0, m.ph1, m.ph2, m.ph3, m.ph4, m.ph5, m.ph6);
    S.ph.trans = trans;
    if (m.packB != RT_NO_MAP) { S.ph.coat = kb.r; S.ph.coatRough = kb.g; S.ph.sss = kb.b; }
    if (m.packC != RT_NO_MAP) { S.ph.sheen = kc.r; S.ph.aniso = kc.g; S.ph.spec = kc.b; }
    // the tangent the normal picture takes: the axis the grain runs along, or the mesh's own where the pictures go by its UVs
    let code = u32(m.ph6.w + 0.5);
    var T = partAxis(I, code / 8u);
    if ((I.flags & RT_INST_HAS_UV) != 0u && (code / 2u) % 4u == 1u && dot(meshT, meshT) > 0.5) { T = meshT; }
    if (physWraps(m) && code / 8u != 1u) { T = fromLocal(I, vec3<f32>(nl.y * nl.y - nl.z, 0.0, nl.x)); }
    S.ph.aniso = S.ph.aniso * phHold(nW, T);
    S.tan = T;
  }
  S.n = nW;
  S.ng = gW;
  S.base = col;
  S.alpha = alpha;
  S.emis = emis;
  S.rough = rough;
  S.metal = clamp(metal, 0.0, 1.0);
  S.f0 = mix(vec3<f32>(0.04 * (0.25 + m.params.z)), col, S.metal);
  S.kind = m.kind;
  S.flags = I.flags;
  S.second = m.second;
  S.rim = m.rim;
  S.cs = I.tint.a;
  S.mflags = m.flags;
  return S;
}

// ------------------------------------------------------------------ sampling
fn onb(n: vec3<f32>) -> mat3x3<f32> {
  let s = select(-1.0, 1.0, n.z >= 0.0);
  let a = -1.0 / (s + n.z);
  let b = n.x * n.y * a;
  return mat3x3<f32>(vec3<f32>(1.0 + s * n.x * n.x * a, s * b, -s * n.x), vec3<f32>(b, s + n.y * n.y * a, -n.y), n);
}

fn lum(c: vec3<f32>) -> f32 { return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722)); }

fn sunSample() -> vec3<f32> {
  let c = u.sunDir.xyz;
  let tanR = u.sunCol.w;
  if (tanR <= 0.0) { return c; }
  let m = onb(c);
  let r = sqrt(rand()) * tanR;
  let a = TAU * rand();
  return normalize(c + (m[0] * cos(a) + m[1] * sin(a)) * r);
}

fn schlick(f0: vec3<f32>, c: f32) -> vec3<f32> {
  let k = pow(1.0 - clamp(c, 0.0, 1.0), 5.0);
  return f0 + (vec3<f32>(1.0) - f0) * k;
}

fn smithG1(x: f32, a: f32) -> f32 { return 2.0 * x / (x + sqrt(a * a + (1.0 - a * a) * x * x)); }

fn ggxD(noh: f32, a: f32) -> f32 {
  let d = noh * noh * (a * a - 1.0) + 1.0;
  return a * a / (PI * d * d);
}

fn physFrame(S: Surf) -> PhF { return phFrame(S.n, S.tan, S.ph.angle); }

/** BRDF times pi at the sun: a matte face square to the sun then reads base * sunCol. A physical surface decides per lobe itself. */
fn brdfPi(S: Surf, V: vec3<f32>, L: vec3<f32>, specular: bool) -> vec3<f32> {
  if (S.kind == RT_MAT_PHYSICAL) {
    let F = physFrame(S);
    return phEval(S.ph, phView(F, V), phLocal(F, L), false) * PI;
  }
  if (S.kind != RT_MAT_PBR) { return S.base; }
  let nov = max(dot(S.n, V), 1e-4);
  let nol = max(dot(S.n, L), 1e-4);
  let H = normalize(V + L);
  let F = schlick(S.f0, dot(V, H));
  let diff = S.base * (1.0 - S.metal) * (vec3<f32>(1.0) - F);
  if (!specular) { return diff; }
  let a = max(S.rough * S.rough, 0.002);
  let spec = F * (ggxD(max(dot(S.n, H), 0.0), a) * smithG1(nol, a) * smithG1(nov, a) / (4.0 * nov * nol));
  return diff + spec * PI;
}

/** How likely the way the path leaves a surface picks direction L (matte / soft reflection, or the mix of GGX and cosine of a pbr surface). */
fn bsdfPdf(S: Surf, V: vec3<f32>, L: vec3<f32>, softT: f32) -> f32 {
  if (S.kind == RT_MAT_PHYSICAL) {
    let F = physFrame(S);
    return (1.0 - softT) * phPdf(S.ph, phView(F, V), phLocal(F, L));
  }
  let pd = max(dot(S.n, L), 0.0) / PI;
  if (S.kind != RT_MAT_PBR) { return (1.0 - softT) * pd; }
  let nov = max(dot(S.n, V), 1e-4);
  let Fv = schlick(S.f0, nov);
  let ws = lum(Fv);
  let wd = (1.0 - S.metal) * lum(S.base) * (1.0 - ws);
  var ps = clamp(ws / max(ws + wd, 1e-4), 0.05, 0.95);
  if (S.metal > 0.999) { ps = 1.0; }
  let H = normalize(V + L);
  let a = max(S.rough * S.rough, 0.002);
  let noh = max(dot(S.n, H), 0.0);
  let vh = max(dot(V, H), 1e-4);
  return ps * ggxD(noh, a) * noh / (4.0 * vh) + (1.0 - ps) * pd;
}

/** One light picked at random, the light it sends to a white face at p with normal n (no shadow yet), and the ray to it. */
// c is the light's colour, at how much of it arrives, many what the pick is divided by: fireSample multiplies them.
struct FireS { c: vec3<f32>, dir: vec3<f32>, dist: f32, ok: bool, at: f32, many: f32, lamp: bool }
/** How much a lamp can matter at p: what the pick goes by. Zero only where it cannot light p at all. */
fn lampWeight(k: u32, p: vec3<f32>) -> f32 {
  let b = 1u + k * ${LIGHT_VEC4}u;
  let kind = u32(lights[b + 1u].w);
  if (kind == 0u) {
    let lp = lights[b];
    let d = lp.xyz - p;
    let d2 = dot(d, d);
    let cut = clamp(1.0 - d2 / (lp.w * lp.w), 0.0, 1.0);
    return lum(lights[b + 1u].rgb) * cut * cut / (d2 + lp.w * lp.w * 0.0036);
  }
  let l = lampAt(k);
  // a sun arrives alike everywhere
  if (l.kind == 4u) { return lum(l.col); }
  let to = l.pos - p;
  let d2 = dot(to, to);
  if (d2 > (l.reach + l.size * 1.5) * (l.reach + l.size * 1.5)) { return 0.0; }
  if (l.kind == 3u && dot(-to, l.dir) <= 0.0) { return 0.0; }
  var w = lum(l.col) / max(d2, max(l.size * l.size, 0.0004));
  // outside a spot's cone is picked rarely, not never (the lamp's disc reaches a little past it)
  if (l.kind == 2u) { w = w * (0.03 + lampCone(l, -to * inverseSqrt(max(d2, 1e-8)))); }
  return w;
}
/** A point picked on light k and what it sends to p, without the facing of the surface there. */
fn lightPoint(k: u32, p: vec3<f32>) -> FireS {
  var f: FireS;
  f.ok = false;
  f.c = vec3<f32>(0.0);
  f.dir = vec3<f32>(0.0, 1.0, 0.0);
  f.dist = 0.0;
  f.at = 0.0;
  f.many = 1.0;
  let b = 1u + k * ${LIGHT_VEC4}u;
  let kind = u32(lights[b + 1u].w);
  if (kind == 0u) {
    let lp = lights[b];
    let to = lp.xyz - p;
    let d2 = dot(to, to);
    let cut = clamp(1.0 - d2 / (lp.w * lp.w), 0.0, 1.0);
    if (cut <= 0.0) { return f; }
    let soft = lp.w * 0.06;
    let dist = sqrt(max(d2, 1e-12));
    f.c = lights[b + 1u].rgb;
    f.at = cut * cut / (d2 + soft * soft);
    f.dir = to / dist;
    f.dist = dist;
    f.ok = true;
    return f;
  }
  let l = lampAt(k);
  f.lamp = true;
  if (l.kind == 4u) {
    // a disc of the sun's softness, as sunSample
    let m = onb(-l.dir);
    let r = sqrt(rand()) * (l.size * ${SUN_TAN});
    let a = TAU * rand();
    f.c = l.col;
    f.at = 1.0;
    f.dir = normalize(-l.dir + (m[0] * cos(a) + m[1] * sin(a)) * r);
    f.dist = 1e30;
    f.ok = true;
    return f;
  }
  var q = l.pos;
  var s = max(l.size, 0.02);
  var pad = l.size * 1.2;
  let u1 = rand();
  let u2 = rand();
  if (l.kind == 3u) {
    if (dot(p - l.pos, l.dir) <= 0.0) { return f; }
    q = l.pos + l.right * ((u1 * 2.0 - 1.0) * l.half.x) + cross(l.dir, l.right) * ((u2 * 2.0 - 1.0) * l.half.y);
    s = 0.02;
    pad = 0.01;
  } else if (l.size > 0.0) {
    // the disc the lamp shows to p
    let m = onb(normalize(p - l.pos + vec3<f32>(1e-6)));
    q = l.pos + m * (vec3<f32>(cos(TAU * u2), sin(TAU * u2), 0.0) * (l.size * sqrt(u1)));
  }
  let to = q - p;
  let d2 = dot(to, to);
  let dist = sqrt(max(d2, 1e-12));
  let L = to / dist;
  var emit = lampCone(l, -L);
  if (l.kind == 3u) { emit = max(dot(-L, l.dir), 0.0); }
  let at = lampFall(d2, l.reach, s) * emit;
  if (at <= 0.0) { return f; }
  f.c = l.col;
  f.at = at;
  f.dir = L;
  f.dist = max(dist - pad, 0.0);
  f.ok = true;
  return f;
}
/** A light picked at random: any one alike when there are only fires, else by how much each can matter here. Its light is divided by the chance of the pick. */
fn pickLight(p: vec3<f32>) -> FireS {
  var f: FireS;
  f.ok = false;
  f.c = vec3<f32>(0.0);
  f.dir = vec3<f32>(0.0, 1.0, 0.0);
  f.dist = 0.0;
  if (u.ext.z == 0u) { return f; }
  let cnt = u32(lights[0].x);
  if (cnt == 0u) { return f; }
  var pick = 0u;
  var many = f32(cnt);
  if (u32(lights[0].w) == 0u) {
    pick = min(u32(rand() * f32(cnt)), cnt - 1u);
  } else {
    var total = 0.0;
    for (var k = 0u; k < cnt; k++) { total = total + lampWeight(k, p); }
    if (!(total > 0.0)) { return f; }
    var left = rand() * total;
    var w = 0.0;
    for (var k = 0u; k < cnt; k++) {
      let wk = lampWeight(k, p);
      if (wk <= 0.0) { continue; }
      pick = k;
      w = wk;
      left = left - wk;
      if (left <= 0.0) { break; }
    }
    many = total / w;
  }
  f = lightPoint(pick, p);
  f.many = many;
  return f;
}
fn fireSample(p: vec3<f32>, n: vec3<f32>) -> FireS {
  var f = pickLight(p);
  if (!f.ok) { return f; }
  let ndl = dot(n, f.dir);
  if (ndl <= 0.0) { f.ok = false; return f; }
  f.c = f.c * (f.at * ndl * f.many);
  return f;
}


// ------------------------------------------------------------------ smoke and fire (gas boxes; step 3 brief H)
// Everything here reads vv and the four atlases only. Colours in vv are linear. Random numbers come from rand(), the noise from position and time.
fn vAtlas(i: u32, uv: vec2<f32>) -> vec2<f32> {
  switch (i) {
    case 0u: { return textureSampleLevel(vtex0, vsmp, uv, 0.0).xy; }
    case 1u: { return textureSampleLevel(vtex1, vsmp, uv, 0.0).xy; }
    case 2u: { return textureSampleLevel(vtex2, vsmp, uv, 0.0).xy; }
    default: { return textureSampleLevel(vtex3, vsmp, uv, 0.0).xy; }
  }
}
fn vAtlasSize(i: u32) -> vec2<f32> {
  switch (i) {
    case 0u: { return vec2<f32>(textureDimensions(vtex0)); }
    case 1u: { return vec2<f32>(textureDimensions(vtex1)); }
    case 2u: { return vec2<f32>(textureDimensions(vtex2)); }
    default: { return vec2<f32>(textureDimensions(vtex3)); }
  }
}
fn vTile(i: u32, xy: vec2<f32>, z: f32) -> vec2<f32> {
  let v = vv.vol[i];
  let cols = v.lo.w;
  let ty = floor(z / cols);
  let tx = z - ty * cols;
  return vAtlas(i, (vec2<f32>(tx * v.dims.x, ty * v.dims.y) + xy) / vAtlasSize(i));
}
/** Raster's atlas field: two bilinear reads, clamped to the box. */
fn vRead(i: u32, g: vec3<f32>) -> vec2<f32> {
  let dims = vv.vol[i].dims.xyz;
  let c = clamp(g + vec3<f32>(0.5), vec3<f32>(0.5), dims - vec3<f32>(0.5));
  let zf = c.z - 0.5;
  let z0 = floor(zf);
  let z1 = min(z0 + 1.0, dims.z - 1.0);
  return mix(vTile(i, c.xy, z0), vTile(i, c.xy, z1), zf - z0);
}
fn hash3(p: vec3<i32>) -> f32 {
  var h = u32(p.x) * 374761393u + u32(p.y) * 668265263u + u32(p.z) * 2147483647u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  h = h ^ (h >> 16u);
  return f32(h & 16777215u) / 16777216.0;
}
fn vnoise(p: vec3<f32>) -> f32 {
  let i = vec3<i32>(floor(p));
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  let a = mix(mix(hash3(i), hash3(i + vec3<i32>(1, 0, 0)), s.x), mix(hash3(i + vec3<i32>(0, 1, 0)), hash3(i + vec3<i32>(1, 1, 0)), s.x), s.y);
  let b = mix(mix(hash3(i + vec3<i32>(0, 0, 1)), hash3(i + vec3<i32>(1, 0, 1)), s.x), mix(hash3(i + vec3<i32>(0, 1, 1)), hash3(i + vec3<i32>(1, 1, 1)), s.x), s.y);
  return mix(a, b, s.z);
}
fn fbm(p: vec3<f32>) -> f32 { return vnoise(p) * 0.7 + vnoise(p * 2.07 + vec3<f32>(5.2, 1.3, 7.1)) * 0.3; }

/** Density (x) and temperature (y) of box i at grid point g (cells, cell centres at whole numbers), as raster's march reads them. */
fn volField(i: u32, g: vec3<f32>, detail: bool) -> vec2<f32> {
  let v = vv.vol[i];
  let useD = detail && v.k.z > 0.0;
  var dis = vec3<f32>(0.0);
  if (useD) {
    let np = g * 0.55 + vec3<f32>(0.0, -v.hi.w * 2.4, 0.0);
    dis = (vec3<f32>(vnoise(np), vnoise(np + vec3<f32>(17.0, 3.0, 9.0)), vnoise(np + vec3<f32>(5.0, 31.0, 13.0))) - vec3<f32>(0.5)) * (v.k.z * 2.4);
  }
  let fv = vRead(i, g + dis);
  var dens = fv.x;
  var temp = fv.y;
  if (dens < 0.004 && temp < 0.02) { return vec2<f32>(0.0); }
  let e = min(min(g.x, v.dims.x - 1.0 - g.x), min(min(g.z, v.dims.z - 1.0 - g.z), v.dims.y - 1.0 - g.y));
  let edge = smoothstep(0.0, 7.0, e);
  dens = dens * edge;
  temp = temp * edge;
  if (useD) {
    let nn = fbm(g * 0.9 + vec3<f32>(0.0, -v.hi.w * 1.6, 0.0));
    dens = dens * (0.55 + 0.9 * nn);
    temp = temp * (0.72 + 0.56 * nn);
  }
  return vec2<f32>(dens, temp);
}

fn volFlame(i: u32, x: f32) -> vec3<f32> {
  let v = vv.vol[i];
  var c = mix(v.fA.rgb, v.fB.rgb, smoothstep(0.0, 0.4, x));
  c = mix(c, v.fC.rgb, smoothstep(0.3, 0.75, x));
  c = mix(c, v.fD.rgb, smoothstep(0.7, 1.0, x));
  return c;
}

struct VolC { sigS: f32, sigF: f32, glow: vec3<f32> }
/** What the gas does at one point: smoke thickness, fire thickness, and the light it gives (glow of the flames plus the glow of hot smoke). */
fn volCoef(i: u32, fv: vec2<f32>) -> VolC {
  let v = vv.vol[i];
  let dens = fv.x;
  let temp = fv.y;
  let x = clamp((temp - 0.28) / 1.25, 0.0, 1.0);
  let fire = x * x * (3.0 - 2.0 * x);
  var c: VolC;
  c.sigS = dens * v.smoke.w * (1.0 - 0.7 * fire);
  c.sigF = fire * v.k.y;
  let emit = volFlame(i, x) * (pow(x, 1.4) * v.k.x);
  let hot = volFlame(i, clamp(temp / 1.5, 0.0, 1.0)) * (smoothstep(0.25, 0.8, temp) * 0.5) * (0.5 * clamp(dens, 0.0, 1.0));
  c.glow = emit + hot * c.sigS;
  return c;
}

/** Steps over a stretch of length len in box i: the wanted number (never more than raster's, never under 4). */
fn volSteps(i: u32, len: f32, limit: u32) -> u32 {
  let v = vv.vol[i];
  let cell = (v.hi.xyz - v.lo.xyz) / v.dims.xyz;
  let cmin = min(cell.x, min(cell.y, cell.z));
  let want = min(ceil(len / (cmin * 0.75)), f32(limit));
  return u32(max(4.0, want));
}
/** Where the ray is inside box i: x = entry (never before the origin), y = exit (never past tmax); y <= x means it misses. */
fn volBox(i: u32, o: vec3<f32>, inv: vec3<f32>, tmax: f32) -> vec2<f32> {
  let v = vv.vol[i];
  let a = (v.lo.xyz - o) * inv;
  let b = (v.hi.xyz - o) * inv;
  let tn = max(max(min(a.x, b.x), min(a.y, b.y)), min(a.z, b.z));
  let tf = min(min(max(a.x, b.x), max(a.y, b.y)), max(a.z, b.z));
  return vec2<f32>(max(tn, 0.0), min(tf, tmax));
}

/** How much light gets through all boxes along the ray: exp(-thickness), no noise detail, the fewer shadow steps. */
fn volThrough(o: vec3<f32>, d: vec3<f32>, tmax: f32) -> f32 {
  let inv = safeInv(d);
  let jit = rand();
  var sum = 0.0;
  let cnt = min(vv.head.x, 4u);
  for (var i = 0u; i < cnt; i = i + 1u) {
    let s = volBox(i, o, inv, tmax);
    if (!(s.y > s.x)) { continue; }
    let len = s.y - s.x;
    let n = volSteps(i, len, vv.head.z);
    let ds = len / f32(n);
    let v = vv.vol[i];
    let cell = (v.hi.xyz - v.lo.xyz) / v.dims.xyz;
    for (var k = 0u; k < n; k = k + 1u) {
      let t = s.x + (f32(k) + jit) * ds;
      let g = (o + d * t - v.lo.xyz) / cell - vec3<f32>(0.5);
      let c = volCoef(i, volField(i, g, false));
      sum = sum + (c.sigS + c.sigF) * ds;
    }
    if (sum > 12.0) { break; }
  }
  return exp(-sum);
}

/** The light that reaches the ray's far end: rtShadow, times the gas in between (only when there is gas). */
fn lightTo(o: vec3<f32>, d: vec3<f32>, tmax: f32) -> vec3<f32> {
  let sh = rtShadow(o, d, tmax);
  if (vv.head.x == 0u || !(sh.x > 0.0 || sh.y > 0.0 || sh.z > 0.0)) { return sh; }
  return sh * volThrough(o, d, tmax);
}

struct VolHit { glow: vec3<f32>, tr: f32, t: f32, w: vec3<f32>, met: bool, box: u32 }

/**
 * Walk the boxes a segment crosses (nearest entry first; boxes that overlap are walked one after the other). The glow of the whole segment is added
 * up (when wanted); one random depth picks where the path meets the smoke: there t, the share of light the scatter keeps (w) and the box are recorded.
 */
fn volWalk(o: vec3<f32>, d: vec3<f32>, tmax: f32, firstSeg: bool, wantGlow: bool) -> VolHit {
  var r: VolHit;
  r.glow = vec3<f32>(0.0);
  r.tr = 1.0;
  r.t = 0.0;
  r.w = vec3<f32>(0.0);
  r.met = false;
  r.box = 0u;
  let inv = safeInv(d);
  var ts: array<f32, 4>;
  var te: array<f32, 4>;
  var id: array<u32, 4>;
  var m = 0u;
  let cnt = min(vv.head.x, 4u);
  for (var i = 0u; i < cnt; i = i + 1u) {
    let s = volBox(i, o, inv, tmax);
    if (!(s.y > s.x)) { continue; }
    var j = m;
    while (j > 0u && ts[j - 1u] > s.x) {
      ts[j] = ts[j - 1u];
      te[j] = te[j - 1u];
      id[j] = id[j - 1u];
      j = j - 1u;
    }
    ts[j] = s.x;
    te[j] = s.y;
    id[j] = i;
    m = m + 1u;
  }
  if (m == 0u) { return r; }
  let pick = -log(1.0 - rand());
  let jit = rand();
  var acc = 0.0;
  for (var q = 0u; q < m; q = q + 1u) {
    let i = id[q];
    let v = vv.vol[i];
    let len = te[q] - ts[q];
    let n = volSteps(i, len, select(vv.head.y, u32(v.dims.w), firstSeg));
    let ds = len / f32(n);
    let cell = (v.hi.xyz - v.lo.xyz) / v.dims.xyz;
    for (var k = 0u; k < n; k = k + 1u) {
      let t = ts[q] + (f32(k) + jit) * ds;
      let g = (o + d * t - v.lo.xyz) / cell - vec3<f32>(0.5);
      let c = volCoef(i, volField(i, g, true));
      let sig = c.sigS + c.sigF;
      if (sig < 1e-4 && dot(c.glow, c.glow) < 1e-6) { continue; }
      if (wantGlow) { r.glow = r.glow + r.tr * c.glow * select(ds, (1.0 - exp(-sig * ds)) / sig, sig > 1e-5); }
      if (!r.met && sig > 1e-6 && acc + sig * ds >= pick) {
        r.met = true;
        r.t = ts[q] + (f32(k) + (pick - acc) / (sig * ds)) * ds;
        r.w = v.smoke.rgb * (c.sigS / sig);
        r.box = i;
      }
      acc = acc + sig * ds;
      r.tr = r.tr * exp(-sig * ds);
      if (r.tr < 0.01 || (r.met && !wantGlow)) { return r; }
    }
  }
  return r;
}

/** The sparks nearer than tmax along the camera ray, as raster adds them (not dimmed by gas: the caller multiplies by the walk's tr). */
fn volSparks(o: vec3<f32>, d: vec3<f32>, tmax: f32) -> vec3<f32> {
  var acc = vec3<f32>(0.0);
  let n = min(vv.head.w, ${RT_MAX_SPARKS}u);
  for (var s = 0u; s < n; s = s + 1u) {
    let sp = vv.sparks[s * 2u];
    let sq = vv.sparks[s * 2u + 1u];
    let rel = sp.xyz - o;
    let tt = dot(rel, d);
    if (tt <= 0.0 || tt >= tmax) { continue; }
    let perp = length(rel - d * tt);
    let rr = max(sp.w, 1e-6);
    let fall = exp(-(perp * perp) / (rr * rr));
    acc = acc + volFlame(min(u32(sq.z), 3u), clamp(sq.x, 0.0, 1.0)) * (sq.y * fall * 2.5);
  }
  return acc;
}

/** fireSample without the face: the light one picked light sends to a point in smoke (no shadow yet). */
fn fireSampleVol(p: vec3<f32>) -> FireS {
  var f = pickLight(p);
  f.c = f.c * (f.at * f.many);
  return f;
}

// ------------------------------------------------------------------ camera
struct Ray { o: vec3<f32>, d: vec3<f32> }

fn cameraRay(pixel: vec2<f32>) -> Ray {
  let W = f32(u.size.x);
  let H = f32(u.size.y);
  let nx = pixel.x / W * 2.0 - 1.0;
  let ny = 1.0 - pixel.y / H * 2.0;
  let sx = nx * u.view.x - u.view.z;
  let sy = ny * u.view.y - u.view.w;
  var r: Ray;
  if (u.camPos.w > 0.5) {
    r.o = u.camPos.xyz;
    r.d = normalize(u.camFwd.xyz + u.camRight.xyz * (sx * u.camRight.w) + u.camUp.xyz * (sy * u.camRight.w));
  } else {
    r.o = u.camPos.xyz + u.camRight.xyz * (sx * u.camUp.w) + u.camUp.xyz * (sy * u.camUp.w);
    r.d = u.camFwd.xyz;
  }
  return r;
}

/** Where the fraction x (0..1) of a Blackman-Harris window of width 1 lies, -0.5..0.5 (lib/scene-aa.ts has the same). */
fn blackmanHarrisAt(x: f32) -> f32 {
  var lo = 0.0;
  var hi = 1.0;
  for (var i = 0; i < 12; i++) {
    let m = (lo + hi) * 0.5;
    let c = m - (0.48829 * sin(TAU * m) / TAU - 0.14128 * sin(2.0 * TAU * m) / (2.0 * TAU) + 0.01168 * sin(3.0 * TAU * m) / (3.0 * TAU)) / 0.35875;
    if (c < x) { lo = m; } else { hi = m; }
  }
  return (lo + hi) * 0.5 - 0.5;
}

// ------------------------------------------------------------------ one path
/** A shadow ray waiting to be answered: where from, how far, which way, where its light goes (0 first segment, 1 later, 2 a catcher's lit share, 3 a fire on a catcher), and what it carries without the shadow. */
struct ShQ { o: vec3<f32>, tmax: f32, d: vec3<f32>, kind: u32, w: vec3<f32>, full: f32 }
struct PathOut { L: vec3<f32>, covered: bool, cover: f32 }

/**
 * One light path. The light of the first hit (bounce 0: a glowing surface, the sun on it, the Sky seen directly) is kept apart from
 * everything after the first bounce; only the later part is limited to u.camFwd.w, so a sun disc in a mirror cannot make a bright speck.
 * covered = the first segment ended on a surface (or on the Sky when Sky behind is on): the coverage of this pixel's sample.
 */
fn pathTrace(o0: vec3<f32>, d0: vec3<f32>) -> PathOut {
  var o = o0;
  var d = d0;
  var tp = vec3<f32>(1.0);
  var Lf = vec3<f32>(0.0);
  var Lr = vec3<f32>(0.0);
  var covered = false;
  var bounce = 0u;
  var glassN = 0u;
  var inAbs = vec3<f32>(0.0); // absorption per unit of the coloured glass (liquid) the path is inside, 0 outside
  var lastSpec = false;
  var lastPdf = 0.0; // chance density of the direction the path was last sent in, when the Sky's table could also have picked it (0 = it counts fully)
  var catchKeep = 1.0; // product of what the catchers let through
  var caught = false;
  var fireCov = 0.0;
  var volN = 0u; // scatters inside smoke so far
  var volCov = 0.0; // coverage of the first segment from the glow of gas it crossed
  // Shadow rays are queued and answered at the top of the next turn, by ONE call of lightTo: graphics compilers copy a function into every place
  // that calls it, and ten copies of the tree walk made this kernel too slow to compile (the card was reset while it waited).
  var sq: array<ShQ, 3>;
  var qn = 0u;
  var cPend = false; // a catcher is waiting for its shadow rays: its darkening is applied after them
  var cLit0 = 0.0;
  var cLit1 = 0.0;
  var cCs = 0.0;
  var fin = false;
  let tabOn = tableOn();
  let maxB = u.pas.w;
  let eps = u.sunDir.w;
  let sunOn = lum(u.sunCol.rgb) > 0.0;
  let tanM = u.sunMir.x;
  for (var iter = 0u; iter <= RT_MAX_BOUNCES + RT_MAX_GLASS + RT_MAX_VOL_SCATTER + 16u; iter = iter + 1u) {
    for (var qk = 0u; qk < qn; qk = qk + 1u) {
      let e = sq[qk];
      var sh = lightTo(e.o, e.d, e.tmax);
      // a lamp on smoke: what arrives gets the soft limit of the normal picture, so strong light keeps the lamp's colour
      // (and the light it sends on inside the smoke is dimmed alike: else the many small extras would still burn out to white)
      if (e.full > 0.0) {
        let m = e.full * max(sh.r, max(sh.g, sh.b));
        let k = select(1.0, keepHue(vec3<f32>(m)).x / max(m, 1e-6), m > 0.0);
        sh = sh * k;
        tp = tp * k;
      }
      if (e.kind == 0u) { Lf = Lf + e.w * sh; }
      else if (e.kind == 1u) { Lr = Lr + e.w * sh; }
      else if (e.kind == 2u) { cLit1 = cLit1 + e.w.x * lum(sh); }
      else {
        let fl = e.w * sh;
        Lf = Lf + tp * fl;
        fireCov = max(fireCov, min(1.0, lum(fl)));
      }
    }
    qn = 0u;
    if (cPend) {
      var dark = 0.0;
      if (cLit0 > 1e-4) { dark = clamp(1.0 - cLit1 / cLit0, 0.0, 1.0) * cCs; }
      tp = tp * (1.0 - dark);
      catchKeep = catchKeep * (1.0 - dark);
      cPend = false;
      cLit1 = 0.0;
    }
    if (fin || iter == RT_MAX_BOUNCES + RT_MAX_GLASS + RT_MAX_VOL_SCATTER + 16u) { break; }
    // the first thing the camera sees: nothing scattered and no glass crossed yet
    let firstSeg = bounce == 0u && glassN == 0u && volN == 0u;
    let h = rtNearest(o, d, 1e30, firstSeg);
    // inside coloured glass: the light dims with the way it travels there, before anything else is added
    if (h.tri >= 0 && (inAbs.x > 0.0 || inAbs.y > 0.0 || inAbs.z > 0.0)) { tp = tp * exp(-inAbs * h.t); }
    if (vv.head.x > 0u) {
      // gas on the way to the surface (or to nowhere): its glow, the sparks, and whether the path meets the smoke before the surface
      let segEnd = select(1e30, h.t, h.tri >= 0);
      let glowOn = firstSeg || lastSpec;
      let vh = volWalk(o, d, segEnd, firstSeg, glowOn);
      if (glowOn) {
        let g = tp * vh.glow;
        if (firstSeg) { Lf = Lf + g; volCov = max(volCov, min(1.0, lum(g))); } else { Lr = Lr + g; }
      }
      if (firstSeg && vv.head.w > 0u) {
        let sk = tp * volSparks(o, d, segEnd) * vh.tr;
        Lf = Lf + sk;
        volCov = max(volCov, min(1.0, lum(sk)));
      }
      if (vh.met) {
        if (firstSeg) { covered = true; }
        tp = tp * vh.w;
        if (!(tp.x > 0.0 || tp.y > 0.0 || tp.z > 0.0)) { fin = true; continue; }
        volN = volN + 1u;
        if (volN > RT_MAX_VOL_SCATTER) { fin = true; continue; }
        let P = o + d * vh.t;
        let lg = vv.vol[vh.box].k.w;
        if (sunOn) {
          let Ls = sunSample();
          sq[qn] = ShQ(P, 1e30, Ls, select(1u, 0u, firstSeg), tp * u.sunCol.rgb * (lg * smokePhase(dot(d, Ls))), 0.0);
          qn = qn + 1u;
        }
        if (tabOn) {
          var pdfS = 0.0;
          let Lk = skySample(&pdfS);
          if (pdfS > 0.0) {
            sq[qn] = ShQ(P, 1e30, Lk, select(1u, 0u, firstSeg), tp * skyRadiance(Lk) * ((1.0 / (4.0 * PI)) / (pdfS + 1.0 / (4.0 * PI))), 0.0);
            qn = qn + 1u;
          }
        }
        let fv = fireSampleVol(P);
        if (fv.ok) {
          var lit = fv.c * lg;
          if (fv.lamp) { lit = lit * smokePhase(dot(d, fv.dir)); }
          // how bright the lamp makes the smoke in its strongest channel; a coloured lamp counts for up to half more, for it has a colour to lose
          let on = vh.w * lit;
          let top = max(on.r, max(on.g, on.b));
          let full = select(0.0, min(1.5 * top, 2.0 * top - min(on.r, min(on.g, on.b))), fv.lamp);
          sq[qn] = ShQ(P, fv.dist, fv.dir, select(1u, 0u, firstSeg), tp * lit, full);
          qn = qn + 1u;
        }
        // on in a random direction, all directions alike
        let zz = 1.0 - 2.0 * rand();
        let ph = TAU * rand();
        let rr = sqrt(max(1.0 - zz * zz, 0.0));
        d = vec3<f32>(rr * cos(ph), rr * sin(ph), zz);
        lastSpec = false;
        lastPdf = 1.0 / (4.0 * PI);
        o = P;
        continue;
      }
    }
    if (h.tri < 0) {
      if (firstSeg) {
        if (u.skyP.w > 0.5) { Lf = Lf + tp * skyRadiance(d); covered = true; }
      } else {
        var wsky = 1.0;
        if (tabOn && lastPdf > 0.0) { wsky = lastPdf / (lastPdf + skyPdf(d)); }
        Lr = Lr + tp * skyRadiance(d) * wsky;
        if (lastSpec && sunOn && tanM > 0.0) {
          let cosR = 1.0 / sqrt(1.0 + tanM * tanM);
          if (dot(d, u.sunDir.xyz) >= cosR) { Lr = Lr + tp * (PI * u.sunCol.rgb / (TAU * (1.0 - cosR))); }
        }
      }
      fin = true; continue;
    }
    var S = rtSurface(h, o, d);
    if ((S.flags & RT_INST_CATCHER) != 0u) {
      // a catcher is not drawn itself: it shows the shadow on it (the sun and the Sky's light it blocks) and the light of the fires; the ray goes on
      var lit0 = 0.0;
      if (sunOn) {
        let Ls = sunSample();
        let nl = dot(S.n, Ls);
        if (nl > 0.0 && dot(S.ng, Ls) > 0.0) {
          let sl = lum(u.sunCol.rgb) * nl;
          lit0 = lit0 + sl;
          sq[qn] = ShQ(S.p + S.ng * eps, 1e30, Ls, 2u, vec3<f32>(sl), 0.0);
          qn = qn + 1u;
        }
      }
      let rc = sqrt(rand());
      let ra = TAU * rand();
      let kd = onb(S.n) * vec3<f32>(rc * cos(ra), rc * sin(ra), sqrt(max(1.0 - rc * rc, 0.0)));
      let sk = lum(skyRadiance(kd));
      lit0 = lit0 + sk;
      if (dot(S.ng, kd) > 0.0) {
        sq[qn] = ShQ(S.p + S.ng * eps, 1e30, kd, 2u, vec3<f32>(sk), 0.0);
        qn = qn + 1u;
      }
      let fs = fireSample(S.p, S.n);
      if (fs.ok && dot(S.ng, fs.dir) > 0.0) {
        sq[qn] = ShQ(S.p + S.ng * eps, fs.dist, fs.dir, 3u, fs.c, 0.0);
        qn = qn + 1u;
      }
      cPend = true;
      cLit0 = lit0;
      cLit1 = 0.0;
      cCs = clamp(S.cs, 0.0, 1.0);
      caught = true;
      o = S.p;
      continue;
    }
    if (S.alpha < 1.0 && S.kind != RT_MAT_GLASS && rand() > S.alpha) { o = S.p; continue; }
    let first = firstSeg;
    if (bounce == 0u && glassN == 0u) { covered = true; }
    let em = tp * S.emis;
    if (first) { Lf = Lf + em; } else { Lr = Lr + em; }
    if ((S.flags & RT_INST_UNLIT) != 0u) {
      if (first) { Lf = Lf + tp * S.base; } else { Lr = Lr + tp * S.base; }
      fin = true; continue;
    }
    if (S.kind == RT_MAT_EMISSIVE) { fin = true; continue; }
    let V = -d;
    // a transmissive physical surface is, with the chance of its transmission, a pane of glass for this path (with its coat on top),
    // else a solid surface whose metal share is scaled so that the two together are the material
    var coatOn = 0.0;
    var coatTint = vec3<f32>(1.0);
    if (S.kind == RT_MAT_PHYSICAL && S.ph.trans > 0.0) {
      let pg = S.ph.trans * (1.0 - S.ph.metal);
      if (!S.front || rand() < pg) {
        S.kind = RT_MAT_GLASS;
        if (S.ph.coat > 0.0) {
          coatOn = S.ph.coat * phFc(S.ph, abs(dot(S.n, V)));
          coatTint = mix(vec3<f32>(1.0), S.ph.coatTint, S.ph.coat);
        }
      } else {
        S.ph.metal = clamp(S.ph.metal / max(1.0 - pg, 1e-4), 0.0, 1.0);
        S.ph.trans = 0.0;
      }
    }
    // rim light: only on the first thing the camera sees, and it lights nothing else
    if (first && lum(S.rim.rgb) > 0.0) { Lf = Lf + S.rim.rgb * pow(1.0 - clamp(dot(S.n, V), 0.0, 1.0), S.rim.w); }
    // soft: this share of the light goes through (0 = plain matte, no random number used). A physical surface with subsurface does
    // the same for now (a random walk inside comes later: only this share and the through branch below need replacing)
    var softT = select(0.0, 0.5 * clamp(S.second.w, 0.0, 1.0), S.kind == RT_MAT_SOFT);
    var shine = S.second.rgb;
    if (S.kind == RT_MAT_PHYSICAL && S.ph.sss > 0.0) {
      softT = 0.5 * S.ph.sss * (1.0 - S.ph.metal);
      shine = S.base * S.ph.sssRadius;
    }
    // how the surface answers the queued lights: worked out after all three, in one place (0 = already in the queue's numbers, 1 = matte part, 2 = with highlight)
    var answer = vec3<u32>(0u);
    // the sun, sampled as a disc (its real size: this is the shadow)
    if (sunOn && S.kind != RT_MAT_GLASS) {
      let Ls = sunSample();
      let nol = dot(S.n, Ls);
      if (nol > 0.0 && dot(S.ng, Ls) > 0.0) {
        let specNee = S.kind == RT_MAT_PBR && S.rough > 0.1;
        sq[qn] = ShQ(S.p + S.ng * eps, 1e30, Ls, select(1u, 0u, first), tp * u.sunCol.rgb * nol, 0.0);
        answer[qn] = select(1u, 2u, specNee);
        qn = qn + 1u;
      } else if (softT > 0.0 && nol < 0.0 && dot(S.ng, Ls) < 0.0) {
        // the sun behind a soft thing: its light shines through, tinted
        sq[qn] = ShQ(S.p - S.ng * eps, 1e30, Ls, select(1u, 0u, first), tp * softT * shine * u.sunCol.rgb * (-nol), 0.0);
        qn = qn + 1u;
      }
    }
    // the Sky's bright parts: one ray along a direction picked from the table, weighted against the way the surface itself sends light (not for mirrors and glass)
    if (tabOn && S.kind != RT_MAT_GLASS && !(S.kind == RT_MAT_PBR && S.rough <= 0.1)) {
      var pdfS = 0.0;
      let Lk = skySample(&pdfS);
      let nok = dot(S.n, Lk);
      if (pdfS > 0.0 && nok > 0.0 && dot(S.ng, Lk) > 0.0) {
        sq[qn] = ShQ(S.p + S.ng * eps, 1e30, Lk, select(1u, 0u, first), tp * skyRadiance(Lk) * nok / (PI * (pdfS + bsdfPdf(S, V, Lk, softT))), 0.0);
        answer[qn] = select(1u, 2u, S.kind == RT_MAT_PBR);
        qn = qn + 1u;
      }
    }
    // fire lights: one picked at random, times how many there are
    if (S.kind != RT_MAT_GLASS) {
      let fs = fireSample(S.p, S.n);
      if (fs.ok && dot(S.ng, fs.dir) > 0.0) {
        sq[qn] = ShQ(S.p + S.ng * eps, fs.dist, fs.dir, select(1u, 0u, first), tp * fs.c, 0.0);
        answer[qn] = select(1u, 2u, S.kind == RT_MAT_PBR && S.rough > 0.1);
        qn = qn + 1u;
      }
    }
    for (var qk = 0u; qk < qn; qk = qk + 1u) {
      if (answer[qk] > 0u) { sq[qk].w = sq[qk].w * brdfPi(S, V, sq[qk].d, answer[qk] == 2u); }
    }
    if (S.kind == RT_MAT_GLASS) {
      // glass does not use up a bounce; the path stops after RT_MAX_GLASS of them
      glassN = glassN + 1u;
      if (glassN > RT_MAX_GLASS) { fin = true; continue; }
    } else if (bounce >= maxB) { fin = true; continue; }
    // where the light goes next
    var nd = d;
    if (S.kind == RT_MAT_GLASS) {
      let ior = max(S.second.w, 1.0);
      var Nh = S.n;
      if (S.rough > 0.05) {
        // a rough glass bends and reflects about a random micro-facet, sampled as pbr does
        let a = max(S.rough * S.rough, 0.002);
        let u1 = rand();
        let u2 = rand();
        let ct = sqrt((1.0 - u1) / (1.0 + (a * a - 1.0) * u1));
        let st = sqrt(max(1.0 - ct * ct, 0.0));
        let Hh = onb(S.n) * vec3<f32>(st * cos(TAU * u2), st * sin(TAU * u2), ct);
        if (dot(V, Hh) > 0.0) { Nh = Hh; }
      }
      let entering = S.front;
      let eta = select(ior, 1.0 / ior, entering);
      let cosi = clamp(dot(Nh, V), 0.0, 1.0);
      let sint2 = eta * eta * (1.0 - cosi * cosi);
      var F = 0.0;
      if (ior > 1.0001) {
        if (sint2 >= 1.0) { F = 1.0; } else {
          let f0 = pow((ior - 1.0) / (ior + 1.0), 2.0);
          F = f0 + (1.0 - f0) * pow(1.0 - select(sqrt(1.0 - sint2), cosi, entering), 5.0);
        }
      }
      var nd_mirror = false;
      if (coatOn > 0.0 && entering && rand() < coatOn) {
        nd = reflect(d, S.n);
        nd_mirror = true;
      } else if (rand() < F) {
        nd = reflect(d, Nh);
        nd_mirror = true;
      } else {
        nd = select(d, refract(d, Nh, eta), ior > 1.0001);
        if (entering) { tp = tp * S.base * coatTint; }
        if ((S.mflags & RT_MATF_ABSORB) != 0u) { inAbs = select(vec3<f32>(0.0), S.second.rgb, entering); }
        // light through glass is counted once: lastSpec and lastPdf stay as the last matte / mirror thing set them
      }
      if (nd_mirror) { lastSpec = true; lastPdf = 0.0; }
    } else if (S.kind == RT_MAT_PHYSICAL) {
      var through = false;
      if (softT > 0.0) { through = rand() < softT; }
      if (through) {
        let m = onb(-S.n);
        let r = sqrt(rand());
        let a2 = TAU * rand();
        nd = m * vec3<f32>(r * cos(a2), r * sin(a2), sqrt(max(1.0 - r * r, 0.0)));
        tp = tp * shine;
        lastSpec = false;
        lastPdf = 0.0;
      } else {
        let F = physFrame(S);
        let v = phView(F, V);
        let r1 = rand();
        let r2 = rand();
        let r3 = rand();
        let s = phSample(S.ph, v, r1, r2, r3);
        let pdf = phPdf(S.ph, v, s.l);
        if (!(s.l.z > 0.0) || !(pdf > 0.0)) { fin = true; continue; }
        tp = tp * phEval(S.ph, v, s.l, true) * (s.l.z / pdf);
        nd = phWorld(F, s.l);
        // as for pbr: what a sharp lobe sends on finds the sun and the Sky itself, what a rough one does was sampled toward them above
        lastSpec = s.sharp;
        lastPdf = select((1.0 - softT) * pdf, 0.0, s.sharp);
      }
    } else if (S.kind == RT_MAT_PBR) {
      let nov = max(dot(S.n, V), 1e-4);
      let Fv = schlick(S.f0, nov);
      let ws = lum(Fv);
      let wd = (1.0 - S.metal) * lum(S.base) * (1.0 - ws);
      var ps = clamp(ws / max(ws + wd, 1e-4), 0.05, 0.95);
      if (S.metal > 0.999) { ps = 1.0; }
      let m = onb(S.n);
      if (rand() < ps) {
        let a = max(S.rough * S.rough, 0.002);
        let u1 = rand();
        let u2 = rand();
        let ct = sqrt((1.0 - u1) / (1.0 + (a * a - 1.0) * u1));
        let st = sqrt(max(1.0 - ct * ct, 0.0));
        let Hh = m * vec3<f32>(st * cos(TAU * u2), st * sin(TAU * u2), ct);
        let vh = dot(V, Hh);
        nd = 2.0 * vh * Hh - V;
        let nol = dot(S.n, nd);
        if (nol <= 0.0 || vh <= 0.0) { fin = true; continue; }
        let F = schlick(S.f0, vh);
        tp = tp * F * (smithG1(nol, a) * smithG1(nov, a) * vh / (nov * ct)) / ps;
        // the opposite of the "specNee" test above: the sun is counted once, by one of the two
        lastSpec = S.rough <= 0.1;
      } else {
        let r = sqrt(rand());
        let a2 = TAU * rand();
        nd = m * vec3<f32>(r * cos(a2), r * sin(a2), sqrt(max(1.0 - r * r, 0.0)));
        tp = tp * S.base * (1.0 - S.metal) * (vec3<f32>(1.0) - Fv) / (1.0 - ps);
        lastSpec = false;
      }
      lastPdf = select(bsdfPdf(S, V, nd, 0.0), 0.0, S.rough <= 0.1);
    } else {
      var through = false;
      if (softT > 0.0) { through = rand() < softT; }
      let m = onb(select(S.n, -S.n, through));
      let r = sqrt(rand());
      let a2 = TAU * rand();
      nd = m * vec3<f32>(r * cos(a2), r * sin(a2), sqrt(max(1.0 - r * r, 0.0)));
      tp = tp * select(S.base, S.second.rgb, through);
      lastSpec = false;
      lastPdf = select((1.0 - softT) * max(dot(S.n, nd), 0.0) / PI, 0.0, through);
    }
    if (S.kind != RT_MAT_GLASS) { bounce = bounce + 1u; }
    o = S.p + S.ng * (eps * select(-1.0, 1.0, dot(nd, S.ng) > 0.0));
    d = nd;
  }
  let cl = u.camFwd.w;
  let lr = lum(Lr);
  if (cl > 0.0 && lr > cl) { Lr = Lr * (cl / lr); }
  var out: PathOut;
  out.L = Lf + Lr;
  out.covered = covered;
  out.cover = select(0.0, 1.0, covered);
  if (!covered && caught) { out.cover = max(1.0 - catchKeep, min(1.0, fireCov)); }
  if (!covered) { out.cover = max(out.cover, volCov); }
  return out;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= u.tile.z || gid.y >= u.tile.w) { return; }
  let px = vec2<u32>(gid.x + u.tile.x, gid.y + u.tile.y);
  if (px.x >= u.size.x || px.y >= u.size.y) { return; }
  let passNo = u.pas.x;
  if (passNo == 0u) {
    // guides: the first hit at the pixel centre (not jittered, so they can be checked against a CPU trace)
    // One loop with ONE walk of the tree and ONE surface in it (each place that calls them is another copy for the compiler, see pathTrace):
    // first the centre, then on through smooth glass, then the four corners of the antialiased depth.
    let r0 = cameraRay(vec2<f32>(px) + vec2<f32>(0.5));
    var nd = vec4<f32>(0.0);
    var al = vec4<f32>(0.0);
    var ray = r0;
    var tint = vec3<f32>(1.0);
    var S0: Surf;
    var centre = 1e30; // depth of the first hit at the centre
    var near = 1e30;
    var glass = 0u;    // smooth glass crossed so far
    var corner = 0u;   // 0 = still at the centre, 1..4 = that corner
    loop {
      let h0 = rtNearest(ray.o, ray.d, 1e30, corner > 0u || glass == 0u);
      if (corner > 0u) {
        if (h0.tri >= 0) { near = min(near, h0.t); }
      } else {
        // the denoiser is steered by what is SEEN: behind smooth glass (a watch crystal, a window) that is the surface seen through it,
        // or its details are smeared into each other; the depth stays the first hit's (the depth picture has the glass in it)
        if (h0.tri >= 0) {
          if (glass == 0u) { centre = h0.t; near = h0.t; }
          else if (S0.front) { tint = tint * S0.base; }
          S0 = rtSurface(h0, ray.o, ray.d);
          if (glass < 4u && S0.kind == RT_MAT_GLASS && S0.rough <= 0.15) {
            glass = glass + 1u;
            ray.o = S0.p + r0.d * (2.0 * u.sunDir.w);
            continue;
          }
        }
        if (centre < 1e30) {
          nd = vec4<f32>(S0.n, centre);
          al = vec4<f32>(select(S0.base, vec3<f32>(1.0), (S0.flags & RT_INST_CATCHER) != 0u) * tint, 1.0);
        }
      }
      // antialiasing: the depth picture takes the nearest of five places, so a pixel a thing only partly covers has that thing's depth
      if (u.ext.w != 1u || corner == 4u) { break; }
      ray = cameraRay(vec2<f32>(px) + vec2<f32>(0.5) + vec2<f32>(select(-0.35, 0.35, (corner & 1u) == 1u), select(-0.35, 0.35, corner > 1u)));
      corner = corner + 1u;
    }
    // (kept beside the guides, which stay at the centre: al.a = 1 + depth where the centre is hit, -depth where only a corner is)
    if (u.ext.w == 1u && near < 1e30) { al.w = select(-near, 1.0 + near, centre < 1e30); }
    textureStore(guideND, vec2<i32>(px), nd);
    textureStore(guideAlb, vec2<i32>(px), al);
  }
  rngState = pcg(px.x + pcg(px.y + pcg(passNo + pcg(u.pas.y))));
  var jx = rand();
  var jy = rand();
  // antialiasing: places taken from the 1.5 px filter the normal picture uses, not evenly from the pixel's square
  if (u.ext.w == 1u) { jx = 0.5 + 1.5 * blackmanHarrisAt(jx); jy = 0.5 + 1.5 * blackmanHarrisAt(jy); }
  let r = cameraRay(vec2<f32>(px) + vec2<f32>(jx, jy));
  let po = pathTrace(r.o, r.d);
  var s = po.L;
  if (!(s.x < 1e30 && s.y < 1e30 && s.z < 1e30 && s.x > -1e30 && s.y > -1e30 && s.z > -1e30)) { s = vec3<f32>(0.0); }
  let l = lum(s);
  let idx = px.y * u.size.x + px.x;
  var prev = accum[idx];
  var cv = cover[idx];
  if (passNo == 0u) { prev = vec4<f32>(0.0); cv = 0.0; }
  accum[idx] = prev + vec4<f32>(s, l * l);
  cover[idx] = cv + po.cover;
}
`;
