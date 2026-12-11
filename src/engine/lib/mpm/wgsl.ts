/**
 * MPM solver: the compute shaders (MLS-MPM, APIC transfer, optional FLIP blend, quadratic B-splines).
 *
 * Buffers (one record = vec4f slots; all particle buffers are indexed by particle i):
 *   pv  [2i] = pos xyz, size            [2i+1] = vel xyz, age
 *   md  [2i] = mat (type a b c)         [2i+1] = damage/Jp, (spare x3: part 2 "material change" state)
 *   cf  [6i+0..2] = C columns, .w = Kirchhoff stress xx yy zz      [6i+3..5] = F columns, .w = stress xy xz yz
 *   ga  [8n+k] = atomic<i32> fixed point per grid node n: momentum xyz, mass, force-impulse xyz, pad
 *   gv  [2n] = new velocity (after forces)    [2n+1] = velocity before forces (FLIP)
 * Sparse grid (default): the same buffers, but `ga` / `gv` hold only the pool of active 4 x 4 x 4 blocks (cell = slot * 64 + local), found
 * through a block table; one substep = mark, p2g, grid (indirect over the active blocks), g2p. Dense fallback: p2g, grid, g2p. The grid pass also zeroes the atomics it read, so there is no separate clear pass and the grid is all
 * zero between steps (so a snapshot never needs it). Masses and stresses are per volume (density, rho c^2), so particle volume never
 * appears: every particle is assumed to cover (dx/2)^3 (2 per cell per axis), times its own volume scale in md[2i+1].y (1 unless the
 * grid is coarser than the particles' spacing allows). The scale multiplies both the mass and the stress impulse in p2g.
 * Atomic adds on integers are order independent: the run is deterministic.
 */
import { MAX_THINGS, RECORD_V4, THING_V4 } from './things';
import { CHANGE_AGE, CHANGE_HIT, CHANGE_SPEED, CHANGE_STRETCH, MAT_COUNT, MAT_DEFAULT_AB, MAT_DENSITY, MAT_SET_COLOR, SNOW_H_MAX } from './spec';

export const UNIFORM_BYTES = 9 * 16;
const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));

const HEAD = /* wgsl */ `
struct U {
  head: vec4u,  // count, gx, gy, gz
  lo: vec4f,    // grid origin xyz, dx
  a: vec4f,     // dt, wave speed, floorY, floorOn
  g: vec4f,     // gravity xyz, floor friction
  bmin: vec4f,  // particle box min xyz, anyFlip (1 = forces go in their own channels)
  bmax: vec4f,  // particle box max xyz, speed limit
  sp: vec4u,    // sparse grid: pool blocks, blocks along x, y, z (4 x 4 x 4 cells each)
  rest: vec4u,  // resting particles: on (1), step the submit started at, calm substeps before a block sleeps, 0
  rv: vec4f,    // resting particles: still speed of solids, of liquid, 0, 0
}
const S: f32 = 32768.0;
const DENS = array<f32, ${MAT_COUNT}>(${MAT_DENSITY.map(f).join(', ')});
fn pindex(gid: vec3u, nwg: vec3u) -> u32 { return gid.y * (nwg.x * 64u) + gid.x; }
fn fin(x: f32) -> bool { return (bitcast<u32>(x) & 0x7f800000u) != 0x7f800000u; }
fn nodeIndex(n: vec3i, g: vec3u) -> u32 { return u32(n.x) + g.x * (u32(n.y) + g.y * u32(n.z)); }
fn weights(fx: vec3f) -> array<vec3f, 3> {
  return array<vec3f, 3>(0.5 * (1.5 - fx) * (1.5 - fx), 0.75 - (fx - 1.0) * (fx - 1.0), 0.5 * (fx - 0.5) * (fx - 0.5));
}
`;

const COMMON_MATERIAL = /* wgsl */ `
fn typeOf(m: vec4f) -> i32 { return clamp(i32(m.x + 0.5), 0, ${MAT_COUNT - 1}); }
fn speedOf(t: i32, a: f32, cs: f32) -> f32 {
  if (t == 1) { return 0.85 * cs; }
  if (t == 2) { return (0.3 + 0.5 * a) * cs; }
  if (t == 3) { return (0.3 + 0.7 * a) * cs; }
  if (t == 4) { return (0.5 + 0.5 * a) * cs; }
  if (t == 5) { return (0.2 + 0.4 * a) * cs; }
  return 0.8 * cs;
}
/** FLIP blend of a material (liquid only for now). */
fn flipOf(t: i32, a: f32) -> f32 { return select(0.0, clamp(a, 0.0, 1.0) * 0.97, t == 0); }
`;

/**
 * Sparse grid (see docs/MATERIALS.md): the grid is cut into blocks of 4 x 4 x 4 cells and only the blocks that hold material exist. A
 * block table (one u32 per block of the whole box) says where a block lives in the pool: (epoch << 17) | (slot + 1). An entry whose
 * epoch is not the current one is stale (so the table is never cleared, only now and then when the 15 bit epoch wraps). The mark pass
 * gives every block a particle touches a slot; p2g, the grid pass and g2p then work on slots. A cell's maths depends only on the cell,
 * never on its slot, so the result does not depend on the order the slots were handed out.
 */
const sparseFns = (atomic: boolean) => /* wgsl */ `
const NONE: u32 = 0xffffffffu;
fn blockSlot(bb: vec3i) -> u32 {
  let key = u32(bb.x) + u.sp.y * (u32(bb.y) + u.sp.z * u32(bb.z));
  let v = ${atomic ? 'atomicLoad(&bt[8u + key])' : 'bt[8u + key]'} & 0x1ffffu;
  return select(NONE, v - 1u, v != 0u && v < 0x1fffeu);
}
`;
/** Like blockSlot, but only a block listed in the epoch `e` counts (a particle that did not mark its blocks cannot trust an old entry). */
const liveSlotFn = /* wgsl */ `
fn blockSlotLive(bb: vec3i, e: u32) -> u32 {
  let key = u32(bb.x) + u.sp.y * (u32(bb.y) + u.sp.z * u32(bb.z));
  let w = bt[8u + key];
  let v = w & 0x1ffffu;
  return select(NONE, v - 1u, (w >> 17u) == e && v != 0u && v < 0x1fffeu);
}
`;
/** Fills sl[0..8): the pool slots of the (up to 2 x 2 x 2) blocks the stencil at `base` touches. */
const SPARSE_FILL = /* wgsl */ `
  var sl: array<u32, 8>;
  let b0 = base >> vec3u(2u);
  let b1 = (base + vec3i(2)) >> vec3u(2u);
  for (var k = 0u; k < 8u; k++) {
    let bb = b0 + vec3i(i32(k & 1u), i32((k >> 1u) & 1u), i32(k >> 2u));
    sl[k] = NONE;
    if (all(bb <= b1)) { sl[k] = blockSlot(bb); }
  }
`;
/** Defines `cidx`, the pool cell of stencil node (ia, ib, ic); a node in a block with no slot (pool full) is skipped. */
const cellCode = (sparse: boolean) =>
  sparse
    ? /* wgsl */ `
        let nb = base + vec3i(ia, ib, ic);
        let sb = (nb >> vec3u(2u)) - b0;
        let slot = sl[u32(sb.x + 2 * sb.y + 4 * sb.z)];
        if (slot == NONE) { continue; }
        let cidx = slot * 64u + u32(nb.x & 3) + 4u * u32(nb.y & 3) + 16u * u32(nb.z & 3);`
    : 'let cidx = nodeIndex(base + vec3i(ia, ib, ic), gdim);';

