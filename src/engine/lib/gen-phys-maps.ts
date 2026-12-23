/**
 * Where the Physical material's pictures sit on a surface, and how they are read (the normal picture; the raytraced one does the same in
 * lib/raytrace/rt-wgsl.ts). Positions are in the PART's own frame, from the part's own origin, so a picture stays on an object that moves.
 *
 *  - Box: from three sides (weights = normal^12, little ghosting). Grain says which axis the picture's left-to-right runs along.
 *  - Wrapped box: Box, but the pictures run round the four upright sides like paper round a parcel (around y), and on to the top and
 *    bottom from the front's edges. Needs the bounds of the part's own mesh; without them (SDF, flat pictures) it is Box.
 *  - Model UVs (a model that has them; else Box). Front: from the front only.
 *
 * Filtering: the pictures have mips. Rasterised callers set `gPlDx/y`, the change of the position from one screen pixel to the next, and
 * the pictures are read with `textureSampleGrad` (the same projection applied to those). The others have only `gFoot`, a size in the
 * part's units, and pick a mip level from it.
 * Needs `u.mD` (scale, offset), `u.ph6` (z = turn, w = place code), `u.t0..t2` (the part's axes in the world) and `unpremul`.
 */

/** The Wrapped box's geometry, shared with the raytraced picture (lib/mesh-displace.ts `placement` does the same on the processor). */
export const PH_WRAP_WGSL = /* wgsl */ `
/** One face of the wrapped box: P = the picture's way round (part frame), Q = its way up, s = what is added to each. */
struct PhWrap { P: vec3f, Q: vec3f, s: vec2f }
/** axis = the faces seen along x, y or z (nl says which of the two). A = (half x, half z, middle x, middle z), y = (bottom, top). */
fn phWrapFace(axis: u32, nl: vec3f, A: vec4f, y: vec2f) -> PhWrap {
  let a = A.x;
  let c = A.y;
  if (axis == 0u) {
    if (nl.x >= 0.0) { return PhWrap(vec3f(0.0, 0.0, 1.0), vec3f(0.0, 1.0, 0.0), vec2f(a + c - A.w, 0.0)); }
    return PhWrap(vec3f(0.0, 0.0, -1.0), vec3f(0.0, 1.0, 0.0), vec2f(A.w - a - c, 0.0));
  }
  if (axis == 2u) {
    if (nl.z <= 0.0) { return PhWrap(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), vec2f(-A.z, 0.0)); }
    return PhWrap(vec3f(-1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), vec2f(A.z + 2.0 * a + 2.0 * c, 0.0));
  }
  if (nl.y >= 0.0) { return PhWrap(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), vec2f(-A.z, y.y + c - A.w)); }
  return PhWrap(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, -1.0), vec2f(-A.z, y.x - c + A.w));
}
/**
 * Worn edges (r = their radius, 0 = none): a moved, rounded corner stands in or out of the box, so where the two sides of it are
 * blended they would read different places of their pictures and show both, doubled. There the place is taken back by how far the
 * surface stands out of the box (the mean of the two sides' distances): on the middle of the edge both then read the edge itself.
 * How near the middle comes from the position alone: from the rough surface's normals it wandered and drew wavy streaks.
 */
fn phWornPos(p: vec3f, A: vec4f, y: vec2f, r: f32) -> vec3f {
  if (!(r > 0.0)) { return p; }
  let rel = p - vec3f(A.z, 0.5 * (y.x + y.y), A.w);
  let d = abs(rel) - vec3f(A.x, 0.5 * (y.y - y.x), A.y);
  let R = max(8.0 * r, 0.12);
  let off = abs(d - d.yzx); // the pairs xy, yz, zx: 0 = the middle of their edge
  var q = (vec3f(1.0) - smoothstep(vec3f(0.0), vec3f(5.0 * r), off)) * clamp(vec3f(1.0) + min(d, d.yzx) / R, vec3f(0.0), vec3f(1.0));
  q = q / max(q.x + q.y + q.z, 1.0);
  let c = 0.5 * (d + d.yzx) * q;
  return p - sign(rel) * (c + c.zxy);
}
/** How much the way round is stretched so that a whole number of copies closes it (at most 13 %, quarter turns only; else 1). */
fn phWrapStretch(A: vec4f, k: f32, turn: f32) -> f32 {
  let n = 4.0 * (A.x + A.y) * abs(k);
  let whole = floor(n + 0.5);
  if (abs(sin(2.0 * turn)) > 1e-3 || whole < 1.0 || abs(whole / n - 1.0) > 0.13) { return 1.0; }
  return whole / n;
}
`;

/** What Wrapped box needs of a mesh, as two vec4: (half x, half z, middle x, middle z), (bottom, top, 1, 0), in mesh units. A
 *  displaced mesh keeps the bounds it had before (`placeBounds`). A mesh whose vertices move every frame has none (all 0: Box), or the
 *  pictures would jump as its bounds change. */
