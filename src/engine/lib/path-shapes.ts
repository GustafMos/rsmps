/** Ready-made 3D paths for the 3D Path node (pure). Scene units: x right, y up, z into the screen. Everything is centred on the origin. */
import type { PathValue, Vec3 } from '../types';
import { PATH_SAMPLES, resampleEven } from './path';

export type PathShape = 'circle' | 'oval' | 'eight' | 'spiral' | 'wave' | 'line' | 'square' | 'points';

export interface ShapeOptions {
  size: number;
  /** Spiral: how far it climbs. Wave: how tall the waves are. Line: how far it climbs. */
  height: number;
  /** Spiral turns / number of waves. */
  turns: number;
  /** Lean the whole shape about the left-right axis, degrees. */
  tilt: number;
  /** Raise the whole shape. */
  lift: number;
}

const N = 720;
const TAU = Math.PI * 2;

/** The dense control polyline of a preset (before tilt and lift), and whether it closes. */
export function shapePoints(shape: PathShape, o: ShapeOptions): { pts: Vec3[]; closed: boolean } {
  const r = Math.max(0.01, o.size) / 2;
  const range = (f: (a: number, u: number) => Vec3, closed: boolean) => ({
    pts: Array.from({ length: N }, (_, i) => f((i / (closed ? N : N - 1)) * TAU, i / (closed ? N : N - 1))),
    closed,
  });
  switch (shape) {
    case 'oval':
      // starts in front (nearest the default camera) and goes round to the right, like the circle
      return range((a) => [r * Math.cos(a - Math.PI / 2), 0, 0.6 * r * Math.sin(a - Math.PI / 2)], true);
    case 'eight':
      return range((a) => [r * Math.sin(a), 0, 0.5 * r * Math.sin(2 * a)], true);
    case 'spiral': {
      const turns = Math.max(0.25, o.turns);
      return range((_, u) => [r * Math.cos(-Math.PI / 2 + u * turns * TAU), o.height * u, r * Math.sin(-Math.PI / 2 + u * turns * TAU)], false);
    }
    case 'wave':
      return range((_, u) => [(u - 0.5) * o.size, o.height * Math.sin(u * Math.max(0.25, o.turns) * TAU), 0], false);
    case 'line':
      return range((_, u) => [(u - 0.5) * o.size, o.height * u, 0], false);
    case 'square': {
      // a square with rounded corners, starting in the middle of the front side and going right
      const k = 0.3 * r;
      const side = 2 * (r - k);
      const arc = Math.PI * 0.5 * k;
      const per = 4 * side + 4 * arc;
      return range((_, u) => {
        let d = ((u + 0.0) % 1) * per;
        // walk: front side from its middle to the right, then corners/sides anticlockwise seen from above (towards +z)
        const segs: ((s: number) => Vec3)[] = [];
        const lens: number[] = [];
        const corner = (cx: number, cz: number, a0: number) => (s: number): Vec3 => [cx + k * Math.cos(a0 + s * (Math.PI / 2)), 0, cz + k * Math.sin(a0 + s * (Math.PI / 2))];
        const sideF = (x0: number, z0: number, x1: number, z1: number) => (s: number): Vec3 => [x0 + (x1 - x0) * s, 0, z0 + (z1 - z0) * s];
        const h = r - k;
        // start: middle of the front side (z = -r), moving +x
        segs.push(sideF(0, -r, h, -r)); lens.push(h);
        segs.push(corner(h, -h, -Math.PI / 2)); lens.push(arc);
        segs.push(sideF(r, -h, r, h)); lens.push(side);
        segs.push(corner(h, h, 0)); lens.push(arc);
        segs.push(sideF(h, r, -h, r)); lens.push(side);
        segs.push(corner(-h, h, Math.PI / 2)); lens.push(arc);
        segs.push(sideF(-r, h, -r, -h)); lens.push(side);
        segs.push(corner(-h, -h, Math.PI)); lens.push(arc);
        segs.push(sideF(-h, -r, 0, -r)); lens.push(h);
        for (let i = 0; i < segs.length; i++) {
          if (d <= lens[i] || i === segs.length - 1) return segs[i](lens[i] > 0 ? Math.min(1, d / lens[i]) : 0);
          d -= lens[i];
        }
        return [0, 0, -r];
      }, true);
    }
    case 'circle':
    default:
      // starts in front (-z, nearest the default camera) and goes round to the right
      return range((a) => [r * Math.cos(a - Math.PI / 2), 0, r * Math.sin(a - Math.PI / 2)], true);
  }
}

