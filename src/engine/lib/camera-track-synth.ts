/**
 * A synthetic clip with KNOWN cameras for testing Camera Tracker end to end (camera-track-e2e.test.ts, opt-in; not used by the app): a CPU ray tracer
 * for a small room, a textured floor, three walls and four boxes, seen by an upright camera that walks and looks around. Ground truth frame: right-handed,
 * y up, the floor is y = 0, the camera is 1.5 above it (a little bob). Textures are 3D value noise at five scales, so SIFT has plenty of detail.
 */
import type { V3 } from './gen-camera';

export interface SynthCamera {
  position: V3;
  forward: V3;
  right: V3;
  up: V3;
}
export const SYNTH = { width: 480, height: 360, fovShortDeg: 55 };
export const synthFocal = () => (Math.min(SYNTH.width, SYNTH.height) / 2) / Math.tan((SYNTH.fovShortDeg * Math.PI) / 360);

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** The camera at `t` in 0..1: walks 5 m along the room and looks at a point that drifts, 1.5 above the floor. */
export function synthCameraAt(t: number): SynthCamera {
  const position: V3 = [-2.5 + 5 * t, 1.5 + 0.03 * Math.sin(7 * t), 4 - 0.9 * Math.sin(Math.PI * t)];
  const target: V3 = [0.9 * Math.cos(1.3 * t * 2) - 0.2, 0.9, -1.5 + 0.6 * Math.sin(2.5 * t)];
  const forward = norm(sub(target, position));
  const right = norm(cross(forward, [0, 1, 0]));
  return { position, forward, right, up: cross(right, forward) };
}

const BOXES: { c: V3; h: V3; tint: V3 }[] = [
  { c: [-1.5, 0.4, -1.0], h: [0.4, 0.4, 0.4], tint: [1, 0.7, 0.6] },
  { c: [1.2, 0.6, -2.0], h: [0.5, 0.6, 0.5], tint: [0.6, 0.8, 1] },
  { c: [0.2, 0.25, 0.5], h: [0.3, 0.25, 0.3], tint: [0.8, 1, 0.6] },
  { c: [-3, 0.9, -3], h: [0.5, 0.9, 0.5], tint: [1, 0.9, 0.5] },
];
const ROOM = { x: 7, z: 6 };

function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), u), l(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), u), v),
    l(l(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), u), l(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
}
function texture(p: V3, tint: V3, seed: number): V3 {
  let v = 0;
  const F = [1.5, 4, 9, 20, 44];
  const W = [0.28, 0.26, 0.22, 0.14, 0.1];
  for (let i = 0; i < 5; i++) v += W[i] * noise3(p[0] * F[i] + seed, p[1] * F[i] + seed * 2, p[2] * F[i] + seed * 3);
  const hue = noise3(p[0] * 2 + 9, p[1] * 2 + 5, p[2] * 2 + 1);
  const g = Math.min(1, Math.max(0, (v - 0.5) * 2.2 + 0.5));
  return [g * (0.7 + 0.3 * hue) * tint[0], g * tint[1], g * (1 - 0.3 * hue) * tint[2]];
}

