import type { ParsedModel } from './gen-model';
import { subdivideModel, weldByPosition, weldedNormals } from './mesh-ops';

/**
 * Digital clay for the Sculpt 3D node (pure maths, no GPU).
 *
 * A sculpt is a list of STROKES (`Stroke`): the brush, its size and strength, and the points the finger passed over on the surface (in
 * scene space, so it works whatever the object's own scale) plus the view direction. The node REPLAYS the strokes on the welded (and
 * optionally subdivided) input mesh, so the result follows the input when it changes a little and the saved file stays small.
 *
 * `Sculptor` holds one welded mesh and edits its points in place (it is a working copy, never the input). A `StrokeRun` applies the
 * dabs of one stroke one by one (dab i = the i-th point), which is what lets the viewer draw a stroke live: replaying a stroke from the
 * start and extending it point by point give exactly the same mesh.
 */

export type Brush = 'draw' | 'clay' | 'inflate' | 'grab' | 'smooth' | 'flatten' | 'pinch' | 'dig';
export const BRUSHES: readonly Brush[] = ['draw', 'clay', 'inflate', 'grab', 'smooth', 'flatten', 'pinch', 'dig'];
export type Mirror = 'off' | 'x' | 'z';
export type V3 = [number, number, number];

export interface Stroke {
  /** Brush. */
  b: Brush;
  /** Brush radius as a share of the model's size (the diagonal of the input's box). */
  r: number;
  /** Strength 0..1. */
  s: number;
  /** Mirror: across the left-right (x) or front-back (z) plane through the middle of the input. */
  m: Mirror;
  /** 'hard' = a flatter, sharper-edged brush; anything else soft. */
  f: 'soft' | 'hard';
  /** 1 when drawn inverted (Shift): Draw becomes Dig, Dig becomes Draw, Clay carves, Pinch spreads. */
  i: 0 | 1;
  /** Points on the surface (scene space), xyz each. For Grab: points in the plane through the first point that faces the viewer. */
  p: number[];
  /** View direction (scene space, from the viewer into the scene). */
  v: V3;
}

const isBrush = (b: unknown): b is Brush => typeof b === 'string' && (BRUSHES as readonly string[]).includes(b);
const num = (x: unknown, d: number): number => (typeof x === 'number' && Number.isFinite(x) ? x : d);

/** Reads the saved `strokes` param: drops what is damaged, clamps the numbers. */
export function validStrokes(raw: unknown): Stroke[] {
  if (!Array.isArray(raw)) return [];
  const out: Stroke[] = [];
  for (const s of raw as Record<string, unknown>[]) {
    if (!s || typeof s !== 'object' || !isBrush(s.b) || !Array.isArray(s.p)) continue;
    const p = (s.p as unknown[]).map((x) => num(x, NaN));
    const n = Math.floor(p.length / 3) * 3;
    if (n < 3 || p.slice(0, n).some((x) => !Number.isFinite(x))) continue;
    const v = Array.isArray(s.v) && s.v.length >= 3 ? ([num(s.v[0], 0), num(s.v[1], 0), num(s.v[2], 1)] as V3) : ([0, 0, 1] as V3);
    out.push({
      b: s.b,
      r: Math.min(1, Math.max(0.002, num(s.r, 0.1))),
      s: Math.min(1, Math.max(0, num(s.s, 0.5))),
      m: s.m === 'x' || s.m === 'z' ? s.m : 'off',
      f: s.f === 'hard' ? 'hard' : 'soft',
      i: s.i === 1 ? 1 : 0,
      p: n === p.length ? p : p.slice(0, n),
      v,
    });
  }
  return out;
}

/** Everything of a stroke except its points: two strokes with the same signature and the first points the same are the same stroke. */
export const strokeSig = (s: Stroke): string => `${s.b}|${s.r}|${s.s}|${s.m}|${s.f}|${s.i}|${s.v.join(',')}`;

