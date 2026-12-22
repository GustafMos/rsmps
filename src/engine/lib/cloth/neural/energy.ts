/**
 * Energies of the Detailed (neural) cloth solver on the CPU: value and gradient of one small step's incremental potential
 *
 *   E(x) = sum m |x - y|^2 / (2 dt^2) + sum m (-g . x) + E_stretch + E_bend + E_body_contact + E_body_friction
 *
 * Ported from NeDO (Apache-2.0): `nedo/energy/kernels.py` (stretching, bending, vertex terms) and `nedo/energy/contact.py`
 * (contact potential, smooth lagged friction). Self contact is part 2 and is not here.
 *
 * Float64 inside (the tests compare against finite differences). `f32: true` rounds the inputs, the rest data and every accumulated
 * result to float32 (for the later GPU comparison); it does not round every intermediate product.
 * Friction is lagged like upstream: its gradient treats the contact load as a constant (`frozenLoads` lets a test freeze it).
 */
import type { ClothCollider, V3 } from '../types';
import type { NeuralModel } from './model';

export const TERM_NAMES = ['inertia', 'gravity', 'stretch', 'bend', 'bodyContact', 'bodyFriction'] as const;
export type TermName = (typeof TERM_NAMES)[number];
export type EnergyTerms = Record<TermName, number>;

/** Per vertex up to `k` collider surfaces: a point on the surface, the outward normal, and how far that point moves this small step. */
export interface ColliderPlanes {
  k: number;
  count: number;
  /** n * k * 3 each. Unused slots are far below the cloth with an upward normal, so they never touch. */
  points: Float64Array;
  normals: Float64Array;
  motion: Float64Array;
}

export function emptyPlanes(count: number, k = 1): ColliderPlanes {
  const p: ColliderPlanes = { k, count, points: new Float64Array(count * k * 3), normals: new Float64Array(count * k * 3), motion: new Float64Array(count * k * 3) };
  for (let s = 0; s < count * k; s++) {
    p.points[s * 3 + 1] = -1e8;
    p.normals[s * 3 + 1] = 1;
  }
  return p;
}

// ---- contact pieces (nedo/energy/contact.py) ----

/** `[value, load]`: pen = max(r - dist, 0); load = k (pen / r) pen; value = load pen / 3. */
export function contactPotential(distance: number, radius: number, stiffness: number): [number, number] {
  const pen = Math.max(radius - distance, 0);
  const load = stiffness * (pen / radius) * pen;
  return [(load * pen) / 3, load];
}

/** Smooth friction work and its gradient for a relative motion `rel` against `normal`, with `load` = mu * contact load. */
export function frictionWork(rel: V3, normal: V3, load: number, eps: number): { value: number; grad: [number, number, number] } {
  const dn = rel[0] * normal[0] + rel[1] * normal[1] + rel[2] * normal[2];
  const t0 = rel[0] - dn * normal[0], t1 = rel[1] - dn * normal[1], t2 = rel[2] - dn * normal[2];
  const dist = Math.hypot(t0, t1, t2);
  const ratio = Math.min(dist / eps, 1);
  let value = load * (dist - eps / 3);
  let deriv = load;
  if (dist < eps) {
    value = load * dist * ratio * (1 - ratio / 3);
    deriv = load * ratio * (2 - ratio);
  }
  const g: [number, number, number] = [0, 0, 0];
  if (dist > 0) {
    g[0] = (deriv * t0) / dist;
    g[1] = (deriv * t1) / dist;
    g[2] = (deriv * t2) / dist;
    const gn = g[0] * normal[0] + g[1] * normal[1] + g[2] * normal[2];
    g[0] -= gn * normal[0];
    g[1] -= gn * normal[1];
    g[2] -= gn * normal[2];
  }
  return { value, grad: g };
}

/** Stretch (edge length over rest length along a grid axis) beyond which the strain limit starts to push back. */
export const STRAIN_ONSET = 1.03;

// ---- stretch (membrane), `stretching` in kernels.py ----

