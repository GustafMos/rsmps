/**
 * Climbing Plant: ivy that creeps over the surface of a 3D model. Pure CPU maths, the same plant every time for the same seed.
 *
 * 1. GROW (`growPlant`): shoots start low on steep faces and take steps of half a leaf. Each step turns a little (up, wandering, away
 *    from where it is crowded, toward the white of a mask) and is put back on the surface: a ray ahead finds an inner corner, a ray
 *    back to the surface keeps it on, and where that misses it goes round the outer edge.
 * 2. MESH (`buildPlant`): a thin tapered stem along the points, leaves on short stalks on alternate sides.
 * 3. CUT (`cutPlant`): Growth only pulls in what has not grown yet (by length along the plant), so animating it never regrows. The
 *    triangles stay the same; the parts not grown yet have no size.
 *
 * All places are in the surface's own space; the caller turns lengths in scene units into that space.
 */
import { computeBounds, DEFAULT_MATERIAL, type ParsedModel } from './gen-model';
import { mulberry32 } from './prng';
import { scatterPoints, type PointMask, type SurfaceTris, type Thing } from './scatter-surface';
import { buildTriangleBvh, closestOnSurface, rayOnSurface, type SurfaceHit, type TriangleBvh } from './triangle-bvh';
import { ivyLeaf } from './climbing-leaf';

export type V3 = [number, number, number];

export interface GrowSettings {
  plants: number;
  /** How long a main stem gets. */
  reach: number;
  /** 0..1: how many leaves. */
  leaves: number;
  leafSize: number;
  wander: number;
  branching: number;
  /** 0..1: shoots that let go of the surface. */
  hang: number;
  seed: number;
}

export interface LookSettings {
  /** Straight sRGB 0..1. */
  leafColor: readonly number[];
  stemColor: readonly number[];
  variety: number;
}

/** One place on a stem. It lies `off` times `m` out from `base` (on the surface; at a corner m is the sum of both faces' directions). */
export interface StemPoint {
  base: V3;
  m: V3;
  /** Way it was going (unit). */
  d: V3;
  /** Direction out of the surface (unit). */
  n: V3;
  /** Length of plant from the root to here. */
  dist: number;
  /** Has let go of the surface (a hanging shoot): then `base` is the place itself. */
  loose: boolean;
  /** At an inner corner, the two faces (leaves stay in front of both). */
  faces?: [V3, V3];
}

export interface Shoot {
  /** Points from where it starts; the first one of a branch is a point of its parent. */
  points: StemPoint[];
  gen: number;
  /** The shoot and point it grew from (-1: a root). */
  parent: number;
  at: number;
}

export interface Plant {
  shoots: Shoot[];
  /** The longest length from a root to a tip. */
  maxDist: number;
  step: number;
}

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3, or: V3 = [0, 1, 0]): V3 => {
  const l = len(a);
  return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : or;
};
/** `a` without its part along the unit vector n. */
const flat = (a: V3, n: V3): V3 => add(a, n, -dot(a, n));
const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);
const smooth = (v: number): number => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};

/** Smooth 1D noise in -1..1. */
function noise1(x: number, seed: number): number {
  const i = Math.floor(x);
  const h = (k: number): number => {
    let v = Math.imul(k | 0, 0x27d4eb2d) ^ Math.imul(seed | 0, 0x165667b1);
    v = Math.imul(v ^ (v >>> 15), 0x85ebca6b);
    return ((v ^ (v >>> 13)) >>> 0) / 2147483648 - 1;
  };
  const t = x - i, u = t * t * (3 - 2 * t);
  return h(i) + (h(i + 1) - h(i)) * u;
}

/** The surface with what is asked of it while growing. */
export class Surface {
  readonly bvh: TriangleBvh;
  private hit: SurfaceHit = { tri: 0, x: 0, y: 0, z: 0, u: 0, v: 0, d: 0 };
  constructor(readonly tris: SurfaceTris) {
    const idx = new Uint32Array(tris.count * 3);
    for (let i = 0; i < idx.length; i++) idx[i] = i;
    this.bvh = buildTriangleBvh(tris.pos, idx);
  }

  private face(tri: number, toward: V3): V3 {
    const P = this.tris.pos, b = tri * 9;
    const u: V3 = [P[b + 3] - P[b], P[b + 4] - P[b + 1], P[b + 5] - P[b + 2]];
    const v: V3 = [P[b + 6] - P[b], P[b + 7] - P[b + 1], P[b + 8] - P[b + 2]];
    const n = unit(cross(u, v));
    return dot(n, toward) < 0 ? mul(n, -1) : n;
  }

  private solids: TriangleBvhBox[] | null = null;

  /** Is the place inside one of the closed pieces a model is put together from (overlapping boxes)? Ivy stays off the faces in there. */
  buried(p: V3): boolean {
    this.solids ??= closedPieces(this.tris);
    for (const s of this.solids) {
      if (p[0] <= s.min[0] || p[0] >= s.max[0] || p[1] <= s.min[1] || p[1] >= s.max[1] || p[2] <= s.min[2] || p[2] >= s.max[2]) continue;
      // odd number of crossings on the way out: inside
      let at = p, crossings = 0;
      const d: V3 = [0.5773, 0.5801, 0.5747];
      for (let i = 0; i < 64; i++) {
        const h = this.hit;
        if (!rayOnSurface(s.bvh, at[0], at[1], at[2], d[0], d[1], d[2], Infinity, h)) break;
        crossings++;
        at = [h.x + d[0] * s.eps, h.y + d[1] * s.eps, h.z + d[2] * s.eps];
      }
      if (crossings & 1) return true;
    }
    return false;
  }

  /** Does the straight way from a to b go through the surface? */
  crosses(a: V3, b: V3): boolean {
    const v = sub(b, a);
    const l = len(v);
    return l > 1e-7 && !!this.ray(a, mul(v, 1 / l), l);
  }

