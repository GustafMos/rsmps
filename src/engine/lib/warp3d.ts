/**
 * Mesh Warp 3D maths: a cage of control points (columns x rows x layers, x y z each, scene units) that bends a flat picture (a sheet) or a
 * 3D model (free-form deformation). Pure: no GPU, no DOM.
 *
 * Space: the scene's own (x right, y up, z into the screen, the camera sits on -z). Point order: layer, row, column (index
 * `((layer * rows) + row) * cols + col`, 3 numbers each). Row 0 is the TOP (largest y) like the picture's first row; layer 0 is the NEAREST to
 * the camera (smallest z). So a point's (column, row, layer) / (cols - 1, rows - 1, layers - 1) is its (u, v, w) in the rest box.
 * A picture is laid out like To Points does it (lib/points.ts): PICTURE_WIDTH wide, centred on the origin, z = 0, u right, v down.
 */
import { PICTURE_WIDTH } from './points';

export type V3 = [number, number, number];

export interface Cage {
  cols: number;
  rows: number;
  layers: number;
  /** x y z per point, order: layer, row, column. */
  p: number[];
}

export const CAGE_MIN = 2;
export const SHEET_MAX = 12;
export const MODEL_MAX = 6;
export const LAYERS_MAX = 6;

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const idx = (c: Cage, col: number, row: number, layer: number) => ((layer * c.rows + row) * c.cols + col) * 3;

/* ------------------------------ rest cages ------------------------------ */

/** The flat sheet a picture is: one layer, filling the frame in the To Points convention (width PICTURE_WIDTH, height * aspect), z = 0. `aspect` = height / width. */
export function restSheet(cols: number, rows: number, aspect: number): Cage {
  const w = PICTURE_WIDTH;
  const h = PICTURE_WIDTH * aspect;
  const p: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) p.push((c / (cols - 1) - 0.5) * w, (0.5 - r / (rows - 1)) * h, 0);
  }
  return { cols, rows, layers: 1, p };
}

/** The cage of a 2D Mesh Warp's mesh (rows of [x, y] in 0..1 of the frame, y down) as a sheet: picture width PICTURE_WIDTH, z = 0. `aspect` = height / width. */
export function cageFromMesh(mesh: readonly (readonly (readonly number[])[])[], aspect: number): Cage {
  const rows = mesh.length;
  const cols = mesh[0]?.length ?? 0;
  const p: number[] = [];
  for (const row of mesh) for (const pt of row) p.push(Number(((pt[0] - 0.5) * PICTURE_WIDTH).toFixed(5)), Number(((0.5 - pt[1]) * PICTURE_WIDTH * aspect).toFixed(5)), 0);
  return { cols, rows, layers: 1, p };
}

/** The box a model lives in, grown 5% each way (a flat axis gets a thin box so every vertex still has a place in it), as a regular cage. */
export function restBox(min: readonly number[], max: readonly number[], cols: number, rows: number, layers: number): Cage {
  const biggest = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 1e-6);
  const lo: number[] = [];
  const hi: number[] = [];
  for (let k = 0; k < 3; k++) {
    const mid = (min[k] + max[k]) / 2;
    const half = Math.max(((max[k] - min[k]) / 2) * 1.05, biggest * 0.025);
    lo.push(mid - half);
    hi.push(mid + half);
  }
  const p: number[] = [];
  for (let l = 0; l < layers; l++) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        p.push(lo[0] + (hi[0] - lo[0]) * (c / (cols - 1)), hi[1] - (hi[1] - lo[1]) * (r / (rows - 1)), lo[2] + (hi[2] - lo[2]) * (layers > 1 ? l / (layers - 1) : 0));
      }
    }
  }
  return { cols, rows, layers, p };
}

/** True when every point of `cage` is (within eps) where `rest` has it, so nothing is bent. */
export function isRestCage(cage: Cage, rest: Cage, eps = 1e-4): boolean {
  if (cage.cols !== rest.cols || cage.rows !== rest.rows || cage.layers !== rest.layers) return false;
  for (let i = 0; i < cage.p.length; i++) if (Math.abs(cage.p[i] - rest.p[i]) > eps) return false;
  return true;
}

