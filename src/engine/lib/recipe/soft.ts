/**
 * `join / cut / common ... soft=r`: the seam of a boolean rounded with radius r, like a ball rolling along it. PURE.
 * The boolean is made as usual; its triangles near the seam are split until they are small against r, and those points are then
 * moved onto the rounded surface (worked out from the distances to both solids) and relaxed along it. Points are only moved and
 * edges split, so the mesh stays as closed as it was.
 */
import { triangulate, type EditMesh, type V3 } from '../mesh-edit';
import type { BooleanOp } from './booleans';

export const MAX_SOFT_TRIANGLES = 90_000;

/** Signed distance to a closed mesh (negative inside), known up to `reach`; anything farther gives `reach`. */
function distanceTo(m: EditMesh, reach: number): (x: number, y: number, z: number) => number {
  const tri = triangulate(m);
  const n = tri.length / 3;
  const P = m.v;
  const normal = new Float64Array(n * 3);
  for (let t = 0; t < n; t++) {
    const [a, b, c] = [tri[t * 3] * 3, tri[t * 3 + 1] * 3, tri[t * 3 + 2] * 3];
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    // outward: the engine's faces wind against the right-hand rule
    const nx = uz * vy - uy * vz, ny = ux * vz - uz * vx, nz = uy * vx - ux * vy;
    const l = Math.hypot(nx, ny, nz) || 1;
    normal.set([nx / l, ny / l, nz / l], t * 3);
  }
  // a tree of boxes over the triangles: each node is a run of `order`, halved along its longest side
  const order = Int32Array.from({ length: n }, (_, i) => i);
  const centre = [0, 1, 2].map((k) => Float64Array.from({ length: n }, (_, t) => (P[tri[t * 3] * 3 + k] + P[tri[t * 3 + 1] * 3 + k] + P[tri[t * 3 + 2] * 3 + k]) / 3));
  const box: number[] = [];
  const kids: number[] = []; // [first child, 0] or [-start - 1, end]
  const make = (from: number, to: number): number => {
    const at = kids.length / 2;
    kids.push(-from - 1, to);
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = from; i < to; i++)
      for (let c = 0; c < 3; c++) {
        const v = tri[order[i] * 3 + c] * 3;
        for (let k = 0; k < 3; k++) {
          b[k] = Math.min(b[k], P[v + k]);
          b[k + 3] = Math.max(b[k + 3], P[v + k]);
        }
      }
    box.push(...b);
    if (to - from > 6) {
      const axis = b[3] - b[0] >= b[4] - b[1] && b[3] - b[0] >= b[5] - b[2] ? 0 : b[4] - b[1] >= b[5] - b[2] ? 1 : 2;
      order.subarray(from, to).sort((i, j) => centre[axis][i] - centre[axis][j]);
      const mid = (from + to) >> 1;
      const left = make(from, mid);
      kids[at * 2] = left;
      kids[at * 2 + 1] = make(mid, to);
    }
    return at;
  };
  make(0, n);
  const outside = (node: number, x: number, y: number, z: number): number => {
    const o = node * 6;
    const dx = Math.max(box[o] - x, 0, x - box[o + 3]), dy = Math.max(box[o + 1] - y, 0, y - box[o + 4]), dz = Math.max(box[o + 2] - z, 0, z - box[o + 5]);
    return dx * dx + dy * dy + dz * dz;
  };
  const q: V3 = [0, 0, 0];
  /** Closest point of triangle t to (x, y, z), into q (Ericson). Returns the squared distance. */
  const closest = (t: number, x: number, y: number, z: number): number => {
    const a = tri[t * 3] * 3, b = tri[t * 3 + 1] * 3, c = tri[t * 3 + 2] * 3;
    const abx = P[b] - P[a], aby = P[b + 1] - P[a + 1], abz = P[b + 2] - P[a + 2];
    const acx = P[c] - P[a], acy = P[c + 1] - P[a + 1], acz = P[c + 2] - P[a + 2];
    const d1 = abx * (x - P[a]) + aby * (y - P[a + 1]) + abz * (z - P[a + 2]);
    const d2 = acx * (x - P[a]) + acy * (y - P[a + 1]) + acz * (z - P[a + 2]);
    const d3 = abx * (x - P[b]) + aby * (y - P[b + 1]) + abz * (z - P[b + 2]);
    const d4 = acx * (x - P[b]) + acy * (y - P[b + 1]) + acz * (z - P[b + 2]);
    const d5 = abx * (x - P[c]) + aby * (y - P[c + 1]) + abz * (z - P[c + 2]);
    const d6 = acx * (x - P[c]) + acy * (y - P[c + 1]) + acz * (z - P[c + 2]);
    let v = 0, w = 0;
    const va = d3 * d6 - d5 * d4, vb = d5 * d2 - d1 * d6, vc = d1 * d4 - d3 * d2;
    if (d1 <= 0 && d2 <= 0) v = w = 0;
    else if (d3 >= 0 && d4 <= d3) v = 1;
    else if (d6 >= 0 && d5 <= d6) w = 1;
    else if (vc <= 0 && d1 >= 0 && d3 <= 0) v = d1 / (d1 - d3 || 1);
    else if (vb <= 0 && d2 >= 0 && d6 <= 0) w = d2 / (d2 - d6 || 1);
    else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
      w = (d4 - d3) / (d4 - d3 + (d5 - d6) || 1);
      v = 1 - w;
    } else {
      const k = 1 / (va + vb + vc || 1);
      v = vb * k;
      w = vc * k;
    }
    q[0] = P[a] + abx * v + acx * w;
    q[1] = P[a + 1] + aby * v + acy * w;
    q[2] = P[a + 2] + abz * v + acz * w;
    return (x - q[0]) ** 2 + (y - q[1]) ** 2 + (z - q[2]) ** 2;
  };
  const stack: number[] = [];
  return (x, y, z) => {
    let best = reach * reach, side = 0, found = false;
    stack.length = 0;
    stack.push(0);
    while (stack.length) {
      const node = stack.pop()!;
      if (outside(node, x, y, z) > best * (1 + 1e-9)) continue;
      const first = kids[node * 2];
      if (first >= 0) {
        // the nearer box last, so it is looked at first
        const second = kids[node * 2 + 1];
        if (outside(first, x, y, z) < outside(second, x, y, z)) stack.push(second, first);
        else stack.push(first, second);
        continue;
      }
      for (let i = -first - 1; i < kids[node * 2 + 1]; i++) {
        const t = order[i];
        const d = closest(t, x, y, z);
        const s = normal[t * 3] * (x - q[0]) + normal[t * 3 + 1] * (y - q[1]) + normal[t * 3 + 2] * (z - q[2]);
        // the same nearest point on several triangles (an edge or a corner): the one that faces the point most says which side
        const tie = found && Math.abs(d - best) <= 1e-9 * (1 + best);
        if (tie) side = Math.abs(s) > Math.abs(side) ? s : side;
        else if (d < best) (best = d), (side = s), (found = true);
      }
    }
    // nothing within reach: the side does not matter there, only that it is far
    const d = Math.sqrt(best);
    return side < 0 ? -d : d;
  };
}

