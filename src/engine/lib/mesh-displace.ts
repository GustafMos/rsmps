/**
 * Real displacement: the parts of a 3D picture whose Material has a relief (`maps.relief`, r = how far the surface moves, scene units)
 * get a finer mesh whose points are moved by it, so the outline, the shadows and the raytraced picture all follow the height.
 *
 *  - Points are welded by position and each moves once, so the surface never cracks. It moves along the average of the normals there
 *    (by the angle each face takes), lengthened at a hard edge so both faces still arrive at the height (at most twice as far).
 *  - The mesh is split where it needs it: edges longer than 1/12 of a texture copy, and edges along which the height leaves the
 *    straight line between their ends. When the triangle budget runs out the edges with the largest error go first.
 *  - The height that moves the surface is nowhere steeper than the Material's Steepest slope (limitSlope; `SLOPE` as it comes): a step
 *    becomes a shoulder, a thin spike goes, and at `SLOPE` the pictures on a moved face are stretched at most about 1.8 times. The normal
 *    picture is not touched.
 *  - Next to a hard edge of the mesh the surface does not move to the side that would fold the faces over each other
 *    (holdAtEdges): a relief sinking at the edge of a box runs out flat there.
 *  - Worn edges (the Material's `edgeRound`): the hard convex edges are rounded and chipped (wornEdges), unevenly along their length.
 *  - The height is read where lib/gen-phys-maps.ts `phPlace` puts the Material's pictures (keep the two in step).
 */
import type { ImageValue, MaterialValue, ModelPart, NodeGpu } from '../types';
import type { ModelGroup, ParsedModel } from './gen-model';
import { wrapBounds } from './gen-phys-maps';

/** Triangles over all displaced parts: in the viewer (less on a phone), in an export, and in the viewer while the height changes with time or a setting is still being changed (the draft). */
export const DISPLACE_BUDGET = { view: 300_000, phone: 100_000, final: 1_500_000, moving: 40_000, movingFinal: 300_000 };
/** The height is read back at most this wide and high. */
const MAX_SIZE = 1024;
const PASSES = 10;
/** The longest edge, in texture copies. */
const MAX_EDGE = 1 / 12;
/** The range the read back can hold (Height level -0.2..0.2 plus half of Bump height 0.2). */
const SPAN = 0.3;

export interface HeightData {
  data: Float32Array;
  width: number;
  height: number;
  min: number;
  max: number;
}

export interface DisplaceSettings {
  mode: 'displace' | 'both';
  /** Texture scale, offsets and turn (radians). */
  scale: number;
  offset: [number, number];
  turn: number;
  place: 'box' | 'uv' | 'front' | 'wrap';
  /** 'piece' that lib/mesh-pieces.ts left alone reads as X. */
  grain: 'x' | 'y' | 'z' | 'piece';
  frame: 'scene' | 'object';
  /** The part's size along its own axes. */
  size: [number, number, number];
  /** The steepest the moved surface runs (rise over distance). Absent: `SLOPE`. */
  slope?: number;
  /** Radius by which hard convex edges are worn round, scene units. Absent or 0: they stay square. */
  round?: number;
}

// ---------------------------------------------------------------- no cliffs

/** The steepest the moved surface runs (rise over distance) unless the Material says else. */
export const SLOPE = 1.5;
/** The Material's Steepest slope, in degrees, as rise over distance. 56 (its default) is `SLOPE` itself. */
export const slopeOf = (degrees = 56): number => (degrees === 56 ? SLOPE : Math.tan((Math.min(85, Math.max(30, degrees)) * Math.PI) / 180));

/**
 * `h` lowered so that no two places differ by more than `slope` times their distance: h'(x) = min over y of (h(y) + slope |x - y|).
 * `dx`, `dy` = one texel in scene units. Wraps. Two-pass chamfer distance transform over 8 neighbours, repeated until the wrap settles.
 */
export function limitSlope(h: HeightData, dx: number, dy: number, slope = SLOPE): HeightData {
  const { width: w, height: ht } = h;
  const data = h.data.slice();
  const ax = slope * dx, ay = slope * dy, ad = slope * Math.hypot(dx, dy);
  for (let changed = h.max - h.min > Math.min(ax, ay); changed; ) {
    changed = false;
    for (let dir = 1; dir >= -1; dir -= 2) {
      for (let j = 0; j < ht; j++) {
        const y = dir > 0 ? j : ht - 1 - j;
        const row = y * w, up = ((y - dir + ht) % ht) * w;
        let x = dir > 0 ? 0 : w - 1;
        // the height just behind, carried along
        let left = data[row + (dir > 0 ? w - 1 : 0)];
        for (let i = 0; i < w; i++, x += dir) {
          let v = left + ax;
          let c = data[up + x] + ay;
          if (c < v) v = c;
          // the two diagonals (at the first and last column one of them is round the other side)
          c = data[up + (x === 0 ? w - 1 : x - 1)] + ad;
          if (c < v) v = c;
          c = data[up + (x === w - 1 ? 0 : x + 1)] + ad;
          if (c < v) v = c;
          const was = data[row + x];
          // (a rounding's worth is not a change: the rounds would not end)
          if (was - v > 1e-6) {
            data[row + x] = left = v;
            changed = true;
          } else left = was;
        }
      }
    }
  }
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return { data, width: w, height: ht, min, max };
}

const limited = new WeakMap<HeightData, Map<string, HeightData>>();
/** The slope limited height for a part: one texel measured on its surface (a part sized unevenly counts by its largest size). */
function shouldered(mesh: ParsedModel, h: HeightData, s: DisplaceSettings, size: [number, number, number]): HeightData {
  // the width of one copy of the pictures times the Texture scale, in scene units
  let across = s.frame === 'object' ? Math.max(...size) : 1;
  if (s.place === 'uv' && mesh.hasUVs) {
    // by UVs a copy is half a UV unit (at scale 1): how long a UV unit is on this surface, on average
    const P = mesh.positions, T = mesh.uvs, I = mesh.indices;
    let area = 0, flat = 0;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t], b = I[t + 1], c = I[t + 2];
      const ux = (P[b * 3] - P[a * 3]) * size[0], uy = (P[b * 3 + 1] - P[a * 3 + 1]) * size[1], uz = (P[b * 3 + 2] - P[a * 3 + 2]) * size[2];
      const vx = (P[c * 3] - P[a * 3]) * size[0], vy = (P[c * 3 + 1] - P[a * 3 + 1]) * size[1], vz = (P[c * 3 + 2] - P[a * 3 + 2]) * size[2];
      area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      flat += Math.abs((T[b * 2] - T[a * 2]) * (T[c * 2 + 1] - T[a * 2 + 1]) - (T[b * 2 + 1] - T[a * 2 + 1]) * (T[c * 2] - T[a * 2]));
    }
    across = flat > 1e-12 ? Math.sqrt(area / flat) / 2 : Math.max(...size);
  }
  const copy = across / Math.max(Math.abs(s.scale), 1e-6);
  const slope = s.slope ?? SLOPE;
  const key = `${copy},${slope}`;
  let by = limited.get(h);
  if (!by) limited.set(h, (by = new Map()));
  let out = by.get(key);
  if (!out) {
    if (by.size >= 4) by.clear();
    by.set(key, (out = limitSlope(h, copy / h.width, copy / h.height, slope)));
  }
  return out;
}

// ---------------------------------------------------------------- the height where the Material puts it

/** Wrapping bilinear read at picture coordinates (0,0 = top left). */
function read(h: HeightData, u: number, v: number): number {
  const w = h.width, ht = h.height, d = h.data;
  const x = (u - Math.floor(u)) * w - 0.5, y = (v - Math.floor(v)) * ht - 0.5;
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const x0 = ix < 0 ? w - 1 : ix, x1 = ix + 1 >= w ? 0 : ix + 1;
  const y0 = (iy < 0 ? ht - 1 : iy) * w, y1 = (iy + 1 >= ht ? 0 : iy + 1) * w;
  const a = d[y0 + x0] + (d[y0 + x1] - d[y0 + x0]) * fx;
  const b = d[y1 + x0] + (d[y1 + x1] - d[y1 + x0]) * fx;
  return a + (b - a) * fy;
}

/**
 * Where the Material's pictures are read on the part, as phPlace does: up to three projections (from x, y, z; by UVs only one) with
 * their weights. Positions are in the part's own frame and units.
 */
