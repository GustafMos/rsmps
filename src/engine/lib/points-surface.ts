/**
 * Surface from Points: a skin or a net of triangles over a cloud of points, as a 3D Model.
 *  - 'sheet' (Flat sheet): each point joins its neighbours into triangles, seen from the front, from above or from the side (the flattest
 *    way by itself): a picture's points become a picture-shaped sheet, bumpy points a bumpy sheet. Delaunay triangles (lib/hull3d.ts).
 *  - 'wrap' (Wrap around): the skin of the smallest convex solid holding every point, like shrink wrap round a cloud. Convex hull.
 * The point values travel into the model: colour (Cd) as vertex colours, direction (N) as normals, uv as the texture spots. Corner `i`
 * of the model is point `i` (when no thinning happened), so To Points with Corners turns it back into the same points.
 */
import type { ModelValue, PointsValue } from '../types';
import { computeBounds, computeNormals, DEFAULT_MATERIAL, type ParsedModel } from './gen-model';
import { convexHull, delaunayTriangles, flattestPlane, type SheetPlane } from './hull3d';

export type SurfaceHow = 'sheet' | 'wrap';
export type SheetView = 'auto' | SheetPlane;

/** The most points one surface is made of (a cloud with more is thinned out evenly). */
export const MAX_SURFACE_POINTS = 100_000;

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export interface SurfaceResult {
  model: ModelValue;
  /** The same points with the new triangles attached (`tris`), so wiring them into a 3D Model socket gives this surface. */
  points: PointsValue;
  /** How many triangles. */
  triangles: number;
  /** The view the flat sheet was made from (null for Wrap around). */
  plane: SheetPlane | null;
  /** How many points the surface is made of (fewer than the input when it was thinned). */
  used: number;
}

/** Every `step`-th point so that at most MAX_SURFACE_POINTS remain: the point numbers kept, or null for all of them. */
function thinned(count: number): Int32Array | null {
  if (count <= MAX_SURFACE_POINTS) return null;
  const keep = new Int32Array(MAX_SURFACE_POINTS);
  for (let k = 0; k < MAX_SURFACE_POINTS; k++) keep[k] = Math.floor((k * count) / MAX_SURFACE_POINTS);
  return keep;
}

const emptyModel = (): ModelValue => ({ kind: 'model', parts: [] });

/** Makes the surface. Nothing (an empty model) when there are too few points or they do not span a surface. */
export function makeSurface(pv: PointsValue, o: { how: SurfaceHow; view: SheetView }): SurfaceResult {
  const n = pv.count;
  const keep = thinned(n);
  const m = keep ? keep.length : n;
  const P = new Float32Array(m * 3);
  if (keep) for (let k = 0; k < m; k++) { P[k * 3] = pv.P[keep[k] * 3]; P[k * 3 + 1] = pv.P[keep[k] * 3 + 1]; P[k * 3 + 2] = pv.P[keep[k] * 3 + 2]; }
  else P.set(pv.P.subarray(0, n * 3));
  const plane: SheetPlane | null = o.how === 'sheet' ? (o.view === 'auto' ? flattestPlane(P, m) : o.view) : null;
  const T = plane ? delaunayTriangles(P, m, plane) : convexHull(P, m);
  const out = (model: ModelValue): SurfaceResult => {
    const tris = keep ? Uint32Array.from(T, (v) => keep[v]) : T;
    const points = withoutCache(pv);
    if (tris.length) points.tris = tris;
    return { model, points, triangles: T.length / 3, plane, used: m };
  };
  if (T.length === 0) return out(emptyModel());
  const sub = (name: string, size: number): Float32Array | null => {
    const a = pv.attrs[name];
    if (!a || a.size !== size || a.data.length < n * size) return null;
    if (!keep) return a.data;
    const d = new Float32Array(m * size);
    for (let k = 0; k < m; k++) for (let c = 0; c < size; c++) d[k * size + c] = a.data[keep[k] * size + c];
    return d;
  };
  const N = sub('N', 3), Cd = sub('Cd', 4), uv = sub('uv', 2);
  const normals = new Float32Array(m * 3);
  const computed = N ? null : computeNormals(P, T);
  for (let i = 0; i < m; i++) {
    let x = N ? N[i * 3] : computed![i * 3], y = N ? N[i * 3 + 1] : computed![i * 3 + 1], z = N ? N[i * 3 + 2] : computed![i * 3 + 2];
    const l = Math.hypot(x, y, z);
    if (l > 1e-9) { x /= l; y /= l; z /= l; } else { x = 0; y = 1; z = 0; }
    normals[i * 3] = x; normals[i * 3 + 1] = y; normals[i * 3 + 2] = z;
  }
  const colors = new Uint8Array(m * 4).fill(255);
  if (Cd) for (let k = 0; k < m * 4; k++) colors[k] = Math.round(Math.min(1, Math.max(0, Cd[k])) * 255);
  const mesh: ParsedModel = {
    positions: P, normals, uvs: uv ? Float32Array.from(uv.subarray(0, m * 2)) : new Float32Array(m * 2), colors, indices: T,
    groups: [{ start: 0, count: T.length, material: 0 }],
    materials: [{ ...DEFAULT_MATERIAL, baseColor: [1, 1, 1, 1], doubleSided: true }],
    bounds: computeBounds(P), vertexCount: m, triangleCount: T.length / 3, hasUVs: !!uv, hasColors: !!Cd, notes: [],
  };
  return out({ kind: 'model', parts: [{ mesh, matrix: IDENTITY.slice(), shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] } }] });
}

/** The value without what no longer matches once it has faces (the cache key and the card's copy). */
function withoutCache(pv: PointsValue): PointsValue {
  const { key: _k, gpu: _g, from: _f, tris: _t, ...rest } = pv;
  return rest;
}
