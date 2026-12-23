/**
 * "Texture runs along: Each piece" (Material `grain`): a model is split into its separate pieces (connected surfaces), and a part
 * whose Material asks for it gets a copy of its mesh with UVs laid along each piece's longest side, shifted per piece. Its
 * Material is then read by those UVs (`mapPlace: 'uv'`, grain X), so no shader knows about pieces. Pure: no GPU.
 *
 * "Texture placed by: Fit to pieces" (`mapPlace: 'fit'`) is made the same way, each piece laid as a box of its own, as a mason
 * would (`fitPiece`). The picture is read as a brick pattern of `mapTiles` = [bricks across, courses up] per copy, laid as Texture
 * Tiles draws its Brick layout: the copy's edges run through the middle of a brick, each course half a brick on from the one below.
 */
import type { MaterialValue, ModelPart } from '../types';
import type { ParsedModel } from './gen-model';

// ---------------------------------------------------------------- the pieces

const bits = new Float32Array(1);
const asInt = new Int32Array(bits.buffer);
/** A float's bits (-0 as 0). */
const bitsOf = (v: number): number => {
  bits[0] = v + 0;
  return asInt[0];
};
const tableSize = (n: number): number => {
  let size = 16;
  while (size < n * 1.6) size *= 2;
  return size;
};

/** Each vertex's point: vertices at exactly the same position share a number. */
function weldPoints(P: Float32Array, nv: number): Int32Array {
  const size = tableSize(nv), mask = size - 1;
  const table = new Int32Array(size); // vertex + 1
  const weld = new Int32Array(nv);
  let n = 0;
  for (let v = 0; v < nv; v++) {
    const x = bitsOf(P[v * 3]), y = bitsOf(P[v * 3 + 1]), z = bitsOf(P[v * 3 + 2]);
    let h = Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ Math.imul(z, 0xc2b2ae3d);
    let i = (h ^ (h >>> 15)) & mask;
    for (;;) {
      const o = table[i] - 1;
      if (o < 0) {
        table[i] = v + 1;
        weld[v] = n++;
        break;
      }
      if (P[o * 3] === P[v * 3] && P[o * 3 + 1] === P[v * 3 + 1] && P[o * 3 + 2] === P[v * 3 + 2]) {
        weld[v] = weld[o];
        break;
      }
      i = (i + 1) & mask;
    }
  }
  return weld;
}

/**
 * The separate pieces of a mesh: triangles that share an edge (never a mere point) belong together. Where more than two meet in one
 * edge (boards touching), each goes with the one that closes its own solid. `triPiece` numbers the pieces in order of appearance.
 */