/** How far apart (share of the radius) the points of a stroke are put: the viewer drops a point every time the finger has moved this far. */
export const DAB_SPACING = 0.2;

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Space: the size of the model, the mirror plane, and the move into a part's own space                                           */
/* ------------------------------------------------------------------------------------------------------------------------------ */

export interface SculptSpace {
  /** Size of the input (the diagonal of its box in scene space): brush radius = Stroke.r * diag. */
  diag: number;
  /** Middle of the input's box in scene space: the mirror planes pass through it. */
  center: V3;
}

/** The box of parts (each = its mesh bounds through its matrix, column-major 4x4) in scene space. */
export function worldBox(parts: readonly { bounds: ParsedModel['bounds']; matrix: readonly number[] }[]): { min: V3; max: V3 } {
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const q of parts) {
    const m = q.matrix;
    const { min, max } = q.bounds;
    for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) {
      for (let r = 0; r < 3; r++) {
        const w = m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r];
        if (w < lo[r]) lo[r] = w;
        if (w > hi[r]) hi[r] = w;
      }
    }
  }
  if (!Number.isFinite(lo[0])) return { min: [0, 0, 0], max: [0, 0, 0] };
  return { min: lo, max: hi };
}

export function spaceOf(box: { min: V3; max: V3 }): SculptSpace {
  const d = Math.hypot(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]);
  return { diag: d > 1e-9 ? d : 1, center: [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2] };
}

/** A part's matrix as a way to bring scene-space points and directions into the part's own space. */
export interface Frame {
  /** Inverse of the 3x3 part (row-major). */
  inv: number[];
  /** Translation of the part's matrix. */
  t: V3;
  /** Uniform scale of the part (the cube root of the determinant). */
  scale: number;
}

export function frameOf(m: readonly number[]): Frame {
  const a = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]];
  const det = a[0] * (a[4] * a[8] - a[5] * a[7]) - a[1] * (a[3] * a[8] - a[5] * a[6]) + a[2] * (a[3] * a[7] - a[4] * a[6]);
  const k = Math.abs(det) > 1e-18 ? 1 / det : 0;
  const inv = [
    (a[4] * a[8] - a[5] * a[7]) * k, (a[2] * a[7] - a[1] * a[8]) * k, (a[1] * a[5] - a[2] * a[4]) * k,
    (a[5] * a[6] - a[3] * a[8]) * k, (a[0] * a[8] - a[2] * a[6]) * k, (a[2] * a[3] - a[0] * a[5]) * k,
    (a[3] * a[7] - a[4] * a[6]) * k, (a[1] * a[6] - a[0] * a[7]) * k, (a[0] * a[4] - a[1] * a[3]) * k,
  ];
  return { inv, t: [m[12], m[13], m[14]], scale: Math.cbrt(Math.abs(det)) || 1 };
}

/** One brush path as the sculptor runs it: points and view direction in the part's own space, the radius in the same units. */
export interface Copy {
  p: number[];
  v: V3;
  r: number;
  /** Points to leave out (a mirrored point that lies on the mirror plane would be a second dab on the same spot). */
  skip: boolean[] | null;
}

const IDENTITY: Frame = { inv: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0], scale: 1 };

