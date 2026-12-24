/**
 * Builds one room as geometry, for a picture of a given shape: the five sides, the screen's frame and the decor. Pure (no GPU).
 * A room is a box of W x H x D, open towards the camera, with a screen in the back wall.
 */
import { Builder, P, type Paint, type V3, type Col } from './geo';
import type { Decor, RoomData, Surface, TvKind, DecorKind } from './data';

const PI = Math.PI;
const rnd = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export interface Shape {
  W: number;
  H: number;
  D: number;
  portrait: boolean;
  /** Distance of the camera from the front of the room, and the view angle in degrees. */
  d: number;
  fov: number;
}

/** The room for a picture of this shape (width / height). `angle` 0 = the usual view angle. Steps of 0.1 so a small change keeps the sets. Pure. */
export function shapeOf(aspect: number, angle = 0): Shape {
  const portrait = aspect < 0.9;
  const step = (v: number) => Math.round(v * 20) / 20;
  const H = portrait ? step(Math.min(7.4, Math.max(4.6, 3.6 / aspect))) : 3.75;
  const W = portrait ? 3.6 : step(Math.min(8.4, Math.max(4.6, 3.75 * aspect)));
  const D = portrait ? 5.6 : 5;
  const fov = angle > 0 ? angle : portrait ? 56 : 40;
  const t = Math.tan((fov * PI) / 360);
  return { W, H, D, portrait, d: Math.min(H / 2 / t, W / 2 / (t * aspect)), fov };
}

export interface Screen {
  w: number;
  h: number;
  x: number;
  y: number;
}

export interface Anim {
  kind: 'spin' | 'coin' | 'balloon' | 'planet';
  pos: V3;
  seed: number;
  start: number;
  count: number;
}

export interface Built {
  shape: Shape;
  k: number;
  ap: Screen;
  /** The point the next room shrinks into the screen around. */
  T: V3;
  G: number;
  bezelTop: number;
  bezelBot: number;
  vertices: Float32Array;
  /** Vertices of the still part; the moving pieces follow. */
  still: number;
  anims: Anim[];
  /** Where each wall picture lies: a model matrix for the unit square. */
  pictures: Float32Array[];
}

interface Ctx extends Shape {
  b: Builder;
  ap: Screen;
  G: number;
  room: RoomData;
  bezelTop: number;
  bezelBot: number;
  anim(kind: Anim['kind'], pos: V3, make: (a: Builder) => void, seed?: number): void;
}

export const paintOf = (s: Surface): Paint => ({ c: s.a, c2: s.b, p: s.p === 'none' ? 0 : P[s.p], s: s.s });
const glow = (c: Col): Paint => ({ c, p: P.glow });

function shell(c: Ctx): void {
  const { b, W, H, D, ap, room } = c;
  const x = W / 2;
  const { floor, ceil, left, right, back } = room;
  if (floor.p !== 'none') b.quad([-x, 0, 0], [x, 0, 0], [x, 0, -D], [-x, 0, -D], paintOf(floor), [[-x, 0], [x, 0], [x, D], [-x, D]]);
  if (ceil.p !== 'none') b.quad([-x, H, -D], [x, H, -D], [x, H, 0], [-x, H, 0], paintOf(ceil));
  if (left.p !== 'none') b.quad([-x, 0, 0], [-x, 0, -D], [-x, H, -D], [-x, H, 0], paintOf(left));
  if (right.p !== 'none') b.quad([x, 0, -D], [x, 0, 0], [x, H, 0], [x, H, -D], paintOf(right));
  if (back.p !== 'none') {
    const l = ap.x - ap.w / 2;
    const r = ap.x + ap.w / 2;
    const t = ap.y + ap.h / 2;
    const m = ap.y - ap.h / 2;
    // rays start at the screen
    const [ox, oy] = back.p === 'rays' ? [ap.x, ap.y] : [0, 0];
    const q = (x0: number, y0: number, x1: number, y1: number) => b.quad([x0, y0, -D], [x1, y0, -D], [x1, y1, -D], [x0, y1, -D], paintOf(back), [[x0 - ox, y0 - oy], [x1 - ox, y0 - oy], [x1 - ox, y1 - oy], [x0 - ox, y1 - oy]]);
    q(-x, 0, l, H);
    q(r, 0, x, H);
    q(l, 0, r, m);
    q(l, t, r, H);
  }
}

/** A frame on a wall for each picture (into the geometry), and where its picture goes. */
function frames(c: Ctx): Float32Array[] {
  const { b, W, H, D, G, room } = c;
  const { assets, spots, frame, size } = room.pictures;
  if (!assets.length) return [];
  const w = G * size;
  const h = (w * 9) / 16;
  return spots.map((spot) => {
    const back = spot.side === 'back';
    const side = spot.side === 'left' ? 1 : spot.side === 'right' ? -1 : 0;
    const a = 0.62;
    const rx = back ? 1 : Math.sin(a);
    const rz = back ? 0 : (side > 0 ? -1 : 1) * Math.cos(a);
    const nx = side * Math.cos(a);
    const nz = back ? 1 : Math.sin(a);
    const x = back ? (spot.inset * W) / 2 : -side * (W / 2 - spot.inset);
    const cx = x + side * ((w / 2) * Math.sin(a) + 0.03);
    const y = H * spot.height;
    const z = back ? -D + 0.02 : -D * spot.depth;
    const at = (u: number, v: number, o: number): V3 => [cx + rx * u + nx * o, y + v, z + rz * u + nz * o];
    const bw = w / 2 + 0.05;
    const bh = h / 2 + 0.05;
    b.quad(at(-bw, -bh, 0), at(bw, -bh, 0), at(bw, bh, 0), at(-bw, bh, 0), { c: frame });
    const [tx, ty, tz] = at(0, 0, 0.012);
    return new Float32Array([rx * w, 0, rz * w, 0, 0, h, 0, 0, nx, 0, nz, 0, tx, ty, tz, 1]);
  });
}

/** The unit square moved, turned (about y, then z, after a tip about x) and sized; `foot` puts its bottom edge at the place. */
export function place(at: V3, w: number, h: number, ry = 0, rz = 0, rx = 0, foot = false): Float32Array {
  const [cy, sy, cz, sz, cx, sx] = [Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz), Math.cos(rx), Math.sin(rx)];
  // columns of Rx * Ry * Rz
  const X = [cy * cz, cx * sz + sx * cz * sy, sx * sz - cx * cz * sy];
  const Y = [-cy * sz, cx * cz - sx * sz * sy, sx * cz + cx * sz * sy];
  const Z = [sy, -sx * cy, cx * cy];
  const up = foot ? h / 2 : 0;
  return new Float32Array([X[0] * w, X[1] * w, X[2] * w, 0, Y[0] * h, Y[1] * h, Y[2] * h, 0, Z[0], Z[1], Z[2], 0, at[0] + Y[0] * up, at[1] + Y[1] * up, at[2] + Y[2] * up, 1]);
}

export interface Standing {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
}

/** Where a figure of this width over height stands, from its spot. */
export function standing(spot: { x: number; z: number; h: number; y: number; unlit: boolean }, aspect: number, shape: Shape, G: number): Standing {
  const { W, H, D, portrait } = shape;
  let h = spot.h * G * (portrait && !spot.y ? 1.32 : 1);
  const most = W * (portrait ? 0.46 : 0.34);
  if (h * aspect > most && !spot.unlit) h = most / aspect;
  const w = h * aspect;
  const limit = W / 2 - w * 0.45;
  return { x: Math.min(limit, Math.max(-limit, (spot.x * W) / 2)), y: spot.y * H, z: -spot.z * D + (spot.unlit ? 0.06 : 0), w, h };
}

