/**
 * The Points wire's helpers (docs/ENGINE.md "Points wire"): build a PointsValue, read and add named values, and turn models, paths,
 * landscapes and pictures into points and back. Pure CPU maths on Float32Arrays (a loop over the points never allocates per point), so
 * a million points stay fast. Drawing them is on the GPU (nodes/points/draw-points.node.ts).
 *
 * Positions are scene units, y up. A picture becomes points standing upright, 4 units wide, centred on the origin, z = 0.
 */
import type { ImageValue, MaskValue, ModelPart, ModelValue, PathValue, PointAttr, PointsValue, TerrainValue } from '../types';
import { computeBounds, computeNormals, DEFAULT_MATERIAL, type ModelGroup, type ParsedModel } from './gen-model';
import { PATH_SAMPLES, resampleEven } from './path';
import { mulberry32 } from './prng';
import { readHeights } from './terrain-export-run';

/** A picture made into points is this wide in scene units. */
export const PICTURE_WIDTH = 4;
/** Most points a picture makes by default (the step is raised until it fits). */
export const PICTURE_POINT_BUDGET = 250_000;
/** Most small shapes "a small shape per point" builds. */
export const MAX_SHAPE_POINTS = 20_000;
/** Most points per side a landscape is read at (200 x 200 = 40 000 points). */
export const TERRAIN_GRID = 200;

type AttrSize = 1 | 2 | 3 | 4;
type Vec3 = [number, number, number];
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** A Points value from positions (and optional named values and extras: tris, from, key). */
export function makePoints(P: Float32Array, attrs: Record<string, PointAttr> = {}, extra: Partial<Omit<PointsValue, 'kind' | 'count' | 'P' | 'attrs'>> = {}): PointsValue {
  return { kind: 'points', count: Math.floor(P.length / 3), P, attrs, ...extra };
}

/** A named value of the points, or undefined. */
export function attr(points: PointsValue, name: string): PointAttr | undefined {
  return points.attrs[name];
}

/** A new value with `name` set (or replaced). `data` must be `count * size` long. The old value is untouched. */
export function withAttr(points: PointsValue, name: string, size: AttrSize, data: Float32Array): PointsValue {
  if (data.length !== points.count * size) throw new Error(`Points: "${name}" needs ${points.count * size} numbers (${points.count} points x ${size}), got ${data.length}.`);
  const { key: _key, gpu: _gpu, ...rest } = points; // the card's copy no longer matches
  return { ...rest, attrs: { ...points.attrs, [name]: { size, data } } };
}

export interface PointsBounds {
  min: Vec3;
  max: Vec3;
  center: Vec3;
  /** Half the longest side. */
  radius: number;
}

/** The box around all points (all zeros when there are none). */
export function pointsBounds(points: PointsValue): PointsBounds {
  const { P, count } = points;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < count * 3; i += 3) {
    const x = P[i], y = P[i + 1], z = P[i + 2];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  if (!count) return { min: [0, 0, 0], max: [0, 0, 0], center: [0, 0, 0], radius: 0 };
  return {
    min: [x0, y0, z0],
    max: [x1, y1, z1],
    center: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    radius: Math.max(x1 - x0, y1 - y0, z1 - z0) / 2,
  };
}

/** How far apart neighbouring points are, roughly (scene units): the size a dot needs to touch its neighbours. */
export function pointSpacing(points: PointsValue, box?: PointsBounds): number {
  if (points.count < 2) return 0.1;
  const b = box ?? pointsBounds(points);
  const d = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]].sort((a, c) => c - a);
  const n = points.count;
  const tiny = Math.max(d[0] * 0.02, 1e-9);
  const s = d[1] < tiny ? d[0] / n : d[2] < tiny ? Math.sqrt((d[0] * d[1]) / n) : Math.cbrt((d[0] * d[1] * d[2]) / n);
  return s > 0 && isFinite(s) ? s : 0.1;
}

/** The size (scene units) a point is drawn at when it has no `size` value: a bit under the spacing between points. */
export function defaultPointSize(points: PointsValue, box?: PointsBounds): number {
  return Math.max(0.002, 0.8 * pointSpacing(points, box));
}

/* ------------------------------------------------------------------------------------------ */
/* Models                                                                                       */
/* ------------------------------------------------------------------------------------------ */