/** Lean about the x axis by `tilt` degrees, then raise by `lift`. */
export function tiltAndLift(pts: Vec3[], tilt: number, lift: number): Vec3[] {
  const a = (tilt * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return pts.map(([x, y, z]) => [x, y * c - z * s + lift, y * s + z * c]);
}

/** An even-spaced PathValue from a dense polyline. */
export function pathOf(pts: Vec3[], closed: boolean, samples = PATH_SAMPLES): PathValue {
  const r = resampleEven(pts, closed, samples);
  return { kind: 'path', pts: r.pts, closed, length: r.length };
}

/** A path made by Draw Path (or any other), scaled by `size / 4` (4 = as drawn) and raised: the "Lift a drawn path" use of 3D Path. */
export function liftPath(src: PathValue, size: number, raise: number): PathValue {
  const k = Math.max(0.01, size) / 4;
  const pts = src.pts.map((p): Vec3 => [p[0] * k, p[1] * k + raise, p[2] * k]);
  return { kind: 'path', pts, closed: src.closed, length: src.length * k };
}

/** The most points the "Points" shape takes. */
export const MAX_PATH_POINTS = 512;
const PER_SEGMENT = 24;

/**
 * Points typed as text: rows of `x, y, z` (new lines or `;`), or a JSON array of [x, y, z]. Rows that are not three numbers are skipped,
 * a point repeated in a row counts once, at most `MAX_PATH_POINTS`.
 */
export function parsePathPoints(text: unknown): Vec3[] {
  let rows: unknown[] = [];
  const s = typeof text === 'string' ? text.trim() : '';
  if (Array.isArray(text)) rows = text;
  else if (s.startsWith('[')) {
    try {
      const v: unknown = JSON.parse(s);
      if (Array.isArray(v)) rows = v;
    } catch {
      rows = [];
    }
  }
  if (!rows.length && s) rows = s.split(/[\n;]+/).map((r) => r.split(/[\s,()[\]]+/).filter(Boolean).map(Number));
  const out: Vec3[] = [];
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 3 || !r.slice(0, 3).every((v) => typeof v === 'number' && Number.isFinite(v))) continue;
    const p: Vec3 = [r[0] as number, r[1] as number, r[2] as number];
    const last = out[out.length - 1];
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) < 1e-6) continue;
    if (out.push(p) >= MAX_PATH_POINTS) break;
  }
  return out;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const unit = (a: Vec3): Vec3 => scale(a, 1 / (len(a) || 1));

/**
 * A smooth curve through the points: centripetal Catmull-Rom, with two rules so that a ramp does not overshoot. A straight run (three points in a
 * line) stays straight and the curve leaves it along the run; an open end carries on the circle its neighbour is on (a quarter pipe's top that
 * starts at a point stays vertical there). `smooth` 0 = straight lines between the points, 1 = the whole curve.
 */
export function smoothThrough(points: Vec3[], closed: boolean, smooth: number): Vec3[] {
  const n = points.length;
  const k = Math.min(1, Math.max(0, smooth));
  if (n < 3 || k === 0) return points;
  const ring = closed && n > 2;
  const at = (i: number) => points[((i % n) + n) % n];
  const dir = (i: number) => unit(sub(at(i + 1), at(i))); // direction of segment i (i -> i + 1)
  const has = (i: number) => ring || (i >= 0 && i < n - 1); // does segment i exist
  const same = (a: number, b: number) => has(a) && has(b) && len(sub(dir(a), dir(b))) < 0.01;
  // a segment that keeps a coordinate (a floor, a wall) keeps it: the curve arrives level / upright. Not across a hump, which stays round.
  const step = (i: number, c: number) => (has(i) ? at(i + 1)[c] - at(i)[c] : 0);
  const flat = (i: number, c: number) => has(i) && Math.abs(step(i, c)) <= 1e-4 * len(sub(at(i + 1), at(i))) && step(i - 1, c) * step(i + 1, c) >= 0;
  const level = (t: Vec3, i: number): Vec3 => {
    const v = t.map((x, c) => (flat(i - 1, c) || flat(i, c) ? 0 : x)) as Vec3;
    return len(v) > 1e-6 ? unit(v) : t;
  };
  // the direction of the curve at every point (null = the end of an open path, filled below)
  const tangent: (Vec3 | null)[] = points.map((_, i) => {
    if (!ring && (i === 0 || i === n - 1)) return null;
    const before = same(i - 1, i - 2), after = same(i, i + 1);
    if (before && !after) return dir(i - 1); // leaving a straight run
    if (after && !before) return dir(i);
    const a = Math.sqrt(len(sub(at(i), at(i - 1)))), b = Math.sqrt(len(sub(at(i + 1), at(i))));
    const m = sub(scale(sub(at(i), at(i - 1)), b / (a * (a + b))), scale(sub(at(i), at(i + 1)), a / (b * (a + b))));
    return level(len(m) > 1e-9 ? unit(m) : dir(i), i);
  });
  if (!ring) {
    // an end: the chord mirrored past the neighbour's direction (the two ends of an arc make the same angle with its chord)
    const mirror = (chord: Vec3, t: Vec3): Vec3 => sub(scale(chord, 2 * (chord[0] * t[0] + chord[1] * t[1] + chord[2] * t[2])), t);
    tangent[0] = mirror(dir(0), tangent[1]!);
    tangent[n - 1] = mirror(dir(n - 2), tangent[n - 2]!);
  }
  const out: Vec3[] = [];
  const segs = ring ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = at(i), p1 = at(i + 1);
    const d = len(sub(p1, p0));
    // a segment inside a straight run stays a straight line
    const straight = same(i, i - 1) || same(i, i + 1);
    const m0 = scale(straight ? dir(i) : tangent[i]!, d);
    const m1 = scale(straight ? dir(i) : tangent[(i + 1) % n]!, d);
    for (let j = 0; j < PER_SEGMENT; j++) {
      const u = j / PER_SEGMENT, u2 = u * u, u3 = u2 * u;
      out.push(p0.map((v, c) => {
        const h = (2 * u3 - 3 * u2 + 1) * v + (u3 - 2 * u2 + u) * m0[c] + (-2 * u3 + 3 * u2) * p1[c] + (u3 - u2) * m1[c];
        const line = v + (p1[c] - v) * u;
        return line + (h - line) * k;
      }) as Vec3);
    }
  }
  if (!ring) out.push([...points[n - 1]] as Vec3);
  return out;
}

/** The path of the "Points" shape. */
export function pointsPath(points: Vec3[], closed: boolean, smooth: number): PathValue {
  if (!points.length) return { kind: 'path', pts: [], closed: false, length: 0 };
  const isClosed = closed && points.length > 2;
  // enough samples that the given points and sharp corners survive the even spacing
  return pathOf(smoothThrough(points, isClosed, smooth), isClosed, Math.min(2048, Math.max(PATH_SAMPLES * 2, points.length * 8)));
}
