/**
 * The shape reading of the surface masks (Wear Mask), step 1 of lib/surface-mask.ts: the REACH of a term (1 at the edge / ground /
 * ledge, 0 where the width ends), and a copy of the mesh split finely enough that one number per vertex shows it. Pure CPU.
 *
 * Distances are measured in mesh position * size (scene units along the part's own axes). `surfaceReach(...).at` takes MESH
 * coordinates and mesh normals.
 */
import type { SurfaceMaskTerm } from '../types';
import type { ModelGroup, ParsedModel } from './gen-model';
import { bendCurve, reachKey, type V3 } from './surface-mask';
import { buildTriangleBvh, rayOnSurface, type SurfaceHit, type TriangleBvh } from './triangle-bvh';

/** A picture already read back (premultiplied rgba8, top row first). */
export interface PictureData {
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
}

export interface SurfaceReach {
  /** Position and unit normal in mesh coordinates, and the mesh UV there. 0..1. */
  at(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): number;
  /** May the reach be anything but level within `radius` (scene units) of this mesh position? Absent: it may, anywhere. */
  near?(x: number, y: number, z: number, radius: number): boolean;
  /** Is there a line within `radius` from which a thin stretch of it starts? Triangles round such lines are made as small as the width. */
  lines?(x: number, y: number, z: number, radius: number): boolean;
  /** The shortest edge worth splitting to show it, scene units. */
  step?: number;
  /**
   * Where the finer mesh keeps a smoother number than the reach itself, for the pixel to bend into it: `raw` is that number and
   * `curve` turns it into the reach (`at` = curve(raw)). A smooth number needs far fewer triangles to stay true between vertices.
   */
  raw?: SurfaceReach['at'];
  curve?: (raw: number) => number;
}

/**
 * The bend total (0..1) as something like a distance: beside one straight corner the total is (1 - (d / r)^2)^1.5, so this is
 * 1 - d / r there, a straight line, which the triangles keep exactly however large they are.
 */
const bendRaw = (total: number): number => 1 - Math.sqrt(Math.max(0, 1 - Math.cbrt(total * total)));

const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const RAD = Math.PI / 180;
/** Bends under this go into one signed pool, so that the noise of a scanned mesh cancels. */
const WEAK = 15 * RAD;
/** Bends under this are not there at all. */
const NONE = 0.5 * RAD;
/** Meshes above these are not searched for places where their pieces run into each other. */
const MAX_PIECES = 400, MAX_PIECE_TRIS = 60_000;
/** Meshes joined with their neighbours (lib/surface-near.ts): where they meet is the point, so many more pieces are searched. */
export const joinedShapes = new WeakSet<ParsedModel>();

// ---------------------------------------------------------------- welding

/** Pairs of integers, numbered as they come (as in mesh-displace.ts). */
export class Pairs {
  private readonly a: Int32Array;
  private readonly b: Int32Array;
  private readonly id: Int32Array;
  private readonly mask: number;
  count = 0;
  /** Room for `n` pairs. */
  constructor(n: number) {
    let size = 16;
    while (size < n * 1.6) size *= 2;
    this.a = new Int32Array(size);
    this.b = new Int32Array(size);
    this.id = new Int32Array(size);
    this.mask = size - 1;
  }
  of(x: number, y: number): number {
    let i = (Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77)) >>> 0;
    i = (i ^ (i >>> 15)) & this.mask;
    for (;;) {
      const id = this.id[i];
      if (id === 0) {
        this.a[i] = x;
        this.b[i] = y;
        this.id[i] = ++this.count;
        return this.count - 1;
      }
      if (this.a[i] === x && this.b[i] === y) return id - 1;
      i = (i + 1) & this.mask;
    }
  }
}

/** Vertices welded by position: the point of each vertex, and the points. */
export function weldPoints(mesh: ParsedModel): { weld: Int32Array; wp: Float64Array; count: number } {
  const n = mesh.vertexCount, P = mesh.positions;
  const { min, max } = mesh.bounds;
  const cell = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 1e-9) * 1e-5;
  const weld = new Int32Array(n), wp = new Float64Array(n * 3);
  const xy = new Pairs(n), xyz = new Pairs(n);
  let count = 0;
  for (let v = 0; v < n; v++) {
    // (the odd shift keeps common values such as 0 away from a cell's border)
    const qx = Math.floor((P[v * 3] - min[0]) / cell + 0.37);
    const qy = Math.floor((P[v * 3 + 1] - min[1]) / cell + 0.37);
    const qz = Math.floor((P[v * 3 + 2] - min[2]) / cell + 0.37);
    const id = xyz.of(xy.of(qx, qy), qz);
    if (id === count) {
      wp[count * 3] = P[v * 3];
      wp[count * 3 + 1] = P[v * 3 + 1];
      wp[count * 3 + 2] = P[v * 3 + 2];
      count++;
    }
    weld[v] = id;
  }
  return { weld, wp, count };
}

const longestSide = (mesh: ParsedModel, size: V3): number =>
  Math.max((mesh.bounds.max[0] - mesh.bounds.min[0]) * size[0], (mesh.bounds.max[1] - mesh.bounds.min[1]) * size[1], (mesh.bounds.max[2] - mesh.bounds.min[2]) * size[2], 1e-9);

// ---------------------------------------------------------------- the bends of a mesh

/** A straight bend: from a to b (scaled frame), the average normal of its two faces, and the angle (+ outward, - inward). */
type Segment = [ax: number, ay: number, az: number, bx: number, by: number, bz: number, nx: number, ny: number, nz: number, beta: number, times?: number];

interface Shape {
  /** The bends over the mesh's own edges. */
  edges: Segment[];
  /** Where pieces pushed into each other meet (inward bends that no edge has). */
  meets: Segment[];
}

const shapes = new WeakMap<ParsedModel, Map<string, Shape>>();

function shapeOf(mesh: ParsedModel, size: V3): Shape {
  let by = shapes.get(mesh);
  if (!by) shapes.set(mesh, (by = new Map()));
  const key = size.join();
  let out = by.get(key);
  if (!out) {
    if (by.size >= 4) by.clear();
    by.set(key, (out = readShape(mesh, size)));
  }
  return out;
}