export function findPieces(mesh: ParsedModel): { count: number; triPiece: Uint32Array } {
  const P = mesh.positions, N = mesh.normals, I = mesh.indices;
  const nt = I.length / 3;
  const weld = weldPoints(P, mesh.vertexCount);

  const parent = new Int32Array(nt);
  for (let t = 0; t < nt; t++) parent[t] = t;
  const find = (t: number): number => {
    while (parent[t] !== t) t = parent[t] = parent[parent[t]];
    return t;
  };
  const union = (a: number, b: number): void => {
    a = find(a);
    b = find(b);
    if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
  };

  // ---- edges, each with the list of the corners (edge = corner to the next one) that use it
  const size = tableSize(nt * 3), mask = size - 1;
  const table = new Int32Array(size); // edge + 1
  const lo = new Int32Array(nt * 3), hi = new Int32Array(nt * 3);
  const head = new Int32Array(nt * 3), uses = new Int32Array(nt * 3), next = new Int32Array(nt * 3);
  const flat = new Uint8Array(nt); // 1 = two corners in one point: no surface, no edges
  let ne = 0;
  for (let t = 0; t < nt; t++) {
    const a = weld[I[t * 3]], b = weld[I[t * 3 + 1]], c = weld[I[t * 3 + 2]];
    if (a === b || b === c || c === a) {
      flat[t] = 1;
      continue;
    }
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? a : k === 1 ? b : c, q = k === 0 ? b : k === 1 ? c : a;
      const l = p < q ? p : q, h = p < q ? q : p;
      let i = Math.imul(l, 0x9e3779b1) ^ Math.imul(h, 0x85ebca77);
      i = (i ^ (i >>> 15)) & mask;
      let e: number;
      for (;;) {
        e = table[i] - 1;
        if (e < 0) {
          e = ne++;
          table[i] = ne;
          lo[e] = l;
          hi[e] = h;
          head[e] = -1;
          break;
        }
        if (lo[e] === l && hi[e] === h) break;
        i = (i + 1) & mask;
      }
      next[t * 3 + k] = head[e];
      head[e] = t * 3 + k;
      uses[e]++;
    }
  }

  // ---- join
  for (let e = 0; e < ne; e++) {
    if (uses[e] < 2) continue;
    if (uses[e] === 2) {
      union((head[e] / 3) | 0, (next[head[e]] / 3) | 0);
      continue;
    }
    // per triangle at this edge: t = in its plane, from the edge to its third corner; n = outward
    const list: { tri: number; t: number[]; n: number[] }[] = [];
    for (let k = head[e]; k >= 0; k = next[k]) {
      const tri = (k / 3) | 0, k0 = k % 3;
      const va = I[k], vb = I[tri * 3 + ((k0 + 1) % 3)], vc = I[tri * 3 + ((k0 + 2) % 3)];
      // the edge from its lower point, the same direction for all
      const [p, q] = weld[va] === lo[e] ? [va, vb] : [vb, va];
      let dx = P[q * 3] - P[p * 3], dy = P[q * 3 + 1] - P[p * 3 + 1], dz = P[q * 3 + 2] - P[p * 3 + 2];
      const dl = Math.hypot(dx, dy, dz);
      dx /= dl; dy /= dl; dz /= dl;
      const wx = P[vc * 3] - P[p * 3], wy = P[vc * 3 + 1] - P[p * 3 + 1], wz = P[vc * 3 + 2] - P[p * 3 + 2];
      const along = wx * dx + wy * dy + wz * dz;
      const tx = wx - dx * along, ty = wy - dy * along, tz = wz - dz * along;
      const tl = Math.hypot(tx, ty, tz);
      if (!(tl > 1e-6 * Math.max(dl, Math.hypot(wx, wy, wz)))) continue; // no area: nothing to go by
      const a = I[tri * 3], b = I[tri * 3 + 1], c = I[tri * 3 + 2];
      const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
      const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      let facing = 0;
      for (const v of [a, b, c]) facing += nx * N[v * 3] + ny * N[v * 3 + 1] + nz * N[v * 3 + 2];
      const nl = (facing < 0 ? -1 : 1) * Math.hypot(nx, ny, nz);
      nx /= nl; ny /= nl; nz /= nl;
      list.push({ tri, t: [tx / tl, ty / tl, tz / tl], n: [nx, ny, nz] });
    }
    for (const f of list) {
      let best = -1, bestAngle = Infinity, bestOut = false;
      for (const g of list) {
        if (g === f) continue;
        const x = g.t[0] * f.t[0] + g.t[1] * f.t[1] + g.t[2] * f.t[2];
        const y = -(g.t[0] * f.n[0] + g.t[1] * f.n[1] + g.t[2] * f.n[2]);
        let angle = Math.atan2(y, x);
        if (Math.abs(angle) < 1e-3) angle = 2 * Math.PI;
        else if (angle < 0) angle += 2 * Math.PI;
        // the far wall of the same solid faces on past the wedge (tells apart two faces that lie on each other)
        const c = Math.cos(angle), s = Math.sin(angle);
        const out = [0, 1, 2].reduce((sum, r) => sum + g.n[r] * (-s * f.t[r] - c * f.n[r]), 0) > 0;
        if ((out && !bestOut) || (out === bestOut && angle < bestAngle)) {
          best = g.tri;
          bestAngle = angle;
          bestOut = out;
        }
      }
      if (best >= 0) union(f.tri, best);
    }
  }

  // ---- number the pieces; a triangle without surface goes with a neighbour at one of its points
  const triPiece = new Uint32Array(nt);
  const number = new Int32Array(nt).fill(-1);
  const at = new Int32Array(mesh.vertexCount).fill(-1);
  let count = 0;
  for (let t = 0; t < nt; t++) {
    if (flat[t]) continue;
    const root = find(t);
    if (number[root] < 0) number[root] = count++;
    triPiece[t] = number[root];
    for (let k = 0; k < 3; k++) at[weld[I[t * 3 + k]]] = number[root];
  }
  for (let t = 0; t < nt; t++) {
    if (flat[t]) triPiece[t] = Math.max(0, at[weld[I[t * 3]]], at[weld[I[t * 3 + 1]]], at[weld[I[t * 3 + 2]]]);
  }
  return { count: count || (nt ? 1 : 0), triPiece };
}

// ---------------------------------------------------------------- the frame of a piece

type V3 = [number, number, number];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

const CLUSTER = Math.cos((5 * Math.PI) / 180);
const SNAP = Math.cos((3 * Math.PI) / 180);
const ROUND = Math.cos((8 * Math.PI) / 180);
/** Edges of one piece that lean less than this from each other belong to one direction. */
const LEAN = Math.cos((25 * Math.PI) / 180);
const MAX_CLUSTERS = 64;

interface Faces {
  /** Positions times the ratio. */
  pos: Float64Array;
  /** Outward unit normal per triangle (zero where there is no area) and its area. */
  normal: Float64Array;
  area: Float64Array;
}

