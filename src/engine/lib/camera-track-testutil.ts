/**
 * Test helpers for Camera Tracker: a COLMAP-style model with known cameras and a floor, made from a list of camera centres and look-at points.
 * Not used by the app.
 */
import { matToQuat, type ColmapCamera } from './colmap';
import type { CameraTrackModel } from './camera-track';
import type { V3 } from './gen-camera';

const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export function lcg(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

export const SIZE = { width: 640, height: 480 };
export const FOCAL = 460;

/** A COLMAP image (world -> camera) for a camera at `c` looking at `t`, upright against `down` (the world's down direction). */
export function colmapImage(name: string, c: V3, t: V3, down: V3 = [0, 1, 0]) {
  const f = norm([t[0] - c[0], t[1] - c[1], t[2] - c[2]]);
  const right = norm(cross(down, f));
  const dn = cross(f, right);
  const R = [right[0], right[1], right[2], dn[0], dn[1], dn[2], f[0], f[1], f[2]];
  const tr: V3 = [-(R[0] * c[0] + R[1] * c[1] + R[2] * c[2]), -(R[3] * c[0] + R[4] * c[1] + R[5] * c[2]), -(R[6] * c[0] + R[7] * c[1] + R[8] * c[2])];
  return { name, q: matToQuat(R), t: tr, cameraId: 1 };
}

/**
 * An arc of `n` cameras 1.5 above a floor, looking at the middle of the scene; the world is y-DOWN like most COLMAP worlds (floor at y = +1.5,
 * cameras at y = 0). Points: a floor and a few boxes standing on it.
 */
export function arcModel(n = 24, opts: { k?: number; floorPoints?: number; skip?: (i: number) => boolean } = {}): { model: CameraTrackModel; camera: ColmapCamera } {
  const rand = lcg(7);
  const images = [];
  for (let i = 0; i < n; i++) {
    if (opts.skip?.(i)) continue;
    const a = -0.9 + (1.8 * i) / Math.max(1, n - 1);
    images.push(colmapImage(`frame_${String(i).padStart(5, '0')}.jpg`, [4 * Math.sin(a), 0 + 0.05 * Math.sin(3 * a), -4 * Math.cos(a)], [0, 1.0, 0]));
  }
  const pts: number[] = [];
  const tracks: number[] = [];
  const add = (x: number, y: number, z: number) => {
    pts.push(x, y, z);
    tracks.push(0, n - 1);
  };
  for (let i = 0; i < (opts.floorPoints ?? 500); i++) add((rand() - 0.5) * 7, 1.5 + (rand() - 0.5) * 0.004, (rand() - 0.5) * 7);
  for (let b = 0; b < 4; b++) {
    const cx = (rand() - 0.5) * 4, cz = (rand() - 0.5) * 4;
    for (let i = 0; i < 40; i++) add(cx + (rand() - 0.5) * 0.8, 1.5 - rand() * 0.9, cz + (rand() - 0.5) * 0.8);
  }
  const camera: ColmapCamera = { id: 1, model: 'SIMPLE_RADIAL', width: SIZE.width, height: SIZE.height, params: [FOCAL, SIZE.width / 2, SIZE.height / 2, opts.k ?? 0] };
  return { model: { cameras: [camera], images, points: pts, tracks, error: 0.4 }, camera };
}

/** COLMAP's own projection of a world point (pinhole part): pixels, or null behind the camera. */
export function colmapProject(img: { q: number[]; t: number[] }, cam: ColmapCamera, p: V3): [number, number] | null {
  const [w, x, y, z] = img.q;
  const R = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
  const X = R[0] * p[0] + R[1] * p[1] + R[2] * p[2] + img.t[0];
  const Y = R[3] * p[0] + R[4] * p[1] + R[5] * p[2] + img.t[1];
  const Z = R[6] * p[0] + R[7] * p[1] + R[8] * p[2] + img.t[2];
  if (Z < 0.2) return null;
  return [(cam.params[0] * X) / Z + cam.params[1], (cam.params[0] * Y) / Z + cam.params[2]];
}
