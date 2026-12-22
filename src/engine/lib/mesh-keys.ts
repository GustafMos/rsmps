/**
 * Keyframes for a Mesh Warp mesh: a list of meshes, each at a place in the loop (0..1). Pure: no GPU, no DOM.
 * Also the mapping between a mesh (picture positions 0..1) and a points wire (scene units), the SAME one the picture <-> points nodes use
 * (see pointsFromPixels in lib/points.ts): x = (u - 1/2) * PICTURE_WIDTH, y = (1/2 - v) * PICTURE_WIDTH * height / width, z = 0.
 */
import { makePoints, PICTURE_WIDTH } from './points';
import type { PointsValue } from '../types';
import { meshFor, regularMesh, resampleMesh, type Mesh, type Pt } from './warp';
import { anyCage, cageToParam, resampleCage, type Cage } from './warp3d';

export interface MeshKey {
  /** Place in the loop, 0..1. */
  t: number;
  mesh: Mesh;
}
export type MeshEase = 'smooth' | 'linear' | 'hold';

/** The keys param as a time-sorted list of meshes of exactly cols x rows; anything malformed is dropped. */
export function validMeshKeys(raw: unknown, cols: number, rows: number): MeshKey[] {
  if (!Array.isArray(raw)) return [];
  const out: MeshKey[] = [];
  for (const k of raw) {
    if (!k || typeof k !== 'object') continue;
    const t = (k as { t?: unknown }).t;
    if (typeof t !== 'number' || !Number.isFinite(t)) continue;
    const raw = (k as { mesh?: unknown }).mesh;
    const mesh = meshFor(raw, cols, rows); // a key made for another size is resampled, an empty one is a regular grid
    out.push({ t: Math.min(1, Math.max(0, t)), mesh });
  }
  return out.sort((a, b) => a.t - b.t);
}

const lerpMesh = (a: Mesh, b: Mesh, f: number): Mesh => a.map((row, r) => row.map((p, c) => [p[0] + (b[r][c][0] - p[0]) * f, p[1] + (b[r][c][1] - p[1]) * f] as Pt));

/**
 * The mesh at loop position `t` (0..1). No keys: a regular grid. One key: that mesh, always. Between two keys each point goes from one key's
 * place to the next: `smooth` eases in and out, `linear` goes straight, `hold` stays on the earlier key until the next one. With `wrap` the
 * last key flows back to the first across the loop end (a seamless loop); without it the first / last key is held outside the keys.
 */
export function meshAt(keys: readonly MeshKey[], cols: number, rows: number, t: number, ease: MeshEase = 'smooth', wrap = true): Mesh {
  if (!keys.length) return regularMesh(cols, rows);
  if (keys.length === 1) return keys[0].mesh;
  const first = keys[0];
  const last = keys[keys.length - 1];
  let a: MeshKey;
  let b: MeshKey;
  let ta: number;
  let tb: number;
  let x = t;
  if (t < first.t || t >= last.t) {
    if (!wrap) return t < first.t ? first.mesh : last.mesh;
    // across the loop end: last -> first (+1)
    a = last;
    b = first;
    ta = last.t;
    tb = first.t + 1;
    if (x < first.t) x += 1;
  } else {
    let i = 0;
    while (i + 2 < keys.length && keys[i + 1].t <= t) i++;
    a = keys[i];
    b = keys[i + 1];
    ta = a.t;
    tb = b.t;
  }
  const span = tb - ta;
  if (ease === 'hold' || span <= 1e-9) return a.mesh;
  let f = Math.min(1, Math.max(0, (x - ta) / span));
  if (ease === 'smooth') f = f * f * (3 - 2 * f);
  return lerpMesh(a.mesh, b.mesh, f);
}

/** Put a key at `t`: it replaces the key within `tol`, otherwise a new key is inserted. */
export function withMeshKey(keys: readonly MeshKey[], t: number, mesh: Mesh, tol: number): MeshKey[] {
  const i = keys.findIndex((k) => Math.abs(k.t - t) <= tol);
  if (i >= 0) return keys.map((k, j) => (j === i ? { t: k.t, mesh } : k));
  return [...keys, { t, mesh }].sort((a, b) => a.t - b.t);
}

/** Index of the key at `t` (within `tol`), or -1. */
export const meshKeyIndexAt = (keys: readonly { t: number }[], t: number, tol: number): number => keys.findIndex((k) => Math.abs(k.t - t) <= tol);

/** Every key on a new grid of cols x rows (the shape of each is kept). */
export const resampleMeshKeys = (keys: readonly MeshKey[], cols: number, rows: number): MeshKey[] => keys.map((k) => ({ t: k.t, mesh: resampleMesh(k.mesh, cols, rows) }));

/** The keys as the plain json the node stores. */
export const meshKeysToJson = (keys: readonly MeshKey[]): { t: number; mesh: number[][][] }[] => keys.map((k) => ({ t: k.t, mesh: k.mesh.map((row) => row.map((p) => [p[0], p[1]])) }));

/**
 * A mesh as points, row by row (point k = row floor(k / cols), column k % cols), in scene units. `aspect` = picture height / width.
 * The result says it comes from a picture of that shape, so a Mesh Warp reading it maps back with the same aspect.
 */
export function meshToPoints(mesh: Mesh, aspect: number): PointsValue {
  const cols = mesh[0].length;
  const rows = mesh.length;
  const P = new Float32Array(cols * rows * 3);
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 1;
  let k = 0;
  for (const row of mesh) {
    for (const p of row) {
      P[k * 3] = (p[0] - 0.5) * PICTURE_WIDTH;
      P[k * 3 + 1] = (0.5 - p[1]) * PICTURE_WIDTH * a;
      k++;
    }
  }
  const h = Math.max(1, Math.round(1000 * a));
  return makePoints(P, {}, { from: { kind: 'picture', width: 1000, height: h, step: 1 } });
}