/** Eigenvalues and eigenvectors of a symmetric 3x3 matrix (Jacobi rotations), largest first. */
function eigen(m: number[][]): { value: number; vector: V3 }[] {
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 24; sweep++) {
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(m[p][q]) <= 1e-14 * (Math.abs(m[p][p]) + Math.abs(m[q][q]))) continue;
      const theta = (m[q][q] - m[p][p]) / (2 * m[p][q]);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) {
        const a = m[k][p], b = m[k][q];
        m[k][p] = c * a - s * b;
        m[k][q] = s * a + c * b;
      }
      for (let k = 0; k < 3; k++) {
        const a = m[p][k], b = m[q][k];
        m[p][k] = c * a - s * b;
        m[q][k] = s * a + c * b;
        const x = v[k][p], y = v[k][q];
        v[k][p] = c * x - s * y;
        v[k][q] = s * x + c * y;
      }
    }
  }
  return [0, 1, 2].map((i) => ({ value: m[i][i], vector: [v[0][i], v[1][i], v[2][i]] as V3 })).sort((a, b) => b.value - a.value);
}

/** The piece's axes: a (the grain), b, c = a x b. */
function frameOf(f: Faces, I: Uint32Array, tris: Int32Array): [V3, V3, V3] {
  const { pos, normal, area } = f;
  // ---- area weighted clusters of the face normals, sign ignored
  const sum: V3[] = [], dir: V3[] = [], size: number[] = [];
  let total = 0, last = 0;
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i], A = area[t];
    if (!(A > 0)) continue;
    total += A;
    const n: V3 = [normal[t * 3], normal[t * 3 + 1], normal[t * 3 + 2]];
    let k = last < dir.length && Math.abs(dot(n, dir[last])) >= CLUSTER ? last : -1;
    for (let j = 0; k < 0 && j < dir.length; j++) if (Math.abs(dot(n, dir[j])) >= CLUSTER) k = j;
    if (k < 0) {
      if (dir.length >= MAX_CLUSTERS) continue;
      k = dir.length;
      sum.push([0, 0, 0]);
      dir.push(n);
      size.push(0);
    }
    const s = dot(n, dir[k]) < 0 ? -A : A;
    sum[k][0] += n[0] * s; sum[k][1] += n[1] * s; sum[k][2] += n[2] * s;
    dir[k] = unit(sum[k]);
    size[k] += A;
    last = k;
  }
  const order = dir.map((_, k) => k).sort((a, b) => size[b] - size[a]);
  const six = order.slice(0, 6);
  const flat = six.reduce((s, k) => s + size[k], 0) >= 0.6 * total;
  const candidates: V3[] = [];
  const offer = (d: V3): void => {
    if (!candidates.some((c) => Math.abs(dot(c, d)) >= CLUSTER)) candidates.push(d);
  };
  for (const k of order) if (size[k] >= 0.03 * total) offer(dir[k]);
  for (let i = 0; i < six.length; i++) {
    for (let j = i + 1; j < six.length; j++) {
      if (Math.abs(dot(dir[six[i]], dir[six[j]])) < 0.2) offer(unit(cross(dir[six[i]], dir[six[j]])));
    }
  }

  const longest = (): V3 => {
    const extents = candidates.map((d) => {
      let min = Infinity, max = -Infinity;
      for (let i = 0; i < tris.length; i++) {
        for (let k = 0; k < 3; k++) {
          const v = I[tris[i] * 3 + k] * 3;
          const x = pos[v] * d[0] + pos[v + 1] * d[1] + pos[v + 2] * d[2];
          if (x < min) min = x;
          if (x > max) max = x;
        }
      }
      return max - min;
    });
    const most = Math.max(...extents);
    let tied = candidates.filter((_, i) => extents[i] >= 0.98 * most);
    // the leaning edges of a tapered piece: their middle is its axis
    const lean = tied.filter((d) => Math.abs(dot(d, tied[0])) >= LEAN);
    if (tied.length > 1 && lean.length === tied.length) {
      const sum = lean.reduce<V3>((s, d) => { const k = dot(d, lean[0]) < 0 ? -1 : 1; return [s[0] + d[0] * k, s[1] + d[1] * k, s[2] + d[2] * k]; }, [0, 0, 0]);
      return unit(sum);
    }
    for (let r = 0; r < 3 && tied.length > 1; r++) {
      const best = Math.max(...tied.map((d) => Math.abs(d[r])));
      tied = tied.filter((d) => Math.abs(d[r]) >= best - 1e-4);
    }
    return tied[0] ?? [1, 0, 0];
  };

  let a: V3;
  if (flat) a = longest();
  else {
    // ---- the covariance of the surface about its centroid, exact per triangle
    const mid = [0, 0, 0];
    for (let i = 0; i < tris.length; i++) {
      const t = tris[i];
      for (let k = 0; k < 3; k++) for (let r = 0; r < 3; r++) mid[r] += (area[t] * pos[I[t * 3 + k] * 3 + r]) / 3;
    }
    for (let r = 0; r < 3; r++) mid[r] /= total || 1;
    const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let i = 0; i < tris.length; i++) {
      const t = tris[i], w = area[t] / 12;
      const v = [0, 1, 2].map((k) => [0, 1, 2].map((r) => pos[I[t * 3 + k] * 3 + r] - mid[r]));
      const s = [0, 1, 2].map((r) => v[0][r] + v[1][r] + v[2][r]);
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) m[r][c] += w * (v[0][r] * v[0][c] + v[1][r] * v[1][c] + v[2][r] * v[2][c] + s[r] * s[c]);
      }
    }
    const [first, second] = eigen(m);
    if (first.value > 1.3 * second.value) a = candidates.find((c) => Math.abs(dot(c, first.vector)) >= SNAP) ?? first.vector;
    else a = candidates.length ? longest() : [1, 0, 0];
  }
  a = unit(a);
  const big = [0, 1, 2].reduce((m, r) => (Math.abs(a[r]) > Math.abs(a[m]) + 1e-6 ? r : m), 0);
  if (a[big] < 0) a = [-a[0], -a[1], -a[2]];

  // ---- b: square to the sides, as near mesh Y as that allows (mesh -X for a piece along Y)
  const toward: V3 = Math.abs(a[1]) > Math.SQRT1_2 ? [-1, 0, 0] : [0, 1, 0];
  const across = (d: V3): V3 => {
    const k = dot(d, a);
    return unit([d[0] - a[0] * k, d[1] - a[1] * k, d[2] - a[2] * k]);
  };
  const side = order.find((k) => Math.abs(dot(dir[k], a)) < 0.15);
  let b = across(side === undefined ? toward : dir[side]);
  if (side !== undefined) {
    const other = cross(a, b);
    if (Math.abs(dot(other, toward)) > Math.abs(dot(b, toward)) + 1e-6) b = other;
  }
  if (dot(b, toward) < 0) b = [-b[0], -b[1], -b[2]];
  return [a, b, cross(a, b)];
}