/** The stroke (and its mirror image) in the part's own space. `frame` null = the part's space is the scene. */
export function strokeCopies(st: Stroke, sp: SculptSpace, frame: Frame | null): Copy[] {
  const f = frame ?? IDENTITY;
  const R = st.r * sp.diag;
  const toLocal = (p: number[], v: V3, skip: boolean[] | null): Copy => {
    const out = new Array<number>(p.length);
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i] - f.t[0], y = p[i + 1] - f.t[1], z = p[i + 2] - f.t[2];
      for (let k = 0; k < 3; k++) out[i + k] = f.inv[k * 3] * x + f.inv[k * 3 + 1] * y + f.inv[k * 3 + 2] * z;
    }
    const d = [0, 1, 2].map((k) => f.inv[k * 3] * v[0] + f.inv[k * 3 + 1] * v[1] + f.inv[k * 3 + 2] * v[2]);
    const l = Math.hypot(d[0], d[1], d[2]) || 1;
    return { p: out, v: [d[0] / l, d[1] / l, d[2] / l], r: R / f.scale, skip };
  };
  const copies = [toLocal(st.p, st.v, null)];
  if (st.m !== 'off') {
    const ax = st.m === 'x' ? 0 : 2;
    const c = sp.center[ax];
    const mp = st.p.slice();
    const skip: boolean[] = [];
    for (let i = 0; i < mp.length; i += 3) {
      skip.push(Math.abs(mp[i + ax] - c) < R * 0.01);
      mp[i + ax] = 2 * c - mp[i + ax];
    }
    const mv: V3 = [...st.v];
    mv[ax] = -mv[ax];
    copies.push(toLocal(mp, mv, skip));
  }
  return copies;
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* The working mesh                                                                                                               */
/* ------------------------------------------------------------------------------------------------------------------------------ */

/** A mesh with every position welded once, edited in place. Build one per input part and replay strokes on it. */
export class Sculptor {
  readonly count: number;
  /** Working positions of the welded points (xyz). */
  readonly pos: Float32Array;
  /** Smooth normals of the welded points (xyz, unit). */
  readonly nrm: Float32Array;
  readonly tri: Uint32Array;
  private readonly vtS: Uint32Array;
  private readonly vtL: Uint32Array;
  private readonly nbS: Uint32Array;
  private readonly nbL: Uint32Array;
  private readonly wid: Uint32Array;
  readonly source: ParsedModel;
  private stamp: Uint32Array;
  private stampNo = 1;

  constructor(model: ParsedModel) {
    this.source = model;
    const w = weldByPosition(model.positions);
    this.wid = w.ids;
    this.count = w.count;
    this.pos = Float32Array.from(w.pos);
    const t: number[] = [];
    for (let i = 0; i + 2 < model.indices.length; i += 3) {
      const a = w.ids[model.indices[i]], b = w.ids[model.indices[i + 1]], c = w.ids[model.indices[i + 2]];
      if (a !== b && b !== c && a !== c) t.push(a, b, c);
    }
    this.tri = Uint32Array.from(t);
    const n = this.count;
    // vertex -> triangles
    const vtS = new Uint32Array(n + 1);
    for (let i = 0; i < this.tri.length; i++) vtS[this.tri[i] + 1]++;
    for (let i = 0; i < n; i++) vtS[i + 1] += vtS[i];
    const vtL = new Uint32Array(this.tri.length);
    const fill = vtS.slice(0, n);
    for (let i = 0; i < this.tri.length; i++) vtL[fill[this.tri[i]]++] = Math.floor(i / 3);
    this.vtS = vtS;
    this.vtL = vtL;
    // vertex -> neighbouring vertices
    this.stamp = new Uint32Array(n);
    const nbS = new Uint32Array(n + 1);
    const nbs: number[] = [];
    const seen = new Int32Array(n).fill(-1);
    for (let v = 0; v < n; v++) {
      for (let j = vtS[v]; j < vtS[v + 1]; j++) {
        const f = vtL[j] * 3;
        for (let k = 0; k < 3; k++) {
          const u = this.tri[f + k];
          if (u !== v && seen[u] !== v) { seen[u] = v; nbs.push(u); }
        }
      }
      nbS[v + 1] = nbs.length;
    }
    this.nbS = nbS;
    this.nbL = Uint32Array.from(nbs);
    // The engine winds triangles so that the usual cross product points INTO the shape: negate it to get the outward normal.
    this.nrm = weldedNormals(model.indices, w.ids, this.pos, n);
    for (let i = 0; i < this.nrm.length; i++) this.nrm[i] = -this.nrm[i];
  }

