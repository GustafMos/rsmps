/**
 * Camera Tracker: what COLMAP solved for a clip, turned into a camera that moves with the footage. Pure functions (no GPU, DOM or Node),
 * tested in camera-track.test.ts.
 *
 * FRAMES. COLMAP's world has no floor and no size. `solveTrack` moves everything into this tool's frame (y up, the MIRROR convention of
 * colmap.ts: `sceneFrame`, `toTool`), finds the floor (RANSAC plane through the sparse points that is roughly level and below the cameras),
 * puts it at y = 0 and makes its normal the up direction, and sizes the scene so the camera is `AUTO_CAMERA_HEIGHT` above the floor. That is
 * the STORED frame ("auto"). The user's three Adjust settings are applied afterwards, when the camera is asked for (`adjustPoint`), so
 * nothing needs solving again: Floor height, Turn and Scale.
 *
 *   out = scale * Ry(turn) * auto,  then  out.y -= floorHeight       (the real floor ends up at y = 0 in `out`, and the camera's `ground` is 0)
 *
 * LENS. COLMAP's SIMPLE_RADIAL camera: focal f, principal point, one radial term k (x_d = x (1 + k r^2) on the normalised image plane).
 * The camera output is the plain pinhole (fov over the shorter side, lens shift) and carries k as `CameraValue.lensK`, which Lens Distortion
 * reads from its Camera input; the dots drawn on the footage use k, so they sit on the picture. With phone footage k is small.
 *
 * PICTURE SIZE. Everything is stored in units of the shorter side of the frame, so the same track serves any resolution of the same clip.
 */
import type { CameraValue, PointsValue } from '../types';
import { makePoints } from './points';
import type { V3 } from './gen-camera';
import { cameraAt, cameraFromAxes, det3, mulMV, pathKeyOf, poseOf, sceneFrame, toTool, type CameraPath, type ColmapCamera, type ColmapImage, type PathKey } from './colmap';
import { jacobi3, rotationBetween, type Mat3 } from './splat-cloud';
import { mulberry32 as rng } from './prng';

/** The camera height above the floor the first guess gives (scene units). Nothing in a clip says how big the room is. */
export const AUTO_CAMERA_HEIGHT = 1.5;
/** Most sparse points kept (the best-tracked ones). */
export const MAX_POINTS = 3000;
/** The points kept in the stored track and drawn: the best-tracked few, so the dots do not hide the footage. */
export const MAX_SHOWN_POINTS = 250;
/** More frames than this make COLMAP slow: the node says so. */
export const SLOW_FRAMES = 600;

/** What the desktop app hands back (`desktop/addons/camera-track.mjs`). */
export interface CameraTrackModel {
  cameras: { id: number; model: string; width: number; height: number; params: number[] }[];
  /** Placed frames; `name` is `frame_00012.jpg`: the index of the frame among those sent. */
  images: { name: string; q: [number, number, number, number]; t: [number, number, number]; cameraId: number }[];
  /** x y z per sparse point (COLMAP world). */
  points: number[];
  /** Per point: the first and the last frame index (among those sent) that saw it. Empty when unknown. */
  tracks: number[];
  /** Mean reprojection error of the points, pixels (0 when unknown). */
  error: number;
}

export interface TrackRecord {
  version: 1;
  fps: number;
  /** Clip seconds of the first and the last frame asked for. */
  start: number;
  end: number;
  /** 1 = every frame, 2 = every 2nd frame. */
  step: number;
  /** Frames sent to COLMAP. */
  sent: number;
  /** Frames COLMAP placed. */
  tracked: number;
  /** Mean reprojection error, pixels (of the frames COLMAP saw). */
  error: number;
  /** Clip seconds [from, to] of stretches COLMAP could not place. */
  missing: [number, number][];
  /** The solved camera in the stored frame, one key per placed frame. Intrinsics: fov over the shorter side, lens shift, `k`. */
  path: CameraPath;
  /** Radial distortion term of SIMPLE_RADIAL (0 for the other models). */
  k: number;
  /** Sparse points in the stored frame, x y z each, and the clip seconds [first, last] they were seen between. */
  points: number[];
  life: number[];
  floor: { found: boolean; inliers: number; share: number };
  /** The size the solved frames had. */
  width: number;
  height: number;
}