// ---------------------------------------------------------------- the UVs

/** 0..1 from two integers, the same every time. */
function hash(n: number, salt: number): number {
  let h = Math.imul(n + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------- fit to pieces

/** What Fit to pieces needs: the bricks and courses one copy holds, one copy's width in the units of the ratio, and a variant number. */
export interface Fit {
  across: number;
  up: number;
  tile: number;
  /** Tells copies of one shape apart. */
  variant: number;
}

/** Share of a course left off at a face's edges, so that it ends in brick and not in half a mortar joint (about half a joint). */
export const EDGE_TRIM = 0.1;

const UP: V3 = [0, 1, 0];
const PART_AXES: [V3, V3, V3] = [[1, 0, 0], UP, [0, 0, 1]];

/** The axes of a box-like piece (X right, Y up, Z back; its own where it is turned), else the part's. */
function uprightFrame(f: Faces, I: Uint32Array, tris: Int32Array): [V3, V3, V3] {
  const axes = frameOf(f, I, tris);
  let boxy = 0, total = 0;
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i], n: V3 = [f.normal[t * 3], f.normal[t * 3 + 1], f.normal[t * 3 + 2]];
    total += f.area[t];
    if (axes.some((a) => Math.abs(dot(n, a)) >= ROUND)) boxy += f.area[t];
  }
  if (boxy < 0.5 * total) return PART_AXES;
  const best = (d: V3, among: V3[]): V3 => among.reduce((m, a) => (Math.abs(dot(a, d)) > Math.abs(dot(m, d)) + 1e-6 ? a : m));
  const toward = (a: V3, d: V3): V3 => (dot(a, d) < 0 ? [-a[0] || 0, -a[1] || 0, -a[2] || 0] : a);
  const y = best(UP, axes);
  const x = toward(best(PART_AXES[0], axes.filter((a) => a !== y)), PART_AXES[0]);
  const up = toward(y, UP);
  return [x, up, cross(x, up)];
}

/**
 * The UVs of one piece (into `uv`, six numbers per triangle). One UV unit is one copy of the picture, v down.
 * Upright sides: courses from the bottom edge to the top, a whole number of them; round the piece without a break, each side a whole
 * number of half bricks, every corner a quarter brick from the joints (so a brick turns it, long and short by turns); the one seam
 * is at the back left corner, a whole number of bricks on. Top and bottom: whole courses and half bricks along the longer side.
 * A round piece's sides go round by angle, the seam at the back.
 */
