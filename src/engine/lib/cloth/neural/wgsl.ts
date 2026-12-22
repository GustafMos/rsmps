/**
 * WGSL for the Detailed (neural) cloth, part 1: `aero`, `prepare`, `grad` and `finish` (design section 5.2). One small module per kernel
 * (a shared prelude plus the kernel), each reading at most 6 storage buffers. Ported from NeDO's `nedo/energy/kernels.py` (Apache-2.0),
 * line for line with energy.ts, which is the reference the tests compare to.
 *
 * Buffers (see gpu.ts for how they are filled). Binding numbers are the same in every kernel; a kernel only declares the ones it uses.
 *   0 MESH_V  array<u32>, 16 words per vertex: mass(f32) pinned pinSlot nbrCount nbr[8] triStart triCount hingeStart hingeCount
 *   1 MESH_E  array<u32>: faces (8 words: i j k dm00 dm01 dm10 dm11 area), hinges (5 words: 4 ids, weight), then the two incidence lists
 *             (entry = element << 2 | corner)
 *   2 X       array<vec4<f32>>, planar: x | v | v_prev | y   (n each)
 *   3 C       array<vec4<f32>>, planar: cand | prop | grad | last_grad | last_update   (n each)
 *   4 PL      array<vec4<f32>>: per vertex 4 planes x (point, normal, motion)
 *   5 PIN     array<vec4<f32>>: the pin targets of this small step
 *   6 WIND    array<vec4<f32>>: wind velocity at each vertex (this frame)
 *   7 U       uniform `Params`
 *   8 W       array<f32>: the packed network weights (brief 6)
 */
import { MAX_COLLIDERS } from '../types';
import { PACKED_LAYOUT } from './pt';

export const WORKGROUP = 64;

/** `const OFF_<NAME>: u32 = ...;` for every packed tensor, so the network kernels can read `W` at fixed offsets. */
export function weightConstants(): string {
  const id = (t: { name: string }) => t.name.replace(/[^A-Za-z0-9]/g, '_').toUpperCase();
  // OFF_ = in floats (for the scalar reader `wf`), OFF4_ = in vec4s (only for tensors that start on a vec4: the hot loops read those four at a time)
  return PACKED_LAYOUT.map((t) => `const OFF_${id(t)}: u32 = ${t.offset}u;${t.offset % 4 === 0 ? ` const OFF4_${id(t)}: u32 = ${t.offset / 4}u;` : ''}`).join('\n');
}

const PARAMS = /* wgsl */ `
struct Params {
  n: u32, nFaces: u32, nHinges: u32, nCol: u32,
  dt: f32, damp: f32, gStep: f32, eps: f32,
  gravity: vec4<f32>,
  mu: f32, bulk: f32, slope: f32, friction: f32,
  bodyR: f32, bodyK: f32, airCd: f32, airCl: f32,
  facesOff: u32, hingesOff: u32, incTriOff: u32, incHingeOff: u32,
  aero: u32, nPins: u32, limK: f32, onset: f32,
  cols: array<vec4<f32>, ${MAX_COLLIDERS * 8}>,
};
@group(0) @binding(7) var<uniform> P: Params;
const NONE: u32 = 0xffffffffu;
`;

const VERTEX_BUFFERS = /* wgsl */ `
@group(0) @binding(0) var<storage, read> MV: array<u32>;
@group(0) @binding(2) var<storage, read_write> X: array<vec4<f32>>;
`;

/** Air force of each triangle as a velocity change (Jacobi form of `NeuralClothCpu.aero`: every triangle sees the velocities at the start of the pass). Writes the new velocity into the `y` slot of X. */
export const AERO = /* wgsl */ `
${PARAMS}
${VERTEX_BUFFERS}
@group(0) @binding(1) var<storage, read> ME: array<u32>;
@group(0) @binding(6) var<storage, read> WIND: array<vec4<f32>>;

fn pos(i: u32) -> vec3<f32> { return X[i].xyz; }
fn vel(i: u32) -> vec3<f32> { return X[P.n + i].xyz; }
fn wnd(i: u32) -> vec3<f32> { return WIND[i].xyz; }
fn invMass(i: u32) -> f32 { return 1.0 / max(1e-9, bitcast<f32>(MV[i * 16u])); }

@compute @workgroup_size(${WORKGROUP})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= P.n) { return; }
  var dv = vec3<f32>(0.0);
  let first = MV[i * 16u + 12u];
  let count = MV[i * 16u + 13u];
  for (var q = 0u; q < count; q++) {
    let e = ME[P.incTriOff + first + q];
    let f = e >> 2u;
    let corner = e & 3u;
    let b = P.facesOff + f * 8u;
    let ia = ME[b]; let ib = ME[b + 1u]; let ic = ME[b + 2u];
    let e1 = pos(ib) - pos(ia);
    let e2 = pos(ic) - pos(ia);
    var nrm = cross(e1, e2);
    let l2 = length(nrm);
    if (l2 < 1e-14) { continue; }
    nrm = nrm / l2;
    let area = l2 * 0.5;
    let r = (vel(ia) + vel(ib) + vel(ic) - wnd(ia) - wnd(ib) - wnd(ic)) / 3.0;
    let vn = dot(r, nrm);
    let vt = sqrt(max(0.0, dot(r, r) - vn * vn));
    var fo = (-area * (P.airCd * abs(vn) + P.airCl * vt) * vn) / 3.0;
    let wa = invMass(ia); let wb = invMass(ib); let wc = invMass(ic);
    let dvn = (abs(fo) * P.dt * (wa + wb + wc)) / 3.0;
    if (dvn > 0.5 * abs(vn)) { fo = fo * (0.5 * abs(vn)) / dvn; }
    var w = wa;
    if (corner == 1u) { w = wb; }
    if (corner == 2u) { w = wc; }
    dv += nrm * (fo * P.dt * w);
  }
  X[3u * P.n + i] = vec4<f32>(vel(i) + dv, 0.0);
}
`;