  /** First hit of a ray, with the face's direction turned back toward where the ray came from. */
  ray(o: V3, d: V3, max: number): { p: V3; n: V3; t: number; tri: number; u: number; v: number } | null {
    const h = this.hit;
    if (!rayOnSurface(this.bvh, o[0], o[1], o[2], d[0], d[1], d[2], max, h)) return null;
    return { p: [h.x, h.y, h.z], n: this.face(h.tri, mul(d, -1)), t: h.d, tri: h.tri, u: h.u, v: h.v };
  }

  /** The closest spot within `max`. `n` points from it to the asked place (or out of the face when that place lies on it). */
  near(p: V3, max: number): { p: V3; n: V3; d: number; tri: number; u: number; v: number } | null {
    const h = this.hit;
    if (!closestOnSurface(this.bvh, p[0], p[1], p[2], max, h)) return null;
    const q: V3 = [h.x, h.y, h.z];
    const away = sub(p, q);
    const d = len(away);
    return { p: q, n: d > 1e-7 ? mul(away, 1 / d) : this.face(h.tri, [0, 1, 0]), d, tri: h.tri, u: h.u, v: h.v };
  }
}

interface TriangleBvhBox {
  bvh: TriangleBvh;
  min: V3;
  max: V3;
  eps: number;
}

