import { uncountedAlloc, settleGpu } from '../../gpu/gpu';
import { seamAt, seamFrames, smooth01 } from '../loop-seam';
/**
 * Gas: a 3D grid fluid on the GPU (compute shaders) for fire, smoke, steam and explosions.
 *
 * Fields (one cell = one `vec4f` in a storage buffer, index = i + nx * (j + ny * k), y is up):
 *   S = (smoke density, temperature, fuel, burn rate of this step)      V = (velocity xyz in CELLS per second, 0)
 * Everything is simulated in cell units (one cell = 1), so the look does not depend on the grid size or on the node's Size:
 * the node converts world units (wind in units per second) with the cell size.
 *
 * Loop seam: a gas cannot run round a loop, so with Loop seam = Blend the last frames of the loop are mixed with states of the warm-up
 * (see `gasSeam`), which costs one small pass per frame there and no extra steps. The stored state is never touched by it.
 *
 * One step (`dt = 1 / fps`, always the same, so frame k is a pure function of the settings and k):
 *   react    sources (a soft ellipsoid at the source, a burst for explosions), burning (fuel -> heat + smoke), cooling, buoyancy,
 *            wind, turbulence noise, smoke dissipation
 *   curl + confine   vorticity confinement (puts back the small swirls that advection smooths away)
 *   diverge + jacobi x N + project   pressure projection (warm-started: the pressure of the last step is the first guess)
 *   advect   velocity (semi-Lagrangian), then smoke / heat / fuel with MacCormack (sharper than plain semi-Lagrangian, clamped to what
 *            was around the sample so it cannot overshoot)
 * Burning also EXPANDS the gas (the divergence target is lowered where fuel burns), which is what throws a fireball outward.
 * Boundaries: the floor (y = 0) is solid; the sides and the top are open (pressure 0 outside, smoke outside = 0).
 *
 * Deterministic: no atomics, ping-pong buffers, integer-hash noise. Same spec + same number of steps = the same numbers.
 * The solver needs only a GPUDevice (the node's live runs and the cache job both use it); `alloc` lets the node's GPU tracker own the buffers.
 */

export interface GasBurst {
  /** Step number (frame) at which it starts and how many steps it keeps injecting. */
  frame: number;
  frames: number;
  /** Centre in cells, start radius in cells and how many cells the radius grows per step. */
  pos: [number, number, number];
  radius: number;
  grow: number;
  /** Fuel per second, temperature (max), smoke per second, outward acceleration (cells/s^2) inside the burst. */
  fuel: number;
  temp: number;
  smoke: number;
  kick: number;
}

export interface GasSpec {
  nx: number;
  ny: number;
  nz: number;
  fps: number;
  /** Steps already done before frame 0 (a fire that is already burning when the clip starts). */
  warmup: number;
  /** Source: centre (cells), radius (cells), and per second: fuel, smoke, upward push (cells/s); temperature of the source. */
  src: [number, number, number];
  srcRadius: number;
  fuelRate: number;
  srcTemp: number;
  smokeRate: number;
  srcUp: number;
  /** Fuel burns away with this rate (1/s); heat and smoke made per unit of fuel burned. */
  burnRate: number;
  heatYield: number;
  smokeYield: number;
  /** Heat loss (1/s), smoke fade (1/s), buoyancy (cells/s^2 per unit of temperature), weight of smoke (cells/s^2 per unit of density). */
  cooling: number;
  dissipation: number;
  buoyancy: number;
  weight: number;
  /** Vorticity confinement strength, expansion of burning gas, turbulence (cells/s^2). */
  vorticity: number;
  expansion: number;
  turbulence: number;
  /** Wind in cells per second (x, z) and how strongly the air follows it (1/s). */
  windX: number;
  windZ: number;
  windCoupling: number;
  burst: GasBurst | null;
  /** Points feed the gas (Smoke & Fire 3D "Burn from these points"): the fixed source is off and the emission grid (`setEmission`) is the source. Left out = off. */
  pts?: boolean;
  /** Solid things stand in the gas (Smoke & Fire 3D "Things in the fire"): `setSolid` gives the cells they fill; they act as walls. Left out = off, so old cache signatures stay valid. */
  solid?: boolean;
  /** Pressure iterations per step (even). */
  iterations: number;
}

/** Ranges of the 8-bit cache: density 0..DMAX and temperature 0..TMAX. */
export const GAS_DMAX = 4;
export const GAS_TMAX = 2;

const HEADER = /* wgsl */ `
struct Params {
  g0: vec4u,      // nx ny nz frame
  g1: vec4f,      // dt, time (s), seed, 0
  src: vec4f,     // x y z radius
  emit: vec4f,    // fuel/s, source temp, smoke/s, up push
  phys: vec4f,    // buoyancy, cooling, dissipation, burn rate
  phys2: vec4f,   // vorticity, expansion, turbulence, heat yield
  wind: vec4f,    // wx, 0, wz, coupling
  burst: vec4f,   // x y z radius (already grown)
  burst2: vec4f,  // fuel/s, temp, smoke/s, kick
  misc: vec4f,    // smoke yield, weight, burst on (0/1), source on (0/1)
  misc2: vec4f,   // points emission on (0/1), solid cells on (0/1), 0, 0
};
@group(0) @binding(0) var<uniform> P: Params;
const DMAX = ${GAS_DMAX.toFixed(1)};
const TMAX = ${GAS_TMAX.toFixed(1)};
fn dims() -> vec3i { return vec3i(i32(P.g0.x), i32(P.g0.y), i32(P.g0.z)); }
fn idx(i: i32, j: i32, k: i32) -> u32 { let d = dims(); return u32(i + d.x * (j + d.y * k)); }
fn inside(c: vec3i) -> bool { let d = dims(); return c.x >= 0 && c.y >= 0 && c.z >= 0 && c.x < d.x && c.y < d.y && c.z < d.z; }
fn cellOf(gid: vec3u) -> vec3i { return vec3i(gid); }
fn hash3(p: vec3i) -> f32 {
  var h = u32(p.x) * 374761393u + u32(p.y) * 668265263u + u32(p.z) * 2147483647u + u32(P.g1.z) * 2246822519u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  h = h ^ (h >> 16u);
  return f32(h & 16777215u) / 16777216.0;
}
fn vnoise(p: vec3f) -> f32 {
  let i = vec3i(floor(p));
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  let a = mix(mix(hash3(i), hash3(i + vec3i(1, 0, 0)), s.x), mix(hash3(i + vec3i(0, 1, 0)), hash3(i + vec3i(1, 1, 0)), s.x), s.y);
  let b = mix(mix(hash3(i + vec3i(0, 0, 1)), hash3(i + vec3i(1, 0, 1)), s.x), mix(hash3(i + vec3i(0, 1, 1)), hash3(i + vec3i(1, 1, 1)), s.x), s.y);
  return mix(a, b, s.z);
}
`;