export interface Adjust {
  floorHeight: number;
  /** Degrees about the vertical axis through the floor origin. */
  turn: number;
  scale: number;
}
export const NO_ADJUST: Adjust = { floorHeight: 0, turn: 0, scale: 1 };

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const lowQuartile = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length * 0.2)] ?? 0;
const median = (v: number[]) => {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[s.length >> 1];
};

/** The frame index in a name `frame_00012.jpg` (-1 when it has none). */
export const frameIndexOf = (name: string): number => {
  const m = /(\d+)\.\w+$/.exec(name);
  return m ? Number(m[1]) : -1;
};
/** Name of sent frame `i`. */
export const trackFrameName = (i: number) => `frame_${String(i).padStart(5, '0')}.jpg`;

export interface FloorFit {
  /** Unit normal (pointing up, within `MAX_TILT` degrees of +y) and the plane n.p = d. */
  normal: V3;
  d: number;
  inliers: number;
  share: number;
}
const MAX_TILT = 25;

/**
 * The floor among sparse points in the tool frame (y up from the cameras): the roughly level plane with the most points close to it that lies
 * below the cameras. RANSAC with a seeded generator, refined on its inliers by a least squares fit. `null` when no plane has enough support
 * (a wall of texture straight ahead, a handful of points).
 */
export function findFloor(points: ArrayLike<number>, cameras: readonly V3[]): FloorFit | null {
  const n = Math.floor(points.length / 3);
  if (n < 30 || !cameras.length) return null;
  const camY = median(cameras.map((c) => c[1]));
  // the size of the scene: the typical distance from the middle of the cameras to a point
  const mid: V3 = [median(cameras.map((c) => c[0])), camY, median(cameras.map((c) => c[2]))];
  const dist: number[] = [];
  for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 400))) dist.push(Math.hypot(points[i * 3] - mid[0], points[i * 3 + 1] - mid[1], points[i * 3 + 2] - mid[2]));
  const ext = median(dist) || 1;
  const thr = 0.012 * ext;
  const minTilt = Math.cos((MAX_TILT * Math.PI) / 180);
  const rand = rng(12345);
  let best: { normal: V3; d: number; count: number } | null = null;
  const counts: number[] = [];
  const P = (i: number): V3 => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
  for (let it = 0; it < 400; it++) {
    const a = P(Math.floor(rand() * n)), b = P(Math.floor(rand() * n)), c = P(Math.floor(rand() * n));
    let nrm = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
    const l = Math.hypot(...nrm);
    if (l < 1e-12) continue;
    nrm = [nrm[0] / l, nrm[1] / l, nrm[2] / l];
    if (nrm[1] < 0) nrm = [-nrm[0], -nrm[1], -nrm[2]];
    if (nrm[1] < minTilt) continue;
    const d = dot(nrm, a);
    // below the cameras: most cameras are well above the plane
    let above = 0;
    for (const cam of cameras) if (dot(nrm, cam) - d > 0.05 * ext) above++;
    if (above < cameras.length * 0.9) continue;
    let count = 0;
    for (let i = 0; i < n; i++) {
      const p = P(i);
      if (Math.abs(dot(nrm, p) - d) < thr) count++;
    }
    counts.push(count);
    if (!best || count > best.count) best = { normal: nrm, d, count };
  }
  // a floor stands out: many points, and far more than a random level plane through the cloud catches
  if (!best || best.count < Math.max(20, n * 0.08) || best.count < 3 * lowQuartile(counts)) return null;
  // refine: the plane through the inliers (smallest eigenvector of their covariance)
  const inl: V3[] = [];
  for (let i = 0; i < n; i++) {
    const p = P(i);
    if (Math.abs(dot(best.normal, p) - best.d) < thr * 1.5) inl.push(p);
  }
  const m: V3 = [0, 0, 0];
  for (const p of inl) for (let k = 0; k < 3; k++) m[k] += p[k] / inl.length;
  const S = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of inl) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S[i * 3 + j] += (p[i] - m[i]) * (p[j] - m[j]);
  const e = jacobi3(S);
  const lo = [0, 1, 2].sort((x, y) => e.values[x] - e.values[y])[0];
  let nrm = norm(e.vectors[lo] as V3);
  if (nrm[1] < 0) nrm = [-nrm[0], -nrm[1], -nrm[2]];
  if (nrm[1] < minTilt) nrm = best.normal;
  const d = dot(nrm, m);
  let count = 0;
  for (let i = 0; i < n; i++) if (Math.abs(dot(nrm, P(i)) - d) < thr) count++;
  return { normal: nrm, d, inliers: count, share: count / n };
}