/** The closest collider surfaces, one function per collider kind (a copy of \`surfaceOf\` in energy.ts). */
const SURFACES = /* wgsl */ `
struct Surf { gap: f32, point: vec3<f32>, normal: vec3<f32>, motion: vec3<f32> };

fn qrot(q: vec4<f32>, v: vec3<f32>) -> vec3<f32> {
  let t = 2.0 * cross(q.xyz, v);
  return v + q.w * t + cross(q.xyz, t);
}
fn qinv(q: vec4<f32>) -> vec4<f32> { return vec4<f32>(-q.xyz, q.w); }
fn unitQ(q: vec4<f32>) -> vec4<f32> {
  var l = length(q);
  if (l == 0.0) { l = 1.0; }
  return q / l;
}

fn sphereLike(p: vec3<f32>, axis: vec3<f32>, r: f32, axis0: vec3<f32>, r0: f32) -> Surf {
  let d = p - axis;
  let l = length(d);
  var n = vec3<f32>(0.0, 1.0, 0.0);
  if (l > 1e-9) { n = d / l; }
  let point = axis + n * r;
  let prev = axis0 + n * r0;
  return Surf(l - r, point, n, point - prev);
}

// collider c at state s (0 = start of the small step, 1 = end): 4 vec4: (kind, radius, offset, _), a|centre|normal, b|half, rotation
fn col(c: u32, s: u32, k: u32) -> vec4<f32> { return P.cols[(c * 2u + s) * 4u + k]; }

fn surfaceOf(p: vec3<f32>, c: u32) -> Surf {
  let k1 = col(c, 1u, 0u);
  let kind = u32(k1.x);
  var s0 = 1u;
  if (u32(col(c, 0u, 0u).x) == kind) { s0 = 0u; }
  let m1 = col(c, 1u, 1u).xyz; let b1 = col(c, 1u, 2u).xyz;
  let m0 = col(c, s0, 1u).xyz; let b0 = col(c, s0, 2u).xyz;
  let r0 = col(c, s0, 0u).y;
  if (kind == 0u) { return sphereLike(p, m1, k1.y, m0, r0); }
  if (kind == 1u) {
    let ab = b1 - m1;
    let l2 = dot(ab, ab);
    var t = 0.0;
    if (l2 > 1e-18) { t = clamp(dot(p - m1, ab) / l2, 0.0, 1.0); }
    return sphereLike(p, m1 + ab * t, k1.y, m0 + (b0 - m0) * t, r0);
  }
  if (kind == 2u) {
    let q = unitQ(col(c, 1u, 3u));
    let q0 = unitQ(col(c, s0, 3u));
    let loc = qrot(qinv(q), p - m1);
    let h = b1;
    let d = abs(loc) - h;
    var sl = vec3<f32>(0.0);
    var nl = vec3<f32>(0.0);
    var gap = 0.0;
    if (max(d.x, max(d.y, d.z)) > 0.0) {
      let cl = clamp(loc, -h, h);
      let df = loc - cl;
      gap = length(df);
      nl = df / gap;
      sl = cl;
    } else {
      var ax = 0u;
      if (d.y > d[ax]) { ax = 1u; }
      if (d.z > d[ax]) { ax = 2u; }
      var sg = -1.0;
      if (loc[ax] >= 0.0) { sg = 1.0; }
      nl[ax] = sg;
      sl = loc;
      sl[ax] = sg * h[ax];
      gap = d[ax];
    }
    let point = m1 + qrot(q, sl);
    var sp = sl;
    for (var a = 0u; a < 3u; a++) { if (h[a] > 1e-12) { sp[a] = sl[a] * b0[a] / h[a]; } }
    let prev = m0 + qrot(q0, sp);
    return Surf(gap, point, qrot(q, nl), point - prev);
  }
  let nrm0 = m1;
  var l = length(nrm0);
  if (l == 0.0) { l = 1.0; }
  let n = nrm0 / l;
  let off = k1.z / l;
  var off0 = off;
  if (u32(col(c, 0u, 0u).x) == 3u) {
    var l0 = length(m0);
    if (l0 == 0.0) { l0 = 1.0; }
    off0 = col(c, 0u, 0u).z / l0;
  }
  let gap = dot(n, p) - off;
  return Surf(gap, p - n * gap, n, n * (off - off0));
}
`;

