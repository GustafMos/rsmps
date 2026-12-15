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
  return PACKED_LAYOUT.map((t) => `const OFF_${t.name.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}: u32 = ${t.offset}u;`).join('\n');
}

const PARAMS = /* wgsl */ `
struct Params {
  n: u32, nFaces: u32, nHinges: u32, nCol: u32,
  dt: f32, damp: f32, gStep: f32, eps: f32,
  gravity: vec4<f32>,
  mu: f32, bulk: f32, slope: f32, friction: f32,
  bodyR: f32, bodyK: f32, airCd: f32, airCl: f32,
  facesOff: u32, hingesOff: u32, incTriOff: u32, incHingeOff: u32,
  aero: u32, nPins: u32, pad0: u32, pad1: u32,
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
  let p0 = area * (P.mu * f0 + 2.0 * d * cross(f1, c));
  let p1 = area * (P.mu * f1 + 2.0 * d * cross(c, f0));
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

export const KERNEL_SOURCES = { aero: AERO, prepare: PREPARE, grad: GRAD, finish: FINISH } as const;
export type KernelName = keyof typeof KERNEL_SOURCES;