/** Trilinear sampler of a vec4 buffer named `buf`. Outside: edge clamp for velocity, zero for smoke (floor: clamp). */
const sampler = (name: string, buf: string, zeroOutside: boolean) => /* wgsl */ `
fn ${name}_at(c: vec3i) -> vec4f {
  let d = dims();
  ${
    zeroOutside
      ? `let q = vec3i(c.x, max(c.y, 0), c.z);
  let ok = q.x >= 0 && q.z >= 0 && q.x < d.x && q.z < d.z && q.y < d.y;
  let qc = clamp(q, vec3i(0), d - vec3i(1));
  return ${buf}[idx(qc.x, qc.y, qc.z)] * select(0.0, 1.0, ok);`
      : `let qc = clamp(c, vec3i(0), d - vec3i(1));
  return ${buf}[idx(qc.x, qc.y, qc.z)];`
  }
}
fn ${name}(p: vec3f) -> vec4f {
  let b = vec3i(floor(p));
  let f = p - floor(p);
  let c000 = ${name}_at(b);
  let c100 = ${name}_at(b + vec3i(1, 0, 0));
  let c010 = ${name}_at(b + vec3i(0, 1, 0));
  let c110 = ${name}_at(b + vec3i(1, 1, 0));
  let c001 = ${name}_at(b + vec3i(0, 0, 1));
  let c101 = ${name}_at(b + vec3i(1, 0, 1));
  let c011 = ${name}_at(b + vec3i(0, 1, 1));
  let c111 = ${name}_at(b + vec3i(1, 1, 1));
  return mix(mix(mix(c000, c100, f.x), mix(c010, c110, f.x), f.y), mix(mix(c001, c101, f.x), mix(c011, c111, f.x), f.y), f.z);
}
`;

/** The solid-cell buffer of a kernel (binding `b`: one float per cell, 1 = solid) and `solidAt(c)`. Off (uniform) = nothing is solid. */
const solidDecl = (b: number) => /* wgsl */ `
@group(0) @binding(${b}) var<storage, read> Sol: array<f32>;
fn solidAt(c: vec3i) -> bool {
  if (P.misc2.y < 0.5 || !inside(c)) { return false; }
  return Sol[idx(c.x, c.y, c.z)] > 0.5;
}
`;

const WG = '@compute @workgroup_size(4, 4, 4)';
const GUARD = 'let c = cellOf(gid); if (!inside(c)) { return; } let id = idx(c.x, c.y, c.z);';

const K_REACT = /* wgsl */ `
@group(0) @binding(1) var<storage, read_write> V: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> S: array<vec4f>;
@group(0) @binding(3) var<storage, read> E: array<vec4f>;
${solidDecl(4)}
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${GUARD}
  let dt = P.g1.x;
  let time = P.g1.y;
  let pos = vec3f(c);
  var s = S[id];
  var v = V[id].xyz;
  let r = P.src.w;
  // continuous source: a soft ellipsoid (squashed in y) with a flickering strength
  if (P.misc.w > 0.5) {
    let dd = pos - P.src.xyz;
    let q = vec3f(dd.x, dd.y / 0.6, dd.z);
    let w = exp(-dot(q, q) / (r * r)) * select(0.0, 1.0, dot(q, q) < 9.0 * r * r);
    let flick = 0.7 + 0.6 * vnoise(pos * 0.45 + vec3f(0.0, 0.0, time * 7.0));
    s.z = min(2.0, s.z + P.emit.x * w * flick * dt);
    s.y = max(s.y, P.emit.y * w * (0.85 + 0.3 * flick));
    s.x = min(DMAX, s.x + P.emit.z * w * dt);
    v.y += P.emit.w * w * dt;
  }
  // points as the source: E = (strength, heat 0..1, 0, 0) per cell, splatted from the points of this frame
  if (P.misc2.x > 0.5) {
    let e = E[id];
    if (e.x > 0.0) {
      let flick = 0.7 + 0.6 * vnoise(pos * 0.45 + vec3f(0.0, 0.0, time * 7.0));
      s.z = min(2.0, s.z + P.emit.x * e.x * flick * dt);
      s.y = max(s.y, P.emit.y * e.y * (0.85 + 0.3 * flick));
      s.x = min(DMAX, s.x + P.emit.z * e.x * dt);
      v.y += P.emit.w * e.x * dt;
    }
  }
  if (P.misc.z > 0.5) {
    let dd = pos - P.burst.xyz;
    let rb = P.burst.w;
    let l2 = dot(dd, dd);
    let w = exp(-l2 / (rb * rb)) * select(0.0, 1.0, l2 < 9.0 * rb * rb);
    let n = 0.4 + 1.2 * vnoise(pos * 0.3 + vec3f(3.0, 1.0, 7.0));
    s.z = min(2.0, s.z + P.burst2.x * w * n * dt);
    s.y = max(s.y, P.burst2.y * w * n);
    s.x = min(DMAX, s.x + P.burst2.z * w * dt);
    v += normalize(dd + vec3f(0.0001)) * P.burst2.w * w * dt;
  }
  // gas that expanded last step (it burned) is thinner now
  let thin = exp(-0.5 * P.phys2.y * s.w * dt);
  s.x = s.x * thin;
  s.z = s.z * thin;
  // burning: fuel turns into heat and smoke
  let burn = s.z * (1.0 - exp(-P.phys.w * dt));
  s.z -= burn;
  s.y = min(TMAX, s.y + burn * P.phys2.w);
  s.x = min(DMAX, s.x + burn * P.misc.x);
  s.w = burn / dt;
  // cooling and smoke fade
  s.y = s.y * exp(-P.phys.y * dt);
  s.x = s.x * exp(-P.phys.z * dt);
  s.z = s.z * exp(-0.35 * dt);
  // forces
  v.y += (P.phys.x * s.y - P.misc.y * s.x) * dt;
  v.x += (P.wind.x - v.x) * P.wind.w * dt;
  v.z += (P.wind.z - v.z) * P.wind.w * dt;
  let act = clamp(s.y * 2.0 + s.x * 1.5 + s.z * 2.0, 0.0, 1.0);
  if (act > 0.001 && P.phys2.z > 0.0) {
    let tp = pos * 0.28 + vec3f(0.0, -time * 2.2, 0.0);
    let a = vec3f(vnoise(tp + vec3f(11.0, 0.0, 0.0)), vnoise(tp + vec3f(0.0, 23.0, 5.0)), vnoise(tp + vec3f(7.0, 3.0, 31.0))) - vec3f(0.5);
    v += a * (2.0 * P.phys2.z * act * dt);
  }
  // keep the outer shell clean: smoke leaves, nothing comes back in
  let d = dims();
  if (c.x == 0 || c.z == 0 || c.x == d.x - 1 || c.z == d.z - 1 || c.y == d.y - 1) { s = vec4f(0.0); }
  if (c.y == 0) { v.y = max(v.y, 0.0); }
  // inside a solid thing: no air, smoke, heat or fuel
  if (solidAt(c)) { s = vec4f(0.0); v = vec3f(0.0); }
  let sp = length(v);
  if (sp > 90.0) { v = v * (90.0 / sp); }
  s = vec4f(clamp(s.x, 0.0, DMAX), clamp(s.y, 0.0, TMAX), clamp(s.z, 0.0, 2.0), s.w);
  S[id] = s;
  V[id] = vec4f(v, 0.0);
}
`;