/** Once per small step: y, the adaptive start `cand`, the pins, and the 4 nearest collider surfaces of every vertex into PL. */
export const PREPARE = /* wgsl */ `
${PARAMS}
${VERTEX_BUFFERS}
@group(0) @binding(3) var<storage, read_write> C: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> PL: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read> PIN: array<vec4<f32>>;
${SURFACES}

@compute @workgroup_size(${WORKGROUP})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  let n = P.n;
  if (i >= n) { return; }
  let p = X[i].xyz;
  var v = X[n + i].xyz;
  if (P.aero != 0u) { v = X[3u * n + i].xyz; }
  let pv = X[2u * n + i].xyz;
  var y = p + P.dt * P.damp * v;
  var dy = 0.0;
  if (P.gStep > 0.0) { dy = min(P.gStep, max(0.0, (pv.y - v.y) * P.dt)); }
  var cand = y - vec3<f32>(0.0, dy, 0.0);
  let slot = MV[i * 16u + 2u];
  if (slot != NONE) {
    y = PIN[slot].xyz;
    cand = y;
  }
  X[n + i] = vec4<f32>(v, 0.0);
  X[3u * n + i] = vec4<f32>(y, 0.0);
  C[i] = vec4<f32>(cand, 0.0);

  // the 4 smallest gaps, ties by collider index (strict < keeps the earlier one first)
  var gs = array<f32, 4>(3.0e38, 3.0e38, 3.0e38, 3.0e38);
  var pt = array<vec3<f32>, 4>(vec3<f32>(0.0), vec3<f32>(0.0), vec3<f32>(0.0), vec3<f32>(0.0));
  var nr = pt;
  var mo = pt;
  for (var c = 0u; c < P.nCol; c++) {
    let sf = surfaceOf(p, c);
    for (var s = 0u; s < 4u; s++) {
      if (sf.gap < gs[s]) {
        for (var t = 0u; t < 3u; t++) {
          let d = 3u - t;
          if (d > s) { gs[d] = gs[d - 1u]; pt[d] = pt[d - 1u]; nr[d] = nr[d - 1u]; mo[d] = mo[d - 1u]; }
        }
        gs[s] = sf.gap; pt[s] = sf.point; nr[s] = sf.normal; mo[s] = sf.motion;
        break;
      }
    }
  }
  for (var s = 0u; s < 4u; s++) {
    let o = (i * 4u + s) * 3u;
    if (gs[s] < 3.0e38) {
      PL[o] = vec4<f32>(pt[s], 0.0);
      PL[o + 1u] = vec4<f32>(nr[s], 0.0);
      PL[o + 2u] = vec4<f32>(mo[s], 0.0);
    } else {
      PL[o] = vec4<f32>(0.0, -1.0e8, 0.0, 0.0);
      PL[o + 1u] = vec4<f32>(0.0, 1.0, 0.0, 0.0);
      PL[o + 2u] = vec4<f32>(0.0);
    }
  }
}
`;