const rotYm = (a: number): Mat3 => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];

/** The time of sent frame `index` (frames are `start + index * step / fps`). */
const timeOfIndex = (start: number, step: number, fps: number, index: number) => start + (index * step) / fps;

/**
 * The record of a solve: the stored frame (floor at y = 0, camera about `AUTO_CAMERA_HEIGHT` high), the camera keys, the points and the facts the
 * node reports. `req`: what was asked of the clip. Throws a readable Error when fewer than 2 frames were placed.
 */
export function solveTrack(model: CameraTrackModel, req: { fps: number; start: number; end: number; step: number; sent: number }, maxShown = MAX_SHOWN_POINTS): TrackRecord {
  const images: ColmapImage[] = model.images.map((im, i) => ({ id: i + 1, q: im.q, t: im.t, cameraId: im.cameraId, name: im.name }));
  const used = images.filter((im) => frameIndexOf(im.name) >= 0);
  if (used.length < 2) throw new Error('COLMAP placed fewer than 2 frames: there is no camera to follow.');
  const cam0 = model.cameras.find((c) => c.id === used[0].cameraId) ?? model.cameras[0];
  if (!cam0) throw new Error('COLMAP gave no camera.');
  const cam = cam0 as ColmapCamera;
  const poses = used.map(poseOf);
  const pts = Float64Array.from(model.points);
  const fr = sceneFrame(poses, pts.length >= 9 ? pts : null);
  // keys and points in the tool frame
  const idx = used.map((im) => frameIndexOf(im.name));
  let keyData = poses.map((ps, i) => ({ index: idx[i], position: toTool(fr, ps.centre), forward: norm(mulMV(fr.M, ps.forward)), right: norm(mulMV(fr.M, ps.right)) }));
  keyData.sort((a, b) => a.index - b.index);
  let P: V3[] = [];
  for (let i = 0; i < pts.length / 3; i++) P.push(toTool(fr, [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]]));
  const life: number[] = [];
  const n = P.length;
  for (let i = 0; i < n; i++) {
    const a = model.tracks[i * 2];
    const b = model.tracks[i * 2 + 1];
    life.push(a === undefined || a < 0 ? -Infinity : timeOfIndex(req.start, req.step, req.fps, a), b === undefined || b < 0 ? Infinity : timeOfIndex(req.start, req.step, req.fps, b));
  }
  // keep the best-tracked points when there are many (the node's list is already trimmed by the app; this keeps old or foreign data bounded)
  if (n > MAX_POINTS) {
    const keep = Array.from({ length: n }, (_, i) => i).filter((i) => i % Math.ceil(n / MAX_POINTS) === 0);
    P = keep.map((i) => P[i]);
    const l2: number[] = [];
    for (const i of keep) l2.push(life[i * 2], life[i * 2 + 1]);
    life.length = 0;
    life.push(...l2);
  }

  // the floor: level the scene and put the floor at y = 0
  const flat = P.flatMap((p) => p);
  const fit = findFloor(flat, keyData.map((k) => k.position));
  let R: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  let lift = 0;
  if (fit) {
    R = rotationBetween(fit.normal, [0, 1, 0]);
    lift = fit.d; // the plane n.p = d is at y = d after the rotation (n -> +y)
  } else if (P.length) {
    // no plane found: the floor is taken to lie just under the lowest points
    const ys = P.map((p) => p[1]).sort((a, b) => a - b);
    lift = ys[Math.floor(ys.length * 0.03)];
  }
  const move = (p: V3): V3 => {
    const q = mulMV(R, p);
    return [q[0], q[1] - lift, q[2]];
  };
  P = P.map(move);
  keyData = keyData.map((k) => ({ ...k, position: move(k.position), forward: mulMV(R, k.forward), right: mulMV(R, k.right) }));
  // the size: the camera is AUTO_CAMERA_HEIGHT above the floor
  const heights = keyData.map((k) => k.position[1]);
  const camH = median(heights);
  let s = 1;
  if (camH > 1e-9) s = AUTO_CAMERA_HEIGHT / camH;
  else {
    const spread = median(P.map((p) => Math.hypot(p[0], p[1], p[2])));
    s = spread > 0 ? 3 / spread : 1;
  }
  P = P.map((p) => [p[0] * s, p[1] * s, p[2] * s]);
  keyData = keyData.map((k) => ({ ...k, position: [k.position[0] * s, k.position[1] * s, k.position[2] * s] as V3 }));

  // only the best-tracked points are kept (seen over the longest stretch of the clip): enough to read the scene, few enough not to hide it
  if (P.length > maxShown) {
    const span = (i: number) => Math.min(life[i * 2 + 1], 1e9) - Math.max(life[i * 2], -1e9);
    const keep = Array.from({ length: P.length }, (_, i) => i).sort((a, b) => span(b) - span(a) || a - b).slice(0, maxShown).sort((a, b) => a - b);
    const l2: number[] = [];
    for (const i of keep) l2.push(life[i * 2], life[i * 2 + 1]);
    P = keep.map((i) => P[i]);
    life.length = 0;
    life.push(...l2);
  }

  const { fx, fy, cx, cy } = intrinsicsOfCam(cam);
  const short = Math.min(cam.width, cam.height);
  const f = (fx + fy) / 2;
  const keys: PathKey[] = keyData.map((k) => pathKeyOf(timeOfIndex(req.start, req.step, req.fps, k.index), k.position, k.forward, k.right));
  const placed = new Set(keyData.map((k) => k.index));
  // stretches of frames COLMAP could not place (clip seconds)
  const missing: [number, number][] = [];
  let from = -1;
  for (let i = 0; i <= req.sent; i++) {
    const gone = i < req.sent && !placed.has(i);
    if (gone && from < 0) from = i;
    if (!gone && from >= 0) {
      missing.push([timeOfIndex(req.start, req.step, req.fps, from), timeOfIndex(req.start, req.step, req.fps, i - 1) + req.step / req.fps]);
      from = -1;
    }
  }
  const k = cam.model === 'SIMPLE_RADIAL' || cam.model === 'RADIAL' ? cam.params[3] : cam.model === 'OPENCV' ? cam.params[4] : 0;
  const round = (v: number) => Math.round(v * 1e5) / 1e5;
  return {
    version: 1,
    fps: req.fps,
    start: req.start,
    end: req.end,
    step: req.step,
    sent: req.sent,
    tracked: keys.length,
    error: Math.round(model.error * 100) / 100,
    missing,
    path: { keys, width: cam.width, height: cam.height, fov: (2 * Math.atan(short / 2 / f) * 180) / Math.PI, shift: [(cx - cam.width / 2) / short, -(cy - cam.height / 2) / short] },
    k: Number.isFinite(k) ? k : 0,
    points: P.flatMap((p) => [round(p[0]), round(p[1]), round(p[2])]),
    life: life.map((v) => (Number.isFinite(v) ? Math.round(v * 1e3) / 1e3 : v > 0 ? 1e9 : -1e9)),
    floor: { found: !!fit, inliers: fit?.inliers ?? 0, share: fit ? Math.round(fit.share * 1000) / 1000 : 0 },
    width: cam.width,
    height: cam.height,
  };
}