/** True when the cage is a regular lattice between its first and last point (nothing pulled), whatever box it spans. */
export function isRegularCage(cage: Cage, eps = 1e-4): boolean {
  const a = idx(cage, 0, 0, 0);
  const b = idx(cage, cage.cols - 1, cage.rows - 1, cage.layers - 1);
  for (let l = 0; l < cage.layers; l++) {
    for (let r = 0; r < cage.rows; r++) {
      for (let c = 0; c < cage.cols; c++) {
        const o = idx(cage, c, r, l);
        const f = [c / (cage.cols - 1), r / (cage.rows - 1), cage.layers > 1 ? l / (cage.layers - 1) : 0];
        for (let k = 0; k < 3; k++) if (Math.abs(cage.p[o + k] - (cage.p[a + k] + (cage.p[b + k] - cage.p[a + k]) * f[k])) > eps) return false;
      }
    }
  }
  return true;
}

/* ------------------------------ evaluating a cage ------------------------------ */

/**
 * Weights of one axis at fraction `f` (0..1) over `n` control points. Fills up to 4 (index, weight) slots and returns how many.
 * Smooth = Catmull-Rom with the points past the ends mirrored (a straight row stays straight, the surface passes through every point);
 * linear = the two points around it.
 */
function axis(n: number, f: number, smooth: boolean, ix: Int32Array, w: Float64Array): number {
  if (n < 2) {
    ix[0] = 0;
    w[0] = 1;
    return 1;
  }
  const x = Math.min(n - 1, Math.max(0, f * (n - 1)));
  const c0 = Math.min(n - 2, Math.floor(x));
  const t = x - c0;
  if (!smooth) {
    ix[0] = c0;
    w[0] = 1 - t;
    ix[1] = c0 + 1;
    w[1] = t;
    return 2;
  }
  const t2 = t * t;
  const t3 = t2 * t;
  ix[0] = c0 - 1;
  ix[1] = c0;
  ix[2] = c0 + 1;
  ix[3] = c0 + 2;
  w[0] = 0.5 * (-t + 2 * t2 - t3);
  w[1] = 0.5 * (2 - 5 * t2 + 3 * t3);
  w[2] = 0.5 * (t + 4 * t2 - 3 * t3);
  w[3] = 0.5 * (-t2 + t3);
  if (c0 === 0) {
    // the point before the first one is 2 * p0 - p1
    w[2] -= w[0];
    w[0] *= 2;
    ix[0] = 0;
  }
  if (c0 === n - 2) {
    // the point after the last one is 2 * p(n-1) - p(n-2)
    w[1] -= w[3];
    w[3] *= 2;
    ix[3] = n - 1;
  }
  return 4;
}

const sx = new Int32Array(4), sy = new Int32Array(4), sz = new Int32Array(4);
const wx = new Float64Array(4), wy = new Float64Array(4), wz = new Float64Array(4);

/** Where the cage sends (u, v, w) in 0..1 of the rest box: tricubic Catmull-Rom through the points (smooth) or trilinear. One layer ignores w. */
export function evalCage(cage: Cage, smooth: boolean, u: number, v: number, w: number, out: number[] | Float64Array | Float32Array = [0, 0, 0]): typeof out {
  const nx = axis(cage.cols, u, smooth, sx, wx);
  const ny = axis(cage.rows, v, smooth, sy, wy);
  const nz = axis(cage.layers, w, smooth, sz, wz);
  const p = cage.p;
  const cols = cage.cols;
  const rows = cage.rows;
  let ox = 0, oy = 0, oz = 0;
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      const wjk = wy[j] * wz[k];
      const base = (sz[k] * rows + sy[j]) * cols;
      for (let i = 0; i < nx; i++) {
        const f = wjk * wx[i];
        const o = (base + sx[i]) * 3;
        ox += f * p[o];
        oy += f * p[o + 1];
        oz += f * p[o + 2];
      }
    }
  }
  out[0] = ox;
  out[1] = oy;
  out[2] = oz;
  return out;
}

/* ------------------------------ sizes, resampling, reading the setting ------------------------------ */

