/**
 * The skin round a set of points, and a flat triangle net over them (Surface from Points). One small well-known algorithm written here,
 * no libraries: Quickhull (Barber, Dobkin, Huhdanpaa 1996), a convex hull in 3D that keeps, for every face, the points still outside it
 * and adds the farthest one each round.
 *
 *  - `convexHull`: the faces of the smallest convex solid holding the points (outward, counter-clockwise seen from outside).
 *  - `delaunayTriangles`: the Delaunay triangle net of flat points, from the same routine: lift each point (x, y) to (x, y, x² + y²); the
 *    LOWER faces of the hull of the lifted points are exactly the Delaunay triangles (no point lies inside the circle of any triangle).
 *
 * Points that are not finite numbers are ignored, as are copies of the same spot. Pure CPU maths on typed arrays.
 */

interface Face {
  a: number;
  b: number;
  c: number;
  nx: number;
  ny: number;
  nz: number;
  d: number;
  /** Points above this face, not yet inside the hull. */
  out: number[];
  alive: boolean;
}

/** Plane distance below which a point counts as on the plane (the points are scaled to a unit box first). */
const EPS = 1e-10;

/**
 * Triangles (3 point numbers each, counter-clockwise seen from outside) of the convex hull of the points in `P` (x y z per point, `count`
 * points). Empty when the points are flat, a line or fewer than 4 different spots. Points inside a face or on its flat part may be left out
 * of the faces (they are not corners).
 */
export function convexHull(P: ArrayLike<number>, count: number): Uint32Array {
  const ids: number[] = [];
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    if (!isFinite(x) || !isFinite(y) || !isFinite(z)) continue;
    ids.push(i);
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  if (ids.length < 4) return new Uint32Array(0);
  const size = Math.max(x1 - x0, y1 - y0, z1 - z0);
  if (!(size > 0)) return new Uint32Array(0);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
  // a unit box, so the tolerance means the same for every size
  const n = ids.length;
  const Q = new Float64Array(n * 3);
  for (let k = 0; k < n; k++) {
    const i = ids[k];
    Q[k * 3] = (P[i * 3] - cx) / size;
    Q[k * 3 + 1] = (P[i * 3 + 1] - cy) / size;
    Q[k * 3 + 2] = (P[i * 3 + 2] - cz) / size;
  }
  const faces = quickhull(Q, n);
  const out = new Uint32Array(faces.length * 3);
  faces.forEach((f, t) => { out[t * 3] = ids[f[0]]; out[t * 3 + 1] = ids[f[1]]; out[t * 3 + 2] = ids[f[2]]; });
  return out;
}