const K_CURL = /* wgsl */ `
@group(0) @binding(1) var<storage, read> V: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> C: array<vec4f>;
${sampler('vs', 'V', false)}
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${GUARD}
  let vx0 = vs_at(c - vec3i(1, 0, 0)).xyz; let vx1 = vs_at(c + vec3i(1, 0, 0)).xyz;
  let vy0 = vs_at(c - vec3i(0, 1, 0)).xyz; let vy1 = vs_at(c + vec3i(0, 1, 0)).xyz;
  let vz0 = vs_at(c - vec3i(0, 0, 1)).xyz; let vz1 = vs_at(c + vec3i(0, 0, 1)).xyz;
  let w = 0.5 * vec3f((vy1.z - vy0.z) - (vz1.y - vz0.y), (vz1.x - vz0.x) - (vx1.z - vx0.z), (vx1.y - vx0.y) - (vy1.x - vy0.x));
  C[id] = vec4f(w, length(w));
}
`;

const K_CONFINE = /* wgsl */ `
@group(0) @binding(1) var<storage, read> C: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> V: array<vec4f>;
@group(0) @binding(3) var<storage, read> S: array<vec4f>;
fn cm(c: vec3i) -> f32 { let q = clamp(c, vec3i(0), dims() - vec3i(1)); return C[idx(q.x, q.y, q.z)].w; }
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${GUARD}
  let s = S[id];
  let act = clamp((s.x + s.y) * 4.0, 0.0, 1.0);
  if (act < 0.001) { return; }
  let eta = 0.5 * vec3f(cm(c + vec3i(1, 0, 0)) - cm(c - vec3i(1, 0, 0)), cm(c + vec3i(0, 1, 0)) - cm(c - vec3i(0, 1, 0)), cm(c + vec3i(0, 0, 1)) - cm(c - vec3i(0, 0, 1)));
  let l = length(eta);
  if (l < 1e-5) { return; }
  let n = eta / l;
  let w = C[id].xyz;
  let f = cross(n, w) * P.phys2.x * act;
  V[id] = vec4f(V[id].xyz + f * P.g1.x, 0.0);
}
`;

const K_DIVERGE = /* wgsl */ `
@group(0) @binding(1) var<storage, read> V: array<vec4f>;
@group(0) @binding(2) var<storage, read> S: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> D: array<f32>;
${solidDecl(4)}
fn vf(c: vec3i) -> vec3f {
  if (c.y < 0 || solidAt(c)) { return vec3f(0.0); }
  let q = clamp(c, vec3i(0), dims() - vec3i(1));
  return V[idx(q.x, q.y, q.z)].xyz;
}
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${GUARD}
  let div = 0.5 * ((vf(c + vec3i(1, 0, 0)).x - vf(c - vec3i(1, 0, 0)).x) + (vf(c + vec3i(0, 1, 0)).y - vf(c - vec3i(0, 1, 0)).y) + (vf(c + vec3i(0, 0, 1)).z - vf(c - vec3i(0, 0, 1)).z));
  D[id] = select(div - P.phys2.y * S[id].w, 0.0, solidAt(c));
}
`;

const PRESSURE_AT = /* wgsl */ `
fn pf(c: vec3i, centre: f32) -> f32 {
  if (c.y < 0 || solidAt(c)) { return centre; }
  if (!inside(c)) { return 0.0; }
  return Pin[idx(c.x, c.y, c.z)];
}
`;

const K_JACOBI = /* wgsl */ `
@group(0) @binding(1) var<storage, read> Pin: array<f32>;
@group(0) @binding(2) var<storage, read> D: array<f32>;
@group(0) @binding(3) var<storage, read_write> Pout: array<f32>;
${solidDecl(4)}
${PRESSURE_AT}
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${GUARD}
  let p0 = Pin[id];
  let sum = pf(c + vec3i(1, 0, 0), p0) + pf(c - vec3i(1, 0, 0), p0) + pf(c + vec3i(0, 1, 0), p0) + pf(c - vec3i(0, 1, 0), p0) + pf(c + vec3i(0, 0, 1), p0) + pf(c - vec3i(0, 0, 1), p0);
  Pout[id] = select((sum - D[id]) / 6.0, p0, solidAt(c));
}
`;

const K_PROJECT = /* wgsl */ `
@group(0) @binding(1) var<storage, read> Pin: array<f32>;
@group(0) @binding(2) var<storage, read_write> V: array<vec4f>;
${solidDecl(3)}
${PRESSURE_AT}
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${GUARD}
  let p0 = Pin[id];
  let g = 0.5 * vec3f(pf(c + vec3i(1, 0, 0), p0) - pf(c - vec3i(1, 0, 0), p0), pf(c + vec3i(0, 1, 0), p0) - pf(c - vec3i(0, 1, 0), p0), pf(c + vec3i(0, 0, 1), p0) - pf(c - vec3i(0, 0, 1), p0));
  var v = V[id].xyz - g;
  if (c.y == 0) { v.y = max(v.y, 0.0); }
  if (solidAt(c)) { v = vec3f(0.0); }
  V[id] = vec4f(v, 0.0);
}
`;