export function placement(s: DisplaceSettings, hasUVs: boolean, bounds?: readonly number[]) {
  const c = Math.cos(s.turn), sn = Math.sin(s.turn);
  const k = s.scale, ox = 0.5 + s.offset[0], oy = 0.5 + s.offset[1];
  const size = s.frame === 'object' ? [1, 1, 1] : s.size;
  // per grain, the picture's right and up on the faces seen along x, y and z
  let Ux = [0, 0, 1], Vx = [0, 1, 0], Uy = [1, 0, 0], Vy = [0, 0, -1], Uz = [1, 0, 0], Vz = [0, 1, 0];
  if (s.grain === 'y') { Ux = [0, 1, 0]; Vx = [0, 0, -1]; Uz = [0, 1, 0]; Vz = [-1, 0, 0]; }
  if (s.grain === 'z') { Uy = [0, 0, 1]; Vy = [-1, 0, 0]; }
  // picture coordinate = position . row (right for u, down for v), per projection
  const rows = new Float64Array(18);
  [[Ux, Vx], [Uy, Vy], [Uz, Vz]].forEach(([U, V], i) => {
    for (let r = 0; r < 3; r++) {
      rows[i * 6 + r] = (U[r] * c + V[r] * sn) * size[r] * k;
      rows[i * 6 + 3 + r] = -(V[r] * c - U[r] * sn) * size[r] * k;
    }
  });
  const byUv = s.place === 'uv' && hasUVs;
  // Wrapped box: as Box, with a shift and a sign for each side (phWrapFace): the rows change with the way the surface faces
  const wrap = s.place === 'wrap' && !!bounds && bounds[6] > 0;
  const add = new Float64Array(6);
  let side: (nx: number, ny: number, nz: number) => void = () => {};
  if (wrap) {
    const [a, hc, mx, mz] = [bounds[0] * size[0], bounds[1] * size[2], bounds[2] * size[0], bounds[3] * size[2]];
    const bottom = bounds[4] * size[1], top = bounds[5] * size[1];
    // (in f32 as the shaders have it, so that both take the same side of the limit)
    const copies = 4 * (a + hc) * Math.abs(k), whole = Math.floor(copies + 0.5);
    const f = Math.abs(Math.sin(2 * s.turn)) > 1e-3 || whole < 1 || Math.abs(whole / copies - 1) > 0.13 ? 1 : whole / copies;
    const face = (i: number, px: number, pz: number, qy: number, qz: number, sp: number, sq: number): void => {
      const P = [px * f, 0, pz * f], Q = [0, qy, qz];
      const turned = s.grain === 'y';
      const U = turned ? Q : P, V = turned ? P.map((v) => -v) : Q;
      const ua = turned ? sq : sp * f, va = turned ? -sp * f : sq;
      for (let r = 0; r < 3; r++) {
        rows[i * 6 + r] = (U[r] * c + V[r] * sn) * size[r] * k;
        rows[i * 6 + 3 + r] = -(V[r] * c - U[r] * sn) * size[r] * k;
      }
      add[i * 2] = (ua * c + va * sn) * k;
      add[i * 2 + 1] = -(va * c - ua * sn) * k;
    };
    side = (nx, ny, nz) => {
      if (nx >= 0) face(0, 0, 1, 1, 0, a + hc - mz, 0);
      else face(0, 0, -1, 1, 0, mz - a - hc, 0);
      if (ny >= 0) face(1, 1, 0, 0, 1, -mx, top + hc - mz);
      else face(1, 1, 0, 0, -1, -mx, bottom - hc + mz);
      if (nz <= 0) face(2, 1, 0, 1, 0, -mx, 0);
      else face(2, -1, 0, 1, 0, mx + 2 * a + 2 * hc, 0);
    };
  }
  const weight = new Float64Array(3);
  let fx = NaN, fy = NaN, fz = NaN;
  return {
    byUv,
    weight,
    rows,
    ox,
    oy,
    /** Fill `weight` for a surface facing (nx, ny, nz). */
    facing(nx: number, ny: number, nz: number): void {
      if (byUv || s.place === 'front') {
        weight[0] = byUv ? 1 : 0;
        weight[1] = 0;
        weight[2] = byUv ? 0 : 1;
        return;
      }
      if (nx === fx && ny === fy && nz === fz) return; // (most of a flat face)
      fx = nx; fy = ny; fz = nz;
      const l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
      let a = Math.abs(nx * l) + 1e-4, b = Math.abs(ny * l) + 1e-4, d = Math.abs(nz * l) + 1e-4;
      let t = a * a * a * a; a = t * t * t;
      t = b * b * b * b; b = t * t * t;
      t = d * d * d * d; d = t * t * t;
      let sum = a + b + d;
      // a face that hardly shows is not read
      if (a < 0.004 * sum) a = 0;
      if (b < 0.004 * sum) b = 0;
      if (d < 0.004 * sum) d = 0;
      sum = a + b + d;
      weight[0] = a / sum; weight[1] = b / sum; weight[2] = d / sum;
      side(nx, ny, nz);
    },
    /** What is added to u and v of each projection after the rows (changes with `facing`). */
    add,
    /** The picture coordinates of projection `i` at a position (by UVs: at the mesh's UV). */
    u: (i: number, x: number, y: number, z: number, mu: number, mv: number): number =>
      byUv ? ((mu * 2 - 1) * c + (1 - mv * 2) * sn) * k + ox : x * rows[i * 6] + y * rows[i * 6 + 1] + z * rows[i * 6 + 2] + ox + add[i * 2],
    v: (i: number, x: number, y: number, z: number, mu: number, mv: number): number =>
      byUv ? -((1 - mv * 2) * c - (mu * 2 - 1) * sn) * k + oy : x * rows[i * 6 + 3] + y * rows[i * 6 + 4] + z * rows[i * 6 + 5] + oy + add[i * 2 + 1],
  };
}

// ---------------------------------------------------------------- welding and growing

