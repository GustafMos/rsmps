/**
 * Where the camera stands in the endless row of rooms, and where each room sits, for one position. Pure.
 * The next room stands inside this room's screen, `k` times its size; falling one section shrinks the world by `k` about one point,
 * so position alone decides the picture and going from one section to the next never jumps.
 */
import type { V3 } from './geo';
import type { Shape } from './sets';

export interface Place {
  k: number;
  T: V3;
  ap: { w: number; h: number; x: number; y: number };
}

export interface Level {
  /** Index of the room, 0..count-1. */
  room: number;
  pos: V3;
  s: number;
}

export interface Look {
  position: number;
  speed: number;
  pointerX: number;
  pointerY: number;
  open: number;
  sway: number;
  /** Seconds round the loop, for the sway: a whole number of cycles of each. */
  phase: number;
  loopSeconds: number;
}

export interface View {
  base: number;
  u: number;
  cur: number;
  /** The room whose screen you sit in front of when open. */
  target: number;
  targetLevel: number;
  /** Outermost first is levels[0] (the room around you), then this one and three inside its screen. */
  levels: Level[];
  eye: V3;
  pitch: number;
  yaw: number;
  roll: number;
  fov: number;
  /** The screen you sit in front of, in its room's units. */
  rect: { w: number; h: number; y: number; z: number };
  /** Shift of the picture, as shares of its width and height (the view moves so the screen sits beside the words). */
  offX: number;
  offY: number;
  /** Position at which the camera goes through the glass, 0..1 of a section. */
  glassAt: number;
}

export const mod = (a: number, n: number): number => ((a % n) + n) % n;
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const TAU = Math.PI * 2;

/** `rate` radians a second, made a whole number of turns per loop (none when the loop is too short for half a turn). */
export const turn = (rate: number, phase: number, loopSeconds: number): number => phase * TAU * Math.round((rate * loopSeconds) / TAU);

/** Where in a section the camera passes the glass of the screen. Pure. */
export function glassAt(place: Place, d: number): number {
  const F = place.T[2] / (1 - place.k);
  return Math.log(-F / (d - F)) / Math.log(place.k);
}

export function viewOf(look: Look, count: number, place: (i: number) => Place, shape: Shape, aspect: number, big: boolean): View {
  const { W, H, D, d, portrait } = shape;
  const position = mod(look.position, count);
  let base = Math.floor(position);
  let u = position - base;
  if (u > 1 - 1e-9) {
    base += 1;
    u = 0;
  }
  const cur = mod(base, count);
  const r = place(cur);
  const kk = r.k ** u;
  const F: V3 = [r.T[0] / (1 - r.k), r.T[1] / (1 - r.k), r.T[2] / (1 - r.k)];
  const cam: V3 = [(0 - F[0]) * kk + F[0], (H / 2 - F[1]) * kk + F[1], (d - F[2]) * kk + F[2]];
  const t = (rate: number) => turn(rate, look.phase, look.loopSeconds);
  const lx = clamp(look.pointerX, -1.6, 1.6) * 0.9;
  const ly = -clamp(look.pointerY, -1, 1) * 0.8;
  cam[0] += (Math.sin(t(0.63)) * 0.07 * look.sway + lx * 0.55) * kk;
  cam[1] += (Math.sin(t(0.91)) * 0.045 * look.sway - ly * 0.35) * kk;
  let yaw = -lx * 0.13;
  let pitch = -ly * 0.09;
  const roll = Math.sin(t(0.4)) * 0.004 * look.sway;
  const baseFov = shape.fov;
  let fov = baseFov + clamp(Math.abs(look.speed) - 0.1, 0, 3) * 7;

  const levels: Level[] = [];
  const prev = place(mod(cur - 1, count));
  levels.push({ room: mod(cur - 1, count), s: 1 / prev.k, pos: [-prev.T[0] / prev.k, -prev.T[1] / prev.k, -prev.T[2] / prev.k] });
  levels.push({ room: cur, s: 1, pos: [0, 0, 0] });
  for (let L = 2; L < 5; L++) {
    const up = levels[L - 1];
    const rr = place(up.room);
    levels.push({ room: mod(up.room + 1, count), s: up.s * rr.k, pos: [up.pos[0] + rr.T[0] * up.s, up.pos[1] + rr.T[1] * up.s, up.pos[2] + rr.T[2] * up.s] });
  }

  // sit down in front of the screen of the room you are in
  const lv = Math.floor(position + 0.22) - base;
  const target = mod(base + lv, count);
  const tr = place(target);
  const sw = portrait ? W * 0.94 : Math.min(W * 0.48, ((H * 0.84 * 16) / 9) * 0.6);
  const sh = portrait ? sw * 0.66 : sw * 0.6;
  const rect = { w: sw, h: sh, y: clamp(tr.ap.y + (portrait ? 0 : 0.05), sh / 2 + 0.1, H - sh / 2 - 0.1), z: -D + 0.9 };
  const e = clamp(look.open);
  let offX = 0;
  let offY = 0;
  if (e > 0) {
    const tn = Math.tan((baseFov * Math.PI) / 360);
    const frac = portrait ? 0.95 : big ? 0.45 : 0.5;
    let dist = sw / (2 * tn * aspect * frac);
    if (!portrait) dist = Math.max(dist, sh / (2 * tn * 0.82));
    let ps = 1;
    const at: V3 = [0, 0, 0];
    for (let j = 0; j < lv; j++) {
      const rr = place(mod(base + j, count));
      for (let a = 0; a < 3; a++) at[a] += rr.T[a] * ps;
      ps *= rr.k;
    }
    const seat: V3 = [(tr.ap.x + lx * 0.12) * ps + at[0], (rect.y - ly * 0.08) * ps + at[1], (rect.z + dist) * ps + at[2]];
    for (let a = 0; a < 3; a++) cam[a] = lerp(cam[a], seat[a], e);
    yaw *= 1 - e * 0.8;
    pitch *= 1 - e * 0.8;
    fov = lerp(fov, baseFov, e);
    offX = portrait ? 0 : -(big ? 0.205 : 0.215) * e;
    offY = portrait ? 0.275 * e : 0;
  }
  return { base, u, cur, target, targetLevel: clamp(lv + 1, 0, 4), levels, eye: cam, pitch, yaw, roll, fov, rect, offX, offY, glassAt: glassAt(r, d) };
}