const K_ADVV = /* wgsl */ `
@group(0) @binding(1) var<storage, read> V: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> Vout: array<vec4f>;
${solidDecl(3)}
${sampler('vs', 'V', false)}
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${GUARD}
  let v = V[id].xyz;
  let back = vec3f(c) - v * P.g1.x;
  Vout[id] = vec4f(select(vs(back).xyz * 0.9995, vec3f(0.0), solidAt(c)), 0.0);
}
`;

const K_ADVS1 = /* wgsl */ `
@group(0) @binding(1) var<storage, read> V: array<vec4f>;
@group(0) @binding(2) var<storage, read> S: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> Sh: array<vec4f>;
${sampler('ss', 'S', true)}
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${GUARD}
  let back = vec3f(c) - V[id].xyz * P.g1.x;
  Sh[id] = vec4f(ss(back).xyz, 0.0);
}
`;

const K_ADVS2 = /* wgsl */ `
@group(0) @binding(1) var<storage, read> V: array<vec4f>;
@group(0) @binding(2) var<storage, read> S: array<vec4f>;
@group(0) @binding(3) var<storage, read> Sh: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> Sout: array<vec4f>;
${solidDecl(5)}
${sampler('ss', 'S', true)}
${sampler('sh', 'Sh', true)}
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${GUARD}
  let v = V[id].xyz * P.g1.x;
  let back = vec3f(c) - v;
  let fwd = sh(vec3f(c) + v).xyz;
  let here = S[id].xyz;
  var r = Sh[id].xyz + 0.5 * (here - fwd);
  // clamp to the values around the point the sample came from
  let b = vec3i(floor(back));
  var lo = vec3f(1e9);
  var hi = vec3f(-1e9);
  for (var dz = 0; dz < 2; dz++) { for (var dy = 0; dy < 2; dy++) { for (var dx = 0; dx < 2; dx++) {
    let q = ss_at(b + vec3i(dx, dy, dz)).xyz;
    lo = min(lo, q);
    hi = max(hi, q);
  } } }
  r = clamp(r, lo, hi);
  let out = vec4f(clamp(r.x, 0.0, DMAX), clamp(r.y, 0.0, TMAX), clamp(r.z, 0.0, 2.0), S[id].w);
  Sout[id] = select(out, vec4f(0.0), solidAt(c));
}
`;

const K_PACK = /* wgsl */ `
@group(0) @binding(1) var<storage, read> S: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> Out: array<u32>;
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${GUARD}
  let s = S[id];
  let d = u32(clamp(s.x / DMAX, 0.0, 1.0) * 255.0 + 0.5);
  let t = u32(clamp(s.y / TMAX, 0.0, 1.0) * 255.0 + 0.5);
  Out[id] = d | (t << 8u);
}
`;

// The loop seam (see GasRun): states of the warm-up are kept packed (density + heat as two half floats, velocity as three signed bytes
// of the 90 cells per second limit), and a frame near the end of the loop is mixed with one of them. misc2.z = how far (k), misc2.w =
// whether there is a state to mix with (0 = it is the empty box).
const K_KEEP_S = /* wgsl */ `
@group(0) @binding(1) var<storage, read> S: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> Out: array<u32>;
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${GUARD}
  Out[id] = pack2x16float(S[id].xy);
}
`;

const K_KEEP_V = /* wgsl */ `
@group(0) @binding(1) var<storage, read> V: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> Out: array<u32>;
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${GUARD}
  Out[id] = pack4x8snorm(vec4f(V[id].xyz / 90.0, 0.0));
}
`;

const K_MIX_S = /* wgsl */ `
@group(0) @binding(1) var<storage, read> S: array<vec4f>;
@group(0) @binding(2) var<storage, read> H: array<u32>;
@group(0) @binding(3) var<storage, read_write> Out: array<vec4f>;
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${GUARD}
  let s = S[id];
  var h = vec2f(0.0);
  if (P.misc2.w > 0.5) { h = unpack2x16float(H[id]); }
  Out[id] = vec4f(mix(s.xy, h, P.misc2.z), s.zw * (1.0 - P.misc2.z));
}
`;

const K_MIX_V = /* wgsl */ `
@group(0) @binding(1) var<storage, read> V: array<vec4f>;
@group(0) @binding(2) var<storage, read> H: array<u32>;
@group(0) @binding(3) var<storage, read_write> Out: array<vec4f>;
${WG}
fn main(@builtin(global_invocation_id) gid: vec3u) {
  ${GUARD}
  let v = V[id].xyz;
  var h = vec3f(0.0);
  if (P.misc2.w > 0.5) { h = unpack4x8snorm(H[id]).xyz * 90.0; }
  Out[id] = vec4f(mix(v, h, P.misc2.z), 0.0);
}
`;

type Kernel = 'react' | 'curl' | 'confine' | 'diverge' | 'jacobi' | 'project' | 'advV' | 'advS1' | 'advS2' | 'pack' | 'keepS' | 'keepV' | 'mixS' | 'mixV';
const CODE: Record<Kernel, string> = { react: K_REACT, curl: K_CURL, confine: K_CONFINE, diverge: K_DIVERGE, jacobi: K_JACOBI, project: K_PROJECT, advV: K_ADVV, advS1: K_ADVS1, advS2: K_ADVS2, pack: K_PACK, keepS: K_KEEP_S, keepV: K_KEEP_V, mixS: K_MIX_S, mixV: K_MIX_V };

/** Most bytes of kept warm-up states one run may hold for the loop seam. */
export const SEAM_BYTES = 64 * 1024 * 1024;
/** A copy of the state at the start of the loop is kept when it is not larger than this (High quality with a tall box can be). */
export const SNAPSHOT_BYTES = 96 * 1024 * 1024;

const UNIFORM_FLOATS = 44;
/** Steps recorded into one submit: each gets its own 256-byte slot of the uniform buffer (the offset binding alignment). */
const STEP_SLOTS = 16;
const SLOT_FLOATS = 64;
const pipelines = new WeakMap<GPUDevice, Map<Kernel, GPUComputePipeline>>();