/** The energy gradient at `cand`: inertia, gravity, body contact and friction of the vertex, plus stretch and bend gathered from its incident triangles and hinges. */
export const GRAD = /* wgsl */ `
${PARAMS}
${VERTEX_BUFFERS}
@group(0) @binding(1) var<storage, read> ME: array<u32>;
@group(0) @binding(3) var<storage, read_write> C: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> PL: array<vec4<f32>>;

fn cand(i: u32) -> vec3<f32> { return C[i].xyz; }
fn fl(w: u32) -> f32 { return bitcast<f32>(w); }

// membrane (stretching in kernels.py): the gradients of corners j and k; corner i is minus their sum
struct Pair { g1: vec3<f32>, g2: vec3<f32> };
fn stretching(a: vec3<f32>, b: vec3<f32>, dm00: f32, dm10: f32, dm01: f32, dm11: f32, area: f32) -> Pair {
  let f0 = a * dm00 + b * dm10;
  let f1 = a * dm01 + b * dm11;
  let c = cross(f0, f1);
  let det = dot(c, c);
  let J = sqrt(max(det, 1e-20));
  var d = (P.bulk * (J - 1.0) - P.mu) / (2.0 * J);
  if (det < 1e-20) { d = P.slope; }
  // strain limit (B1): a quadratic wall past P.onset stretch along either grid axis (mirrors energy.ts)
  var w0 = 0.0; var w1 = 0.0;
  if (P.limK > 0.0) {
    let l0 = length(f0); let l1 = length(f1);
    let e0 = max(0.0, l0 - P.onset); let e1 = max(0.0, l1 - P.onset);
    if (e0 > 0.0) { w0 = P.limK * e0 / l0; }
    if (e1 > 0.0) { w1 = P.limK * e1 / l1; }
  }
  let p0 = area * ((P.mu + w0) * f0 + 2.0 * d * cross(f1, c));
  let p1 = area * ((P.mu + w1) * f1 + 2.0 * d * cross(c, f0));
  return Pair(p0 * dm00 + p1 * dm01, p0 * dm10 + p1 * dm11);
}

fn nderiv(n: vec3<f32>, l: f32, g: vec3<f32>) -> vec3<f32> { return (g - n * dot(n, g)) / l; }

// dihedral bend (bending in kernels.py): the gradient of the four hinge corners
fn bending(x0: vec3<f32>, x1: vec3<f32>, x2: vec3<f32>, x3: vec3<f32>, weight: f32) -> array<vec3<f32>, 4> {
  let a = x2 - x0; let b = x3 - x0; let c = x3 - x1; let d = x2 - x1;
  let first = cross(a, b); let second = cross(c, d); let edge = x3 - x2;
  let al = length(first); let bl = length(second); let el = length(edge);
  if (!(al >= 1e-6 && bl >= 1e-6 && el >= 1e-6)) { return array<vec3<f32>, 4>(vec3<f32>(0.0), vec3<f32>(0.0), vec3<f32>(0.0), vec3<f32>(0.0)); }
  let n1 = first / al; let n2 = second / bl; let tangent = edge / el;
  let cr = cross(n1, n2);
  let cosine = dot(n1, n2);
  let sine = dot(tangent, cr);
  let angle = atan2(sine, cosine);
  let scale = (weight * angle) / (cosine * cosine + sine * sine);
  let dc = -sine * scale;
  let ds = cosine * scale;
  let g1 = nderiv(n1, al, n2 * dc + cross(n2, tangent) * ds);
  let g2 = nderiv(n2, bl, n1 * dc + cross(tangent, n1) * ds);
  let ge = nderiv(tangent, el, cr * ds);
  let ga = cross(b, g1); let gb = cross(g1, a); let gc = cross(d, g2); let gd = cross(g2, c);
  return array<vec3<f32>, 4>(-ga - gb, -gc - gd, ga + gd - ge, gb + gc + ge);
}

@compute @workgroup_size(${WORKGROUP})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  let n = P.n;
  if (i >= n) { return; }
  if (MV[i * 16u + 1u] != 0u) { C[2u * n + i] = vec4<f32>(0.0); return; }
  let x = cand(i);
  let m = bitcast<f32>(MV[i * 16u]);
  let dt2 = P.dt * P.dt;
  let gInertia = m * (x - X[3u * n + i].xyz) / dt2;
  let gGravity = -m * P.gravity.xyz;

  var gStretch = vec3<f32>(0.0);
  let tFirst = MV[i * 16u + 12u];
  let tCount = MV[i * 16u + 13u];
  for (var q = 0u; q < tCount; q++) {
    let e = ME[P.incTriOff + tFirst + q];
    let b = P.facesOff + (e >> 2u) * 8u;
    let ia = ME[b]; let ib = ME[b + 1u]; let ic = ME[b + 2u];
    let xi = cand(ia);
    let r = stretching(cand(ib) - xi, cand(ic) - xi, fl(ME[b + 3u]), fl(ME[b + 5u]), fl(ME[b + 4u]), fl(ME[b + 6u]), fl(ME[b + 7u]));
    let corner = e & 3u;
    if (corner == 0u) { gStretch += -r.g1 - r.g2; }
    if (corner == 1u) { gStretch += r.g1; }
    if (corner == 2u) { gStretch += r.g2; }
  }

  var gBend = vec3<f32>(0.0);
  let hFirst = MV[i * 16u + 14u];
  let hCount = MV[i * 16u + 15u];
  for (var q = 0u; q < hCount; q++) {
    let e = ME[P.incHingeOff + hFirst + q];
    let b = P.hingesOff + (e >> 2u) * 5u;
    let r = bending(cand(ME[b]), cand(ME[b + 1u]), cand(ME[b + 2u]), cand(ME[b + 3u]), fl(ME[b + 4u]));
    gBend += r[e & 3u];
  }

  // body contact and lagged friction, 4 planes
  var gContact = vec3<f32>(0.0);
  var gFriction = vec3<f32>(0.0);
  let cur = X[i].xyz;
  for (var s = 0u; s < 4u; s++) {
    let o = (i * 4u + s) * 3u;
    let nrm = PL[o + 1u].xyz;
    let gap = dot(x - PL[o].xyz, nrm);
    let pen = max(P.bodyR - gap, 0.0);
    let load = P.bodyK * (pen / P.bodyR) * pen;
    if (load > 0.0) {
      gContact += -load * nrm;
      let rel = x - cur - PL[o + 2u].xyz;
      let t = rel - dot(rel, nrm) * nrm;
      let dist = length(t);
      let lw = P.friction * load;
      let ratio = min(dist / P.eps, 1.0);
      var deriv = lw;
      if (dist < P.eps) { deriv = lw * ratio * (2.0 - ratio); }
      if (dist > 0.0) {
        var g = deriv * t / dist;
        g = g - dot(g, nrm) * nrm;
        gFriction += g;
      }
    }
  }
  C[2u * n + i] = vec4<f32>(gInertia + gGravity + gStretch + gBend + gContact + gFriction, 0.0);
}
`;

