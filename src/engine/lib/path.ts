/**
 * Paths: a curve through control points, resampled evenly by distance. Pure maths (no GPU), shared by Draw Path, Polygon Mask,
 * Motion Path and the 3D path nodes. The value that travels on a `path` wire is `PathValue` (types.ts).
 *
 * Picture convention: a path drawn on the picture lies on the ground, 4 scene units across:
 * `x = (u - 0.5) * 4, y = 0, z = (v - 0.5) * 4` (u right, v down, both 0..1). See `frameToScene` / `sceneToFrame`.
 */
import type { PathValue, Vec3 } from '../types';

export type Corners = 'sharp' | 'smooth';
type Pt2 = [number, number];

/** Width of the picture on the ground, in scene units. */
export const PATH_FRAME_SIZE = 4;
/** Default number of samples of a built path. */
export const PATH_SAMPLES = 256;

/** Catmull-Rom through the points, `t` 0..1 across the whole path (closed paths wrap). Works for any number of coordinates per point. */
export function splineAt<P extends number[]>(points: P[], t: number, closed: boolean): P {
  const n = points.length;
  if (n === 0) return [] as unknown as P;
  if (n === 1) return points[0];
  const segs = closed ? n : n - 1;
  const x = closed ? (t - Math.floor(t)) * segs : Math.min(1, Math.max(0, t)) * segs;
  const i = Math.min(segs - 1, Math.floor(x));
  const s = x - i;
  const at = (k: number): P => {
    if (closed) return points[((k % n) + n) % n];
    if (k < 0) return points[0].map((v, c) => 2 * v - points[1][c]) as P; // reflect: straight ends
    if (k >= n) return points[n - 1].map((v, c) => 2 * v - points[n - 2][c]) as P;
    return points[k];
  };
  const p0 = at(i - 1);
  const p1 = at(i);
  const p2 = at(i + 1);
  const p3 = at(i + 2);
  const cr = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * s + (2 * a - 5 * b + 4 * c - d) * s * s + (-a + 3 * b - 3 * c + d) * s * s * s);
  return p1.map((_, c) => cr(p0[c], p1[c], p2[c], p3[c])) as P;
}

/** Points that are real numbers, as pairs (what a `points` json param may hold after hand editing). */
export function validPoints(raw: unknown): Pt2[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((p): p is Pt2 => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])).map((p) => [p[0], p[1]]);
}

/** A polyline that follows the control points: straight segments (sharp) or a Catmull-Rom spline (smooth). Closed polylines do not repeat the first point. */
export function polyline<P extends number[]>(control: P[], closed: boolean, corners: Corners, perSegment = 24): P[] {
  const n = control.length;
  if (n < 2) return control.map((p) => [...p] as P);
  if (corners === 'sharp') return control.map((p) => [...p] as P);
  const segs = closed ? n : n - 1;
  const out: P[] = [];
  for (let i = 0; i < segs; i++) for (let j = 0; j < perSegment; j++) out.push(splineAt(control, (i + j / perSegment) / segs, closed));
  if (!closed) out.push([...control[n - 1]] as P);
  return out;
}

const dist = (a: number[], b: number[]) => {
  let s = 0;
  for (let c = 0; c < a.length; c++) s += (a[c] - b[c]) ** 2;
  return Math.sqrt(s);
};

/**
 * Resample a polyline at equal distances along it. Open: `count` samples, first and last are the ends. Closed: `count` samples, the first is
 * the start and the way back is included in `length` (the first point is not repeated). Returns the samples and the total length.
 */
export function resampleEven<P extends number[]>(poly: P[], closed: boolean, count = PATH_SAMPLES): { pts: P[]; length: number } {
  const n = poly.length;
  if (n === 0) return { pts: [], length: 0 };
  const m = Math.max(2, Math.floor(count));
  const ring = closed && n > 1 ? [...poly, poly[0]] : poly;
  const cum = [0];
  for (let i = 1; i < ring.length; i++) cum.push(cum[i - 1] + dist(ring[i - 1], ring[i]));
  const length = cum[cum.length - 1];
  if (length <= 1e-12) return { pts: Array.from({ length: m }, () => [...poly[0]] as P), length: 0 };
  const pts: P[] = [];
  let seg = 1;
  for (let k = 0; k < m; k++) {
    const d = closed ? (k / m) * length : (k / (m - 1)) * length;
    while (seg < cum.length - 1 && cum[seg] < d) seg++;
    const span = cum[seg] - cum[seg - 1];
    const f = span > 1e-12 ? (d - cum[seg - 1]) / span : 0;
    pts.push(ring[seg - 1].map((v, c) => v + (ring[seg][c] - v) * f) as P);
  }
  return { pts, length };
}