/** The base colour (straight rgba) of each vertex's material, or null when every material is plain white. */
function vertexMaterialColors(mesh: ParsedModel): Float32Array | null {
  const mats = mesh.materials;
  if (!mats.length || !mesh.groups.length) return null;
  let any = false;
  for (const m of mats) if (m.baseColor[0] !== 1 || m.baseColor[1] !== 1 || m.baseColor[2] !== 1 || m.baseColor[3] !== 1) any = true;
  if (!any) return null;
  const out = new Float32Array(mesh.vertexCount * 4).fill(1);
  const idx = mesh.indices;
  for (const g of mesh.groups) {
    const c = (mats[g.material] ?? mats[0]).baseColor;
    for (let k = g.start; k < g.start + g.count; k++) {
      const v = idx[k] * 4;
      out[v] = c[0];
      out[v + 1] = c[1];
      out[v + 2] = c[2];
      out[v + 3] = c[3];
    }
  }
  return out;
}

/** Every part of a model as points: positions after each part's matrix, colour (vertex colour x material colour), normal and uv. */
export function pointsFromModel(model: ModelValue): PointsValue {
  let total = 0;
  let idxCount = 0;
  for (const p of model.parts) {
    if (p.liquid || p.mesh.vertexCount === 0) continue;
    total += p.mesh.vertexCount;
    idxCount += p.mesh.indices.length;
  }
  const P = new Float32Array(total * 3);
  const N = new Float32Array(total * 3);
  const Cd = new Float32Array(total * 4);
  const uv = new Float32Array(total * 2);
  const tris = new Uint32Array(idxCount);
  const ranges: [number, number][] = [];
  let hasUV = false;
  let at = 0;
  let ti = 0;
  for (const part of model.parts) {
    if (part.liquid || part.mesh.vertexCount === 0) {
      ranges.push([at, 0]);
      continue;
    }
    const mesh = part.mesh;
    const m = part.matrix.length === 16 ? part.matrix : IDENTITY;
    const n = mesh.vertexCount;
    // normals move with the inverse transpose of the upper 3x3 (its cofactors); for a plain turn it is the same as the matrix
    const [a, b, c, d, e, f, g, h, i] = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
    const c00 = e * i - f * h, c01 = f * g - d * i, c02 = d * h - e * g;
    const c10 = c * h - b * i, c11 = a * i - c * g, c12 = b * g - a * h;
    const c20 = b * f - c * e, c21 = c * d - a * f, c22 = a * e - b * d;
    const base = vertexMaterialColors(mesh);
    const src = mesh.positions;
    const nor = mesh.normals;
    const col = mesh.colors;
    const useCol = mesh.hasColors && col.length >= n * 4;
    const useNor = nor.length >= n * 3;
    const plain = mesh.materials[0] ?? DEFAULT_MATERIAL;
    // the part's own Color setting (3D Object, Model In): 'override' = one flat color, 'tint' = multiplies the file colors
    const tm = part.tint?.mode, tc = part.tint?.color;
    for (let v = 0; v < n; v++) {
      const x = src[v * 3], y = src[v * 3 + 1], z = src[v * 3 + 2];
      const o = (at + v) * 3;
      P[o] = m[0] * x + m[4] * y + m[8] * z + m[12];
      P[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      P[o + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      if (useNor) {
        const nx = nor[v * 3], ny = nor[v * 3 + 1], nz = nor[v * 3 + 2];
        const rx = c00 * nx + c10 * ny + c20 * nz, ry = c01 * nx + c11 * ny + c21 * nz, rz = c02 * nx + c12 * ny + c22 * nz;
        const l = Math.hypot(rx, ry, rz) || 1;
        N[o] = rx / l;
        N[o + 1] = ry / l;
        N[o + 2] = rz / l;
      } else N[o + 1] = 1;
      const q = (at + v) * 4;
      let r = useCol ? col[v * 4] / 255 : 1, gg = useCol ? col[v * 4 + 1] / 255 : 1, bb = useCol ? col[v * 4 + 2] / 255 : 1, aa = useCol ? col[v * 4 + 3] / 255 : 1;
      if (base) {
        r *= base[v * 4];
        gg *= base[v * 4 + 1];
        bb *= base[v * 4 + 2];
        aa *= base[v * 4 + 3];
      } else if (!useCol) {
        r = plain.baseColor[0];
        gg = plain.baseColor[1];
        bb = plain.baseColor[2];
        aa = plain.baseColor[3];
      }
      if (tc && tm === 'override') {
        r = tc[0];
        gg = tc[1];
        bb = tc[2];
        aa = tc[3];
      } else if (tc && tm === 'tint') {
        r *= tc[0];
        gg *= tc[1];
        bb *= tc[2];
        aa *= tc[3];
      }
      Cd[q] = r;
      Cd[q + 1] = gg;
      Cd[q + 2] = bb;
      Cd[q + 3] = aa;
      if (mesh.hasUVs) {
        uv[(at + v) * 2] = mesh.uvs[v * 2];
        uv[(at + v) * 2 + 1] = mesh.uvs[v * 2 + 1];
        hasUV = true;
      }
    }
    const idx = mesh.indices;
    for (let k = 0; k < idx.length; k++) tris[ti + k] = idx[k] + at;
    ti += idx.length;
    ranges.push([at, n]);
    at += n;
  }
  const attrs: Record<string, PointAttr> = { Cd: { size: 4, data: Cd }, N: { size: 3, data: N } };
  if (hasUV) attrs.uv = { size: 2, data: uv };
  return makePoints(P, attrs, { tris, from: { kind: 'model', model, ranges } });
}

/** A model part with the points' positions: scene space, identity matrix, normals worked out again. */
function rebuiltPart(part: ModelPart, points: PointsValue, first: number, n: number, hasCd: boolean): ModelPart {
  const old = part.mesh;
  const positions = points.P.slice(first * 3, (first + n) * 3);
  const normals = computeNormals(positions, old.indices);
  const { rig: _r, skin: _s, clips: _c, morph: _m, liveKey: _l, liveColors: _lc, ...rest } = old;
  let colors = old.colors;
  let materials = old.materials;
  let hasColors = old.hasColors;
  const cd = points.attrs.Cd;
  if (hasCd && cd && cd.size === 4) {
    // Cd already holds the vertex colour times the material colour, so the material colour goes to white
    colors = new Uint8Array(n * 4);
    for (let k = 0; k < n * 4; k++) colors[k] = Math.round(Math.min(1, Math.max(0, cd.data[first * 4 + k])) * 255);
    materials = old.materials.map((mt) => ({ ...mt, baseColor: [1, 1, 1, 1] as [number, number, number, number] }));
    hasColors = true;
  }
  const mesh: ParsedModel = { ...rest, positions, normals, colors, materials, hasColors, bounds: computeBounds(positions), vertexCount: n };
  const { lod: _lod, body: _b, ...partRest } = part;
  return { ...partRest, mesh, matrix: IDENTITY.slice() };
}

/** An octahedron (6 corners, 8 faces): the cheapest small shape, and it reads as a round dot from afar. */
const OCTA_V = [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1];
const OCTA_I = [0, 2, 4, 2, 1, 4, 1, 3, 4, 3, 0, 4, 2, 0, 5, 1, 2, 5, 3, 1, 5, 0, 3, 5];

export interface ShapeOptions {
  /** Size of each shape in scene units; 0 or missing = the point's `size` value, else about the spacing between points. */
  size?: number;
}

/** One small octahedron per point (at most MAX_SHAPE_POINTS), with the point's colour. */
function shapesFromPoints(points: PointsValue, opts: ShapeOptions): { model: ModelValue; note: string } {
  const used = Math.min(points.count, MAX_SHAPE_POINTS);
  const note = points.count > used ? `only the first ${used.toLocaleString('en-US')} of ${points.count.toLocaleString('en-US')} points became shapes` : '';
  const fallback = defaultPointSize(points);
  const sizeAttr = points.attrs.size;
  const cd = points.attrs.Cd;
  const positions = new Float32Array(used * 18);
  const normals = new Float32Array(used * 18);
  const colors = new Uint8Array(used * 24).fill(255);
  const indices = new Uint32Array(used * 24);
  for (let p = 0; p < used; p++) {
    const s = (opts.size && opts.size > 0 ? opts.size : sizeAttr ? sizeAttr.data[p] : fallback) / 2;
    const cx = points.P[p * 3], cy = points.P[p * 3 + 1], cz = points.P[p * 3 + 2];
    for (let k = 0; k < 6; k++) {
      const o = (p * 6 + k) * 3;
      positions[o] = cx + OCTA_V[k * 3] * s;
      positions[o + 1] = cy + OCTA_V[k * 3 + 1] * s;
      positions[o + 2] = cz + OCTA_V[k * 3 + 2] * s;
      normals[o] = OCTA_V[k * 3];
      normals[o + 1] = OCTA_V[k * 3 + 1];
      normals[o + 2] = OCTA_V[k * 3 + 2];
      if (cd) for (let c = 0; c < 4; c++) colors[(p * 6 + k) * 4 + c] = Math.round(Math.min(1, Math.max(0, cd.data[p * 4 + c])) * 255);
    }
    for (let k = 0; k < 24; k++) indices[p * 24 + k] = OCTA_I[k] + p * 6;
  }
  const mesh: ParsedModel = {
    positions, normals, uvs: new Float32Array(used * 12), colors, indices,
    groups: [{ start: 0, count: indices.length, material: 0 }],
    materials: [{ ...DEFAULT_MATERIAL, baseColor: [1, 1, 1, 1] }],
    bounds: computeBounds(positions), vertexCount: used * 6, triangleCount: used * 8, hasUVs: false, hasColors: !!cd, notes: note ? [note] : [],
  };
  return { model: { kind: 'model', parts: used ? [{ mesh, matrix: IDENTITY.slice(), shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] } }] : [] }, note };
}