/** Size and place of the title, for a title bitmap of `aspect` (width over height). */
export function titleBox(at: 'above' | 'top' | 'floor', built: Pick<Built, 'shape' | 'bezelTop'>): { maxW: number; maxH: number; center: V3; tip: number } {
  const { W, H, D } = built.shape;
  const room = H - built.bezelTop;
  if (at === 'floor') return { maxW: W * 0.72, maxH: D * 0.42, center: [0, 0.02, -D * 0.5], tip: -PI / 2 };
  if (at === 'top') return { maxW: W * 0.6, maxH: H * 0.2, center: [0, H * 0.88, -D + 0.07], tip: 0 };
  return { maxW: W * 0.84, maxH: Math.max(0.1, room * 0.82), center: [0, built.bezelTop + room * 0.5, -D + 0.07], tip: 0 };
}

/* ------------------------------------------------ screen frames ------------------------------------------------ */

type Edge = [number, number, number, number];
function bez(c: Ctx, o: Paint, bw: Edge, opt: { n?: number; round?: number }, depth = 0.22) {
  const { b, ap, D, G } = c;
  const s = G / 3.75;
  const [l, r, t, m] = bw.map((v) => v * s);
  b.bezel(ap.x, ap.y, -D + 0.01, ap.w / 2, ap.h / 2, l, r, t, m, depth * s, o, opt);
  c.bezelTop = ap.y + ap.h / 2 + t;
  c.bezelBot = ap.y - ap.h / 2 - m;
  return { l, r, t, m, s, z: -D + depth * s + 0.01 };
}
/** Legs down to the floor. */
function legs(c: Ctx, o: Paint, spread: number, z: number, r: number, splay = 0): void {
  const { b, ap } = c;
  const y = c.bezelBot;
  if (y < 0.05) return;
  for (const i of [-1, 1]) b.tube([ap.x + i * ap.w * spread, y + 0.02, z], [ap.x + i * (ap.w * spread + splay), 0, z], r, r * 0.6, o, 8);
}
function stand(c: Ctx, o: Paint): void {
  const { b, ap, D } = c;
  if (c.bezelBot > 0.04) b.box(ap.x, c.bezelBot / 2, -D + 0.35, ap.w * 1.15, c.bezelBot, 0.7, o);
}