/** Once per small step, after the iterations: v_prev = v, v = (cand - x) / dt, x = cand. */
export const FINISH = /* wgsl */ `
${PARAMS}
@group(0) @binding(2) var<storage, read_write> X: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> C: array<vec4<f32>>;

@compute @workgroup_size(${WORKGROUP})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  let n = P.n;
  if (i >= n) { return; }
  let c = C[i].xyz;
  X[2u * n + i] = X[n + i];
  X[n + i] = vec4<f32>((c - X[i].xyz) / P.dt, 0.0);
  X[i] = vec4<f32>(c, 0.0);
}
`;

// ---- the network (design 1.2 and 5.2), one small module per pass ----
//   8 W  array<f32>   the packed weights, [in][out]
//   9 H  array<f32>   three planes of n x 96: h0 | LayerNorm1 output | final hidden state
//  10 G  array<f32>   globals: 0 rms, 3..5 log_scale, 16 + 96 g + o: the pool partial sum of group g
//  C gains a sixth plane: dir (the direction head, vec4 per vertex)
/** Network width and the vertices one `pool` invocation sums. */
export const NET_WIDTH = 96;
export const POOL_GROUP = 64;
const NN_COMMON = /* wgsl */ `
const TINY: f32 = 1.1754944e-38;
const WIDTH: u32 = ${NET_WIDTH}u;
const W4: u32 = ${NET_WIDTH / 4}u; // a row of 96 floats is 24 vec4s
const POOL_GROUP: u32 = ${POOL_GROUP}u;
const G_LOG: u32 = 3u;
const G_POOL: u32 = 16u;
${weightConstants()}
fn tanhs(x: f32) -> f32 { return tanh(clamp(x, -20.0, 20.0)); }
fn silu(x: f32) -> f32 { return x / (1.0 + exp(clamp(-x, -80.0, 80.0))); }
// erf by Abramowitz and Stegun 7.1.26, the same polynomial as network.ts
fn erfp(x: f32) -> f32 {
  let a = abs(x);
  let t = 1.0 / (1.0 + 0.3275911 * a);
  let y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-a * a);
  if (x < 0.0) { return -y; }
  return y;
}
fn gelu(x: f32) -> f32 { return 0.5 * x * (1.0 + erfp(x * 0.70710678118)); }
// the same functions on four lanes at once (vec4 kernels, B3)
fn silu4(x: vec4<f32>) -> vec4<f32> { return x / (1.0 + exp(clamp(-x, vec4<f32>(-80.0), vec4<f32>(80.0)))); }
fn gelu4(x: vec4<f32>) -> vec4<f32> {
  let z = x * 0.70710678118;
  let a = abs(z);
  let t = 1.0 / (1.0 + 0.3275911 * a);
  let y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-a * a);
  let e = select(y, -y, z < vec4<f32>(0.0));
  return 0.5 * x * (1.0 + e);
}
// one float of W (for small tensors that do not start on a vec4)
fn wf(i: u32) -> f32 { return W[i >> 2u][i & 3u]; }
fn softClip(a: f32) -> f32 { return 10.0 * tanhs(a / 10.0); }
`;

const NN_STORAGE_W = /* wgsl */ `@group(0) @binding(8) var<storage, read> W: array<vec4<f32>>;`;
const NN_STORAGE_H = /* wgsl */ `@group(0) @binding(9) var<storage, read_write> H: array<vec4<f32>>;`;
const NN_STORAGE_G = /* wgsl */ `@group(0) @binding(10) var<storage, read_write> G: array<f32>;`;
const NN_STORAGE_C = /* wgsl */ `@group(0) @binding(3) var<storage, read_write> C: array<vec4<f32>>;`;
const NN_STORAGE_MV = /* wgsl */ `@group(0) @binding(0) var<storage, read> MV: array<u32>;`;