function pipelineFor(device: GPUDevice, k: Kernel): GPUComputePipeline {
  let m = pipelines.get(device);
  if (!m) pipelines.set(device, (m = new Map()));
  let p = m.get(k);
  if (!p) {
    const module = device.createShaderModule({ label: `gas-${k}`, code: HEADER + CODE[k] });
    p = device.createComputePipeline({ label: `gas-${k}`, layout: 'auto', compute: { module, entryPoint: 'main' } });
    m.set(k, p);
  }
  return p;
}

export interface GasAlloc {
  create(desc: GPUBufferDescriptor): GPUBuffer;
  destroy(buffer: GPUBuffer): void;
}

export class GasSolver {
  readonly device: GPUDevice;
  readonly spec: GasSpec;
  readonly cells: number;
  /** Steps done so far (including the warm-up). */
  steps = 0;
  private alloc: GasAlloc;
  private V: [GPUBuffer, GPUBuffer];
  private S: [GPUBuffer, GPUBuffer, GPUBuffer];
  private Pr: [GPUBuffer, GPUBuffer];
  private D: GPUBuffer;
  private C: GPUBuffer;
  /** Emission of the points (strength, heat per cell); a 16-byte stand-in when the spec has no points. */
  private E: GPUBuffer;
  /** Solid cells (one float per cell, 1 = solid); a 16-byte stand-in when the spec has none. */
  private Sol: GPUBuffer;
  private uni: GPUBuffer;
  private vi = 0;
  private si = 0;
  private groups = new Map<string, GPUBindGroup>();
  private gone = false;
  /** The state at one step (all that one step hands to the next: velocity, field, the pressure guess), see `keepSnapshot`. */
  private snap: { V: GPUBuffer; S: GPUBuffer; P: GPUBuffer; steps: number; key: string } | null = null;
  /** Packed states of the warm-up by step number, for the loop seam. */
  private kept = new Map<number, { S: GPUBuffer; V: GPUBuffer | null }>();
  private seamUni: GPUBuffer | null = null;
  private seamNone: GPUBuffer | null = null;

  constructor(device: GPUDevice, spec: GasSpec, alloc?: GasAlloc) {
    this.device = device;
    this.spec = spec;
    this.cells = spec.nx * spec.ny * spec.nz;
    this.alloc = alloc ?? uncountedAlloc(device);
    const st = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
    const mk = (bytes: number, label: string) => this.alloc.create({ size: Math.max(16, bytes), usage: st, label });
    const v4 = this.cells * 16;
    const f1 = this.cells * 4;
    this.V = [mk(v4, 'gas V0'), mk(v4, 'gas V1')];
    this.S = [mk(v4, 'gas S0'), mk(v4, 'gas S1'), mk(v4, 'gas S2')];
    this.Pr = [mk(f1, 'gas P0'), mk(f1, 'gas P1')];
    this.D = mk(f1, 'gas D');
    this.C = mk(v4, 'gas C');
    this.E = mk(spec.pts ? v4 : 16, 'gas E');
    this.Sol = mk(spec.solid ? f1 : 16, 'gas solid');
    this.uni = this.alloc.create({ size: SLOT_FLOATS * 4 * STEP_SLOTS, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'gas uniforms' });
    this.reset();
  }

  /** The current density / temperature / fuel buffer (vec4f per cell). */
  get field(): GPUBuffer {
    return this.S[this.si];
  }

  /** The current velocity buffer (vec4f per cell, xyz in cells per second). */
  get velocity(): GPUBuffer {
    return this.V[this.vi];
  }

  /** Back to the empty box at step 0 (no warm-up: `GasRun` does that). */
  reset(): void {
    const enc = this.device.createCommandEncoder({ label: 'gas reset' });
    for (const b of [...this.V, ...this.S, ...this.Pr, this.D, this.C, this.E]) enc.clearBuffer(b);
    this.device.queue.submit([enc.finish()]);
    this.vi = 0;
    this.si = 0;
    this.steps = 0;
  }

  /** The emission of the points for the next steps: `cells * 4` floats (strength, heat, 0, 0). Null = nothing emits. Ignored when the spec has no points. */
  setEmission(data: Float32Array | null): void {
    if (!this.spec.pts) return;
    this.device.queue.writeBuffer(this.E, 0, (data && data.length >= this.cells * 4 ? data.subarray(0, this.cells * 4) : new Float32Array(this.cells * 4)) as BufferSource);
  }

  /** The cells the solid things fill for the next steps: `cells` floats (1 = solid). Null = none. Ignored when the spec has no solids. */
  setSolid(grid: Float32Array | null): void {
    if (!this.spec.solid) return;
    this.device.queue.writeBuffer(this.Sol, 0, (grid && grid.length >= this.cells ? grid.subarray(0, this.cells) : new Float32Array(this.cells)) as BufferSource);
  }

  private uniforms(step: number): Float32Array {
    const s = this.spec;
    const u = new Float32Array(UNIFORM_FLOATS);
    const dv = new DataView(u.buffer);
    dv.setUint32(0, s.nx, true);
    dv.setUint32(4, s.ny, true);
    dv.setUint32(8, s.nz, true);
    dv.setUint32(12, step, true);
    const dt = 1 / s.fps;
    const b = s.burst;
    const bOn = !!b && step >= b.frame && step < b.frame + b.frames;
    const grown = b ? b.radius + b.grow * Math.max(0, step - b.frame) : 1;
    u.set([dt, step * dt, 1, 0], 4);
    u.set([s.src[0], s.src[1], s.src[2], s.srcRadius], 8);
    u.set([s.fuelRate, s.srcTemp, s.smokeRate, s.srcUp], 12);
    u.set([s.buoyancy, s.cooling, s.dissipation, s.burnRate], 16);
    u.set([s.vorticity, s.expansion, s.turbulence, s.heatYield], 20);
    u.set([s.windX, 0, s.windZ, s.windCoupling], 24);
    u.set([b?.pos[0] ?? 0, b?.pos[1] ?? 0, b?.pos[2] ?? 0, grown], 28);
    u.set([b?.fuel ?? 0, b?.temp ?? 0, b?.smoke ?? 0, b?.kick ?? 0], 32);
    u.set([s.smokeYield, s.weight, bOn ? 1 : 0, !s.pts && (s.fuelRate > 0 || s.smokeRate > 0 || s.srcUp > 0) ? 1 : 0], 36);
    u.set([s.pts ? 1 : 0, s.solid ? 1 : 0, 0, 0], 40);
    return u;
  }