/** Pairs of integers, numbered as they come. */
class Pairs {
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
  /** The number of the pair; a new one gets the next number (`count` grew by one). */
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

type Arr = Float64Array | Float32Array | Int32Array | Uint32Array | Uint8Array;
/** The same array with room for at least `n` numbers. */
function grow<T extends Arr>(a: T, n: number): T {
  if (a.length >= n) return a;
  const out = new (a.constructor as new (n: number) => T)(Math.max(n, a.length * 2));
  out.set(a);
  return out;
}

const bits = new Float32Array(1);
const asInt = new Int32Array(bits.buffer);
/** A priority's bucket: 128 per doubling, in order (only for positive numbers). */
const bucket = (p: number): number => {
  bits[0] = p;
  return asInt[0] >> 16;
};

// ---------------------------------------------------------------- hard edges

/** Faces (or their vertex normals) turned further than this from each other make a hard edge. */
const HARD = Math.cos((30 * Math.PI) / 180);
/** How far the surface may move toward the folding side, per distance to the hard edge. */
export const EDGE_SLOPE = 0.7;

/**
 * The hard edges of a welded mesh, as triples: two points, then 1 (convex: sinking folds) or -1 (concave: raising folds).
 * `te` numbers the edge of every corner; `flip` = 1 where a triangle's winding disagrees with its normals.
 */
function hardEdges(nt: number, edges: number, tri: Int32Array, te: Int32Array, tg: Int32Array, weld: Int32Array, wp: Float64Array, vn: Float32Array, size: [number, number, number], normals?: number[]): number[] {
  const [sx, sy, sz] = size;
  const face = new Float32Array(nt * 3);
  for (let t = 0; t < nt; t++) {
    const i = weld[tri[t * 3]] * 3, j = weld[tri[t * 3 + 1]] * 3, k = weld[tri[t * 3 + 2]] * 3;
    const ux = (wp[j] - wp[i]) * sx, uy = (wp[j + 1] - wp[i + 1]) * sy, uz = (wp[j + 2] - wp[i + 2]) * sz;
    const vx = (wp[k] - wp[i]) * sx, vy = (wp[k + 1] - wp[i + 1]) * sy, vz = (wp[k + 2] - wp[i + 2]) * sz;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.sqrt(x * x + y * y + z * z);
    const f = l > 1e-20 ? (tg[t] & 1 ? -1 : 1) / l : 0; // (no area: no direction, never a hard edge)
    face[t * 3] = x * f; face[t * 3 + 1] = y * f; face[t * 3 + 2] = z * f;
  }
  const turned = (a: number, b: number) => vn[a * 3] * vn[b * 3] + vn[a * 3 + 1] * vn[b * 3 + 1] + vn[a * 3 + 2] * vn[b * 3 + 2] < HARD;
  const first = new Int32Array(edges).fill(-1);
  const out: number[] = [];
  for (let k = 0; k < nt * 3; k++) {
    const e = te[k], k0 = first[e];
    if (k0 < 0) {
      first[e] = k;
      continue;
    }
    const t = (k / 3) | 0, t0 = (k0 / 3) | 0;
    const nx = face[t0 * 3], ny = face[t0 * 3 + 1], nz = face[t0 * 3 + 2];
    const dot = nx * face[t * 3] + ny * face[t * 3 + 1] + nz * face[t * 3 + 2];
    const a = tri[k], b = tri[t * 3 + ((k + 1) % 3)], a0 = tri[k0], b0 = tri[t0 * 3 + ((k0 + 1) % 3)];
    const same = weld[a] === weld[a0];
    if (!((dot < HARD && (nx || ny || nz) && (face[t * 3] || face[t * 3 + 1] || face[t * 3 + 2])) || turned(a, same ? a0 : b0) || turned(b, same ? b0 : a0))) continue;
    // convex where the other face's third corner lies below this face
    const p = weld[a] * 3, q = weld[b] * 3, r = weld[tri[t * 3 + ((k + 2) % 3)]] * 3;
    const cx = (wp[r] - wp[p]) * sx, cy = (wp[r + 1] - wp[p + 1]) * sy, cz = (wp[r + 2] - wp[p + 2]) * sz;
    const below = nx * cx + ny * cy + nz * cz;
    const flat = 1e-3 * Math.sqrt(cx * cx + cy * cy + cz * cz);
    if (below < -flat) {
      out.push(weld[a], weld[b], 1);
      // (worn edges: the two faces' directions, one entry per edge of `out`)
      normals?.push(nx, ny, nz, face[t * 3], face[t * 3 + 1], face[t * 3 + 2]);
    }
    else if (below > flat) {
      out.push(weld[a], weld[b], -1);
      normals?.push(0, 0, 0, 0, 0, 0);
    }
  }
  return out;
}

/**
 * `height` held back near the hard edges: h >= -EDGE_SLOPE * distance to a convex one, h <= EDGE_SLOPE * distance to a concave one.
 * Only points closer than the largest move / EDGE_SLOPE can be concerned: the edges are put in a grid of that reach, and each
 * point looks in its own cell.
 * `give` (worn edges, per point): how far a point may sink at a rounded convex edge itself, so that joints notch the corner.
 */
function holdAtEdges(height: Float64Array, nw: number, wp: Float64Array, size: [number, number, number], edges: number[], give?: Float64Array): void {
  let least = 0, most = 0;
  for (let i = 0; i < nw; i++) {
    if (height[i] < least) least = height[i];
    else if (height[i] > most) most = height[i];
  }
  const reachOf = (kind: number) => (kind > 0 ? -least : most) / EDGE_SLOPE;
  const reach = Math.max(reachOf(1), reachOf(-1));
  if (!edges.length || !(reach > 1e-9)) return;
  const [sx, sy, sz] = size;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nw * 3; i++) {
    const v = wp[i] * size[i % 3];
    if (v < lo[i % 3]) lo[i % 3] = v;
    if (v > hi[i % 3]) hi[i % 3] = v;
  }
  // (at least twice the reach: then an edge within reach is at most one cell from the cell of a sample along it)
  const cell = Math.max(2 * reach, Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 64);
  const dim = [0, 1, 2].map((r) => Math.floor((hi[r] - lo[r]) / cell) + 1);
  const head = new Int32Array(dim[0] * dim[1] * dim[2]).fill(-1);
  const item: number[] = [], next: number[] = [];
  for (let e = 0; e < edges.length; e += 3) {
    if (!(reachOf(edges[e + 2]) > 1e-9)) continue;
    const a = edges[e] * 3, b = edges[e + 1] * 3;
    const ax = wp[a] * sx - lo[0], ay = wp[a + 1] * sy - lo[1], az = wp[a + 2] * sz - lo[2];
    const dx = wp[b] * sx - lo[0] - ax, dy = wp[b + 1] * sy - lo[1] - ay, dz = wp[b + 2] * sz - lo[2] - az;
    const steps = Math.ceil(Math.sqrt(dx * dx + dy * dy + dz * dz) / cell) || 1;
    for (let s = 0; s <= steps; s++) {
      const cx = Math.floor((ax + (dx * s) / steps) / cell), cy = Math.floor((ay + (dy * s) / steps) / cell), cz = Math.floor((az + (dz * s) / steps) / cell);
      for (let z = Math.max(cz - 1, 0); z <= Math.min(cz + 1, dim[2] - 1); z++) {
        for (let y = Math.max(cy - 1, 0); y <= Math.min(cy + 1, dim[1] - 1); y++) {
          for (let x = Math.max(cx - 1, 0); x <= Math.min(cx + 1, dim[0] - 1); x++) {
            const c = (z * dim[1] + y) * dim[0] + x;
            if (head[c] >= 0 && item[head[c]] === e) continue;
            item.push(e);
            next.push(head[c]);
            head[c] = item.length - 1;
          }
        }
      }
    }
  }
  for (let i = 0; i < nw; i++) {
    const h = height[i];
    if (h === 0) continue;
    const px = wp[i * 3] * sx, py = wp[i * 3 + 1] * sy, pz = wp[i * 3 + 2] * sz;
    const c = (Math.floor((pz - lo[2]) / cell) * dim[1] + Math.floor((py - lo[1]) / cell)) * dim[0] + Math.floor((px - lo[0]) / cell);
    const kind = h < 0 ? 1 : -1;
    // the nearest edge of the kind that this point moves toward, no further than matters
    let best = (h / EDGE_SLOPE) * (h / EDGE_SLOPE), near = false;
    for (let j = head[c]; j >= 0; j = next[j]) {
      const e = item[j];
      if (edges[e + 2] !== kind) continue;
      const a = edges[e] * 3, b = edges[e + 1] * 3;
      const ax = wp[a] * sx, ay = wp[a + 1] * sy, az = wp[a + 2] * sz;
      const dx = wp[b] * sx - ax, dy = wp[b + 1] * sy - ay, dz = wp[b + 2] * sz - az;
      let t = ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / (dx * dx + dy * dy + dz * dz || 1);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const x = px - ax - dx * t, y = py - ay - dy * t, z = pz - az - dz * t;
      const d = x * x + y * y + z * z;
      if (d < best) {
        best = d;
        near = true;
      }
    }
    if (!near) continue;
    const d = Math.sqrt(best);
    let allow = EDGE_SLOPE * d;
    // (less than the radius everywhere it reaches: the surface cannot pass through the other face)
    if (give && kind > 0) allow = Math.max(allow, give[i] + 0.4 * d);
    if (kind > 0 ? h < -allow : h > allow) height[i] = -kind * allow;
  }
}

// ---------------------------------------------------------------- worn edges

/** The radius along an edge is between these shares of the setting, and at most `WORN_DEEP` of it where a chip is out. */
const WORN_MIN = 0.3, WORN_MAX = 1.7, WORN_DEEP = 3;
/** Smooth noise in -1..1 by position (lattice of 1), the same every time. */
function noise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const at = (a: number, b: number, c: number): number => {
    let h = Math.imul(a, 0x27d4eb2d) ^ Math.imul(b, 0x165667b1) ^ Math.imul(c, 0x9e3779b1) ^ seed;
    h = Math.imul(h ^ (h >>> 15), 0x85ebca77);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae3d);
    return ((h ^ (h >>> 16)) >>> 0) / 2147483647.5 - 1;
  };
  const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
  return mix(
    mix(mix(at(ix, iy, iz), at(ix + 1, iy, iz), ux), mix(at(ix, iy + 1, iz), at(ix + 1, iy + 1, iz), ux), uy),
    mix(mix(at(ix, iy, iz + 1), at(ix + 1, iy, iz + 1), ux), mix(at(ix, iy + 1, iz + 1), at(ix + 1, iy + 1, iz + 1), ux), uy),
    uz,
  );
}

/** The radius of the wear at a place (scene units): slow and quick unevenness. Position only, so both faces of an edge agree. */
function wornRadius(x: number, y: number, z: number, r: number): number {
  const slow = 1 / (12 * r), quick = 1 / (3 * r);
  const k = 1 + 0.9 * noise3(x * slow, y * slow, z * slow, 11) + 0.7 * noise3(x * quick, y * quick, z * quick, 23);
  // a few deeper chips, with a fairly sharp rim
  const q = 1 / (4 * r);
  const c = Math.min(1, Math.max(0, (noise3(x * q, y * q, z * q, 41) - 0.15) / 0.4));
  return r * Math.min(WORN_DEEP, Math.min(WORN_MAX, Math.max(WORN_MIN, k)) + 1.6 * c * c * (3 - 2 * c));
}

/** The hard convex edges in a grid: `near(x, y, z, reach, visit)` calls `visit` with each edge that may be within `reach`. */
function edgeGrid(edges: number[], wp: Float64Array, size: [number, number, number], least: number) {
  const [sx, sy, sz] = size;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const convex: number[] = [];
  let length = 0;
  for (let e = 0; e < edges.length; e += 3) {
    if (edges[e + 2] < 0) continue;
    convex.push(e);
    let l = 0;
    for (let r = 0; r < 3; r++) {
      const a = wp[edges[e] * 3 + r] * size[r], b = wp[edges[e + 1] * 3 + r] * size[r];
      lo[r] = Math.min(lo[r], a, b);
      hi[r] = Math.max(hi[r], a, b);
      l += (b - a) * (b - a);
    }
    length += Math.sqrt(l);
  }
  const cell = Math.max(least, Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 64, 1e-9);
  const cells = new Map<number, number[]>();
  const key = (x: number, y: number, z: number): number => ((z + 3) * 137 + y + 3) * 137 + x + 3;
  const index = (v: number, r: number): number => Math.max(-2, Math.min(66, Math.floor((v - lo[r]) / cell)));
  // Each edge goes into the cells it passes and those around them: a point looks only in its own cell for anything within
  // three quarters of a cell (samples along an edge are half a cell apart).
  for (const e of convex) {
    const a = edges[e] * 3, b = edges[e + 1] * 3;
    const ax = wp[a] * sx, ay = wp[a + 1] * sy, az = wp[a + 2] * sz;
    const dx = wp[b] * sx - ax, dy = wp[b + 1] * sy - ay, dz = wp[b + 2] * sz - az;
    const steps = Math.ceil((2 * Math.sqrt(dx * dx + dy * dy + dz * dz)) / cell) || 1;
    for (let s = 0; s <= steps; s++) {
      const cx = index(ax + (dx * s) / steps, 0), cy = index(ay + (dy * s) / steps, 1), cz = index(az + (dz * s) / steps, 2);
      for (let k = cz - 1; k <= cz + 1; k++) {
        for (let j = cy - 1; j <= cy + 1; j++) {
          for (let i = cx - 1; i <= cx + 1; i++) {
            const list = cells.get(key(i, j, k));
            if (!list) cells.set(key(i, j, k), [e]);
            else if (list[list.length - 1] !== e) list.push(e);
          }
        }
      }
    }
  }
  const seen = new Int32Array(edges.length);
  let stamp = 0;
  return {
    length,
    any: convex.length > 0,
    near(x: number, y: number, z: number, reach: number, visit: (e: number) => void): void {
      const m = Math.max(0, reach - 0.75 * cell);
      const x1 = index(x + m, 0), y1 = index(y + m, 1), z1 = index(z + m, 2);
      stamp++;
      for (let k = index(z - m, 2); k <= z1; k++) {
        for (let j = index(y - m, 1); j <= y1; j++) {
          for (let i = index(x - m, 0); i <= x1; i++) {
            const list = cells.get(key(i, j, k));
            if (!list) continue;
            for (const e of list) {
              if (seen[e] === stamp) continue;
              seen[e] = stamp;
              visit(e);
            }
          }
        }
      }
    },
  };
}
type EdgeGrid = ReturnType<typeof edgeGrid>;