function intrinsicsOfCam(cam: ColmapCamera) {
  const p = cam.params;
  const two = cam.model === 'PINHOLE' || cam.model.startsWith('OPENCV') || cam.model === 'FULL_OPENCV';
  return two ? { fx: p[0], fy: p[1], cx: p[2], cy: p[3] } : { fx: p[0], fy: p[0], cx: p[1], cy: p[2] };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* The adjusted camera                                                                                                 */
/* ------------------------------------------------------------------------------------------------------------------ */

export const adjustOf = (p: Record<string, unknown>): Adjust => ({
  floorHeight: Number.isFinite(p.floorHeight) ? (p.floorHeight as number) : 0,
  turn: Number.isFinite(p.turn) ? (p.turn as number) : 0,
  scale: Number.isFinite(p.scale) && (p.scale as number) > 0 ? (p.scale as number) : 1,
});

/** A stored-frame point in the adjusted frame. */
export function adjustPoint(a: Adjust, p: V3): V3 {
  const q = mulMV(rotYm((a.turn * Math.PI) / 180), p);
  return [q[0] * a.scale, q[1] * a.scale - a.floorHeight, q[2] * a.scale];
}
/** A stored-frame direction in the adjusted frame. */
export function adjustDir(a: Adjust, d: V3): V3 {
  return mulMV(rotYm((a.turn * Math.PI) / 180), d);
}

export interface TrackPose {
  position: V3;
  right: V3;
  up: V3;
  forward: V3;
}

/** The camera at a clip time in the adjusted frame (held before the first and after the last placed frame). */
export function trackPoseAt(rec: TrackRecord, a: Adjust, seconds: number): TrackPose | null {
  const at = cameraAt(rec.path, seconds);
  if (!at) return null;
  const forward = adjustDir(a, at.forward);
  const right = adjustDir(a, at.right);
  return { position: adjustPoint(a, at.position), right, up: cross(forward, right), forward };
}

/** Most known spots a camera carries, and how many frames around now a spot may have been seen. */
export const MAX_KNOWN = 400;
export const KNOWN_FRAMES = 15;

/**
 * The solved spots in view around a clip time (seen within `KNOWN_FRAMES` frames of it, Adjust applied): x y z each. These are the points
 * "Show track points" draws (a slightly wider life window than `projectTrack`, and the same in-front-of-the-camera test, so every drawn dot is in it), best-tracked first.
 */
export function knownSpotsAt(rec: TrackRecord, a: Adjust, seconds: number): number[] {
  const out: number[] = [];
  for (const i of knownIndexAt(rec, a, seconds)) {
    const p = adjustPoint(a, [rec.points[i * 3], rec.points[i * 3 + 1], rec.points[i * 3 + 2]]);
    out.push(p[0], p[1], p[2]);
  }
  return out;
}

/** The indexes (into `rec.points`) of the spots `knownSpotsAt` gives, in the same order. */
function knownIndexAt(rec: TrackRecord, a: Adjust, seconds: number): number[] {
  const pose = trackPoseAt(rec, a, seconds);
  if (!pose) return [];
  const n = rec.points.length / 3;
  const window = KNOWN_FRAMES / rec.fps;
  const out: number[] = [];
  for (let i = 0; i < n && out.length < MAX_KNOWN; i++) {
    if (rec.life.length) {
      const first = rec.life[i * 2], last = rec.life[i * 2 + 1];
      if (seconds < first - window || seconds > last + window) continue;
    }
    const p = adjustPoint(a, [rec.points[i * 3], rec.points[i * 3 + 1], rec.points[i * 3 + 2]]);
    if (dot([p[0] - pose.position[0], p[1] - pose.position[1], p[2] - pose.position[2]], pose.forward) < 1e-4) continue;
    out.push(i);
  }
  return out;
}

/**
 * The room as points (the Camera Tracker's "Room points"): every tracked spot with Adjust applied, white, in the same places on every frame
 * (so they stay stuck to the room). The spots the camera sees now are solid (alpha 1), the rest faint (0.35). At most `MAX_SHOWN_POINTS`.
 */
export function roomPointsAt(rec: TrackRecord, a: Adjust, seconds: number): PointsValue | null {
  const n = rec.points.length / 3;
  if (!n) return null;
  const P = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const p = adjustPoint(a, [rec.points[i * 3], rec.points[i * 3 + 1], rec.points[i * 3 + 2]]);
    P[i * 3] = p[0];
    P[i * 3 + 1] = p[1];
    P[i * 3 + 2] = p[2];
  }
  const Cd = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) Cd.set([1, 1, 1, 0.35], i * 4);
  for (const i of knownIndexAt(rec, a, seconds)) Cd[i * 4 + 3] = 1;
  return makePoints(P, { Cd: { size: 4, data: Cd } });
}