function readShape(mesh: ParsedModel, size: V3): Shape {
  const { weld, wp, count: nw } = weldPoints(mesh);
  const [sx, sy, sz] = size;
  const Q = new Float32Array(nw * 3);
  for (let i = 0; i < nw; i++) {
    Q[i * 3] = wp[i * 3] * sx;
    Q[i * 3 + 1] = wp[i * 3 + 1] * sy;
    Q[i * 3 + 2] = wp[i * 3 + 2] * sz;
  }
  const I = mesh.indices, N = mesh.normals;
  const tris: number[] = [];
  const faceList: number[] = [];
  for (let t = 0; t < I.length; t += 3) {
    const a = weld[I[t]], b = weld[I[t + 1]], c = weld[I[t + 2]];
    if (a === b || b === c || c === a) continue;
    const ux = Q[b * 3] - Q[a * 3], uy = Q[b * 3 + 1] - Q[a * 3 + 1], uz = Q[b * 3 + 2] - Q[a * 3 + 2];
    const vx = Q[c * 3] - Q[a * 3], vy = Q[c * 3 + 1] - Q[a * 3 + 1], vz = Q[c * 3 + 2] - Q[a * 3 + 2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.sqrt(x * x + y * y + z * z);
    if (!(l > 1e-18)) continue;
    // the winding is put right by the vertex normals
    let facing = 0;
    for (let k = 0; k < 3; k++) {
      const v = I[t + k] * 3;
      facing += (x * N[v]) / sx + (y * N[v + 1]) / sy + (z * N[v + 2]) / sz;
    }
    const f = (facing < 0 ? -1 : 1) / l;
    tris.push(a, b, c);
    faceList.push(x * f, y * f, z * f);
  }
  const nt = tris.length / 3;
  const face = Float64Array.from(faceList);

  // edges and the pieces they join
  const seen = new Pairs(nt * 3);
  const first = new Int32Array(nt * 3).fill(-1), uses = new Int32Array(nt * 3);
  const parent = new Int32Array(nw);
  for (let i = 0; i < nw; i++) parent[i] = i;
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const open: number[] = [];
  const edges: Segment[] = [];
  const end: number[] = [];
  for (let k = 0; k < nt * 3; k++) {
    const t = (k / 3) | 0;
    const a = tris[k], b = tris[t * 3 + ((k + 1) % 3)];
    parent[root(a)] = root(b);
    const e = seen.of(Math.min(a, b), Math.max(a, b));
    uses[e]++;
    if (first[e] < 0) {
      first[e] = k;
      end[e] = b;
      continue;
    }
    if (uses[e] > 2) continue;
    const t0 = (first[e] / 3) | 0;
    const n0x = face[t0 * 3], n0y = face[t0 * 3 + 1], n0z = face[t0 * 3 + 2];
    const n1x = face[t * 3], n1y = face[t * 3 + 1], n1z = face[t * 3 + 2];
    const cx = n0y * n1z - n0z * n1y, cy = n0z * n1x - n0x * n1z, cz = n0x * n1y - n0y * n1x;
    const angle = Math.atan2(Math.sqrt(cx * cx + cy * cy + cz * cz), n0x * n1x + n0y * n1y + n0z * n1z);
    if (angle < NONE) continue;
    // outward where the other face's third corner lies below the first face
    const r = tris[t * 3 + ((k + 2) % 3)] * 3, p = a * 3;
    const below = n0x * (Q[r] - Q[p]) + n0y * (Q[r + 1] - Q[p + 1]) + n0z * (Q[r + 2] - Q[p + 2]);
    let mx = n0x + n1x, my = n0y + n1y, mz = n0z + n1z;
    const ml = Math.sqrt(mx * mx + my * my + mz * mz);
    if (ml > 1e-6) { mx /= ml; my /= ml; mz /= ml; } else mx = my = mz = 0;
    edges.push([Q[p], Q[p + 1], Q[p + 2], Q[b * 3], Q[b * 3 + 1], Q[b * 3 + 2], mx, my, mz, below <= 0 ? angle : -angle]);
  }
  for (let k = 0; k < nt * 3; k++) {
    const t = (k / 3) | 0;
    const a = tris[k], b = tris[t * 3 + ((k + 1) % 3)];
    if (uses[seen.of(Math.min(a, b), Math.max(a, b))] === 1) open.push(a);
  }

  // ---- pieces pushed into each other
  const pieceId = new Map<number, number>();
  const piece = new Int32Array(nt);
  for (let t = 0; t < nt; t++) {
    const r = root(tris[t * 3]);
    let id = pieceId.get(r);
    if (id === undefined) pieceId.set(r, (id = pieceId.size));
    piece[t] = id;
  }
  const pieces = pieceId.size;
  const more = joinedShapes.has(mesh) ? 8 : 1;
  if (pieces < 2 || pieces > MAX_PIECES * more || nt > MAX_PIECE_TRIS * (more > 1 ? 2 : 1)) return { edges, meets: [] };
  const bvh = buildTriangleBvh(Q, Uint32Array.from(tris));
  const closed = new Uint8Array(pieces).fill(1);
  for (const a of open) closed[pieceId.get(root(a))!] = 0;
  const box = new Float64Array(pieces * 6);
  for (let p = 0; p < pieces; p++) box.set([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], p * 6);
  for (let k = 0; k < nt * 3; k++) {
    const p = piece[(k / 3) | 0] * 6, v = tris[k] * 3;
    for (let r = 0; r < 3; r++) {
      box[p + r] = Math.min(box[p + r], Q[v + r]);
      box[p + 3 + r] = Math.max(box[p + 3 + r], Q[v + r]);
    }
  }
  const side = longestSide(mesh, size);
  const meets = meetings(bvh, tris, face, piece, side * 1e-6);
  // (joined meshes are read for inner corners and ledges only: no outward edge is looked for, so none has to be found hidden)
  return { edges: more > 1 ? edges : uncovered(edges, bvh, piece, closed, box, side), meets };
}

/** The outward edges without the stretches that lie inside (or against) another closed piece: there is no edge to see there. */
function uncovered(edges: Segment[], bvh: TriangleBvh, piece: Int32Array, closed: Uint8Array, box: Float64Array, side: number): Segment[] {
  const hit: SurfaceHit = { tri: 0, x: 0, y: 0, z: 0, u: 0, v: 0, d: 0 };
  const pieces = closed.length;
  const eps = side * 1e-4;
  // an odd direction, so that rays seldom run along a face or through an edge
  const l = Math.hypot(0.5377, 0.7211, 0.4363);
  const dx = 0.5377 / l, dy = 0.7211 / l, dz = 0.4363 / l;
  const odd = new Uint8Array(pieces);
  const inside = (x: number, y: number, z: number): boolean => {
    let may = false;
    for (let p = 0; p < pieces && !may; p++) {
      const o = p * 6;
      may = closed[p] === 1 && x > box[o] && x < box[o + 3] && y > box[o + 1] && y < box[o + 4] && z > box[o + 2] && z < box[o + 5];
    }
    if (!may) return false;
    odd.fill(0);
    let t = 0;
    for (let i = 0; i < 64; i++) {
      if (!rayOnSurface(bvh, x + dx * t, y + dy * t, z + dz * t, dx, dy, dz, Infinity, hit)) break;
      odd[piece[hit.tri]] ^= 1;
      t += hit.d + side * 1e-6;
    }
    for (let p = 0; p < pieces; p++) if (odd[p] && closed[p]) return true;
    return false;
  };
  const out: Segment[] = [];
  let tests = 0;
  for (const s of edges) {
    const [ax, ay, az, bx, by, bz, nx, ny, nz, beta] = s;
    const length = Math.hypot(bx - ax, by - ay, bz - az);
    if (beta < WEAK || tests > 40_000) {
      out.push(s);
      continue;
    }
    const n = Math.min(32, Math.max(1, Math.ceil(length / (side / 48))));
    tests += n;
    // (a point just outside the edge: covered if it is inside some piece; the edge's own piece has it outside)
    let from = -1;
    for (let i = 0; i <= n; i++) {
      const t = (i + 0.5) / n;
      const free = i < n && !inside(ax + (bx - ax) * t + nx * eps, ay + (by - ay) * t + ny * eps, az + (bz - az) * t + nz * eps);
      if (free && from < 0) from = i;
      else if (!free && from >= 0) {
        const p = from / n, q = i / n;
        out.push([ax + (bx - ax) * p, ay + (by - ay) * p, az + (bz - az) * p, ax + (bx - ax) * q, ay + (by - ay) * q, az + (bz - az) * q, nx, ny, nz, beta]);
        from = -1;
      }
    }
  }
  return out;
}

/** The lines where triangles of different pieces cross or touch and both go on into the open: inward corners without an edge. */
function meetings(bvh: TriangleBvh, tris: number[], face: Float64Array, piece: Int32Array, eps: number): Segment[] {
  const Q = bvh.P;
  const nt = piece.length;
  const out: Segment[] = [];
  const stack: number[] = [];
  const box = new Float64Array(6);
  const d = [0, 0, 0];
  /** Where triangle t touches the plane of triangle o, as positions along `dir`; null when not, or when it lies in it. */
  const cut = (t: number, o: number, dir: number[]): { lo: number; hi: number; p: number[]; q: number[] } | null => {
    const r = tris[o * 3] * 3;
    for (let k = 0; k < 3; k++) {
      const v = tris[t * 3 + k] * 3;
      const h = face[o * 3] * (Q[v] - Q[r]) + face[o * 3 + 1] * (Q[v + 1] - Q[r + 1]) + face[o * 3 + 2] * (Q[v + 2] - Q[r + 2]);
      d[k] = Math.abs(h) <= eps * 4 ? 0 : h;
    }
    if ((d[0] > 0 && d[1] > 0 && d[2] > 0) || (d[0] < 0 && d[1] < 0 && d[2] < 0) || (!d[0] && !d[1] && !d[2])) return null;
    let lo = Infinity, hi = -Infinity, p: number[] = [], q: number[] = [];
    const put = (x: number, y: number, z: number): void => {
      const s = x * dir[0] + y * dir[1] + z * dir[2];
      if (s < lo) { lo = s; p = [x, y, z]; }
      if (s > hi) { hi = s; q = [x, y, z]; }
    };
    for (let k = 0; k < 3; k++) {
      const a = tris[t * 3 + k] * 3, b = tris[t * 3 + ((k + 1) % 3)] * 3, m = (k + 1) % 3;
      if (!d[k]) put(Q[a], Q[a + 1], Q[a + 2]);
      if (d[k] * d[m] < 0) {
        const f = d[k] / (d[k] - d[m]);
        put(Q[a] + (Q[b] - Q[a]) * f, Q[a + 1] + (Q[b + 1] - Q[a + 1]) * f, Q[a + 2] + (Q[b + 2] - Q[a + 2]) * f);
      }
    }
    return hi - lo > eps ? { lo, hi, p, q } : null;
  };
  /** Does triangle t go on from `m` to the outer side of face o? */
  const goesOut = (t: number, o: number, m: number[]): boolean => {
    for (let k = 0; k < 3; k++) {
      const v = tris[t * 3 + k] * 3;
      if (face[o * 3] * (Q[v] - m[0]) + face[o * 3 + 1] * (Q[v + 1] - m[1]) + face[o * 3 + 2] * (Q[v + 2] - m[2]) > eps * 8) return true;
    }
    return false;
  };
  let work = 0;
  for (let t = 0; t < nt && work < 2_000_000 && out.length < 20_000; t++) {
    for (let r = 0; r < 3; r++) {
      const a = Q[tris[t * 3] * 3 + r], b = Q[tris[t * 3 + 1] * 3 + r], c = Q[tris[t * 3 + 2] * 3 + r];
      box[r] = Math.min(a, b, c) - eps * 8;
      box[r + 3] = Math.max(a, b, c) + eps * 8;
    }
    stack.length = 0;
    stack.push(0);
    while (stack.length) {
      const node = stack.pop()!;
      const o = node * 6, B = bvh.bounds;
      if (B[o] > box[3] || B[o + 3] < box[0] || B[o + 1] > box[4] || B[o + 4] < box[1] || B[o + 2] > box[5] || B[o + 5] < box[2]) continue;
      const n = bvh.b[node];
      if (n >= 0) {
        stack.push(bvh.a[node], n);
        continue;
      }
      for (let s = bvh.a[node]; s < bvh.a[node] - n; s++) {
        const u = bvh.order[s];
        if (u <= t || piece[u] === piece[t]) continue;
        work++;
        const ax = face[t * 3], ay = face[t * 3 + 1], az = face[t * 3 + 2], bx = face[u * 3], by = face[u * 3 + 1], bz = face[u * 3 + 2];
        const dir = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
        const l = Math.hypot(dir[0], dir[1], dir[2]);
        const dot = ax * bx + ay * by + az * bz;
        // parallel faces (or nearly) make no corner; faces looking at each other are two solids touching
        if (l < Math.sin(WEAK) || dot < -0.98) continue;
        dir[0] /= l; dir[1] /= l; dir[2] /= l;
        const one = cut(t, u, dir);
        if (!one) continue;
        const two = cut(u, t, dir);
        if (!two) continue;
        const lo = Math.max(one.lo, two.lo), hi = Math.min(one.hi, two.hi);
        if (hi - lo <= eps * 8) continue;
        const k = (s2: number) => (s2 - one.lo) / (one.hi - one.lo);
        const p = [0, 1, 2].map((r) => one.p[r] + (one.q[r] - one.p[r]) * k(lo));
        const q = [0, 1, 2].map((r) => one.p[r] + (one.q[r] - one.p[r]) * k(hi));
        const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
        if (!goesOut(t, u, m) || !goesOut(u, t, m)) continue;
        const nl = Math.hypot(ax + bx, ay + by, az + bz) || 1;
        out.push([p[0], p[1], p[2], q[0], q[1], q[2], (ax + bx) / nl, (ay + by) / nl, (az + bz) / nl, -Math.atan2(l, dot)]);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- finding segments near a place

const STRIDE = 12;

/** Segments as numbers: a, direction (unit), length, normal, bend angle, how often it counts. */
function pack(list: Segment[]): Float64Array {
  const S = new Float64Array(list.length * STRIDE);
  list.forEach(([ax, ay, az, bx, by, bz, nx, ny, nz, beta, times = 1], i) => {
    const l = Math.hypot(bx - ax, by - ay, bz - az), f = l > 0 ? 1 / l : 0;
    S.set([ax, ay, az, (bx - ax) * f, (by - ay) * f, (bz - az) * f, l, nx, ny, nz, beta, times], i * STRIDE);
  });
  return S;
}

/**
 * Short edges of a dense mesh, many to a ball of radius r, are gathered into one per little cell: a stub at their middle that bends as
 * much as they all do. Edges bending different ways or facing different ways stay apart.
 */
function gathered(list: Segment[], r: number): Segment[] {
  const out: Segment[] = [];
  const at = new Map<number, number>();
  const sums: number[][] = [];
  for (const s of list) {
    const [ax, ay, az, bx, by, bz, nx, ny, nz, beta] = s;
    const length = Math.hypot(bx - ax, by - ay, bz - az);
    // (weak bends add up to a smooth sum, so they may be gathered more coarsely than the lines of real edges)
    const weak = Math.abs(beta) < WEAK, cell = r * (weak ? 0.4 : 0.125);
    if (length > r * (weak ? 0.5 : 0.125)) {
      out.push(s);
      continue;
    }
    const mx = (ax + bx) / 2, my = (ay + by) / 2, mz = (az + bz) / 2;
    const facing = (nx > 0.3 ? 2 : nx < -0.3 ? 1 : 0) + 3 * (ny > 0.3 ? 2 : ny < -0.3 ? 1 : 0) + 9 * (nz > 0.3 ? 2 : nz < -0.3 ? 1 : 0);
    const kind = facing + 27 * (weak ? 0 : beta > 0 ? 1 : 2);
    // (one number for the cell and kind: clashes only past a hundred thousand cells a side)
    const key = ((Math.floor(mx / cell) * 100003 + Math.floor(my / cell)) * 100003 + Math.floor(mz / cell)) * 81 + kind;
    let i = at.get(key);
    if (i === undefined) {
      at.set(key, (i = sums.length));
      sums.push([0, 0, 0, 0, 0, 0, 0, 0]);
    }
    const t = sums[i];
    t[0] += mx * length; t[1] += my * length; t[2] += mz * length;
    t[3] += nx * length; t[4] += ny * length; t[5] += nz * length;
    t[6] += length; t[7] += beta * length;
  }
  // each gathered lot is a stub so short that only its place matters, counted as often as it takes to make up their length
  const stub = r * 1e-3;
  for (const [x, y, z, nx, ny, nz, length, bend] of sums) {
    if (!(length > 0)) continue;
    const l = Math.hypot(nx, ny, nz) || 1;
    const cx = x / length, cy = y / length, cz = z / length;
    out.push([cx - stub / 2, cy, cz, cx + stub / 2, cy, cz, nx / l, ny / l, nz / l, bend / length, length / stub]);
  }
  return out;
}

/** A uniform grid: every segment is in all cells it comes within `r` of, so a question looks at one cell. */
function gridOf(S: Float64Array, r: number): { cellStart: Int32Array; items: Int32Array; lo: number[]; cell: number; dim: number[] } {
  const n = S.length / STRIDE;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    const o = i * STRIDE;
    for (let k = 0; k < 3; k++) {
      const a = S[o + k], b = a + S[o + 3 + k] * S[o + 6];
      lo[k] = Math.min(lo[k], a - r, b - r);
      hi[k] = Math.max(hi[k], a + r, b + r);
    }
  }
  if (!n) return { cellStart: new Int32Array(2), items: new Int32Array(0), lo: [0, 0, 0], cell: 1, dim: [1, 1, 1] };
  const cell = Math.max(r, Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 128);
  const dim = [0, 1, 2].map((k) => Math.floor((hi[k] - lo[k]) / cell) + 1);
  const cells = dim[0] * dim[1] * dim[2];
  const count = new Int32Array(cells + 1), last = new Int32Array(cells).fill(-1);
  const where: number[] = [], what: number[] = [];
  const from = [0, 0, 0], to = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const o = i * STRIDE, L = S[o + 6];
    const chunks = Math.ceil(L / cell) || 1;
    for (let c = 0; c < chunks; c++) {
      for (let k = 0; k < 3; k++) {
        const a = S[o + k] + (S[o + 3 + k] * L * c) / chunks, b = S[o + k] + (S[o + 3 + k] * L * (c + 1)) / chunks;
        from[k] = Math.max(0, Math.floor((Math.min(a, b) - r - lo[k]) / cell));
        to[k] = Math.min(dim[k] - 1, Math.floor((Math.max(a, b) + r - lo[k]) / cell));
      }
      for (let z = from[2]; z <= to[2]; z++) {
        for (let y = from[1]; y <= to[1]; y++) {
          for (let x = from[0]; x <= to[0]; x++) {
            const at = (z * dim[1] + y) * dim[0] + x;
            if (last[at] === i) continue;
            last[at] = i;
            count[at + 1]++;
            where.push(at);
            what.push(i);
          }
        }
      }
    }
  }
  for (let i = 0; i < cells; i++) count[i + 1] += count[i];
  const next = count.slice(0, cells), items = new Int32Array(where.length);
  for (let i = 0; i < where.length; i++) items[next[where[i]]++] = what[i] * STRIDE;
  return { cellStart: count, items, lo, cell, dim };
}

/** "Is there a segment within d of p (scaled frame)?", for any d. */
function nearness(list: Segment[]): (px: number, py: number, pz: number, d: number) => boolean {
  if (!list.length) return () => false;
  const S = pack(list);
  // a ball round each run of 16 segments, so that far runs are passed over at once
  const RUN = 16;
  const balls = new Float64Array(Math.ceil(list.length / RUN) * 4);
  for (let i = 0; i < balls.length / 4; i++) {
    const run = list.slice(i * RUN, i * RUN + RUN);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const s of run) {
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], s[k] as number, s[k + 3] as number);
        hi[k] = Math.max(hi[k], s[k] as number, s[k + 3] as number);
      }
    }
    balls.set([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2], i * 4);
  }
  return (px, py, pz, d) => {
    for (let i = 0; i < balls.length / 4; i++) {
      const bx = px - balls[i * 4], by = py - balls[i * 4 + 1], bz = pz - balls[i * 4 + 2];
      const far = d + balls[i * 4 + 3];
      if (bx * bx + by * by + bz * bz > far * far) continue;
      for (let o = i * RUN * STRIDE, end = Math.min(S.length, o + RUN * STRIDE); o < end; o += STRIDE) {
        const x = px - S[o], y = py - S[o + 1], z = pz - S[o + 2];
        let t = x * S[o + 3] + y * S[o + 4] + z * S[o + 5];
        t = t < 0 ? 0 : t > S[o + 6] ? S[o + 6] : t;
        const ex = x - S[o + 3] * t, ey = y - S[o + 4] * t, ez = z - S[o + 5] * t;
        if (ex * ex + ey * ey + ez * ez <= d * d) return true;
      }
    }
    return false;
  };
}