  private group(kernel: Kernel, bufs: GPUBuffer[], key: string, slot = 0): GPUBindGroup {
    const k = `${kernel}|${key}|${slot}`;
    let g = this.groups.get(k);
    if (!g) {
      g = this.device.createBindGroup({
        layout: pipelineFor(this.device, kernel).getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: this.uni, offset: slot * SLOT_FLOATS * 4, size: UNIFORM_FLOATS * 4 } }, ...bufs.map((buffer, i) => ({ binding: i + 1, resource: { buffer } }))],
      });
      this.groups.set(k, g);
    }
    return g;
  }

  /** Do `n` simulation steps: up to STEP_SLOTS steps share one submit (each step reads its own uniform slot). */
  step(n = 1): void {
    const s = this.spec;
    const wg: [number, number, number] = [Math.ceil(s.nx / 4), Math.ceil(s.ny / 4), Math.ceil(s.nz / 4)];
    const iters = Math.max(2, Math.round(s.iterations / 2) * 2);
    for (let done = 0; done < n; ) {
      const batch = Math.min(STEP_SLOTS, n - done);
      const all = new Float32Array(SLOT_FLOATS * batch);
      for (let t = 0; t < batch; t++) all.set(this.uniforms(this.steps + t), t * SLOT_FLOATS);
      this.device.queue.writeBuffer(this.uni, 0, all as BufferSource);
      const enc = this.device.createCommandEncoder({ label: 'gas step' });
      const pass = enc.beginComputePass({ label: 'gas step' });
      for (let t = 0; t < batch; t++) {
        const run = (kernel: Kernel, bufs: GPUBuffer[], key: string) => {
          pass.setPipeline(pipelineFor(this.device, kernel));
          pass.setBindGroup(0, this.group(kernel, bufs, key, t));
          pass.dispatchWorkgroups(wg[0], wg[1], wg[2]);
        };
        const V = this.V[this.vi];
        const Vn = this.V[1 - this.vi];
        const S = this.S[this.si];
        const Sh = this.S[(this.si + 1) % 3];
        const So = this.S[(this.si + 2) % 3];
        const key = `${this.vi}${this.si}`;
        run('react', [V, S, this.E, this.Sol], key);
        if (s.vorticity > 0) {
          run('curl', [V, this.C], key);
          run('confine', [this.C, V, S], key);
        }
        run('diverge', [V, S, this.D, this.Sol], key);
        for (let i = 0; i < iters; i += 2) {
          run('jacobi', [this.Pr[0], this.D, this.Pr[1], this.Sol], 'a');
          run('jacobi', [this.Pr[1], this.D, this.Pr[0], this.Sol], 'b');
        }
        run('project', [this.Pr[0], V, this.Sol], key);
        run('advV', [V, Vn, this.Sol], key);
        run('advS1', [V, S, Sh], key);
        run('advS2', [V, S, Sh, So, this.Sol], key);
        this.vi = 1 - this.vi;
        this.si = (this.si + 2) % 3;
        this.steps++;
      }
      pass.end();
      this.device.queue.submit([enc.finish()]);
      done += batch;
    }
  }

  private buffer(bytes: number, label: string): GPUBuffer {
    return this.alloc.create({ size: Math.max(16, bytes), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST, label });
  }

  private dispatch(enc: GPUCommandEncoder, kernel: Kernel, uni: GPUBuffer, bufs: GPUBuffer[]): void {
    const pipe = pipelineFor(this.device, kernel);
    const pass = enc.beginComputePass({ label: `gas ${kernel}` });
    pass.setPipeline(pipe);
    pass.setBindGroup(0, this.device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uni } }, ...bufs.map((buffer, i) => ({ binding: i + 1, resource: { buffer } }))] }));
    pass.dispatchWorkgroups(Math.ceil(this.spec.nx / 4), Math.ceil(this.spec.ny / 4), Math.ceil(this.spec.nz / 4));
    pass.end();
  }

  /** Bytes a copy of the state takes. */
  get snapshotBytes(): number {
    return this.cells * 36;
  }

  /** Keep a copy of the state as it is now (`key`: what fed it), replacing the last one. Nothing when it would be larger than `SNAPSHOT_BYTES`. */
  keepSnapshot(key: string): void {
    if (this.snapshotBytes > SNAPSHOT_BYTES) return;
    this.snap ??= { V: this.buffer(this.cells * 16, 'gas snapshot V'), S: this.buffer(this.cells * 16, 'gas snapshot S'), P: this.buffer(this.cells * 4, 'gas snapshot P'), steps: 0, key: '' };
    this.snap.steps = this.steps;
    this.snap.key = key;
    const enc = this.device.createCommandEncoder({ label: 'gas snapshot' });
    enc.copyBufferToBuffer(this.V[this.vi], 0, this.snap.V, 0, this.cells * 16);
    enc.copyBufferToBuffer(this.S[this.si], 0, this.snap.S, 0, this.cells * 16);
    enc.copyBufferToBuffer(this.Pr[0], 0, this.snap.P, 0, this.cells * 4);
    this.device.queue.submit([enc.finish()]);
  }

  /** Go back to the kept copy when it was made from the same things. The same numbers as stepping there again from empty. */
  restoreSnapshot(key: string, upTo: number): boolean {
    const s = this.snap;
    if (!s || s.key !== key || s.steps > upTo) return false;
    const enc = this.device.createCommandEncoder({ label: 'gas restore' });
    enc.copyBufferToBuffer(s.V, 0, this.V[this.vi], 0, this.cells * 16);
    enc.copyBufferToBuffer(s.S, 0, this.S[this.si], 0, this.cells * 16);
    enc.copyBufferToBuffer(s.P, 0, this.Pr[0], 0, this.cells * 4);
    this.device.queue.submit([enc.finish()]);
    this.steps = s.steps;
    return true;
  }

  /** Is the state of step `step` kept (with its velocity, when asked)? */
  hasKept(step: number, velocity: boolean): boolean {
    const k = this.kept.get(step);
    return !!k && (!velocity || !!k.V);
  }

  /** Keep the state as it is now, packed, under its step number. */
  keepState(velocity: boolean): void {
    let k = this.kept.get(this.steps);
    if (!k) this.kept.set(this.steps, (k = { S: this.buffer(this.cells * 4, 'gas seam S'), V: null }));
    if (velocity && !k.V) k.V = this.buffer(this.cells * 4, 'gas seam V');
    const enc = this.device.createCommandEncoder({ label: 'gas keep' });
    this.dispatch(enc, 'keepS', this.uni, [this.S[this.si], k.S]);
    if (k.V) this.dispatch(enc, 'keepV', this.uni, [this.V[this.vi], k.V]);
    this.device.queue.submit([enc.finish()]);
  }

  /**
   * The current state mixed `k` of the way to the kept state of step `step` (nothing kept under it, as for a step at or before 0: toward
   * the empty box). Written into buffers the next step overwrites anyway, so it costs no memory and the state itself is untouched.
   */
  mix(step: number, k: number, velocity: boolean): { field: GPUBuffer; velocity: GPUBuffer } {
    const from = this.kept.get(step);
    this.seamUni ??= this.alloc.create({ size: UNIFORM_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'gas seam uniforms' });
    this.seamNone ??= this.buffer(16, 'gas seam none');
    const enc = this.device.createCommandEncoder({ label: 'gas mix' });
    const u = this.uniforms(this.steps);
    u[42] = k;
    const write = (has: boolean) => {
      u[43] = has ? 1 : 0;
      this.device.queue.writeBuffer(this.seamUni!, 0, u as BufferSource);
    };
    const field = this.S[(this.si + 1) % 3];
    write(!!from);
    this.dispatch(enc, 'mixS', this.seamUni, [this.S[this.si], from?.S ?? this.seamNone, field]);
    this.device.queue.submit([enc.finish()]);
    let vel = this.V[this.vi];
    if (velocity) {
      vel = this.V[1 - this.vi];
      const enc2 = this.device.createCommandEncoder({ label: 'gas mix velocity' });
      // a state kept without its velocity (no room): only the current velocity, dying away
      if (from && !from.V) write(false);
      this.dispatch(enc2, 'mixV', this.seamUni, [this.V[this.vi], from?.V ?? this.seamNone, vel]);
      this.device.queue.submit([enc2.finish()]);
    }
    return { field, velocity: vel };
  }

  /** Wait until the queued steps are done (call now and then during a long run so work does not pile up). */
  async idle(): Promise<void> {
    await this.device.queue.onSubmittedWorkDone();
  }

  /** The current field (or `from`, a mixed one) packed to 8 bits (density, temperature) per cell: 2 bytes per cell. */
  async readPacked(from: GPUBuffer = this.field): Promise<Uint8Array> {
    const bytes = this.cells * 4;
    const out = this.alloc.create({ size: Math.max(16, bytes), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, label: 'gas pack' });
    const stage = this.alloc.create({ size: Math.max(16, bytes), usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST, label: 'gas pack read' });
    try {
      const enc = this.device.createCommandEncoder({ label: 'gas pack' });
      const pass = enc.beginComputePass();
      pass.setPipeline(pipelineFor(this.device, 'pack'));
      pass.setBindGroup(0, this.device.createBindGroup({
        layout: pipelineFor(this.device, 'pack').getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: this.uni } }, { binding: 1, resource: { buffer: from } }, { binding: 2, resource: { buffer: out } }],
      }));
      pass.dispatchWorkgroups(Math.ceil(this.spec.nx / 4), Math.ceil(this.spec.ny / 4), Math.ceil(this.spec.nz / 4));
      pass.end();
      enc.copyBufferToBuffer(out, 0, stage, 0, bytes);
      this.device.queue.submit([enc.finish()]);
      await settleGpu(this.device, stage.mapAsync(GPUMapMode.READ));
      const words = new Uint32Array(stage.getMappedRange().slice(0, bytes));
      stage.unmap();
      const res = new Uint8Array(this.cells * 2);
      for (let i = 0; i < this.cells; i++) {
        res[i * 2] = words[i] & 255;
        res[i * 2 + 1] = (words[i] >> 8) & 255;
      }
      return res;
    } finally {
      this.alloc.destroy(stage);
      this.alloc.destroy(out);
    }
  }

  /** The current field as floats (density, temperature, fuel, burn) per cell. Slow: for tests and debugging. */
  async readFields(): Promise<Float32Array> {
    const bytes = this.cells * 16;
    const stage = this.alloc.create({ size: Math.max(16, bytes), usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST, label: 'gas read' });
    try {
      const enc = this.device.createCommandEncoder({ label: 'gas read' });
      enc.copyBufferToBuffer(this.field, 0, stage, 0, bytes);
      this.device.queue.submit([enc.finish()]);
      await settleGpu(this.device, stage.mapAsync(GPUMapMode.READ));
      const out = new Float32Array(stage.getMappedRange().slice(0, bytes));
      stage.unmap();
      return out;
    } finally {
      this.alloc.destroy(stage);
    }
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    for (const b of [...this.V, ...this.S, ...this.Pr, this.D, this.C, this.E, this.Sol, this.uni]) this.alloc.destroy(b);
    for (const b of [this.snap?.V, this.snap?.S, this.snap?.P, this.seamUni, this.seamNone]) if (b) this.alloc.destroy(b);
    for (const k of this.kept.values()) for (const b of [k.S, k.V]) if (b) this.alloc.destroy(b);
    this.kept.clear();
    this.snap = null;
    this.groups.clear();
  }
}

