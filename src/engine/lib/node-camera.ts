/**
 * A wired camera for nodes that draw their own 3D (Mandelbulb, Hypercube, Frame Array, Fake 360, Sweep 360): the camera as rays or as a projector,
 * and the node's own camera motion put on top of whichever camera is used. World as in lib/gen-camera.ts (x right, y up, z into the screen).
 */
import type { CameraValue } from '../types';
import { cameraBasis, orbitPosition, type V3 } from './gen-camera';

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** Height of the world a default 3D Camera shows at its target (Lens: Perspective, 40 degrees across the shorter side, automatic distance 4.5). */
export const DEFAULT_VIEW_HEIGHT = 2 * 4.5 * Math.tan((40 * Math.PI) / 360);

/** The note a node shows for a lens it cannot draw. */
export const LENS_NOTE = 'This lens is treated as a normal (perspective) one';

/** Half the field of view of a perspective lens, as a tangent. A lens drawn as one though it is not (fisheye, panorama) stops at 120 degrees. */
const halfTan = (cam: CameraValue, fovMax: number): number => Math.tan((Math.min(cam.projection === 'perspective' ? fovMax : 120, Math.max(1, cam.fov)) * Math.PI) / 360);

export interface CameraRays {
  origin: V3;
  forward: V3;
  right: V3;
  up: V3;
  /** Flat lens: the rays are `origin + right * sx + up * sy` going along `forward`; else from `origin` along `forward + right * sx + up * sy`. */
  ortho: boolean;
  /** A lens that is neither perspective nor orthographic (drawn as perspective: the node says so). */
  other: boolean;
}

/**
 * The camera for a frame of width x height, with sx, sy running -1..1 across it (right, up). Lens shift is folded in. `fovMax` caps the
 * field of view of a perspective lens (degrees, across the shorter side).
 */
export function cameraRays(cam: CameraValue, width: number, height: number, fovMax = 170): CameraRays {
  const b = cameraBasis(cam);
  const short = Math.min(width, height);
  const ortho = cam.projection === 'orthographic';
  const other = !ortho && cam.projection !== 'perspective';
  const t = ortho ? Math.max(0.001, cam.orthoSize) / 2 : halfTan(cam, fovMax);
  const right = mul(b.right, (t * width) / short);
  const up = mul(b.up, (t * height) / short);
  const sh: V3 = [0, 1, 2].map((i) => -2 * t * (b.right[i] * cam.shift[0] + b.up[i] * cam.shift[1])) as V3;
  const moved = (p: V3): V3 => [p[0] + sh[0], p[1] + sh[1], p[2] + sh[2]];
  return { origin: ortho ? moved(b.position) : [...b.position], forward: ortho ? b.forward : moved(b.forward), right, up, ortho, other };
}

/** Where a world point lands: shares of the frame height from its middle (x right, y DOWN), and how far ahead of the camera it is. */
export function cameraProjector(cam: CameraValue, width: number, height: number): (p: V3) => { x: number; y: number; depth: number } {
  const b = cameraBasis(cam);
  const short = Math.min(width, height);
  const ortho = cam.projection === 'orthographic';
  const t = ortho ? Math.max(0.001, cam.orthoSize) / 2 : halfTan(cam, 170);
  return (p) => {
    const d = sub(p, b.position);
    const depth = dot(d, b.forward);
    const k = ortho ? t : depth * t;
    const nx = dot(d, b.right) / k + cam.shift[0] * 2;
    const ny = dot(d, b.up) / k + cam.shift[1] * 2;
    return { x: (nx * short) / (2 * height), y: (-ny * short) / (2 * height), depth };
  };
}

/**
 * A node's own camera motion on top of any camera: first the height angle changes about the target (`elDeg`), then position and target turn
 * about the world's upright axis through the origin (`azDeg`, the thing seen revolves). (0, 0) is the camera as it is.
 */
export function spinCamera(cam: CameraValue, azDeg: number, elDeg: number): CameraValue {
  let position: V3 = [...cam.position];
  let target: V3 = [...cam.target];
  if (elDeg) {
    const off = sub(position, target);
    const d = Math.hypot(off[0], off[1], off[2]) || 1e-6;
    const az = (Math.atan2(off[0], -off[2]) * 180) / Math.PI;
    const el = (Math.asin(Math.max(-1, Math.min(1, off[1] / d))) * 180) / Math.PI;
    position = orbitPosition(target, d, az, Math.max(Math.min(-89, el), Math.min(Math.max(89, el), el + elDeg)));
  }
  if (azDeg % 360) {
    const a = (azDeg * Math.PI) / 180;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const turn = (p: V3): V3 => [p[0] * c - p[2] * s, p[1], p[2] * c + p[0] * s];
    position = turn(position);
    target = turn(target);
  }
  return { ...cam, position, target };
}

/** Widest look-around view (degrees) a wired camera gives. */
const LOOK_FOV_MAX = 150;

/**
 * A panorama's look-around view (lib/pano.ts) as a camera in the middle of the sphere: it looks where Look turn and Look tilt point (yaw
 * right, pitch up), and its field of view is Look view angle (left to right) turned into the shorter side's.
 */
export function lookCamera(turnDeg: number, tiltDeg: number, viewDeg: number, width: number, height: number): CameraValue {
  const turn = (turnDeg * Math.PI) / 180;
  const tilt = (tiltDeg * Math.PI) / 180;
  const t = (Math.tan((viewDeg * Math.PI) / 360) * Math.min(width, height)) / width;
  const camera: CameraValue = {
    kind: 'camera',
    projection: 'perspective',
    fov: (2 * Math.atan(t) * 180) / Math.PI,
    orthoSize: 2,
    position: [0, 0, 0],
    target: [Math.cos(tilt) * Math.sin(turn), Math.sin(tilt), Math.cos(tilt) * Math.cos(turn)],
    roll: 0,
    shift: [0, 0],
  };
  // straight up or down the camera basis no longer knows which way was forward: roll it there
  if (Math.abs(camera.target[1]) > 0.999) {
    const b = cameraBasis(camera);
    const want: V3 = [Math.cos(turn), 0, -Math.sin(turn)];
    camera.roll = (Math.atan2(dot(b.up, want), dot(b.right, want)) * 180) / Math.PI;
  }
  return camera;
}

/**
 * The rays of a wired camera looking out from the middle of a sphere (its position does not count). A flat lens has no meaning there, so
 * every lens is a perspective one; `other` says the wired one was not.
 */
export function lookRays(cam: CameraValue, width: number, height: number): CameraRays {
  const flat = cam.projection === 'orthographic';
  const rays = cameraRays(flat ? { ...cam, projection: 'perspective' } : cam, width, height, LOOK_FOV_MAX);
  return flat ? { ...rays, other: true } : rays;
}