/** One surface mesh from points that have faces (a landscape). */
function surfaceFromPoints(points: PointsValue): ModelValue {
  const positions = points.P.slice(0, points.count * 3);
  const indices = points.tris!;
  const normals = computeNormals(positions, indices);
  const cd = points.attrs.Cd;
  const colors = new Uint8Array(points.count * 4).fill(255);
  if (cd && cd.size === 4) for (let k = 0; k < colors.length; k++) colors[k] = Math.round(Math.min(1, Math.max(0, cd.data[k])) * 255);
  const groups: ModelGroup[] = [{ start: 0, count: indices.length, material: 0 }];
  const mesh: ParsedModel = {
    positions, normals, uvs: new Float32Array(points.count * 2), colors, indices: indices.slice(), groups,
    materials: [{ ...DEFAULT_MATERIAL, baseColor: [1, 1, 1, 1], doubleSided: true }],
    bounds: computeBounds(positions), vertexCount: points.count, triangleCount: indices.length / 3, hasUVs: false, hasColors: !!cd, notes: [],
  };
  return { kind: 'model', parts: [{ mesh, matrix: IDENTITY.slice(), shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] } }] };
}

/**
 * Points back into a 3D model, and a note when something was left out. From a model: the same parts with the moved points (as long as
 * the point count did not change). From a landscape: one surface. Otherwise one small shape per point (at most MAX_SHAPE_POINTS).
 */