/** A cheap fingerprint of a grid of floats (FNV-1a over the raw bits; null = 'none'). */
export function hashFloats(a: Float32Array | null): string {
  if (!a) return 'none';
  const u = new Uint32Array(a.buffer, a.byteOffset, a.length);
  let h = 2166136261;
  for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 16777619);
  return `${a.length}:${h >>> 0}`;
}

/** How a run blends over the seam of a loop of `loop` frames: the last `frames` frames are mixed with warm-up states `first`..warmup-1. */
export interface GasSeam {
  loop: number;
  frames: number;
  first: number;
  /** The velocity of those states is kept too (something reads the velocity and there is room). */
  velocity: boolean;
}

/**
 * Frame f of a loop is state(warmup + f). Over the last frames it is mixed with state(warmup + f - loop), which the warm-up passes
 * through (or the empty box, before step 0: a fire from nothing and an explosion fade out). When the states would take more than
 * `SEAM_BYTES` the blend is made shorter.
 */
export function gasSeam(spec: GasSpec, loopFrames: number, velocity = false): GasSeam | null {
  if (loopFrames <= 0) return null;
  const cells = spec.nx * spec.ny * spec.nz;
  const W = spec.warmup;
  let frames = seamFrames(spec.fps, loopFrames);
  const room = Math.floor(SEAM_BYTES / (cells * 4));
  if (Math.min(frames, Math.max(0, W - 1)) > room) frames = Math.max(1, room);
  const first = Math.max(1, W - frames);
  return { loop: loopFrames, frames, first, velocity: velocity && (W - first) * cells * 8 <= SEAM_BYTES };
}