const p2gShader = (sparse: boolean, rest = false) => /* wgsl */ `${HEAD}${COMMON_MATERIAL}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> pv: array<vec4f>;
@group(0) @binding(2) var<storage, read> md: array<vec4f>;
@group(0) @binding(3) var<storage, read> cf: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> ga: array<atomic<i32>>;
${sparse ? '@group(0) @binding(5) var<storage, read> bt: array<u32>;' : ''}
${sparse ? sparseFns(false) : ''}
${rest ? '//REST_DECL' : ''}

fn fx(x: f32) -> i32 { return i32(clamp(floor(x * S + 0.5), -1.6e7, 1.6e7)); }

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let i = pindex(gid, nwg);
  if (i >= u.head.x) { return; }
  ${rest ? '//REST_P2G' : ''}
  let a = pv[2u * i];
  let b = pv[2u * i + 1u];
  let c0 = cf[6u * i];
  let c1 = cf[6u * i + 1u];
  let c2 = cf[6u * i + 2u];
  let t3 = cf[6u * i + 3u];
  let t4 = cf[6u * i + 4u];
  let t5 = cf[6u * i + 5u];
  let sane = a.x + a.y + a.z + b.x + b.y + b.z + c0.x + c0.y + c0.z + c1.x + c1.y + c1.z + c2.x + c2.y + c2.z + c0.w + c1.w + c2.w + t3.w + t4.w + t5.w;
  if (!fin(sane)) { return; }
  // md[2i+1].y = the volume this particle covers, in units of (dx/2)^3 (1 for the usual 2 particles per cell per axis)
  let vs = clamp(md[2u * i + 1u].y, 0.002, 64.0);
  let rho = DENS[typeOf(md[2u * i])] * vs;
  let C = mat3x3f(c0.xyz, c1.xyz, c2.xyz);
  let tau = mat3x3f(vec3f(c0.w, t3.w, t4.w), vec3f(t3.w, c1.w, t5.w), vec3f(t4.w, t5.w, c2.w));
  let dx = u.lo.w;
  let dt = u.a.x;
  let sep = u.bmin.w > 0.5;
  let gdim = u.head.yzw;
  let q = (a.xyz - u.lo.xyz) / dx;
  let base = vec3i(floor(q - 0.5));
  let f0 = q - vec3f(base);
  let w = weights(f0);
  let k = -dt * 4.0 / (dx * dx);
  ${sparse ? 'if (any(base < vec3i(0)) || any(base + vec3i(2) >= vec3i(gdim))) { return; }' : ''}
  ${sparse ? SPARSE_FILL : ''}
  for (var ia = 0; ia < 3; ia++) {
    for (var ib = 0; ib < 3; ib++) {
      for (var ic = 0; ic < 3; ic++) {
        let wt = w[ia].x * w[ib].y * w[ic].z;
        let dpos = (vec3f(f32(ia), f32(ib), f32(ic)) - f0) * dx;
        ${cellCode(sparse)}
        let node = cidx * 8u;
        let mom = rho * wt * (b.xyz + C * dpos);
        let imp = (k * wt * vs) * (tau * dpos);
        let m = rho * wt;
        if (sep) {
          atomicAdd(&ga[node], fx(mom.x));
          atomicAdd(&ga[node + 1u], fx(mom.y));
          atomicAdd(&ga[node + 2u], fx(mom.z));
          atomicAdd(&ga[node + 4u], fx(imp.x));
          atomicAdd(&ga[node + 5u], fx(imp.y));
          atomicAdd(&ga[node + 6u], fx(imp.z));
        } else {
          let all = mom + imp;
          atomicAdd(&ga[node], fx(all.x));
          atomicAdd(&ga[node + 1u], fx(all.y));
          atomicAdd(&ga[node + 2u], fx(all.z));
        }
        atomicAdd(&ga[node + 3u], fx(m));
      }
    }
  }
}
`;
export const P2G = p2gShader(false);

/** One workgroup per block of 64 cells (dispatched indirectly over the active block list) when sparse; one thread per cell otherwise. */
const gridShader = (sparse: boolean, rest = false) => /* wgsl */ `${HEAD}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read_write> ga: array<atomic<i32>>;
@group(0) @binding(2) var<storage, read_write> gv: array<vec4f>;
${sparse ? '@group(0) @binding(7) var<storage, read> list: array<u32>;' : ''}

@compute @workgroup_size(64)
fn main(${sparse ? '@builtin(workgroup_id) wid: vec3u, @builtin(local_invocation_index) li: u32' : '@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u'}) {
  ${
    sparse
      ? `let g = u.head.yzw;
  let key = list[wid.x];
  let ix = (key % u.sp.y) * 4u + (li & 3u);
  let iy = ((key / u.sp.y) % u.sp.z) * 4u + ((li >> 2u) & 3u);
  let iz = (key / (u.sp.y * u.sp.z)) * 4u + (li >> 4u);
  let n = wid.x * 64u + li;
  if (ix >= g.x || iy >= g.y || iz >= g.z) {
    gv[2u * n] = vec4f(0.0);
    gv[2u * n + 1u] = vec4f(0.0);
    return;
  }`
      : `let n = pindex(gid, nwg);
  let g = u.head.yzw;
  if (n >= g.x * g.y * g.z) { return; }
  let ix = n % g.x;
  let iy = (n / g.x) % g.y;
  let iz = n / (g.x * g.y);`
  }
  let o = n * 8u;
  let mx = f32(atomicLoad(&ga[o])) / S;
  let my = f32(atomicLoad(&ga[o + 1u])) / S;
  let mz = f32(atomicLoad(&ga[o + 2u])) / S;
  let m3 = f32(atomicLoad(&ga[o + 3u])) / S;
  ${rest ? 'let m = m3 + f32(atomicLoad(&ga[o + 7u])) / S;' : 'let m = m3;'}
  let fxx = f32(atomicLoad(&ga[o + 4u])) / S;
  let fyy = f32(atomicLoad(&ga[o + 5u])) / S;
  let fzz = f32(atomicLoad(&ga[o + 6u])) / S;
  for (var j = 0u; j < ${rest ? '8u' : '7u'}; j++) { atomicStore(&ga[o + j], 0); }
  if (m < 1e-3) {
    gv[2u * n] = vec4f(0.0);
    gv[2u * n + 1u] = vec4f(0.0);
    return;
  }
  let v0 = vec3f(mx, my, mz) / m;
  var v = v0 + vec3f(fxx, fyy, fzz) / m + u.a.x * u.g.xyz;
  let vmax = u.bmax.w;
  v = clamp(v, vec3f(-vmax), vec3f(vmax));
  // floor plane: Coulomb friction (slip when the friction is 0)
  let ny = u.lo.y + f32(iy) * u.lo.w;
  if (u.a.w > 0.5 && ny <= u.a.z && v.y < 0.0) {
    let vn = -v.y;
    let vt = vec2f(v.x, v.z);
    let len = length(vt);
    var s = 0.0;
    if (len > 1e-7) { s = max(0.0, 1.0 - u.g.w * vn / len); }
    v = vec3f(vt.x * s, 0.0, vt.y * s);
  }
  //THINGS_APPLY
  // box walls: slip, nothing moves outward
  if (ix <= 2u) { v.x = max(v.x, 0.0); }
  if (ix + 3u >= g.x) { v.x = min(v.x, 0.0); }
  if (iy <= 2u) { v.y = max(v.y, 0.0); }
  if (iy + 3u >= g.y) { v.y = min(v.y, 0.0); }
  if (iz <= 2u) { v.z = max(v.z, 0.0); }
  if (iz + 3u >= g.z) { v.z = min(v.z, 0.0); }
  ${
    rest
      ? `// sleeping particles give the grid mass (channel 7, the awake mass stays alone in channel 3) and their frozen stress. A node that is
  // mostly sleeper mass is held still (a sleeping pile is a wall for the awake material), fading in as the awake share drops under a half.
  // Awake material that moves wakes the block before it gets here (g2p stamps the neighbour blocks it is at the edge of)
  let fa = m3 / m;
  var v0s = v0;
  if (fa < 0.5) {
    v = v * (2.0 * fa);
    v0s = v0 * (2.0 * fa);
  }
  gv[2u * n] = vec4f(v, 0.0);
  gv[2u * n + 1u] = vec4f(v0s, 0.0);`
      : `gv[2u * n] = vec4f(v, 0.0);
  gv[2u * n + 1u] = vec4f(v0, 0.0);`
  }
}
`;
export const GRID = gridShader(false);

