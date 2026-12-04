/**
 * Face capture helpers (pure): the 52 expression names, the conversion from the face model's own output to the `face` contract
 * (src/engine/types.ts `FacePerson`), the mesh lines for drawing, and a jitter smoother (reuses the One Euro filter of Body Pose).
 */
import type { FacePerson } from '../types';
import { OneEuro, smoothingParams } from './body-pose';

/**
 * The 52 standard blend shape names, in a fixed order. "Left" and "Right" are the PERSON's left and right (the name a face-tracking
 * avatar file uses), so the person's left eye is the one on the picture's right in an unmirrored camera frame.
 */
export const FACE_EXPRESSIONS = [
  'browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight',
  'cheekPuff', 'cheekSquintLeft', 'cheekSquintRight',
  'eyeBlinkLeft', 'eyeBlinkRight', 'eyeLookDownLeft', 'eyeLookDownRight', 'eyeLookInLeft', 'eyeLookInRight',
  'eyeLookOutLeft', 'eyeLookOutRight', 'eyeLookUpLeft', 'eyeLookUpRight', 'eyeSquintLeft', 'eyeSquintRight', 'eyeWideLeft', 'eyeWideRight',
  'jawForward', 'jawLeft', 'jawOpen', 'jawRight',
  'mouthClose', 'mouthDimpleLeft', 'mouthDimpleRight', 'mouthFrownLeft', 'mouthFrownRight', 'mouthFunnel', 'mouthLeft',
  'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthPressLeft', 'mouthPressRight', 'mouthPucker', 'mouthRight',
  'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper', 'mouthSmileLeft', 'mouthSmileRight',
  'mouthStretchLeft', 'mouthStretchRight', 'mouthUpperUpLeft', 'mouthUpperUpRight',
  'noseSneerLeft', 'noseSneerRight', 'tongueOut',
] as const;

export const FACE_MESH_POINTS = 478;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * The tracker's category list ({ categoryName, score }[]) as the 52 expression weights. It also lists "_neutral" (ignored) and has no
 * tongue, so `tongueOut` stays 0. Unknown names are ignored; every one of the 52 is always present.
 */
export function expressionsFromCategories(categories: readonly { categoryName: string; score: number }[] | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const n of FACE_EXPRESSIONS) out[n] = 0;
  for (const c of categories ?? []) if (c.categoryName in out) out[c.categoryName] = clamp01(Number.isFinite(c.score) ? c.score : 0);
  return out;
}

/** Scale all weights and keep them in 0..1 (the Expression strength setting). */
export function scaleExpressions(e: Record<string, number>, k: number): Record<string, number> {
  if (k === 1) return e;
  const out: Record<string, number> = {};
  for (const n of Object.keys(e)) out[n] = clamp01(e[n] * k);
  return out;
}

type Q = [number, number, number, number];

/** Unit quaternion [x, y, z, w] of a 3x3 rotation matrix given as rows. */
export function quaternionFromRows(m: readonly (readonly number[])[]): Q {
  const [m00, m01, m02] = m[0], [m10, m11, m12] = m[1], [m20, m21, m22] = m[2];
  const tr = m00 + m11 + m22;
  let q: Q;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
  }
  const l = Math.hypot(...q) || 1;
  return [q[0] / l + 0, q[1] / l + 0, q[2] / l + 0, q[3] / l + 0];
}

/**
 * The head turn from the tracker's 4x4 "facial transformation matrix" (16 numbers, column-major: the face model placed in the camera's
 * space, scale included). That space already has +x right in the picture, +y up, +z toward the camera, which are the contract's axes, so only
 * the scale has to come out. Falls back to "facing the camera" for a matrix that is missing or not finite.
 */
export function headFromMatrix(data: ArrayLike<number> | undefined): Q {
  if (!data || data.length < 16) return [0, 0, 0, 1];
  const cols: number[][] = [0, 1, 2].map((c) => [data[c * 4], data[c * 4 + 1], data[c * 4 + 2]]);
  const len = cols.map((c) => Math.hypot(c[0], c[1], c[2]));
  if (len.some((l) => !(l > 1e-9) || !Number.isFinite(l))) return [0, 0, 0, 1];
  const rows = [0, 1, 2].map((r) => [0, 1, 2].map((c) => cols[c][r] / len[c]));
  return quaternionFromRows(rows);
}

/** Build one contract face from the tracker's raw output for one face. */
export function convertFace(
  points: readonly { x: number; y: number }[],
  categories: readonly { categoryName: string; score: number }[] | undefined,
  matrix: ArrayLike<number> | undefined,
): FacePerson {
  const pts: [number, number][] = points.map((p) => [clamp01(p.x), clamp01(p.y)]);
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const box = pts.length ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 0, h: 0 };
  return { expressions: expressionsFromCategories(categories), head: headFromMatrix(matrix), box, points: pts, score: 1 };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Mesh lines for drawing (point indices of the 478-point mesh). "Left"/"Right" follow the person.