// ---------------------------------------------------------------- the reach

/** How much the surface bends inside a ball of radius r, outward (1) or inward (-1). */
function bends(shape: Shape, size: V3, r: number, way: 1 | -1, up: V3): SurfaceReach {
  // (real edges that bend the other way play no part)
  const all = (way > 0 ? shape.edges : shape.edges.concat(shape.meets)).filter((s) => s[9] * way > 0 || Math.abs(s[9]) < WEAK);
  let list = gathered(all, r);
  // an inward corner that opens downward (under an overhanging cap) gathers little dirt: it counts for a third
  if (way < 0) {
    list = list.map((s) => {
      const down = -(s[6] * up[0] + s[7] * up[1] + s[8] * up[2]);
      if (!(down > 0.1)) return s;
      const out = [...s] as Segment;
      out[10] = (s[10] ?? 1) * (1 - (2 / 3) * smooth(0.1, 0.6, down));
      return out;
    });
  }
  const S = pack(list);
  const { cellStart, items, lo, cell, dim } = gridOf(S, r);
  const strong = nearness(all.filter((s) => s[9] * way >= WEAK));
  const [sx, sy, sz] = size;
  const r2 = r * r;
  const near = (x: number, y: number, z: number, radius: number) => strong(x * sx, y * sy, z * sz, radius + r);
  const out = {
    raw(x: number, y: number, z: number, nx: number, ny: number, nz: number) {
      const px = x * sx, py = y * sy, pz = z * sz;
      const cx = Math.floor((px - lo[0]) / cell), cy = Math.floor((py - lo[1]) / cell), cz = Math.floor((pz - lo[2]) / cell);
      if (!(cx >= 0 && cy >= 0 && cz >= 0 && cx < dim[0] && cy < dim[1] && cz < dim[2])) return 0;
      const c = (cz * dim[1] + cy) * dim[0] + cx;
      const end = cellStart[c + 1];
      let i = cellStart[c];
      if (i === end) return 0;
      let mx = nx / sx, my = ny / sy, mz = nz / sz;
      const ml = 1 / (Math.sqrt(mx * mx + my * my + mz * mz) || 1);
      mx *= ml; my *= ml; mz *= ml;
      let strongSum = 0, weakSum = 0;
      for (; i < end; i++) {
        const o = items[i];
        const ax = px - S[o], ay = py - S[o + 1], az = pz - S[o + 2];
        const s0 = ax * S[o + 3] + ay * S[o + 4] + az * S[o + 5];
        const h2 = ax * ax + ay * ay + az * az - s0 * s0;
        if (h2 >= r2) continue;
        // the far side of a thin plate does not count
        if (mx * S[o + 7] + my * S[o + 8] + mz * S[o + 9] < -0.2) continue;
        const q = Math.sqrt(r2 - h2);
        const a = Math.max(-q, -s0), b = Math.min(q, S[o + 6] - s0);
        if (b <= a) continue;
        const h = h2 > 0 ? h2 : 0;
        // integral of 1 - (dist / r)^2 over the piece inside the ball
        const sum = ((1 - h / r2) * (b - a) - (b * b * b - a * a * a) / (3 * r2)) * S[o + 11];
        const beta = S[o + 10];
        if (beta < WEAK && beta > -WEAK) weakSum += beta * sum;
        else strongSum += beta * way * sum;
      }
      const total = (strongSum + Math.max(0, way * weakSum)) / ((4 / 3) * r) / (Math.PI / 2);
      // above 1: edges meet here (a box corner gives 1.5). The curve reads it as 1; the chips of an edges mask knock such places most
      if (total > 1) return way > 0 ? Math.min(2, total) : 1;
      return bendRaw(total < 0 ? 0 : total);
    },
    curve: bendCurve,
    near,
    lines: near,
    step: r / 4,
  };
  return { ...out, at: (x, y, z, nx, ny, nz) => bendCurve(out.raw(x, y, z, nx, ny, nz)) };
}