const SVD = /* wgsl */ `
struct Svd { u: mat3x3f, s: vec3f, v: mat3x3f }

fn givens(a: mat3x3f, p: i32, q: i32) -> mat3x3f {
  var g = mat3x3f(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0);
  let apq = a[q][p];
  if (abs(apq) < 1e-24) { return g; }
  let th = (a[q][q] - a[p][p]) / (2.0 * apq);
  let t = select(-1.0, 1.0, th >= 0.0) / (abs(th) + sqrt(th * th + 1.0));
  let c = 1.0 / sqrt(t * t + 1.0);
  let s = t * c;
  g[p][p] = c;
  g[q][q] = c;
  g[q][p] = s;
  g[p][q] = -s;
  return g;
}

fn perp(u: vec3f) -> vec3f {
  let ax = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(u.x) > 0.9);
  return normalize(cross(u, ax));
}

/** F = U diag(s) V^T with U and V rotations; s may be negative in its last entry (an inverted F). Jacobi on F^T F, fixed sweeps. */
fn svd(F: mat3x3f) -> Svd {
  var A = transpose(F) * F;
  var V = mat3x3f(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0);
  for (var sweep = 0; sweep < 4; sweep++) {
    var g = givens(A, 0, 1);
    A = transpose(g) * A * g;
    V = V * g;
    g = givens(A, 0, 2);
    A = transpose(g) * A * g;
    V = V * g;
    g = givens(A, 1, 2);
    A = transpose(g) * A * g;
    V = V * g;
  }
  var l = vec3f(A[0][0], A[1][1], A[2][2]);
  var v0 = V[0];
  var v1 = V[1];
  if (l.x < l.y) { let t = l.x; l.x = l.y; l.y = t; let tv = v0; v0 = v1; v1 = tv; }
  var v2 = V[2];
  if (l.x < l.z) { let t = l.x; l.x = l.z; l.z = t; let tv = v0; v0 = v2; v2 = tv; }
  if (l.y < l.z) { let t = l.y; l.y = l.z; l.z = t; let tv = v1; v1 = v2; v2 = tv; }
  v2 = cross(v0, v1);
  let fv0 = F * v0;
  let fv1 = F * v1;
  let fv2 = F * v2;
  let n0 = length(fv0);
  var u0 = select(vec3f(1.0, 0.0, 0.0), fv0 / max(n0, 1e-30), n0 > 1e-9);
  var r1 = fv1 - dot(fv1, u0) * u0;
  let n1 = length(r1);
  let u1 = select(perp(u0), r1 / max(n1, 1e-30), n1 > 1e-9);
  let u2 = cross(u0, u1);
  let s = vec3f(dot(fv0, u0), dot(fv1, u1), dot(fv2, u2));
  return Svd(mat3x3f(u0, u1, u2), s, mat3x3f(v0, v1, v2));
}
fn sdiag(a: vec3f) -> mat3x3f { return mat3x3f(a.x, 0.0, 0.0, 0.0, a.y, 0.0, 0.0, 0.0, a.z); }
fn ident() -> mat3x3f { return mat3x3f(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0); }
fn det3(m: mat3x3f) -> f32 { return dot(m[0], cross(m[1], m[2])); }
fn trace3(m: mat3x3f) -> f32 { return m[0][0] + m[1][1] + m[2][2]; }
fn absSum(m: mat3x3f) -> f32 { let r = abs(m[0]) + abs(m[1]) + abs(m[2]); return r.x + r.y + r.z; }
/** Lame parameters (mu, lambda) of a material with density rho and p-wave speed c (so lambda + 2 mu = rho c^2) and Poisson ratio nu. */
fn lame(rho: f32, c: f32, nu: f32) -> vec2f {
  let k2 = rho * c * c;
  let la = k2 * nu / (1.0 - nu);
  return vec2f((k2 - la) * 0.5, la);
}
`;