/** Squared distance from a point to edge `e` (scene units). */
function toEdge(x: number, y: number, z: number, e: number, edges: number[], wp: Float64Array, size: [number, number, number]): number {
  const a = edges[e] * 3, b = edges[e + 1] * 3;
  const ax = wp[a] * size[0], ay = wp[a + 1] * size[1], az = wp[a + 2] * size[2];
  const dx = wp[b] * size[0] - ax, dy = wp[b + 1] * size[1] - ay, dz = wp[b + 2] * size[2] - az;
  let t = ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz || 1);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const px = x - ax - dx * t, py = y - ay - dy * t, pz = z - az - dz * t;
  return px * px + py * py + pz * pz;
}

/**
 * The wear at every point near a hard convex edge: `cut` = how the point of the flat shape moves (scene units), `dir` = the way the
 * worn surface faces there, where the relief then moves it (all 0: the point is not in the worn zone).
 * The round: the faces near the point are set back by the radius, and the point goes to that radius from the closest place inside
 * them (two faces make a rounded edge, three a rounded corner; a point on one face alone stays where it was). On top of it: deeper
 * chips here and there, a broken surface, and more taken off where the relief is low (joints notch the outline).
 */
function wornEdges(nw: number, wp: Float64Array, size: [number, number, number], edges: number[], normals: number[], grid: EdgeGrid, round: number, height: Float64Array, low: number, high: number) {
  const cut = new Float64Array(nw * 3), dir = new Float64Array(nw * 3);
  // how far a point may sink at the rounded edge itself (holdAtEdges): under the radius there, so the faces cannot cross
  const give = new Float64Array(nw);
  const reach = 1.6 * WORN_DEEP * round;
  // the face directions near a point (those turned less than 25 degrees count as one: the nearest)
  const MAX = 6;
  const n = new Float64Array(MAX * 3), o = new Float64Array(MAX), far = new Float64Array(MAX), dyk = new Float64Array(MAX * 3);
  let count = 0, px = 0, py = 0, pz = 0, r = 0;
  const visit = (e: number): void => {
    const d = toEdge(px, py, pz, e, edges, wp, size);
    if (d > reach * reach) return;
    const a = edges[e] * 3, k = (e / 3) * 6;
    for (let side = 0; side < 2; side++) {
      const x = normals[k + side * 3], y = normals[k + side * 3 + 1], z = normals[k + side * 3 + 2];
      const at = wp[a] * size[0] * x + wp[a + 1] * size[1] * y + wp[a + 2] * size[2] * z;
      // (a place in front of this face belongs to something else)
      if (at - (px * x + py * y + pz * z) < -0.2 * r) return;
    }
    for (let side = 0; side < 2; side++) {
      const x = normals[k + side * 3], y = normals[k + side * 3 + 1], z = normals[k + side * 3 + 2];
      let i = 0;
      while (i < count && n[i * 3] * x + n[i * 3 + 1] * y + n[i * 3 + 2] * z < 0.9) i++;
      if (i === count) {
        if (count === MAX) continue;
        count++;
        far[i] = Infinity;
      }
      if (d >= far[i]) continue;
      far[i] = d;
      n[i * 3] = x; n[i * 3 + 1] = y; n[i * 3 + 2] = z;
      o[i] = wp[a] * size[0] * x + wp[a + 1] * size[1] * y + wp[a + 2] * size[2] * z;
    }
  };
  /** The closest place (x, y, z) inside all faces set back by `by` (Dykstra: exact in one round for square edges). */
  let x = 0, y = 0, z = 0;
  const setBack = (by: number): void => {
    x = px; y = py; z = pz;
    dyk.fill(0);
    for (let turn = 0; turn < 24; turn++) {
      let moved = 0;
      for (let f = 0; f < count; f++) {
        const nx = n[f * 3], ny = n[f * 3 + 1], nz = n[f * 3 + 2];
        const tx = x + dyk[f * 3], ty = y + dyk[f * 3 + 1], tz = z + dyk[f * 3 + 2];
        const over = Math.max(0, tx * nx + ty * ny + tz * nz - (o[f] - by));
        const qx = tx - nx * over, qy = ty - ny * over, qz = tz - nz * over;
        dyk[f * 3] = tx - qx; dyk[f * 3 + 1] = ty - qy; dyk[f * 3 + 2] = tz - qz;
        moved += Math.abs(qx - x) + Math.abs(qy - y) + Math.abs(qz - z);
        x = qx; y = qy; z = qz;
      }
      if (moved < 1e-6 * by) break;
    }
  };
  for (let i = 0; i < nw; i++) {
    px = wp[i * 3] * size[0]; py = wp[i * 3 + 1] * size[1]; pz = wp[i * 3 + 2] * size[2];
    count = 0;
    r = round;
    grid.near(px, py, pz, reach, visit);
    if (count < 2) continue;
    // Where along the edge the point is: set back further than any radius, the whole cross section of an edge meets in one point,
    // so the unevenness read there is the same all the way across (no folds).
    setBack(WORN_DEEP * round);
    // broken, not turned on a lathe; and joints are worn further in (both as a wider round, which leaves no crease of its own)
    const b = 1 / (1.5 * round), c = 1 / (3 * round);
    const rough = 0.35 * noise3(px * b, py * b, pz * b, 57) + 0.4 * noise3(px * c, py * c, pz * c, 61);
    const sunk = high - low > 1e-9 ? (high - height[i]) / (high - low) : 0;
    r = Math.min(WORN_DEEP * round, wornRadius(x, y, z, round) * (1 + rough + 0.45 * sunk));
    give[i] = Math.min(0.3 * r, 0.6 * round);
    setBack(r);
    let ux = px - x, uy = py - y, uz = pz - z;
    const l = Math.sqrt(ux * ux + uy * uy + uz * uz);
    const taken = l - r;
    if (!(taken > 1e-6 * r)) continue;
    ux /= l; uy /= l; uz /= l;
    cut[i * 3] = -ux * taken; cut[i * 3 + 1] = -uy * taken; cut[i * 3 + 2] = -uz * taken;
    dir[i * 3] = ux; dir[i * 3 + 1] = uy; dir[i * 3 + 2] = uz;
  }
  return { cut, dir, give };
}

// ---------------------------------------------------------------- the displaced mesh

export interface DisplaceOptions {
  budget: number;
  /** Splitting stops where the height is within this fraction of its range of a straight line. */
  tolerance: number;
}

/** A moved face turned more than this from its neighbour is a hard edge in the shading (Displacement). */
const CREASE = Math.cos((50 * Math.PI) / 180);

/** How far (as a length added to a unit normal) worn edges' chips may lean the shading from the round: about 25 degrees. */
const LEAN = 0.45;

