/**
 * Where everything is in the Free Fall for one frame. The camera looks down the shaft; a thing at depth d sits at y = -(d - D),
 * D being how far the figure has fallen. Pure and the same for the same numbers.
 */
import type { Spot } from '../../types';
import type { Sky } from './looks';

export type V3 = [number, number, number];
/** Metres of fall for each project, and where the figure is at Position 0. */
export const SLOT = 17;
const LEAD = 9;
/** A project's pictures hang from this depth on, this far apart. */
const FIRST = 15;
const APART = 3.4;
const TAU = Math.PI * 2;
export const PITCH = (74 * Math.PI) / 180;
const DIST = 11;

export const mod = (v: number, n: number): number => ((v % n) + n) % n;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const hash = (a: number, b = 0): number => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const hex = (h: string): V3 => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as V3;

/** A thing placed by hand: cut-out number (from 0), project position, across, back, height, what it does. */
export interface Placed {
  thing: number;
  at: number;
  x: number;
  z: number;
  h: number;
}

/** Lines "number position x z height", numbers from 1. */
export function parsePlaced(text: string): Placed[] {
  return text
    .split('\n')
    .map((l) => l.trim().split(/[\s,]+/).map(Number))
    .filter((v) => v.length >= 5 && v.every(Number.isFinite))
    .map(([thing, at, x, z, h]) => ({ thing: Math.round(thing) - 1, at, x, z, h }));
}

export interface FallInput {
  width: number;
  height: number;
  count: number;
  skies: Sky[];
  /** How many pictures each project has. */
  frames: (item: number) => number;
  /** Width over height of a project's k-th picture. */
  aspect: (item: number, k: number) => number;
  /** Width over height of the cut-outs; empty = made-up ones. */
  things: number[];
  /** Which cut-outs rain at each project; empty = all, null = none. */
  thingsAt: (item: number) => number[] | null;
  placed: Placed[];
  figureAspect: number;
  position: number;
  speed: number;
  pointerX: number;
  /** 0..1: a tap or a held finger jolts him, and the things near him. */
  kick: number;
  fall: boolean;
  open: number;
  openItem: number;
  openAt: [number, number];
  openSize: [number, number];
  clouds: number;
  confetti: number;
  phase: number;
  loopSeconds: number;
}

export interface Camera {
  eye: V3;
  right: V3;
  up: V3;
  forward: V3;
  vp: Float32Array;
  aspect: number;
  shift: [number, number];
}

export interface Screen {
  item: number;
  k: number;
  /** Three rows placing the unit screen (w by h applied in the shader). */
  m: number[];
  w: number;
  h: number;
  curve: number;
  /** 0 = whole, above it flying apart, and where it was hit. */
  broken: number;
  hit: [number, number];
  fade: number;
  rel: number;
  opened: boolean;
}

export interface Sprite {
  /** 'cloud', 'tree0', 'tree1' or a cut-out number; 'flake' and 'streak' have no picture. */
  tex: string;
  data: number[];
  d: number;
}

export interface Figure {
  m: number[];
  alpha: number;
  flail: number;
  tint: [number, number, number, number];
}

export interface Actor {
  thing: number;
  m: number[];
  alpha: number;
  rel: number;
}

export interface Air {
  deep: V3;
  mid: V3;
  out: V3;
  fog: V3;
  thermal: number;
  stars: number;
  spiral: number;
}

export interface Fall {
  camera: Camera;
  air: Air;
  /** How far fallen. */
  D: number;
  /** Where straight down meets the picture, 0..1 from the bottom left. */
  vanish: [number, number];
  screens: Screen[];
  actors: Actor[];
  /** Behind everything, with the screens, and in front of the figure. */
  far: Sprite[];
  mid: Sprite[];
  near: Sprite[];
  figure: Figure;
  ghosts: Figure[];
  portrait: boolean;
}

const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lerp3 = (a: V3, b: V3, t: number): V3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