const g2pShader = (sparse: boolean, rest = false) => /* wgsl */ `${HEAD}${COMMON_MATERIAL}${SVD}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read_write> pv: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> md: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> cf: array<vec4f>;
@group(0) @binding(4) var<storage, read> gv: array<vec4f>;
// mt[i] = matTo (what it turns into, see spec.ts), col[i] = the point colour (rewritten when a particle changes and asks to be recoloured)
@group(0) @binding(5) var<storage, read_write> mt: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> col: array<vec4f>;
${sparse ? '@group(0) @binding(8) var<storage, read_write> bt: array<atomic<u32>>;' : ''}
${rest ? '@group(0) @binding(9) var<storage, read_write> bs: array<atomic<u32>>;' : ''}
${sparse ? sparseFns(true) : ''}
//CTR_DECL
const DEFAB = array<vec2f, ${MAT_COUNT}>(${MAT_DEFAULT_AB.map((p) => `vec2f(${f(p[0])}, ${f(p[1])})`).join(', ')});
const SETCOL = array<vec4f, ${MAT_COUNT}>(${MAT_SET_COLOR.map((c) => `vec4f(${c.map(f).join(', ')})`).join(', ')});

/** F and the stress of one step; jp = the shared damage / Jp float; pl = plastic strain made this step; st = the trial stretch (largest singular value - 1). */
struct Upd { F: mat3x3f, tau: mat3x3f, jp: f32, pl: f32, st: f32 }
fn hash01(i: u32) -> f32 {
  var x = i * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  x = (x >> 22u) ^ x;
  return f32(x >> 8u) / 16777216.0;
}
fn dampOf(t: i32, m: vec4f) -> f32 {
  if (t == 3) { return (1.0 - m.z) * 1.5; }
  if (t == 4) { return 0.5; }
  if (t == 5) { return 0.5; }
  return 0.0;
}

fn liquid(C: mat3x3f, F: mat3x3f, rho: f32, c: f32, b: f32, dx: f32, dt: f32) -> Upd {
  // F holds diag(J^(1/3)); only J matters. No stored tension (J <= 1) so spray does not hold itself back.
  let j0 = det3(F);
  let j = clamp(j0 * det3(ident() + dt * C), 0.6, 1.0);
  let j2 = j * j;
  let p = rho * c * c * 0.25 * (1.0 / (j2 * j2) - 1.0);
  let d = 0.5 * (C + transpose(C));
  let dd = d - (trace3(d) / 3.0) * ident();
  let muv = rho * b * 0.12 * dx * c;
  let s = pow(j, 1.0 / 3.0);
  return Upd(sdiag(vec3f(s)), (-p * j) * ident() + (2.0 * muv) * dd, 1.0, 0.0, 0.0);
}

fn sand(C: mat3x3f, F: mat3x3f, rho: f32, c: f32, a: f32, b: f32, jp: f32, dt: f32) -> Upd {
  let sv = svd((ident() + dt * C) * F);
  let lm = lame(rho, c, 0.3);
  let eps = log(clamp(abs(sv.s), vec3f(1e-3), vec3f(1e3)));
  let tr = eps.x + eps.y + eps.z;
  let dev = eps - vec3f(tr / 3.0);
  let nd = length(dev);
  let sinp = sin(radians(20.0 + 25.0 * a));
  let alpha = sqrt(2.0 / 3.0) * 2.0 * sinp / (3.0 - sinp);
  var h = eps;
  var dmg = jp;
  var pl = 0.0;
  if (tr >= 0.0) {
    h = vec3f(0.0);
  } else if (nd > 1e-9) {
    let dg = nd + (3.0 * lm.y + 2.0 * lm.x) / (2.0 * lm.x) * tr * alpha - b * 0.04;
    if (dg > 0.0) {
      h = eps - dg * dev / nd;
      dmg = jp + dg;
      pl = dg;
    }
  }
  let t = 2.0 * lm.x * h + vec3f(lm.y * (h.x + h.y + h.z));
  let Um = sv.u;
  let tau = Um * sdiag(t) * transpose(Um);
  return Upd(Um * sdiag(exp(h)) * transpose(sv.v), tau, dmg, pl, abs(sv.s.x) - 1.0);
}

fn snow(C: mat3x3f, F: mat3x3f, rho: f32, c: f32, a: f32, jp: f32, dt: f32) -> Upd {
  let sv = svd((ident() + dt * C) * F);
  let s = abs(sv.s);
  let sc = clamp(s, vec3f(1.0 - 2.5e-2), vec3f(1.0 + 7.5e-3));
  let jn = clamp(jp * (s.x * s.y * s.z) / (sc.x * sc.y * sc.z), 0.6, 20.0);
  let h = clamp(exp((4.0 + 6.0 * a) * (1.0 - jn)), 0.4, ${f(SNOW_H_MAX)});
  let lm = lame(rho, c, 0.2) * h;
  let fe = sv.u * sdiag(sc) * transpose(sv.v);
  let r = sv.u * transpose(sv.v);
  let j = sc.x * sc.y * sc.z;
  return Upd(fe, (2.0 * lm.x) * (fe - r) * transpose(fe) + (lm.y * j * (j - 1.0)) * ident(), jn, 0.0, s.x - 1.0);
}

fn jelly(C: mat3x3f, F: mat3x3f, rho: f32, c: f32, dt: f32) -> Upd {
  let sv = svd((ident() + dt * C) * F);
  let sc = clamp(sv.s, vec3f(0.2), vec3f(3.0));
  let fe = sv.u * sdiag(sc) * transpose(sv.v);
  let r = sv.u * transpose(sv.v);
  let lm = lame(rho, c, 0.3);
  let j = sc.x * sc.y * sc.z;
  return Upd(fe, (2.0 * lm.x) * (fe - r) * transpose(fe) + (lm.y * j * (j - 1.0)) * ident(), 1.0, 0.0, sv.s.x - 1.0);
}

/** Metal: stiff elastic with von Mises plasticity in Hencky strain. Past the yield strain the extra is shed for good (no springing back). */
fn metal(C: mat3x3f, F: mat3x3f, rho: f32, c: f32, b: f32, jp: f32, dt: f32) -> Upd {
  let sv = svd((ident() + dt * C) * F);
  let lm = lame(rho, c, 0.3);
  let eps = log(clamp(abs(sv.s), vec3f(1e-3), vec3f(1e3)));
  let tr = eps.x + eps.y + eps.z;
  let dev = eps - vec3f(tr / 3.0);
  let nd = length(dev);
  let yield_ = 0.012 * pow(20.0, 1.0 - clamp(b, 0.0, 1.0));
  var h = eps;
  var pl = 0.0;
  if (nd > yield_) {
    pl = nd - yield_;
    h = eps - pl * dev / nd;
  }
  h = clamp(h, vec3f(-1.6), vec3f(1.1));
  let t = 2.0 * lm.x * h + vec3f(lm.y * (h.x + h.y + h.z));
  let Um = sv.u;
  return Upd(Um * sdiag(exp(h)) * transpose(sv.v), Um * sdiag(t) * transpose(Um), jp + pl, pl, abs(sv.s.x) - 1.0);
}

/** Foam: soft elastic + viscosity, and its stretch slowly relaxes (a Maxwell solid): it holds a heap for a while, then slumps. */
fn foam(C: mat3x3f, F: mat3x3f, rho: f32, c: f32, b: f32, dx: f32, dt: f32) -> Upd {
  let sv = svd((ident() + dt * C) * F);
  let lm = lame(rho, c, 0.2);
  let eps = log(clamp(abs(sv.s), vec3f(0.3), vec3f(2.5)));
  let tr = eps.x + eps.y + eps.z;
  let dev = (eps - vec3f(tr / 3.0)) * exp(-dt * (0.3 + 3.0 * (1.0 - b)));
  let h = dev + vec3f(tr / 3.0);
  let t = 2.0 * lm.x * h + vec3f(lm.y * (h.x + h.y + h.z));
  let d = 0.5 * (C + transpose(C));
  let dd = d - (trace3(d) / 3.0) * ident();
  let muv = rho * (0.1 + 0.3 * b) * dx * c;
  let Um = sv.u;
  return Upd(Um * sdiag(exp(h)) * transpose(sv.v), Um * sdiag(t) * transpose(Um) + (2.0 * muv) * dd, 1.0, 0.0, abs(sv.s.x) - 1.0);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let i = pindex(gid, nwg);
  if (i >= u.head.x) { return; }
  //CTR_STEP
  ${
    sparse
      ? `// the first particle ends the substep's bookkeeping (nothing else reads these in this pass): peak block count, count back to 0
  // for the next mark pass, next epoch
  if (i == 0u) {
    atomicMax(&bt[5], atomicLoad(&bt[0]));
    atomicStore(&bt[0], 0u);
    atomicAdd(&bt[3], 1u);${rest ? '\n    atomicAdd(&bt[7], 1u);' : ''}
  }`
      : ''
  }
  ${rest ? 'if (md[2u * i].w < -0.5) { return; }' : ''}
  let A = pv[2u * i];
  let B = pv[2u * i + 1u];
  var m = md[2u * i];
  var ex = md[2u * i + 1u];
  let xp = A.xyz;
  let vp = B.xyz;
  let dx = u.lo.w;
  let dt = u.a.x;
  let gdim = u.head.yzw;
  let q = (xp - u.lo.xyz) / dx;
  let base = vec3i(floor(q - 0.5));
  let f0 = q - vec3f(base);
  let w = weights(f0);
  var vnew = vec3f(0.0);
  var dv = vec3f(0.0);
  var c0 = vec3f(0.0);
  var c1 = vec3f(0.0);
  var c2 = vec3f(0.0);
  let ok0 = fin(xp.x + xp.y + xp.z + vp.x + vp.y + vp.z) && all(base >= vec3i(0)) && all(base + vec3i(2) < vec3i(gdim));
  if (ok0) {
    ${sparse ? SPARSE_FILL : ''}
    for (var ia = 0; ia < 3; ia++) {
      for (var ib = 0; ib < 3; ib++) {
        for (var ic = 0; ic < 3; ic++) {
          let wt = w[ia].x * w[ib].y * w[ic].z;
          ${cellCode(sparse)}
          let vn = gv[2u * cidx].xyz;
          let vo = gv[2u * cidx + 1u].xyz;
          let dpos = (vec3f(f32(ia), f32(ib), f32(ic)) - f0) * dx;
          vnew += wt * vn;
          dv += wt * (vn - vo);
          let wv = wt * vn;
          c0 += wv * dpos.x;
          c1 += wv * dpos.y;
          c2 += wv * dpos.z;
        }
      }
    }
  }
  let k4 = 4.0 / (dx * dx);
  let C = mat3x3f(c0 * k4, c1 * k4, c2 * k4);
  let t = typeOf(m);
  let rho = DENS[t];
  let cc = speedOf(t, m.y, u.a.y);
  let F = mat3x3f(cf[6u * i + 3u].xyz, cf[6u * i + 4u].xyz, cf[6u * i + 5u].xyz);
  var up: Upd;
  var changed = false;
  if (t == 0) {
    up = liquid(C, F, rho, cc, m.z, dx, dt);
  } else if (t == 1) {
    up = sand(C, F, rho, cc, m.y, m.z, ex.x, dt);
  } else if (t == 2) {
    up = snow(C, F, rho, cc, m.y, ex.x, dt);
  } else if (t == 3) {
    up = jelly(C, F, rho, cc, dt);
  } else if (t == 4) {
    up = metal(C, F, rho, cc, m.z, ex.x, dt);
  } else {
    up = foam(C, F, rho, cc, m.z, dx, dt);
  }
  // ---- material change: a particle may turn into another material, once (matTo = to, rule + 4 x recolour, threshold, spread) ----
  // Rules: 0 age (seconds), 1 speed, 2 stretch (trial singular value), 3 hit (total speed shed in knocks, in ex.z). The threshold is
  // multiplied by 1 + spread x (2 hash - 1), so with a spread the points go one by one. On firing: new type with its default sliders,
  // F back to rest (a liquid keeps its volume), damage reset, velocity kept.
  var tmt = mt[i];
  var cnew = vec4f(-1.0);
  var hitSum = ex.z;
  var plast = ex.w;
  var dmg = 0.0;
  let toId = i32(tmt.x + 0.5);
  if (tmt.x > -0.5 && toId < ${MAT_COUNT}) {
    let rule = i32(tmt.y) & 3;
    // hit: speed shed in knocks (a step that slows the particle down by more than 1.5 g would, so resting and wobbling do not count);
    // plastic strain adds on top (ex.w)
    let dvp = vnew - vp;
    let knock = length(dvp) > 1.5 * length(u.g.xyz) * dt;
    let shed = select(0.0, max(0.0, -dot(dvp, vp)) * 2.4 / (length(vp) + 0.5), knock);
    hitSum = ex.z + shed;
    plast = ex.w + up.pl;
    dmg = hitSum + 10.0 * plast;
    let lim = tmt.z * (1.0 + tmt.w * (2.0 * hash01(i) - 1.0));
    var value = 0.0;
    if (rule == ${CHANGE_AGE}) { value = B.w; }
    if (rule == ${CHANGE_SPEED}) { value = length(vnew); }
    if (rule == ${CHANGE_STRETCH}) { value = up.st; }
    if (rule == ${CHANGE_HIT}) { value = dmg; }
    if (value > lim) {
      let jv = clamp(det3(up.F), 0.6, 1.0);
      if (toId == 0) { up.F = sdiag(vec3f(pow(jv, 1.0 / 3.0))); } else { up.F = ident(); }
      up.tau = mat3x3f(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
      up.jp = 1.0;
      m = vec4f(f32(toId), DEFAB[toId], 0.0);
      if ((i32(tmt.y) & 4) != 0) { cnew = SETCOL[toId]; }
      tmt = vec4f(-1.0, 0.0, 0.0, 0.0);
      hitSum = 0.0;
      plast = 0.0;
      changed = true;
    }
  }
  // ---- end of material change ----
  let tn = typeOf(m);
  let fl = flipOf(tn, m.y);
  var vn = mix(vnew, vp + dv, fl);
  vn *= exp(-dt * dampOf(tn, m));
  var xn = xp + dt * vn;
  let xc = clamp(xn, u.bmin.xyz, u.bmax.xyz);
  if (xc.x != xn.x) { vn.x = 0.0; }
  if (xc.y != xn.y) { vn.y = 0.0; }
  if (xc.z != xn.z) { vn.z = 0.0; }
  xn = xc;
  let Cs = C * (1.0 - fl);
  let tau = up.tau;
  let sane = ok0 && fin(xn.x + xn.y + xn.z + vn.x + vn.y + vn.z + absSum(C) + absSum(up.F) + absSum(tau) + up.jp) && absSum(up.F) < 1e4;
  ${
    rest
      ? `// a particle that is not still (or just changed) keeps the block it is in awake: the block's stamp is the last substep with such a particle
  // md[2i].w counts how restless the particle has been (+2 a substep above the still speed, -1 below, at most 12): one jump of a grain
  // is not a movement, a few in a row are
  let rl = length(vn) > select(u.rv.x, u.rv.y, tn == 0);
  let rc = select(max(m.w - 1.0, 0.0), min(m.w + 2.0, 12.0), rl);
  m.w = rc;
  if (!sane || changed || rc >= 4.0) {
    let px = select(select(vec3f(0.0), xp, fin(xp.x + xp.y + xp.z)), xn, sane);
    let bq = (px - u.lo.xyz) / dx;
    let bb = vec3i(floor(bq - 0.5));
    if (all(bb >= vec3i(0)) && all(bb + vec3i(2) < vec3i(gdim))) {
      let nn = bb + vec3i(1);
      let nb = nn >> vec3u(2u);
      let lc = nn & vec3i(3);
      // its own block, and the neighbours it is at the edge of (a sleeping block keeps at least a block of calm between it and anything moving)
      let lo = vec3i(select(0, -1, lc.x == 0), select(0, -1, lc.y == 0), select(0, -1, lc.z == 0));
      let hi = vec3i(select(0, 1, lc.x == 3), select(0, 1, lc.y == 3), select(0, 1, lc.z == 3));
      let ts = atomicLoad(&bt[6]);
      for (var dz = lo.z; dz <= hi.z; dz++) {
        for (var dy = lo.y; dy <= hi.y; dy++) {
          for (var dxx = lo.x; dxx <= hi.x; dxx++) {
            let c = nb + vec3i(dxx, dy, dz);
            if (any(c < vec3i(0)) || any(c >= vec3i(i32(u.sp.y), i32(u.sp.z), i32(u.sp.w)))) { continue; }
            let sk = u32(c.x) + u.sp.y * (u32(c.y) + u.sp.z * u32(c.z));
            if (atomicLoad(&bs[sk]) < ts) { atomicMax(&bs[sk], ts); }
          }
        }
      }
    }
  }`
      : ''
  }
  if (sane) {
    pv[2u * i] = vec4f(xn, A.w);
    pv[2u * i + 1u] = vec4f(vn, B.w + dt);
    cf[6u * i] = vec4f(Cs[0], tau[0][0]);
    cf[6u * i + 1u] = vec4f(Cs[1], tau[1][1]);
    cf[6u * i + 2u] = vec4f(Cs[2], tau[2][2]);
    cf[6u * i + 3u] = vec4f(up.F[0], tau[0][1]);
    cf[6u * i + 4u] = vec4f(up.F[1], tau[0][2]);
    cf[6u * i + 5u] = vec4f(up.F[2], tau[1][2]);
    md[2u * i] = m;
    md[2u * i + 1u] = vec4f(up.jp, ex.y, hitSum, plast);
    if (changed) {
      mt[i] = tmt;
      if (cnew.w > 0.0) { col[i] = cnew; }
    }
  } else {
    // NaN guard: back to the previous place, at rest, undeformed
    let xs = clamp(select(vec3f(0.0), xp, fin(xp.x + xp.y + xp.z)), u.bmin.xyz, u.bmax.xyz);
    pv[2u * i] = vec4f(xs, A.w);
    pv[2u * i + 1u] = vec4f(0.0, 0.0, 0.0, B.w + dt);
    cf[6u * i] = vec4f(0.0);
    cf[6u * i + 1u] = vec4f(0.0);
    cf[6u * i + 2u] = vec4f(0.0);
    cf[6u * i + 3u] = vec4f(1.0, 0.0, 0.0, 0.0);
    cf[6u * i + 4u] = vec4f(0.0, 1.0, 0.0, 0.0);
    cf[6u * i + 5u] = vec4f(0.0, 0.0, 1.0, 0.0);
    md[2u * i + 1u] = vec4f(1.0, ex.yzw);
  }
}
`;
export const G2P = g2pShader(false);