/** `mesh` split and moved by the height (a new mesh; `mesh` is not touched). */
export function displaceMesh(mesh: ParsedModel, relief: HeightData, s: DisplaceSettings, opts: DisplaceOptions): ParsedModel {
  const budget = Math.floor(opts.budget);
  const size = s.size.map((v) => Math.max(v, 1e-9)) as [number, number, number];
  const h = shouldered(mesh, relief, s, size);
  const [sx, sy, sz] = size;
  const at = placement({ ...s, size }, mesh.hasUVs, wrapBounds(mesh));
  const { byUv, rows, ox, oy, add } = at;
  const w = at.weight;
  /** The moved distance at a point. */
  const sample = (x: number, y: number, z: number, nx: number, ny: number, nz: number, mu: number, mv: number): number => {
    at.facing(nx, ny, nz);
    let v = 0;
    for (let i = 0; i < 3; i++) if (w[i] > 0) v += w[i] * read(h, at.u(i, x, y, z, mu, mv), at.v(i, x, y, z, mu, mv));
    return v;
  };
  // edges are measured in the units the pictures are placed in
  const [mx, my, mz] = s.frame === 'object' ? [1, 1, 1] : size;
  const texels = Math.max(h.width, h.height);
  const tol = Math.max((h.max - h.min) * opts.tolerance, 1e-7);
  const rough = h.max - h.min > 1e-6;

  // ---- vertices (own normals, UVs, colours) over welded points (positions)
  const V0 = mesh.vertexCount;
  const P = mesh.positions;
  const { min, max } = mesh.bounds;
  const cell = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 1e-9) * 1e-5;
  let nv = V0, nw = 0;
  // (room for what the budget usually makes, so that the arrays are seldom copied to grow)
  const most = V0 + Math.ceil(budget * 0.9) + 16;
  let weld = new Int32Array(most);
  let vn = new Float32Array(most * 3);
  let vt = new Float32Array(most * 2);
  let vc = new Uint8Array(most * 4);
  let wp = new Float64Array(most * 3);
  vn.set(mesh.normals.subarray(0, V0 * 3));
  vt.set(mesh.uvs.subarray(0, V0 * 2));
  vc.set(mesh.colors.subarray(0, V0 * 4));
  {
    const xy = new Pairs(V0), xyz = new Pairs(V0);
    for (let v = 0; v < V0; v++) {
      // (the odd shift keeps common values such as 0 away from a cell's border)
      const qx = Math.floor((P[v * 3] - min[0]) / cell + 0.37);
      const qy = Math.floor((P[v * 3 + 1] - min[1]) / cell + 0.37);
      const qz = Math.floor((P[v * 3 + 2] - min[2]) / cell + 0.37);
      const id = xyz.of(xy.of(qx, qy), qz);
      if (id === nw) {
        wp[nw * 3] = P[v * 3];
        wp[nw * 3 + 1] = P[v * 3 + 1];
        wp[nw * 3 + 2] = P[v * 3 + 2];
        nw++;
      }
      weld[v] = id;
    }
  }

  // ---- triangles (split in place: a triangle keeps its slot, the others are added): corners, edges (edge k = corners k, k + 1),
  // material group times two plus 1 where the winding disagrees with the normals, split piece
  const t0 = mesh.indices.length / 3;
  const cap = Math.max(t0, budget) + 4;
  const tri = new Int32Array(cap * 3), te = new Int32Array(cap * 3), tg = new Int32Array(cap), tp = new Int32Array(cap);
  let nt = 0;
  {
    const group = new Int32Array(t0);
    mesh.groups.forEach((g, i) => group.fill(i, Math.floor(g.start / 3), Math.floor((g.start + g.count) / 3)));
    for (let t = 0; t < t0; t++) {
      const a = mesh.indices[t * 3], b = mesh.indices[t * 3 + 1], c = mesh.indices[t * 3 + 2];
      // (triangles with two corners in one point, as at a sphere's pole, have no surface)
      if (weld[a] === weld[b] || weld[b] === weld[c] || weld[c] === weld[a]) continue;
      tri[nt * 3] = a; tri[nt * 3 + 1] = b; tri[nt * 3 + 2] = c;
      const i = weld[a] * 3, j = weld[b] * 3, k = weld[c] * 3;
      const ux = wp[j] - wp[i], uy = wp[j + 1] - wp[i + 1], uz = wp[j + 2] - wp[i + 2];
      const vx = wp[k] - wp[i], vy = wp[k + 1] - wp[i + 1], vz = wp[k + 2] - wp[i + 2];
      const x = (uy * vz - uz * vy) / sx, y = (uz * vx - ux * vz) / sy, z = (ux * vy - uy * vx) / sz;
      let facing = 0;
      for (const v of [a, b, c]) facing += x * vn[v * 3] + y * vn[v * 3 + 1] + z * vn[v * 3 + 2];
      tg[nt] = group[t] * 2 + (facing < 0 ? 1 : 0);
      tp[nt] = mesh.split ? mesh.split.triPart[t] : 0;
      nt++;
    }
  }

  // ---- edges between welded points: ends, squared length, how much it wants splitting (-1 = not looked at, 0 = not at all), and once
  // split its halves, its new point and the new vertex of up to two vertex pairs (a seam has two)
  let ne = 0;
  let room = Math.max(nt, budget) * 3 + 64;
  let ea = new Int32Array(room), eb = new Int32Array(room), elen = new Float32Array(room), epri = new Float32Array(room), mark = new Uint8Array(room);
  let half0 = new Int32Array(room), mid = new Int32Array(room), pair = new Int32Array(room * 6);
  const edgeRoom = (n: number): void => {
    if (n <= room) return;
    room = Math.max(n, room * 2);
    ea = grow(ea, room); eb = grow(eb, room); elen = grow(elen, room); epri = grow(epri, room); mark = grow(mark, room);
    half0 = grow(half0, room); mid = grow(mid, room); pair = grow(pair, room * 6);
  };
  const edge = (a: number, b: number): number => {
    const dx = (wp[b * 3] - wp[a * 3]) * sx, dy = (wp[b * 3 + 1] - wp[a * 3 + 1]) * sy, dz = (wp[b * 3 + 2] - wp[a * 3 + 2]) * sz;
    ea[ne] = a; eb[ne] = b;
    elen[ne] = dx * dx + dy * dy + dz * dz;
    epri[ne] = -1;
    mark[ne] = 0;
    return ne++;
  };
  {
    const seen = new Pairs(nt * 3);
    for (let k = 0; k < nt * 3; k++) {
      const a = weld[tri[k]], b = weld[tri[k % 3 === 2 ? k - 2 : k + 1]];
      const lo = a < b ? a : b, hi = a < b ? b : a;
      const e = seen.of(lo, hi);
      if (e === ne) edge(lo, hi);
      te[k] = e;
    }
  }
  // (found on the mesh as it came: splitting adds no edge between turned faces)
  const round = Math.min(s.round ?? 0, 0.2 * Math.min(...[0, 1, 2].map((r) => (max[r] - min[r]) * size[r])));
  const worn = round > 1e-5;
  const faces: number[] = [];
  const hard = hardEdges(nt, ne, tri, te, tg, weld, wp, vn, size, worn ? faces : undefined);
  // worn edges: the zone beside them is split to about a third of the radius (longer where the budget could not hold that)
  const grid = worn ? edgeGrid(hard, wp, size, 6.5 * round) : null;
  const fine = grid?.any ? Math.max(round / 2.5, Math.sqrt((grid.length * 4 * round) / (0.2 * Math.max(budget, 1)))) : 0;
  const inZone = (a: number, b: number): number => {
    const wa = weld[a] * 3, wb = weld[b] * 3;
    const l = Math.sqrt(((wp[wb] - wp[wa]) * sx) ** 2 + ((wp[wb + 1] - wp[wa + 1]) * sy) ** 2 + ((wp[wb + 2] - wp[wa + 2]) * sz) ** 2);
    if (l <= fine) return 0;
    const x = ((wp[wa] + wp[wb]) / 2) * sx, y = ((wp[wa + 1] + wp[wb + 1]) / 2) * sy, z = ((wp[wa + 2] + wp[wb + 2]) / 2) * sz;
    const reach = 1.8 * round + l / 2;
    let near = false;
    grid!.near(x, y, z, reach, (e) => {
      if (!near && toEdge(x, y, z, e, hard, wp, size) < reach * reach) near = true;
    });
    return near ? 8 * l * s.scale : 0;
  };

  // the height along one edge
  const line = new Float64Array(34);
  /** How much the edge between vertices a and b wants to be split for the relief; 0 = not at all. */
  const forHeight = (a: number, b: number): number => {
    const wa = weld[a] * 3, wb = weld[b] * 3;
    const ax = wp[wa], ay = wp[wa + 1], az = wp[wa + 2];
    const dx = wp[wb] - ax, dy = wp[wb + 1] - ay, dz = wp[wb + 2] - az;
    const au = vt[a * 2], av = vt[a * 2 + 1], du = vt[b * 2] - au, dv = vt[b * 2 + 1] - av;
    const copies = (byUv ? Math.sqrt(du * du + dv * dv) * 2 : Math.sqrt(dx * mx * dx * mx + dy * my * dy * my + dz * mz * dz * mz)) * s.scale;
    if (copies > MAX_EDGE) return 1e6 * copies;
    if (!rough || copies * texels <= 1) return 0;
    const n = Math.min(32, Math.ceil(copies * texels));
    // (the pictures are read as they lie on a face turned like the middle of the edge: each projection is then a straight line)
    at.facing(vn[a * 3] + vn[b * 3], vn[a * 3 + 1] + vn[b * 3 + 1], vn[a * 3 + 2] + vn[b * 3 + 2]);
    let dev = 0;
    const one = w[0] === 1 ? 0 : w[1] === 1 ? 1 : w[2] === 1 ? 2 : -1;
    for (let p = 0, first = true; p < 3; p++) {
      const k = w[p];
      if (!(k > 0)) continue;
      let u0: number, v0: number, u1: number, v1: number;
      if (byUv) {
        u0 = at.u(p, ax, ay, az, au, av); v0 = at.v(p, ax, ay, az, au, av);
        u1 = at.u(p, ax, ay, az, au + du, av + dv); v1 = at.v(p, ax, ay, az, au + du, av + dv);
      } else {
        const r = p * 6;
        u0 = ax * rows[r] + ay * rows[r + 1] + az * rows[r + 2] + ox + add[p * 2]; v0 = ax * rows[r + 3] + ay * rows[r + 4] + az * rows[r + 5] + oy + add[p * 2 + 1];
        u1 = u0 + dx * rows[r] + dy * rows[r + 1] + dz * rows[r + 2]; v1 = v0 + dx * rows[r + 3] + dy * rows[r + 4] + dz * rows[r + 5];
      }
      const su = (u1 - u0) / (n + 1), sv = (v1 - v0) / (n + 1);
      if (p === one) {
        // the usual case: one projection, and a clear step need not be measured to the end
        const h0 = read(h, u0, v0), step = (read(h, u1, v1) - h0) / (n + 1);
        for (let i = 1; i <= n && dev < 4 * tol; i++) {
          const off = Math.abs(read(h, u0 + su * i, v0 + sv * i) - h0 - step * i);
          if (off > dev) dev = off;
        }
      } else {
        if (first) line.fill(0, 0, n + 2);
        first = false;
        for (let i = 0; i < n + 2; i++) line[i] += k * read(h, u0 + su * i, v0 + sv * i);
      }
    }
    if (one < 0) {
      const h0 = line[0], step = (line[n + 1] - h0) / (n + 1);
      for (let i = 1; i <= n; i++) {
        const off = Math.abs(line[i] - h0 - step * i);
        if (off > dev) dev = off;
      }
    }
    return dev > tol ? Math.min(4, dev / tol) * copies : 0;
  };

  /** The same, worn edges included. */
  const priority = fine ? (a: number, b: number): number => Math.max(forHeight(a, b), inZone(a, b)) : forHeight;

  // one triangle written over the one being split, or added at the end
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

  // ---- split
  const hist = new Uint32Array(1 << 15);
  /** Mark the longest edge of every triangle that has a marked one; returns the triangle count after the split. */
  const close = (): number => {
    let total = nt;
    // forwards and backwards in turn: a chain of longest edges is followed in few sweeps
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
        if (!mark[l]) { mark[l] = 1; again = true; }
      }
    }
    return total;
  };
  for (let pass = 0; pass < PASSES && nt < budget; pass++) {
    for (let k = 0; k < nt * 3; k++) {
      const e = te[k];
      if (epri[e] < 0) epri[e] = priority(tri[k], tri[k % 3 === 2 ? k - 2 : k + 1]);
    }
    let marked = 0;
    for (let e = 0; e < ne; e++) {
      mark[e] = epri[e] > 0 ? 1 : 0;
      marked += mark[e];
    }
    if (!marked) break;
    let total = close();
    // once the budget decides, this is the last pass (what a further one could add is very little, and dear to find)
    const last = total > budget;
    if (last) {
      // not all of them fit: the largest errors first
      hist.fill(0);
      for (let e = 0; e < ne; e++) if (epri[e] > 0) hist[bucket(epri[e])]++;
      let want = Math.floor((budget - nt) / 2);
      while (want > 0 && total > budget) {
        // (an edge adds about two triangles; marking the longest ones too can add more, then fewer are taken)
        let left = want, cut = hist.length - 1;
        while (cut > 0 && left >= hist[cut]) left -= hist[cut--];
        for (let e = 0; e < ne; e++) {
          const b = epri[e] > 0 ? bucket(epri[e]) : -1;
          mark[e] = b > cut ? 1 : b === cut && left > 0 ? (left--, 1) : 0;
        }
        total = close();
        want = Math.floor(want * 0.7);
      }
      if (total > budget || total === nt) break;
    }

    // the new points and the two halves of every marked edge
    const before = ne;
    let splits = 0;
    for (let e = 0; e < before; e++) splits += mark[e];
    // (two halves each, and at most three edges inside each triangle that is added)
    edgeRoom(ne + splits * 2 + (total - nt) * 3);
    wp = grow(wp, (nw + splits) * 3);
    weld = grow(weld, nv + splits * 2);
    vn = grow(vn, (nv + splits * 2) * 3);
    vt = grow(vt, (nv + splits * 2) * 2);
    vc = grow(vc, (nv + splits * 2) * 4);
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
      const lo = a < b ? a : b, hi = a < b ? b : a;
      let o = e * 6;
      if (pair[o] === lo && pair[o + 1] === hi) return pair[o + 2];
      if (pair[o] >= 0) {
        o += 3;
        if (pair[o] === lo && pair[o + 1] === hi) return pair[o + 2];
      }
      // (only a surface of more than two faces on one edge has a third pair, and grows these)
      weld = grow(weld, nv + 1); vn = grow(vn, nv * 3 + 3); vt = grow(vt, nv * 2 + 2); vc = grow(vc, nv * 4 + 4);
      const v = nv++;
      weld[v] = mid[e];
      let x = vn[lo * 3] + vn[hi * 3], y = vn[lo * 3 + 1] + vn[hi * 3 + 1], z = vn[lo * 3 + 2] + vn[hi * 3 + 2];
      const l = Math.sqrt(x * x + y * y + z * z);
      if (l > 1e-9) { x /= l; y /= l; z /= l; } else { x = vn[lo * 3]; y = vn[lo * 3 + 1]; z = vn[lo * 3 + 2]; }
      vn[v * 3] = x; vn[v * 3 + 1] = y; vn[v * 3 + 2] = z;
      vt[v * 2] = (vt[lo * 2] + vt[hi * 2]) / 2;
      vt[v * 2 + 1] = (vt[lo * 2 + 1] + vt[hi * 2 + 1]) / 2;
      for (let r = 0; r < 4; r++) vc[v * 4 + r] = (vc[lo * 4 + r] + vc[hi * 4 + r] + 1) >> 1;
      pair[o] = lo; pair[o + 1] = hi; pair[o + 2] = v;
      return v;
    };
    /** The half of split edge e that touches vertex v. */
    const side = (e: number, v: number): number => (weld[v] === ea[e] ? half0[e] : half0[e] + 1);

    const old = nt;
    for (let t = 0; t < old; t++) {
      const o = t * 3;
      const m0 = te[o] < before && mark[te[o]] ? 1 : 0, m1 = te[o + 1] < before && mark[te[o + 1]] ? 1 : 0, m2 = te[o + 2] < before && mark[te[o + 2]] ? 1 : 0;
      const count = m0 + m1 + m2;
      if (!count) continue;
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
        out(a, ab, c, side(e0, a), i, e2);
        out(ab, b, c, side(e0, b), e1, i);
      } else if (count === 2) {
        const bc = halve(b, c, e1);
        const i = edge(weld[ab], weld[bc]);
        out(ab, b, bc, side(e0, b), side(e1, b), i);
        // the four-cornered rest, cut along its shorter diagonal
        if (d(a, bc) <= d(ab, c)) {
          const j = edge(weld[a], weld[bc]);
          out(a, ab, bc, side(e0, a), i, j);
          out(a, bc, c, j, side(e1, c), e2);
        } else {
          const j = edge(weld[ab], weld[c]);
          out(a, ab, c, side(e0, a), j, e2);
          out(ab, bc, c, i, side(e1, c), j);
        }
      } else {
        const bc = halve(b, c, e1), ca = halve(c, a, e2);
        const i = edge(weld[ab], weld[ca]), j = edge(weld[ab], weld[bc]), k = edge(weld[ca], weld[bc]);
        out(a, ab, ca, side(e0, a), i, side(e2, a));
        out(ab, b, bc, side(e0, b), side(e1, b), j);
        out(ca, bc, c, k, side(e1, c), side(e2, c));
        out(ab, bc, ca, j, k, i);
      }
    }
    if (last) break;
  }

  /** Worn edges: the shading turns smoothly over them, as the worn shape without its relief faces (both faces of an edge alike). */
  const wornNormals = (cut: Float64Array, dir: Float64Array): void => {
    const at = new Float64Array(nw * 3);
    for (let i = 0; i < nw * 3; i++) at[i] = wp[i] + cut[i] / size[i % 3];
    const sum = new Float64Array(nw * 3);
    for (let t = 0; t < nt; t++) {
      const i = weld[tri[t * 3]] * 3, j = weld[tri[t * 3 + 1]] * 3, k = weld[tri[t * 3 + 2]] * 3;
      const ux = at[j] - at[i], uy = at[j + 1] - at[i + 1], uz = at[j + 2] - at[i + 2];
      const vx = at[k] - at[i], vy = at[k + 1] - at[i + 1], vz = at[k + 2] - at[i + 2];
      const sign = tg[t] & 1 ? -1 : 1;
      const x = sign * (uy * vz - uz * vy), y = sign * (uz * vx - ux * vz), z = sign * (ux * vy - uy * vx);
      for (const p of [i, j, k]) { sum[p] += x; sum[p + 1] += y; sum[p + 2] += z; }
    }
    for (let v = 0; v < nv; v++) {
      const p = weld[v] * 3;
      const moved = Math.abs(cut[p]) + Math.abs(cut[p + 1]) + Math.abs(cut[p + 2]);
      const l = Math.hypot(sum[p], sum[p + 1], sum[p + 2]);
      if (!(moved > 0) || !(l > 1e-20)) continue;
      // the way the round faces there (no part along the edge), leant toward the broken shape by no more than 25 degrees: a
      // normal turned further would have the pictures read from another side, and chips would show foreign spots
      const fx = dir[p] * sx, fy = dir[p + 1] * sy, fz = dir[p + 2] * sz;
      const f = 1 / (Math.hypot(fx, fy, fz) || 1);
      let ax = sum[p] / l - fx * f, ay = sum[p + 1] / l - fy * f, az = sum[p + 2] / l - fz * f;
      const lean = Math.min(1, LEAN / (Math.hypot(ax, ay, az) || 1));
      let x = fx * f + ax * lean, y = fy * f + ay * lean, z = fz * f + az * lean;
      const m = Math.hypot(x, y, z) || 1;
      x /= m; y /= m; z /= m;
      vn[v * 3] = x; vn[v * 3 + 1] = y; vn[v * 3 + 2] = z;
    }
  };

  // ---- which way each point moves: the normals there, each by the angle its face takes
  const sum = new Float64Array(nw * 3), angle = new Float64Array(nw);
  for (let t = 0; t < nt; t++) {
    for (let c = 0; c < 3; c++) {
      const v = tri[t * 3 + c];
      const p = weld[v] * 3, q = weld[tri[t * 3 + ((c + 1) % 3)]] * 3, r = weld[tri[t * 3 + ((c + 2) % 3)]] * 3;
      const ux = (wp[q] - wp[p]) * sx, uy = (wp[q + 1] - wp[p + 1]) * sy, uz = (wp[q + 2] - wp[p + 2]) * sz;
      const wx = (wp[r] - wp[p]) * sx, wy = (wp[r + 1] - wp[p + 1]) * sy, wz = (wp[r + 2] - wp[p + 2]) * sz;
      const cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx;
      const a = Math.atan2(Math.sqrt(cx * cx + cy * cy + cz * cz), ux * wx + uy * wy + uz * wz);
      const n = weld[v];
      sum[n * 3] += vn[v * 3] * a; sum[n * 3 + 1] += vn[v * 3 + 1] * a; sum[n * 3 + 2] += vn[v * 3 + 2] * a;
      angle[n] += a;
    }
  }
  // the height of each point (by UVs: the average over its vertices, which a seam gives different UVs)
  const height = new Float64Array(nw);
  if (byUv) {
    const n = new Uint32Array(nw);
    for (let v = 0; v < nv; v++) {
      height[weld[v]] += sample(0, 0, 0, 0, 0, 0, vt[v * 2], vt[v * 2 + 1]);
      n[weld[v]]++;
    }
    for (let i = 0; i < nw; i++) height[i] /= n[i] || 1;
  } else {
    for (let i = 0; i < nw; i++) height[i] = sample(wp[i * 3], wp[i * 3 + 1], wp[i * 3 + 2], sum[i * 3], sum[i * 3 + 1], sum[i * 3 + 2], 0, 0);
  }
  let wear: ReturnType<typeof wornEdges> | null = null;
  if (grid?.any) {
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < nw; i++) {
      if (height[i] < low) low = height[i];
      if (height[i] > high) high = height[i];
    }
    wear = wornEdges(nw, wp, size, hard, faces, grid, round, height, low, high);
    holdAtEdges(height, nw, wp, size, hard, wear.give);
    wornNormals(wear.cut, wear.dir);
  } else holdAtEdges(height, nw, wp, size, hard);
  // a plate thinner than its relief (the Plane): its underside follows the top instead of going the other way and through it
  const reach = Math.max(Math.abs(h.min), Math.abs(h.max));
  const plate = [0, 1, 2].map((r) => (max[r] - min[r]) * size[r] < 2 * reach);
  const moved = new Float64Array(nw * 3);
  const lo: [number, number, number] = [Infinity, Infinity, Infinity], hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nw; i++) {
    const x = sum[i * 3], y = sum[i * 3 + 1], z = sum[i * 3 + 2];
    const l = Math.sqrt(x * x + y * y + z * z);
    // (angle / l is 1 on a smooth surface and more at a hard edge: the point where the two moved faces meet)
    const f = l > 1e-9 ? (height[i] * Math.min(2, angle[i] / l)) / l : 0;
    const inWear = !!wear && (wear.dir[i * 3] !== 0 || wear.dir[i * 3 + 1] !== 0 || wear.dir[i * 3 + 2] !== 0);
    for (let r = 0; r < 3; r++) {
      let d = r === 0 ? x : r === 1 ? y : z;
      if (plate[r]) d = Math.abs(d);
      // (on a worn edge the relief moves along the rounded surface's own direction)
      const p = wp[i * 3 + r] + (inWear ? (wear!.cut[i * 3 + r] + height[i] * wear!.dir[i * 3 + r]) / size[r] : (d * f) / size[r]);
      moved[i * 3 + r] = p;
      if (angle[i] > 0) {
        if (p < lo[r]) lo[r] = p;
        if (p > hi[r]) hi[r] = p;
      }
    }
  }

  // shading normals. Both: the shape's own (the normal picture does the rest). Displacement: those of the moved surface, smooth
  // between faces that had the same normal before and are not turned far from each other now (a step keeps a crisp edge)
  let source: Int32Array | null = null; // the vertex each output vertex is a copy of (null = itself)
  let normals: Float32Array;
  let count = nv;
  const corner = tri.slice(0, nt * 3);
  if (s.mode === 'displace') {
    // the clusters of faces at each point (a list per point): first face's direction, the vertex normal before, sum of faces
    const corners = nt * 3;
    const head = new Int32Array(nw).fill(-1);
    const next = new Int32Array(corners), first = new Float32Array(corners * 3), was = new Int32Array(corners), acc = new Float64Array(corners * 3);
    const own = new Int32Array(corners);
    let nc = 0;
    for (let t = 0; t < nt; t++) {
      const i = weld[tri[t * 3]] * 3, j = weld[tri[t * 3 + 1]] * 3, k = weld[tri[t * 3 + 2]] * 3;
      const ux = (moved[j] - moved[i]) * sx, uy = (moved[j + 1] - moved[i + 1]) * sy, uz = (moved[j + 2] - moved[i + 2]) * sz;
      const wx = (moved[k] - moved[i]) * sx, wy = (moved[k + 1] - moved[i + 1]) * sy, wz = (moved[k + 2] - moved[i + 2]) * sz;
      const sign = tg[t] & 1 ? -1 : 1;
      const x = sign * (uy * wz - uz * wy), y = sign * (uz * wx - ux * wz), z = sign * (ux * wy - uy * wx);
      const l = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
      const dx = x * l, dy = y * l, dz = z * l;
      for (let q = 0; q < 3; q++) {
        const v = tri[t * 3 + q];
        const n = weld[v];
        let c = head[n];
        while (c >= 0) {
          const u = was[c] * 3;
          if (first[c * 3] * dx + first[c * 3 + 1] * dy + first[c * 3 + 2] * dz >= CREASE && vn[u] * vn[v * 3] + vn[u + 1] * vn[v * 3 + 1] + vn[u + 2] * vn[v * 3 + 2] > 0.999) break;
          c = next[c];
        }
        if (c < 0) {
          c = nc++;
          next[c] = head[n];
          head[n] = c;
          was[c] = v;
          first[c * 3] = dx; first[c * 3 + 1] = dy; first[c * 3 + 2] = dz;
        }
        acc[c * 3] += x; acc[c * 3 + 1] += y; acc[c * 3 + 2] += z;
        own[t * 3 + q] = c;
      }
    }
    // one output vertex per vertex and cluster (the first cluster keeps the vertex itself; the others are listed per vertex)
    const taken = new Int32Array(nv).fill(-1), more = new Int32Array(nv).fill(-1);
    const after = new Int32Array(corners), cluster = new Int32Array(corners);
    source = new Int32Array(nv + corners);
    for (let v = 0; v < nv; v++) source[v] = v;
    for (let k = 0; k < corners; k++) {
      const v = tri[k], c = own[k];
      if (taken[v] < 0) taken[v] = c;
      if (taken[v] === c) continue;
      let e = more[v];
      while (e >= 0 && cluster[e - nv] !== c) e = after[e - nv];
      if (e < 0) {
        e = count++;
        cluster[e - nv] = c;
        after[e - nv] = more[v];
        more[v] = e;
        source[e] = v;
      }
      corner[k] = e;
    }
    normals = new Float32Array(count * 3);
    for (let v = 0; v < nv; v++) for (let r = 0; r < 3; r++) normals[v * 3 + r] = vn[v * 3 + r];
    for (let k = 0; k < corners; k++) {
      const c = own[k] * 3, v = corner[k] * 3;
      const x = acc[c], y = acc[c + 1], z = acc[c + 2];
      const l = Math.sqrt(x * x + y * y + z * z);
      if (l > 1e-20) { normals[v] = x / l; normals[v + 1] = y / l; normals[v + 2] = z / l; }
    }
  } else {
    normals = vn.slice(0, nv * 3);
  }

  const positions = new Float32Array(count * 3), uvs = new Float32Array(count * 2), colors = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    const v = source ? source[i] : i;
    const p = weld[v] * 3;
    positions[i * 3] = moved[p]; positions[i * 3 + 1] = moved[p + 1]; positions[i * 3 + 2] = moved[p + 2];
    uvs[i * 2] = vt[v * 2]; uvs[i * 2 + 1] = vt[v * 2 + 1];
    for (let r = 0; r < 4; r++) colors[i * 4 + r] = vc[v * 4 + r];
  }

  // the triangles back in the order of their material groups, one run each
  const start = new Int32Array(mesh.groups.length + 1);
  for (let t = 0; t < nt; t++) start[(tg[t] >> 1) + 1]++;
  for (let i = 1; i < start.length; i++) start[i] += start[i - 1];
  const groups: ModelGroup[] = mesh.groups.map((g, i) => ({ start: start[i] * 3, count: (start[i + 1] - start[i]) * 3, material: g.material })).filter((g) => g.count > 0);
  const indices = new Uint32Array(nt * 3);
  const piece = mesh.split ? new Uint32Array(nt) : null;
  for (let t = 0; t < nt; t++) {
    const to = mesh.groups.length ? start[tg[t] >> 1]++ : t;
    indices[to * 3] = corner[t * 3]; indices[to * 3 + 1] = corner[t * 3 + 1]; indices[to * 3 + 2] = corner[t * 3 + 2];
    if (piece) piece[to] = tp[t];
  }
  return {
    positions,
    normals,
    uvs,
    colors,
    indices,
    groups,
    materials: mesh.materials,
    bounds: nt ? { min: lo, max: hi } : mesh.bounds,
    placeBounds: mesh.placeBounds ?? mesh.bounds,
    vertexCount: count,
    triangleCount: nt,
    hasUVs: mesh.hasUVs,
    hasColors: mesh.hasColors,
    notes: mesh.notes,
    ...(mesh.split && piece ? { split: { names: mesh.split.names, triPart: piece } } : {}),
  };
}