  /** The points around the welded point `v`. */
  neighbours(v: number): Uint32Array {
    return this.nbL.subarray(this.nbS[v], this.nbS[v + 1]);
  }

  /** Recomputes the normals of the given points and of every point that shares a triangle with them. */
  refreshNormals(moved: ArrayLike<number>, count = moved.length): void {
    if (!count) return;
    const stamp = this.stamp;
    if (++this.stampNo >= 0xfffffff0) { stamp.fill(0); this.stampNo = 1; }
    const mark = this.stampNo;
    const todo: number[] = [];
    for (let i = 0; i < count; i++) {
      const v = moved[i];
      for (let j = this.vtS[v]; j < this.vtS[v + 1]; j++) {
        const f = this.vtL[j] * 3;
        for (let k = 0; k < 3; k++) {
          const u = this.tri[f + k];
          if (stamp[u] !== mark) { stamp[u] = mark; todo.push(u); }
        }
      }
    }
    const P = this.pos;
    for (const v of todo) {
      let nx = 0, ny = 0, nz = 0;
      for (let j = this.vtS[v]; j < this.vtS[v + 1]; j++) {
        const f = this.vtL[j] * 3;
        const a = this.tri[f] * 3, b = this.tri[f + 1] * 3, c = this.tri[f + 2] * 3;
        const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
        const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
        nx += uy * vz - uz * vy;
        ny += uz * vx - ux * vz;
        nz += ux * vy - uy * vx;
      }
      const l = Math.hypot(nx, ny, nz);
      if (l > 1e-20) { this.nrm[v * 3] = -nx / l; this.nrm[v * 3 + 1] = -ny / l; this.nrm[v * 3 + 2] = -nz / l; }
    }
  }

  /** A new model with the working positions and normals (the input's uvs, colours and materials are shared). `liveKey` lets the renderer rewrite one GPU buffer. */
  toModel(liveKey?: string): ParsedModel {
    const src = this.source;
    const n = this.wid.length;
    const positions = new Float32Array(n * 3);
    const normals = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const w = this.wid[i] * 3;
      positions[i * 3] = this.pos[w]; positions[i * 3 + 1] = this.pos[w + 1]; positions[i * 3 + 2] = this.pos[w + 2];
      normals[i * 3] = this.nrm[w]; normals[i * 3 + 1] = this.nrm[w + 1]; normals[i * 3 + 2] = this.nrm[w + 2];
    }
    const min: V3 = [Infinity, Infinity, Infinity];
    const max: V3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < this.count; i++) for (let k = 0; k < 3; k++) { const x = this.pos[i * 3 + k]; if (x < min[k]) min[k] = x; if (x > max[k]) max[k] = x; }
    // the file's skeleton, animation and face shapes no longer match the changed shape
    const { rig: _r, skin: _s, clips: _c, morph: _m, wireIndices: _w, ...rest } = src;
    void _r; void _s; void _c; void _m; void _w;
    const out: ParsedModel = { ...rest, positions, normals, bounds: this.count ? { min, max } : src.bounds };
    if (liveKey) out.liveKey = liveKey;
    return out;
  }
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Spatial grid                                                                                                                   */
/* ------------------------------------------------------------------------------------------------------------------------------ */

class Grid {
  private readonly lo: V3;
  private readonly cell: number;
  private readonly nx: number;
  private readonly ny: number;
  private readonly nz: number;
  private readonly start: Uint32Array;
  private readonly items: Uint32Array;

