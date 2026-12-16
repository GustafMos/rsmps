/**
 * Pure maths of the Projector Camera's Pick view (ProjectorCameraOverlay.tsx): a work camera that turns around the model (local to the
 * screen, never saved), the model's edges and corners drawn through it, and what a tap lands on. Nothing here reads the project.
 */
import type { CameraValue, ProjectorPicks } from '../../engine/types';
import { projectPoint } from '../../engine/lib/projector-solve';

export type V3 = [number, number, number];

/** The work camera: looks at `target` from `dist` away, turned `yaw` around the up axis and tilted `pitch` (radians). */
export interface OrbitCam {
  yaw: number;
  pitch: number;
  dist: number;
  target: V3;
}

/** Vertical field of view of the work camera. */
export const ORBIT_FOV = (35 * Math.PI) / 180;
const NEAR = 0.01;
const PITCH_MAX = (88 * Math.PI) / 180;

/** Largest distance on the screen (CSS px) a tap may be from a corner, on a mouse and on touch. */
export const SNAP_MOUSE = 24;
export const SNAP_TOUCH = 40;

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Bounds of a list of xyz triples (edges or vertices). Null when it is empty. */
export function boundsOf(xyz: ArrayLike<number>): { min: V3; max: V3 } | null {
  if (xyz.length < 3) return null;
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < xyz.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = xyz[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  return { min, max };
}

/** A work camera that shows the whole model from the front and a little above, whatever the picture's shape. */
export function fitOrbit(min: V3, max: V3, aspect: number): OrbitCam {
  const target: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const radius = Math.max(1e-3, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
  const half = Math.min(ORBIT_FOV / 2, Math.atan(Math.tan(ORBIT_FOV / 2) * Math.max(0.2, aspect)));
  return { yaw: (28 * Math.PI) / 180, pitch: (22 * Math.PI) / 180, dist: (radius / Math.sin(half)) * 1.15, target };
}

/** Where the work camera stands, and its right / up / forward axes. */
export function orbitBasis(c: OrbitCam): { eye: V3; right: V3; up: V3; fwd: V3 } {
  const cp = Math.cos(c.pitch);
  const dir: V3 = [cp * Math.sin(c.yaw), Math.sin(c.pitch), cp * Math.cos(c.yaw)];
  const eye: V3 = [c.target[0] + dir[0] * c.dist, c.target[1] + dir[1] * c.dist, c.target[2] + dir[2] * c.dist];
  const fwd = norm([-dir[0], -dir[1], -dir[2]]);
  const right = norm(cross(fwd, [0, 1, 0]));
  const up = cross(right, fwd);
  return { eye, right, up, fwd };
}

export interface Screen {
  x: number;
  y: number;
  /** Distance in front of the work camera (bigger = further). */
  z: number;
}

/** A world point on a picture of w x h CSS px seen through the work camera (null when it is behind the camera). */
export function toScreen(c: OrbitCam, p: V3, w: number, h: number, basis = orbitBasis(c)): Screen | null {
  const d = sub(p, basis.eye);
  const z = dot(d, basis.fwd);
  if (z < NEAR) return null;
  const f = h / 2 / Math.tan(ORBIT_FOV / 2);
  return { x: w / 2 + (f * dot(d, basis.right)) / z, y: h / 2 - (f * dot(d, basis.up)) / z, z };
}

/** Turn around the model by a drag of dx, dy CSS px (a drag across the whole picture height is about half a turn). */
export function orbitBy(c: OrbitCam, dx: number, dy: number, h: number): OrbitCam {
  const k = Math.PI / Math.max(100, h);
  return { ...c, yaw: c.yaw - dx * k, pitch: Math.max(-PITCH_MAX, Math.min(PITCH_MAX, c.pitch + dy * k)) };
}

/** Zoom by a factor (below 1 closer). */
export function zoomBy(c: OrbitCam, factor: number): OrbitCam {
  return { ...c, dist: Math.max(1e-3, Math.min(1e6, c.dist * factor)) };
}

/** Slide the view by a drag of dx, dy CSS px: the model follows the finger. */
export function panBy(c: OrbitCam, dx: number, dy: number, h: number): OrbitCam {
  const b = orbitBasis(c);
  const per = (2 * c.dist * Math.tan(ORBIT_FOV / 2)) / Math.max(1, h);
  const t: V3 = [
    c.target[0] - b.right[0] * dx * per + b.up[0] * dy * per,
    c.target[1] - b.right[1] * dx * per + b.up[1] * dy * per,
    c.target[2] - b.right[2] * dx * per + b.up[2] * dy * per,
  ];
  return { ...c, target: t };
}

/** The edges (6 numbers each) as screen line segments, those behind the camera cut at its near plane. Flat list: x1 y1 x2 y2 per segment. */
export function edgeSegments(c: OrbitCam, edges: Float32Array, w: number, h: number): Float32Array {
  const b = orbitBasis(c);
  const f = h / 2 / Math.tan(ORBIT_FOV / 2);
  const out = new Float32Array((edges.length / 6) * 4);
  let n = 0;
  for (let i = 0; i + 5 < edges.length; i += 6) {
    let a: V3 = [edges[i], edges[i + 1], edges[i + 2]];
    let e: V3 = [edges[i + 3], edges[i + 4], edges[i + 5]];
    let za = dot(sub(a, b.eye), b.fwd);
    let ze = dot(sub(e, b.eye), b.fwd);
    if (za < NEAR && ze < NEAR) continue;
    if (za < NEAR || ze < NEAR) {
      const t = (NEAR - za) / (ze - za);
      const m: V3 = [a[0] + (e[0] - a[0]) * t, a[1] + (e[1] - a[1]) * t, a[2] + (e[2] - a[2]) * t];
      if (za < NEAR) { a = m; za = NEAR; } else { e = m; ze = NEAR; }
    }
    const da = sub(a, b.eye);
    const de = sub(e, b.eye);
    out[n++] = w / 2 + (f * dot(da, b.right)) / za;
    out[n++] = h / 2 - (f * dot(da, b.up)) / za;
    out[n++] = w / 2 + (f * dot(de, b.right)) / ze;
    out[n++] = h / 2 - (f * dot(de, b.up)) / ze;
  }
  return out.subarray(0, n);
}

/** The nearest point of a screen segment to (px, py): its parameter 0..1 and the distance. */
function nearestOnSegment(ax: number, ay: number, bx: number, by: number, px: number, py: number): { t: number; d: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return { t, d: Math.hypot(ax + dx * t - px, ay + dy * t - py) };
}

export interface PickHit {
  p: V3;
  kind: 'vertex' | 'edge';
}

/**
 * What a tap at (px, py) lands on. With `snap` the nearest corner within `radius` CSS px; when several are about as near (within 8 px of
 * the nearest) the one closest to the work camera wins. Without snap, or with no corner near, the nearest point on the nearest edge
 * within `radius`. Null when the tap is on nothing (no point is made).
 */
export function pickOnModel(c: OrbitCam, picks: Pick<ProjectorPicks, 'edges' | 'vertices'>, w: number, h: number, px: number, py: number, snap: boolean, radius: number): PickHit | null {
  const b = orbitBasis(c);
  if (snap) {
    const v = picks.vertices;
    const near: { d: number; z: number; i: number }[] = [];
    for (let i = 0; i + 2 < v.length; i += 3) {
      const s = toScreen(c, [v[i], v[i + 1], v[i + 2]], w, h, b);
      if (!s) continue;
      const d = Math.hypot(s.x - px, s.y - py);
      if (d <= radius) near.push({ d, z: s.z, i });
    }
    if (near.length) {
      const dmin = Math.min(...near.map((n) => n.d));
      const best = near.filter((n) => n.d <= dmin + 8).sort((p, q) => p.z - q.z)[0];
      return { p: [v[best.i], v[best.i + 1], v[best.i + 2]], kind: 'vertex' };
    }
  }
  const e = picks.edges;
  let best: { d: number; z: number; i: number; t: number; za: number; ze: number } | null = null;
  for (let i = 0; i + 5 < e.length; i += 6) {
    const a: V3 = [e[i], e[i + 1], e[i + 2]];
    const f: V3 = [e[i + 3], e[i + 4], e[i + 5]];
    const sa = toScreen(c, a, w, h, b);
    const sf = toScreen(c, f, w, h, b);
    if (!sa || !sf) continue; // an edge that reaches behind the camera is not offered (rare, and nothing to aim at there)
    const n = nearestOnSegment(sa.x, sa.y, sf.x, sf.y, px, py);
    if (n.d > radius) continue;
    const z = sa.z + (sf.z - sa.z) * n.t;
    if (!best || n.d < best.d - 4 || (Math.abs(n.d - best.d) <= 4 && z < best.z)) best = { d: n.d, z, i, t: n.t, za: sa.z, ze: sf.z };
  }
  if (!best) return null;
  // the screen parameter is not the parameter along the 3D edge: undo the perspective
  const u = (best.t * best.za) / (best.ze * (1 - best.t) + best.t * best.za);
  const i = best.i;
  return { p: [e[i] + (e[i + 3] - e[i]) * u, e[i + 1] + (e[i + 4] - e[i + 1]) * u, e[i + 2] + (e[i + 5] - e[i + 2]) * u], kind: 'edge' };
}

/** Where the projector camera puts a world point in its picture (0..1, y down), kept inside the frame; the middle when it is behind the camera. */
export function frameOf(cam: CameraValue, p: V3, w: number, h: number): [number, number] {
  const a = projectPoint(cam, p, w, h);
  if (!a) return [0.5, 0.5];
  const k = (n: number) => Number(Math.min(1, Math.max(0, n)).toFixed(4));
  return [k(a[0]), k(a[1])];
}

/** The first id `p1`, `p2`... not used in the list. */
export function newPointId(ids: readonly string[]): string {
  let n = ids.length + 1;
  while (ids.includes(`p${n}`)) n++;
  return `p${n}`;
}

/** The marker of an existing point that a tap is on (the nearest within `radius`), as an index into `at`. */
export function markerAt(at: readonly ({ x: number; y: number } | null)[], px: number, py: number, radius: number): number {
  let best = -1;
  let bd = radius;
  at.forEach((s, i) => {
    if (!s) return;
    const d = Math.hypot(s.x - px, s.y - py);
    if (d <= bd) { bd = d; best = i; }
  });
  return best;
}

/** Index (in the usable points) of the point that fits worst, only when the node is solved and the fit is worse than 3 px. -1 otherwise. */
export function worstPoint(solved: boolean, rms: number, errors: readonly number[]): number {
  if (!solved || !(rms > 3) || !errors.length) return -1;
  let w = 0;
  errors.forEach((e, i) => { if (e > errors[w]) w = i; });
  return w;
}

/** The same error measured as if the picture were 1920 wide (what the node's summary line says), from the picture the picks were made on. */
export const errorPx = (err: number, picksWidth: number): number => (err * 1920) / Math.max(1, picksWidth);