export function stretching(
  a: V3, b: V3, dm00: number, dm10: number, dm01: number, dm11: number, area: number, mu: number, bulk: number, slope: number, limitK = 0, onset = STRAIN_ONSET,
): { value: number; g1: [number, number, number]; g2: [number, number, number] } {
  const f0 = [a[0] * dm00 + b[0] * dm10, a[1] * dm00 + b[1] * dm10, a[2] * dm00 + b[2] * dm10];
  const f1 = [a[0] * dm01 + b[0] * dm11, a[1] * dm01 + b[1] * dm11, a[2] * dm01 + b[2] * dm11];
  const c = [f0[1] * f1[2] - f0[2] * f1[1], f0[2] * f1[0] - f0[0] * f1[2], f0[0] * f1[1] - f0[1] * f1[0]];
  const det = c[0] * c[0] + c[1] * c[1] + c[2] * c[2];
  const J = Math.sqrt(Math.max(det, 1e-20));
  const inv = f0[0] * f0[0] + f0[1] * f0[1] + f0[2] * f0[2] + f1[0] * f1[0] + f1[1] * f1[1] + f1[2] * f1[2];
  let density = 0.5 * mu * (inv - 2 * J) + 0.5 * bulk * (J - 1) * (J - 1);
  let d = (bulk * (J - 1) - mu) / (2 * J);
  if (det < 1e-20) {
    density += slope * (det - 1e-20);
    d = slope;
  }
  // strain limit (ours, B1): a quadratic wall once the cloth is stretched past `onset` along either grid axis; the network only sees gradients
  let w0 = 0, w1 = 0;
  if (limitK > 0) {
    const l0 = Math.hypot(f0[0], f0[1], f0[2]), l1 = Math.hypot(f1[0], f1[1], f1[2]);
    const e0 = Math.max(0, l0 - onset), e1 = Math.max(0, l1 - onset);
    density += 0.5 * limitK * (e0 * e0 + e1 * e1);
    w0 = e0 > 0 ? (limitK * e0) / l0 : 0;
    w1 = e1 > 0 ? (limitK * e1) / l1 : 0;
  }
  const cross = (u: number[], v: number[]) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const f1c = cross(f1, c), cf0 = cross(c, f0);
  const p0 = [0, 1, 2].map((k) => area * ((mu + w0) * f0[k] + 2 * d * f1c[k]));
  const p1 = [0, 1, 2].map((k) => area * ((mu + w1) * f1[k] + 2 * d * cf0[k]));
  return {
    value: area * density,
    g1: [p0[0] * dm00 + p1[0] * dm01, p0[1] * dm00 + p1[1] * dm01, p0[2] * dm00 + p1[2] * dm01],
    g2: [p0[0] * dm10 + p1[0] * dm11, p0[1] * dm10 + p1[1] * dm11, p0[2] * dm10 + p1[2] * dm11],
  };
}

// ---- bend (dihedral angle), `bending` in kernels.py ----

const sub = (a: ArrayLike<number>, b: ArrayLike<number>) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crs = (u: number[], v: number[]) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const dot = (u: number[], v: number[]) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const len = (u: number[]) => Math.hypot(u[0], u[1], u[2]);
const scl = (u: number[], s: number) => [u[0] * s, u[1] * s, u[2] * s];
const addv = (u: number[], v: number[]) => [u[0] + v[0], u[1] + v[1], u[2] + v[2]];
const subv = (u: number[], v: number[]) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
const nderiv = (n: number[], l: number, g: number[]) => scl(subv(g, scl(n, dot(n, g))), 1 / l);

export function bending(
  x0: ArrayLike<number>, x1: ArrayLike<number>, x2: ArrayLike<number>, x3: ArrayLike<number>, weight: number,
): { value: number; g: number[][] } {
  const a = sub(x2, x0), b = sub(x3, x0), c = sub(x3, x1), d = sub(x2, x1);
  const first = crs(a, b), second = crs(c, d), edge = sub(x3, x2);
  const al = len(first), bl = len(second), el = len(edge);
  const zero = [0, 0, 0];
  if (!(al >= 1e-6 && bl >= 1e-6 && el >= 1e-6)) return { value: 0, g: [zero, zero, zero, zero] };
  const n1 = scl(first, 1 / al), n2 = scl(second, 1 / bl), tangent = scl(edge, 1 / el);
  const cr = crs(n1, n2);
  const cosine = dot(n1, n2), sine = dot(tangent, cr);
  const angle = Math.atan2(sine, cosine);
  const value = 0.5 * weight * angle * angle;
  const scale = (weight * angle) / (cosine * cosine + sine * sine);
  const dc = -sine * scale, ds = cosine * scale;
  const g1 = nderiv(n1, al, addv(scl(n2, dc), scl(crs(n2, tangent), ds)));
  const g2 = nderiv(n2, bl, addv(scl(n1, dc), scl(crs(tangent, n1), ds)));
  const ge = nderiv(tangent, el, scl(cr, ds));
  const ga = crs(b, g1), gb = crs(g1, a), gc = crs(d, g2), gd = crs(g2, c);
  return {
    value,
    g: [
      subv(scl(ga, -1), gb),
      subv(scl(gc, -1), gd),
      subv(addv(ga, gd), ge),
      addv(addv(gb, gc), ge),
    ],
  };
}