  constructor(pos: Float32Array, n: number, cell: number) {
    const lo: V3 = [Infinity, Infinity, Infinity];
    const hi: V3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const x = pos[i * 3 + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
    if (!n) { lo.fill(0); hi.fill(0); }
    const ext = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-9);
    this.cell = Math.max(cell, ext / 96, 1e-9);
    this.lo = lo;
    this.nx = Math.floor((hi[0] - lo[0]) / this.cell) + 1;
    this.ny = Math.floor((hi[1] - lo[1]) / this.cell) + 1;
    this.nz = Math.floor((hi[2] - lo[2]) / this.cell) + 1;
    const cells = this.nx * this.ny * this.nz;
    const start = new Uint32Array(cells + 1);
    const of = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      const c = this.cellOf(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      of[i] = c;
      start[c + 1]++;
    }
    for (let c = 0; c < cells; c++) start[c + 1] += start[c];
    const fill = start.slice(0, cells);
    const items = new Uint32Array(n);
    for (let i = 0; i < n; i++) items[fill[of[i]]++] = i;
    this.start = start;
    this.items = items;
  }

  private idx(v: number, k: number, n: number): number {
    return Math.min(n - 1, Math.max(0, Math.floor((v - this.lo[k]) / this.cell)));
  }
  private cellOf(x: number, y: number, z: number): number {
    return this.idx(x, 0, this.nx) + this.nx * (this.idx(y, 1, this.ny) + this.ny * this.idx(z, 2, this.nz));
  }

  /** Every point whose cell touches the box of half-size r around (x, y, z), appended to `out` (callers measure the exact distance). */
  query(x: number, y: number, z: number, r: number, out: number[]): void {
    const x0 = this.idx(x - r, 0, this.nx), x1 = this.idx(x + r, 0, this.nx);
    const y0 = this.idx(y - r, 1, this.ny), y1 = this.idx(y + r, 1, this.ny);
    const z0 = this.idx(z - r, 2, this.nz), z1 = this.idx(z + r, 2, this.nz);
    for (let iz = z0; iz <= z1; iz++) {
      for (let iy = y0; iy <= y1; iy++) {
        const row = this.nx * (iy + this.ny * iz);
        for (let ix = x0; ix <= x1; ix++) {
          const c = row + ix;
          for (let j = this.start[c]; j < this.start[c + 1]; j++) out.push(this.items[j]);
        }
      }
    }
  }
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* One stroke                                                                                                                     */
/* ------------------------------------------------------------------------------------------------------------------------------ */

const smooth01 = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Brush weight for t = 1 - distance / radius (1 in the middle, 0 at the rim). */
export const brushWeight = (t: number, hard: boolean): number => smooth01(hard ? t * 3 : t);

/** Amount moved per dab: a stroke that crosses a point deposits several dabs (DAB_SPACING), so one pass moves about 1.3 radius at full strength. */
const DAB_AMOUNT = 0.22;

/** Applies the dabs of one stroke to a Sculptor. Create one per stroke; call `dab(i)` for i = 0, 1, 2 ... in order. */
export class StrokeRun {
  private readonly grid: Grid;
  private readonly start: Float32Array;
  private maxMove = 0;
  private readonly grabs: { idx: Uint32Array; w: Float32Array }[] = [];
  private readonly sign: number;
  private readonly hard: boolean;
  private done = 0;

  constructor(private readonly sc: Sculptor, private readonly st: StrokeLook, private copies: Copy[]) {
    this.start = sc.pos.slice();
    const r = Math.max(...copies.map((c) => c.r), 1e-9);
    this.grid = new Grid(this.start, sc.count, r);
    this.hard = st.f === 'hard';
    this.sign = (st.b === 'dig' ? -1 : 1) * (st.i ? -1 : 1);
    if (st.b === 'grab') {
      // the points a grab holds are picked once, at the start, on the untouched mesh
      for (const c of copies) {
        const sel: number[] = [];
        const wts: number[] = [];
        const cand: number[] = [];
        if (c.p.length >= 3 && !c.skip?.[0]) {
          this.grid.query(c.p[0], c.p[1], c.p[2], c.r, cand);
          for (const v of cand) {
            const d = Math.hypot(this.start[v * 3] - c.p[0], this.start[v * 3 + 1] - c.p[1], this.start[v * 3 + 2] - c.p[2]);
            if (d < c.r) { const w = brushWeight(1 - d / c.r, this.hard); if (w > 0) { sel.push(v); wts.push(w); } }
          }
        }
        this.grabs.push({ idx: Uint32Array.from(sel), w: Float32Array.from(wts) });
      }
    }
  }