/** Rows of a placement from its three axes and origin. */
const rows = (x: V3, y: V3, z: V3, p: V3): number[] => [x[0], y[0], z[0], p[0], x[1], y[1], z[1], p[1], x[2], y[2], z[2], p[2]];

/** Axes of a turn y, then x, then z (as matrices Ry Rx Rz). */
export function axes(rx: number, ry: number, rz: number): [V3, V3, V3] {
  const [a, b, c, d, e, f] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
  return [
    [c * e + d * b * f, a * f, -d * e + c * b * f],
    [-c * f + d * b * e, a * e, d * f + c * b * e],
    [d * a, -b, c * a],
  ];
}

function makeCamera(eye: V3, right: V3, up: V3, forward: V3, fov: number, aspect: number, shift: [number, number]): Camera {
  const t = Math.tan((fov * Math.PI) / 360);
  const near = 0.1;
  const far = 220;
  const view = [right[0], up[0], -forward[0], 0, right[1], up[1], -forward[1], 0, right[2], up[2], -forward[2], 0, -dot(right, eye), -dot(up, eye), dot(forward, eye), 1];
  const proj = [1 / (t * aspect), 0, 0, 0, 0, 1 / t, 0, 0, -shift[0], -shift[1], far / (near - far), -1, 0, 0, (far * near) / (near - far), 0];
  const vp = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) vp[c * 4 + r] += proj[k * 4 + r] * view[c * 4 + k];
  return { eye, right, up, forward, vp, aspect, shift };
}

export function project(c: Camera, p: V3): [number, number] | null {
  const m = c.vp;
  const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
  const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
  const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  return w > 0.1 ? [(x / w) * 0.5 + 0.5, 0.5 - (y / w) * 0.5] : null;
}