/** Picture coordinates (0..1, y down) to the scene point on the ground. */
export function frameToScene(u: number, v: number): Vec3 {
  return [(u - 0.5) * PATH_FRAME_SIZE, 0, (v - 0.5) * PATH_FRAME_SIZE];
}
/** The scene point on the ground back to picture coordinates (ignores y). */
export function sceneToFrame(p: readonly number[]): Pt2 {
  return [p[0] / PATH_FRAME_SIZE + 0.5, p[2] / PATH_FRAME_SIZE + 0.5];
}

/** A path through 3D control points (scene units). No `frame`. */
export function buildPath(control: Vec3[], closed: boolean, corners: Corners, samples = PATH_SAMPLES): PathValue {
  const isClosed = closed && control.length >= 3;
  const { pts, length } = resampleEven(polyline(control, isClosed, corners), isClosed, samples);
  return { kind: 'path', pts, closed: isClosed, length };
}

/** A path drawn on the picture: control points in picture coordinates 0..1 (x right, y down). Has both `frame` and `pts`. */
export function pathFromFrame(points2d: Pt2[], closed: boolean, corners: Corners, samples = PATH_SAMPLES): PathValue {
  const isClosed = closed && points2d.length >= 3;
  const { pts: frame } = resampleEven(polyline(points2d, isClosed, corners), isClosed, samples);
  // length in scene units: the ground is the picture scaled by the same factor on both axes, so it scales the picture length
  let len = 0;
  const ring = isClosed && frame.length > 1 ? [...frame, frame[0]] : frame;
  for (let i = 1; i < ring.length; i++) len += dist(ring[i - 1], ring[i]);
  return { kind: 'path', pts: frame.map((f) => frameToScene(f[0], f[1])), closed: isClosed, length: len * PATH_FRAME_SIZE, frame };
}

/** Position `t` 0..1 along `samples` (evenly spaced; closed wraps). */
function lookup<P extends number[]>(samples: P[], closed: boolean, t: number): P {
  const n = samples.length;
  if (n === 0) return [0, 0, 0] as unknown as P;
  if (n === 1) return samples[0];
  const x = closed ? (t - Math.floor(t)) * n : Math.min(1, Math.max(0, t)) * (n - 1);
  const i = Math.min(closed ? n - 1 : n - 2, Math.floor(x));
  const f = x - i;
  const a = samples[i];
  const b = samples[(i + 1) % n];
  return a.map((v, c) => v + (b[c] - v) * f) as P;
}

/** The point `t` (0..1, by distance along the path) of the path in scene units. Closed paths wrap; open ones clamp. */
export function pathPointAt(path: PathValue, t: number): Vec3 {
  return lookup(path.pts, path.closed, t);
}

/** The same point in picture coordinates, or null when the path was not drawn on the picture. */
export function pathFrameAt(path: PathValue, t: number): Pt2 | null {
  return path.frame ? lookup(path.frame, path.closed, t) : null;
}

/** Unit direction of travel at `t` (scene units). Zero vector for a path with no length. */
export function pathTangentAt(path: PathValue, t: number): Vec3 {
  const n = path.pts.length;
  if (n < 2 || path.length <= 0) return [0, 0, 0];
  const h = 0.5 / n;
  const a = pathPointAt(path, path.closed ? t - h : Math.max(0, t - h));
  const b = pathPointAt(path, path.closed ? t + h : Math.min(1, t + h));
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = Math.hypot(d[0], d[1], d[2]);
  return l > 1e-12 ? [d[0] / l, d[1] / l, d[2] / l] : [0, 0, 0];
}