/** A well-formed cage read from a setting: nested arrays [layer][row][column][x, y, z] (what `cageToParam` writes) or a Cage object. Null otherwise. */
export function anyCage(raw: unknown): Cage | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const o = raw as Partial<Cage>;
    if (!Array.isArray(o.p) || !num(o.cols) || !num(o.rows) || !num(o.layers)) return null;
    const { cols, rows, layers } = o as Cage;
    if (cols < 2 || rows < 2 || layers < 1 || o.p.length !== cols * rows * layers * 3 || !o.p.every(num)) return null;
    return { cols, rows, layers, p: [...o.p] };
  }
  if (!Array.isArray(raw) || !raw.length || !Array.isArray(raw[0]) || !Array.isArray(raw[0][0])) return null;
  const layers = raw.length;
  const rows = raw[0].length;
  const cols = (raw[0][0] as unknown[]).length;
  if (cols < 2 || rows < 2) return null;
  const p: number[] = [];
  for (const layer of raw) {
    if (!Array.isArray(layer) || layer.length !== rows) return null;
    for (const row of layer) {
      if (!Array.isArray(row) || row.length !== cols) return null;
      for (const pt of row) {
        if (!Array.isArray(pt) || pt.length < 3 || !num(pt[0]) || !num(pt[1]) || !num(pt[2])) return null;
        p.push(pt[0], pt[1], pt[2]);
      }
    }
  }
  return { cols, rows, layers, p };
}

/** The setting form of a cage (nested arrays, 5 decimals), so a saved project stays small and readable. */
export function cageToParam(cage: Cage): number[][][][] {
  const r5 = (v: number) => Number(v.toFixed(5));
  const out: number[][][][] = [];
  for (let l = 0; l < cage.layers; l++) {
    const rows: number[][][] = [];
    for (let r = 0; r < cage.rows; r++) {
      const row: number[][] = [];
      for (let c = 0; c < cage.cols; c++) {
        const o = idx(cage, c, r, l);
        row.push([r5(cage.p[o]), r5(cage.p[o + 1]), r5(cage.p[o + 2])]);
      }
      rows.push(row);
    }
    out.push(rows);
  }
  return out;
}

/** The same shape on a new grid of points: the new points sit on the old surface (smooth), so the shape is kept. */
export function resampleCage(old: Cage, cols: number, rows: number, layers: number): Cage {
  const p: number[] = [];
  const q: number[] = [0, 0, 0];
  for (let l = 0; l < layers; l++) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        evalCage(old, true, cols > 1 ? c / (cols - 1) : 0, rows > 1 ? r / (rows - 1) : 0, layers > 1 ? l / (layers - 1) : 0, q);
        p.push(Number(q[0].toFixed(5)), Number(q[1].toFixed(5)), Number(q[2].toFixed(5)));
      }
    }
  }
  return { cols, rows, layers, p };
}

/** The cage a node should use for cols x rows x layers: its own when it fits, the resampled old one when the size changed, the rest cage when empty or bad. */
export function cageFor(raw: unknown, cols: number, rows: number, layers: number, rest: Cage): Cage {
  const own = anyCage(raw);
  if (!own) return rest;
  if (own.cols === cols && own.rows === rows && own.layers === layers) return own;
  // a sheet cage on a model (or the reverse) has nothing in common: start from the rest cage
  if ((own.layers === 1) !== (layers === 1)) return rest;
  return resampleCage(own, cols, rows, layers);
}

/** A cage from a points wire's positions (x y z each): exactly cols * rows * layers of them, else null. */
export function cageFromPoints(P: ArrayLike<number>, count: number, cols: number, rows: number, layers: number): Cage | null {
  if (count !== cols * rows * layers || P.length < count * 3) return null;
  const p: number[] = new Array(count * 3);
  for (let i = 0; i < count * 3; i++) {
    const v = P[i];
    if (!Number.isFinite(v)) return null;
    p[i] = v;
  }
  return { cols, rows, layers, p };
}

/** A cheap text key of a cage (for caching what is built from it). */
export function cageKey(cage: Cage, smooth: boolean): string {
  let h = 2166136261;
  for (const v of cage.p) h = Math.imul(h ^ Math.round(v * 1e5), 16777619) >>> 0;
  return `${cage.cols}x${cage.rows}x${cage.layers}|${smooth ? 's' : 'l'}|${h}`;
}

/* ------------------------------ the sheet ------------------------------ */

export interface SheetMesh {
  positions: Float32Array;
  normals: Float32Array;
  /** u right, v down, like the picture. */
  uvs: Float32Array;
  indices: Uint32Array;
}