export function pointsToModelNote(points: PointsValue, opts: ShapeOptions = {}): { model: ModelValue; note: string } {
  const from = points.from;
  if (from?.kind === 'model') {
    const total = from.ranges.reduce((s, r) => s + r[1], 0);
    if (total === points.count) {
      const hasCd = !!points.attrs.Cd;
      const parts = from.model.parts.map((part, i) => {
        const [first, n] = from.ranges[i] ?? [0, 0];
        return n > 0 && n === part.mesh.vertexCount && !part.liquid ? rebuiltPart(part, points, first, n, hasCd) : part;
      });
      return { model: { kind: 'model', parts }, note: '' };
    }
  }
  // faces without a source (Surface from Points makes them) or a landscape's faces: one surface
  if ((from?.kind === 'terrain' || !from) && points.tris && points.tris.length >= 3) return { model: surfaceFromPoints(points), note: '' };
  return shapesFromPoints(points, opts);
}

export function pointsToModel(points: PointsValue, opts: ShapeOptions = {}): ModelValue {
  return pointsToModelNote(points, opts).model;
}

/* ------------------------------------------------------------------------------------------ */
/* Paths                                                                                        */
/* ------------------------------------------------------------------------------------------ */

/** The samples of a path as points, in order (`id` counts 0, 1, 2 ...). */
export function pointsFromPath(path: PathValue): PointsValue {
  const n = path.pts.length;
  const P = new Float32Array(n * 3);
  const id = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    P[i * 3] = path.pts[i][0];
    P[i * 3 + 1] = path.pts[i][1];
    P[i * 3 + 2] = path.pts[i][2];
    id[i] = i;
  }
  return makePoints(P, { id: { size: 1, data: id } }, { from: { kind: 'path', closed: path.closed } });
}

/** Points joined in order into a path. Closed when they came from a closed path. Spacing is made even again when it is not. */
export function pointsToPath(points: PointsValue, closed?: boolean): PathValue {
  const isClosed = closed ?? (points.from?.kind === 'path' ? points.from.closed : false);
  const n = points.count;
  let pts: Vec3[] = [];
  for (let i = 0; i < n; i++) pts.push([points.P[i * 3], points.P[i * 3 + 1], points.P[i * 3 + 2]]);
  if (n === 0) return { kind: 'path', pts: [], closed: isClosed, length: 0 };
  if (n === 1) return { kind: 'path', pts: [pts[0], [...pts[0]] as Vec3], closed: false, length: 0 };
  let min = Infinity;
  let max = 0;
  let length = 0;
  const segs = isClosed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    length += d;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  // spacing already even (within 5%)? keep the points exactly; else space them evenly again (a path wire must be)
  if (!(max <= min * 1.05 + 1e-9) || n > 4096) {
    const r = resampleEven(pts, isClosed, n > 4096 ? 4096 : Math.max(n, 2));
    pts = r.pts;
    length = r.length;
  }
  return { kind: 'path', pts, closed: isClosed, length };
}

/* ------------------------------------------------------------------------------------------ */
/* Landscapes                                                                                   */
/* ------------------------------------------------------------------------------------------ */