/** The `camera` output at a clip time: the solved camera, its floor at y = 0, and the spots it knows. */
export function trackCameraAt(rec: TrackRecord, a: Adjust, seconds: number): CameraValue | null {
  const pose = trackPoseAt(rec, a, seconds);
  if (!pose) return null;
  const short = Math.min(rec.path.width, rec.path.height);
  const f = short / 2 / Math.tan((rec.path.fov * Math.PI) / 360);
  const cam = { width: rec.path.width, height: rec.path.height, model: 'SIMPLE_PINHOLE', params: [f, rec.path.width / 2 + rec.path.shift[0] * short, rec.path.height / 2 - rec.path.shift[1] * short] };
  const lensK = Number.isFinite(rec.k) && Math.abs(rec.k) > 1e-6 ? rec.k : undefined;
  const known = knownSpotsAt(rec, a, seconds);
  return { ...cameraFromAxes(pose.position, pose.forward, pose.right, cam), ground: 0, ...(lensK !== undefined ? { lensK } : {}), ...(known.length ? { known } : {}) };
}

/**
 * Where the sparse points fall on a picture of `width` x `height` at a clip time: x y per point in pixels (row 0 at the top), NaN for a point that
 * is behind the camera or was not tracked at this time. Lens distortion (k) is applied, so the dots sit on the footage.
 */