// ---- the whole energy ----

export interface EnergyInput {
  /** The inertial position `y` (3 per vertex) the inertia term pulls toward. */
  inertial: ArrayLike<number>;
  /** Where the vertices were at the start of this small step (friction measures motion from here). Default: `x`. */
  current?: ArrayLike<number>;
  planes?: ColliderPlanes | null;
  /** Round to float32 (see the file comment). */
  f32?: boolean;
  /** Use these contact loads for friction instead of the ones at `x` (finite-difference tests). n * k numbers. */
  frozenLoads?: ArrayLike<number> | null;
}

export interface EnergyResult {
  values: EnergyTerms;
  /** Sum of all terms, pinned vertices zeroed. 3 per vertex. */
  gradient: Float64Array | Float32Array;
  /** Each term's gradient, not zeroed on pinned vertices. */
  terms: Record<TermName, Float64Array | Float32Array>;
  /** Contact load of each plane slot (n * k), for friction. */
  loads: Float64Array;
}

/** Value and gradient of every term at `x` (3 per vertex). */
export function evaluateEnergy(model: NeuralModel, x: ArrayLike<number>, input: EnergyInput): EnergyResult {
  const n = model.count;
  const f32 = !!input.f32;
  const R = f32 ? Math.fround : (v: number) => v;
  const mk = () => (f32 ? new Float32Array(n * 3) : new Float64Array(n * 3));
  const terms = {} as Record<TermName, Float64Array | Float32Array>;
  for (const t of TERM_NAMES) terms[t] = mk();
  const values = {} as EnergyTerms;
  for (const t of TERM_NAMES) values[t] = 0;
  const X = f32 ? Float32Array.from(x as ArrayLike<number>) : x;
  const add = (t: TermName, v: number, d: number[] | [number, number, number]) => {
    const g = terms[t];
    g[v * 3] = R(g[v * 3] + d[0]);
    g[v * 3 + 1] = R(g[v * 3 + 1] + d[1]);
    g[v * 3 + 2] = R(g[v * 3 + 2] + d[2]);
  };
  const dt = model.dt, m = model.mass, y = input.inertial;
  const [gx, gy, gz] = model.gravity;
  for (let i = 0; i < n; i++) {
    const dx = X[i * 3] - y[i * 3], dy = X[i * 3 + 1] - y[i * 3 + 1], dz = X[i * 3 + 2] - y[i * 3 + 2];
    values.inertia += (m[i] * (dx * dx + dy * dy + dz * dz)) / (2 * dt * dt);
    add('inertia', i, [(m[i] * dx) / (dt * dt), (m[i] * dy) / (dt * dt), (m[i] * dz) / (dt * dt)]);
    values.gravity += -m[i] * (gx * X[i * 3] + gy * X[i * 3 + 1] + gz * X[i * 3 + 2]);
    add('gravity', i, [-m[i] * gx, -m[i] * gy, -m[i] * gz]);
  }
  // stretch
  const F = model.faces, D = model.dmInv, mu = model.material.triKe;
  for (let f = 0; f < F.length / 3; f++) {
    const i = F[f * 3], j = F[f * 3 + 1], k = F[f * 3 + 2];
    const a = sub([X[j * 3], X[j * 3 + 1], X[j * 3 + 2]], [X[i * 3], X[i * 3 + 1], X[i * 3 + 2]]) as unknown as V3;
    const b = sub([X[k * 3], X[k * 3 + 1], X[k * 3 + 2]], [X[i * 3], X[i * 3 + 1], X[i * 3 + 2]]) as unknown as V3;
    // dm[f][r][c] = D[f*4 + r*2 + c]; kernel args are (dm00, dm10, dm01, dm11)
    const r = stretching(a, b, D[f * 4], D[f * 4 + 2], D[f * 4 + 1], D[f * 4 + 3], model.area[f], mu, model.bulk, model.slope, model.material.strainK ?? 0, STRAIN_ONSET);
    values.stretch += r.value;
    add('stretch', i, [-r.g1[0] - r.g2[0], -r.g1[1] - r.g2[1], -r.g1[2] - r.g2[2]]);
    add('stretch', j, r.g1);
    add('stretch', k, r.g2);
  }
  // bend
  const H = model.hinges;
  const P = (v: number) => [X[v * 3], X[v * 3 + 1], X[v * 3 + 2]];
  for (let h = 0; h < H.length / 4; h++) {
    const r = bending(P(H[h * 4]), P(H[h * 4 + 1]), P(H[h * 4 + 2]), P(H[h * 4 + 3]), model.bendWeight[h]);
    values.bend += r.value;
    for (let c = 0; c < 4; c++) add('bend', H[h * 4 + c], r.g[c]);
  }
  // body contact and friction
  const pl = input.planes;
  const loads = new Float64Array(pl ? n * pl.k : 0);
  if (pl) {
    const cur = input.current ?? X;
    const eps = 0.01 * dt;
    const mu_f = model.material.friction;
    for (let i = 0; i < n; i++) {
      for (let s = 0; s < pl.k; s++) {
        const o = (i * pl.k + s) * 3;
        const nrm: V3 = [pl.normals[o], pl.normals[o + 1], pl.normals[o + 2]];
        const gap = (X[i * 3] - pl.points[o]) * nrm[0] + (X[i * 3 + 1] - pl.points[o + 1]) * nrm[1] + (X[i * 3 + 2] - pl.points[o + 2]) * nrm[2];
        const [value, load] = contactPotential(gap, model.bodyRadius, model.bodyStiffness);
        loads[i * pl.k + s] = load;
        const fl = input.frozenLoads ? input.frozenLoads[i * pl.k + s] : load;
        if (load > 0) {
          values.bodyContact += value;
          add('bodyContact', i, [-load * nrm[0], -load * nrm[1], -load * nrm[2]]);
        }
        if (fl > 0) {
          const rel: V3 = [X[i * 3] - cur[i * 3] - pl.motion[o], X[i * 3 + 1] - cur[i * 3 + 1] - pl.motion[o + 1], X[i * 3 + 2] - cur[i * 3 + 2] - pl.motion[o + 2]];
          const w = frictionWork(rel, nrm, mu_f * fl, eps);
          values.bodyFriction += w.value;
          add('bodyFriction', i, w.grad);
        }
      }
    }
  }
  const gradient = mk();
  for (let v = 0; v < n; v++) {
    if (model.pinned[v]) continue;
    for (let c = 0; c < 3; c++) {
      let s = 0;
      for (const t of TERM_NAMES) s += terms[t][v * 3 + c];
      gradient[v * 3 + c] = R(s);
    }
  }
  return { values, gradient, terms, loads };
}