/** Column-major 4x4 for WebGPU: view (camera turned pitch, yaw, roll) then perspective with a shifted window. */
export function viewProj(view: Pick<View, 'eye' | 'pitch' | 'yaw' | 'roll' | 'fov' | 'offX' | 'offY'>, aspect: number, near = 0.02, far = 120): Float32Array {
  const [a, b] = [Math.cos(view.pitch), Math.sin(view.pitch)];
  const [c, d] = [Math.cos(view.yaw), Math.sin(view.yaw)];
  const [e, f] = [Math.cos(view.roll), Math.sin(view.roll)];
  // camera axes (columns of Rx * Ry * Rz)
  const X: V3 = [c * e, a * f + b * e * d, b * f - a * e * d];
  const Y: V3 = [-c * f, a * e - b * f * d, b * e + a * f * d];
  const Z: V3 = [d, -b * c, a * c];
  const p = view.eye;
  const dot = (v: V3) => v[0] * p[0] + v[1] * p[1] + v[2] * p[2];
  const top = near * Math.tan((view.fov * Math.PI) / 360);
  const height = 2 * top;
  const width = aspect * height;
  const l = -width / 2 + view.offX * width;
  const t = top - view.offY * height;
  const m00 = (2 * near) / width;
  const m11 = (2 * near) / height;
  const m20 = (2 * l + width) / width;
  const m21 = (2 * t - height) / height;
  const m22 = far / (near - far);
  const m32 = (near * far) / (near - far);
  // view rows are the camera axes
  const out = new Float32Array(16);
  const V = [
    [X[0], X[1], X[2], -dot(X)],
    [Y[0], Y[1], Y[2], -dot(Y)],
    [Z[0], Z[1], Z[2], -dot(Z)],
    [0, 0, 0, 1],
  ];
  const P = [
    [m00, 0, m20, 0],
    [0, m11, m21, 0],
    [0, 0, m22, m32],
    [0, 0, -1, 0],
  ];
  for (let col = 0; col < 4; col++) for (let row = 0; row < 4; row++) out[col * 4 + row] = P[row].reduce((s, v, k) => s + v * V[k][col], 0);
  return out;
}

export interface Post {
  rip: number;
  ripAt: number;
  speed: number;
}

/** The ripple just past the glass and the streaks of speed: from where you are and how fast, never from a clock. Pure. */
export function postOf(view: View, speed: number, ripple: number, streaks: number, open: number): Post {
  const past = mod(view.u - view.glassAt, 1);
  const ease = clamp(past / 0.03);
  const rip = ripple * Math.exp(-past * 8.5) * ease * ease * (3 - 2 * ease);
  return { rip, ripAt: past * 5, speed: streaks * clamp((Math.abs(speed) - 0.2) / 1.8) * (1 - clamp(open)) };
}

/** How strong the glass of a level is: most on the screen you are about to go through. */
export function glassOf(level: number, u: number, camZ: number, d: number, open: number): number {
  if (level >= 3) return 0.85;
  if (level === 2) return lerp(0.85, 0.2, u * u * u);
  if (level === 1) return (0.2 + 0.75 * Math.exp(-((camZ / (d * 0.17)) ** 2))) * (1 - clamp(open));
  return 0;
}