export interface HeightGrid {
  /** Heights 0..1 (the landscape texture's r + g), row 0 = the far edge, `size` x `size`. */
  heights: Float32Array;
  size: number;
}
export interface TerrainPlace {
  width: number;
  height: number;
  moveX: number;
  moveY: number;
  moveZ: number;
}
/** Where a landscape sits when nothing placed it: the Terrain 3D node's own defaults. */
export const DEFAULT_TERRAIN_PLACE: TerrainPlace = { width: 6, height: 1.5, moveX: 0, moveY: 0, moveZ: 0 };
/** The land's lowest ground in scene units (the same as lib/terrain-render.ts TERRAIN_BASE_Y). */
export const TERRAIN_BASE_Y = -1.5;

/** A grid of points over a height map (pure, no GPU). Row 0 of the heights is the far edge (+z). Keeps the faces between neighbours. */
export function pointsFromHeights(grid: HeightGrid, place: TerrainPlace = DEFAULT_TERRAIN_PLACE, maxSide = TERRAIN_GRID): PointsValue {
  const { heights, size } = grid;
  const stride = Math.max(1, Math.ceil(size / Math.max(2, maxSide)));
  const cols = Math.max(2, Math.floor(size / stride));
  const rows = cols;
  const n = cols * rows;
  const P = new Float32Array(n * 3);
  const Cd = new Float32Array(n * 4);
  const baseY = TERRAIN_BASE_Y + place.moveY;
  for (let j = 0; j < rows; j++) {
    const ty = Math.min(size - 1, Math.floor((j + 0.5) * (size / rows)));
    for (let i = 0; i < cols; i++) {
      const tx = Math.min(size - 1, Math.floor((i + 0.5) * (size / cols)));
      const h = heights[ty * size + tx];
      const o = (j * cols + i) * 3;
      P[o] = place.moveX + ((i + 0.5) / cols - 0.5) * place.width;
      P[o + 1] = baseY + h * place.height;
      P[o + 2] = place.moveZ + (0.5 - (j + 0.5) / rows) * place.width;
      // a plain colour by height: green low land, brown hills, white peaks
      const t = Math.min(1, Math.max(0, h));
      const q = (j * cols + i) * 4;
      if (t < 0.5) {
        const k = t / 0.5;
        Cd[q] = 0.25 + 0.3 * k;
        Cd[q + 1] = 0.55 - 0.1 * k;
        Cd[q + 2] = 0.22 + 0.05 * k;
      } else {
        const k = (t - 0.5) / 0.5;
        Cd[q] = 0.55 + 0.4 * k;
        Cd[q + 1] = 0.45 + 0.5 * k;
        Cd[q + 2] = 0.27 + 0.65 * k;
      }
      Cd[q + 3] = 1;
    }
  }
  const tris = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let k = 0;
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
      tris[k++] = a; tris[k++] = b; tris[k++] = c;
      tris[k++] = b; tris[k++] = d; tris[k++] = c;
    }
  }
  const N = computeNormals(P, tris);
  const spacing = place.width / cols;
  return makePoints(P, { Cd: { size: 4, data: Cd }, N: { size: 3, data: N }, size: { size: 1, data: new Float32Array(n).fill(spacing) } }, { tris, from: { kind: 'terrain', cols, rows, size, place: { ...place } } });
}

/** Where a terrain value sits, in the Terrain 3D node's numbers. */
export const terrainPlace = (t: TerrainValue): TerrainPlace => t.place ?? DEFAULT_TERRAIN_PLACE;

/** A landscape as a grid of points (at most `maxSide` per side). Reads the heights back from the GPU (`gpu` is the engine's Gpu). */
export async function pointsFromTerrain(gpu: { facade(): unknown }, terrain: TerrainValue, maxSide = TERRAIN_GRID): Promise<PointsValue> {
  const heights = await readHeights(gpu.facade() as Parameters<typeof readHeights>[0], terrain.texture, terrain.size);
  return pointsFromHeights({ heights, size: terrain.size }, terrainPlace(terrain), maxSide);
}

/* ------------------------------------------------------------------------------------------ */
/* Pictures                                                                                     */
/* ------------------------------------------------------------------------------------------ */

/** The smallest step (pixels between points) that keeps a picture under `budget` points. */
export function pictureStep(width: number, height: number, budget = PICTURE_POINT_BUDGET): number {
  return Math.max(1, Math.ceil(Math.sqrt((width * height) / budget)));
}

/**
 * The shape of a picture as a yes/no mask (row 0 = top): where it has transparency, the shape is its alpha; a picture with no transparency
 * at all is a shape by brightness instead. `fromBrightness` says which one was used (the nodes tell the user).
 */