// ---- collider planes ----

const qrot = (q: readonly number[], v: number[]): number[] => {
  // rotate v by unit quaternion [x, y, z, w]
  const [qx, qy, qz, qw] = q;
  const tx = 2 * (qy * v[2] - qz * v[1]), ty = 2 * (qz * v[0] - qx * v[2]), tz = 2 * (qx * v[1] - qy * v[0]);
  return [v[0] + qw * tx + (qy * tz - qz * ty), v[1] + qw * ty + (qz * tx - qx * tz), v[2] + qw * tz + (qx * ty - qy * tx)];
};
const qinv = (q: readonly number[]) => [-q[0], -q[1], -q[2], q[3]];
const unitQ = (q?: readonly number[]): number[] => {
  if (!q) return [0, 0, 0, 1];
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};

interface Surface { gap: number; point: number[]; normal: number[]; motion: number[] }

const UP = [0, 1, 0];

function sphereLike(p: ArrayLike<number>, axis: number[], r: number, axis0: number[], r0: number): Surface {
  const d = sub(p, axis);
  const l = len(d);
  const n = l > 1e-9 ? scl(d, 1 / l) : UP;
  const point = addv(axis, scl(n, r));
  const prev = addv(axis0, scl(n, r0));
  return { gap: l - r, point, normal: n, motion: subv(point, prev) };
}

