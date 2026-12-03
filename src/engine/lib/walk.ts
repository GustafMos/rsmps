/**
 * Walk Controls camera maths (pure). The node's numbers are where you have walked to: an offset from the input camera's position
 * (scene units, world axes), a turn (yaw) and a look up / down (pitch) added to the way the input camera faces.
 * Yaw 0 faces +z; a positive yaw turns towards +x (to the right of a camera that faces +z with y up).
 */
import type { CameraValue } from '../types';
import { defaultRigCamera } from './motion-rig';

export interface WalkState {
  moveX: number;
  moveY: number;
  moveZ: number;
  /** Degrees, added to the input camera's heading (positive: turn right). */
  turn: number;
  /** Degrees, added to the input camera's pitch (positive: look up). */
  lookUp: number;
}

export const WALK_ZERO: WalkState = { moveX: 0, moveY: 0, moveZ: 0, turn: 0, lookUp: 0 };
export const MAX_PITCH = 89;

const D2R = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Heading and pitch (degrees) of the way a camera faces. */
export function cameraAngles(cam: Pick<CameraValue, 'position' | 'target'>): { yaw: number; pitch: number } {
  const d = [cam.target[0] - cam.position[0], cam.target[1] - cam.position[1], cam.target[2] - cam.position[2]];
  const len = Math.hypot(d[0], d[1], d[2]);
  if (len < 1e-6) return { yaw: 0, pitch: 0 };
  return { yaw: Math.atan2(d[0], d[2]) / D2R, pitch: Math.asin(clamp(d[1] / len, -1, 1)) / D2R };
}

/** Unit vector for a heading and pitch in degrees. */
export function forwardOf(yawDeg: number, pitchDeg: number): [number, number, number] {
  const y = yawDeg * D2R;
  const p = pitchDeg * D2R;
  return [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)];
}

/** The walked camera: the base camera moved by the offset and turned by turn / lookUp (pitch held within ±89 so the view never flips). */
export function walkCamera(base: CameraValue | null | undefined, s: WalkState): CameraValue {
  const cam = base ?? defaultRigCamera();
  const d0 = Math.hypot(cam.target[0] - cam.position[0], cam.target[1] - cam.position[1], cam.target[2] - cam.position[2]);
  const dist = d0 < 1e-3 ? 1 : d0;
  const a = cameraAngles(cam);
  const f = forwardOf(a.yaw + s.turn, clamp(a.pitch + s.lookUp, -MAX_PITCH, MAX_PITCH));
  const position: [number, number, number] = [cam.position[0] + s.moveX, cam.position[1] + s.moveY, cam.position[2] + s.moveZ];
  const target: [number, number, number] = [position[0] + f[0] * dist, position[1] + f[1] * dist, position[2] + f[2] * dist];
  return { ...cam, position, target };
}

/** Has the walker moved or turned at all? */
export const isHome = (s: WalkState): boolean => s.moveX === 0 && s.moveY === 0 && s.moveZ === 0 && s.turn === 0 && s.lookUp === 0;