const TV: Record<Exclude<TvKind, 'none'>, (c: Ctx, col: Col | null) => void> = {
  wood(c, col) {
    const o = { c: col ?? '#7a3612', c2: '#3d1604', p: P.wood, s: 0.5 };
    const q = bez(c, o, [0.22, 0.62, 0.22, 0.2], { n: 10, round: 7 }, 0.45);
    const { b, ap } = c;
    const x = ap.x + ap.w / 2 + q.r * 0.56;
    for (const j of [0.28, 0.02]) b.tube([x, ap.y + ap.h * j, q.z], [x, ap.y + ap.h * j, q.z + 0.09 * q.s], 0.13 * q.s, 0.11 * q.s, { c: '#f4ead2' }, 18);
    for (let i = 0; i < 5; i++) b.box(x, ap.y - ap.h * 0.16 - i * 0.075 * q.s, q.z, 0.34 * q.s, 0.028 * q.s, 0.02, { c: '#2a1002' });
    b.ball(ap.x, c.bezelTop - 0.02, q.z - 0.2, 0.09 * q.s, { c: '#222222' }, 10);
    legs(c, { c: '#2a1002' }, 0.42, q.z - 0.15, 0.06 * q.s, 0.18 * q.s);
  },
  monitor(c, col) {
    const q = bez(c, { c: col ?? '#101114' }, [0.1, 0.1, 0.1, 0.16], { n: 30, round: 14 }, 0.12);
    c.b.box(c.ap.x + c.ap.w / 2 - 0.1, c.bezelBot + q.m * 0.5, q.z, 0.05, 0.05, 0.02, glow('#3cff6e'));
  },
  billboard(c, col) {
    const q = bez(c, { c: col ?? '#ffd400' }, [0.26, 0.26, 0.26, 0.26], { n: 40, round: 40 }, 0.12);
    const { b, ap, D } = c;
    b.bezel(ap.x, ap.y, -D + 0.005, ap.w / 2 + q.l, ap.h / 2 + q.t, 0.08 * q.s, 0.08 * q.s, 0.08 * q.s, 0.08 * q.s, 0.14 * q.s, { c: '#1a0502' }, { n: 40, round: 40 });
    for (const i of [-1, 1]) b.tube([ap.x + i * ap.w * 0.38, c.bezelBot, -D + 0.16], [ap.x + i * ap.w * 0.38, 0, -D + 0.16], 0.08 * q.s, 0.08 * q.s, { c: '#2a0a06' }, 8);
    for (let i = -2; i <= 2; i++) {
      const x = ap.x + i * ap.w * 0.24;
      b.tube([x, c.bezelTop + 0.06, q.z - 0.1], [x, c.bezelTop + 0.2 * q.s, q.z + 0.35 * q.s], 0.014, 0.014, { c: '#111111' }, 6);
      b.ball(x, c.bezelTop + 0.2 * q.s, q.z + 0.35 * q.s, 0.07 * q.s, glow('#fff2b0'), 8);
    }
    c.bezelTop += 0.24 * q.s;
  },
  porthole(c, col) {
    const q = bez(c, { c: col ?? '#8c97a2', c2: '#e9f1ff', p: P.chrome }, [0.34, 0.34, 0.34, 0.34], { n: 4, round: 2.7 }, 0.3);
    const { b, ap } = c;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * PI * 2;
      const cs = Math.cos(a);
      const sn = Math.sin(a);
      const k = (Math.abs(cs) ** 3 + Math.abs(sn) ** 3) ** (-1 / 3);
      b.ball(ap.x + cs * k * (ap.w / 2 + q.l * 0.45), ap.y + sn * k * (ap.h / 2 + q.t * 0.45), q.z, 0.055 * q.s, { c: '#2c333b', c2: '#aaaabb', p: P.chrome }, 8);
    }
  },
  fridge(c, col) {
    const { b, ap, D, G } = c;
    const s = G / 3.75;
    const o = { c: col ?? '#8fd8c8', c2: '#e8fffa', p: P.flat };
    b.bezel(ap.x, ap.y, -D + 0.01, ap.w / 2, ap.h / 2, 0.2 * s, 0.34 * s, 0.8 * s, ap.y - ap.h / 2 - 0.06, 0.5 * s, o, { n: 9, round: 5 });
    c.bezelTop = ap.y + ap.h / 2 + 0.8 * s;
    b.box(ap.x + 0.07 * s, ap.y + ap.h / 2 + 0.26 * s, -D + 0.5 * s + 0.02, ap.w + 0.5 * s, 0.025 * s, 0.02, { c: '#3f7d72' });
    for (const [y, h] of [[ap.y + ap.h / 2 + 0.5 * s, 0.3 * s], [ap.y, 0.8 * s]]) b.tube([ap.x + ap.w / 2 + 0.17 * s, y - h / 2, -D + 0.62 * s], [ap.x + ap.w / 2 + 0.17 * s, y + h / 2, -D + 0.62 * s], 0.04 * s, 0.04 * s, { c: '#cfd6da', c2: '#ffffff', p: P.chrome }, 10);
    const R = rnd(5);
    const cols = ['#ff3d6e', '#ffd400', '#2b8cff', '#ff7a00', '#7b2fff'];
    for (let i = 0; i < 8; i++) {
      const x = ap.x - ap.w / 2 + R() * ap.w;
      const y = ap.y + ap.h / 2 + 0.36 * s + R() * 0.34 * s;
      b.box(x, y, -D + 0.51 * s + 0.02, 0.12 * s, 0.12 * s, 0.02, { c: cols[i % 5] }, 0, R() - 0.5);
    }
  },
  temple(c, col) {
    const { b, ap, D, G } = c;
    const s = G / 3.75;
    bez(c, { c: '#d8a21c', c2: '#fff0a0', p: P.chrome }, [0.12, 0.12, 0.12, 0.12], { n: 16, round: 16 }, 0.16);
    const red = { c: col ?? '#c4141c' };
    const x = ap.w / 2 + 0.34 * s;
    const top = ap.y + ap.h / 2 + 0.3 * s;
    for (const i of [-1, 1]) {
      b.tube([ap.x + i * x, 0, -D + 0.4], [ap.x + i * x, top + 0.2 * s, -D + 0.4], 0.15 * s, 0.13 * s, red, 14);
      b.tube([ap.x + i * x, 0, -D + 0.4], [ap.x + i * x, 0.2 * s, -D + 0.4], 0.22 * s, 0.19 * s, { c: '#1d1d22' }, 14);
    }
    b.box(ap.x, top + 0.06 * s, -D + 0.4, x * 2 + 0.7 * s, 0.2 * s, 0.24 * s, red);
    const roof = { c: '#14505a', c2: '#1f7682', p: P.vstripe, s: 0.13 * s };
    b.box(ap.x, top + 0.38 * s, -D + 0.4, x * 1.5, 0.2 * s, 0.55 * s, roof);
    for (const i of [-1, 1]) {
      b.box(ap.x + i * (x * 0.75 + 0.3 * s), top + 0.44 * s, -D + 0.4, 0.75 * s, 0.16 * s, 0.55 * s, roof, 0, i * 0.34);
      b.ball(ap.x + i * (x * 0.75 + 0.66 * s), top + 0.6 * s, -D + 0.4, 0.08 * s, { c: '#ffce3a' }, 8);
    }
    c.bezelTop = top + 0.5 * s;
  },
  curtain(c, col) {
    const q = bez(c, { c: col ?? '#f8d808' }, [0.1, 0.1, 0.1, 0.08], { n: 20, round: 20 }, 0.14);
    const { b, ap, D } = c;
    const s = q.s;
    const red = { c: '#8c0712', c2: '#e01c2e', p: P.vstripe, s: 0.14 * s };
    for (const i of [-1, 1]) {
      for (let j = 0; j < 5; j++) {
        const x = ap.x + i * (ap.w / 2 + q.l + 0.09 * s + j * 0.14 * s);
        b.tube([x, 0, -D + 0.18 + (j % 2) * 0.1], [x + i * 0.02, c.bezelTop + 0.3 * s, -D + 0.18], 0.11 * s, 0.085 * s, red, 9);
      }
    }
    for (let j = 0; j <= 12; j++) {
      const u = (j / 12) * 2 - 1;
      b.ball(ap.x + u * (ap.w / 2 + 0.7 * s), c.bezelTop + 0.25 * s - Math.abs(Math.sin(u * PI * 2.5)) * 0.13 * s, -D + 0.3, 0.17 * s, { c: '#a80a18', c2: '#e2273a', p: P.fur, s: 1 }, 10);
    }
    stand(c, { c: '#3a0308' });
    c.bezelTop += 0.4 * s;
  },
  pan(c, col) {
    const q = bez(c, { c: col ?? '#23252a', c2: '#8d949c', p: P.chrome }, [0.26, 0.26, 0.26, 0.26], { n: 3.2, round: 2.1 }, 0.24);
    const { b, ap, D } = c;
    b.bezel(ap.x, ap.y, -D + 0.005, ap.w / 2 + q.l * 0.93, ap.h / 2 + q.t * 0.93, 0.1 * q.s, 0.1 * q.s, 0.1 * q.s, 0.1 * q.s, 0.28 * q.s, { c: '#3b3f46' }, { n: 2.2, round: 2.2 });
    b.tube([ap.x + ap.w / 2 + q.r * 0.5, ap.y - ap.h * 0.3, -D + 0.2], [ap.x + ap.w / 2 + q.r + 1.0 * q.s, ap.y - ap.h * 0.62, -D + 0.5], 0.1 * q.s, 0.085 * q.s, { c: '#17181b' }, 10);
    for (const [dx, dy] of [[-0.5, 0.6], [0.35, 0.64]]) {
      b.disc(ap.x + dx * ap.w, ap.y + dy * ap.h + q.t * 0.4, q.z + 0.02, 0.22 * q.s, { c: '#fffdf2' });
      b.ball(ap.x + dx * ap.w, ap.y + dy * ap.h + q.t * 0.4, q.z + 0.02, 0.09 * q.s, { c: '#ffb100' }, 10);
    }
    stand(c, { c: '#f4f4f6', c2: '#d6d6da', p: P.tile, s: 0.25 });
    for (let i = 0; i < 4; i++) b.tube([ap.x + (i - 1.5) * 0.24 * q.s, c.bezelBot - 0.1, -D + 0.71], [ap.x + (i - 1.5) * 0.24 * q.s, c.bezelBot - 0.1, -D + 0.77], 0.07 * q.s, 0.06 * q.s, { c: '#111111' }, 12);
    c.bezelTop += 0.2 * q.s;
  },
  gilt(c, col) {
    const gold = { c: col ?? '#d9a521', c2: '#fff3b0', p: P.chrome };
    const q = bez(c, gold, [0.22, 0.22, 0.22, 0.22], { n: 8, round: 4 }, 0.2);
    const { b, ap } = c;
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * PI * 2;
      const cs = Math.cos(a);
      const sn = Math.sin(a);
      const k = (Math.abs(cs) ** 5 + Math.abs(sn) ** 5) ** (-1 / 5);
      b.ball(ap.x + cs * k * (ap.w / 2 + q.l * 0.8), ap.y + sn * k * (ap.h / 2 + q.t * 0.8), q.z, (i % 2 ? 0.07 : 0.11) * q.s, { c: '#c8900f', c2: '#ffe680', p: P.chrome }, 8);
    }
    b.ball(ap.x, c.bezelTop + 0.06, q.z - 0.05, 0.19 * q.s, gold, 12);
    stand(c, { c: '#4a0a10', c2: '#73121c', p: P.wood, s: 0.4 });
    c.bezelTop += 0.24 * q.s;
  },
  cabinet(c, col) {
    const q = bez(c, { c: col ?? '#2a1152' }, [0.22, 0.22, 0.55, 0.5], { n: 30, round: 20 }, 0.42);
    const { b, ap, D } = c;
    b.box(ap.x, c.bezelTop - q.t * 0.45, q.z + 0.02, ap.w * 1.02, q.t * 0.62, 0.05, glow('#ff2d95'));
    b.box(ap.x, c.bezelBot + q.m * 0.62, -D + 0.62 * q.s, ap.w + q.l * 2, 0.12 * q.s, 0.45 * q.s, { c: '#111022' });
    for (const [dx, k] of [[0.05, '#ffd400'], [0.22, '#27e3ff'], [0.39, '#ff3344']] as const) b.ball(ap.x + dx * ap.w, c.bezelBot + q.m * 0.62 + 0.08 * q.s, -D + 0.7 * q.s, 0.07 * q.s, glow(k), 10);
    const jx = ap.x - ap.w * 0.3;
    const jy = c.bezelBot + q.m * 0.66;
    b.tube([jx, jy, -D + 0.7 * q.s], [jx, jy + 0.2 * q.s, -D + 0.75 * q.s], 0.02, 0.02, { c: '#dddddd' }, 8);
    b.ball(jx, jy + 0.22 * q.s, -D + 0.75 * q.s, 0.08 * q.s, { c: '#ff1d3c' }, 10);
    for (const i of [-1, 1]) b.box(ap.x + i * (ap.w / 2 + q.l + 0.03), ap.y, -D + 0.25, 0.07, ap.h + q.t + q.m, 0.5, glow('#27e3ff'));
    stand(c, { c: '#1a0a33' });
  },
  windscreen(c, col) {
    const q = bez(c, { c: col ?? '#0c0b0a' }, [0.3, 0.3, 0.2, 0.14], { n: 7, round: 6 }, 0.2);
    const { b, ap, D, W } = c;
    const s = q.s;
    for (const i of [-1, 1]) b.tube([ap.x + i * (ap.w / 2 + q.l * 0.6), c.bezelBot, -D + 0.25], [ap.x + i * (ap.w / 2 + q.l * 0.2), c.bezelTop + 0.1, -D + 0.25], 0.09 * s, 0.07 * s, { c: '#1a1715' }, 8);
    const dy = Math.max(0.2, c.bezelBot - 0.04);
    b.box(0, dy / 2, -D + 0.55, W * 0.98, dy, 1.1, { c: '#241a14', c2: '#3a2a1e', p: P.carpet, s: 2 });
    b.box(0, dy + 0.02, -D + 1.06, W * 0.98, 0.07, 0.14, { c: '#120d0a' });
    for (let i = 0; i < 3; i++) {
      const x = ap.x + (i - 1) * 0.36 * s + ap.w * 0.28;
      b.disc(x, dy * 0.72, -D + 1.11, 0.13 * s, glow('#ffcf6a'), { inner: 0.105 * s });
      b.box(x, dy * 0.72 + 0.04 * s, -D + 1.115, 0.015, 0.09 * s, 0.01, glow('#ff4b2b'), 0, i * 0.7 - 0.7);
    }
    const wx = ap.x - ap.w * 0.3;
    const wy = dy * 0.66;
    const wr = Math.min(0.55 * s, dy * 0.62);
    const dark = { c: '#0e0b09' };
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * PI * 2;
      const a2 = ((i + 1) / 28) * PI * 2;
      b.tube([wx + Math.cos(a) * wr, wy + Math.sin(a) * wr, -D + 1.35], [wx + Math.cos(a2) * wr, wy + Math.sin(a2) * wr, -D + 1.35], 0.05 * s, 0.05 * s, dark, 7, false);
    }
    for (const a of [PI / 2 + PI, 0, PI]) b.tube([wx, wy, -D + 1.3], [wx + Math.cos(a) * wr, wy + Math.sin(a) * wr, -D + 1.35], 0.035 * s, 0.035 * s, dark, 7);
    b.box(ap.x, c.bezelTop - 0.04, -D + 0.45, ap.w * 0.3, 0.11 * s, 0.05, { c: '#c9d4da', c2: '#ffffff', p: P.chrome });
    b.tube([ap.x, c.bezelTop + 0.3 * s, -D + 0.3], [ap.x, c.bezelTop - 0.04, -D + 0.45], 0.015, 0.015, { c: '#111111' }, 6);
    b.box(ap.x + ap.w * 0.22, c.bezelTop - 0.3 * s, -D + 0.45, 0.12 * s, 0.16 * s, 0.02, { c: '#2faf5c' }, 0, 0.2);
    c.bezelTop += 0.2 * s;
  },
};