function fitPiece(mesh: ParsedModel, faces: Faces, tris: Int32Array, p: number, fit: Fit, uv: Float32Array): void {
  const I = mesh.indices, { pos, normal, area } = faces;
  const axes = uprightFrame(faces, I, tris);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const at = (vertex: number): V3 => {
    const v = vertex * 3;
    return axes.map((d) => pos[v] * d[0] + pos[v + 1] * d[1] + pos[v + 2] * d[2]) as V3;
  };
  for (const t of tris) {
    for (let k = 0; k < 3; k++) {
      const q = at(I[t * 3 + k]);
      for (let r = 0; r < 3; r++) {
        if (q[r] < lo[r]) lo[r] = q[r];
        if (q[r] > hi[r]) hi[r] = q[r];
      }
    }
  }
  const size = [0, 1, 2].map((r) => Math.max(hi[r] - lo[r], 1e-9));
  const mid = [0, 1, 2].map((r) => (lo[r] + hi[r]) / 2);
  const [W, H, D] = size;
  const halfBrick = fit.tile / fit.across / 2, course = fit.tile / fit.up;
  const count = (length: number, step: number): number => Math.max(1, Math.round(length / step));
  const facing = (t: number): V3 => {
    const n: V3 = [normal[t * 3], normal[t * 3 + 1], normal[t * 3 + 2]];
    return [dot(n, axes[0]), dot(n, axes[1]), dot(n, axes[2])];
  };
  let sides = 0, boxy = 0, radius = 0;
  for (const t of tris) {
    const n = facing(t);
    if (Math.abs(n[1]) > 0.7) continue;
    sides += area[t];
    if (Math.max(Math.abs(n[0]), Math.abs(n[2])) >= ROUND) boxy += area[t];
    for (let k = 0; k < 3; k++) {
      const q = at(I[t * 3 + k]);
      radius += (area[t] * Math.hypot(q[0] - mid[0], q[2] - mid[2])) / 3;
    }
  }
  const round = boxy < 0.5 * sides;
  radius /= sides || 1;
  // half bricks per side, and round a round piece (even: whole bricks, so the joints meet at the seam)
  const nx = count(W, halfBrick), nz = count(D, halfBrick);
  const around = 2 * count(2 * Math.PI * radius, 2 * halfBrick);
  const rows = count(H, course);
  const alongX = W >= D;
  const long = count(alongX ? W : D, halfBrick), deep = count(alongX ? D : W, course);
  // The front's middle goes where Wrapped box has it (the copy's middle), as near as whole bricks and pairs of courses allow, so a
  // single block shows the part of the picture it did; every further piece is moved on by some, so that neighbours differ
  const other = p > 0 || fit.variant > 0;
  const moved = (salt: number, of: number): number => (other && of > 1 ? 1 + Math.floor(hash(p + 8191 * fit.variant, salt) * (of - 1)) : 0);
  const shiftU = (Math.round(0.5 * fit.across - (0.5 + nz + nx / 2) / 2) + moved(4, fit.across)) / fit.across;
  const shiftV = (2 * (Math.round((0.5 * fit.up - 0.5 + rows / 2) / 2) + moved(5, fit.up))) / fit.up;
  const angleOf = (q: V3): number => Math.atan2(mid[0] - q[0], q[2] - mid[2]);
  const wrapTurn = (a: number): number => a - 2 * Math.PI * Math.floor(a / (2 * Math.PI));

  for (const t of tris) {
    const n = facing(t);
    const q = [at(I[t * 3]), at(I[t * 3 + 1]), at(I[t * 3 + 2])];
    const end = Math.abs(n[1]) > 0.7;
    const centre = [0, 1, 2].map((r) => (q[0][r] + q[1][r] + q[2][r]) / 3) as V3;
    const middle = wrapTurn(angleOf(centre));
    for (let k = 0; k < 3; k++) {
      // 0..1 across the piece
      const x = (q[k][0] - lo[0]) / W, y = (q[k][1] - lo[1]) / H, z = (q[k][2] - lo[2]) / D;
      /** Half bricks to the right, and courses up from a bed joint. */
      let along: number, high: number;
      if (end) {
        // (seen from outside: top with +Z up, bottom with -Z up; a piece longer in Z is turned a quarter)
        const top = n[1] > 0;
        const right = alongX ? x : z;
        const back = alongX ? (top ? z : 1 - z) : top ? 1 - x : x;
        along = 0.5 + long * right;
        high = EDGE_TRIM + (deep - 2 * EDGE_TRIM) * back;
      } else {
        if (round) {
          let turn = angleOf(q[k]);
          if (Math.hypot(q[k][0] - mid[0], q[k][2] - mid[2]) < 1e-6 * radius) turn = middle;
          turn = middle + wrapTurn(turn - middle + Math.PI) - Math.PI;
          along = 0.5 + (around * turn) / (2 * Math.PI);
        } else if (Math.abs(n[0]) > Math.abs(n[2])) {
          along = n[0] < 0 ? 0.5 + nz * (1 - z) : 0.5 + nz + nx + nz * z;
        } else along = n[2] < 0 ? 0.5 + nz + nx * x : 0.5 + 2 * nz + nx + nx * (1 - x);
        high = EDGE_TRIM + (rows - 2 * EDGE_TRIM) * y;
      }
      uv[t * 6 + k * 2] = along / (2 * fit.across) + shiftU;
      uv[t * 6 + k * 2 + 1] = (0.5 - high) / fit.up + shiftV;
    }
  }
}

