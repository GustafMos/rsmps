/** The camera over the table and the sun's view, as column-major matrices for WebGPU (depth 0..1). Pure. */
import { PW, Y0, clamp, smooth } from './mech';

export type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3): V3 => mul(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));
const mix3 = (a: V3, b: V3, t: number): V3 => add(a, mul(sub(b, a), t));
export const V = { sub, add, mul, dot, cross, mix: mix3 };

export function multiply(a: Float32Array, b: Float32Array): Float32Array {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
export function lookAt(eye: V3, at: V3, up: V3): Float32Array {
  const z = norm(sub(eye, at));
  const x = norm(cross(up, z));
  const y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
}
/** Perspective with a zoom and a shift of the picture (in shares of its width and height, to the left and up). */
export function perspective(fov: number, aspect: number, near: number, far: number, zoom: number, ox: number, oy: number): Float32Array {
  const f = zoom / Math.tan((fov * Math.PI) / 360);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 2 * ox, -2 * oy, far / (near - far), -1, 0, 0, (near * far) / (near - far), 0]);
}
export function sunMatrix(): Float32Array {
  const view = lookAt([-3.6, 6.2, 4.6], [0, 0, 0], [0, 1, 0]);
  const [l, r, b, t, n, f] = [-4.6, 4.6, -4.2, 4.6, 2, 16];
  const proj = new Float32Array([2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, 1 / (n - f), 0, -(r + l) / (r - l), -(t + b) / (t - b), n / (n - f), 1]);
  return multiply(proj, view);
}

export interface Card {
  /** Corners in the world: top left, top right, bottom right, bottom left. */
  corners: V3[];
}

export interface CameraInput {
  width: number;
  height: number;
  portrait: boolean;
  /** Page position 0..last. */
  p: number;
  last: number;
  pointer: [number, number];
  /** A turn once a loop. */
  sway: number;
  open: number;
  card: Card | null;
  /** 0..1: the book moves over (wide) or up (tall) for words that lie on it. */
  aside?: number;
  /** Live: the angle of the slow drift, in place of the loop's. */
  loop?: number | null;
}

export function cameraOf(c: CameraInput): { eye: V3; vp: Float32Array } {
  const asp = c.width / c.height;
  const fov = c.portrait ? 40 : 30;
  const tn = Math.tan((fov * Math.PI) / 360);
  // shut: straight down on the cover
  const dist = Math.max(3.14 / 0.72 / (2 * tn), 2.38 / 0.82 / (2 * tn * asp));
  const closedEnd = c.p > c.last / 2;
  const cx = closedEnd ? -2.38 / 2 : 2.38 / 2;
  const eyeA: V3 = [cx, Y0 + dist, 0.001];
  const atA: V3 = [cx, Y0, 0];
  const el = ((c.portrait ? 39 : 30) * Math.PI) / 180 + c.pointer[1] * 0.06;
  const az = c.pointer[0] * 0.11 + (c.loop == null ? c.sway : Math.sin(c.loop)) * 0.018;
  const d = c.portrait ? 2.13 / (tn * asp) : Math.max(8.35, 3.0 / (tn * asp));
  const ty = c.portrait ? 1.74 : 0.98;
  const atB: V3 = [0, ty, c.portrait ? 0.1 : 0.15];
  const eyeB: V3 = [Math.sin(az) * Math.cos(el) * d, ty + Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d];
  const b = smooth(closedEnd ? c.last - c.p : c.p);
  let eye = mix3(eyeA, eyeB, b);
  let at = mix3(atA, atB, b);
  let up = norm([0, b, -(1 - b)]);
  const side = smooth(c.aside ?? 0);
  let zoom = 1 - (c.portrait ? 0.25 : 0.12) * side;
  let oy = c.portrait ? -0.058 * b + 0.29 * side : -0.012 * b;
  let ox = c.portrait ? 0 : 0.2 * side;
  const s = c.card ? smooth(c.open) : 0;
  if (c.card && s > 0) {
    // lean in until the card is seen head on
    const [tl, tr, br, bl] = c.card.corners;
    const mid = mul(add(tl, br), 0.5);
    let wx = sub(tr, tl);
    const cw = Math.hypot(...wx);
    wx = norm(wx);
    let wy = sub(tl, bl);
    const ch = Math.hypot(...wy);
    wy = norm(wy);
    const wn = norm(add(add(cross(wx, wy), mul(wx, c.portrait ? 0 : -0.07 + c.pointer[0] * 0.08)), mul(wy, 0.05 + c.pointer[1] * 0.06)));
    const far = Math.max(cw / ((c.portrait ? 0.95 : 0.68) * 2 * tn * asp), ch / ((c.portrait ? 0.6 : 0.76) * 2 * tn));
    // on a phone the words of an open project slide up from below, so the card is held in the upper part
    const aim = c.portrait ? sub(mid, mul(wy, 0.24 * 2 * far * tn)) : mid;
    eye = mix3(eye, add(mul(wn, far), aim), s);
    at = mix3(at, aim, s);
    up = norm(mix3(up, wy, s));
    zoom += (1 - zoom) * clamp(s, 0, 1);
    oy *= 1 - clamp(s, 0, 1);
    ox *= 1 - clamp(s, 0, 1);
  }
  const proj = perspective(fov, asp, 0.5, 60, zoom, ox, oy);
  return { eye, vp: multiply(proj, lookAt(eye, at, up)) };
}
/** A world point as 0..1 of the picture, top left origin. */
export function project(vp: Float32Array, p: V3): [number, number] {
  const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12];
  const y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13];
  const w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
  return [x / w / 2 + 0.5, 0.5 - y / w / 2];
}
export const COVER_W = PW;