/** The hull of `Q` (n points in a unit box) as [a, b, c] triples of point numbers. */
function quickhull(Q: Float64Array, n: number): [number, number, number][] {
  // the first four corners: the two farthest apart along x, then the farthest from their line, then from their plane
  let i0 = 0, i1 = 0;
  for (let i = 1; i < n; i++) {
    if (Q[i * 3] < Q[i0 * 3]) i0 = i;
    if (Q[i * 3] > Q[i1 * 3]) i1 = i;
  }
  if (i0 === i1) {
    // no spread along x: take the longest of y, z
    for (let k = 1; k < 3; k++) {
      for (let i = 0; i < n; i++) {
        if (Q[i * 3 + k] < Q[i0 * 3 + k]) i0 = i;
        if (Q[i * 3 + k] > Q[i1 * 3 + k]) i1 = i;
      }
      if (i0 !== i1) break;
    }
  }
  const pt = (i: number): [number, number, number] => [Q[i * 3], Q[i * 3 + 1], Q[i * 3 + 2]];
  const ax = pt(i0), bx = pt(i1);
  const ab = [bx[0] - ax[0], bx[1] - ax[1], bx[2] - ax[2]];
  const abl = Math.hypot(ab[0], ab[1], ab[2]);
  if (!(abl > EPS)) return [];
  let i2 = -1, best = EPS;
  for (let i = 0; i < n; i++) {
    const v = [Q[i * 3] - ax[0], Q[i * 3 + 1] - ax[1], Q[i * 3 + 2] - ax[2]];
    const cr = [ab[1] * v[2] - ab[2] * v[1], ab[2] * v[0] - ab[0] * v[2], ab[0] * v[1] - ab[1] * v[0]];
    const dist = Math.hypot(cr[0], cr[1], cr[2]) / abl;
    if (dist > best) { best = dist; i2 = i; }
  }
  if (i2 < 0) return [];
  const cxp = pt(i2);
  const nrm = (() => {
    const u = ab, v = [cxp[0] - ax[0], cxp[1] - ax[1], cxp[2] - ax[2]];
    const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(c[0], c[1], c[2]);
    return [c[0] / l, c[1] / l, c[2] / l];
  })();
  let i3 = -1;
  best = EPS;
  for (let i = 0; i < n; i++) {
    const dist = Math.abs((Q[i * 3] - ax[0]) * nrm[0] + (Q[i * 3 + 1] - ax[1]) * nrm[1] + (Q[i * 3 + 2] - ax[2]) * nrm[2]);
    if (dist > best) { best = dist; i3 = i; }
  }
  if (i3 < 0) return [];

  const faces: Face[] = [];
  const edge = new Map<number, number>();
  const key = (a: number, b: number): number => a * n + b;
  const make = (a: number, b: number, c: number): Face => {
    const ux = Q[b * 3] - Q[a * 3], uy = Q[b * 3 + 1] - Q[a * 3 + 1], uz = Q[b * 3 + 2] - Q[a * 3 + 2];
    const vx = Q[c * 3] - Q[a * 3], vy = Q[c * 3 + 1] - Q[a * 3 + 1], vz = Q[c * 3 + 2] - Q[a * 3 + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l > 0) { nx /= l; ny /= l; nz /= l; }
    const f: Face = { a, b, c, nx, ny, nz, d: nx * Q[a * 3] + ny * Q[a * 3 + 1] + nz * Q[a * 3 + 2], out: [], alive: true };
    const id = faces.length;
    faces.push(f);
    edge.set(key(a, b), id);
    edge.set(key(b, c), id);
    edge.set(key(c, a), id);
    return f;
  };
  const dist = (f: Face, i: number): number => f.nx * Q[i * 3] + f.ny * Q[i * 3 + 1] + f.nz * Q[i * 3 + 2] - f.d;

  // the starting solid, every face turned to look away from its middle
  const mid = [0, 1, 2].map((k) => (Q[i0 * 3 + k] + Q[i1 * 3 + k] + Q[i2 * 3 + k] + Q[i3 * 3 + k]) / 4);
  const tet: [number, number, number][] = [[i0, i1, i2], [i0, i1, i3], [i1, i2, i3], [i0, i2, i3]];
  for (const [a, b, c] of tet) {
    const ux = Q[b * 3] - Q[a * 3], uy = Q[b * 3 + 1] - Q[a * 3 + 1], uz = Q[b * 3 + 2] - Q[a * 3 + 2];
    const vx = Q[c * 3] - Q[a * 3], vy = Q[c * 3 + 1] - Q[a * 3 + 1], vz = Q[c * 3 + 2] - Q[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const inward = nx * (mid[0] - Q[a * 3]) + ny * (mid[1] - Q[a * 3 + 1]) + nz * (mid[2] - Q[a * 3 + 2]) > 0;
    if (inward) make(a, c, b); else make(a, b, c);
  }
  const assign = (i: number, list: Face[]): void => {
    for (const f of list) if (dist(f, i) > EPS) { f.out.push(i); return; }
  };
  const start = faces.slice();
  for (let i = 0; i < n; i++) if (i !== i0 && i !== i1 && i !== i2 && i !== i3) assign(i, start);

  const todo: Face[] = faces.filter((f) => f.out.length > 0);
  const visible: Face[] = [];
  while (todo.length) {
    const f0 = todo.pop()!;
    if (!f0.alive || f0.out.length === 0) continue;
    // the farthest point above this face
    let e = f0.out[0], far = dist(f0, e);
    for (const i of f0.out) { const d = dist(f0, i); if (d > far) { far = d; e = i; } }
    // every face that can see it: spread from f0 over neighbours
    visible.length = 0;
    const seen = new Set<Face>([f0]);
    const queue: Face[] = [f0];
    while (queue.length) {
      const f = queue.pop()!;
      visible.push(f);
      for (const [a, b] of [[f.a, f.b], [f.b, f.c], [f.c, f.a]] as const) {
        const g = faces[edge.get(key(b, a)) ?? -1];
        if (g && g.alive && !seen.has(g) && dist(g, e) > EPS) { seen.add(g); queue.push(g); }
      }
    }
    // the rim: edges of seen faces whose other side is not seen
    const rim: [number, number][] = [];
    for (const f of visible) {
      for (const [a, b] of [[f.a, f.b], [f.b, f.c], [f.c, f.a]] as const) {
        const g = faces[edge.get(key(b, a)) ?? -1];
        if (!g || !seen.has(g)) rim.push([a, b]);
      }
    }
    const loose: number[] = [];
    for (const f of visible) {
      for (const i of f.out) if (i !== e) loose.push(i);
      f.alive = false;
      f.out = [];
      edge.delete(key(f.a, f.b));
      edge.delete(key(f.b, f.c));
      edge.delete(key(f.c, f.a));
    }
    const fresh: Face[] = [];
    for (const [a, b] of rim) fresh.push(make(a, b, e));
    for (const i of loose) assign(i, fresh);
    for (const f of fresh) if (f.out.length) todo.push(f);
  }
  const out: [number, number, number][] = [];
  for (const f of faces) if (f.alive) out.push([f.a, f.b, f.c]);
  return out;
}

/** Axis choices for the flat net: which two coordinates are used, in the order that makes the net face the viewer. */
export type SheetPlane = 'front' | 'above' | 'side';

/** [u axis, v axis]: cross(u, v) points toward the viewer (the camera sits at -z; above = +y; side = +x). */
const PLANE_AXES: Record<SheetPlane, [number, number]> = { front: [1, 0], above: [2, 0], side: [1, 2] };

/** The plane a cloud of points lies flattest in: the axis it is thinnest along decides (z = seen from the front, y = from above, x = from the side). */
export function flattestPlane(P: ArrayLike<number>, count: number): SheetPlane {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      const v = P[i * 3 + k];
      if (!isFinite(v)) continue;
      if (v < lo[k]) lo[k] = v;
      if (v > hi[k]) hi[k] = v;
    }
  }
  const ext = [0, 1, 2].map((k) => (hi[k] >= lo[k] ? hi[k] - lo[k] : 0));
  if (ext[2] <= ext[1] && ext[2] <= ext[0]) return 'front';
  if (ext[1] <= ext[0]) return 'above';
  return 'side';
}