function layPieces(mesh: ParsedModel, ratio: readonly number[], fit?: Fit): ParsedModel {
  const { count, triPiece } = findPieces(mesh);
  const I = mesh.indices, N = mesh.normals, nv = mesh.vertexCount;
  const nt = I.length / 3;
  const pos = new Float64Array(nv * 3);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nv * 3; i++) {
    const v = mesh.positions[i] * ratio[i % 3];
    pos[i] = v;
    if (v < min[i % 3]) min[i % 3] = v;
    if (v > max[i % 3]) max[i % 3] = v;
  }
  const spread = 2 * Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 0);
  const normal = new Float64Array(nt * 3), area = new Float64Array(nt);
  for (let t = 0; t < nt; t++) {
    const a = I[t * 3], b = I[t * 3 + 1], c = I[t * 3 + 2];
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z);
    if (!(l > 1e-20)) continue;
    let facing = 0;
    for (const v of [a, b, c]) facing += (x * N[v * 3]) / ratio[0] + (y * N[v * 3 + 1]) / ratio[1] + (z * N[v * 3 + 2]) / ratio[2];
    const k = (facing < 0 ? -1 : 1) / l;
    normal[t * 3] = x * k; normal[t * 3 + 1] = y * k; normal[t * 3 + 2] = z * k;
    area[t] = l / 2;
  }
  const faces: Faces = { pos, normal, area };

  // triangles by piece
  const start = new Int32Array(count + 1);
  for (let t = 0; t < nt; t++) start[triPiece[t] + 1]++;
  for (let p = 0; p < count; p++) start[p + 1] += start[p];
  const list = new Int32Array(nt);
  const fill = start.slice(0, count);
  for (let t = 0; t < nt; t++) list[fill[triPiece[t]]++] = t;

  // ---- per corner: u, v
  const uv = new Float32Array(nt * 6);
  for (let p = 0; p < count; p++) {
    const tris = list.subarray(start[p], start[p + 1]);
    if (fit) {
      fitPiece(mesh, faces, tris, p, fit, uv);
      continue;
    }
    const axes = frameOf(faces, I, tris);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const t of tris) {
      for (let k = 0; k < 3; k++) {
        const v = I[t * 3 + k] * 3;
        for (let r = 0; r < 3; r++) {
          const d = axes[r];
          const x = pos[v] * d[0] + pos[v + 1] * d[1] + pos[v + 2] * d[2];
          if (x < lo[r]) lo[r] = x;
          if (x > hi[r]) hi[r] = x;
        }
      }
    }
    const mid = [0, 1, 2].map((r) => (lo[r] + hi[r]) / 2);
    const hb = (hi[1] - lo[1]) / 2, hc = (hi[2] - lo[2]) / 2;
    /** A corner in the frame, from the middle. */
    const at = (vertex: number): V3 => {
      const v = vertex * 3;
      return axes.map((d, r) => pos[v] * d[0] + pos[v + 1] * d[1] + pos[v + 2] * d[2] - mid[r]) as V3;
    };
    const facing = (t: number): V3 => {
      const n: V3 = [normal[t * 3], normal[t * 3 + 1], normal[t * 3 + 2]];
      return [dot(n, axes[0]), dot(n, axes[1]), dot(n, axes[2])];
    };
    let sides = 0, boxy = 0, radius = 0;
    for (const t of tris) {
      const n = facing(t);
      if (Math.abs(n[0]) > 0.7) continue;
      sides += area[t];
      if (Math.max(Math.abs(n[1]), Math.abs(n[2])) >= ROUND) boxy += area[t];
      for (let k = 0; k < 3; k++) {
        const q = at(I[t * 3 + k]);
        radius += (area[t] * Math.hypot(q[1], q[2])) / 3;
      }
    }
    const round = boxy < 0.5 * sides;
    radius /= sides || 1;
    const su = hash(p, 0) * spread, sv = hash(p, 1) * spread;
    for (const t of tris) {
      const n = facing(t);
      const q = [at(I[t * 3]), at(I[t * 3 + 1]), at(I[t * 3 + 2])];
      const end = Math.abs(n[0]) > (round ? 0.85 : 0.7);
      const middle = round && !end ? Math.atan2((q[0][1] + q[1][1] + q[2][1]) / 3, -(q[0][2] + q[1][2] + q[2][2]) / 3) : 0;
      for (let k = 0; k < 3; k++) {
        const [x, y, z] = q[k];
        let right = x, up: number;
        if (end) {
          right = z;
          up = y;
        } else if (round) {
          let angle = Math.hypot(y, z) > 1e-6 * radius ? Math.atan2(y, -z) : middle;
          if (angle - middle > Math.PI) angle -= 2 * Math.PI;
          else if (middle - angle > Math.PI) angle += 2 * Math.PI;
          up = radius * angle;
        } else if (Math.abs(n[2]) >= Math.abs(n[1])) up = n[2] < 0 ? y : hb + 2 * hc + (hb - y);
        else up = n[1] > 0 ? hb + (z + hc) : -hb - (z + hc);
        uv[t * 6 + k * 2] = 0.5 + (right + su) / 2;
        uv[t * 6 + k * 2 + 1] = 0.5 - (up + sv) / 2;
      }
    }
  }

  // ---- split: a vertex keeps its number; a corner with another UV gets a copy of it
  const indices = new Uint32Array(I.length);
  const source: number[] = [];
  let room = nv * 2 + 16, made = nv;
  let uvs = new Float32Array(room * 2);
  let next = new Int32Array(room).fill(-1);
  const used = new Uint8Array(nv);
  for (let c = 0; c < I.length; c++) {
    const v = I[c], u = uv[c * 2], w = uv[c * 2 + 1];
    let at = v;
    if (!used[v]) {
      used[v] = 1;
      uvs[v * 2] = u;
      uvs[v * 2 + 1] = w;
    } else {
      while (Math.abs(uvs[at * 2] - u) > 1e-6 || Math.abs(uvs[at * 2 + 1] - w) > 1e-6) {
        if (next[at] >= 0) {
          at = next[at];
          continue;
        }
        if (made >= room) {
          room *= 2;
          const more = new Float32Array(room * 2);
          more.set(uvs);
          uvs = more;
          const links = new Int32Array(room).fill(-1);
          links.set(next);
          next = links;
        }
        next[at] = made;
        at = made++;
        source.push(v);
        uvs[at * 2] = u;
        uvs[at * 2 + 1] = w;
      }
    }
    indices[c] = at;
  }
  const grown = <T extends Float32Array | Uint8Array>(a: T, width: number): T => {
    const out = new (a.constructor as new (n: number) => T)(made * width);
    out.set(a.subarray(0, nv * width));
    for (let i = 0; i < source.length; i++) {
      for (let r = 0; r < width; r++) out[(nv + i) * width + r] = a[source[i] * width + r];
    }
    return out;
  };
  const { polys: _polys, ...rest } = mesh;
  return {
    ...rest,
    positions: grown(mesh.positions, 3),
    normals: grown(mesh.normals, 3),
    colors: grown(mesh.colors, 4),
    uvs: uvs.slice(0, made * 2),
    indices,
    vertexCount: made,
    hasUVs: true,
  };
}