/** Normals of the triangles' surface in the engine's convention (area weighted), optionally shared between vertices of one `weld` group. Unusable ones point at the camera (-z). */
export function rebuildNormals(positions: Float32Array, indices: ArrayLike<number>, weld?: Uint32Array | null): Float32Array {
  const n = positions.length / 3;
  const groups = weld ? (weld.length ? weld.reduce((m, v) => (v > m ? v : m), 0) + 1 : 0) : n;
  const acc = new Float64Array(groups * 3);
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ax = positions[b] - positions[a], ay = positions[b + 1] - positions[a + 1], az = positions[b + 2] - positions[a + 2];
    const bx = positions[c] - positions[a], by = positions[c + 1] - positions[a + 1], bz = positions[c + 2] - positions[a + 2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    for (let k = 0; k < 3; k++) {
      const v = indices[t + k];
      const g = (weld ? weld[v] : v) * 3;
      acc[g] += nx;
      acc[g + 1] += ny;
      acc[g + 2] += nz;
    }
  }
  const out = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) {
    const g = (weld ? weld[v] : v) * 3;
    const l = Math.hypot(acc[g], acc[g + 1], acc[g + 2]);
    if (l > 1e-20) {
      // the engine's space is left-handed (z into the screen) and its triangles run counter-clockwise on screen: the outward normal is minus the cross product
      out[v * 3] = -acc[g] / l;
      out[v * 3 + 1] = -acc[g + 1] / l;
      out[v * 3 + 2] = -acc[g + 2] / l;
    } else out[v * 3 + 2] = -1;
  }
  return out;
}

/**
 * The surface a one-layer cage makes: `sub` x `sub` pieces per cell (Catmull-Rom through the points when smooth, else straight patches).
 * An untouched sheet is exactly the flat frame. An untouched sheet faces the camera (normal -z).
 */
export function sheetMesh(cage: Cage, smooth: boolean, sub = 8): SheetMesh {
  const s = Math.max(1, Math.floor(sub));
  const nx = (cage.cols - 1) * s;
  const ny = (cage.rows - 1) * s;
  const w = nx + 1;
  const positions = new Float32Array(w * (ny + 1) * 3);
  const uvs = new Float32Array(w * (ny + 1) * 2);
  const q: number[] = [0, 0, 0];
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const u = i / nx;
      const v = j / ny;
      evalCage(cage, smooth, u, v, 0, q);
      const o = j * w + i;
      positions[o * 3] = q[0];
      positions[o * 3 + 1] = q[1];
      positions[o * 3 + 2] = q[2];
      uvs[o * 2] = u;
      uvs[o * 2 + 1] = v;
    }
  }
  const indices = new Uint32Array(nx * ny * 6);
  let k = 0;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * w + i;
      // counter-clockwise on screen for a sheet that faces the camera (v runs down)
      indices[k++] = a; indices[k++] = a + w; indices[k++] = a + 1;
      indices[k++] = a + 1; indices[k++] = a + w; indices[k++] = a + w + 1;
    }
  }
  return { positions, normals: rebuildNormals(positions, indices), uvs, indices };
}

/** The cage lines (every row and every column of every layer, following the surface) as a line list: x0 y0 z0 x1 y1 z1 per segment. */
export function cageLines(cage: Cage, smooth: boolean, sub = 8): Float32Array {
  const s = Math.max(1, Math.floor(sub));
  const out: number[] = [];
  const q: number[] = [0, 0, 0];
  const line = (f: (t: number) => [number, number, number], n: number) => {
    let prev = f(0);
    for (let i = 1; i <= n; i++) {
      const p = f(i / n);
      out.push(prev[0], prev[1], prev[2], p[0], p[1], p[2]);
      prev = p;
    }
  };
  const at = (u: number, v: number, w: number): V3 => {
    evalCage(cage, smooth, u, v, w, q);
    return [q[0], q[1], q[2]];
  };
  for (let l = 0; l < cage.layers; l++) {
    const w = cage.layers > 1 ? l / (cage.layers - 1) : 0;
    for (let r = 0; r < cage.rows; r++) line((t) => at(t, r / (cage.rows - 1), w), (cage.cols - 1) * s);
    for (let c = 0; c < cage.cols; c++) line((t) => at(c / (cage.cols - 1), t, w), (cage.rows - 1) * s);
  }
  // across the layers (a model's cage): one line per column and row position
  if (cage.layers > 1) {
    for (let r = 0; r < cage.rows; r++) {
      for (let c = 0; c < cage.cols; c++) line((t) => at(c / (cage.cols - 1), r / (cage.rows - 1), t), (cage.layers - 1) * s);
    }
  }
  return new Float32Array(out);
}