/**
 * Particles -> the rows of the output textures (pos xyz size, vel xyz age), padding rows zero. `e.a` picks what is shown: 0 everything,
 * 1 liquid only, 2 everything else. The type is read from the live state (md), because a particle can change material during the run.
 * Points of the other kind get size 0 and alpha 0 (Draw Points and Liquid Surface skip them). Mode 0 leaves the colour alone (it is
 * copied straight from the colour buffer), so \`col\` is only written for modes 1 and 2.
 */
const exportShader = (rest: boolean) => /* wgsl */ `
struct E { n: u32, cap: u32, a: u32, b: u32 }
@group(0) @binding(0) var<uniform> e: E;
@group(0) @binding(1) var<storage, read> pv: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> outPos: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> outVel: array<vec4f>;
@group(0) @binding(4) var<storage, read> md: array<vec4f>;
@group(0) @binding(5) var<storage, read> col: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> outCol: array<vec4f>;
${rest ? '// resting particles: e.b = the time step (float bits); a sleeper\'s age goes on while it sleeps\n@group(0) @binding(7) var<storage, read> bt: array<u32>;\n@group(0) @binding(8) var<storage, read> cf: array<vec4f>;' : ''}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let i = gid.y * (nwg.x * 64u) + gid.x;
  if (i >= e.cap) { return; }
  if (i < e.n) {
    var p = pv[2u * i];
    var v = pv[2u * i + 1u];
    ${rest ? 'if (md[2u * i].w < -0.5) { v.w += (f32(bt[7]) - cf[6u * i].x) * bitcast<f32>(e.b); }' : ''}
    if (e.a != 0u) {
      let isLiquid = i32(md[2u * i].x + 0.5) == 0;
      let keep = select(!isLiquid, isLiquid, e.a == 1u);
      var c = col[i];
      if (!keep) { p.w = 0.0; c.a = 0.0; }
      outCol[i] = c;
    }
    outPos[i] = p;
    outVel[i] = v;
  } else {
    outPos[i] = vec4f(0.0);
    outVel[i] = vec4f(0.0);
    if (e.a != 0u) { outCol[i] = vec4f(0.0); }
  }
}
`;