export function pictureMask(data: Uint8ClampedArray, width: number, height: number): { solid: Uint8Array; fromBrightness: boolean } {
  const n = width * height;
  let fromBrightness = true;
  for (let i = 0; i < n; i++) {
    if (data[i * 4 + 3] < 250) {
      fromBrightness = false;
      break;
    }
  }
  const solid = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const s = i * 4;
    if (fromBrightness) solid[i] = 0.2126 * data[s] + 0.7152 * data[s + 1] + 0.0722 * data[s + 2] > 127 ? 1 : 0;
    else solid[i] = data[s + 3] > 127 ? 1 : 0;
  }
  return { solid, fromBrightness };
}

/** Which pixels of a picture become points. */
export type PicturePlaces = 'all' | 'edges' | 'top';

/** Pixels of the shape's border (solid with a non-solid or outside 4-neighbour) and the outward direction there (unit, x right, y up). Pure. */
export function pictureEdgePixels(solid: Uint8Array, width: number, height: number, radius: number): { index: Int32Array; nx: Float32Array; ny: Float32Array } {
  const r = Math.max(1, Math.round(radius));
  // box blur of the mask (separable, with running sums): its slope points into the shape
  const a = new Float32Array(width * height);
  const b = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    let sum = 0;
    for (let x = -r; x <= r; x++) sum += x >= 0 && x < width ? solid[y * width + x] : 0;
    for (let x = 0; x < width; x++) {
      a[y * width + x] = sum;
      const out = x - r;
      const inn = x + r + 1;
      if (out >= 0) sum -= solid[y * width + out];
      if (inn < width) sum += solid[y * width + inn];
    }
  }
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let y = -r; y <= r; y++) sum += y >= 0 && y < height ? a[y * width + x] : 0;
    for (let y = 0; y < height; y++) {
      b[y * width + x] = sum;
      const out = y - r;
      const inn = y + r + 1;
      if (out >= 0) sum -= a[out * width + x];
      if (inn < height) sum += a[inn * width + x];
    }
  }
  const at = (x: number, y: number) => b[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))];
  const sol = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : solid[y * width + x]);
  const index: number[] = [];
  const nx: number[] = [];
  const ny: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!solid[y * width + x]) continue;
      if (sol(x - 1, y) && sol(x + 1, y) && sol(x, y - 1) && sol(x, y + 1)) continue;
      const gx = -(at(x + 1, y) - at(x - 1, y));
      const gy = at(x, y + 1) - at(x, y - 1); // rows grow downward: more shape below = outward is UP (world y), so no sign flip
      const l = Math.hypot(gx, gy);
      if (l < 1e-6) continue;
      index.push(y * width + x);
      nx.push(gx / l);
      ny.push(gy / l);
    }
  }
  return { index: Int32Array.from(index), nx: Float32Array.from(nx), ny: Float32Array.from(ny) };
}

/** An outward direction counts as "facing up" when its up part is at least this. */
export const TOP_EDGE_UP = 0.5;

/**
 * Points from straight RGBA8 pixels (row 0 = top): one per `step` pixels, skipping fully clear pixels. Pure (no GPU).
 * `places` 'edges' / 'top': only along the border of the picture's shape (see pictureMask), about one point every `step` pixels along it, each
 * with `N` = the outward direction (z = 0); 'top' keeps only the border that faces up.
 */
export function pointsFromPixels(data: Uint8ClampedArray, width: number, height: number, step: number, places: PicturePlaces = 'all'): PointsValue {
  const st = Math.max(1, step); // may be a fraction (a preview of the picture): the grid stays where it is at full size
  const unit = PICTURE_WIDTH / width;
  const from = { kind: 'picture' as const, width, height, step: st };
  if (places !== 'all') return edgePoints(data, width, height, st, places === 'top', unit, from);
  const cols = Math.ceil(width / st);
  const rows = Math.ceil(height / st);
  const maxN = cols * rows;
  const P = new Float32Array(maxN * 3);
  const Cd = new Float32Array(maxN * 4);
  const uv = new Float32Array(maxN * 2);
  let n = 0;
  for (let r = 0; r < rows; r++) {
    const py = Math.min(height - 1, Math.floor(r * st + st / 2));
    for (let c = 0; c < cols; c++) {
      const px = Math.min(width - 1, Math.floor(c * st + st / 2));
      const s = (py * width + px) * 4;
      if (data[s + 3] === 0) continue;
      P[n * 3] = (px + 0.5 - width / 2) * unit;
      P[n * 3 + 1] = (height / 2 - (py + 0.5)) * unit;
      Cd[n * 4] = data[s] / 255;
      Cd[n * 4 + 1] = data[s + 1] / 255;
      Cd[n * 4 + 2] = data[s + 2] / 255;
      Cd[n * 4 + 3] = data[s + 3] / 255;
      uv[n * 2] = (px + 0.5) / width;
      uv[n * 2 + 1] = (py + 0.5) / height;
      n++;
    }
  }
  const sizeData = new Float32Array(n).fill(st * unit);
  return makePoints(P.slice(0, n * 3), { Cd: { size: 4, data: Cd.slice(0, n * 4) }, size: { size: 1, data: sizeData }, uv: { size: 2, data: uv.slice(0, n * 2) } }, { from });
}