/**
 * A solver that is kept between frames: `ensure(k)` brings it to frame k (= `warmup + k` steps from empty). Going forward continues from
 * the kept state; going back starts again from empty.
 */
export class GasRun {
  readonly solver: GasSolver;
  lastUse = 0;
  constructor(device: GPUDevice, spec: GasSpec, alloc?: GasAlloc) {
    this.solver = new GasSolver(device, spec, alloc);
  }
  get frame(): number {
    return this.solver.steps - this.solver.spec.warmup;
  }
  private seam: GasSeam | null = null;
  private emission: Float32Array | null | undefined;
  private queue: Promise<void> = Promise.resolve();
  /** Bring the run to `frame`. Calls are served one after another, so two renders never step the same solver at once. */
  ensure(frame: number, emission?: Float32Array | null, solid?: Float32Array | null, seam: GasSeam | null = null): Promise<void> {
    const job = this.queue.then(() => {
      this.seam = seam;
      this.emission = emission;
      if (solid !== undefined && solid !== this.lastSolid) {
        // the solid things of THIS frame wall the air for every step it takes; the same frame again with other things: build again from empty
        const key = hashFloats(solid);
        if (this.solver.steps > 0 && this.solver.steps === this.solver.spec.warmup + Math.max(0, frame) && key !== this.solidKey) this.solver.reset();
        this.solidKey = key;
        this.lastSolid = solid;
        this.solver.setSolid(solid);
      }
      if (emission !== undefined) {
        // the points of THIS frame feed every step it takes (playing forward is one step a frame, so each frame uses its own points)
        const key = hashFloats(emission);
        // the same frame again with different points (they were edited upstream): build again from empty with the new ones
        if (this.solver.steps > 0 && this.solver.steps === this.solver.spec.warmup + Math.max(0, frame) && key !== this.emissionKey) this.solver.reset();
        this.emissionKey = key;
        this.solver.setEmission(emission);
      }
      return this.advance(frame);
    });
    this.queue = job.catch(() => undefined);
    return job;
  }
  private solidKey = '';
  private lastSolid: Float32Array | null | undefined;
  /** Fingerprint of the points' emission used for the last step taken. */
  private emissionKey = '';
  private async advance(frame: number): Promise<void> {
    const s = this.solver;
    const W = s.spec.warmup;
    const need = W + Math.max(0, frame);
    const seam = this.seam;
    let missing = false;
    if (seam) for (let n = seam.first; n < W; n++) if (!s.hasKept(n, seam.velocity)) missing = true;
    // The copy of the start of the loop. Points feeding a project from before the Loop seam setting keep the old rebuild (which steps
    // without them after a reset), so those pictures do not change.
    const copy = W > 0 && (!s.spec.pts || !!seam);
    const key = `${this.emissionKey}|${this.solidKey}`;
    if (s.steps > need || (missing && s.steps > 0)) {
      if (!(copy && !missing && s.restoreSnapshot(key, need))) {
        s.reset();
        // reset empties the points' emission: put this frame's back
        if (seam && this.emission !== undefined) s.setEmission(this.emission);
      }
    }
    while (s.steps < need) {
      let chunk = Math.min(16, need - s.steps);
      // stop on the way at the states to keep and at the start of the loop
      if (s.steps < W) {
        const stop = seam && s.steps + 1 >= seam.first ? s.steps + 1 : Math.min(W, seam ? seam.first : W);
        chunk = Math.min(chunk, stop - s.steps);
      }
      s.step(chunk);
      if (seam && s.steps >= seam.first && s.steps < W) s.keepState(seam.velocity);
      if (copy && s.steps === W) s.keepSnapshot(key);
      await s.idle();
    }
  }

  /** What to draw for loop frame `frame` (after `ensure`): the state itself, or near the end of a blended loop the mix. */
  output(frame: number, velocity: boolean): { field: GPUBuffer; velocity: GPUBuffer } {
    const s = this.solver;
    const seam = this.seam;
    const u = seam ? seamAt(seam.loop, Math.max(0, frame), seam.frames) : 0;
    if (u <= 0) return { field: s.field, velocity: s.velocity };
    return s.mix(s.spec.warmup + frame - seam!.loop, smooth01(u), velocity);
  }
}

const MAX_RUNS = 3;
const runs = new WeakMap<GPUDevice, Map<string, GasRun>>();
let useClock = 0;

export const gasSignature = (spec: GasSpec): string => JSON.stringify(spec);

export function getGasRun(device: GPUDevice, spec: GasSpec, alloc?: GasAlloc): GasRun {
  let m = runs.get(device);
  if (!m) runs.set(device, (m = new Map()));
  const key = gasSignature(spec);
  let r = m.get(key);
  if (!r) {
    r = new GasRun(device, spec, alloc);
    m.set(key, r);
    while (m.size > MAX_RUNS) {
      let oldest: [string, GasRun] | null = null;
      for (const e of m) if (e[1] !== r && (!oldest || e[1].lastUse < oldest[1].lastUse)) oldest = e;
      if (!oldest) break;
      oldest[1].solver.dispose();
      m.delete(oldest[0]);
    }
  }
  r.lastUse = ++useClock;
  return r;
}

const clearHooks: ((device: GPUDevice) => void)[] = [];
/** Let another gas module free its per-device resources whenever the runs of that device are cleared. */
export function onGasRunsCleared(fn: (device: GPUDevice) => void): void {
  clearHooks.push(fn);
}

export function clearGasRuns(device: GPUDevice): void {
  for (const fn of clearHooks) fn(device);
  const m = runs.get(device);
  if (!m) return;
  for (const r of m.values()) r.solver.dispose();
  m.clear();
}