export function wrapBounds(mesh: { bounds: Bounds; placeBounds?: Bounds; liveKey?: string }): number[] {
  if (mesh.liveKey !== undefined) return [0, 0, 0, 0, 0, 0, 0, 0];
  const { min, max } = mesh.placeBounds ?? mesh.bounds;
  return [(max[0] - min[0]) / 2, (max[2] - min[2]) / 2, (min[0] + max[0]) / 2, (min[2] + max[2]) / 2, min[1], max[1], 1, 0];
}
type Bounds = { min: readonly number[]; max: readonly number[] };

/** The mesh's bounds for Wrapped box (zero = none: Box) and the part's size where the pictures are sized by the scene; set by the caller. */
export const PH_WRAP_VARS = /* wgsl */ `
var<private> gWrapA: vec4f;
var<private> gWrapB: vec4f;
var<private> gWrapSize: vec3f;
var<private> gWorn: f32; // Worn edges' radius, 0 = none
fn phWrapOn() -> bool { return (u32(u.ph6.w + 0.5) / 2u) % 4u == 3u && gWrapB.z > 0.5; }
`;

/** `mesh`: the model's own UVs and tangents are at hand (`gMeshUv`, `gMeshT`, `gMeshB`). `raster`: the repeating sampler `smpMap` is bound. */
export function physMapsWgsl(mesh: boolean, raster: boolean): string {
  const read = raster
    ? 'textureSampleGrad(t, smpMap, T.uv, T.dx, T.dy)'
    // without screen gradients the footprint is one size: a mip level is all there is to pick (and compiles far quicker)
    : 'textureSampleLevel(t, smp, fract(T.uv), log2(max(length(T.dx * vec2f(textureDimensions(t))), 1.0)))';
  return /* wgsl */ `
var<private> gPlDx: vec3f;
var<private> gPlDy: vec3f;
var<private> gUvDx: vec2f;
var<private> gUvDy: vec2f;
/** One projection: where to read, how fast that moves over the screen, its weight, and the picture's right and up in the world. */
struct PhTap { uv: vec2f, dx: vec2f, dy: vec2f, w: f32, u: vec3f, v: vec3f }
var<private> gTap: array<PhTap, 3>;
fn phWorldDir(d: vec3f) -> vec3f { return u.t0 * d.x + u.t1 * d.y + u.t2 * d.z; }
/** A face of the box: U, V = the picture's right and up in the part's frame. */
fn phTap(pl: vec3f, U0: vec3f, V0: vec3f, w: f32) -> PhTap {
  let c = cos(u.ph6.z);
  let s = sin(u.ph6.z);
  let U = U0 * c + V0 * s;
  let V = V0 * c - U0 * s;
  let k = u.mD.x;
  var T: PhTap;
  T.uv = vec2f(dot(pl, U), -dot(pl, V)) * k + vec2f(0.5) + u.mD.yz;
  T.dx = vec2f(dot(gPlDx, U), -dot(gPlDx, V)) * k;
  T.dy = vec2f(dot(gPlDy, U), -dot(gPlDy, V)) * k;
  if (!(dot(gPlDx, gPlDx) + dot(gPlDy, gPlDy) > 0.0)) {
    T.dx = vec2f(gFoot * k, 0.0);
    T.dy = vec2f(0.0, gFoot * k);
  }
  T.w = w;
  T.u = phWorldDir(U);
  T.v = phWorldDir(V);
  return T;
}
fn phGrain() -> u32 { return u32(u.ph6.w + 0.5) / 8u; }
/** phTap for a face of the wrapped box. Grain y turns the paper a quarter: the picture's left-to-right then runs up. */
fn phWrapTap(axis: u32, pl: vec3f, nl: vec3f, A: vec4f, y: vec2f, f: f32, w: f32) -> PhTap {
  let F = phWrapFace(axis, nl, A, y);
  let c = cos(u.ph6.z);
  let s = sin(u.ph6.z);
  var U0 = F.P * f; var a = F.s.x * f;
  var V0 = F.Q; var b = F.s.y;
  if (phGrain() == 1u) {
    U0 = F.Q; a = F.s.y;
    V0 = -F.P * f; b = -F.s.x * f;
  }
  let U = U0 * c + V0 * s;
  let V = V0 * c - U0 * s;
  let k = u.mD.x;
  var T: PhTap;
  T.uv = vec2f(dot(pl, U) + a * c + b * s, -(dot(pl, V) + b * c - a * s)) * k + vec2f(0.5) + u.mD.yz;
  T.dx = vec2f(dot(gPlDx, U), -dot(gPlDx, V)) * k;
  T.dy = vec2f(dot(gPlDy, U), -dot(gPlDy, V)) * k;
  if (!(dot(gPlDx, gPlDx) + dot(gPlDy, gPlDy) > 0.0)) {
    T.dx = vec2f(gFoot * k, 0.0);
    T.dy = vec2f(0.0, gFoot * k);
  }
  T.w = w;
  T.u = phWorldDir(normalize(U));
  T.v = phWorldDir(normalize(V));
  return T;
}
fn phPlace(pl: vec3f, nl: vec3f) {
  let code = u32(u.ph6.w + 0.5);
  let place = (code / 2u) % 4u;
  let grain = code / 8u;
  let X = vec3f(1.0, 0.0, 0.0);
  let Y = vec3f(0.0, 1.0, 0.0);
  let Z = vec3f(0.0, 0.0, 1.0);
  // per grain, the picture's right and up on the faces seen along x, y and z
  var Ux = Z; var Vx = Y; var Uy = X; var Vy = -Z; var Uz = X; var Vz = Y;
  if (grain == 1u) { Ux = Y; Vx = -Z; Uz = Y; Vz = -X; }
  if (grain == 2u) { Uy = Z; Vy = -X; }
  ${mesh ? `if (place == 1u && gMeshUv.z > 0.5) {
    let c = cos(u.ph6.z);
    let s = sin(u.ph6.z);
    let k = u.mD.x;
    // (a, b) = the mesh's UVs as -1..1, b upward
    let q = vec2f(gMeshUv.x, gMeshUv.y);
    var T: PhTap;
    T.uv = vec2f(q.x * c + q.y * s, -(q.y * c - q.x * s)) * k + vec2f(0.5) + u.mD.yz;
    let ax = gUvDx * 2.0; let ay = gUvDy * 2.0;
    T.dx = vec2f(ax.x * c - ax.y * s, ax.y * c + ax.x * s) * k;
    T.dy = vec2f(ay.x * c - ay.y * s, ay.y * c + ay.x * s) * k;
    T.w = 1.0;
    T.u = gMeshT * c + gMeshB * s;
    T.v = gMeshB * c - gMeshT * s;
    gTap = array<PhTap, 3>(T, PhTap(), PhTap());
    return;
  }` : ''}
  if (place == 2u) {
    gTap = array<PhTap, 3>(phTap(pl, Uz, Vz, 1.0), PhTap(), PhTap());
    return;
  }
  var w = pow(abs(nl) + vec3f(1e-4), vec3f(12.0));
  w = w / (w.x + w.y + w.z);
  // a face that hardly shows is not read
  w = select(w, vec3f(0.0), w < vec3f(0.004));
  w = w / (w.x + w.y + w.z);
  if (phWrapOn()) {
    let A = gWrapA * gWrapSize.xzxz;
    let y = gWrapB.xy * gWrapSize.y;
    let f = phWrapStretch(A, u.mD.x, u.ph6.z);
    let q = phWornPos(pl, A, y, gWorn);
    gTap = array<PhTap, 3>(phWrapTap(0u, q, nl, A, y, f, w.x), phWrapTap(1u, q, nl, A, y, f, w.y), phWrapTap(2u, q, nl, A, y, f, w.z));
    return;
  }
  gTap = array<PhTap, 3>(phTap(pl, Ux, Vx, w.x), phTap(pl, Uy, Vy, w.y), phTap(pl, Uz, Vz, w.z));
}
fn phTapRead(t: texture_2d<f32>, T: PhTap) -> vec4f { return unpremul(${read}); }
fn phRead(t: texture_2d<f32>) -> vec4f {
  var acc = vec4f(0.0);
  for (var i = 0u; i < 3u; i++) {
    let T = gTap[i];
    if (T.w > 0.0) { acc += phTapRead(t, T) * T.w; }
  }
  return acc;
}
/** The baked normal picture on the surface: the new normal, and in w how far the vectors under this pixel disagree (0 = not at all). */
fn phReadNormal(t: texture_2d<f32>, n: vec3f, strength: f32) -> vec4f {
  var z = 0.0;
  var side = vec3f(0.0);
  var len = 0.0;
  for (var i = 0u; i < 3u; i++) {
    let T = gTap[i];
    if (T.w > 0.0) {
      let tm = phTapRead(t, T).rgb * 2.0 - 1.0;
      side += (T.u * tm.x + T.v * tm.y) * T.w;
      z += tm.z * T.w;
      len += length(tm) * T.w;
    }
  }
  var nn = n * z + side * strength;
  nn = select(n, normalize(nn), dot(nn, nn) > 1e-8);
  return vec4f(nn, max(1.0 - len - 0.001, 0.0) * strength * strength);
}
/** A rougher highlight where the surface under one pixel is bumpy, so a glossy floor does not sparkle (after Toksvig). */
fn phWiden(rough: f32, spread: f32) -> f32 {
  if (spread <= 0.0) { return rough; }
  let a2 = min(rough * rough * rough * rough + 2.0 * spread, 1.0);
  return sqrt(sqrt(a2));
}
`;
}