/** One invocation, serial, so the sum order is fixed: the peak and the rms of the gradient into G[0]. */
export const REDUCE = /* wgsl */ `
${PARAMS}
${NN_STORAGE_MV}
${NN_STORAGE_C}
${NN_STORAGE_G}
const TINY: f32 = 1.1754944e-38;

@compute @workgroup_size(1)
fn main() {
  let n = P.n;
  var peak = 0.0;
  var free = 0u;
  for (var i = 0u; i < n; i++) {
    if (MV[i * 16u + 1u] != 0u) { continue; }
    free++;
    let g = abs(C[2u * n + i].xyz);
    peak = max(peak, max(g.x, max(g.y, g.z)));
  }
  var scale = 1.0;
  if (peak > 0.0) { scale = peak; }
  var ms = 0.0;
  for (var i = 0u; i < n; i++) {
    if (MV[i * 16u + 1u] != 0u) { continue; }
    let s = C[2u * n + i].xyz / scale;
    ms += dot(s, s);
  }
  ms = ms / f32(max(1u, free * 3u));
  G[0] = max(peak * sqrt(max(ms, TINY)), TINY);
}
`;

/** Per vertex: the 9 features, input encoder (9 -> 96, silu, 96 -> 96) into plane 0 of H, LayerNorm1 into plane 1. Rows are 24 vec4s. */
export const ENCODE = /* wgsl */ `
${PARAMS}
${NN_STORAGE_MV}
${NN_STORAGE_C}
${NN_STORAGE_W}
${NN_STORAGE_H}
${NN_STORAGE_G}
${NN_COMMON}

@compute @workgroup_size(${WORKGROUP})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  let n = P.n;
  if (i >= n) { return; }
  let rms = G[0];
  let us = max(exp(vec3<f32>(G[G_LOG], G[G_LOG + 1u], G[G_LOG + 2u])), vec3<f32>(TINY));
  var f = array<f32, 9>();
  let g = C[2u * n + i].xyz;
  for (var c = 0u; c < 3u; c++) { f[c] = softClip(g[c] / rms); }
  if (MV[i * 16u + 1u] == 0u) {
    let lg = C[3u * n + i].xyz;
    let lu = C[4u * n + i].xyz;
    for (var c = 0u; c < 3u; c++) {
      f[3u + c] = softClip(lg[c] / rms);
      f[6u + c] = softClip(lu[c] / us[c]);
    }
  }
  var t = array<vec4<f32>, 24>();
  for (var o = 0u; o < W4; o++) { t[o] = W[OFF4_INPUT_ENCODER_0_BIAS + o]; }
  for (var k = 0u; k < 9u; k++) {
    let fk = f[k];
    for (var o = 0u; o < W4; o++) { t[o] += fk * W[OFF4_INPUT_ENCODER_0_WEIGHT + k * W4 + o]; }
  }
  for (var o = 0u; o < W4; o++) { t[o] = silu4(t[o]); }
  var h = array<vec4<f32>, 24>();
  for (var o = 0u; o < W4; o++) { h[o] = W[OFF4_INPUT_ENCODER_2_BIAS + o]; }
  for (var k = 0u; k < WIDTH; k++) {
    let tk = t[k >> 2u][k & 3u];
    for (var o = 0u; o < W4; o++) { h[o] += tk * W[OFF4_INPUT_ENCODER_2_WEIGHT + k * W4 + o]; }
  }
  var mean = 0.0;
  for (var o = 0u; o < W4; o++) { H[i * W4 + o] = h[o]; mean += h[o].x; mean += h[o].y; mean += h[o].z; mean += h[o].w; }
  mean = mean / 96.0;
  var v = 0.0;
  for (var o = 0u; o < W4; o++) { let d = h[o] - vec4<f32>(mean); v += d.x * d.x; v += d.y * d.y; v += d.z * d.z; v += d.w * d.w; }
  let inv = 1.0 / sqrt(v / 96.0 + 1e-5);
  for (var o = 0u; o < W4; o++) {
    H[(n + i) * W4 + o] = (h[o] - vec4<f32>(mean)) * inv * W[OFF4_BLOCKS_0_NORM1_WEIGHT + o] + W[OFF4_BLOCKS_0_NORM1_BIAS + o];
  }
}
`;

