/**
 * Raytraced 3D Scene, layer 1: the path tracing kernel (WGSL). One compute dispatch = one sample per pixel of one tile.
 *
 * Only `rtNearest` and `rtOccluded` (both thin wrappers over `rtTrace`) read `nodes` and `tris`; layer 2 swaps exactly these two.
 * Random numbers come from hash(pixel, pass, seed) only, so the sum buffer is bit-identical however passes and tiles were split.
 * Every user-facing number arrives in the `U` uniform (rule 24); the only literals are layout constants from rt-layout.ts.
 *
 * Bindings (group 0): 0 uniform, 1 nodes, 2 tris, 3 attrs, 4 insts, 5 mats, 6 accum (read_write),
 * 7 guide normal+depth (storage texture), 8 guide albedo+coverage (storage texture), 9 sky (sampled, level 0), 10 colour pictures (array),
 * 11 cover (read_write, one f32 per pixel: how many passes ended the first segment on a surface).
 * That is 7 storage buffers and 2 storage textures: inside the default limits (8 and 4).
 */
import { RT_WGSL_CONSTS, RT_WGSL_STRUCTS, RT_WGSL_UNPACK, RT_GUIDE_ALBEDO_FORMAT, RT_GUIDE_NORMAL_DEPTH_FORMAT } from './rt-layout';

/** Bytes of the `U` uniform (13 vec4). Field order is written by rt-trace.ts `frameUniform`. */
export const RT_UNIFORM_FLOATS = 52;
/** First float of the part of the uniform that changes per tile (tile, size, pass: 12 words). */
export const RT_UNIFORM_TILE_AT = 40;
export const RT_UNIFORM_BYTES = RT_UNIFORM_FLOATS * 4;