/* ---------------------------------------------------- decor ---------------------------------------------------- */

/** A colour of a decor slot, or its own. */
type Pick3 = (i: number, own: Col) => Col;
type Make = (c: Ctx, col: Pick3, amount: number) => void;
const many = (n: number, amount: number) => Math.max(0, Math.min(Math.round(n * amount), n * 3));
const sides = [-1, 1] as const;

const DECOR: Record<Exclude<DecorKind, 'none'>, Make> = {
  arches(c, col) {
    const { b, W, H, D } = c;
    const own = ['#c2185b', '#ffcf3a', '#5a1a00'];
    for (const i of sides) {
      for (let j = 0; j < 3; j++) {
        const z = -D * (0.18 + j * 0.3);
        const x = i * (W / 2 - 0.04);
        for (let k = 0; k < 3; k++) {
          const r = D * 0.11 - k * D * 0.028;
          const o = { c: col(k, own[k]) };
          for (let t = 0; t < 12; t++) {
            const a = (t / 12) * PI;
            const a2 = ((t + 1) / 12) * PI;
            b.tube([x, H * 0.5 + Math.sin(a) * r, z + Math.cos(a) * r], [x, H * 0.5 + Math.sin(a2) * r, z + Math.cos(a2) * r], 0.035, 0.035, o, 6, false);
          }
          for (const e of [-r, r]) b.tube([x, 0, z + e], [x, H * 0.5, z + e], 0.035, 0.035, o, 6);
        }
      }
    }
  },
  /** Five upright stripes over floor, ceiling and back wall; the side walls take the first and last. */
  stripes(c, col) {
    const { b, W, H, D, ap, room } = c;
    const cols = [col(0, '#f2ac1a'), col(1, '#1a2a78'), col(2, '#8ba348'), room.left.a, room.right.a];
    const w = W / 5;
    for (let i = 0; i < 5; i++) {
      const x0 = -W / 2 + i * w;
      const x1 = x0 + w;
      const o = { c: cols[i] };
      b.quad([x0, 0, 0], [x1, 0, 0], [x1, 0, -D], [x0, 0, -D], o);
      b.quad([x0, H, -D], [x1, H, -D], [x1, H, 0], [x0, H, 0], o);
      const l = ap.x - ap.w / 2;
      const r = ap.x + ap.w / 2;
      const q = (a: number, y0: number, z: number, y1: number) => {
        if (z - a > 0.001) b.quad([a, y0, -D], [z, y0, -D], [z, y1, -D], [a, y1, -D], o);
      };
      q(x0, 0, Math.min(x1, l), H);
      q(Math.max(x0, r), 0, x1, H);
      q(Math.max(x0, l), 0, Math.min(x1, r), ap.y - ap.h / 2);
      q(Math.max(x0, l), ap.y + ap.h / 2, Math.min(x1, r), H);
    }
    b.quad([-W / 2, 0, 0], [-W / 2, 0, -D], [-W / 2, H, -D], [-W / 2, H, 0], { c: cols[0] });
    b.quad([W / 2, 0, -D], [W / 2, 0, 0], [W / 2, H, 0], [W / 2, H, -D], { c: cols[4] });
  },
  stalks(c, col, amount) {
    const { b, W, D } = c;
    const R = rnd(11);
    const o = { c: col(0, '#3a0400') };
    for (let i = 0; i < many(26, amount); i++) {
      const s = i % 2 ? 1 : -1;
      const x = s * (W / 2 - 0.15 - R() * 0.3);
      const z = -D * (0.12 + R() * 0.85);
      const dx = (R() - 0.5) * 0.2;
      b.tube([x, 0, z], [x + dx, 0.3 + R() * 0.7, z], 0.012, 0.004, o, 5);
    }
  },
  lanterns(c, col) {
    const { b, W, H, D } = c;
    for (const i of sides) {
      for (let j = 0; j < 4; j++) {
        const z = -D * (0.1 + j * 0.29);
        b.tube([i * (W / 2 - 0.1), 0, z], [i * (W / 2 - 0.1), H, z], 0.1, 0.1, { c: col(0, '#c4141c') }, 12);
        b.ball(i * (W * 0.36), H - 0.42 - (j % 2) * 0.15, z, 0.2, { c: col(1, '#ff2a2a'), c2: col(2, '#ffb020'), p: P.hstripe, s: 0.07 }, 12, 0.85);
        b.tube([i * (W * 0.36), H, z], [i * (W * 0.36), H - 0.25, z], 0.008, 0.008, { c: '#330000' }, 4);
      }
    }
  },
  grass(c, col, amount) {
    const { b, W, D } = c;
    const R = rnd(23);
    const cols = [col(0, '#d9bb62'), col(1, '#a98f38'), col(2, '#8c7a2e'), '#e6cf84'];
    for (let i = 0; i < many(520, amount); i++) {
      const x = (R() - 0.5) * W * 0.96;
      const z = -0.3 - R() * (D - 0.4);
      if (Math.abs(x) < W * 0.14 && z > -D * 0.85) continue;
      const h = 0.1 + R() * 0.28;
      const dx = (R() - 0.5) * 0.16;
      b.tube([x, 0, z], [x + dx, h, z + (R() - 0.5) * 0.1], 0.014, 0.001, { c: cols[i % 4] }, 3, false);
    }
  },
  trees(c, col) {
    const { b, W, D } = c;
    const R = rnd(31);
    for (const [x, z, s] of [[-0.82, 0.9, 1], [0.84, 0.8, 1.25]]) {
      const px = (x * W) / 2;
      const pz = -D * z;
      b.tube([px, 0, pz], [px, 1.2 * s, pz], 0.07, 0.05, { c: col(0, '#4a3420') }, 8);
      for (let k = 0; k < 7; k++) {
        const bx = px + (R() - 0.5) * 0.5;
        const by = 1.2 * s + R() * 0.45;
        b.ball(bx, by, pz + (R() - 0.5) * 0.3, 0.26, { c: col(1, '#3d5c25'), c2: col(2, '#6d8c34'), p: P.fur, s: 1 }, 9);
      }
    }
  },
  balloon(c, col) {
    const { W, H, D, G } = c;
    c.anim('balloon', [W * 0.27, H * 0.74, -D * 0.4], (q) => {
      q.ball(0, 0, 0, G * 0.085, { c: col(0, '#d5101e'), c2: col(1, '#ff5964'), p: P.chrome }, 16, 1.2);
      q.tube([0, -G * 0.1, 0], [0.05, -G * 0.34, 0], 0.006, 0.006, { c: col(2, '#eeeeee') }, 4);
    });
  },
  foil(c, col, amount) {
    const { b, W, D } = c;
    const R = rnd(41);
    for (let i = 0; i < many(30, amount); i++) {
      const s = i % 2 ? 1 : -1;
      const x = s * (W / 2 - R() * 0.5);
      const y = R() * 0.25;
      const z = -D * (0.1 + R() * 0.9);
      b.ball(x, y, z, 0.12 + R() * 0.3, { c: col(0, '#ffcf52'), c2: col(1, '#7a2c00'), p: P.foil, s: 3 }, 6, 0.7, true);
    }
  },
  rocks(c, col, amount) {
    const { b, W, D } = c;
    const R = rnd(7);
    for (let i = 0; i < many(34, amount); i++) {
      const s = i % 2 ? 1 : -1;
      const x = s * (W * 0.22 + R() * W * 0.27);
      const r = 0.05 + R() * R() * 0.4;
      b.ball(x, r * 0.2, -D * (0.08 + R() * 0.9), r, { c: col(0, '#8b919d'), p: P.moon }, 8, 0.65, true);
    }
  },
  planet(c, col) {
    const { W, H, D, G, portrait } = c;
    c.anim('planet', [W * 0.36, H * (portrait ? 0.9 : 0.8), -D * (portrait ? 0.4 : 0.8)], (q) => q.ball(0, 0, 0, G * 0.11, { c: col(0, '#2458c8'), c2: col(1, '#5fd0a0'), p: P.haze, s: 3 }, 22));
  },
  flag(c, col) {
    const { b, W, D, G } = c;
    b.tube([-W * 0.32, 0, -D * 0.75], [-W * 0.32, G * 0.42, -D * 0.75], 0.015, 0.015, { c: col(2, '#cccccc') }, 6);
    b.box(-W * 0.32 + 0.22, G * 0.37, -D * 0.75, 0.44, 0.27, 0.02, { c: col(0, '#e23b3b'), c2: col(1, '#ffffff'), p: P.hstripe, s: 0.07 });
  },
  neon(c, col) {
    const { b, W, H, D } = c;
    for (const i of sides) for (let j = 0; j < 4; j++) b.box(i * (W / 2 - 0.05), H / 2, -D * (0.12 + j * 0.26), 0.06, H * 0.9, 0.1, glow(j % 2 ? col(0, '#ff6a18') : col(1, '#1fe0d8')));
  },
  teeth(c, col) {
    const { b, D, ap } = c;
    const tw = ap.w / 7;
    for (let i = 0; i < 7; i++) {
      const x = ap.x - ap.w / 2 + tw * (i + 0.5);
      for (const s of [1, -1]) {
        const h = ap.h * (s > 0 ? 0.11 : 0.08) * (1 - (0.35 * Math.abs(i - 3)) / 3);
        b.box(x, ap.y + s * (ap.h / 2 + h * 0.1), -D + 0.09, tw * 0.86, h, 0.07, { c: col(0, '#e8f4e0'), c2: '#cfe0c8', p: P.flat });
      }
    }
    b.bezel(ap.x, ap.y, -D + 0.035, ap.w / 2, ap.h / 2, ap.w * 0.08, ap.w * 0.08, ap.h * 0.1, ap.h * 0.1, 0.05, { c: col(1, '#4a0c10'), c2: col(2, '#8a1c20'), p: P.fur, s: 2 }, { n: 12, round: 2.3 });
    c.bezelTop = ap.y + ap.h * 0.8;
    c.bezelBot = ap.y - ap.h * 0.8;
  },
  mirrorballs(c, col, amount) {
    const { b, W, H, D, G } = c;
    const R = rnd(91);
    const disco = { c: col(0, '#27d8ff'), c2: '#f4ffff', p: P.chrome };
    const red = { c: col(1, '#ff2e4a'), c2: '#ffd0d8', p: P.chrome };
    [[0.82, 0.68, 0.4, 0.12], [-0.84, 0.74, 0.55, 0.1], [0.7, 0.86, 0.82, 0.06], [-0.66, 0.86, 0.2, 0.05], [0.82, 0.34, 0.25, 0.09], [-0.8, 0.3, 0.3, 0.08]].forEach(([x, y, z, r], i) =>
      c.anim('spin', [(x * W) / 2, y * H, -D * z], (q) => {
        q.ball(0, 0, 0, G * r, i % 3 === 1 ? red : disco, 11, 1, true);
        q.tube([0, G * r, 0], [0, H * (1 - y), 0], 0.006, 0.006, { c: '#aaaaaa' }, 4);
      }),
    );
    for (let i = 0; i < many(60, amount); i++) {
      const s = i % 2 ? 1 : -1;
      const x = s * (W * 0.2 + R() * W * 0.28);
      const y = R() * 0.12;
      const z = -D * (0.1 + R() * 0.85);
      b.ball(x, y, z, 0.02 + R() * 0.07, i % 5 ? disco : red, 5, 1, true);
    }
  },
  bunting(c, col) {
    const { b, W, H, D } = c;
    const flag = [col(0, '#ffd400'), col(1, '#21c7c0'), '#ffffff', '#7b2fff', col(2, '#ff3344')];
    for (let r = 0; r < 3; r++) {
      const z = -D * (0.18 + r * 0.3);
      for (let i = 0; i <= 14; i++) {
        const u = (i / 14) * 2 - 1;
        const x = ((u * W) / 2) * 0.98;
        const y = H - 0.02 - (1 - u * u) * H * 0.025;
        b.tri([[x - 0.1, y, z], [x + 0.1, y, z], [x, y - 0.2, z]], [0, 0, 1], [[0, 0], [1, 0], [0.5, 1]], { c: flag[(i + r) % 5], p: P.glow });
      }
    }
  },
  counters(c, col) {
    const { b, W, D, G } = c;
    const cups = ['#ffd400', '#21c7c0', '#ffffff', '#7b2fff', '#ff3344'];
    for (const i of sides) {
      const x = i * (W / 2 - 0.36);
      b.box(x, G * 0.13, -D * 0.6, 0.7, G * 0.26, D * 0.7, { c: i < 0 ? col(0, '#21c7c0') : col(1, '#ffd400') });
      b.box(x, G * 0.27, -D * 0.6, 0.76, 0.05, D * 0.72, { c: col(2, '#ffffff') });
      for (let j = 0; j < 4; j++) {
        const z = -D * (0.35 + j * 0.16);
        b.tube([x, G * 0.28, z], [x, G * (0.34 + 0.03 * (j % 3)), z], 0.1, 0.11, { c: cups[(j + i + 3) % 5] }, 14);
      }
    }
  },
  windows(c, col) {
    const { b, W, H, D } = c;
    for (const i of sides) {
      const x = i * (W / 2 - 0.015);
      for (const z of [-D * 0.3, -D * 0.72]) {
        const w = D * 0.34;
        const h = H * 0.3;
        const y = H * 0.62;
        b.quad([x, y - h / 2, z + (i * w) / 2], [x, y - h / 2, z - (i * w) / 2], [x, y + h / 2, z - (i * w) / 2], [x, y + h / 2, z + (i * w) / 2], { c: col(0, '#c9d8b0'), c2: col(1, '#5d7040'), p: P.haze, s: 1.6 });
        for (const [dy, dz, sy, sz] of [[h / 2, 0, 0.09, w + 0.12], [-h / 2, 0, 0.09, w + 0.12], [0, w / 2, h, 0.09], [0, -w / 2, h, 0.09]]) b.box(x, y + dy, z + dz, 0.07, sy, sz, { c: col(2, '#141010') });
      }
    }
  },
  seats(c, col) {
    const { b, W, D, G } = c;
    for (const i of sides) {
      const sx = i * W * 0.36;
      const sw = Math.min(W * 0.2, 1.15);
      const z = -D * 0.42;
      const lea = { c: col(0, '#8c3b22'), c2: col(1, '#b25832'), p: P.carpet, s: 2 };
      const dk = { c: col(2, '#6a2a18') };
      for (let j = 0; j < 4; j++) {
        const x = sx + (j - 1.5) * sw * 0.25;
        const edge = j === 0 || j === 3;
        const side = edge ? 0.07 : 0;
        b.tube([x, G * 0.14, z + 0.08 + side], [x, G * (0.44 - side * 0.3), z - 0.1 + side], sw * 0.135, sw * 0.14, edge ? dk : lea, 12);
        b.ball(x, G * (0.44 - side * 0.3), z - 0.1 + side, sw * 0.14, edge ? dk : lea, 10);
        b.tube([x, G * 0.13, z + 0.08], [x, G * 0.12, z + 0.62], sw * 0.14, sw * 0.13, lea, 12);
        b.ball(x, G * 0.12, z + 0.62, sw * 0.13, lea, 10);
      }
      for (const k of sides) b.tube([sx + k * sw * 0.12, G * 0.44, z - 0.1], [sx + k * sw * 0.12, G * 0.55, z - 0.13], 0.02, 0.02, { c: '#dddddd', p: P.chrome }, 6);
      b.tube([sx - sw * 0.24, G * 0.58, z - 0.13], [sx + sw * 0.24, G * 0.58, z - 0.13], G * 0.055, G * 0.055, lea, 14);
      for (const k of sides) b.ball(sx + k * sw * 0.24, G * 0.58, z - 0.13, G * 0.055, lea, 10);
    }
  },
  cabin(c, col) {
    const { b, W, H, D, G } = c;
    const x = W / 2;
    const pts = [[-x, 0], [-x, H * 0.62], [-x * 0.82, H * 0.85], [-x * 0.5, H]];
    const tints = ['#dccbb6', '#efe5d6', '#f8f1e6'];
    for (const s of sides) {
      for (let i = 0; i < 3; i++) {
        const [x0, y0] = pts[i];
        const [x1, y1] = pts[i + 1];
        const a = [s < 0 ? x0 : -x0, y0];
        const e = [s < 0 ? x1 : -x1, y1];
        b.quad([a[0], a[1], s < 0 ? 0 : -D], [a[0], a[1], s < 0 ? -D : 0], [e[0], e[1], s < 0 ? -D : 0], [e[0], e[1], s < 0 ? 0 : -D], { c: col(0, tints[i]) });
      }
    }
    for (const s of sides) {
      for (let j = 0; j < 5; j++) {
        const z = -D * (0.1 + j * 0.2);
        const wx = s * (x - 0.02);
        const y = H * 0.48;
        const r = D * 0.055;
        const rings: [number, Paint, number][] = [[r * 1.3, { c: '#b9a890' }, 0], [r, { c: '#6fb4e8', c2: '#ffffff', p: P.sky, s: 2.5 }, 0.01]];
        for (const [rr, o, dx] of rings) {
          for (let i = 0; i < 18; i++) {
            const a = (i / 18) * PI * 2;
            const a2 = ((i + 1) / 18) * PI * 2;
            const px = wx - s * dx;
            b.tri([[px, y, z], [px, y + Math.sin(a) * rr * 1.35, z + Math.cos(a) * rr], [px, y + Math.sin(a2) * rr * 1.35, z + Math.cos(a2) * rr]], [-s, 0, 0], [[z, y], [z + Math.cos(a) * rr, y + Math.sin(a) * rr], [z + Math.cos(a2) * rr, y + Math.sin(a2) * rr]], o);
          }
        }
        b.box(s * (x - 0.12), H * 0.74, z, 0.2, 0.04, D * 0.16, { c: col(2, '#c8b69e') });
      }
    }
    for (let j = 0; j < 4; j++) {
      for (const s of sides) {
        for (const k of [0, 1]) {
          const sx = s * (x - 0.3 - k * 0.5);
          const z = -D * (0.2 + j * 0.21);
          if (Math.abs(sx) < W * 0.2) continue;
          const seat = { c: col(1, '#c4473a'), c2: '#9d3229', p: P.hstripe, s: 0.2 };
          b.box(sx, G * 0.11, z + 0.14, 0.42, 0.1, 0.34, seat);
          b.box(sx, G * 0.11 + 0.34, z, 0.42, 0.66, 0.13, seat);
          b.box(sx, G * 0.11 + 0.62, z + 0.075, 0.3, 0.17, 0.02, { c: '#ffffff' });
          b.box(sx, G * 0.05, z + 0.1, 0.1, G * 0.1, 0.2, { c: '#666677' });
        }
      }
    }
    b.box(0, H - 0.02, -D / 2, W * 0.16, 0.04, D * 0.96, glow('#fffdf4'));
  },
  lamps(c, col) {
    const { b, W, H, D } = c;
    for (const s of sides) {
      b.quad([s * W * 0.38, 0.004, 0], [(s * W) / 2, 0.004, 0], [(s * W) / 2, 0.004, -D], [s * W * 0.38, 0.004, -D], { c: col(0, '#69a52e'), c2: col(1, '#b7c93c'), p: P.grass, s: 3 });
      for (let j = 0; j < 6; j++) {
        const z = -D * (0.06 + j * 0.18);
        b.tube([s * W * 0.45, 0, z], [s * W * 0.45, 0.55, z], 0.035, 0.035, { c: '#ffffff' }, 6);
        b.box(s * W * 0.45, 0.5, z, 0.09, 0.09, 0.09, glow('#ff5a2a'));
      }
      const pole = { c: col(2, '#3b3350') };
      b.tube([s * W * 0.47, 0, -D * 0.55], [s * W * 0.47, H * 0.8, -D * 0.55], 0.05, 0.04, pole, 8);
      b.tube([s * W * 0.47, H * 0.78, -D * 0.55], [s * W * 0.3, H * 0.82, -D * 0.55], 0.03, 0.02, pole, 6);
      b.ball(s * W * 0.3, H * 0.81, -D * 0.55, 0.09, glow('#fff2a8'), 10);
    }
  },
  pillars(c, col) {
    const { b, W, H, D } = c;
    const chrome = { c: col(0, '#5a5478'), c2: '#f4f0ff', p: P.chrome };
    for (let j = 0; j < 5; j++) {
      const z = -D * (0.08 + j * 0.2);
      const r = 0.075;
      b.tube([-W / 2 + 0.12, 0, z], [-W / 2 + 0.12, H - 0.12, z], r, r, chrome, 12);
      b.tube([W / 2 - 0.12, 0, z], [W / 2 - 0.12, H - 0.12, z], r, r, chrome, 12);
      b.tube([-W / 2 + 0.12, H - 0.12, z], [W / 2 - 0.12, H - 0.12, z], r, r, chrome, 12);
      b.box(0, H - 0.24, z, W * 0.28, 0.035, 0.035, glow(j % 2 ? col(1, '#8cffb0') : col(2, '#ff6ad5')));
    }
    for (let j = 0; j < 9; j++) for (const s of sides) b.box(s * W * 0.2, 0.012, -D * (j / 9 + 0.05), 0.07, 0.012, D * 0.05, glow('#fff6c8'));
  },
  orbs(c, col) {
    const { W, H, D, G } = c;
    const chrome = { c: col(0, '#5a5478'), c2: col(1, '#f4f0ff'), p: P.chrome };
    c.anim('spin', [W * 0.3, H * 0.7, -D * 0.4], (q) => q.ball(0, 0, 0, G * 0.075, chrome, 24));
    c.anim('spin', [-W * 0.32, H * 0.78, -D * 0.6], (q) => q.ball(0, 0, 0, G * 0.05, chrome, 20));
  },
  shelves(c, col) {
    const { b, W, H, D } = c;
    const R = rnd(17);
    const cols = [col(0, '#ff8a80'), col(1, '#ffd166'), col(2, '#8fd3c1'), '#a9b8ff', '#ffffff', '#ff9ec4'];
    for (const s of sides) {
      for (const y of [0.36, 0.66]) {
        b.box(s * (W / 2 - 0.2), H * y, -D * 0.55, 0.4, 0.05, D * 0.85, { c: '#fff4e4' });
        for (let j = 0; j < 11; j++) {
          const z = -D * (0.18 + j * 0.073);
          const h = 0.14 + R() * 0.3;
          const o = { c: cols[(R() * 6) | 0] };
          const x = s * (W / 2 - 0.2);
          if (j % 3 === 0) b.ball(x, H * y + h * 0.5, z, h * 0.45, o, 12);
          else if (j % 3 === 1) b.box(x, H * y + h / 2, z, 0.2, h, 0.16, o);
          else b.tube([x, H * y, z], [x, H * y + h, z], 0.11, 0.02, o, 10);
        }
      }
    }
  },
  discs(c, col) {
    const { b, W, H, D, G, ap } = c;
    const pink = col(0, '#ff8a96');
    b.disc(0, 0.008, -D * 0.5, Math.min(W * 0.46, D * 0.46), glow(pink), { up: true, seg: 64 });
    // a sun around the set, with the screen left open
    const R = Math.min(W * 0.47, H * 0.47);
    const pt = (i: number, out: boolean): V3 => {
      const a = (i / 72) * PI * 2;
      const cs = Math.cos(a);
      const sn = Math.sin(a);
      const r = out ? R : Math.min(R, Math.min(ap.w / 2 / Math.abs(cs || 1e-6), ap.h / 2 / Math.abs(sn || 1e-6)));
      return [ap.x + cs * r, ap.y + sn * r, -D + 0.006];
    };
    for (let i = 0; i < 72; i++) b.quad(pt(i, false), pt(i, true), pt(i + 1, true), pt(i + 1, false), glow(pink));
    for (const s of sides) {
      for (let j = 0; j < 3; j++) {
        const r = G * (0.09 - j * 0.015);
        const z = -D * (0.2 + j * 0.3);
        b.tube([s * (W / 2 - 0.01), H * 0.62, z], [s * (W / 2 - 0.05), H * 0.62, z], r * 1.6, r * 1.6, { c: col(1, pink) }, 28);
        b.tube([s * (W / 2 - 0.05), H * 0.62, z], [s * (W / 2 - 0.08), H * 0.62, z], r, r, { c: col(2, '#0b4844') }, 28);
      }
    }
  },
  neonframes(c, col) {
    const { b, W, H, D } = c;
    const o = glow(col(0, '#ffe14a'));
    for (let j = 0; j < 5; j++) {
      const z = -D * (0.08 + j * 0.2);
      for (const s of sides) b.tube([s * (W / 2 - 0.12), 0, z], [s * (W / 2 - 0.12), H - 0.12, z], 0.035, 0.035, o, 8);
      b.tube([-W / 2 + 0.12, H - 0.12, z], [W / 2 - 0.12, H - 0.12, z], 0.035, 0.035, o, 8);
    }
  },
  amps(c, col) {
    const { b, W, D, G } = c;
    for (const s of sides) {
      const x = s * (W / 2 - 0.5);
      const box = { c: col(0, '#151014') };
      b.box(x, 0.3, -D * 0.85, 0.6, 0.6, 0.45, box);
      b.box(x, 0.85, -D * 0.85, 0.6, 0.5, 0.45, box);
      for (const y of [0.32, 0.86]) b.disc(x, y, -D * 0.85 + 0.23, 0.18, { c: col(1, '#3a343c') }, { inner: 0.06 });
      b.tube([s * W * 0.2, 0, -D * 0.55], [s * W * 0.2, G * 0.45, -D * 0.55], 0.015, 0.015, { c: '#bbbbbb' }, 6);
      b.ball(s * W * 0.2, G * 0.47, -D * 0.55, 0.07, { c: col(2, '#dddddd'), c2: '#ffffff', p: P.chrome }, 10);
    }
  },
  flowers(c, col, amount) {
    const { b, W, D } = c;
    const R = rnd(29);
    const cols = [col(0, '#ff2d3a'), col(1, '#ffd91a'), col(2, '#ffffff')];
    for (let i = 0; i < many(110, amount); i++) {
      const s = i % 2 ? 1 : -1;
      const x = s * (W * 0.17 + R() * W * 0.32);
      const z = -D * (0.08 + R() * 0.88);
      const y = 0.05 + R() * 0.08;
      b.ball(x, y, z, 0.035 + R() * 0.045, { c: cols[i % 3] }, 6);
    }
  },
  beams(c, col) {
    const { b, W, H, D } = c;
    const beam = [col(0, '#b14bff'), col(1, '#2dff8a'), col(2, '#ff3ea5'), '#35c8ff'];
    for (let i = 0; i < 4; i++) {
      const s = i < 2 ? -1 : 1;
      const x = s * W * (i % 3 === 0 ? 0.4 : 0.2);
      const z = -D * (0.25 + (i % 2) * 0.4);
      b.tube([x, H - 0.05, z], [x, H - 0.3, z + 0.1], 0.11, 0.15, { c: '#26222c' }, 12);
      b.disc(x, H - 0.31, z + 0.1, 0.13, glow(beam[i]), { up: true });
      b.disc(x * 0.9, 0.01, z + 0.2, 0.5, { c: beam[i], c2: '#0d0a12', p: P.haze, s: 4 }, { up: true, inner: 0.34 });
    }
    for (let i = 0; i < 34; i++) {
      const u = (i / 33) * 2 - 1;
      b.ball(u * W * 0.47, H * 0.93 - (1 - u * u) * H * 0.06, -D + 0.2, 0.035, glow(beam[i % 4]), 6);
    }
    const R = rnd(3);
    for (let i = 0; i < 22; i++) {
      const s = i % 2 ? 1 : -1;
      const x = s * (W * 0.16 + R() * W * 0.3);
      const z = -D * (0.06 + R() * 0.4);
      const y = 0.2 + R() * 0.25;
      b.ball(x, y, z, 0.11, { c: '#07050a' }, 8);
      b.ball(x, y - 0.25, z, 0.2, { c: '#07050a' }, 8);
    }
  },
  viewfinder(c, col) {
    const { b, D, G, ap } = c;
    const w = ap.w / 2 + (0.2 * G) / 3.75;
    const h = ap.h / 2 + (0.24 * G) / 3.75;
    const t = 0.03;
    const len = (0.28 * G) / 3.75;
    const o = glow(col(0, '#ffffff'));
    for (const sx of sides) {
      for (const sy of sides) {
        b.box(ap.x + sx * (w - len / 2), ap.y + sy * h, -D + 0.2, len, t, t, o);
        b.box(ap.x + sx * w, ap.y + sy * (h - len / 2), -D + 0.2, t, len, t, o);
      }
    }
    b.disc(ap.x - w + 0.14, ap.y + h + 0.12, -D + 0.2, 0.055, glow(col(1, '#ff2030')));
    c.bezelTop = ap.y + h + 0.2;
  },
  nodes(c, col) {
    const { b, W, H, D, G, ap } = c;
    const heads = [col(0, '#e0567a'), col(1, '#37c2a0'), col(2, '#f0a63a'), '#5b8cff', '#b46aff'];
    const node = (x: number, y: number, z: number, i: number): [V3, V3] => {
      const w = G * 0.2;
      const h = G * 0.15;
      b.box(x, y, z, w, h, 0.06, { c: '#2a303c' });
      b.box(x, y + h / 2 - 0.035, z + 0.035, w, 0.07, 0.01, glow(heads[i % 5]));
      for (let j = 0; j < 3; j++) b.box(x - 0.03, y + 0.02 - j * 0.07, z + 0.035, w * 0.62, 0.024, 0.01, { c: '#8a94a8' });
      for (const s of sides) b.ball(x + (s * w) / 2, y, z + 0.03, 0.033, glow(heads[(i + s + 5) % 5]), 8);
      return [[x - w / 2, y, z + 0.03], [x + w / 2, y, z + 0.03]];
    };
    const wire = (a: V3, e: V3, k: Col) => {
      let p = a;
      for (let i = 1; i <= 14; i++) {
        const t = i / 14;
        const s = t * t * (3 - 2 * t);
        const q: V3 = [a[0] + (e[0] - a[0]) * t, a[1] + (e[1] - a[1]) * s, a[2] + (e[2] - a[2]) * s];
        b.tube(p, q, 0.014, 0.014, glow(k), 5, false);
        p = q;
      }
    };
    const pos = [[-0.82, 0.72, 0.2], [-0.56, 0.54, 0.5], [-0.7, 0.3, 0.85], [0.82, 0.76, 0.3], [0.56, 0.6, 0.55], [0.68, 0.3, 0.9], [-0.36, 0.2, 0.96], [0.36, 0.2, 0.96]];
    const n = pos.map(([x, y, z], i) => node((x * W) / 2, y * H, -D * z + 0.04, i));
    [[0, 1], [1, 2], [3, 4], [4, 5], [6, 7]].forEach(([p, q], i) => wire(n[p][1], n[q][0], heads[(i + 2) % 5]));
    wire(n[6][0], n[0][1], heads[0]);
    wire(n[7][1], n[3][0], heads[3]);
    wire(n[2][1], [ap.x - ap.w / 2 - 0.05, ap.y, -D + 0.15], heads[1]);
    wire(n[5][0], [ap.x + ap.w / 2 + 0.05, ap.y, -D + 0.15], heads[4]);
  },
  invaders(c, col) {
    const { b, W, H, D, G, portrait } = c;
    const inv = ['00100000100', '00010001000', '00111111100', '01101110110', '11111111111', '10111111101', '10100000101', '00011011000'];
    const sprite = (x: number, y: number, z: number, s: number, k: Col) =>
      inv.forEach((row, j) =>
        [...row].forEach((v, i) => {
          if (v === '1') b.box(x + (i - 5) * s, y + (4 - j) * s, z, s, s, s, glow(k));
        }),
      );
    const up = portrait ? 0.1 : 0;
    sprite(-W * 0.3, H * (0.82 + up), -D * 0.7, G * 0.016, col(0, '#27e3ff'));
    sprite(W * 0.32, H * (0.74 + up * 1.5), -D * 0.45, G * 0.014, col(1, '#ffd400'));
    sprite(W * 0.2, H * (0.88 + up), -D * 0.9, G * 0.011, col(2, '#3cff6e'));
  },
  coins(c, col, amount) {
    const { W, H, D } = c;
    const R = rnd(13);
    for (let i = 0; i < Math.min(16, many(9, amount)); i++) {
      const s = i % 2 ? 1 : -1;
      const x = s * (W * 0.24 + R() * W * 0.22);
      const y = 0.3 + R() * H * 0.5;
      c.anim('coin', [x, y, -D * (0.15 + R() * 0.75)], (q) => q.tube([0, 0, -0.02], [0, 0, 0.02], 0.09, 0.09, glow(col(0, '#ffd400')), 10), i);
    }
  },
  clouds(c, col, amount) {
    const { b, W, D } = c;
    const R = rnd(53);
    for (let i = 0; i < many(90, amount); i++) {
      const s = i % 2 ? 1 : -1;
      const x = s * (W * 0.22 + R() * W * 0.3);
      const z = -D * (0.05 + R() * 0.93);
      const y = R() * 0.1 - 0.04;
      b.ball(x, y, z, 0.14 + R() * 0.22, { c: col(0, '#ffffff'), c2: col(1, '#dcebff'), p: P.fur, s: 1 }, 9, 0.7);
    }
  },
};