export const EXPORT = exportShader(false);
export const EXPORT_REST = exportShader(true);

/**
 * What each particle is made of right now, one byte per particle, four to a word (little end first), for the cache. Reads the live
 * material state (md), so a particle that changed material is stored as what it is in that frame.
 */
export const MATPACK = /* wgsl */ `
struct E { n: u32, cap: u32, a: u32, b: u32 }
@group(0) @binding(0) var<uniform> e: E;
@group(0) @binding(1) var<storage, read> md: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> outMat: array<u32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let w = gid.y * (nwg.x * 64u) + gid.x;
  if (w * 4u >= e.cap) { return; }
  var word = 0u;
  for (var k = 0u; k < 4u; k++) {
    let i = w * 4u + k;
    if (i < e.n) { word |= (u32(clamp(md[2u * i].x + 0.5, 0.0, 255.0)) & 255u) << (8u * k); }
  }
  outMat[w] = word;
}
`;

/**
 * Playing from the cache: the same Liquid only / Everything else split as EXPORT, but the kind of each point comes from the stored
 * material bytes. \`mode\`: 1 liquid only, 2 everything else. The other kind gets size 0 and alpha 0.
 */
export const SPLIT = /* wgsl */ `
struct S { cap: u32, mode: u32, a: u32, b: u32 }
@group(0) @binding(0) var<uniform> s: S;
@group(0) @binding(1) var<storage, read> pos: array<vec4f>;
@group(0) @binding(2) var<storage, read> col: array<vec4f>;
@group(0) @binding(3) var<storage, read> mats: array<u32>;
@group(0) @binding(4) var<storage, read_write> outPos: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> outCol: array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let i = gid.y * (nwg.x * 64u) + gid.x;
  if (i >= s.cap) { return; }
  var p = pos[i];
  var c = col[i];
  let isLiquid = ((mats[i / 4u] >> (8u * (i % 4u))) & 255u) == 0u;
  let keep = select(!isLiquid, isLiquid, s.mode == 1u);
  if (!keep) { p.w = 0.0; c.a = 0.0; }
  outPos[i] = p;
  outCol[i] = c;
}
`;

/**
 * Things in the way (see things.ts). The step counter ctr (one u32) says which substep of the submit is running: the g2p pass adds one
 * at its very first particle, the grid pass of the next substep reads it, so every substep reads its own record with no extra dispatch.
 * The grid pass, for every node that holds material: world to the object's own space, sample its distance field (trilinear, 8 reads),
 * and when the node is within the skin of the surface remove the velocity into the surface, relative to the object's own velocity
 * there (Push scales that), and let go of the sliding along it by Grip.
 *   ts.head = (objects, grip, push, skin in the scene's units)       ts.th[3 o] = (field corner xyz, voxel)
 *   ts.th[3 o + 1] = (nx, ny, nz, slot start x)                      ts.th[3 o + 2] = (half thickness of an open mesh, 0, 0, 0)
 */
const THINGS_DECL = /* wgsl */ `
struct TS { head: vec4f, th: array<vec4f, ${MAX_THINGS * 3}> }
@group(0) @binding(3) var<uniform> ts: TS;
@group(0) @binding(4) var<storage, read> things: array<vec4f>;
//CTR_BIND
@group(0) @binding(6) var atlas: texture_3d<f32>;

/** (distance, gradient xyz) of object o's field at the local point p; distance 1e9 outside its box. */
fn sdfAt(o: u32, p: vec3f) -> vec4f {
  let s0 = ts.th[o * 3u];
  let s1 = ts.th[o * 3u + 1u];
  let v = s0.w;
  let dims = vec3i(i32(s1.x + 0.5), i32(s1.y + 0.5), i32(s1.z + 0.5));
  let g = (p - s0.xyz) / v - vec3f(0.5);
  if (any(g < vec3f(-0.5)) || any(g > vec3f(dims) - vec3f(0.5))) { return vec4f(1e9, 0.0, 0.0, 0.0); }
  let gi = vec3i(floor(g));
  let f = g - vec3f(gi);
  let ox = i32(s1.w + 0.5);
  var c: array<f32, 8>;
  for (var k = 0; k < 8; k++) {
    let q = clamp(gi + vec3i(k & 1, (k >> 1) & 1, (k >> 2) & 1), vec3i(0), dims - vec3i(1));
    c[k] = textureLoad(atlas, vec3i(q.x + ox, q.y, q.z), 0).x;
  }
  let d = mix(mix(mix(c[0], c[1], f.x), mix(c[2], c[3], f.x), f.y), mix(mix(c[4], c[5], f.x), mix(c[6], c[7], f.x), f.y), f.z);
  let gx = mix(mix(c[1] - c[0], c[3] - c[2], f.y), mix(c[5] - c[4], c[7] - c[6], f.y), f.z) / v;
  let gy = mix(mix(c[2] - c[0], c[3] - c[1], f.x), mix(c[6] - c[4], c[7] - c[5], f.x), f.z) / v;
  let gz = mix(mix(c[4] - c[0], c[5] - c[1], f.x), mix(c[6] - c[2], c[7] - c[3], f.x), f.y) / v;
  return vec4f(d, gx, gy, gz);
}
`;