export function projectTrack(rec: TrackRecord, a: Adjust, seconds: number, width: number, height: number): Float32Array {
  const n = rec.points.length / 3;
  const out = new Float32Array(n * 2).fill(NaN);
  const pose = trackPoseAt(rec, a, seconds);
  if (!pose) return out;
  const short = Math.min(width, height);
  const f = short / 2 / Math.tan((rec.path.fov * Math.PI) / 360);
  const cx = width / 2 + rec.path.shift[0] * short;
  const cy = height / 2 - rec.path.shift[1] * short;
  const slack = (rec.step * 1.5) / rec.fps;
  for (let i = 0; i < n; i++) {
    if (rec.life.length && (seconds < rec.life[i * 2] - slack || seconds > rec.life[i * 2 + 1] + slack)) continue;
    const p = adjustPoint(a, [rec.points[i * 3], rec.points[i * 3 + 1], rec.points[i * 3 + 2]]);
    const d: V3 = [p[0] - pose.position[0], p[1] - pose.position[1], p[2] - pose.position[2]];
    const z = dot(d, pose.forward);
    if (z < 1e-4) continue;
    const u = dot(d, pose.right) / z;
    const v = dot(d, pose.up) / z;
    const warp = 1 + rec.k * (u * u + v * v);
    out[i * 2] = cx + f * u * warp;
    out[i * 2 + 1] = cy - f * v * warp;
  }
  return out;
}

/** A floor point in view of a time: where the camera's ray through the lower middle of the picture meets the floor (y = 0), or straight ahead. */
export function floorSpotAt(rec: TrackRecord, a: Adjust, seconds: number, at: { x: number; y: number } = { x: 0.5, y: 0.72 }): V3 | null {
  const pose = trackPoseAt(rec, a, seconds);
  if (!pose) return null;
  const { width: W, height: H, fov, shift } = rec.path;
  const short = Math.min(W, H);
  const f = short / 2 / Math.tan((fov * Math.PI) / 360);
  const u = (at.x * W - (W / 2 + shift[0] * short)) / f;
  const v = -(at.y * H - (H / 2 - shift[1] * short)) / f;
  const dir = norm([pose.forward[0] + u * pose.right[0] + v * pose.up[0], pose.forward[1] + u * pose.right[1] + v * pose.up[1], pose.forward[2] + u * pose.right[2] + v * pose.up[2]]);
  if (dir[1] < -0.05 && pose.position[1] > 0) {
    const t = pose.position[1] / -dir[1];
    return [pose.position[0] + dir[0] * t, 0, pose.position[2] + dir[2] * t];
  }
  const h = norm([pose.forward[0], 0, pose.forward[2]]);
  return [pose.position[0] + h[0] * 2.5, 0, pose.position[2] + h[2] * 2.5];
}

/** Plain words for the node's summary and panel. */
export function trackSummary(rec: TrackRecord | null): string {
  if (!rec) return 'Press Track';
  return `${rec.tracked} of ${rec.sent} frames tracked${rec.step > 1 ? ' (every 2nd)' : ''} · error ${rec.error.toFixed(1)} px`;
}

/** "from 2.4 s to 3.1 s" lists of the stretches COLMAP did not place. */
export function missingText(rec: Pick<TrackRecord, 'missing'>): string {
  const s = (v: number) => `${Math.round(v * 10) / 10} s`;
  return rec.missing.map(([a, b]) => `${s(a)} to ${s(b)}`).join(', ');
}

/** The determinant sign of the stored axes (right x up = forward must hold: a mirror frame). For tests. */
export const frameHandedness = (m: Mat3): number => Math.sign(det3(m));
