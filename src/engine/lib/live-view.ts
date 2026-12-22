/**
 * The camera a node last drew with, when that camera is the node's own (nothing wired), and the middle of what it drew.
 * ONLY THE VIEWER reads this (Orbit view starts from it, so the picture does not jump and turns around the thing). No node may read it:
 * a node is affected only by what is wired into it (docs/ENGINE.md).
 */
import type { CameraValue, Vec3 } from '../types';

export interface LiveView {
  /** The node's own camera; null when so far it has only drawn through a wired one. */
  camera: CameraValue | null;
  centre: Vec3;
}

export const LIVE_VIEWS_MAX = 64;
/** Keyed by the node's path (`ctx.path`), least recently drawn first. */
export const liveViews: Map<string, LiveView> = new Map();

/** `camera` null = drawn through a wired camera: an earlier own camera is kept (Orbit view wires its work camera, and must not overwrite it). */
export function publishView(path: string, camera: CameraValue | null, centre: Vec3): void {
  const own = camera ?? liveViews.get(path)?.camera ?? null;
  liveViews.delete(path);
  liveViews.set(path, { camera: own, centre: [centre[0], centre[1], centre[2]] });
  while (liveViews.size > LIVE_VIEWS_MAX) liveViews.delete(liveViews.keys().next().value as string);
}

/**
 * The same view (position and direction), with the target moved along the view line to the depth of `centre`, so turning the camera goes
 * round the thing. Unchanged when the centre is not clearly in front. An orthographic camera keeps its size.
 */
export function reaim(cam: CameraValue, centre: Vec3): CameraValue {
  const f = [cam.target[0] - cam.position[0], cam.target[1] - cam.position[1], cam.target[2] - cam.position[2]];
  const n = Math.hypot(f[0], f[1], f[2]);
  if (!(n > 1e-9)) return cam;
  const u = [f[0] / n, f[1] / n, f[2] / n];
  const p = cam.position;
  const d = (centre[0] - p[0]) * u[0] + (centre[1] - p[1]) * u[1] + (centre[2] - p[2]) * u[2];
  if (!(d > 0.05)) return cam;
  return { ...cam, target: [p[0] + u[0] * d, p[1] + u[1] * d, p[2] + u[2] * d] };
}