export function fallScene(o: FallInput): Fall {
  const n = Math.max(1, Math.round(o.count));
  const length = n * SLOT;
  const portrait = o.width < o.height;
  const aspect = o.width / o.height;
  const at = mod(o.position, n);
  const here = Math.floor(at);
  /** Fall by itself: every stretch is this project's, so the loop closes. */
  const itemOf = (j: number) => (o.fall ? here : mod(j, n));
  const skyOf = (j: number) => o.skies[itemOf(j) % o.skies.length];
  const period = o.fall ? SLOT : length;
  /** A part of the screen's width: 1 on a wide screen, 0 on a phone. */
  const side = clamp((aspect - 0.46) / 0.9, 0, 1);
  const fov = portrait ? 66 : 50;
  const unitH = 2 * DIST * Math.tan((fov * Math.PI) / 360);
  const open = clamp(o.open, 0, 1);
  const openItem = mod(Math.round(o.openItem), n);

  const shape = (item: number, k: number) => clamp(o.aspect(item, k) || 1.5, 0.62, 1.9);
  const sizeOf = (item: number) => {
    const maxW = portrait ? 6.3 : 10;
    const maxH = portrait ? 5.8 : 5.9;
    const a = shape(item, 0);
    const w = Math.min(maxW, maxH * a);
    return { w, h: w / a };
  };

  /* how far fallen: by Position, and on the way to an opened project's pictures */
  const flown = (at + (o.fall ? o.phase : 0)) * SLOT + LEAD;
  let D = flown;
  const openJ = o.fall ? Math.floor((flown - LEAD) / SLOT) : openItem;
  if (open > 0) {
    const goal = FIRST + openJ * SLOT - 7;
    D = flown + (mod(goal - flown + period / 2, period) - period / 2) * smooth(0, 1, open);
  }
  const rel = (depth: number) => mod(depth - D + period / 2, period) - period / 2;
  const v = o.speed * SLOT;
  const fast = Math.min(Math.abs(v), 30) * (1 - open);

  /* the air: each project's sky, melting over the change */
  const air0 = D + 8;
  const j0 = Math.floor(air0 / SLOT);
  const t = smooth(0, 10, air0 - j0 * SLOT);
  const A = skyOf(j0 - 1);
  const B = skyOf(j0);
  const col = (k: 'deep' | 'mid' | 'out' | 'fog') => lerp3(hex(A[k]), hex(B[k]), t);
  const air: Air = { deep: col('deep'), mid: col('mid'), out: col('out'), fog: col('fog'), thermal: mix(A.thermal, B.thermal, t), stars: mix(A.stars, B.stars, t), spiral: mix(A.spiral, B.spiral, t) };
  const cloudTint = lerp3(hex(A.cloud), hex(B.cloud), t);
  const cloudAlpha = mix(A.cloudAlpha, B.cloudAlpha, t);
  const windAlpha = mix(A.wind, B.wind, t);

  /* the figure */
  const a = o.phase * TAU;
  /** Whole turns a loop for something of `rate` radians a second. */
  const turns = (rate: number) => a * Math.max(1, Math.round((rate * o.loopSeconds) / TAU));
  const lim = portrait ? 1.9 : 4.6;
  const nearJ = Math.round((D + 6 - FIRST) / SLOT);
  const nearSide = mod(itemOf(nearJ), 2) ? -1 : 1;
  const wander = (Math.sin(turns(0.53)) * 0.25 - nearSide * (portrait ? 0.35 : 0.9)) * (1 - Math.abs(o.pointerX));
  const kick = clamp(o.kick || 0, 0, 1) * (1 - open);
  const kickSide = o.pointerX > 0 ? -1 : 1;
  const manX = o.pointerX * lim + wander + kickSide * kick * 0.7;
  const rot = Math.sin(turns(0.8)) * 0.13 + Math.sin(turns(1.9)) * 0.05 - o.pointerX * 0.12 + kickSide * kick * (0.45 + Math.sin(turns(11)) * 0.15);

  /* camera: slow sway, leaning with the figure; an opened project swings it round to the picture */
  const home: V3 = [0, Math.sin(PITCH) * DIST, Math.cos(PITCH) * DIST];
  let forward = norm([-home[0], -home[1], -home[2]]);
  let right = norm(cross(forward, [0, 1, 0]));
  let up = cross(right, forward);
  const roll = Math.sin(turns(0.31)) * 0.018 - o.pointerX * 0.02;
  [right, up] = [
    [right[0] * Math.cos(roll) + up[0] * Math.sin(roll), right[1] * Math.cos(roll) + up[1] * Math.sin(roll), right[2] * Math.cos(roll) + up[2] * Math.sin(roll)],
    [up[0] * Math.cos(roll) - right[0] * Math.sin(roll), up[1] * Math.cos(roll) - right[1] * Math.sin(roll), up[2] * Math.cos(roll) - right[2] * Math.sin(roll)],
  ];
  let eye: V3 = [manX * 0.16, home[1], home[2]];
  const centreY = 0.46;
  let shift: [number, number] = [0, -(0.5 - centreY) * 2];

  /* the pictures of the stretches in reach */
  const screens: Screen[] = [];
  let openScreen: { x: V3; y: V3; z: V3; p: V3; w: number; h: number } | null = null;
  const first = Math.floor((D - FIRST) / SLOT) - 1;
  for (let j = first; j < first + 5; j++) {
    const item = itemOf(j);
    const count = Math.max(1, o.frames(item));
    const layers = Math.min(3, Math.max(count, 1));
    const s = mod(item, 2) ? -1 : 1;
    const { w, h } = sizeOf(item);
    for (let k = 0; k < layers; k++) {
      const depth = FIRST + j * SLOT + k * APART;
      const r = depth - D;
      const opened = open > 0.4 && j === openJ && k === 0;
      if (r > 34 || r < -4.5 || (open > 0.5 && !opened)) continue;
      const px = s * (portrait ? 0.9 - k * 0.7 : 3.9 + (k - 1) * 1.1) + Math.sin(turns(0.7) + item) * 0.1;
      const p: V3 = [px, -r, -0.9 + k * 0.2];
      const yaw = -s * 0.14 + (k - 1) * 0.06 + Math.sin(turns(0.6) + k * 2 + item) * 0.06;
      const lean = (s * 0.07 - k * 0.05) * (1 - open) + Math.sin(turns(0.45) + item) * 0.02;
      const [x, y, z] = axes(-PITCH + 0.12, yaw, lean);
      // he goes through the ones in his way: they fly apart as he passes
      const inWay = Math.abs(manX - px) < w * 0.55 + 0.5;
      const broken = !opened && open === 0 && inWay && r < 0.7 ? (0.7 - r) * 0.42 : 0;
      screens.push({ item, k, m: rows(x, y, z, p), w, h, curve: ((0.45 * w) / 6) * (opened ? 1 - open * 0.7 : 1), broken, hit: [clamp(manX - px, -w / 2, w / 2), (hash(j, k) - 0.5) * 0.4], fade: opened || broken ? 1 : smooth(-4.5, -0.5, r), rel: r, opened });
      if (j === openJ && k === 0 && open > 0) openScreen = { x, y, z, p, w, h };
    }
  }
  screens.sort((p, q) => q.rel - p.rel);

  // the camera shakes on a kick and as he smashes through a picture
  const smash = screens.reduce((m, s) => (s.broken > 0 && s.broken < 0.6 ? Math.max(m, (1 - s.broken / 0.6) * 0.8) : m), 0);
  const shake = Math.max(smash, kick * 0.7) * (1 - open);
  if (shake > 0) eye = add(eye, [Math.sin(turns(57)) * shake * 0.16, Math.sin(turns(71)) * shake * 0.13, 0]);
  if (openScreen) {
    const e = smooth(0, 1, open);
    const th = Math.tan((fov * Math.PI) / 360);
    const dist = Math.max(openScreen.w / (2 * th * aspect * o.openSize[0]), openScreen.h / (2 * th * o.openSize[1])) + 0.2;
    eye = lerp3(eye, add(openScreen.p, openScreen.z, dist), e);
    forward = norm(lerp3(forward, [-openScreen.z[0], -openScreen.z[1], -openScreen.z[2]], e));
    right = norm(cross(forward, norm(lerp3(up, openScreen.y, e))));
    up = cross(right, forward);
    shift = [mix(shift[0], (o.openAt[0] - 0.5) * 2, e), mix(shift[1], (0.5 - o.openAt[1]) * 2, e)];
  }
  const camera = makeCamera(eye, right, up, forward, fov, aspect, shift);
  /* the figure stands on the plane facing the home camera; while open it hangs beside the picture */
  const homeF = norm([-home[0], -home[1], -home[2]]);
  const homeR = norm(cross(homeF, [0, 1, 0]));
  const homeU = cross(homeR, homeF);
  // straight down, far away: where everything comes from
  const down = project(makeCamera(home, homeR, homeU, homeF, fov, aspect, [0, -(0.5 - centreY) * 2]), [home[0], home[1] - 1000, home[2]]);
  const vanish: [number, number] = down ? [down[0], 1 - down[1]] : [0.5, 0.1];
  const figureAt = (x: number, turn: number, lift: number, deep: number, alpha: number, tint: Figure['tint']): Figure => {
    const mh = unitH * (portrait ? 0.25 : 0.39);
    const mw = mh * o.figureAspect;
    const stretch = 1 + Math.min(fast * 0.012, 0.28);
    const angle = 0.63 + turn;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    let ax: V3 = [homeR[0] * c + homeU[0] * s, homeR[1] * c + homeU[1] * s, homeR[2] * c + homeU[2] * s];
    let ay: V3 = [homeU[0] * c - homeR[0] * s, homeU[1] * c - homeR[1] * s, homeU[2] * c - homeR[2] * s];
    let az: V3 = [-homeF[0], -homeF[1], -homeF[2]];
    let p: V3 = add(add([x, 0, 0], homeU, unitH * (portrait ? 0.08 : 0.05) + Math.sin(turns(1.4)) * 0.12 + lift), homeF, deep);
    let size = 1;
    if (openScreen && open > 0) {
      const to = add(add(add(openScreen.p, openScreen.x, openScreen.w * (portrait ? 0.33 : 0.38)), openScreen.y, openScreen.h * (portrait ? 0.62 : 0.36)), openScreen.z, 0.7);
      p = lerp3(p, to, open);
      size = mix(1, Math.min(1, (openScreen.w * 0.38) / mw), open);
      const b = 0.5 + Math.sin(turns(1)) * 0.05;
      const bx = add([openScreen.x[0] * Math.cos(b), openScreen.x[1] * Math.cos(b), openScreen.x[2] * Math.cos(b)], openScreen.y, Math.sin(b));
      const by = add([openScreen.y[0] * Math.cos(b), openScreen.y[1] * Math.cos(b), openScreen.y[2] * Math.cos(b)], openScreen.x, -Math.sin(b));
      ax = norm(lerp3(ax, bx, open));
      ay = norm(lerp3(ay, by, open));
      az = norm(lerp3(az, openScreen.z, open));
    }
    const k = size / Math.sqrt(stretch);
    return { m: rows([ax[0] * mw * k, ax[1] * mw * k, ax[2] * mw * k], [ay[0] * mh * size * stretch, ay[1] * mh * size * stretch, ay[2] * mh * size * stretch], [az[0] * mh, az[1] * mh, az[2] * mh], p), alpha, flail: Math.min(0.85 + fast * 0.09, 2.6), tint };
  };
  const figure = figureAt(manX, rot, 0, 0, 1, [0, 0, 0, 0]);
  figure.flail = Math.min(2.6, figure.flail + kick * 1.6);
  const trail = clamp((fast - 2.5) / 12, 0, 1) * (1 - open);
  const ghosts: Figure[] = [];
  if (trail > 0.02) {
    const tints: Figure['tint'][] = [[1, 0.85, 0.2, 0.55], [1, 0.45, 0.1, 0.4], [1, 0.2, 0.1, 0.25]];
    tints.forEach((tint, i) => ghosts.push(figureAt(manX - o.pointerX * 0.2 * (i + 1), rot * (1 + 0.3 * (i + 1)), Math.sign(v || 1) * (i + 1) * Math.min(fast * 0.045, 0.7) * trail, 0.12 * (i + 1), trail * (0.55 - i * 0.14), tint)));
  }

  /* things flying up past the camera */
  const far: Sprite[] = [];
  const mid: Sprite[] = [];
  const near: Sprite[] = [];
  /** A sprite that faces the camera (mode 0), a flake lying in the world (1) or a streak (2). */
  const put = (list: Sprite[], tex: string, p: V3, mode: number, w: number, h: number, angle: number, alpha: number, c: V3, extra = 0) => list.push({ tex, data: [...p, mode, w, h, angle, alpha, ...c, extra], d: dot(add(p, camera.eye, -1), camera.forward) });
  const travelled = (o.fall ? here * SLOT : mod(o.position, n) * SLOT) + (D - flown);
  /** Metres gone for something repeating every `per`, `f` times as fast as the fall: whole repeats over the road and the loop. */
  const gone = (per: number, f: number) => (travelled * Math.max(1, Math.round((length * f) / per)) * per) / length + (o.fall ? o.phase * per * Math.max(1, Math.round((SLOT * f) / per)) : 0);
  const white: V3 = [1, 1, 1];
  const clouds = Math.round(34 * o.clouds);
  for (let i = 0; i < clouds; i++) {
    const h = (k: number) => hash(i + 1, k);
    const angle = h(1) * TAU;
    const radius = 5.5 + h(2) * 11.5;
    const r = mod((i / 34) * 58 + h(3) * 3 - gone(58, 1), 58) - 12;
    const size = 2.2 + h(4) * 5.3;
    const x = Math.cos(angle) * radius * mix(0.55, 1, side);
    const p: V3 = [x, -r, Math.sin(angle) * radius * 0.8 - 2];
    const depth = dot(add(p, camera.eye, -1), camera.forward);
    const fade = smooth(0.6, 4, depth) * smooth(46, 34, r) * cloudAlpha;
    if (fade > 0.01) put(far, 'cloud', p, 0, size * 1.7 * mix(0.75, 1, side) * (h(5) < 0.5 ? -1 : 1) * (1 + 0.5 * h(6)), size * mix(0.75, 1, side), h(7) * 0.6 - 0.3, fade, cloudTint, 0.8);
  }
  for (let i = 0; i < Math.round(12 * o.clouds); i++) {
    const h = (k: number) => hash(i + 71, k);
    const s = i & 1 ? 1 : -1;
    const r = mod((i / 12) * 44 - gone(44, 1.35), 44) - 12;
    const size = 2.4 + h(1) * 2;
    const p: V3 = [s * (3.6 + h(2) * 3.9) * mix(0.55, 1, side), -r, -1 + h(3) * 5];
    const depth = dot(add(p, camera.eye, -1), camera.forward);
    const fade = smooth(0.6, 4, depth) * smooth(32, 20, r) * cloudAlpha * 0.9 * (1 - open);
    if (fade > 0.01) put(near, 'cloud', p, 0, size * 1.7 * mix(0.75, 1, side) * s * (1 + 0.5 * h(4)), size * mix(0.75, 1, side), h(5) - 0.5, fade, cloudTint, 0.8);
  }
  const windCycles = Math.max(1, Math.round((5 * o.loopSeconds) / 36));
  for (let i = 0; i < 90; i++) {
    const h = (k: number) => hash(i + 201, k);
    const angle = h(1) * TAU;
    const radius = 2.6 + h(2) * 8.4;
    const r = mod(h(3) * 36 - gone(36, 1.7) - o.phase * 36 * windCycles, 36) - 9;
    const p: V3 = [Math.cos(angle) * radius * mix(0.5, 1, side), -r, Math.sin(angle) * radius * 0.7];
    const depth = dot(add(p, camera.eye, -1), camera.forward);
    const fade = smooth(1, 5, depth) * smooth(27, 14, r) * windAlpha * (1 - open);
    if (fade > 0.01) put(mid, 'streak', p, 2, 0.012 + h(4) * 0.028, (0.6 + h(5) * 1.4) * (1 + Math.min(fast * 0.16, 4)), 0, fade, white);
  }

  /* what rains at a project: confetti, tree tops under a blue sky, and the cut-outs */
  const lo = Math.floor((D - 11) / SLOT) - 1;
  for (let j = lo; j < lo + 6; j++) {
    const item = itemOf(j);
    const sky = skyOf(j);
    const seed = mod(j, o.fall ? 1 : n) + item * 7;
    const each = (count: number, salt: number, draw: (h: (k: number) => number, r: number, p: V3, fade: number) => void, r0: number, r1: number) => {
      for (let i = 0; i < count; i++) {
        const h = (k: number) => hash(seed * 131 + i + salt, k);
        const r = j * SLOT + ((i + h(1)) / count) * SLOT - D + FIRST - SLOT / 2;
        if (r > 44 || r < -11) continue;
        const angle = h(2) * TAU;
        const radius = r0 + h(3) * (r1 - r0);
        const p: V3 = [Math.cos(angle) * radius * mix(0.5, 1, side), -r, Math.sin(angle) * radius * 0.75 - 1.5];
        const fade = smooth(0.8, 3.5, dot(add(p, camera.eye, -1), camera.forward)) * smooth(44, 34, r) * (1 - open * 0.92);
        if (fade > 0.01) draw(h, r, p, fade);
      }
    };
    const spin = (h: (k: number) => number, k: number, rate: number) => h(k) * TAU + turns(rate) * (h(k + 1) < 0.5 ? -1 : 1);
    each(Math.round(32 * o.confetti), 1000, (h, _r, p, fade) => {
      const size = (0.1 + h(4) * h(4) * 0.42) * mix(0.72, 1, side);
      const c = lerp3(hex(sky.c1), hex(sky.c2), h(5) * h(5));
      put(mid, 'flake', p, 1, size * 0.6, size, spin(h, 6, 1.6), fade, c, h(8) * TAU + turns(1 + h(9) * 2));
    }, 3, 11);
    if (sky.trees) {
      each(13, 2000, (h, _r, p, fade) => put(mid, `tree${h(5) < 0.6 ? 0 : 1}`, p, 0, (2.2 + h(4) * 2.8) * mix(0.72, 1, side), (2.2 + h(4) * 2.8) * mix(0.72, 1, side), h(6) * 0.8 - 0.4, fade, white), 7, 15);
    }
    const which = o.things.length ? o.thingsAt(item) : null;
    if (which) {
      const list = which.length ? which : o.things.map((_, i) => i);
      each(Math.min(18, list.length * 5), 3000, (h, _r, p, fade) => {
        const thing = list[Math.floor(h(9) * list.length)];
        const size = (1 + h(4) * 1.5) * mix(0.72, 1, side);
        put(mid, String(thing), p, 0, size * o.things[thing], size, h(5) * 0.8 - 0.4 + Math.sin(turns(0.7) + h(6) * 9) * 0.5, fade, white);
      }, 2.8, 11);
    }
  }
  far.sort((p, q) => q.d - p.d);
  mid.sort((p, q) => q.d - p.d);
  near.sort((p, q) => q.d - p.d);

  /* things placed by hand */
  const actors: Actor[] = [];
  for (const p of o.placed) {
    if (!o.things[p.thing] || open > 0.5) continue;
    const r = rel(p.at * SLOT + LEAD);
    if (r > 40 || r < -12) continue;
    const sc = portrait ? 0.72 : 1;
    let x = p.x * (portrait ? 0.5 : 1);
    let lift = 0;
    let spin = Math.sin(turns(0.5) + p.at * 6) * 0.09;
    // knocked away when he comes past
    if (r < 1.3 && Math.abs(x - manX) < p.h * 0.26 + unitH * 0.1) {
      const k = 1.3 - r;
      const s = x > manX ? 1 : -1;
      x += s * k * 1.6;
      lift = k * 0.5;
      spin -= s * k * 0.8;
    }
    // swatted by a kick
    if (kick > 0 && Math.abs(r - 6) < 9) {
      const s = x > manX ? 1 : -1;
      x += s * kick * 1.4;
      spin -= s * kick * 0.7;
    }
    const c = Math.cos(spin);
    const s = Math.sin(spin);
    const w = p.h * sc * o.things[p.thing];
    const h = p.h * sc;
    const xAxis: V3 = [homeR[0] * c + homeU[0] * s, homeR[1] * c + homeU[1] * s, homeR[2] * c + homeU[2] * s];
    const yAxis: V3 = [homeU[0] * c - homeR[0] * s, homeU[1] * c - homeR[1] * s, homeU[2] * c - homeR[2] * s];
    actors.push({ thing: p.thing, m: rows([xAxis[0] * w, xAxis[1] * w, xAxis[2] * w], [yAxis[0] * h, yAxis[1] * h, yAxis[2] * h], [-homeF[0], -homeF[1], -homeF[2]], [x, -r + lift, p.z]), alpha: 1, rel: r });
  }
  actors.sort((p, q) => q.rel - p.rel);

  return { camera, air, D, vanish, screens, actors, far, mid, near, figure, ghosts, portrait };
}

/** The four corners of every picture hanging ahead, far ones first. */
export function fallSpots(fall: Fall, labels: (item: number) => string): Spot[] {
  const out: Spot[] = [];
  for (const s of fall.screens) {
    if (s.broken > 0.1 || s.fade < 0.4 || s.rel > 24) continue;
    const quad: number[] = [];
    for (const [u, v] of [[-0.5, 0.5], [0.5, 0.5], [0.5, -0.5], [-0.5, -0.5]]) {
      const x = u * s.w;
      const y = v * s.h;
      const z = -s.curve * (2 * u) ** 2;
      const m = s.m;
      const p = project(fall.camera, [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]]);
      if (p) quad.push(p[0], p[1]);
    }
    if (quad.length === 8) out.push({ item: s.item, label: labels(s.item), quad });
  }
  return out;
}