/**
 * The Delaunay triangle net of the points seen in `plane` (the third coordinate is just carried along, so a bumpy sheet stays bumpy):
 * triangles (3 point numbers each) wound so their direction faces the viewer. Empty when fewer than 3 different spots or all on one line.
 */
export function delaunayTriangles(P: ArrayLike<number>, count: number, plane: SheetPlane): Uint32Array {
  const [ua, va] = PLANE_AXES[plane];
  const L = new Float64Array(count * 3);
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (let i = 0; i < count; i++) {
    const u = P[i * 3 + ua], v = P[i * 3 + va];
    if (!isFinite(u) || !isFinite(v)) { L[i * 3] = NaN; continue; }
    if (u < u0) u0 = u;
    if (u > u1) u1 = u;
    if (v < v0) v0 = v;
    if (v > v1) v1 = v;
  }
  const size = Math.max(u1 - u0, v1 - v0);
  if (!(size > 0)) return new Uint32Array(0);
  for (let i = 0; i < count; i++) {
    if (L[i * 3] !== L[i * 3]) continue;
    const u = (P[i * 3 + ua] - (u0 + u1) / 2) / size, v = (P[i * 3 + va] - (v0 + v1) / 2) / size;
    L[i * 3] = u;
    L[i * 3 + 1] = v;
    L[i * 3 + 2] = u * u + v * v;
  }
  let hull = convexHull(L, count);
  if (!hull.length) {
    // the points all sit on one circle (the four corners of a picture): the lifted points are flat, so nudge the lifts a hair apart
    const good: number[] = [];
    for (let i = 0; i < count; i++) if (L[i * 3] === L[i * 3]) good.push(i);
    if (good.length < 3) return new Uint32Array(0);
    for (const i of good) L[i * 3 + 2] += 1e-6 * hash01(i);
    hull = convexHull(L, count);
    if (!hull.length) return triangleOfThree(L, good);
  }
  const out: number[] = [];
  // the underside of the lifted points; looking from +lift a counter-clockwise face of the underside runs clockwise, so flip it
  for (let t = 0; t < hull.length; t += 3) {
    const a = hull[t], b = hull[t + 1], c = hull[t + 2];
    const ux = L[b * 3] - L[a * 3], uy = L[b * 3 + 1] - L[a * 3 + 1], uz = L[b * 3 + 2] - L[a * 3 + 2];
    const vx = L[c * 3] - L[a * 3], vy = L[c * 3 + 1] - L[a * 3 + 1], vz = L[c * 3 + 2] - L[a * 3 + 2];
    const nz = ux * vy - uy * vx;
    const nl = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, nz);
    if (nl > 0 && nz / nl < -1e-9) out.push(a, c, b);
  }
  return Uint32Array.from(out);
}

const hash01 = (i: number): number => {
  let h = Math.imul(i + 1, 0x9e3779b1) ^ 0x85ebca6b;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 12)) >>> 0) / 4294967296;
};

/** With only three different spots there is no solid to wrap: one triangle (or nothing when they are in a line). */
function triangleOfThree(L: Float64Array, good: number[]): Uint32Array {
  const spots: number[] = [];
  for (const i of good) if (!spots.some((j) => Math.abs(L[j * 3] - L[i * 3]) < 1e-12 && Math.abs(L[j * 3 + 1] - L[i * 3 + 1]) < 1e-12)) spots.push(i);
  if (spots.length !== 3) return new Uint32Array(0);
  const [a, b, c] = spots;
  const area = (L[b * 3] - L[a * 3]) * (L[c * 3 + 1] - L[a * 3 + 1]) - (L[b * 3 + 1] - L[a * 3 + 1]) * (L[c * 3] - L[a * 3]);
  if (Math.abs(area) < 1e-12) return new Uint32Array(0);
  return area > 0 ? Uint32Array.from([a, b, c]) : Uint32Array.from([a, c, b]);
}