function edgePoints(data: Uint8ClampedArray, width: number, height: number, st: number, topOnly: boolean, unit: number, from: NonNullable<PointsValue['from']>): PointsValue {
  const { solid } = pictureMask(data, width, height);
  const e = pictureEdgePixels(solid, width, height, Math.max(2, st));
  // one point per cell of `st` pixels: the border pixel nearest the cell's centre
  const cols = Math.ceil(width / st);
  const best = new Map<number, number>();
  const bestD = new Map<number, number>();
  for (let k = 0; k < e.index.length; k++) {
    if (topOnly && e.ny[k] < TOP_EDGE_UP) continue;
    const px = e.index[k] % width;
    const py = (e.index[k] - px) / width;
    const cell = Math.floor(py / st) * cols + Math.floor(px / st);
    const d = Math.hypot(px - (Math.floor(px / st) * st + st / 2), py - (Math.floor(py / st) * st + st / 2));
    if (d < (bestD.get(cell) ?? Infinity)) {
      best.set(cell, k);
      bestD.set(cell, d);
    }
  }
  const chosen = [...best.entries()].sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  const n = chosen.length;
  const P = new Float32Array(n * 3);
  const N = new Float32Array(n * 3);
  const Cd = new Float32Array(n * 4);
  const uv = new Float32Array(n * 2);
  chosen.forEach((k, j) => {
    const px = e.index[k] % width;
    const py = (e.index[k] - px) / width;
    const s = e.index[k] * 4;
    P[j * 3] = (px + 0.5 - width / 2) * unit;
    P[j * 3 + 1] = (height / 2 - (py + 0.5)) * unit;
    N[j * 3] = e.nx[k];
    N[j * 3 + 1] = e.ny[k];
    // fully clear pixels cannot be on the border; a picture without transparency keeps its own colour
    Cd[j * 4] = data[s] / 255;
    Cd[j * 4 + 1] = data[s + 1] / 255;
    Cd[j * 4 + 2] = data[s + 2] / 255;
    Cd[j * 4 + 3] = data[s + 3] / 255;
    uv[j * 2] = (px + 0.5) / width;
    uv[j * 2 + 1] = (py + 0.5) / height;
  });
  return makePoints(P, { N: { size: 3, data: N }, Cd: { size: 4, data: Cd }, size: { size: 1, data: new Float32Array(n).fill(st * unit) }, uv: { size: 2, data: uv } }, { from });
}

/** A picture as points: one per `step` pixels (0 = as small a step as keeps it under about 250 000). Reads the picture back from the GPU. */
export async function pointsFromPicture(gpu: { read(image: { texture: GPUTexture; width: number; height: number }, straight?: boolean): Promise<Uint8ClampedArray> }, image: ImageValue, step = 0, places: PicturePlaces = 'all'): Promise<PointsValue> {
  const st = step >= 1 ? step : pictureStep(image.width, image.height);
  const data = await gpu.read(image, true);
  return pointsFromPixels(data, image.width, image.height, st, places);
}

/**
 * A mask as points: like a picture (one per `step` pixels, upright, 4 wide), each with a grey `Cd` and a `mask` value 0..1. Black pixels
 * make no point. `data` is the mask's RGBA8 as it is stored (value in red). Pure.
 */
export function pointsFromMaskPixels(data: Uint8ClampedArray, width: number, height: number, step: number): PointsValue {
  const grey = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const v = data[i];
    grey[i] = grey[i + 1] = grey[i + 2] = v;
    grey[i + 3] = v > 0 ? 255 : 0;
  }
  const pts = pointsFromPixels(grey, width, height, step, 'all');
  const mask = new Float32Array(pts.count);
  const Cd = pts.attrs.Cd.data;
  for (let i = 0; i < pts.count; i++) mask[i] = Cd[i * 4];
  return { ...pts, attrs: { ...pts.attrs, mask: { size: 1, data: mask } }, from: { kind: 'mask', width, height, step: Math.max(1, Math.round(step)) } };
}