/** Per vertex: neighbour mean, projection, LayerNorm2, the MLP in 6 chunks of 64, residuals, LayerNormOut into plane 2 of H, direction head into C plane 5. All rows are 24 vec4s. */
export const BLOCK = /* wgsl */ `
${PARAMS}
${NN_STORAGE_MV}
${NN_STORAGE_C}
${NN_STORAGE_W}
${NN_STORAGE_H}
${NN_COMMON}

fn layerNorm(src: ptr<function, array<vec4<f32>, 24>>, dst: ptr<function, array<vec4<f32>, 24>>, gOff: u32, bOff: u32) {
  var mean = 0.0;
  for (var o = 0u; o < W4; o++) { let s = (*src)[o]; mean += s.x; mean += s.y; mean += s.z; mean += s.w; }
  mean = mean / 96.0;
  var v = 0.0;
  for (var o = 0u; o < W4; o++) { let d = (*src)[o] - vec4<f32>(mean); v += d.x * d.x; v += d.y * d.y; v += d.z * d.z; v += d.w * d.w; }
  let inv = 1.0 / sqrt(v / 96.0 + 1e-5);
  for (var o = 0u; o < W4; o++) { (*dst)[o] = ((*src)[o] - vec4<f32>(mean)) * inv * W[gOff + o] + W[bOff + o]; }
}

@compute @workgroup_size(${WORKGROUP})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  let n = P.n;
  if (i >= n) { return; }
  var a = array<vec4<f32>, 24>();
  var b = array<vec4<f32>, 24>();
  var r = array<vec4<f32>, 24>();
  var acc = array<vec4<f32>, 16>();
  // neighbour mean of LayerNorm1 (plane 1), the vertex itself included
  let cnt = MV[i * 16u + 3u];
  for (var k = 0u; k < cnt; k++) {
    let u = MV[i * 16u + 4u + k];
    for (var o = 0u; o < W4; o++) { a[o] += H[(n + u) * W4 + o]; }
  }
  let invc = 1.0 / f32(max(1u, cnt));
  for (var o = 0u; o < W4; o++) { a[o] = a[o] * invc; }
  // r = h0 + P(mean)
  for (var o = 0u; o < W4; o++) { b[o] = W[OFF4_BLOCKS_0_PROJECTION_BIAS + o]; }
  for (var k = 0u; k < WIDTH; k++) {
    let ak = a[k >> 2u][k & 3u];
    for (var o = 0u; o < W4; o++) { b[o] += ak * W[OFF4_BLOCKS_0_PROJECTION_WEIGHT + k * W4 + o]; }
  }
  for (var o = 0u; o < W4; o++) { r[o] = H[i * W4 + o] + b[o]; }
  layerNorm(&r, &a, OFF4_BLOCKS_0_NORM2_WEIGHT, OFF4_BLOCKS_0_NORM2_BIAS);
  // M2(gelu(M1(a))) in chunks of 64 hidden units, accumulated into b
  for (var o = 0u; o < W4; o++) { b[o] = W[OFF4_BLOCKS_0_MLP_2_BIAS + o]; }
  for (var c = 0u; c < 6u; c++) {
    for (var o = 0u; o < 16u; o++) { acc[o] = W[OFF4_BLOCKS_0_MLP_0_BIAS + c * 16u + o]; }
    for (var k = 0u; k < WIDTH; k++) {
      let ak = a[k >> 2u][k & 3u];
      for (var o = 0u; o < 16u; o++) { acc[o] += ak * W[OFF4_BLOCKS_0_MLP_0_WEIGHT + k * 96u + c * 16u + o]; }
    }
    for (var q4 = 0u; q4 < 16u; q4++) {
      let gv = gelu4(acc[q4]);
      for (var l = 0u; l < 4u; l++) {
        let gq = gv[l];
        let row = OFF4_BLOCKS_0_MLP_2_WEIGHT + (c * 64u + q4 * 4u + l) * W4;
        for (var o = 0u; o < W4; o++) { b[o] += gq * W[row + o]; }
      }
    }
  }
  for (var o = 0u; o < W4; o++) { r[o] += b[o]; }
  layerNorm(&r, &a, OFF4_OUTPUT_NORM_WEIGHT, OFF4_OUTPUT_NORM_BIAS);
  for (var o = 0u; o < W4; o++) { H[(2u * n + i) * W4 + o] = a[o]; }
  // direction head
  for (var o = 0u; o < W4; o++) { b[o] = W[OFF4_DIRECTION_HEAD_0_BIAS + o]; }
  for (var k = 0u; k < WIDTH; k++) {
    let ak = a[k >> 2u][k & 3u];
    for (var o = 0u; o < W4; o++) { b[o] += ak * W[OFF4_DIRECTION_HEAD_0_WEIGHT + k * W4 + o]; }
  }
  var d = vec3<f32>(wf(OFF_DIRECTION_HEAD_2_BIAS), wf(OFF_DIRECTION_HEAD_2_BIAS + 1u), wf(OFF_DIRECTION_HEAD_2_BIAS + 2u));
  for (var k = 0u; k < WIDTH; k++) {
    let s = silu(b[k >> 2u][k & 3u]);
    d += s * vec3<f32>(wf(OFF_DIRECTION_HEAD_2_WEIGHT + k * 3u), wf(OFF_DIRECTION_HEAD_2_WEIGHT + k * 3u + 1u), wf(OFF_DIRECTION_HEAD_2_WEIGHT + k * 3u + 2u));
  }
  C[5u * n + i] = vec4<f32>(tanhs(d.x), tanhs(d.y), tanhs(d.z), 0.0);
}
`;