  /** The stroke grew: continue with its longer paths (the part already applied must be the same). */
  extend(copies: Copy[]): void {
    this.copies = copies;
  }

  /** How many dabs have been applied. */
  get dabs(): number {
    return this.done;
  }

  /** Applies dab i of every copy (i must be the next one: 0, 1, 2 ...). */
  dab(i: number): void {
    if (this.st.b === 'grab') this.grabTo(i);
    else for (const c of this.copies) if (i * 3 + 2 < c.p.length && !c.skip?.[i]) this.stamp(c, i);
    this.done = Math.max(this.done, i + 1);
  }

  private grabTo(i: number): void {
    const P = this.sc.pos;
    const f = Math.min(1, this.st.s * 2);
    const touched: number[] = [];
    for (const g of this.grabs) for (const v of g.idx) { P[v * 3] = this.start[v * 3]; P[v * 3 + 1] = this.start[v * 3 + 1]; P[v * 3 + 2] = this.start[v * 3 + 2]; touched.push(v); }
    this.copies.forEach((c, k) => {
      if (i * 3 + 2 >= c.p.length) return;
      const g = this.grabs[k];
      const d = [c.p[i * 3] - c.p[0], c.p[i * 3 + 1] - c.p[1], c.p[i * 3 + 2] - c.p[2]];
      for (let j = 0; j < g.idx.length; j++) {
        const v = g.idx[j];
        const a = g.w[j] * f;
        P[v * 3] += d[0] * a; P[v * 3 + 1] += d[1] * a; P[v * 3 + 2] += d[2] * a;
      }
    });
    this.sc.refreshNormals(touched);
  }