function surfaceOf(p: ArrayLike<number>, c: ClothCollider, c0: ClothCollider): Surface {
  switch (c.kind) {
    case 'sphere': {
      const o = c0.kind === 'sphere' ? c0 : c;
      return sphereLike(p, [...c.center], c.radius, [...o.center], o.radius);
    }
    case 'capsule': {
      const o = c0.kind === 'capsule' ? c0 : c;
      const ab = sub(c.b, c.a);
      const l2 = dot(ab, ab);
      const t = l2 > 1e-18 ? Math.min(1, Math.max(0, dot(sub(p, c.a), ab) / l2)) : 0;
      const axis = addv([...c.a], scl(ab, t));
      const axis0 = addv([...o.a], scl(sub(o.b, o.a), t));
      return sphereLike(p, axis, c.radius, axis0, o.radius);
    }
    case 'box': {
      const o = c0.kind === 'box' ? c0 : c;
      const q = unitQ(c.rot), q0 = unitQ(o.rot);
      const loc = qrot(qinv(q), sub(p, c.center));
      const h = c.half;
      let sl: number[], nl: number[], gap: number;
      const d = [Math.abs(loc[0]) - h[0], Math.abs(loc[1]) - h[1], Math.abs(loc[2]) - h[2]];
      if (Math.max(d[0], d[1], d[2]) > 0) {
        const cl = [0, 1, 2].map((k) => Math.min(h[k], Math.max(-h[k], loc[k])));
        const df = subv(loc, cl);
        gap = len(df);
        nl = scl(df, 1 / gap);
        sl = cl;
      } else {
        let ax = 0;
        if (d[1] > d[ax]) ax = 1;
        if (d[2] > d[ax]) ax = 2;
        const sg = loc[ax] >= 0 ? 1 : -1;
        nl = [0, 0, 0];
        nl[ax] = sg;
        sl = [...loc];
        sl[ax] = sg * h[ax];
        gap = d[ax];
      }
      const point = addv([...c.center], qrot(q, sl));
      const s0 = [0, 1, 2].map((k) => (h[k] > 1e-12 ? (sl[k] * o.half[k]) / h[k] : sl[k]));
      const prev = addv([...o.center], qrot(q0, s0));
      return { gap, point, normal: qrot(q, nl), motion: subv(point, prev) };
    }
    default: {
      const l = Math.hypot(c.normal[0], c.normal[1], c.normal[2]) || 1;
      const n = [c.normal[0] / l, c.normal[1] / l, c.normal[2] / l];
      const off = c.offset / l;
      const off0 = c0.kind === 'plane' ? c0.offset / (Math.hypot(c0.normal[0], c0.normal[1], c0.normal[2]) || 1) : off;
      const gap = dot(n, [p[0], p[1], p[2]]) - off;
      return { gap, point: subv([p[0], p[1], p[2]], scl(n, gap)), normal: n, motion: scl(n, off - off0) };
    }
  }
}

/**
 * For every vertex the `k` nearest collider surfaces (smallest signed gap first), found in closed form against the collider state at the
 * end of the small step (`next`); `motion` is how far that surface point moves from the start (`prev`). Colliders are matched by list
 * position; where the kind differs the collider counts as not moving. No search structure.
 */
export function colliderPlanes(
  positions: ArrayLike<number>,
  prev: readonly ClothCollider[] | null | undefined,
  next: readonly ClothCollider[] | null | undefined,
  k = 4,
): ColliderPlanes {
  const n = Math.floor(positions.length / 3);
  const out = emptyPlanes(n, k);
  const cols = next ?? [];
  if (!cols.length) return out;
  const gaps = new Array<number>(cols.length);
  const surf = new Array<Surface>(cols.length);
  for (let i = 0; i < n; i++) {
    const p = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
    for (let c = 0; c < cols.length; c++) {
      surf[c] = surfaceOf(p, cols[c], prev?.[c] ?? cols[c]);
      gaps[c] = surf[c].gap;
    }
    const order = cols.map((_, c) => c).sort((a, b) => gaps[a] - gaps[b] || a - b);
    for (let s = 0; s < Math.min(k, order.length); s++) {
      const sf = surf[order[s]];
      const o = (i * k + s) * 3;
      for (let a = 0; a < 3; a++) {
        out.points[o + a] = sf.point[a];
        out.normals[o + a] = sf.normal[a];
        out.motion[o + a] = sf.motion[a];
      }
    }
  }
  return out;
}