const loop = (a: number[]) => a.map((v, i) => [v, a[(i + 1) % a.length]] as [number, number]);
const line = (a: number[]) => a.slice(1).map((v, i) => [a[i], v] as [number, number]);

const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const EYE_L = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];
const EYE_R = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
const LIPS_OUT = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
const LIPS_IN = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191];

/** Pairs of point indices to join when drawing the face outline: face edge, eyes, eyebrows, mouth, nose bridge. */
export const FACE_LINES: readonly (readonly [number, number])[] = [
  ...loop(OVAL), ...loop(EYE_L), ...loop(EYE_R), ...loop(LIPS_OUT), ...loop(LIPS_IN),
  ...line([276, 283, 282, 295, 285]), ...line([46, 53, 52, 65, 55]), ...line([168, 6, 197, 195, 5, 4]),
];

/** The points shown as small dots: the eye centres (irises) and the nose tip. */
export const FACE_DOTS: readonly number[] = [468, 473, 1];

// ---------------------------------------------------------------------------------------------------------------------------------

interface Track {
  id: number;
  centre: [number, number];
  lastSeen: number;
  filters: OneEuro[]; // expressions, head (4), points (x, y each), box (4)
}

const N_EXPR = FACE_EXPRESSIONS.length;
const N_FILTERS = N_EXPR + 4 + FACE_MESH_POINTS * 2 + 4;

/**
 * Keeps one filter set per face; faces are matched from frame to frame by the nearest centre. Same rules as the pose smoother: a time that
 * goes back (or leaps ahead) starts fresh, 0 smoothing passes faces through untouched.
 */
export function createFaceSmoother() {
  let tracks: Track[] = [];
  let lastT = -Infinity;
  let nextId = 0;
  let lastQ = new Map<Track, Q>();
  const reset = () => {
    tracks = [];
    lastT = -Infinity;
    lastQ = new Map();
  };
  const apply = (faces: FacePerson[], tSeconds: number, smoothing: number): FacePerson[] => {
    const params = smoothingParams(smoothing);
    const dt = tSeconds - lastT;
    if (!(dt > 0) || dt > 1) tracks = [];
    lastT = tSeconds;
    if (!params) {
      tracks = [];
      return faces;
    }
    const used = new Set<Track>();
    const out: { track: Track; face: FacePerson }[] = [];
    for (const face of faces) {
      const c: [number, number] = [face.box.x + face.box.w / 2, face.box.y + face.box.h / 2];
      let best: Track | null = null;
      let bd = 0.3;
      for (const t of tracks) {
        if (used.has(t)) continue;
        const d = Math.hypot(t.centre[0] - c[0], t.centre[1] - c[1]);
        if (d < bd) {
          bd = d;
          best = t;
        }
      }
      const track = best ?? { id: nextId++, centre: c, lastSeen: tSeconds, filters: Array.from({ length: N_FILTERS }, () => new OneEuro()) };
      if (!best) tracks.push(track);
      used.add(track);
      track.centre = c;
      track.lastSeen = tSeconds;
      const step = best ? dt : 0;
      const f = track.filters;
      const expressions: Record<string, number> = {};
      FACE_EXPRESSIONS.forEach((n, i) => (expressions[n] = clamp01(f[i].filter(face.expressions[n] ?? 0, step, params))));
      // The head turn: filter the four numbers (keeping the same sign as the last frame), then make it a unit quaternion again.
      let q = face.head;
      const prev = lastQ.get(track);
      if (prev && prev[0] * q[0] + prev[1] * q[1] + prev[2] * q[2] + prev[3] * q[3] < 0) q = [-q[0], -q[1], -q[2], -q[3]];
      const fq = q.map((v, i) => f[N_EXPR + i].filter(v, step, params)) as Q;
      const l = Math.hypot(...fq) || 1;
      const head: Q = [fq[0] / l + 0, fq[1] / l + 0, fq[2] / l + 0, fq[3] / l + 0];
      lastQ.set(track, head);
      const o = N_EXPR + 4;
      const points = face.points.map((p, i) => [f[o + i * 2].filter(p[0], step, params), f[o + i * 2 + 1].filter(p[1], step, params)] as [number, number]);
      const ob = o + FACE_MESH_POINTS * 2;
      const b = face.box;
      const box = { x: f[ob].filter(b.x, step, params), y: f[ob + 1].filter(b.y, step, params), w: f[ob + 2].filter(b.w, step, params), h: f[ob + 3].filter(b.h, step, params) };
      out.push({ track, face: { ...face, expressions, head, points, box } });
    }
    tracks = tracks.filter((t) => tSeconds - t.lastSeen < 0.5);
    for (const k of [...lastQ.keys()]) if (!tracks.includes(k)) lastQ.delete(k);
    out.sort((a, b) => a.track.id - b.track.id);
    return out.map((o) => o.face);
  };
  return { apply, reset };
}

export type FaceSmoother = ReturnType<typeof createFaceSmoother>;