  private stamp(c: Copy, i: number): void {
    const sc = this.sc;
    const P = sc.pos;
    const N = sc.nrm;
    const cx = c.p[i * 3], cy = c.p[i * 3 + 1], cz = c.p[i * 3 + 2];
    const R = c.r;
    const cand: number[] = [];
    this.grid.query(cx, cy, cz, R + this.maxMove, cand);
    const idx: number[] = [];
    const w: number[] = [];
    for (const v of cand) {
      const d = Math.hypot(P[v * 3] - cx, P[v * 3 + 1] - cy, P[v * 3 + 2] - cz);
      if (d >= R) continue;
      const wt = brushWeight(1 - d / R, this.hard);
      if (wt > 0) { idx.push(v); w.push(wt); }
    }
    if (!idx.length) return;
    // the average surface direction under the brush: only points that face the viewer count (so a thin shape's far side does not pull it)
    let ax = 0, ay = 0, az = 0, fx = 0, fy = 0, fz = 0, fw = 0, sw = 0, px = 0, py = 0, pz = 0;
    for (let j = 0; j < idx.length; j++) {
      const v = idx[j];
      const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
      ax += nx * w[j]; ay += ny * w[j]; az += nz * w[j];
      if (nx * c.v[0] + ny * c.v[1] + nz * c.v[2] < 0) { fx += nx * w[j]; fy += ny * w[j]; fz += nz * w[j]; fw += w[j]; }
      sw += w[j];
      px += P[v * 3] * w[j]; py += P[v * 3 + 1] * w[j]; pz += P[v * 3 + 2] * w[j];
    }
    if (fw > 1e-9 && Math.hypot(fx, fy, fz) > 1e-9) { ax = fx; ay = fy; az = fz; }
    const al = Math.hypot(ax, ay, az) || 1;
    const n: V3 = [ax / al, ay / al, az / al];
    px /= sw; py /= sw; pz /= sw;
    const brush = this.st.b;
    const s = this.st.s;
    const k = s * R * DAB_AMOUNT;
    const sg = this.sign;
    const dx = new Float32Array(idx.length * 3);
    const aligned = (v: number) => N[v * 3] * n[0] + N[v * 3 + 1] * n[1] + N[v * 3 + 2] * n[2] > -0.25;
    // tangent of the stroke (for Pinch): from the previous point, else the view's up projected onto the surface
    let tx = 0, ty = 0, tz = 0;
    if (brush === 'pinch') {
      if (i > 0) { tx = cx - c.p[i * 3 - 3]; ty = cy - c.p[i * 3 - 2]; tz = cz - c.p[i * 3 - 1]; }
      let along = tx * n[0] + ty * n[1] + tz * n[2];
      tx -= n[0] * along; ty -= n[1] * along; tz -= n[2] * along;
      let tl = Math.hypot(tx, ty, tz);
      if (tl < 1e-9 * R || i === 0) {
        tx = 0; ty = 1; tz = 0;
        along = n[1];
        tx -= n[0] * along; ty -= n[1] * along; tz -= n[2] * along;
        tl = Math.hypot(tx, ty, tz);
        if (tl < 1e-6) { tx = 1; ty = 0; tz = 0; along = n[0]; tx -= n[0] * along; ty -= n[1] * along; tz -= n[2] * along; tl = Math.hypot(tx, ty, tz) || 1; }
      }
      tx /= tl; ty /= tl; tz /= tl;
    }
    const bx = n[1] * tz - n[2] * ty, by = n[2] * tx - n[0] * tz, bz = n[0] * ty - n[1] * tx;
    for (let j = 0; j < idx.length; j++) {
      const v = idx[j];
      const wt = w[j];
      const o = j * 3;
      switch (brush) {
        case 'draw':
        case 'dig': {
          if (!aligned(v)) break;
          const a = k * wt * sg;
          dx[o] = n[0] * a; dx[o + 1] = n[1] * a; dx[o + 2] = n[2] * a;
          break;
        }
        case 'inflate': {
          if (!aligned(v)) break;
          const a = k * wt * sg;
          dx[o] = N[v * 3] * a; dx[o + 1] = N[v * 3 + 1] * a; dx[o + 2] = N[v * 3 + 2] * a;
          break;
        }
        case 'clay': {
          if (!aligned(v)) break;
          // build up while flattening toward the plane of the surface under the brush
          const off = (px - P[v * 3]) * n[0] + (py - P[v * 3 + 1]) * n[1] + (pz - P[v * 3 + 2]) * n[2];
          const a = k * 0.5 * wt * sg + off * wt * s * 0.4;
          dx[o] = n[0] * a; dx[o + 1] = n[1] * a; dx[o + 2] = n[2] * a;
          break;
        }
        case 'flatten': {
          if (!aligned(v)) break;
          const off = (px - P[v * 3]) * n[0] + (py - P[v * 3 + 1]) * n[1] + (pz - P[v * 3 + 2]) * n[2];
          const a = off * wt * s * 0.5;
          dx[o] = n[0] * a; dx[o + 1] = n[1] * a; dx[o + 2] = n[2] * a;
          break;
        }
        case 'smooth': {
          const nb = sc.neighbours(v);
          if (!nb.length) break;
          let mx = 0, my = 0, mz = 0;
          for (let q = 0; q < nb.length; q++) { mx += P[nb[q] * 3]; my += P[nb[q] * 3 + 1]; mz += P[nb[q] * 3 + 2]; }
          const a = wt * s * 0.5;
          dx[o] = (mx / nb.length - P[v * 3]) * a; dx[o + 1] = (my / nb.length - P[v * 3 + 1]) * a; dx[o + 2] = (mz / nb.length - P[v * 3 + 2]) * a;
          break;
        }
        case 'pinch': {
          if (!aligned(v)) break;
          // toward the line through the brush along the stroke, inside the surface; inverted = away from it
          const off = (P[v * 3] - cx) * bx + (P[v * 3 + 1] - cy) * by + (P[v * 3 + 2] - cz) * bz;
          const a = -off * wt * s * 0.3 * sg;
          dx[o] = bx * a; dx[o + 1] = by * a; dx[o + 2] = bz * a;
          break;
        }
        default:
          break;
      }
    }
    // all offsets were worked out from the same state (so the order never matters); now move
    const moved: number[] = [];
    for (let j = 0; j < idx.length; j++) {
      const v = idx[j];
      const o = j * 3;
      if (dx[o] === 0 && dx[o + 1] === 0 && dx[o + 2] === 0) continue;
      P[v * 3] += dx[o]; P[v * 3 + 1] += dx[o + 1]; P[v * 3 + 2] += dx[o + 2];
      moved.push(v);
      const m = Math.hypot(P[v * 3] - this.start[v * 3], P[v * 3 + 1] - this.start[v * 3 + 1], P[v * 3 + 2] - this.start[v * 3 + 2]);
      if (m > this.maxMove) this.maxMove = m;
    }
    sc.refreshNormals(moved);
  }
}

type StrokeLook = Pick<Stroke, 'b' | 's' | 'f' | 'i'>;

/** Runs a whole stroke (all its dabs, mirror included) on the sculptor. `frame` = the part's matrix frame, null for the scene itself. */
export function applyStroke(sc: Sculptor, st: Stroke, sp: SculptSpace, frame: Frame | null): StrokeRun {
  const run = new StrokeRun(sc, st, strokeCopies(st, sp, frame));
  const n = Math.floor(st.p.length / 3);
  for (let i = 0; i < n; i++) run.dab(i);
  return run;
}

/**
 * The input prepared for sculpting: subdivided `detail` times (Loop subdivision, so a blocky shape has points to push) under a
 * triangle cap that keeps editing smooth.
 */
export const SCULPT_MAX_TRIANGLES = 400_000;
export function prepareMesh(m: ParsedModel, detail: number): ParsedModel {
  const steps = Math.min(3, Math.max(0, Math.round(detail)));
  return steps ? subdivideModel(m, steps, SCULPT_MAX_TRIANGLES).model : m;
}

/** Replays every stroke on a fresh sculptor of the prepared mesh. */
export function sculptModel(m: ParsedModel, strokes: readonly Stroke[], sp: SculptSpace, frame: Frame | null, detail: number): Sculptor {
  const sc = new Sculptor(prepareMesh(m, detail));
  for (const st of strokes) applyStroke(sc, st, sp, frame);
  return sc;
}

/**
 * Picks the surface point under a ray: the nearest triangle of a model (positions, indices) hit by the ray, in the model's own space.
 * Returns the distance along the ray and the hit point, or null. Brute force (about 2 ms for 100k triangles).
 */
export function rayHit(positions: ArrayLike<number>, indices: ArrayLike<number>, ro: V3, rd: V3): { t: number; p: V3; tri: number } | null {
  let best = Infinity;
  let bi = -1;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const e1x = positions[b] - positions[a], e1y = positions[b + 1] - positions[a + 1], e1z = positions[b + 2] - positions[a + 2];
    const e2x = positions[c] - positions[a], e2y = positions[c + 1] - positions[a + 1], e2z = positions[c + 2] - positions[a + 2];
    const px = rd[1] * e2z - rd[2] * e2y, py = rd[2] * e2x - rd[0] * e2z, pz = rd[0] * e2y - rd[1] * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-14) continue;
    const inv = 1 / det;
    const tx = ro[0] - positions[a], ty = ro[1] - positions[a + 1], tz = ro[2] - positions[a + 2];
    const u = (tx * px + ty * py + tz * pz) * inv;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (rd[0] * qx + rd[1] * qy + rd[2] * qz) * inv;
    if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (t > 1e-9 && t < best) { best = t; bi = i / 3; }
  }
  if (bi < 0) return null;
  return { t: best, p: [ro[0] + rd[0] * best, ro[1] + rd[1] * best, ro[2] + rd[2] * best], tri: bi };
}