/** A mask as points (reads it back from the GPU, one small read like a picture). */
export async function pointsFromMask(gpu: { read(image: { texture: GPUTexture; width: number; height: number }, straight?: boolean): Promise<Uint8ClampedArray> }, mask: MaskValue, step = 0): Promise<PointsValue> {
  const st = step >= 1 ? Math.round(step) : pictureStep(mask.width, mask.height);
  const data = await gpu.read(mask, false);
  return pointsFromMaskPixels(data, mask.width, mask.height, st);
}

/* ------------------------------------------------------------------------------------------ */
/* Spreading points over a surface, and the test shape                                          */
/* ------------------------------------------------------------------------------------------ */

/**
 * `count` points spread evenly over the faces of a model (a bigger face gets more points), seeded. Each point carries the colour,
 * normal and uv of the spot it sits on. They do not remember the faces, so From Points makes small shapes of them.
 */
export function scatterOnModel(model: ModelValue, count: number, seed: number): PointsValue {
  const base = pointsFromModel(model);
  const tris = base.tris;
  const n = Math.max(0, Math.floor(count));
  if (!tris || tris.length < 3 || n === 0) return makePoints(new Float32Array(0));
  const triN = tris.length / 3;
  const cum = new Float64Array(triN);
  let total = 0;
  const P = base.P;
  for (let t = 0; t < triN; t++) {
    const a = tris[t * 3] * 3, b = tris[t * 3 + 1] * 3, c = tris[t * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    total += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    cum[t] = total;
  }
  if (!(total > 0)) return makePoints(new Float32Array(0));
  const rand = mulberry32(seed * 7919 + 17);
  const out = new Float32Array(n * 3);
  const names = Object.keys(base.attrs);
  const sizes = names.map((k) => base.attrs[k].size);
  const srcs = names.map((k) => base.attrs[k].data);
  const dsts = sizes.map((s) => new Float32Array(n * s));
  for (let i = 0; i < n; i++) {
    const r = rand() * total;
    let lo = 0;
    let hi = triN - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < r) lo = mid + 1;
      else hi = mid;
    }
    const a = tris[lo * 3], b = tris[lo * 3 + 1], c = tris[lo * 3 + 2];
    let u = rand();
    let v = rand();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    const w = 1 - u - v;
    for (let k = 0; k < 3; k++) out[i * 3 + k] = P[a * 3 + k] * w + P[b * 3 + k] * u + P[c * 3 + k] * v;
    for (let j = 0; j < names.length; j++) {
      const sz = sizes[j];
      const src = srcs[j];
      const dst = dsts[j];
      for (let k = 0; k < sz; k++) dst[i * sz + k] = src[a * sz + k] * w + src[b * sz + k] * u + src[c * sz + k] * v;
    }
  }
  const attrs: Record<string, PointAttr> = {};
  names.forEach((name, j) => (attrs[name] = { size: sizes[j] as AttrSize, data: dsts[j] }));
  if (attrs.N) {
    const d = attrs.N.data;
    for (let i = 0; i < n; i++) {
      const l = Math.hypot(d[i * 3], d[i * 3 + 1], d[i * 3 + 2]) || 1;
      d[i * 3] /= l;
      d[i * 3 + 1] /= l;
      d[i * 3 + 2] /= l;
    }
  }
  // Points on a surface: size them by the gap on the surface (a flat patch), not by the gap a filled volume would give (which draws a solid blob).
  if (!attrs.size) attrs.size = { size: 1, data: new Float32Array(n).fill(Math.max(0.002, 0.6 * Math.sqrt(total / n))) };
  return makePoints(out, attrs);
}

/** A ball of points (the test shape of To Points): evenly spread over a sphere with a spiral, coloured by height. */
export function sphereOfPoints(count: number, radius = 1): PointsValue {
  const n = Math.max(1, Math.floor(count));
  const P = new Float32Array(n * 3);
  const N = new Float32Array(n * 3);
  const Cd = new Float32Array(n * 4);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const th = golden * i;
    const x = Math.cos(th) * r;
    const z = Math.sin(th) * r;
    P[i * 3] = x * radius;
    P[i * 3 + 1] = y * radius;
    P[i * 3 + 2] = z * radius;
    N[i * 3] = x;
    N[i * 3 + 1] = y;
    N[i * 3 + 2] = z;
    const t = (y + 1) / 2;
    Cd[i * 4] = 0.95 - 0.55 * t;
    Cd[i * 4 + 1] = 0.45 + 0.35 * t;
    Cd[i * 4 + 2] = 0.35 + 0.6 * t;
    Cd[i * 4 + 3] = 1;
  }
  const size = new Float32Array(n).fill(radius * Math.sqrt((4 * Math.PI) / n) * 0.9);
  return makePoints(P, { Cd: { size: 4, data: Cd }, N: { size: 3, data: N }, size: { size: 1, data: size } });
}