interface Hit {
  t: number;
  n: V3;
  tint: V3;
  seed: number;
}
function hitScene(o: V3, d: V3): Hit | null {
  let best: Hit | null = null;
  const take = (h: Hit) => {
    if (h.t > 1e-4 && (!best || h.t < best.t)) best = h;
  };
  // floor y = 0
  if (d[1] < -1e-6) {
    const t = -o[1] / d[1];
    const x = o[0] + d[0] * t, z = o[2] + d[2] * t;
    if (Math.abs(x) <= ROOM.x && z >= -ROOM.z && z <= ROOM.z + 2) take({ t, n: [0, 1, 0], tint: [0.9, 0.85, 0.8], seed: 1 });
  }
  // walls: z = -6, x = -7, x = 7
  const wall = (axis: 0 | 2, at: number, n: V3, seed: number) => {
    if (Math.abs(d[axis]) < 1e-6) return;
    const t = (at - o[axis]) / d[axis];
    const p: V3 = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
    if (p[1] < 0 || p[1] > 4) return;
    if (axis === 2 && Math.abs(p[0]) > ROOM.x) return;
    if (axis === 0 && (p[2] < -ROOM.z || p[2] > ROOM.z + 2)) return;
    take({ t, n, tint: [0.8, 0.9, 1], seed });
  };
  wall(2, -ROOM.z, [0, 0, 1], 2);
  wall(0, -ROOM.x, [1, 0, 0], 3);
  wall(0, ROOM.x, [-1, 0, 0], 4);
  BOXES.forEach((b, i) => {
    let t0 = -Infinity, t1 = Infinity;
    let nrm: V3 = [0, 1, 0];
    for (let a = 0; a < 3; a++) {
      if (Math.abs(d[a]) < 1e-9) {
        if (o[a] < b.c[a] - b.h[a] || o[a] > b.c[a] + b.h[a]) return;
        continue;
      }
      const ta = (b.c[a] - b.h[a] - o[a]) / d[a], tb = (b.c[a] + b.h[a] - o[a]) / d[a];
      const near = Math.min(ta, tb), far = Math.max(ta, tb);
      if (near > t0) {
        t0 = near;
        nrm = [0, 0, 0];
        nrm[a] = d[a] > 0 ? -1 : 1;
      }
      t1 = Math.min(t1, far);
    }
    if (t0 <= t1 && t0 > 1e-4) take({ t: t0, n: nrm, tint: b.tint, seed: 10 + i });
  });
  return best;
}

/** Straight RGBA of the clip at `t` (0..1). */
export function renderSynthFrame(t: number): Uint8ClampedArray {
  const cam = synthCameraAt(t);
  const { width: W, height: H } = SYNTH;
  const f = synthFocal();
  const out = new Uint8ClampedArray(W * H * 4);
  const light = norm([-0.4, 1, 0.5]);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const a = (i + 0.5 - W / 2) / f, b = -(j + 0.5 - H / 2) / f;
      const d = norm([cam.forward[0] + a * cam.right[0] + b * cam.up[0], cam.forward[1] + a * cam.right[1] + b * cam.up[1], cam.forward[2] + a * cam.right[2] + b * cam.up[2]]);
      const h = hitScene(cam.position, d);
      let c: V3 = [0.12, 0.13, 0.16];
      if (h) {
        const p: V3 = [cam.position[0] + d[0] * h.t, cam.position[1] + d[1] * h.t, cam.position[2] + d[2] * h.t];
        const tx = texture(p, h.tint, h.seed);
        const lam = 0.55 + 0.45 * Math.max(0, h.n[0] * light[0] + h.n[1] * light[1] + h.n[2] * light[2]);
        c = [tx[0] * lam, tx[1] * lam, tx[2] * lam];
      }
      const o = (j * W + i) * 4;
      out[o] = c[0] * 255;
      out[o + 1] = c[1] * 255;
      out[o + 2] = c[2] * 255;
      out[o + 3] = 255;
    }
  }
  return out;
}

/** Distance from a ground-truth point to the nearest surface of the room (floor, three walls, boxes). */
export function distanceToScene(p: V3): number {
  let best = Math.abs(p[1]);
  best = Math.min(best, Math.abs(p[2] + ROOM.z), Math.abs(p[0] + ROOM.x), Math.abs(p[0] - ROOM.x));
  for (const b of BOXES) {
    const q: V3 = [Math.abs(p[0] - b.c[0]) - b.h[0], Math.abs(p[1] - b.c[1]) - b.h[1], Math.abs(p[2] - b.c[2]) - b.h[2]];
    const out = Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0));
    const inside = Math.min(Math.max(q[0], q[1], q[2]), 0);
    best = Math.min(best, Math.abs(out + inside));
  }
  return best;
}