/* ------------------------------ bending a model ------------------------------ */

const DELTA = 1e-3;

/**
 * Free-form deformation: every position is found in the rest box as (u, v, w), then the cage surface at (u, v, w) is where it goes
 * (tricubic Catmull-Rom when smooth, else trilinear). A position outside the box continues straight along the surface's slope at the nearest
 * edge, so nothing jumps. The rest cage in gives the same positions out. Returns a NEW array; `positions` is never changed.
 */
export function bendPositions(positions: Float32Array, rest: Cage, cage: Cage, smooth: boolean): Float32Array {
  const out = new Float32Array(positions.length);
  const first = idx(rest, 0, 0, 0);
  const last = idx(rest, rest.cols - 1, rest.rows - 1, rest.layers - 1);
  const o0 = [rest.p[first], rest.p[first + 1], rest.p[first + 2]];
  const span = [rest.p[last] - o0[0], rest.p[last + 1] - o0[1], rest.p[last + 2] - o0[2]];
  // an axis of one layer has no depth: w stays 0
  const inv = span.map((v, k) => (Math.abs(v) > 1e-12 && !(k === 2 && rest.layers < 2) ? 1 / v : 0));
  const a: number[] = [0, 0, 0];
  const b: number[] = [0, 0, 0];
  const uvw = [0, 0, 0];
  for (let i = 0; i < positions.length; i += 3) {
    let outside = false;
    for (let k = 0; k < 3; k++) {
      const t = (positions[i + k] - o0[k]) * inv[k];
      uvw[k] = t;
      if (t < 0 || t > 1) outside = true;
    }
    if (!outside) {
      evalCage(cage, smooth, uvw[0], uvw[1], uvw[2], a);
      out[i] = a[0];
      out[i + 1] = a[1];
      out[i + 2] = a[2];
      continue;
    }
    const cu = Math.min(1, Math.max(0, uvw[0])), cv = Math.min(1, Math.max(0, uvw[1])), cw = Math.min(1, Math.max(0, uvw[2]));
    evalCage(cage, smooth, cu, cv, cw, a);
    let x = a[0], y = a[1], z = a[2];
    const clamped = [cu, cv, cw];
    for (let k = 0; k < 3; k++) {
      const e = uvw[k] - clamped[k];
      if (e === 0) continue;
      // slope of the surface along this axis at the edge, from a step towards the inside
      const toward = clamped[k] >= 0.5 ? -DELTA : DELTA;
      const c2 = [cu, cv, cw];
      c2[k] += toward;
      evalCage(cage, smooth, c2[0], c2[1], c2[2], b);
      const f = e / -toward;
      x += (a[0] - b[0]) * f;
      y += (a[1] - b[1]) * f;
      z += (a[2] - b[2]) * f;
    }
    out[i] = x;
    out[i + 1] = y;
    out[i + 2] = z;
  }
  return out;
}

/**
 * Groups of vertices that share one normal: same place and (nearly) the same original normal, so UV seams do not crease and a cube's hard
 * edges stay hard. `normals` may be omitted (positions alone weld).
 */
export function weldGroups(positions: Float32Array, normals?: Float32Array | null): Uint32Array {
  const n = positions.length / 3;
  const out = new Uint32Array(n);
  const seen = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    let key = `${positions[i * 3]},${positions[i * 3 + 1]},${positions[i * 3 + 2]}`;
    if (normals && normals.length >= (i + 1) * 3) key += `|${Math.round(normals[i * 3] * 20)},${Math.round(normals[i * 3 + 1] * 20)},${Math.round(normals[i * 3 + 2] * 20)}`;
    let g = seen.get(key);
    if (g === undefined) seen.set(key, (g = seen.size));
    out[i] = g;
  }
  return out;
}