/** `result` (the plain boolean of `a` and `b`) with its seam rounded. */
export function softenSeam(op: BooleanOp, result: EditMesh, a: EditMesh, b: EditMesh, r: number): EditMesh {
  const reach = r * 2.5;
  const sa = distanceTo(a, reach), sb = distanceTo(b, reach);
  /** The rounded surface is where this is 0. */
  const field = (x: number, y: number, z: number): number => {
    const da = sa(x, y, z), db = op === 'cut' ? -sb(x, y, z) : sb(x, y, z);
    if (op === 'join') return Math.max(r, Math.min(da, db)) - Math.hypot(Math.max(r - da, 0), Math.max(r - db, 0));
    return Math.min(-r, Math.max(da, db)) + Math.hypot(Math.max(r + da, 0), Math.max(r + db, 0));
  };
  const v = result.v.slice();
  let tri: number[] = Array.from(triangulate(result));
  /** How far the point at (x, y, z) is from being where both solids meet. */
  const off = (x: number, y: number, z: number): number => Math.max(Math.abs(sa(x, y, z)), Math.abs(sb(x, y, z)));
  const h = r / 2.5;
  /** One number per edge (much quicker than a text key over tens of thousands of edges). */
  const edgeKey = (i: number, j: number): number => (i < j ? i * 0x4000000 + j : j * 0x4000000 + i);
  // split long edges near the seam until they are small against r
  const limit = r * 1.6;
  /** By edge: is it near the seam? Points do not move while edges are split, so an edge is looked at once, not once per pass. */
  const nearSeam = new Map<number, boolean>();
  for (let pass = 0; pass < 14 && tri.length / 3 < MAX_SOFT_TRIANGLES; pass++) {
    const mids = new Map<number, number>();
    const seen = new Set<number>();
    for (let t = 0; t < tri.length; t += 3) {
      let longest = -1, len = 0;
      for (let k = 0; k < 3; k++) {
        const i = tri[t + k] * 3, j = tri[t + ((k + 1) % 3)] * 3;
        const l = Math.hypot(v[i] - v[j], v[i + 1] - v[j + 1], v[i + 2] - v[j + 2]);
        if (l > len) (len = l), (longest = k);
      }
      if (len <= h) continue;
      const i = tri[t + longest], j = tri[t + ((longest + 1) % 3)];
      const key = edgeKey(i, j);
      if (seen.has(key)) continue;
      seen.add(key);
      // near enough the seam: some point of the edge may be within r of both solids
      let near = nearSeam.get(key);
      if (near === undefined) {
        near = false;
        const steps = Math.min(24, Math.ceil(len / (r * 1.5)));
        for (let s = 0; s <= steps && !near; s++) {
          const u = s / steps;
          const x = v[i * 3] + (v[j * 3] - v[i * 3]) * u, y = v[i * 3 + 1] + (v[j * 3 + 1] - v[i * 3 + 1]) * u, z = v[i * 3 + 2] + (v[j * 3 + 2] - v[i * 3 + 2]) * u;
          let d = Math.abs(sa(x, y, z));
          if (d < limit) d = Math.max(d, Math.abs(sb(x, y, z)));
          near = d < limit;
          // a distance changes no faster than the point moves: the samples closer than what is left over cannot be near either
          if (!near) s += Math.max(0, Math.floor(((d - limit) / len) * steps - 1e-6));
        }
        nearSeam.set(key, near);
      }
      if (!near) continue;
      mids.set(key, v.length / 3);
      v.push((v[i * 3] + v[j * 3]) / 2, (v[i * 3 + 1] + v[j * 3 + 1]) / 2, (v[i * 3 + 2] + v[j * 3 + 2]) / 2);
    }
    if (!mids.size) break;
    const next: number[] = [];
    // cut each triangle along its split edges, longest first, so the pieces stay well shaped
    const cut = (a: number, b: number, c: number): void => {
      let best = -1, len = 0;
      const e: [number, number, number][] = [[a, b, c], [b, c, a], [c, a, b]];
      for (let k = 0; k < 3; k++) {
        const [i, j] = e[k];
        if (!mids.has(edgeKey(i, j))) continue;
        const l = Math.hypot(v[i * 3] - v[j * 3], v[i * 3 + 1] - v[j * 3 + 1], v[i * 3 + 2] - v[j * 3 + 2]);
        if (l > len) (len = l), (best = k);
      }
      if (best < 0) {
        next.push(a, b, c);
        return;
      }
      const [i, j, o] = e[best];
      const m = mids.get(edgeKey(i, j))!;
      cut(i, m, o);
      cut(m, j, o);
    };
    for (let t = 0; t < tri.length; t += 3) cut(tri[t], tri[t + 1], tri[t + 2]);
    tri = next;
  }
  // the points that move: those within r of both solids
  const n = v.length / 3;
  const around: Set<number>[] = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < tri.length; t += 3) for (let k = 0; k < 3; k++) {
    around[tri[t + k]].add(tri[t + ((k + 1) % 3)]);
    around[tri[t + k]].add(tri[t + ((k + 2) % 3)]);
  }
  const band: number[] = [];
  for (let i = 0; i < n; i++) if (off(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]) < r * 1.3) band.push(i);
  const eps = r * 0.02;
  const project = (i: number): void => {
    for (let s = 0; s < 3; s++) {
      const x = v[i * 3], y = v[i * 3 + 1], z = v[i * 3 + 2];
      const f = field(x, y, z);
      if (Math.abs(f) < r * 0.002) return;
      const gx = field(x + eps, y, z) - field(x - eps, y, z), gy = field(x, y + eps, z) - field(x, y - eps, z), gz = field(x, y, z + eps) - field(x, y, z - eps);
      const g2 = (gx * gx + gy * gy + gz * gz) / (4 * eps * eps);
      if (g2 < 0.05) return;
      const k = Math.max(-r, Math.min(r, f)) / g2 / (2 * eps);
      v[i * 3] -= gx * k;
      v[i * 3 + 1] -= gy * k;
      v[i * 3 + 2] -= gz * k;
    }
  };
  for (const i of band) project(i);
  for (let pass = 0; pass < 8; pass++) {
    const moved = band.map((i) => {
      const p: V3 = [0, 0, 0];
      for (const j of around[i]) for (let k = 0; k < 3; k++) p[k] += v[j * 3 + k] / around[i].size;
      return p;
    });
    band.forEach((i, at) => {
      for (let k = 0; k < 3; k++) v[i * 3 + k] += (moved[at][k] - v[i * 3 + k]) * 0.6;
      project(i);
    });
  }
  const f: number[][] = [];
  for (let t = 0; t < tri.length; t += 3) f.push([tri[t], tri[t + 1], tri[t + 2]]);
  return { v, f };
}