const THINGS_APPLY = /* wgsl */ `
  let cnt = u32(ts.head.x + 0.5);
  if (cnt > 0u) {
    let np = u.lo.xyz + vec3f(f32(ix), f32(iy), f32(iz)) * u.lo.w;
    let rec = //CTR_REC * ${RECORD_V4}u;
    for (var o = 0u; o < cnt; o++) {
      let r = rec + o * ${THING_V4}u;
      let r6 = things[r + 6u];
      if (r6.y < 0.5) { continue; }
      let r0 = things[r];
      let r1 = things[r + 1u];
      let r2 = things[r + 2u];
      let lp = vec3f(dot(r0.xyz, np) + r0.w, dot(r1.xyz, np) + r1.w, dot(r2.xyz, np) + r2.w);
      let sd = sdfAt(o, lp);
      let dw = sd.x * r6.x - ts.th[o * 3u + 2u].x;
      if (dw >= ts.head.w) { continue; }
      let r3 = things[r + 3u];
      let r4 = things[r + 4u];
      let r5 = things[r + 5u];
      let vo = vec3f(dot(r3.xyz, np) + r3.w, dot(r4.xyz, np) + r4.w, dot(r5.xyz, np) + r5.w) * ts.head.z;
      var nrm = r0.xyz * sd.y + r1.xyz * sd.z + r2.xyz * sd.w;
      let nl = length(nrm);
      if (nl < 1e-6) {
        v = vo;
        continue;
      }
      nrm = nrm / nl;
      let rel = v - vo;
      let vn = dot(rel, nrm);
      if (vn < 0.0) {
        v = vo + (rel - vn * nrm) * (1.0 - ts.head.y);
      }
    }
    v = clamp(v, vec3f(-vmax), vec3f(vmax));
  }
`;

/** The grid pass with things in the way: one more uniform, the records, the step counter and the distance fields. */
const CTR_BIND = '@group(0) @binding(5) var<storage, read_write> ctr: array<atomic<u32>>;';
/** With resting particles the substep counter is the global one in the block table's control words (bt[7]), minus the step the submit started at. */
const gridThings = (grid: string, rest = false) =>
  grid
    .replace('@compute', `${THINGS_DECL}\n@compute`)
    .replace('//THINGS_APPLY', THINGS_APPLY)
    .replace('//CTR_BIND', rest ? '@group(0) @binding(9) var<storage, read> bt: array<u32>;' : CTR_BIND)
    .replace('//CTR_REC', rest ? '(bt[7] - u.rest.y)' : 'atomicLoad(&ctr[0])');
export const GRID_THINGS = gridThings(GRID);
/** The g2p pass that also counts substeps. */
const g2pThings = (g2p: string, rest = false) =>
  rest ? g2p : g2p.replace('//CTR_DECL', '@group(0) @binding(7) var<storage, read_write> ctr: array<atomic<u32>>;').replace('//CTR_STEP', 'if (i == 0u) { atomicAdd(&ctr[0], 1u); }');
export const G2P_THINGS = g2pThings(G2P);

/**
 * The mark pass (sparse grid): every particle gives the blocks its 3 x 3 x 3 stencil touches a pool slot, once per substep. The first
 * particle to reach a block takes the table entry (compare-and-swap from a stale epoch to "busy"), takes the next slot from the counter
 * bt[0], lists the block in `list` and publishes the slot. Everybody else only needs to see an entry of this epoch. bt[0..8) are control
 * words (block count = x of the indirect dispatch of the grid pass, 1, 1, epoch, blocks that did not fit, peak block count), the table
 * starts at bt[8]. With a full pool the block gets
 * the "no slot" mark and p2g / g2p skip its nodes.
 */
const markBlockFn = /* wgsl */ `
fn markBlock(key: u32, e: u32) {
  loop {
    let old = atomicLoad(&bt[8u + key]);
    if ((old >> 17u) == e) { return; }
    let r = atomicCompareExchangeWeak(&bt[8u + key], old, (e << 17u) | 0x1ffffu);
    if (r.exchanged) {
      let idx = atomicAdd(&bt[0], 1u);
      if (idx < u.sp.x) {
        list[idx] = key;
        atomicStore(&bt[8u + key], (e << 17u) | (idx + 1u));
      } else {
        atomicSub(&bt[0], 1u);
        atomicAdd(&bt[4], 1u);
        atomicStore(&bt[8u + key], (e << 17u) | 0x1fffeu);
      }
      return;
    }
  }
}
`;
export const MARK = /* wgsl */ `${HEAD}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> pv: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> bt: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> list: array<u32>;
${markBlockFn}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let i = pindex(gid, nwg);
  if (i >= u.head.x) { return; }
  let xp = pv[2u * i].xyz;
  let vp = pv[2u * i + 1u].xyz;
  let gdim = u.head.yzw;
  let q = (xp - u.lo.xyz) / u.lo.w;
  let base = vec3i(floor(q - 0.5));
  let ok = fin(xp.x + xp.y + xp.z + vp.x + vp.y + vp.z) && all(base >= vec3i(0)) && all(base + vec3i(2) < vec3i(gdim));
  if (!ok) { return; }
  let e = atomicLoad(&bt[3]);
  let b0 = base >> vec3u(2u);
  let b1 = (base + vec3i(2)) >> vec3u(2u);
  for (var z = b0.z; z <= b1.z; z++) {
    for (var y = b0.y; y <= b1.y; y++) {
      for (var x = b0.x; x <= b1.x; x++) {
        markBlock(u32(x) + u.sp.y * (u32(y) + u.sp.z * u32(z)), e);
      }
    }
  }
}
`;

/**
 * Resting particles (the "Let still things rest" setting; sparse grid only).
 *  - A sleeping particle has md[2i].w = -1 (an awake one counts there how restless it has been, see g2p), velocity 0 and C = 0, keeps F and
 *    its stress. Its p2g / g2p threads do (almost) nothing and it does not list its blocks, so a block that only sleepers touch costs
 *    nothing. cf[6i].x holds the substep it fell asleep at, so its age can be made up when it wakes (or a change by age fires on time).
 *  - Per block of 4 x 4 x 4 cells (the block of the particle's nearest grid node) one word, the stamp: the last substep with a particle
 *    there that was not still (g2p: speed above the still speed for a few substeps in a row, a change of material, a broken particle; it
 *    also stamps the neighbour blocks it is at the edge of), a thing
 *    near a sleeper (p2g). A block is CALM once its stamp is `rest.z` substeps old. The mark pass sends the particles of a calm block to
 *    sleep, and wakes them all together when it is not calm any more. Nobody writes a stamp while the mark pass reads it.
 *  - Sleepers next to awake material still give the blocks the awake material lists their mass (channel 7 of the grid, the awake mass
 *    alone is channel 3) and their frozen stress, so the awake material feels the same neighbours as before. A grid node that is mostly
 *    sleeper mass is held still, fading in as the awake share drops under a half (the sleeping pile is a wall). Awake material that is
 *    moving wakes a block before it reaches it (g2p stamps the neighbour blocks a restless particle is at the edge of).
 * Control words in bt: bt[7] = substep counter read by mark / p2g / grid (g2p adds one at its first particle), bt[6] = the same + 1,
 * read by g2p only (mark adds one at its first particle): so no pass reads a word another pass of the same dispatch writes.
 */