/** The closed pieces of a surface made of several (none when it is one piece: nothing can be buried then). */
function closedPieces(tris: SurfaceTris): TriangleBvhBox[] {
  const P = tris.pos, n = tris.count;
  const size = Math.max(1e-9, tris.max[0] - tris.min[0], tris.max[1] - tris.min[1], tris.max[2] - tris.min[2]);
  const q = 1e5 / size;
  const ids = new Map<string, number>();
  const corner = new Int32Array(n * 3);
  for (let i = 0; i < n * 3; i++) {
    const k = `${Math.round(P[i * 3] * q)},${Math.round(P[i * 3 + 1] * q)},${Math.round(P[i * 3 + 2] * q)}`;
    let id = ids.get(k);
    if (id === undefined) ids.set(k, (id = ids.size));
    corner[i] = id;
  }
  const up = Int32Array.from({ length: ids.size }, (_, i) => i);
  const root = (i: number): number => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  for (let t = 0; t < n; t++) {
    up[root(corner[t * 3 + 1])] = root(corner[t * 3]);
    up[root(corner[t * 3 + 2])] = root(corner[t * 3]);
  }
  const pieces = new Map<number, number[]>();
  for (let t = 0; t < n; t++) {
    const r = root(corner[t * 3]);
    const l = pieces.get(r);
    if (l) l.push(t);
    else pieces.set(r, [t]);
  }
  if (pieces.size < 2) return [];
  const out: TriangleBvhBox[] = [];
  for (const list of pieces.values()) {
    // closed: every edge has a face on both sides
    const edges = new Map<string, number>();
    for (const t of list)
      for (let k = 0; k < 3; k++) {
        const a = corner[t * 3 + k], b = corner[t * 3 + ((k + 1) % 3)];
        if (a === b) continue;
        const key = a < b ? `${a}_${b}` : `${b}_${a}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    if (list.length < 4 || [...edges.values()].some((c) => c % 2 !== 0)) continue;
    const pos = new Float32Array(list.length * 9);
    const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
    list.forEach((t, i) => {
      for (let k = 0; k < 9; k++) {
        const v = P[t * 9 + k];
        pos[i * 9 + k] = v;
        min[k % 3] = Math.min(min[k % 3], v);
        max[k % 3] = Math.max(max[k % 3], v);
      }
    });
    const idx = new Uint32Array(list.length * 3);
    for (let i = 0; i < idx.length; i++) idx[i] = i;
    out.push({ bvh: buildTriangleBvh(pos, idx), min, max, eps: size * 2e-6 });
  }
  return out;
}

/** Points already grown, to find where it is crowded. */
class Crowd {
  private cells = new Map<number, number[]>();
  private list: { p: V3; shoot: number; i: number }[] = [];
  constructor(private cell: number) {}
  private key(x: number, y: number, z: number): number {
    return (((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512)) | 0;
  }
  add(p: V3, shoot: number, i: number): void {
    const k = this.key(Math.floor(p[0] / this.cell), Math.floor(p[1] / this.cell), Math.floor(p[2] / this.cell));
    const l = this.cells.get(k);
    if (l) l.push(this.list.length);
    else this.cells.set(k, [this.list.length]);
    this.list.push({ p, shoot, i });
  }
  /** A push away from what is near (within one cell), and how much there is. A shoot's own newest points do not count. */
  push(p: V3, shoot: number, i: number): { away: V3; amount: number } {
    const away: V3 = [0, 0, 0];
    let amount = 0;
    const cx = Math.floor(p[0] / this.cell), cy = Math.floor(p[1] / this.cell), cz = Math.floor(p[2] / this.cell);
    for (let x = cx - 1; x <= cx + 1; x++)
      for (let y = cy - 1; y <= cy + 1; y++)
        for (let z = cz - 1; z <= cz + 1; z++) {
          const l = this.cells.get(this.key(x, y, z));
          if (!l) continue;
          for (const k of l) {
            const q = this.list[k];
            if (q.shoot === shoot && q.i > i - 8) continue;
            const dx = p[0] - q.p[0], dy = p[1] - q.p[1], dz = p[2] - q.p[2];
            const d = Math.hypot(dx, dy, dz);
            if (d >= this.cell) continue;
            const w = 1 - d / this.cell;
            amount += w;
            if (d > 1e-7) {
              away[0] += (dx / d) * w; away[1] += (dy / d) * w; away[2] += (dz / d) * w;
            }
          }
        }
    return { away, amount };
  }
}

/** Where the plants start: low on steep faces, spread sideways, the side toward the front (-z) first. */
function roots(s: Surface, count: number, size: number, leaf: number, seed: number, mask?: PointMask): { p: V3; n: V3 }[] {
  const all = scatterPoints(s.tris, 6000, { seed: seed * 31 + 5, onlyOnTop: 0, minDist: 0, mask });
  // nothing may sit against something else (the underside of a wall on the ground)
  const open = all.filter((c) => !s.ray(add(c.p, c.n, leaf * 0.05), c.n, leaf * 1.5) && !s.buried(add(c.p, c.n, leaf * 0.12)));
  if (!open.length) return [];
  const steep = open.filter((c) => Math.abs(c.n[1]) < 0.6);
  const from = steep.length >= 20 ? steep : open;
  let low = Infinity;
  for (const c of from) low = Math.min(low, c.p[1]);
  let band = Math.max(leaf * 1.5, size * 0.05);
  let near = from.filter((c) => c.p[1] <= low + band);
  while (near.length < count * 12 && near.length < from.length) {
    band *= 1.6;
    near = from.filter((c) => c.p[1] <= low + band);
  }
  const weight = near.map((c) => (c.n[2] < -0.6 ? 1 : Math.abs(c.n[0]) > 0.7 ? 0.4 : 0.25));
  const rnd = mulberry32(seed * 977 + 1);
  const chosen: { p: V3; n: V3 }[] = [];
  const dist = near.map(() => Infinity);
  // the first one somewhere along the front, then each as far from the others as it can be
  const front = near.filter((_, i) => weight[i] === 1);
  let next = front.length ? near.indexOf(front[Math.floor(rnd() * front.length)]) : Math.floor(rnd() * near.length);
  while (chosen.length < count && next >= 0) {
    const c = near[next];
    chosen.push(c);
    let best = -1, bestScore = 0;
    for (let i = 0; i < near.length; i++) {
      dist[i] = Math.min(dist[i], Math.hypot(near[i].p[0] - c.p[0], near[i].p[2] - c.p[2]));
      const score = dist[i] * weight[i] * (0.75 + 0.25 * rnd());
      if (score > bestScore) { bestScore = score; best = i; }
    }
    next = best;
  }
  return chosen;
}

interface Tip {
  shoot: number;
  c: V3;
  n: V3;
  d: V3;
  length: number;
  grown: number;
  branchIn: number;
  noiseSeed: number;
  /** Which side the next branch goes to. */
  side: number;
  outside: number;
  /** Out of the wall a ledge hangs from, while creeping under it. */
  wall: V3 | null;
  loose: boolean;
}

export const MAX_POINTS = 40_000;

/** `keepOff`: things the plant grows up to and no further (window glass). */
export function growPlant(s: Surface, o: GrowSettings, mask?: PointMask, keepOff?: Surface): Plant {
  const leaf = o.leafSize;
  const step = leaf * 0.5;
  const h = leaf * 0.12;
  const size = Math.max(s.tris.max[0] - s.tris.min[0], s.tris.max[1] - s.tris.min[1], s.tris.max[2] - s.tris.min[2]);
  const floor = s.tris.min[1];
  const rnd = mulberry32(o.seed * 7349 + 11);
  const crowd = new Crowd(leaf * 2.6);
  const shoots: Shoot[] = [];
  const tips: Tip[] = [];
  let total = 0, maxDist = 0;

  const gap = (): number => Math.max(2, Math.round((13 - 10 * clamp01(o.branching)) * (0.5 + rnd())));

  const start = (from: { c: V3; n: V3; d: V3; dist: number; wall?: V3 | null }, length: number, gen: number, parent: number, at: number, loose = false, first?: StemPoint): void => {
    const point: StemPoint = first ?? { base: from.c, m: from.n, d: from.d, n: from.n, dist: from.dist, loose: false };
    shoots.push({ points: [point], gen, parent, at });
    tips.push({ shoot: shoots.length - 1, c: from.c, n: from.n, d: from.d, length, grown: 0, branchIn: gap() + 2, noiseSeed: Math.floor(rnd() * 1e9), side: rnd() < 0.5 ? -1 : 1, outside: 0, wall: from.wall ?? null, loose });
  };

  for (const r of roots(s, o.plants, size, leaf, o.seed, mask)) {
    const up = unit(flat([0, 1, 0], r.n), [1, 0, 0]);
    const across = cross(r.n, up);
    // three stems fan out from each root
    for (const [turn, part] of [[0, 1], [0.85, 0.7], [-0.85, 0.7]]) {
      const a = turn + (rnd() - 0.5) * 0.5;
      const d = unit(add(mul(up, Math.cos(a)), across, Math.sin(a)));
      start({ c: r.p, n: r.n, d, dist: 0 }, o.reach * part * (0.8 + 0.35 * rnd()), 0, -1, 0);
    }
  }

  const maskAt = (q: V3, n: V3): number => {
    if (!mask) return 1;
    const hit = s.ray(add(q, n, leaf), mul(n, -1), leaf * 3) ?? s.near(q, leaf * 2);
    return hit ? mask(hit.tri, hit.u, hit.v, 1 - hit.u - hit.v) : 0;
  };

  /** The way the next step goes. */
  const steer = (t: Tip): V3 => {
    const n = t.n;
    let w = t.d;
    const up = flat([0, 1, 0], n);
    w = add(w, up, 0.3);
    // hardly ever back down a wall
    if (Math.abs(n[1]) < 0.5 && w[1] < -0.25) w = [w[0], w[1] * 0.4, w[2]];
    const turn = (noise1(t.grown / (step * 5), t.noiseSeed) + 0.5 * noise1(t.grown / (step * 1.7), t.noiseSeed + 7)) * o.wander * 0.75;
    w = add(mul(w, Math.cos(turn)), cross(n, w), Math.sin(turn));
    const shoot = shoots[t.shoot];
    const push = crowd.push(add(t.c, t.d, step * 2), t.shoot, shoot.points.length);
    const away = flat(push.away, n);
    if (len(away) > 1e-6) w = add(w, unit(away), Math.min(0.4, push.amount * 0.09));
    if (mask) {
      const side = unit(cross(n, t.d), [1, 0, 0]);
      const at = (k: number): number => maskAt(add(add(t.c, t.d, leaf * 1.5), side, k * leaf * 1.5), n);
      const l = at(1), r = at(-1);
      w = add(w, side, (l - r) * 0.8);
    }
    if (t.wall) {
      // under a ledge: along it, not out from the wall
      const out = dot(w, t.wall);
      if (out > 0) w = add(w, t.wall, -out);
    }
    return unit(flat(w, n), unit(flat(t.d, n), [1, 0, 0]));
  };

  /** Keeps a spot from ending up in or against the surface. */
  const clear = (c: V3, n: V3): V3 => {
    const p = add(c, n, h);
    const close = s.near(p, h * 0.8);
    return close ? add(add(close.p, close.n, h), n, -h) : c;
  };

  /** One step; false when the shoot has nowhere to go. Adds the points to the shoot. */
  const advance = (t: Tip): boolean => {
    const shoot = shoots[t.shoot];
    const last = shoot.points[shoot.points.length - 1];
    const push = (base: V3, m: V3, n: V3, d: V3, loose = false, faces?: [V3, V3]): void => {
      const prev = shoot.points[shoot.points.length - 1];
      const here = loose ? base : add(base, m, h);
      const was = prev.loose ? prev.base : add(prev.base, prev.m, h);
      const dist = prev.dist + len(sub(here, was));
      shoot.points.push({ base, m, n, d, dist, loose, ...(faces ? { faces } : {}) });
      crowd.add(base, t.shoot, shoot.points.length);
      t.grown += dist - prev.dist;
      maxDist = Math.max(maxDist, dist);
      total++;
    };

    if (t.loose) {
      // hanging free: gravity takes over bit by bit
      t.d = unit(add(t.d, [noise1(t.grown / leaf, t.noiseSeed) * 0.2, -0.28, noise1(t.grown / leaf, t.noiseSeed + 3) * 0.2]));
      const from = last.loose ? last.base : add(last.base, last.m, h);
      if (s.ray(from, t.d, step + h)) return false;
      const q = add(from, t.d, step);
      if (q[1] < floor + h || s.near(q, h * 0.8)) return false;
      push(q, t.n, t.n, t.d, true);
      return true;
    }

    const n = t.n;
    let d = steer(t);
    // the ground: turn back up
    if (t.c[1] + d[1] * step < floor + h && d[1] < 0) d = unit(flat([d[0], -d[1], d[2]], n), d);
    const p = add(t.c, n, h);
    const ahead = s.ray(p, d, step + h);
    if (ahead && dot(ahead.n, n) < 0.85) {
      // an inner corner: the stem lies the same distance from both faces, then turns up along the new one
      const n2 = ahead.n;
      const back = h / Math.max(0.3, -dot(d, n2));
      const k = add(p, d, Math.max(0, ahead.t - back));
      const on2 = add(k, n2, -h);
      let d2 = unit(flat(add(n, d, 0.25), n2), [1, 0, 0]);
      t.wall = null;
      if (n2[1] < -0.6) {
        // under a ledge: creep along it, rarely out over it, sometimes stop
        if (rnd() < 0.3) return false;
        if (rnd() < 0.9) {
          const along = unit(cross(n2, n), [1, 0, 0]);
          d2 = dot(along, t.d) + (rnd() - 0.5) * 0.3 < 0 ? mul(along, -1) : along;
          t.wall = n;
          t.length = Math.min(t.length, t.grown + leaf * (3 + rnd() * 6));
        }
      }
      push(add(add(k, n, -h), n2, -h), add(n, n2), unit(add(n, n2)), d, false, [n, n2]);
      t.c = on2;
      t.n = n2;
      t.d = d2;
      return true;
    }

    const q = add(p, d, step);
    const down = s.ray(q, mul(n, -1), h + step * 0.9);
    if (down && dot(down.n, n) > 0.3) {
      t.c = clear(down.p, down.n);
      t.n = down.n;
      t.d = unit(flat(d, down.n), d);
      push(t.c, t.n, t.n, t.d);
      return true;
    }

    // nothing below: an outer edge. Look back from below the face for the side the stem goes round onto
    for (const depth of [step * 0.7, step * 0.25, h]) {
      const o2 = add(q, n, -h - depth);
      const side = s.ray(o2, mul(d, -1), step + h);
      if (!side || dot(side.n, d) < 0.2) continue;
      const n2 = side.n;
      // where the old face and the new one meet
      const te = Math.max(0, dot(sub(side.p, t.c), n2) / Math.max(0.2, dot(d, n2)));
      const edge = add(t.c, d, te);
      const under = n[1] < -0.6;
      if (under && rnd() < 0.85) return false;
      const on = s.ray(add(add(edge, n, -step * 0.6), n2, h * 2), mul(n2, -1), h * 4);
      if (!on) continue;
      push(edge, add(n, n2), unit(add(n, n2)), d);
      t.c = on.p;
      t.n = on.n;
      t.d = unit(flat(mul(n, -1), on.n), [0, -1, 0]);
      t.wall = null;
      push(t.c, t.n, t.n, t.d);
      // over the lip of a ledge: now and then it just hangs down from here
      if (n[1] > 0.7 && rnd() < o.hang) {
        t.loose = true;
        t.d = unit(add([0, -0.6, 0], n2, 0.6));
        t.length = t.grown + leaf * (3 + rnd() * 7);
      }
      return true;
    }

    // thin or ragged places: the closest spot of the surface takes it
    const close = s.near(q, step * 1.2);
    if (!close || close.d < 1e-7) return false;
    if (dot(close.n, n) < -0.2) return false;
    t.c = add(add(close.p, close.n, h), close.n, -h);
    t.n = close.n;
    t.d = unit(flat(d, close.n), [0, -1, 0]);
    push(t.c, t.n, t.n, t.d);
    return true;
  };

  /** Cuts the new part of a shoot short where it went into a solid or through a thing to keep off; false when it was cut. */
  const stayedOut = (t: Tip, from: number): boolean => {
    const points = shoots[t.shoot].points;
    for (let i = from; i < points.length; i++) {
      const here = stemAt(points[i], h);
      if (!s.buried(here) && !keepOff?.crosses(stemAt(points[i - 1], h), here)) continue;
      points.length = i;
      return false;
    }
    return true;
  };

  /** A strand that leaves the underside of a ledge: out along it to just past its lip, then hanging free, where it can be seen. */
  const dangle = (t: Tip, out: V3, at: number, here: StemPoint): void => {
    const from = stemAt(here, h);
    let k = 1;
    while (k < 12 && s.ray(add(from, out, k * step * 0.5), [0, 1, 0], leaf * 4)) k++;
    const lip = add(from, out, k * step * 0.5 + rnd() * leaf * 0.4);
    if (k >= 12 || s.crosses(from, lip) || s.buried(lip) || keepOff?.crosses(from, lip)) return;
    const d = unit(add(add(mul(out, 0.4), [0, -0.7 - rnd() * 0.3, 0]), [rnd() - 0.5, 0, rnd() - 0.5], 0.4));
    start({ c: t.c, n: t.n, d, dist: here.dist }, leaf * (2.5 + rnd() * 6), 3, t.shoot, at, true, { ...here });
    shoots[shoots.length - 1].points.push({ base: lip, m: t.n, n: t.n, d, dist: here.dist + len(sub(lip, from)), loose: true });
  };

  // all shoots take one step in turn, so the plants grow together and keep out of each other's way
  const alive = (t: Tip): boolean => {
    if (t.grown >= t.length || total >= MAX_POINTS) return false;
    const shoot = shoots[t.shoot];
    const from = shoot.points.length;
    const went = advance(t);
    if (!stayedOut(t, from) || !went) return false;
    const at = shoot.points.length - 1;
    const here = shoot.points[at];
    if (mask && !t.loose) {
      t.outside = maskAt(t.c, t.n) < 0.5 ? t.outside + 1 : 0;
      if (t.outside > 2) return false;
    }
    // from under a ledge (a sill, a roof edge) a strand now and then hangs free
    if (!t.loose && t.wall && t.n[1] < -0.6 && rnd() < o.hang * 0.35) dangle(t, t.wall, at, here);
    if (!t.loose && --t.branchIn <= 0) {
      t.branchIn = gap();
      t.side = -t.side;
      const across = unit(cross(t.n, t.d), [1, 0, 0]);
      // toward the emptier side more often than not
      const full = (k: number): number => crowd.push(add(t.c, across, k * leaf * 2.5), t.shoot, 1e9).amount;
      let side = t.side;
      if (rnd() < 0.7 && full(side) > full(-side) + 0.5) side = -side;
      const angle = (0.52 + rnd() * 0.52) * side;
      const d = unit(add(mul(t.d, Math.cos(angle)), across, Math.sin(angle)));
      const left = Math.max(t.length - t.grown, o.reach * 0.2);
      const length = Math.min(o.reach * 0.65, left * (0.45 + 0.5 * rnd()));
      if (shoot.gen < 3 && length > leaf * 1.5 && here.dist < o.reach * 1.1) start({ c: t.c, n: t.n, d, dist: here.dist, wall: t.wall }, length, shoot.gen + 1, t.shoot, at, false, { ...here });
      // a loose runner that leaves the surface and droops
      if (shoot.gen >= 1 && rnd() < o.hang * 0.22 && Math.abs(t.n[1]) < 0.5) {
        start({ c: t.c, n: t.n, d: unit(add(add(t.n, [0, 0.35, 0]), across, (rnd() - 0.5) * 1.5)), dist: here.dist }, leaf * (2.5 + rnd() * 5), 3, t.shoot, at, true, { ...here });
      }
    }
    return true;
  };

  for (let round = 0; round < 4000 && tips.length; round++) {
    for (let i = 0; i < tips.length; ) {
      if (alive(tips[i])) i++;
      else tips.splice(i, 1);
    }
  }
  const kept = shoots.filter((q) => q.points.length > 1);
  const number = new Map(kept.map((q, i) => [q, i]));
  return { shoots: kept.map((q) => ({ ...q, parent: q.parent < 0 ? -1 : (number.get(shoots[q.parent]) ?? -1) })), maxDist, step };
}

/** Where a stem point is in space at `off` from the surface. */
export const stemAt = (p: StemPoint, off: number): V3 => (p.loose ? p.base : add(p.base, p.m, off));

/* ------------------------------------------------------------------ meshes */

/** One leaf (or one stem ring): its vertices, where it hangs from and when it appears. */
interface Bit {
  start: number;
  count: number;
  anchor: V3;
  born: number;
  /** A leaf's size, squared. */
  area?: number;
}
interface Ring extends Bit {
  /** The ring before it in the stem, for the growing tip. */
  from: V3;
  fromDist: number;
}

export interface BuiltPlant {
  stems: ParsedModel;
  leaves: ParsedModel;
  rings: Ring[];
  bits: Bit[];
  /** Length of plant over which a leaf or the tip of a stem comes to its full size. */
  ease: number;
  maxDist: number;
  /** For Growth 0, 0.05 .. 1: the length along the plant up to which it is grown, so that each step brings about as much new leaf. */
  spread: number[];
  leafCount: number;
  /** Leaves left out to stay under the triangle limit. */
  leftOut: number;
}

interface Buf {
  pos: number[];
  nrm: number[];
  col: number[];
  idx: number[];
}
const buf = (): Buf => ({ pos: [], nrm: [], col: [], idx: [] });
const byte = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));

/** Note on winding: the app's space is a mirror of the right-handed one, so a front face's corners give a cross product that points AWAY
 * from its normal (lib/mesh-edit.ts). Wound the other way, the renderer takes every leaf for its own back and the sun never lights it. */
function model(b: Buf): ParsedModel {
  const positions = new Float32Array(b.pos);
  const vertexCount = positions.length / 3;
  return {
    positions,
    normals: new Float32Array(b.nrm),
    uvs: new Float32Array(vertexCount * 2),
    colors: new Uint8Array(b.col),
    indices: Uint32Array.from(b.idx),
    groups: [{ start: 0, count: b.idx.length, material: 0 }],
    materials: [{ ...DEFAULT_MATERIAL, baseColor: [1, 1, 1, 1], doubleSided: true }],
    bounds: computeBounds(positions),
    vertexCount,
    triangleCount: b.idx.length / 3,
    hasUVs: false,
    hasColors: true,
    notes: [],
  };
}

const SIDES = 5;

/** A ring of `SIDES` corners around `c`, at right angles to `dir`. */
function ring(b: Buf, c: V3, dir: V3, ref: V3, r: number, color: number[]): void {
  const a = unit(flat(ref, dir), unit(flat([1, 0, 0], dir), [0, 0, 1]));
  const e = cross(dir, a);
  for (let k = 0; k < SIDES; k++) {
    const t = (k / SIDES) * Math.PI * 2;
    const nx = a[0] * Math.cos(t) + e[0] * Math.sin(t), ny = a[1] * Math.cos(t) + e[1] * Math.sin(t), nz = a[2] * Math.cos(t) + e[2] * Math.sin(t);
    b.pos.push(c[0] + nx * r, c[1] + ny * r, c[2] + nz * r);
    b.nrm.push(nx, ny, nz);
    b.col.push(color[0], color[1], color[2], 255);
  }
}

/** Length of stem from each point of each shoot on, its own and that of everything growing from it beyond there. */
function carried(plant: Plant): number[][] {
  const extra = plant.shoots.map((q) => q.points.map(() => 0));
  const load: number[][] = plant.shoots.map((q) => q.points.map(() => 0));
  // a shoot comes after the one it grew from, so from the back every branch is done before its stem
  for (let i = plant.shoots.length - 1; i >= 0; i--) {
    const q = plant.shoots[i];
    const l = load[i];
    for (let k = q.points.length - 1; k >= 0; k--) l[k] = extra[i][k] + (k + 1 < q.points.length ? l[k + 1] + (q.points[k + 1].dist - q.points[k].dist) : 0);
    if (q.parent >= 0 && plant.shoots[q.parent]) extra[q.parent][Math.min(q.at, extra[q.parent].length - 1)] += l[0];
  }
  return load;
}

export function buildPlant(plant: Plant, s: Surface, o: GrowSettings, look: LookSettings, maxTriangles: number, own: Thing | null, keepOff?: Surface): BuiltPlant {
  const leaf = o.leafSize;
  const h = leaf * 0.12;
  const rnd = mulberry32(o.seed * 4027 + 3);
  const load = carried(plant);
  const heaviest = Math.max(1e-6, ...load.map((l) => l[0]));
  const stems = buf();
  const rings: Ring[] = [];

  plant.shoots.forEach((q, si) => {
    let prevStart = -1;
    let prev: { c: V3; dist: number } | null = null;
    let ref: V3 = q.points[0].n;
    for (let k = 0; k < q.points.length; k++) {
      const p = q.points[k];
      const thick = Math.sqrt(Math.min(1, (load[si][k] + leaf) / heaviest));
      const r = leaf * (0.02 + (q.gen === 0 ? 0.1 : 0.07 / q.gen) * thick) * (p.loose ? 0.6 : 1);
      // a bit wavy: in and out a little, never into the surface
      const off = Math.max(h, r * 1.05) + leaf * 0.04 * (0.5 + 0.5 * noise1(p.dist / (leaf * 0.9), si * 13 + 1));
      const c = stemAt(p, off);
      const before = k ? q.points[k - 1] : null;
      const after = q.points[k + 1];
      const dir = unit(sub(after ? stemAt(after, off) : c, before ? stemAt(before, off) : c), p.d);
      const young = clamp01(1 - load[si][k] / (leaf * 8));
      const color = [0, 1, 2].map((i) => byte((look.stemColor[i] + (look.leafColor[i] * 1.1 - look.stemColor[i]) * young * 0.6) * (0.9 + 0.2 * rnd())));
      const start = stems.pos.length / 3;
      ref = unit(flat(ref, dir), p.n);
      ring(stems, c, dir, ref, r, color);
      rings.push({ start, count: SIDES, anchor: c, born: p.dist, from: prev?.c ?? c, fromDist: prev?.dist ?? p.dist });
      if (prevStart >= 0) {
        for (let j = 0; j < SIDES; j++) {
          const a = prevStart + j, b = prevStart + ((j + 1) % SIDES), c2 = start + j, d = start + ((j + 1) % SIDES);
          stems.idx.push(a, c2, b, b, c2, d);
        }
      }
      prevStart = start;
      prev = { c, dist: p.dist };
    }
  });

  /* ---- where the leaves go ---- */
  interface Spot { point: StemPoint; side: number; reach: number; scale: number; age: number; born: number; key: number }
  const spots: Spot[] = [];
  const density = clamp01(o.leaves);
  plant.shoots.forEach((q, si) => {
    if (density <= 0) return;
    let side = rnd() < 0.5 ? -1 : 1;
    for (let k = 1; k < q.points.length; k++) {
      const p = q.points[k];
      side = -side;
      // old = much stem grows beyond here; toward the tips the leaves are few, small and light
      const age = smooth(load[si][k] / (o.reach * 0.55));
      const tip = clamp01((q.points[q.points.length - 1].dist - p.dist) / (leaf * 4));
      const many = p.loose ? 0.55 : (0.25 + 1.0 * density) * (0.8 + 2.0 * age * density) * (0.6 + 0.4 * tip);
      const n = Math.floor(many + rnd());
      for (let j = 0; j < n; j++) {
        const before = q.points[k - 1];
        const t = j ? rnd() : 1;
        const point: StemPoint = j && !p.loose && !before.loose && dot(before.n, p.n) > 0.95 ? { ...p, base: add(before.base, sub(p.base, before.base), t) } : p;
        spots.push({
          point, side: j % 2 ? -side : side,
          // further stalks fill the gaps between stems
          reach: leaf * (p.loose ? 0.2 : 0.2 + rnd() * (j ? 0.95 : 0.45) * (0.6 + age * 0.6)),
          scale: (0.45 + 0.55 * tip) * (0.8 + 0.3 * age) * (0.72 + 0.5 * rnd()) * (p.loose ? 0.75 : 1),
          age, born: p.dist + rnd() * leaf * 0.5, key: rnd(),
        });
      }
    }
    // a last little one at the very tip
    const end = q.points[q.points.length - 1];
    spots.push({ point: end, side: 1, reach: leaf * 0.05, scale: 0.4, age: 0, born: end.dist, key: rnd() });
  });

  const shape = ivyLeaf();
  const leafTris = (own ? own.indices.length / 3 : shape.indices.length / 3) + 6;
  const room = Math.max(0, Math.floor((maxTriangles - stems.idx.length / 3) / leafTris));
  const keep = spots.length > room ? spots.filter((sp) => sp.key < room / spots.length).slice(0, room) : spots;

  const out = buf();
  const bits: Bit[] = [];
  for (const sp of keep) {
    const p = sp.point;
    const n = p.n;
    const stem = stemAt(p, h);
    const across = unit(cross(n, p.d), [1, 0, 0]);
    let side = sp.side;
    // the far end of the stalk; a wall in the way turns it to the other side
    // how far out from the wall: the deeper ones are darker, as under a real tile of leaves
    const depth = rnd();
    const lift = leaf * (0.08 + 0.65 * depth * (0.45 + sp.age));
    const along = (rnd() - 0.35) * leaf * 0.7;
    const stalkTo = (k: number): V3 => add(add(add(stem, across, k * sp.reach), p.d, along), n, lift);
    let at = stalkTo(side);
    const blocked = (to: V3): boolean => s.crosses(stem, to);
    if (blocked(at)) {
      side = -side;
      at = stalkTo(side);
      if (blocked(at)) at = add(stem, n, lift * 0.5);
    }

    // out of the wall and a little up to the light; the tip hangs down. Each leaf leans its own way: seen edge-on (round a corner)
    // leaves that all lie alike line up like the teeth of a comb
    let N = unit(add(add(n, [0, 0.15 + rnd() * 0.55, 0]), [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], 1.15), n);
    if (dot(N, n) < 0.25) N = unit(add(N, n, 0.25 - dot(N, n) + 0.2), n);
    let T = flat([0, -1, 0], N);
    if (len(T) < 0.35) T = add(T, flat(add(mul(across, side), p.d, rnd() - 0.5), N), 1);
    T = unit(T, across);
    let X = cross(T, N);
    const spin = (rnd() - 0.5) * 2.5 + side * 0.3 * Math.sign(dot(across, X) || 1);
    // how much it is folded and curled
    const curl = 0.6 + rnd() * 1.1;
    T = unit(add(mul(T, Math.cos(spin)), X, Math.sin(spin)));
    X = cross(T, N);
    const size = leaf * sp.scale * 1.08;

    // colour: old leaves large and dark, young ones lighter and yellower
    const v = look.variety;
    const young = 1 - sp.age;
    const bright = (0.8 + 0.42 * young * young) * (0.68 + 0.6 * depth) * (1 + (rnd() - 0.5) * v * 0.7);
    const warm = (rnd() - 0.5) * v * 0.35 + young * young * 0.12;
    const base: V3 = [look.leafColor[0] * bright * (1 + warm * 1.6), look.leafColor[1] * bright * (1 + warm * 0.35), look.leafColor[2] * bright * (1 - warm)];

    // a wall beside the leaf makes it smaller
    let fit = 1;
    for (const [a, b] of [[0, 0.95], [0.5, 0.4], [-0.5, 0.4]]) {
      const v = add(mul(X, a * size), T, b * size);
      const l = len(v);
      const hit = s.ray(at, mul(v, 1 / l), l);
      if (hit) fit = Math.min(fit, Math.max(0.3, hit.t / l));
    }
    const wide = size * fit;

    const start = out.pos.length / 3;
    const firstIndex = out.idx.length;
    const faces: V3[] = p.loose ? [] : (p.faces ?? [n]);
    // keeps what would reach into the surface just out of it
    const put = (x: number, y: number, z: number): void => {
      let q: V3 = [x, y, z];
      for (const f of faces) {
        const under = dot(sub(q, p.base), f);
        // only just under counts: far behind the face is past an edge, where there is room
        if (under < leaf * 0.04 && under > -leaf * 1.2) q = add(q, f, leaf * 0.04 - under);
      }
      out.pos.push(q[0], q[1], q[2]);
    };

    // the stalk, three sides, from the stem to the leaf
    {
      const dir = unit(sub(at, stem), N);
      const a = unit(flat(N, dir), unit(flat(across, dir), [1, 0, 0]));
      const e = cross(dir, a);
      const stalk = [0, 1, 2].map((i) => byte((look.stemColor[i] + base[i] * 2) * 0.33));
      for (const [c, r] of [[stem, leaf * 0.018], [at, leaf * 0.012]] as [V3, number][]) {
        for (let k = 0; k < 3; k++) {
          const t = (k / 3) * Math.PI * 2;
          const d: V3 = add(mul(a, Math.cos(t)), e, Math.sin(t));
          put(c[0] + d[0] * r, c[1] + d[1] * r, c[2] + d[2] * r);
          out.nrm.push(d[0], d[1], d[2]);
          out.col.push(stalk[0], stalk[1], stalk[2], 255);
        }
      }
      for (let k = 0; k < 3; k++) {
        const a0 = start + k, b0 = start + ((k + 1) % 3), a1 = a0 + 3, b1 = b0 + 3;
        out.idx.push(a0, a1, b0, b0, a1, b1);
      }
    }

    const first = out.pos.length / 3;
    const turned = (x: number, y: number, z: number): V3 => [X[0] * x + T[0] * y + N[0] * z, X[1] * x + T[1] * y + N[1] * z, X[2] * x + T[2] * y + N[2] * z];
    if (own) {
      // the longest side of your leaf points to the tip, its flattest side looks out
      const long = own.longAxis, up = own.upAxis, third = 3 - long - up;
      const k = wide / (own.extent[long] || 1);
      const flip = (up - long + 3) % 3 === 1 ? 1 : -1;
      const pick = (arr: Float32Array, i: number, axis: number): number => arr[i * 3 + axis];
      for (let i = 0; i < own.positions.length / 3; i++) {
        const q = turned(
          (pick(own.positions, i, third) - own.center[third]) * k * flip,
          (pick(own.positions, i, long) - own.center[long] + own.extent[long] / 2) * k,
          (pick(own.positions, i, up) - own.center[up]) * k,
        );
        put(at[0] + q[0], at[1] + q[1], at[2] + q[2]);
        const nq = turned(pick(own.normals, i, third) * flip, pick(own.normals, i, long), pick(own.normals, i, up));
        out.nrm.push(nq[0], nq[1], nq[2]);
        const c = own.colors;
        const jitter = 1 + (bright - 1) * 0.6;
        out.col.push(Math.min(255, c[i * 4] * jitter), Math.min(255, c[i * 4 + 1] * jitter), Math.min(255, c[i * 4 + 2] * jitter), c[i * 4 + 3]);
      }
      for (const i of own.indices) out.idx.push(first + i);
    } else {
      for (let i = 0; i < shape.tone.length; i++) {
        const q = turned(shape.positions[i * 3] * wide, shape.positions[i * 3 + 1] * wide, shape.positions[i * 3 + 2] * wide * curl);
        put(at[0] + q[0], at[1] + q[1], at[2] + q[2]);
        const nq = unit(turned(shape.normals[i * 3] * curl, shape.normals[i * 3 + 1] * curl, shape.normals[i * 3 + 2]), N);
        out.nrm.push(nq[0], nq[1], nq[2]);
        const t = shape.tone[i], r = shape.rib[i];
        // veins are a pale yellow green of their own, much the same on dark and light leaves
        out.col.push(
          byte(base[0] * t * (1 - r) + (base[0] * 1.6 + 0.2) * r),
          byte(base[1] * t * (1 - r) + (base[1] * 1.25 + 0.2) * r),
          byte(base[2] * t * (1 - r) + (base[2] * 1.3 + 0.08) * r),
          255,
        );
      }
      for (let i = 0; i < shape.indices.length; i += 3) out.idx.push(first + shape.indices[i], first + shape.indices[i + 2], first + shape.indices[i + 1]);
    }
    // a leaf that would be in a solid, or reach through a thing to keep off, is left away
    let gone = s.buried(at);
    for (let i = first; !gone && keepOff && i < out.pos.length / 3; i++) gone = keepOff.crosses(stem, [out.pos[i * 3], out.pos[i * 3 + 1], out.pos[i * 3 + 2]]);
    if (gone) {
      out.pos.length = out.nrm.length = start * 3;
      out.col.length = start * 4;
      out.idx.length = firstIndex;
      continue;
    }
    bits.push({ start, count: out.pos.length / 3 - start, anchor: stem, born: sp.born, area: wide * wide });
  }

  return { stems: model(stems), leaves: model(out), rings, bits, spread: spreadOf(bits, plant.maxDist + leaf), ease: leaf * 3, maxDist: plant.maxDist + leaf, leafCount: bits.length, leftOut: spots.length - keep.length };
}

const SPREAD = 20;

/** Most of a plant lies near its roots, so Growth by plain length would be all but done at 0.75: go by leaf area instead. */
function spreadOf(bits: Bit[], maxDist: number): number[] {
  const byAge = [...bits].sort((a, b) => a.born - b.born);
  const total = byAge.reduce((sum, b) => sum + (b.area ?? 0), 0);
  const out = [0];
  let sum = 0, i = 0;
  for (let k = 1; k < SPREAD; k++) {
    const want = (total * k) / SPREAD;
    while (i < byAge.length && sum < want) sum += byAge[i++].area ?? 0;
    // a little of the plain length as well, so the last long runners do not all shoot out at the end
    const along = total > 0 && i > 0 ? byAge[i - 1].born : (maxDist * k) / SPREAD;
    out.push(Math.max(out[k - 1], along * 0.85 + ((maxDist * k) / SPREAD) * 0.15));
  }
  out.push(maxDist);
  return out;
}

/** Pulls the vertices of one thing toward `to` (0 = all there, 1 = as built, about its own anchor). */
function shrink(out: Float32Array, src: Float32Array, b: Bit, to: V3, k: number): void {
  for (let i = b.start * 3, end = (b.start + b.count) * 3; i < end; i += 3) {
    out[i] = to[0] + (src[i] - b.anchor[0]) * k;
    out[i + 1] = to[1] + (src[i + 1] - b.anchor[1]) * k;
    out[i + 2] = to[2] + (src[i + 2] - b.anchor[2]) * k;
  }
}

/**
 * The plant at a Growth of 0..1: the same triangles, with what has not grown yet drawn down to nothing. At 1 the built meshes
 * themselves. New leaves scale up from their stalk, the stem's tip is thin and pointed.
 */
export function cutPlant(built: BuiltPlant, growth: number): { stems: ParsedModel; leaves: ParsedModel } {
  if (growth >= 1) return { stems: built.stems, leaves: built.leaves };
  const { ease } = built;
  const at = clamp01(growth) * SPREAD;
  const k = Math.min(SPREAD - 1, Math.floor(at));
  const upTo = built.spread[k] + (built.spread[k + 1] - built.spread[k]) * (at - k) + clamp01(growth) * ease;
  const sp = built.stems.positions.slice();
  for (const r of built.rings) {
    const left = upTo - r.born;
    if (left >= ease * 2) continue;
    if (left >= 0) {
      shrink(sp, built.stems.positions, r, r.anchor, 0.2 + 0.8 * (left / (ease * 2)));
    } else if (upTo > r.fromDist) {
      // the tip, between two points
      const t = (upTo - r.fromDist) / Math.max(1e-9, r.born - r.fromDist);
      shrink(sp, built.stems.positions, r, add(r.from, sub(r.anchor, r.from), t), 0);
    } else shrink(sp, built.stems.positions, r, r.anchor, 0);
  }
  const lp = built.leaves.positions.slice();
  for (const b of built.bits) {
    const left = upTo - b.born;
    if (left >= ease) continue;
    shrink(lp, built.leaves.positions, b, b.anchor, smooth(left / ease));
  }
  return { stems: { ...built.stems, positions: sp }, leaves: { ...built.leaves, positions: lp } };
}