export const RT_KERNEL = /* wgsl */ `
${RT_WGSL_STRUCTS}
${RT_WGSL_CONSTS}
${RT_WGSL_UNPACK}

const PI: f32 = 3.14159265358979;
const TAU: f32 = 6.28318530717959;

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
  sunMir: vec4<f32>,    // x = tan(radius of the sun disc as seen in mirrors: never smaller than a quarter of a degree)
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

fn texelLoad(layer: u32, p: vec2<i32>, dims: vec2<i32>) -> vec4<f32> {
  let q = vec2<i32>(((p.x % dims.x) + dims.x) % dims.x, ((p.y % dims.y) + dims.y) % dims.y);
  let c = textureLoad(colTex, q, i32(layer), 0);
  let rgb = select(c.rgb / max(c.a, 0.0001), vec3<f32>(0.0), c.a <= 0.0001);
  return vec4<f32>(srgbToLinear(rgb), c.a);
}

/** Bilinear, repeating, straight alpha, linear rgb. */
fn sampleMap(layer: u32, uv: vec2<f32>) -> vec4<f32> {
  let dims = vec2<i32>(textureDimensions(colTex));
  let p = uv * vec2<f32>(dims) - vec2<f32>(0.5);
  let f = floor(p);
  let fr = p - f;
  let i = vec2<i32>(f);
  let a = texelLoad(layer, i, dims);
  let b = texelLoad(layer, i + vec2<i32>(1, 0), dims);
  let c = texelLoad(layer, i + vec2<i32>(0, 1), dims);
  let d = texelLoad(layer, i + vec2<i32>(1, 1), dims);
  return mix(mix(a, b, fr.x), mix(c, d, fr.x), fr.y);
}

fn mapColor(I: RtInst, m: RtMat, uv: vec2<f32>, pm: vec3<f32>, ngm: vec3<f32>) -> vec4<f32> {
  if ((I.flags & RT_INST_HAS_UV) != 0u && (m.flags & RT_MATF_TRIPLANAR) == 0u) { return sampleMap(m.map, uv); }
  // no UVs: project from the three axes, one tile per unit of the mesh
  var w = abs(ngm);
  w = w / max(w.x + w.y + w.z, 0.0001);
  return sampleMap(m.map, pm.yz) * w.x + sampleMap(m.map, pm.xz) * w.y + sampleMap(m.map, pm.xy) * w.z;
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

/** Alpha of a hit for the cut-out test. */
fn hitAlpha(I: RtInst, m: RtMat, at: RtAttr, tr: RtTri, bu: f32, bv: f32) -> f32 {
  let w = 1.0 - bu - bv;
  var a = m.color.a * I.tint.a;
  if ((I.flags & RT_INST_HAS_VERTEX_COLOR) != 0u) {
    a = a * (rtUnpackColor(at.c0.c).a * w + rtUnpackColor(at.c1.c).a * bu + rtUnpackColor(at.c2.c).a * bv);
  }
  if (m.map != RT_NO_MAP) {
    let uv = at.c0.uv * w + at.c1.uv * bu + at.c2.uv * bv;
    let pm = tr.p0 * w + tr.p1 * bu + tr.p2 * bv;
    a = a * mapColor(I, m, uv, pm, cross(tr.p1 - tr.p0, tr.p2 - tr.p0)).a;
  }
  return a;
}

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
          if (anyHit && m.kind == RT_MAT_GLASS) { continue; }
          // cut out only where this material has a cut-off (raster decides per material, too)
          if ((I.flags & RT_INST_CUTOUT) != 0u && m.params.w > 0.0) {
            if (hitAlpha(I, m, attrs[gt], tr, bu, bv) < m.params.w) { continue; }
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
fn rtOccluded(o: vec3<f32>, d: vec3<f32>, tmax: f32) -> bool { return rtTrace(o, d, tmax, true, false).tri >= 0; }

// ------------------------------------------------------------------ surfaces
struct Surf {
  p: vec3<f32>, n: vec3<f32>, ng: vec3<f32>, base: vec3<f32>, alpha: f32,
  emis: vec3<f32>, rough: f32, metal: f32, f0: vec3<f32>, kind: u32, flags: u32,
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
  let uv = at.c0.uv * w + at.c1.uv * h.bu + at.c2.uv * h.bv;
  let pm = tr.p0 * w + tr.p1 * h.bu + tr.p2 * h.bv;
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
  if (m.map != RT_NO_MAP) {
    let tc = mapColor(I, m, uv, pm, ngm);
    col = col * tc.rgb;
    alpha = alpha * tc.a;
  }
  // a zero or broken normal must never reach the guides or the filter: the face normal stands in, and for that the way back along the ray
  var gW = safeUnit(I.m0.xyz * ngm.x + I.m1.xyz * ngm.y + I.m2.xyz * ngm.z, -d);
  var nW = safeUnit(I.m0.xyz * nm.x + I.m1.xyz * nm.y + I.m2.xyz * nm.z, gW);
  if (dot(gW, d) > 0.0) { gW = -gW; }
  if (dot(nW, d) > 0.0) { nW = -nW; }
  S.n = nW;
  S.ng = gW;
  S.base = col;
  S.alpha = alpha;
  S.emis = m.emission.rgb * m.emission.w;
  S.rough = clamp(m.params.x, 0.0, 1.0);
  S.metal = clamp(m.params.y, 0.0, 1.0);
  S.f0 = mix(vec3<f32>(0.04 * (0.25 + m.params.z)), col, S.metal);
  S.kind = m.kind;
  S.flags = I.flags;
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

/** BRDF times pi at the sun: a matte face square to the sun then reads base * sunCol. */
fn brdfPi(S: Surf, V: vec3<f32>, L: vec3<f32>, specular: bool) -> vec3<f32> {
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

// ------------------------------------------------------------------ one path
struct PathOut { L: vec3<f32>, covered: bool }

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
  var lastSpec = false;
  let maxB = u.pas.w;
  let eps = u.sunDir.w;
  let sunOn = lum(u.sunCol.rgb) > 0.0;
  let tanM = u.sunMir.x;
  for (var iter = 0u; iter < RT_MAX_BOUNCES + 16u; iter = iter + 1u) {
    let h = rtNearest(o, d, 1e30, bounce == 0u);
    if (h.tri < 0) {
      if (bounce == 0u) {
        if (u.skyP.w > 0.5) { Lf = Lf + tp * skyRadiance(d); covered = true; }
      } else {
        Lr = Lr + tp * skyRadiance(d);
        if (lastSpec && sunOn && tanM > 0.0) {
          let cosR = 1.0 / sqrt(1.0 + tanM * tanM);
          if (dot(d, u.sunDir.xyz) >= cosR) { Lr = Lr + tp * (PI * u.sunCol.rgb / (TAU * (1.0 - cosR))); }
        }
      }
      break;
    }
    let S = rtSurface(h, o, d);
    if (S.alpha < 1.0 && S.kind != RT_MAT_GLASS && rand() > S.alpha) { o = S.p; continue; }
    let first = bounce == 0u;
    if (first) { covered = true; }
    let em = tp * S.emis;
    if (first) { Lf = Lf + em; } else { Lr = Lr + em; }
    if ((S.flags & RT_INST_UNLIT) != 0u) {
      if (first) { Lf = Lf + tp * S.base; } else { Lr = Lr + tp * S.base; }
      break;
    }
    if (S.kind == RT_MAT_EMISSIVE) { break; }
    let V = -d;
    // the sun, sampled as a disc (its real size: this is the shadow)
    if (sunOn && S.kind != RT_MAT_GLASS) {
      let Ls = sunSample();
      let nol = dot(S.n, Ls);
      if (nol > 0.0 && dot(S.ng, Ls) > 0.0) {
        if (!rtOccluded(S.p + S.ng * eps, Ls, 1e30)) {
          let specNee = S.kind == RT_MAT_PBR && S.rough > 0.1;
          let c = tp * brdfPi(S, V, Ls, specNee) * u.sunCol.rgb * nol;
          if (first) { Lf = Lf + c; } else { Lr = Lr + c; }
        }
      }
    }
    if (bounce >= maxB) { break; }
    // where the light goes next
    var nd = d;
    if (S.kind == RT_MAT_GLASS) {
      let F = schlick(vec3<f32>(0.04), dot(S.n, V)).x;
      if (rand() < F) { nd = reflect(d, S.n); } else { tp = tp * S.base; }
      lastSpec = true;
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
        if (nol <= 0.0 || vh <= 0.0) { break; }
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
    } else {
      let m = onb(S.n);
      let r = sqrt(rand());
      let a2 = TAU * rand();
      nd = m * vec3<f32>(r * cos(a2), r * sin(a2), sqrt(max(1.0 - r * r, 0.0)));
      tp = tp * S.base;
      lastSpec = false;
    }
    bounce = bounce + 1u;
    o = S.p + S.ng * (eps * select(-1.0, 1.0, dot(nd, S.ng) > 0.0));
    d = nd;
  }
  let cl = u.camFwd.w;
  let lr = lum(Lr);
  if (cl > 0.0 && lr > cl) { Lr = Lr * (cl / lr); }
  var out: PathOut;
  out.L = Lf + Lr;
  out.covered = covered;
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
    let r0 = cameraRay(vec2<f32>(px) + vec2<f32>(0.5));
    let h0 = rtNearest(r0.o, r0.d, 1e30, true);
    var nd = vec4<f32>(0.0);
    var al = vec4<f32>(0.0);
    if (h0.tri >= 0) {
      let S0 = rtSurface(h0, r0.o, r0.d);
      nd = vec4<f32>(S0.n, h0.t);
      al = vec4<f32>(S0.base, 1.0);
    }
    textureStore(guideND, vec2<i32>(px), nd);
    textureStore(guideAlb, vec2<i32>(px), al);
  }
  rngState = pcg(px.x + pcg(px.y + pcg(passNo + pcg(u.pas.y))));
  let jx = rand();
  let jy = rand();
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
  cover[idx] = cv + select(0.0, 1.0, po.covered);
}
`;