const laid = new WeakMap<ParsedModel, Map<string, ParsedModel>>();

/** A copy of `mesh` with UVs along its pieces (or, with `fit`, fitted to them), measured with its axes scaled by `ratio`. Cached. */
export function pieceMesh(mesh: ParsedModel, ratio: [number, number, number], fit?: Fit): ParsedModel {
  let by = laid.get(mesh);
  if (!by) laid.set(mesh, (by = new Map()));
  const key = fit ? [...ratio, fit.across, fit.up, fit.tile, fit.variant].join() : ratio.join();
  let out = by.get(key);
  if (!out) {
    if (by.size >= (fit ? 20 : 4)) by.delete(by.keys().next().value!);
    by.set(key, (out = layPieces(mesh, ratio, fit)));
  }
  return out;
}

// ---------------------------------------------------------------- the parts that ask for it

const wants = (m: MaterialValue): boolean => m.model === 'physical' && !m.pictureOnly && m.phys?.mapGrain === 'piece';
const wantsFit = (m: MaterialValue): boolean => m.model === 'physical' && !m.pictureOnly && m.phys?.mapPlace === 'fit' && !wants(m);
/** The Materials of a part, its layers' included. */
const stack = (m: MaterialValue | null | undefined): MaterialValue[] => (m ? [m, ...(m.layers ?? []).flatMap((l) => stack(l.material))] : []);

const takesPart = (q: ModelPart): boolean =>
  stack(q.material).some((m) => wants(m) || wantsFit(m)) &&
  !q.mesh.liveKey && !q.mesh.skin && q.mesh.triangleCount > 0 && q.matrix.length === 16 && !q.mesh.materials.some((m) => m.texture);

const signatures = new WeakMap<ParsedModel, string>();
/** Equal for equal shapes. */
function signature(mesh: ParsedModel): string {
  let s = signatures.get(mesh);
  if (s === undefined) {
    const words = new Uint32Array(mesh.positions.buffer, mesh.positions.byteOffset, mesh.positions.length);
    let h = 0x811c9dc5;
    for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words[i], 0x01000193);
    signatures.set(mesh, (s = `${mesh.vertexCount}:${mesh.indices.length}:${h >>> 0}`));
  }
  return s;
}