/** Sheltered or run down from something that sticks out: rays upward from just off the surface. */
function sheltered(mesh: ParsedModel, size: V3, up: V3, width: number): SurfaceReach {
  const [sx, sy, sz] = size;
  const Q = new Float32Array(mesh.vertexCount * 3);
  let low = Infinity;
  for (let i = 0; i < mesh.vertexCount; i++) {
    const x = mesh.positions[i * 3] * sx, y = mesh.positions[i * 3 + 1] * sy, z = mesh.positions[i * 3 + 2] * sz;
    Q[i * 3] = x; Q[i * 3 + 1] = y; Q[i * 3 + 2] = z;
    low = Math.min(low, x * up[0] + y * up[1] + z * up[2]);
  }
  const bvh = buildTriangleBvh(Q, mesh.indices);
  const shape = shapeOf(mesh, size);
  const lines = shape.edges.concat(shape.meets);
  const strong = nearness(lines.filter((s) => Math.abs(s[9]) >= WEAK));
  // where a ledge meets the wall it sticks out of: the run below it starts there, however short it is
  const inward = nearness(lines.filter((s) => s[9] <= -WEAK));
  const wide = longestSide(mesh, size) / 24;
  const hit: SurfaceHit = { tri: 0, x: 0, y: 0, z: 0, u: 0, v: 0, d: 0 };
  const eps = 0.02 * width, bottom = low + Math.max(eps, longestSide(mesh, size) * 1e-4);
  // lean toward the normal, lean sideways, weight
  const rays: [number, number, number][] = [[0, 0, 3], [12, 0, 1.2], [25, 0, 0.6], [0, 12, 1], [0, -12, 1], [0, 25, 0.6], [0, -25, 0.6]];
  const total = rays.reduce((n, r) => n + r[2], 0);
  return {
    at(x, y, z, nx, ny, nz) {
      let mx = nx / sx, my = ny / sy, mz = nz / sz;
      const ml = 1 / (Math.sqrt(mx * mx + my * my + mz * mz) || 1);
      mx *= ml; my *= ml; mz *= ml;
      const px = x * sx, py = y * sy, pz = z * sz;
      const facing = mx * up[0] + my * up[1] + mz * up[2];
      // the underside of a ledge itself, but not the model's very bottom
      if (facing < -0.5) return px * up[0] + py * up[1] + pz * up[2] > bottom ? 1 : 0;
      let tx = mx - up[0] * facing, ty = my - up[1] * facing, tz = mz - up[2] * facing;
      let tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
      if (tl < 1e-3) {
        // a face looking straight up: any direction across
        tx = up[1] * up[1] + up[2] * up[2] > 0.5 ? 1 : 0;
        ty = tx ? 0 : 1;
        tz = 0;
        const d = tx * up[0] + ty * up[1];
        tx -= up[0] * d; ty -= up[1] * d; tz -= up[2] * d;
        tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
      }
      tx /= tl; ty /= tl; tz /= tl;
      const ax = up[1] * tz - up[2] * ty, ay = up[2] * tx - up[0] * tz, az = up[0] * ty - up[1] * tx;
      const ox = px + mx * eps, oy = py + my * eps, oz = pz + mz * eps;
      let sum = 0;
      for (const [out, across, weight] of rays) {
        const a = Math.tan(out * RAD), b = Math.tan(across * RAD);
        let dx = up[0] + tx * a + ax * b, dy = up[1] + ty * a + ay * b, dz = up[2] + tz * a + az * b;
        const l = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
        dx *= l; dy *= l; dz *= l;
        if (rayOnSurface(bvh, ox, oy, oz, dx, dy, dz, width, hit)) sum += weight * (1 - hit.d / width);
      }
      return clamp01(sum / total);
    },
    // (a long edge is always looked at: a shadow needs no edge of the face it falls on)
    near: (x, y, z, radius) => radius * 2 > wide || strong(x * sx, y * sy, z * sz, radius + width),
    lines: (x, y, z, radius) => inward(x * sx, y * sy, z * sz, radius + width),
    step: width / 4,
  };
}