export function screenOf(room: RoomData, shape: Shape): { k: number; ap: Screen } {
  const { W, H, portrait } = shape;
  const k = Math.min(0.6, Math.max(0.15, room.tv.size || 0.4));
  const ap = { w: W * k, h: H * k, x: 0, y: Math.max(H * (room.tv.height > 0 ? room.tv.height : portrait ? 0.4 : 0.42), (H * k) / 2 + 0.12) };
  return { k, ap };
}

export function buildSet(room: RoomData, shape: Shape): Built {
  const { W, H, D } = shape;
  const { k, ap } = screenOf(room, shape);
  const moving: { a: Omit<Anim, 'start' | 'count'>; b: Builder }[] = [];
  const c: Ctx = {
    ...shape,
    b: new Builder(),
    ap,
    G: Math.min(H, W * 0.95),
    room,
    bezelTop: ap.y + ap.h / 2,
    bezelBot: ap.y - ap.h / 2,
    anim(kind, pos, make, seed = moving.length) {
      if (moving.length >= 24) return;
      const b = new Builder();
      make(b);
      moving.push({ a: { kind, pos, seed }, b });
    },
  };
  const striped = room.decor.some((d) => d.kind === 'stripes');
  shell(striped ? { ...c, room: { ...room, floor: none, ceil: none, left: none, right: none, back: none } } : c);
  const run = (d: Decor) => d.kind !== 'none' && DECOR[d.kind]?.(c, (i, own) => d.colors[i] ?? own, d.amount);
  for (const d of room.decor) run(d);
  if (room.tv.kind !== 'none') TV[room.tv.kind]?.(c, room.tv.color);
  // viewfinder marks frame whatever screen there is, so they have the last word on its top
  for (const d of room.decor) if (d.kind === 'viewfinder') c.bezelTop = Math.max(c.bezelTop, ap.y + ap.h / 2 + (0.24 * c.G) / 3.75 + 0.2);
  if (room.stand && room.stand.p !== 'none') stand(c, paintOf(room.stand));
  const pictures = frames(c);
  let total = c.b.data.length;
  for (const m of moving) total += m.b.data.length;
  const vertices = new Float32Array(total);
  vertices.set(c.b.data);
  let at = c.b.data.length;
  const anims = moving.map(({ a, b }) => {
    const anim = { ...a, start: at / 16, count: b.count };
    vertices.set(b.data, at);
    at += b.data.length;
    return anim;
  });
  return { shape, k, ap, T: [ap.x, ap.y - (k * H) / 2, -D], G: c.G, bezelTop: c.bezelTop, bezelBot: c.bezelBot, vertices, still: c.b.count, anims, pictures };
}

const none: Surface = { p: 'none', a: [0, 0, 0], b: [0, 0, 0], s: 1 };