const switched = new WeakMap<MaterialValue, Map<string, MaterialValue>>();
/** The Material (and its layers) read by the mesh's UVs where it asks for it. The same object for the same input: the renderer groups parts by it. */
function byUvs(m: MaterialValue, size: number, copy: number): MaterialValue {
  if (!stack(m).some(wants)) return m;
  // (every variant of a relief is a finer mesh of its own)
  const variant = copy % (stack(m).some((x) => x.maps.relief) ? 4 : 16);
  let by = switched.get(m);
  if (!by) switched.set(m, (by = new Map()));
  const key = `${size},${variant}`;
  let out = by.get(key);
  if (!out) {
    if (by.size >= 512) by.delete(by.keys().next().value!);
    const next: MaterialValue = { ...m };
    if (m.layers) next.layers = m.layers.map((l) => ({ ...l, material: byUvs(l.material, size, variant) }));
    if (wants(m)) {
      const [k, x, y, w] = m.d;
      next.d = [m.phys!.mapFrame === 'object' ? k : k * size, variant ? x + hash(variant, 2) : x, variant ? y + hash(variant, 3) : y, w];
      next.phys = { ...m.phys!, mapPlace: 'uv', mapGrain: 'x' };
    }
    by.set(key, (out = next));
  }
  return out;
}

const fitted = new WeakMap<MaterialValue, Map<number, MaterialValue>>();
/** The Material (and its layers) read by the fitted UVs, which count copies of `tile` size. The same object for the same input. */
function byFit(m: MaterialValue, tile: number): MaterialValue {
  if (!stack(m).some(wantsFit)) return m;
  let by = fitted.get(m);
  if (!by) fitted.set(m, (by = new Map()));
  let out = by.get(tile);
  if (!out) {
    if (by.size >= 64) by.delete(by.keys().next().value!);
    const next: MaterialValue = { ...m };
    if (m.layers) next.layers = m.layers.map((l) => ({ ...l, material: byFit(l.material, tile) }));
    if (wantsFit(m)) {
      const [k, x, y, w] = m.d;
      // (a layer with copies of another size than the fitted ones shows that many of its own over each)
      const times = Math.abs(k * tile);
      next.d = [0.5 * times, x + (times - 1) / 2, y + (times - 1) / 2, w];
      next.phys = { ...m.phys!, mapPlace: 'uv', mapGrain: 'x', mapTurn: 0 };
    }
    by.set(tile, (out = next));
  }
  return out;
}

/** `parts` with those whose Material runs along or fits each piece given their UVs; the same array when none asks. */
export function pieceParts(parts: readonly ModelPart[]): readonly ModelPart[] {
  if (!parts.some(takesPart)) return parts;
  const copies = new Map<string, number>();
  let fits = 0;
  return parts.map((part) => {
    if (!takesPart(part)) return part;
    const lead = stack(part.material).some(wants) ? undefined : stack(part.material).find(wantsFit);
    if (lead) {
      const M = part.matrix;
      const units = (lead.phys!.mapFrame === 'object' ? [1, 1, 1] : [0, 1, 2].map((c) => Math.round(Math.hypot(M[c * 4], M[c * 4 + 1], M[c * 4 + 2]) * 1e5) / 1e5)) as V3;
      const [across, up] = lead.phys!.mapTiles ?? [1, 1];
      const tile = 1 / Math.max(Math.abs(lead.d[0]), 1e-6);
      // (every variant of a relief is a finer mesh of its own)
      const variant = fits++ % (stack(part.material).some((x) => x.maps.relief) ? 4 : 16);
      const { lod: _old, ...kept } = part;
      return { ...kept, mesh: pieceMesh(part.mesh, units, { across, up, tile, variant }), material: byFit(part.material!, tile) };
    }
    const sig = signature(part.mesh);
    const copy = copies.get(sig) ?? 0;
    copies.set(sig, copy + 1);
    const M = part.matrix;
    const size = [0, 1, 2].map((c) => Math.round(Math.hypot(M[c * 4], M[c * 4 + 1], M[c * 4 + 2]) * 1e5) / 1e5);
    const m = Math.max(...size) || 1;
    const scene = stack(part.material).some((x) => wants(x) && x.phys!.mapFrame !== 'object');
    const ratio = (scene ? size.map((v) => Math.max(1, Math.round((v / m) * 1000)) / 1000) : [1, 1, 1]) as V3;
    const { lod: _lod, ...rest } = part;
    return { ...rest, mesh: pieceMesh(part.mesh, ratio), material: byUvs(part.material!, m, copy) };
  });
}