/** One invocation per group of 64 vertices: its rows of plane 2 of H summed in order into its slot of G. */
export const POOL = /* wgsl */ `
${PARAMS}
${NN_STORAGE_H}
${NN_STORAGE_G}
const WIDTH: u32 = ${NET_WIDTH}u;
const POOL_GROUP: u32 = ${POOL_GROUP}u;
const G_POOL: u32 = 16u;

@compute @workgroup_size(${WORKGROUP})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let g = gid.x;
  let n = P.n;
  let first = g * POOL_GROUP;
  if (first >= n) { return; }
  let last = min(n, first + POOL_GROUP);
  for (var o = 0u; o < WIDTH / 4u; o++) {
    var s = vec4<f32>(0.0);
    for (var v = first; v < last; v++) { s += H[(2u * n + v) * (WIDTH / 4u) + o]; }
    G[G_POOL + g * WIDTH + o * 4u] = s.x;
    G[G_POOL + g * WIDTH + o * 4u + 1u] = s.y;
    G[G_POOL + g * WIDTH + o * 4u + 2u] = s.z;
    G[G_POOL + g * WIDTH + o * 4u + 3u] = s.w;
  }
}
`;

/** One invocation: the slots summed in order, the mean, the scale head, and the new log_scale into G[3..5]. */
export const SCALE = /* wgsl */ `
${PARAMS}
${NN_STORAGE_W}
${NN_STORAGE_G}
${NN_COMMON}

@compute @workgroup_size(1)
fn main() {
  let n = P.n;
  let groups = (n + POOL_GROUP - 1u) / POOL_GROUP;
  var pooled = array<f32, 96>();
  for (var g = 0u; g < groups; g++) {
    for (var o = 0u; o < WIDTH; o++) { pooled[o] += G[G_POOL + g * WIDTH + o]; }
  }
  let invn = 1.0 / f32(max(1u, n));
  var t = array<f32, 96>();
  for (var o = 0u; o < WIDTH; o++) { t[o] = wf(OFF_SCALE_HEAD_0_BIAS + o); }
  for (var k = 0u; k < WIDTH; k++) {
    let pk = pooled[k] * invn;
    for (var o = 0u; o < WIDTH; o++) { t[o] += pk * wf(OFF_SCALE_HEAD_0_WEIGHT + k * WIDTH + o); }
  }
  var c = vec3<f32>(wf(OFF_SCALE_HEAD_2_BIAS), wf(OFF_SCALE_HEAD_2_BIAS + 1u), wf(OFF_SCALE_HEAD_2_BIAS + 2u));
  for (var k = 0u; k < WIDTH; k++) {
    let s = silu(t[k]);
    c += s * vec3<f32>(wf(OFF_SCALE_HEAD_2_WEIGHT + k * 3u), wf(OFF_SCALE_HEAD_2_WEIGHT + k * 3u + 1u), wf(OFF_SCALE_HEAD_2_WEIGHT + k * 3u + 2u));
  }
  for (var a = 0u; a < 3u; a++) {
    let step = 2.0 * tanhs(c[a] / 2.0) - 1.0;
    G[G_LOG + a] = max(G[G_LOG + a] + step, -20.0);
  }
}
`;

/** Per vertex: prop = cand + exp(log_scale) * dir, pins to their targets; last_update = prop - cand, last_grad = grad, cand = prop. */
export const APPLY = /* wgsl */ `
${PARAMS}
${NN_STORAGE_MV}
${NN_STORAGE_C}
@group(0) @binding(5) var<storage, read> PIN: array<vec4<f32>>;
${NN_STORAGE_G}

@compute @workgroup_size(${WORKGROUP})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  let n = P.n;
  if (i >= n) { return; }
  let cand = C[i].xyz;
  var prop = cand + exp(vec3<f32>(G[3], G[4], G[5])) * C[5u * n + i].xyz;
  let slot = MV[i * 16u + 2u];
  if (slot != 0xffffffffu) { prop = PIN[slot].xyz; }
  C[4u * n + i] = vec4<f32>(prop - cand, 0.0);
  C[3u * n + i] = C[2u * n + i];
  C[i] = vec4<f32>(prop, 0.0);
}
`;

export const KERNEL_SOURCES = { aero: AERO, prepare: PREPARE, grad: GRAD, finish: FINISH, reduce: REDUCE, encode: ENCODE, block: BLOCK, pool: POOL, scale: SCALE, apply: APPLY } as const;
export type KernelName = keyof typeof KERNEL_SOURCES;