function pictureReach(mesh: ParsedModel, size: V3, picture: PictureData): SurfaceReach {
  const { data, width: w, height: h } = picture;
  const { min, max } = mesh.bounds;
  const luma = (x: number, y: number): number => {
    const i = (y * w + x) * 4;
    return (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
  };
  const sample = (u: number, v: number): number => {
    const x = Math.min(w - 1, Math.max(0, u * w - 0.5)), y = Math.min(h - 1, Math.max(0, v * h - 0.5));
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
    const fx = x - x0, fy = y - y0;
    const a = luma(x0, y0) + (luma(x1, y0) - luma(x0, y0)) * fx;
    const b = luma(x0, y1) + (luma(x1, y1) - luma(x0, y1)) * fx;
    return a + (b - a) * fy;
  };
  return {
    at: mesh.hasUVs
      ? (_x, _y, _z, _nx, _ny, _nz, u, v) => sample(u, v)
      : (x, y) => sample((x - min[0]) / (max[0] - min[0] || 1), 1 - (y - min[1]) / (max[1] - min[1] || 1)),
    step: longestSide(mesh, size) / 96,
  };
}

const cache = new WeakMap<ParsedModel, Map<string, SurfaceReach>>();

/** Prepares the reading of a mesh's shape (cached by mesh object + size + reachKey + up). `up` = unit vector in the scaled part frame. */
export function surfaceReach(mesh: ParsedModel, size: V3, term: SurfaceMaskTerm, up: V3, picture?: PictureData): SurfaceReach {
  const s = size.map((v) => Math.max(Math.abs(v), 1e-9)) as V3;
  if (term.where === 'picture') return picture ? pictureReach(mesh, s, picture) : { at: () => 0, near: () => false };
  let by = cache.get(mesh);
  if (!by) cache.set(mesh, (by = new Map()));
  const key = `${s.join()}|${reachKey(term)}|${up.join()}`;
  let out = by.get(key);
  if (!out) {
    if (by.size >= 16) by.clear();
    by.set(key, (out = makeReach(mesh, s, term, up)));
  }
  return out;
}

function makeReach(mesh: ParsedModel, size: V3, term: SurfaceMaskTerm, up: V3): SurfaceReach {
  const [sx, sy, sz] = size;
  const [ux, uy, uz] = up;
  if (term.where === 'top') {
    return {
      at(_x, _y, _z, nx, ny, nz) {
        const x = nx / sx, y = ny / sy, z = nz / sz;
        const l = Math.sqrt(x * x + y * y + z * z) || 1;
        return smooth(0.35, 0.9, (x * ux + y * uy + z * uz) / l);
      },
      near: () => false,
      step: longestSide(mesh, size) / 96,
    };
  }
  const width = term.width;
  if (!(width > 0)) return { at: () => 0, near: () => false };
  if (term.where === 'under') return sheltered(mesh, size, up, width);
  if (term.where === 'low') {
    let low = Infinity;
    for (let i = 0; i < mesh.vertexCount * 3; i += 3) low = Math.min(low, mesh.positions[i] * sx * ux + mesh.positions[i + 1] * sy * uy + mesh.positions[i + 2] * sz * uz);
    const height = (x: number, y: number, z: number) => x * sx * ux + y * sy * uy + z * sz * uz - low;
    return {
      at: (x, y, z) => clamp01(1 - height(x, y, z) / width),
      near: (x, y, z, radius) => height(x, y, z) - radius < width,
      step: width / 4,
    };
  }
  return bends(shapeOf(mesh, size), size, width, term.where === 'corners' ? -1 : 1, up);
}

// ---------------------------------------------------------------- the finer mesh

type Arr = Float64Array | Float32Array | Int32Array | Uint32Array | Uint8Array;
/** The same array with room for at least `n` numbers. */
function grow<T extends Arr>(a: T, n: number): T {
  if (a.length >= n) return a;
  const out = new (a.constructor as new (n: number) => T)(Math.max(n, a.length * 2));
  out.set(a);
  return out;
}

export type RefineReach = SurfaceReach & { width: number };

const bits = new Float32Array(1);
const asInt = new Int32Array(bits.buffer);
/** A priority's bucket: 128 per doubling, in order (only for positive numbers). */
const bucket = (p: number): number => {
  bits[0] = p;
  return asInt[0] >> 16;
};

/**
 * A copy of the mesh split so that each reach is close to a straight line inside every triangle, plus 4 numbers per vertex (the reaches,
 * unused = 0). Every split edge is split in all triangles that share it (also across seams), longest edges first, so there are no
 * cracks and few slivers. Over the budget (triangles) the largest errors go first.
 */
export function refineForMask(mesh: ParsedModel, size: V3, reaches: RefineReach[], opts: { budget: number; tolerance: number }): { mesh: ParsedModel; reach: Float32Array } {
  const list = reaches.slice(0, 4);
  const budget = Math.floor(opts.budget), tol = Math.max(opts.tolerance, 1e-3);
  const [sx, sy, sz] = size.map((v) => Math.max(Math.abs(v), 1e-9)) as V3;
  const side = longestSide(mesh, [sx, sy, sz]);
  const coarse = side / 24;
  const steps = list.map((r) => Math.max(r.step ?? (r.width > 0 ? r.width / 4 : side / 96), side / 4000));
  const least = Math.min(...steps);

  const V0 = mesh.vertexCount;
  const welded = weldPoints(mesh);
  let nv = V0, nw = welded.count;
  let weld = welded.weld;
  let wp = welded.wp;
  let vp = Float32Array.from(mesh.positions.subarray(0, V0 * 3));
  let vn = Float32Array.from(mesh.normals.subarray(0, V0 * 3));
  let vt = new Float32Array(V0 * 2);
  vt.set(mesh.uvs.subarray(0, V0 * 2));
  let vc = new Uint8Array(V0 * 4);
  vc.set(mesh.colors.subarray(0, V0 * 4));
  let vr = new Float32Array(V0 * 4);
  const readVertex = (v: number): void => {
    for (let k = 0; k < list.length; k++) vr[v * 4 + k] = (list[k].raw ?? list[k].at)(vp[v * 3], vp[v * 3 + 1], vp[v * 3 + 2], vn[v * 3], vn[v * 3 + 1], vn[v * 3 + 2], vt[v * 2], vt[v * 2 + 1]);
  };
  for (let v = 0; v < V0; v++) readVertex(v);

  // triangles: corners, edges (edge k = corners k, k + 1), material group, split piece
  const t0 = mesh.indices.length / 3;
  let cap = Math.max(t0, 1024) + 4;
  let tri = new Int32Array(cap * 3), te = new Int32Array(cap * 3), tg = new Int32Array(cap), tp = new Int32Array(cap);
  const triRoom = (n: number): void => {
    if (n <= cap) return;
    cap = Math.max(n, cap * 2);
    tri = grow(tri, cap * 3); te = grow(te, cap * 3); tg = grow(tg, cap); tp = grow(tp, cap);
  };
  let nt = 0;
  {
    const group = new Int32Array(t0);
    mesh.groups.forEach((g, i) => group.fill(i, Math.floor(g.start / 3), Math.floor((g.start + g.count) / 3)));
    for (let t = 0; t < t0; t++) {
      const a = mesh.indices[t * 3], b = mesh.indices[t * 3 + 1], c = mesh.indices[t * 3 + 2];
      // (triangles with two corners in one point have no surface)
      if (weld[a] === weld[b] || weld[b] === weld[c] || weld[c] === weld[a]) continue;
      tri[nt * 3] = a; tri[nt * 3 + 1] = b; tri[nt * 3 + 2] = c;
      tg[nt] = group[t];
      tp[nt] = mesh.split ? mesh.split.triPart[t] : 0;
      nt++;
    }
  }

  // edges between welded points: ends, squared length, how much it wants splitting, the two vertex pairs already looked at (a seam has
  // two), and once split its halves, its new point and the new vertex of up to two vertex pairs
  let ne = 0;
  let room = nt * 3 + 64;
  let ea = new Int32Array(room), eb = new Int32Array(room), elen = new Float32Array(room), epri = new Float32Array(room), mark = new Uint8Array(room);
  let half0 = new Int32Array(room), mid = new Int32Array(room), pair = new Int32Array(room * 6), looked = new Int32Array(room * 2);
  const edgeRoom = (n: number): void => {
    if (n <= room) return;
    room = Math.max(n, room * 2);
    ea = grow(ea, room); eb = grow(eb, room); elen = grow(elen, room); epri = grow(epri, room); mark = grow(mark, room);
    half0 = grow(half0, room); mid = grow(mid, room); pair = grow(pair, room * 6); looked = grow(looked, room * 2);
  };
  const edge = (a: number, b: number): number => {
    const dx = (wp[b * 3] - wp[a * 3]) * sx, dy = (wp[b * 3 + 1] - wp[a * 3 + 1]) * sy, dz = (wp[b * 3 + 2] - wp[a * 3 + 2]) * sz;
    ea[ne] = a; eb[ne] = b;
    elen[ne] = dx * dx + dy * dy + dz * dz;
    epri[ne] = 0;
    looked[ne * 2] = looked[ne * 2 + 1] = -1;
    return ne++;
  };
  {
    const seen = new Pairs(nt * 3);
    for (let k = 0; k < nt * 3; k++) {
      const a = weld[tri[k]], b = weld[tri[k % 3 === 2 ? k - 2 : k + 1]];
      const lo = Math.min(a, b), hi = Math.max(a, b);
      const e = seen.of(lo, hi);
      if (e === ne) edge(lo, hi);
      te[k] = e;
    }
  }

  /** How much the edge between vertices a and b wants to be split; 0 = not at all. */
  const priority = (a: number, b: number, L: number): number => {
    const ax = vp[a * 3], ay = vp[a * 3 + 1], az = vp[a * 3 + 2];
    const dx = vp[b * 3] - ax, dy = vp[b * 3 + 1] - ay, dz = vp[b * 3 + 2] - az;
    let best = 0;
    for (let k = 0; k < list.length; k++) {
      if (L <= steps[k]) continue;
      const r = list[k];
      const near = r.near ? r.near(ax + dx / 2, ay + dy / 2, az + dz / 2, L / 2) : true;
      // nothing is missed on a wall of two triangles
      if (L > coarse && near) return 1e4 * L;
      if (L > r.width && r.lines?.(ax + dx / 2, ay + dy / 2, az + dz / 2, L / 2)) {
        best = Math.max(best, 1e3 * L);
        continue;
      }
      const va = vr[a * 4 + k], vb = vr[b * 4 + k];
      // no place within reach and the same at both ends: not asked again in between
      if (!near && L <= coarse && Math.abs(va - vb) <= tol) continue;
      let dev = 0;
      for (let q = 1; q <= 3; q++) {
        const t = q / 4;
        let x = vn[a * 3] * (1 - t) + vn[b * 3] * t, y = vn[a * 3 + 1] * (1 - t) + vn[b * 3 + 1] * t, z = vn[a * 3 + 2] * (1 - t) + vn[b * 3 + 2] * t;
        const l = Math.sqrt(x * x + y * y + z * z);
        if (l > 1e-9) { x /= l; y /= l; z /= l; } else { x = vn[a * 3]; y = vn[a * 3 + 1]; z = vn[a * 3 + 2]; }
        const h = (r.raw ?? r.at)(ax + dx * t, ay + dy * t, az + dz * t, x, y, z, vt[a * 2] * (1 - t) + vt[b * 2] * t, vt[a * 2 + 1] * (1 - t) + vt[b * 2 + 1] * t);
        // (where the pixel bends the number into the reach, the miss is measured after the bend)
        const straight = va + (vb - va) * t;
        dev = Math.max(dev, r.curve ? Math.abs(r.curve(h) - r.curve(straight)) : Math.abs(h - straight));
      }
      if (L > coarse && (dev > 0.001 || Math.abs(va - vb) > 0.001)) return 1e4 * L;
      if (dev > tol) best = Math.max(best, Math.min(8, dev / tol) * L);
    }
    return best;
  };

  let slot = 0, from = 0;
  const out = (p: number, q: number, u: number, x: number, y: number, z: number): void => {
    const o = slot * 3;
    tri[o] = p; tri[o + 1] = q; tri[o + 2] = u;
    te[o] = x; te[o + 1] = y; te[o + 2] = z;
    tg[slot] = tg[from]; tp[slot] = tp[from];
    if (slot >= nt) nt = slot + 1;
    slot = nt;
  };
  /** Squared distance between the points of two vertices. */
  const d = (p: number, q: number): number => {
    const x = weld[p] * 3, y = weld[q] * 3;
    const a = (wp[x] - wp[y]) * sx, b = (wp[x + 1] - wp[y + 1]) * sy, c = (wp[x + 2] - wp[y + 2]) * sz;
    return a * a + b * b + c * c;
  };

  const hist = new Uint32Array(1 << 15);
  /** Mark the longest edge of every triangle that has a marked one; returns the triangle count after the split. */
  const close = (): number => {
    let total = nt;
    for (let again = true, back = false; again; back = !back) {
      again = false;
      total = nt;
      for (let i = 0; i < nt; i++) {
        const t = (back ? nt - 1 - i : i) * 3;
        const a = te[t], b = te[t + 1], c = te[t + 2];
        const m = mark[a] + mark[b] + mark[c];
        if (!m) continue;
        total += m;
        if (m === 3) continue;
        let l = elen[b] > elen[a] ? b : a;
        if (elen[c] > elen[l]) l = c;
        if (!mark[l]) {
          // (up to twice as long as the shortest marked one, a longest edge may stay: thin triangles along an edge are fine here)
          let short = Infinity;
          for (const e of [a, b, c]) if (mark[e] && elen[e] < short) short = elen[e];
          if (elen[l] > 4 * short) { mark[l] = 1; again = true; }
        }
      }
    }
    return total;
  };

  let changed = false;
  for (let pass = 0; pass < 60 && nt < budget && list.length; pass++) {
    for (let k = 0; k < nt * 3; k++) {
      const e = te[k];
      const a = tri[k], b = tri[k % 3 === 2 ? k - 2 : k + 1];
      const lo = Math.min(a, b);
      if (looked[e * 2] === lo || looked[e * 2 + 1] === lo) continue;
      if (looked[e * 2] < 0) looked[e * 2] = lo;
      else if (looked[e * 2 + 1] < 0) looked[e * 2 + 1] = lo;
      else continue;
      const L = Math.sqrt(elen[e]);
      if (L > least) epri[e] = Math.max(epri[e], priority(a, b, L));
    }
    let marked = 0;
    for (let e = 0; e < ne; e++) {
      mark[e] = epri[e] > 0 ? 1 : 0;
      marked += mark[e];
    }
    if (!marked) break;
    let total = close();
    const last = total > budget;
    if (last) {
      hist.fill(0);
      for (let e = 0; e < ne; e++) if (epri[e] > 0) hist[bucket(epri[e])]++;
      let want = Math.floor((budget - nt) / 2);
      for (;;) {
        let left = want, cut = hist.length - 1;
        while (cut > 0 && left >= hist[cut]) left -= hist[cut--];
        for (let e = 0; e < ne; e++) {
          const b = epri[e] > 0 ? bucket(epri[e]) : -1;
          mark[e] = b > cut ? 1 : b === cut && left > 0 ? (left--, 1) : 0;
        }
        total = close();
        if (total <= budget || want <= 0) break;
        want = Math.floor(want * 0.7);
      }
      if (total > budget || total === nt) break;
    }

    const before = ne;
    let splits = 0;
    for (let e = 0; e < before; e++) splits += mark[e];
    triRoom(total + 4);
    edgeRoom(ne + splits * 2 + (total - nt) * 3);
    wp = grow(wp, (nw + splits) * 3);
    for (let e = 0; e < before; e++) {
      if (!mark[e]) continue;
      const a = ea[e], b = eb[e];
      for (let r = 0; r < 3; r++) wp[nw * 3 + r] = (wp[a * 3 + r] + wp[b * 3 + r]) / 2;
      mid[e] = nw;
      half0[e] = ne;
      edge(a, nw);
      edge(nw, b);
      nw++;
      pair.fill(-1, e * 6, e * 6 + 6);
      epri[e] = 0;
    }
    /** The new vertex in the middle of vertices a and b of edge e. */
    const halve = (a: number, b: number, e: number): number => {
      const lo = Math.min(a, b), hi = Math.max(a, b);
      let o = e * 6;
      if (pair[o] === lo && pair[o + 1] === hi) return pair[o + 2];
      if (pair[o] >= 0) {
        o += 3;
        if (pair[o] === lo && pair[o + 1] === hi) return pair[o + 2];
      }
      weld = grow(weld, nv + 1); vp = grow(vp, nv * 3 + 3); vn = grow(vn, nv * 3 + 3); vt = grow(vt, nv * 2 + 2); vc = grow(vc, nv * 4 + 4); vr = grow(vr, nv * 4 + 4);
      const v = nv++;
      weld[v] = mid[e];
      let x = vn[lo * 3] + vn[hi * 3], y = vn[lo * 3 + 1] + vn[hi * 3 + 1], z = vn[lo * 3 + 2] + vn[hi * 3 + 2];
      const l = Math.sqrt(x * x + y * y + z * z);
      if (l > 1e-9) { x /= l; y /= l; z /= l; } else { x = vn[lo * 3]; y = vn[lo * 3 + 1]; z = vn[lo * 3 + 2]; }
      vn[v * 3] = x; vn[v * 3 + 1] = y; vn[v * 3 + 2] = z;
      for (let r = 0; r < 3; r++) vp[v * 3 + r] = (vp[lo * 3 + r] + vp[hi * 3 + r]) / 2;
      vt[v * 2] = (vt[lo * 2] + vt[hi * 2]) / 2;
      vt[v * 2 + 1] = (vt[lo * 2 + 1] + vt[hi * 2 + 1]) / 2;
      for (let r = 0; r < 4; r++) vc[v * 4 + r] = (vc[lo * 4 + r] + vc[hi * 4 + r] + 1) >> 1;
      readVertex(v);
      pair[o] = lo; pair[o + 1] = hi; pair[o + 2] = v;
      return v;
    };
    /** The half of split edge e that touches vertex v. */
    const half = (e: number, v: number): number => (weld[v] === ea[e] ? half0[e] : half0[e] + 1);

    const old = nt;
    for (let t = 0; t < old; t++) {
      const o = t * 3;
      const m0 = te[o] < before && mark[te[o]] ? 1 : 0, m1 = te[o + 1] < before && mark[te[o + 1]] ? 1 : 0, m2 = te[o + 2] < before && mark[te[o + 2]] ? 1 : 0;
      const count = m0 + m1 + m2;
      if (!count) continue;
      changed = true;
      // turned so that the marked edges come first
      const r = count === 1 ? (m0 ? 0 : m1 ? 1 : 2) : count === 2 ? (!m2 ? 0 : !m0 ? 1 : 2) : 0;
      const i0 = r, i1 = (r + 1) % 3, i2 = (r + 2) % 3;
      const a = tri[o + i0], b = tri[o + i1], c = tri[o + i2];
      const e0 = te[o + i0], e1 = te[o + i1], e2 = te[o + i2];
      from = t;
      slot = t;
      const ab = halve(a, b, e0);
      if (count === 1) {
        const i = edge(weld[ab], weld[c]);
        out(a, ab, c, half(e0, a), i, e2);
        out(ab, b, c, half(e0, b), e1, i);
      } else if (count === 2) {
        const bc = halve(b, c, e1);
        const i = edge(weld[ab], weld[bc]);
        out(ab, b, bc, half(e0, b), half(e1, b), i);
        // the four-cornered rest, cut along its shorter diagonal
        if (d(a, bc) <= d(ab, c)) {
          const j = edge(weld[a], weld[bc]);
          out(a, ab, bc, half(e0, a), i, j);
          out(a, bc, c, j, half(e1, c), e2);
        } else {
          const j = edge(weld[ab], weld[c]);
          out(a, ab, c, half(e0, a), j, e2);
          out(ab, bc, c, i, half(e1, c), j);
        }
      } else {
        const bc = halve(b, c, e1), ca = halve(c, a, e2);
        const i = edge(weld[ab], weld[ca]), j = edge(weld[ab], weld[bc]), k = edge(weld[ca], weld[bc]);
        out(a, ab, ca, half(e0, a), i, half(e2, a));
        out(ab, b, bc, half(e0, b), half(e1, b), j);
        out(ca, bc, c, k, half(e1, c), half(e2, c));
        out(ab, bc, ca, j, k, i);
      }
    }
    if (last) break;
  }

  const base = {
    materials: mesh.materials,
    bounds: mesh.bounds,
    ...(mesh.placeBounds ? { placeBounds: mesh.placeBounds } : {}),
    hasUVs: mesh.hasUVs,
    hasColors: mesh.hasColors,
    notes: mesh.notes,
  };
  if (!changed) {
    return {
      mesh: {
        ...base,
        positions: mesh.positions, normals: mesh.normals, uvs: mesh.uvs, colors: mesh.colors, indices: mesh.indices, groups: mesh.groups,
        vertexCount: mesh.vertexCount, triangleCount: mesh.triangleCount,
        ...(mesh.split ? { split: mesh.split } : {}),
      },
      reach: vr.slice(0, V0 * 4),
    };
  }

  // the triangles back in the order of their material groups, one run each
  const start = new Int32Array(mesh.groups.length + 1);
  if (mesh.groups.length) for (let t = 0; t < nt; t++) start[tg[t] + 1]++;
  for (let i = 1; i < start.length; i++) start[i] += start[i - 1];
  const groups: ModelGroup[] = mesh.groups.map((g, i) => ({ start: start[i] * 3, count: (start[i + 1] - start[i]) * 3, material: g.material })).filter((g) => g.count > 0);
  const indices = new Uint32Array(nt * 3);
  const piece = mesh.split ? new Uint32Array(nt) : null;
  for (let t = 0; t < nt; t++) {
    const to = mesh.groups.length ? start[tg[t]]++ : t;
    indices[to * 3] = tri[t * 3]; indices[to * 3 + 1] = tri[t * 3 + 1]; indices[to * 3 + 2] = tri[t * 3 + 2];
    if (piece) piece[to] = tp[t];
  }
  return {
    mesh: {
      ...base,
      positions: vp.slice(0, nv * 3), normals: vn.slice(0, nv * 3), uvs: vt.slice(0, nv * 2), colors: vc.slice(0, nv * 4), indices, groups,
      vertexCount: nv, triangleCount: nt,
      ...(mesh.split && piece ? { split: { names: mesh.split.names, triPart: piece } } : {}),
    },
    reach: vr.slice(0, nv * 4),
  };
}