const MARK_REST = /* wgsl */ `${HEAD}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read_write> pv: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> bt: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> list: array<u32>;
@group(0) @binding(4) var<storage, read_write> md: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> cf: array<vec4f>;
@group(0) @binding(6) var<storage, read> mt: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> bs: array<atomic<u32>>;

fn hash01(i: u32) -> f32 {
  var x = i * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  x = (x >> 22u) ^ x;
  return f32(x >> 8u) / 16777216.0;
}
${markBlockFn}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let i = pindex(gid, nwg);
  if (i >= u.head.x) { return; }
  if (i == 0u) { atomicAdd(&bt[6], 1u); }
  let t = atomicLoad(&bt[7]);
  var m = md[2u * i];
  let A = pv[2u * i];
  let xp = A.xyz;
  let asleep = m.w < -0.5;
  let gdim = u.head.yzw;
  let q = (xp - u.lo.xyz) / u.lo.w;
  let base = vec3i(floor(q - 0.5));
  var ok = fin(xp.x + xp.y + xp.z) && all(base >= vec3i(0)) && all(base + vec3i(2) < vec3i(gdim));
  if (!asleep) {
    let vp = pv[2u * i + 1u].xyz;
    ok = ok && fin(vp.x + vp.y + vp.z);
  }
  if (!ok) { return; }
  let e = atomicLoad(&bt[3]);
  let b0 = base >> vec3u(2u);
  let b1 = (base + vec3i(2)) >> vec3u(2u);
  let nn = base + vec3i(1);
  let nb = nn >> vec3u(2u);
  let hk = u32(nb.x) + u.sp.y * (u32(nb.y) + u.sp.z * u32(nb.z));
  let calm = (t - atomicLoad(&bs[hk])) >= u.rest.z;
  if (asleep) {
    var wake = !calm;
    if (calm) {
      // a pending change by age still fires on time: the age goes on while it sleeps
      let tmt = mt[i];
      if (tmt.x > -0.5 && (i32(tmt.y) & 3) == ${CHANGE_AGE}) {
        let lim = tmt.z * (1.0 + tmt.w * (2.0 * hash01(i) - 1.0));
        wake = pv[2u * i + 1u].w + (f32(t) - cf[6u * i].x) * u.a.x > lim;
      }
    }
    if (!wake) { return; }
    let B = pv[2u * i + 1u];
    let c0 = cf[6u * i];
    m.w = 0.0;
    md[2u * i] = m;
    pv[2u * i + 1u] = vec4f(0.0, 0.0, 0.0, B.w + (f32(t) - c0.x) * u.a.x);
    cf[6u * i] = vec4f(0.0, 0.0, 0.0, c0.w);
  } else if (calm) {
    let B = pv[2u * i + 1u];
    let c0 = cf[6u * i];
    let c1 = cf[6u * i + 1u];
    let c2 = cf[6u * i + 2u];
    m.w = -1.0;
    md[2u * i] = m;
    pv[2u * i + 1u] = vec4f(0.0, 0.0, 0.0, B.w);
    cf[6u * i] = vec4f(f32(t), 0.0, 0.0, c0.w);
    cf[6u * i + 1u] = vec4f(0.0, 0.0, 0.0, c1.w);
    cf[6u * i + 2u] = vec4f(0.0, 0.0, 0.0, c2.w);
    return;
  }
  for (var z = b0.z; z <= b1.z; z++) {
    for (var y = b0.y; y <= b1.y; y++) {
      for (var x = b0.x; x <= b1.x; x++) {
        markBlock(u32(x) + u.sp.y * (u32(y) + u.sp.z * u32(z)), e);
      }
    }
  }
}
`;

/**
 * p2g of a sleeping particle: nothing (it has no velocity and gives the grid no mass and no stress; the nodes it sits on are sticky, see
 * the grid pass), except that a thing close to it wakes its block (the stamp is set to now; the next mark pass lets the sleepers go).
 */
const REST_P2G = /* wgsl */ `
  if (md[2u * i].w < -0.5) {
    //REST_THINGS
    let sa = pv[2u * i];
    let st3 = cf[6u * i + 3u];
    let st4 = cf[6u * i + 4u];
    let st5 = cf[6u * i + 5u];
    let sdx = u.lo.w;
    let sgdim = u.head.yzw;
    let sq = (sa.xyz - u.lo.xyz) / sdx;
    let base = vec3i(floor(sq - 0.5));
    if (any(base < vec3i(0)) || any(base + vec3i(2) >= vec3i(sgdim))) { return; }
    let ep = bt[3];
    var sl: array<u32, 8>;
    let b0 = base >> vec3u(2u);
    let b1 = (base + vec3i(2)) >> vec3u(2u);
    for (var k = 0u; k < 8u; k++) {
      let bb = b0 + vec3i(i32(k & 1u), i32((k >> 1u) & 1u), i32(k >> 2u));
      sl[k] = NONE;
      if (all(bb <= b1)) { sl[k] = blockSlotLive(bb, ep); }
    }
    var near = false;
    for (var k = 0u; k < 8u; k++) { if (sl[k] != NONE) { near = true; } }
    if (!near) { return; }
    let svs = clamp(md[2u * i + 1u].y, 0.002, 64.0);
    let srho = DENS[typeOf(md[2u * i])] * svs;
    let stau = mat3x3f(vec3f(cf[6u * i].w, st3.w, st4.w), vec3f(st3.w, cf[6u * i + 1u].w, st5.w), vec3f(st4.w, st5.w, cf[6u * i + 2u].w));
    let f0 = sq - vec3f(base);
    let w = weights(f0);
    let k = -u.a.x * 4.0 / (sdx * sdx);
    for (var ia = 0; ia < 3; ia++) {
      for (var ib = 0; ib < 3; ib++) {
        for (var ic = 0; ic < 3; ic++) {
          let wt = w[ia].x * w[ib].y * w[ic].z;
          let dpos = (vec3f(f32(ia), f32(ib), f32(ic)) - f0) * sdx;
          ${cellCode(true)}
          let node = cidx * 8u;
          let imp = (k * wt * svs) * (stau * dpos);
          atomicAdd(&ga[node + 4u], fx(imp.x));
          atomicAdd(&ga[node + 5u], fx(imp.y));
          atomicAdd(&ga[node + 6u], fx(imp.z));
          atomicAdd(&ga[node + 7u], fx(srho * wt));
        }
      }
    }
    return;
  }`;
const REST_THINGS_DECL = /* wgsl */ `
struct TS { head: vec4f, th: array<vec4f, ${MAX_THINGS * 3}> }
@group(0) @binding(6) var<storage, read_write> bs: array<atomic<u32>>;
@group(0) @binding(7) var<uniform> ts: TS;
@group(0) @binding(8) var<storage, read> things: array<vec4f>;`;
const REST_THINGS = /* wgsl */ `
    let cnt = u32(ts.head.x + 0.5);
    if (cnt > 0u) {
      let xs = pv[2u * i].xyz;
      let rec = (bt[7] - u.rest.y) * ${RECORD_V4}u;
      for (var o = 0u; o < cnt; o++) {
        let r = rec + o * ${THING_V4}u;
        let r6 = things[r + 6u];
        if (r6.y < 0.5) { continue; }
        let r0 = things[r];
        let r1 = things[r + 1u];
        let r2 = things[r + 2u];
        let lp = vec3f(dot(r0.xyz, xs) + r0.w, dot(r1.xyz, xs) + r1.w, dot(r2.xyz, xs) + r2.w);
        let s0 = ts.th[o * 3u];
        let s1 = ts.th[o * 3u + 1u];
        let mg = 4.0 * u.lo.w / max(r6.x, 1e-6);
        if (all(lp >= s0.xyz - vec3f(mg)) && all(lp <= s0.xyz + s1.xyz * s0.w + vec3f(mg))) {
          let nn = vec3i(floor((xs - u.lo.xyz) / u.lo.w - 0.5)) + vec3i(1);
          let nb = nn >> vec3u(2u);
          atomicMax(&bs[u32(nb.x) + u.sp.y * (u32(nb.y) + u.sp.z * u32(nb.z))], bt[7]);
          break;
        }
      }
    }`;
const p2gRest = (things: boolean) => {
  let c = p2gShader(true, true).replace('//REST_P2G', REST_P2G);
  c = c.replace('//REST_DECL', liveSlotFn + (things ? REST_THINGS_DECL : ''));
  return c.replace('//REST_THINGS', things ? REST_THINGS : '');
};

/** The sparse variants (same maths, cells found through the block table). */
export const SPARSE = {
  P2G: p2gShader(true),
  GRID: gridShader(true),
  GRID_THINGS: gridThings(gridShader(true)),
  G2P: g2pShader(true),
  G2P_THINGS: g2pThings(g2pShader(true)),
  MARK,
};
/** The same with resting particles (see MARK_REST). */
export const SPARSE_REST = {
  MARK: MARK_REST,
  P2G: p2gRest(false),
  P2G_THINGS: p2gRest(true),
  GRID: gridShader(true, true),
  GRID_THINGS: gridThings(gridShader(true, true), true),
  G2P: g2pShader(true, true),
  G2P_THINGS: g2pThings(g2pShader(true, true), true),
};