/** Points back to a rows x cols mesh (picture positions), or null when the count is not cols x rows. `aspect` = picture height / width. */
export function pointsToMesh(points: { count: number; P: Float32Array }, cols: number, rows: number, aspect: number): Mesh | null {
  if (points.count !== cols * rows || points.P.length < cols * rows * 3) return null;
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 1;
  const out: Mesh = [];
  for (let r = 0; r < rows; r++) {
    const row: Pt[] = [];
    for (let c = 0; c < cols; c++) {
      const k = r * cols + c;
      row.push([points.P[k * 3] / PICTURE_WIDTH + 0.5, 0.5 - points.P[k * 3 + 1] / (PICTURE_WIDTH * a)]);
    }
    out.push(row);
  }
  return out;
}

/** The aspect (height / width) of the picture a points value came from, when it says so. */
export const pointsAspect = (points: { from?: { kind: string; width?: number; height?: number } }): number | null => {
  const f = points.from;
  return f && f.kind === 'picture' && f.width && f.height ? f.height / f.width : null;
};

/* ------------------------------ 3D cages (Mesh Warp 3D) ------------------------------ */

/**
 * A key of a 3D cage: a place in the loop and the cage (x y z in scene units, order layer, row, column). Stored as the nested
 * [layer][row][column][x, y, z] json (4 deep; a 2D key is 3 deep), so the same Mesh Keyframes node holds either.
 */
export interface CageKey {
  t: number;
  cage: Cage;
}

/** Do these raw keys hold 3D cages? (A cage is nested one level deeper than a 2D mesh.) */
export function keysAre3d(raw: unknown): boolean {
  if (!Array.isArray(raw)) return false;
  for (const k of raw) {
    const m = k && typeof k === 'object' ? (k as { mesh?: unknown }).mesh : undefined;
    if (Array.isArray(m) && Array.isArray(m[0]) && Array.isArray(m[0][0]) && Array.isArray(m[0][0][0])) return true;
  }
  return false;
}

/** The keys param as a time-sorted list of cages of exactly cols x rows x layers (a cage made for another size is resampled); malformed ones are dropped. */
export function validCageKeys(raw: unknown, cols: number, rows: number, layers: number): CageKey[] {
  if (!Array.isArray(raw)) return [];
  const out: CageKey[] = [];
  for (const k of raw) {
    if (!k || typeof k !== 'object') continue;
    const t = (k as { t?: unknown }).t;
    if (typeof t !== 'number' || !Number.isFinite(t)) continue;
    const cage = anyCage((k as { mesh?: unknown }).mesh);
    if (!cage) continue;
    const fits = cage.cols === cols && cage.rows === rows && cage.layers === layers;
    out.push({ t: Math.min(1, Math.max(0, t)), cage: fits ? cage : resampleCage(cage, cols, rows, layers) });
  }
  return out.sort((a, b) => a.t - b.t);
}

const lerpCage = (a: Cage, b: Cage, f: number): Cage => ({ cols: a.cols, rows: a.rows, layers: a.layers, p: a.p.map((v, i) => v + (b.p[i] - v) * f) });

/** The cage at loop position `t`: the same keys, ease and loop rules as `meshAt`, applied to every coordinate. No keys: null (the caller's rest cage). */
export function cageAt(keys: readonly CageKey[], t: number, ease: MeshEase = 'smooth', wrap = true): Cage | null {
  if (!keys.length) return null;
  if (keys.length === 1) return keys[0].cage;
  const first = keys[0];
  const last = keys[keys.length - 1];
  let a: CageKey;
  let b: CageKey;
  let ta: number;
  let tb: number;
  let x = t;
  if (t < first.t || t >= last.t) {
    if (!wrap) return t < first.t ? first.cage : last.cage;
    a = last;
    b = first;
    ta = last.t;
    tb = first.t + 1;
    if (x < first.t) x += 1;
  } else {
    let i = 0;
    while (i + 2 < keys.length && keys[i + 1].t <= t) i++;
    a = keys[i];
    b = keys[i + 1];
    ta = a.t;
    tb = b.t;
  }
  const span = tb - ta;
  if (ease === 'hold' || span <= 1e-9) return a.cage;
  let f = Math.min(1, Math.max(0, (x - ta) / span));
  if (ease === 'smooth') f = f * f * (3 - 2 * f);
  return lerpCage(a.cage, b.cage, f);
}

/** Put a cage key at `t`: it replaces the key within `tol`, otherwise a new key is inserted. */
export function withCageKey(keys: readonly CageKey[], t: number, cage: Cage, tol: number): CageKey[] {
  const i = keys.findIndex((k) => Math.abs(k.t - t) <= tol);
  if (i >= 0) return keys.map((k, j) => (j === i ? { t: k.t, cage } : k));
  return [...keys, { t, cage }].sort((a, b) => a.t - b.t);
}

/** Every cage key on a new grid (the shape of each is kept). */
export const resampleCageKeys = (keys: readonly CageKey[], cols: number, rows: number, layers: number): CageKey[] => keys.map((k) => ({ t: k.t, cage: resampleCage(k.cage, cols, rows, layers) }));

/** The cage keys as the plain json the node stores. */
export const cageKeysToJson = (keys: readonly CageKey[]): { t: number; mesh: number[][][][] }[] => keys.map((k) => ({ t: k.t, mesh: cageToParam(k.cage) }));

/** A cage as points, as they are (x y z in scene units, order layer, row, column): what Mesh Warp 3D's Cage input reads. */
export const cageToPoints = (cage: Cage): PointsValue => makePoints(Float32Array.from(cage.p), {});