// ---------------------------------------------------------------- the parts of a picture

const heights = new WeakMap<ImageValue, HeightData>();

/** The relief picture as numbers, from its mip level of at most 1024 a side (16 bits over two 8 bit channels). */
export async function readRelief(gpu: NodeGpu, relief: ImageValue): Promise<HeightData> {
  const had = heights.get(relief);
  if (had) return had;
  const level = Math.max(0, Math.ceil(Math.log2(Math.max(relief.width, relief.height) / MAX_SIZE)));
  const width = Math.max(1, relief.width >> level), height = Math.max(1, relief.height >> level);
  const packed = gpu.pass({
    label: 'displacement read', size: { width, height, unit: 1 }, textures: { rel: relief }, uniforms: { level },
    wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = floor(clamp((textureLoad(rel, vec2i(px), i32(u.level)).r + ${SPAN}) / ${2 * SPAN}, 0.0, 1.0) * 65535.0 + 0.5);
  return vec4f(floor(q / 256.0) / 255.0, (q - floor(q / 256.0) * 256.0) / 255.0, 0.0, 1.0);
}`,
  });
  const bytes = await gpu.read(packed, false);
  gpu.recycle(packed);
  const data = new Float32Array(width * height);
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < data.length; i++) {
    const v = ((bytes[i * 4] * 256 + bytes[i * 4 + 1]) / 65535) * 2 * SPAN - SPAN;
    data[i] = v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const out = { data, width, height, min, max };
  heights.set(relief, out);
  return out;
}

/** Displaced meshes, by the mesh, then the relief picture, then the settings. */
const cache = new WeakMap<ParsedModel, WeakMap<ImageValue, Map<string, ParsedModel>>>();
/**
 * What each viewer picture asked for last (by node, picture size and part) and in which render: the full mesh is only made when the next
 * render asks for the same again, so dragging a setting or an animated size stays quick.
 */
const asked = new WeakMap<object, Map<string, Asked>>();
interface Asked {
  sig: string;
  by: WeakRef<object>;
  relief: WeakRef<ImageValue>;
  doc: WeakRef<object> | null;
  frame: number | undefined;
  /** Follow-ups in a row that found another relief picture, with nothing edited and time standing still. */
  fresh: number;
}
/** After this many the full mesh is given up: a height that is made anew by every render would be asked for without end. */
const FRESH_LIMIT = 6;
const ids = new WeakMap<object, number>();
let nextId = 0;
const idOf = (o: object): number => {
  let id = ids.get(o);
  if (id === undefined) ids.set(o, (id = ++nextId));
  return id;
};
/** The meshes made here: a picture drawn from already displaced parts must not move them again. */
const made = new WeakSet<ParsedModel>();

const reliefOf = (q: ModelPart): ImageValue | null => (q.catcher || !q.mesh.triangleCount || q.matrix.length !== 16 || made.has(q.mesh) ? null : (q.material?.maps.relief ?? null));

/** Where a Material's pictures sit on a part placed by `matrix`, as the settings `placement` takes. */
export function settingsOf(m: MaterialValue, matrix: number[]): DisplaceSettings {
  const p = m.phys!;
  const size = [0, 1, 2].map((c) => Math.round(Math.hypot(matrix[c * 4], matrix[c * 4 + 1], matrix[c * 4 + 2]) * 1e5) / 1e5) as [number, number, number];
  return {
    mode: p.reliefMode ?? 'displace',
    scale: m.d[0],
    offset: [m.d[1], m.d[2]],
    turn: ((p.mapTurn ?? 0) * Math.PI) / 180,
    // (Fit to pieces that lib/mesh-pieces.ts left alone reads as Wrapped box)
    place: p.mapPlace === 'fit' ? 'wrap' : (p.mapPlace ?? 'box'),
    grain: p.mapGrain ?? 'x',
    frame: p.mapFrame ?? 'scene',
    size,
    slope: slopeOf(p.reliefSlope),
    round: p.edgeRound ?? 0,
  };
}

export interface DisplaceCtx {
  readonly gpu: NodeGpu;
  readonly quality?: 'preview' | 'final';
  readonly nodeId?: string;
  readonly canvas?: { width: number; height: number };
  readonly host?: { canRaytrace?(): boolean };
  /** The document being rendered: the same object while nothing was edited (RenderCtx.doc). */
  readonly doc?: object;
  readonly time?: { readonly frame: number };
  note?(text: string): void;
  /** Absent (plain callers): the full mesh is made at once. */
  provisional?(note: string): void;
}

/** `parts` with every displaced one's mesh replaced; the same array when no Material moves a surface. */
export async function displaceParts(ctx: DisplaceCtx, parts: readonly ModelPart[]): Promise<readonly ModelPart[]> {
  if (!parts.some(reliefOf)) return parts;
  const moves = (q: ModelPart) => !!reliefOf(q) && !q.mesh.liveKey && !q.mesh.skin;
  const count = parts.filter(moves).length;
  if (parts.some((q) => !!reliefOf(q) && !moves(q))) ctx.note?.('Displacement needs a still model: a posed or rigged one stays smooth.');
  if (!count) return parts;
  const final = ctx.quality === 'final';
  // no more than the graphics card can hold in one buffer (about 64 bytes a triangle)
  const limits = ctx.gpu.device.limits;
  const holds = Math.floor(Math.min(limits.maxBufferSize, limits.maxStorageBufferBindingSize) / 64);
  // (the host's phone check: the one that keeps Raytraced off phones)
  const view = ctx.host?.canRaytrace?.() === false ? DISPLACE_BUDGET.phone : DISPLACE_BUDGET.view;
  let last = asked.get(ctx.gpu.device);
  if (!last) asked.set(ctx.gpu.device, (last = new Map()));
  let again = false;
  const out: ModelPart[] = [];
  let index = 0;
  for (const q of parts) {
    if (!moves(q)) {
      out.push(q);
      continue;
    }
    const relief = q.material!.maps.relief!;
    const moving = q.material!.phys!.reliefMoves === true;
    let total = final ? (moving ? DISPLACE_BUDGET.movingFinal : DISPLACE_BUDGET.final) : moving ? DISPLACE_BUDGET.moving : view;
    if (total > holds) {
      total = holds;
      ctx.note?.(`This graphics card holds less: displacement is limited to ${holds.toLocaleString('en-US')} triangles.`);
    }
    const settings = settingsOf(q.material!, q.matrix);
    const budget = Math.floor(total / count);
    const tolerance = final ? 1 / 600 : 1 / 250;
    const keyFor = (triangles: number) => [settings.mode, settings.scale, ...settings.offset, settings.turn, settings.place, settings.grain, settings.frame, ...settings.size, settings.slope, settings.round, triangles, tolerance].join();
    const key = keyFor(budget);
    let byRelief = cache.get(q.mesh);
    if (!byRelief) cache.set(q.mesh, (byRelief = new WeakMap()));
    let bySettings = byRelief.get(relief);
    if (!bySettings) byRelief.set(relief, (bySettings = new Map()));
    const build = async (k: string, triangles: number): Promise<ParsedModel> => {
      const had = bySettings.get(k);
      if (had) return had;
      const built = displaceMesh(q.mesh, await readRelief(ctx.gpu, relief), settings, { budget: triangles, tolerance });
      made.add(built);
      if (bySettings.size >= 8) bySettings.delete(bySettings.keys().next().value!);
      bySettings.set(k, built);
      return built;
    };
    // In the viewer: a draft while things change, the full mesh once a later render asks for exactly the same
    let later = false;
    const draft = Math.floor(DISPLACE_BUDGET.moving / count);
    if (!final && ctx.provisional && draft < budget && !bySettings.has(key)) {
      const slot = `${ctx.nodeId ?? ''}|${ctx.canvas?.width}x${ctx.canvas?.height}|${index}`;
      const sig = `${idOf(q.mesh)}:${key}`;
      const was = last.get(slot);
      const same = was?.sig === sig;
      // (one render that draws its parts twice has not asked again)
      const next = same && was.by.deref() !== ctx;
      later = !(next && was.relief.deref() === relief);
      const unedited = next && was.doc?.deref() === ctx.doc && was.frame === ctx.time?.frame;
      const fresh = !later || !same ? 0 : next ? (unedited ? was.fresh + 1 : 0) : was.fresh;
      again ||= later && fresh < FRESH_LIMIT;
      if (fresh >= FRESH_LIMIT) ctx.note?.('The height is made anew by every render: displacement stays a draft.');
      last.delete(slot);
      last.set(slot, { sig, by: new WeakRef(ctx), relief: new WeakRef(relief), doc: ctx.doc ? new WeakRef(ctx.doc) : null, frame: ctx.time?.frame, fresh });
      if (last.size > 256) last.delete(last.keys().next().value!);
    }
    index++;
    const mesh = later ? await build(keyFor(draft), draft) : await build(key, budget);
    const { lod: _lod, ...rest } = q;
    out.push({ ...rest, mesh });
  }
  if (again) ctx.provisional!('Refining the surface…');
  return out;
}
