/**
 * Where everything is in the Free Fall for one frame. The camera looks down the shaft; a thing at depth d sits at y = -(d - D),
 * D being how far the figure has fallen. Pure and the same for the same numbers.
 */
import type { Spot } from '../../types';
import { flyOn, kickFigure, knock, lifeStep, moveFigure, stepFilm, type Life, type LiveIn } from './life';
import type { Sky } from './looks';

export type V3 = [number, number, number];
/** Metres of fall for each project, and where the figure is at Position 0. */
export const SLOT = 17;
const LEAD = 9;
/** With the opening scene: he has barely begun to fall, so a project's words belong to the picture ahead. */
const OPENING = 2.5;
/** With Full world: how many flakes of foil each sky has for one project, and their sizes. */
const FOIL: Record<string, [number, number, number]> = { blue: [30, 0.1, 0.28], pink: [22, 0.12, 0.3], candy: [0, 0, 0], red: [50, 0.3, 1.1], thermal: [0, 0, 0], sea: [45, 0.15, 0.6], space: [0, 0, 0], spiral: [60, 0.15, 0.55] };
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
  /** Flies across: metres sideways for each metre fallen, and the metres before its spot at which it is in the middle. */
  fly?: number;
  from?: number;
  /** Turns, radians a second. */
  spin?: number;
  /** Keeps pace with him for this many projects either side of its spot. */
  keep?: number;
  /** A huge face waiting below, whose mouth opens as he drops in. */
  mouth?: boolean;
}

/** Lines "number position x z height", numbers from 1, then words: fly=2.4,19 spin=.1 keep=1.5 mouth. */
export function parsePlaced(text: string): Placed[] {
  return text
    .split('\n')
    .map((l) => l.trim().split(/\s+/))
    .map((words) => ({ v: words.filter((w) => !/^[a-z]/i.test(w)).join(' ').split(/[\s,]+/).filter(Boolean).map(Number), words: words.filter((w) => /^[a-z]/i.test(w)) }))
    .filter(({ v }) => v.length >= 5 && v.every(Number.isFinite))
    .map(({ v: [thing, at, x, z, h], words }) => {
      const out: Placed = { thing: Math.round(thing) - 1, at, x, z, h };
      for (const word of words) {
        const [name, value = ''] = word.toLowerCase().split('=');
        const [a, b] = value.split(',').map(Number);
        if (name === 'fly' && a) Object.assign(out, { fly: a, from: b || 0 });
        else if (name === 'spin' && a) out.spin = a;
        else if (name === 'keep') out.keep = a || 1;
        else if (name === 'mouth') out.mouth = true;
      }
      return out;
    });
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
  /** -1..1 where the visitor has steered to; on a live page he follows it with weight. */
  lane?: number;
  /** The opening scene: a huge figure that shrinks as the fall begins, and places for a title and a line of words. */
  intro?: boolean;
  /** A fuller world: foil by sky, more cut-outs that turn, clouds that drift. */
  lively?: boolean;
  /** Only on a live page: what was remembered, and the visitor's taps. */
  live?: LiveIn;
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
  /** Shows this picture of the project: one flying off after the picture changed. */
  show?: number;
}

export interface Sprite {
  /** 'cloud', 'tree0', 'tree1' or a cut-out number; 'flake', 'foil' and 'streak' have no picture. */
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
  /** How far a face's mouth is open. */
  mouth?: number;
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
  /** What to remember for the next step, live only. */
  life: Life | null;
  /** 0..1 round the loop for the small motions, and where the arms are. */
  phase: number;
  beat: number | null;
  /** The opening scene: where the title stands (metres a picture pixel) and the line of words, if in sight. */
  title: { at: V3; pixel: number; right: V3; up: V3 } | null;
  tag: { at: V3; pixel: number; alpha: number; right: V3; up: V3 } | null;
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
  const opening = !!o.intro && !o.fall;
  const lead = opening ? OPENING : LEAD;
  const flown = (at + (o.fall ? o.phase : 0)) * SLOT + lead;
  let D = flown;
  const openJ = o.fall ? Math.floor((flown - LEAD) / SLOT) : openItem;
  if (open > 0) {
    const goal = FIRST + openJ * SLOT - 7;
    D = flown + (mod(goal - flown + period / 2, period) - period / 2) * smooth(0, 1, open);
  }
  const rel = (depth: number) => mod(depth - D + period / 2, period) - period / 2;
  const v = o.speed * SLOT;
  const fast = Math.min(Math.abs(v), 30) * (1 - open);
  const stepped = o.live ? lifeStep(o.live, open, D) : null;
  const life = stepped?.life ?? null;
  const last = o.live?.last ?? null;
  /** How far he fell since the last step. */
  const went = last ? mod(D - last.D + period / 2, period) - period / 2 : 0;
  const phase = life ? mod(life.time / Math.max(1, o.loopSeconds), 1) : o.phase;
  /** 1 at the very top, 0 once he has fallen 9 metres. */
  const top = opening ? 1 - smooth(0, 9, Math.abs(rel(lead))) : 0;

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
  const a = phase * TAU;
  /** Whole turns a loop for something of `rate` radians a second. */
  const turns = (rate: number) => a * Math.max(1, Math.round((rate * o.loopSeconds) / TAU));
  const lim = portrait ? 1.9 : 4.6;
  const nearJ = Math.round((D + 6 - FIRST) / SLOT);
  const nearSide = mod(itemOf(nearJ), 2) ? -1 : 1;
  const steer = clamp(o.pointerX + (o.lane ?? 0), -1, 1);
  const wander = (Math.sin(life ? life.time * 0.53 : turns(0.53)) * 0.25 - nearSide * (portrait ? 0.35 : 0.9)) * (1 - Math.abs(steer)) * (opening ? smooth(0, 4, Math.abs(rel(lead))) : 1);
  const kick = clamp(o.kick || 0, 0, 1) * (1 - open);
  const kickSide = steer > 0 ? -1 : 1;
  const swing = Math.sin(turns(0.8)) * 0.13 + Math.sin(turns(1.9)) * 0.05;
  let tapDir = 0;
  if (life && stepped) {
    if (stepped.tapped && open === 0) tapDir = kickFigure(life, o.live!.tapX);
    moveFigure(life, steer * lim + wander, swing * (opening ? smooth(0, 3, Math.abs(rel(lead)) + life.time * 0.4) : 1), fast, stepped.dt, stepped.sdt);
  }
  const manX = (life ? life.x : steer * lim + wander) + kickSide * kick * 0.7;
  const rot = (life ? life.rot : swing - steer * 0.12) + kickSide * kick * (0.45 + Math.sin(turns(11)) * 0.15);

  /* camera: slow sway, leaning with the figure; an opened project swings it round to the picture */
  const home: V3 = [0, Math.sin(PITCH) * DIST, Math.cos(PITCH) * DIST];
  let forward = norm([-home[0], -home[1], -home[2]]);
  let right = norm(cross(forward, [0, 1, 0]));
  let up = cross(right, forward);
  const roll = Math.sin(turns(0.31)) * 0.018 - (life ? life.vx * 0.012 : steer * 0.02);
  [right, up] = [
    [right[0] * Math.cos(roll) + up[0] * Math.sin(roll), right[1] * Math.cos(roll) + up[1] * Math.sin(roll), right[2] * Math.cos(roll) + up[2] * Math.sin(roll)],
    [up[0] * Math.cos(roll) - right[0] * Math.sin(roll), up[1] * Math.cos(roll) - right[1] * Math.sin(roll), up[2] * Math.cos(roll) - right[2] * Math.sin(roll)],
  ];
  let eye: V3 = [manX * 0.16, home[1], home[2]];
  const centreY = 0.46;
  // (with the opening scene the middle of the fall stands a little above the middle of the picture, else a little below)
  const lift = (opening ? 1 : -1) * (0.5 - centreY) * 2;
  let shift: [number, number] = [0, lift];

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
      const key = `${mod(j, Math.round(period / SLOT))}:${k}`;
      const was = last?.films[key];
      if (r > 34 || r < (was?.broken ? -12 : -4.5) || (open > 0.5 && !opened)) continue;
      // (under the opening scene nothing he has passed is there)
      // (an opened project always shows its own)
      if (opening && !(open > 0 && j === openJ) && Math.abs(rel(lead)) < 6 && rel(FIRST + j * SLOT) < 10) continue;
      const px = s * (portrait ? 0.9 - k * 0.7 : 3.9 + (k - 1) * 1.1) + Math.sin(turns(0.7) + item) * 0.1;
      const p: V3 = [px, -r, -0.9 + k * 0.2];
      const yaw = -s * 0.14 + (k - 1) * 0.06 + Math.sin(turns(0.6) + k * 2 + item) * 0.06;
      const lean = (s * 0.07 - k * 0.05) * (1 - open) + Math.sin(turns(0.45) + item) * 0.02;
      const [x, y, z] = axes(-PITCH + 0.12, yaw, lean);
      // he goes through the ones in his way: they fly apart as he passes
      const inWay = Math.abs(manX - px) < w * 0.55 + 0.5;
      let broken = !opened && open === 0 && inWay && r < 0.7 ? (0.7 - r) * 0.42 : 0;
      let hit: [number, number] = [clamp(manX - px, -w / 2, w / 2), (hash(j, k) - 0.5) * 0.4];
      if (life && stepped) {
        if (open > 0) {
          if (was) life.films[key] = was;
        } else {
          const step = stepFilm(was, { rel: r, prevRel: r + went, inWay, hit, dt: stepped.dt, sdt: stepped.sdt });
          if (step.film.broken || step.film.t > 0) life.films[key] = step.film;
          if (step.hitNow) {
            life.shake = Math.max(life.shake, 0.8);
            life.vr += s * (1.5 + 1.5 * hash(j, k + 3));
            life.flail = 2.5;
          }
          broken = step.film.t;
          if (broken) hit = step.film.hit;
        }
        if (opened) broken = 0;
      }
      const curve = ((0.45 * w) / 6) * (opened ? 1 - open * 0.7 : 1);
      screens.push({ item, k, m: rows(x, y, z, p), w, h, curve, broken, hit, fade: opened || broken ? 1 : smooth(-4.5, -0.5, r), rel: r, opened });
      // an open project's picture changed: the old one flies apart over the new
      if (opened && life) {
        const now = Math.round(o.live!.picture);
        life.shown = { item, k: now };
        const old = last?.shown;
        const flying = old && old.item === item && old.k !== now && mod(old.k - now, Math.max(1, count)) !== 0 ? { item, k: old.k, t: 0, hit: [(hash(now, 1) - 0.5) * w * 0.4, (hash(now, 2) - 0.5) * 0.4] as [number, number] } : (last?.fly ?? null);
        if (flying && flying.item === item && flying.t < 2.2) {
          // (by the real clock: the world nearly stands)
          life.fly = { ...flying, t: flying.t + stepped!.dt };
          screens.push({ item, k, show: flying.k, m: rows(x, y, z, add(p, z, 0.02)), w, h, curve, broken: life.fly.t, hit: flying.hit, fade: 1, rel: r - 0.01, opened });
        }
      }
      if (j === openJ && k === 0 && open > 0) openScreen = { x, y, z, p, w, h };
    }
  }
  // the later pictures of the project before a waiting face melt away: the way into its mouth is clear
  for (const face of o.placed)
    if (face.mouth)
      for (const s of screens) {
        const ahead = rel(face.at * SLOT + lead) - s.rel;
        if (s.k && !s.opened && ahead > 0 && ahead < SLOT) s.fade *= smooth(3, 7, s.rel);
      }
  screens.sort((p, q) => q.rel - p.rel);

  // the camera shakes on a kick and as he smashes through a picture
  const smash = life ? life.shake : screens.reduce((m, s) => (s.broken > 0 && s.broken < 0.6 ? Math.max(m, (1 - s.broken / 0.6) * 0.8) : m), 0);
  const shake = Math.max(smash, kick * 0.7) * (1 - open);
  if (shake > 0) eye = add(eye, [Math.sin(life ? life.time * 57 : turns(57)) * shake * (life ? 0.12 : 0.16), Math.sin(life ? life.time * 71 : turns(71)) * shake * (life ? 0.1 : 0.13), 0]);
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
  const down = project(makeCamera(home, homeR, homeU, homeF, fov, aspect, [0, lift]), [home[0], home[1] - 1000, home[2]]);
  const vanish: [number, number] = down ? [down[0], 1 - down[1]] : [0.5, 0.1];
  const figureAt = (x: number, turn: number, lift: number, deep: number, alpha: number, tint: Figure['tint']): Figure => {
    // at the top he is huge, low and right of the middle, under the title
    const huge = portrait ? (0.92 * aspect * unitH * 900) / 859 : Math.min(0.62, 0.58 * aspect) * unitH;
    const mh = mix(unitH * (portrait ? 0.25 : 0.39), huge, top);
    const mw = mh * o.figureAspect;
    const stretch = 1 + Math.min(fast * 0.012, 0.28);
    const angle = 0.63 + turn;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    let ax: V3 = [homeR[0] * c + homeU[0] * s, homeR[1] * c + homeU[1] * s, homeR[2] * c + homeU[2] * s];
    let ay: V3 = [homeU[0] * c - homeR[0] * s, homeU[1] * c - homeR[1] * s, homeU[2] * c - homeR[2] * s];
    let az: V3 = [-homeF[0], -homeF[1], -homeF[2]];
    let p: V3 = add(add([x, 0, 0], homeU, (unitH * (portrait ? 0.08 : 0.05) + Math.sin(turns(1.4)) * 0.12) * (1 - top) + lift), homeF, deep);
    if (top) p = add(add(p, homeR, (portrait ? 0.04 : 0.06) * aspect * unitH * top), homeU, -(portrait ? 0.17 : 0.19) * unitH * top);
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
    return { m: rows([ax[0] * mw * k, ax[1] * mw * k, ax[2] * mw * k], [ay[0] * mh * size * stretch, ay[1] * mh * size * stretch, ay[2] * mh * size * stretch], [az[0] * mh, az[1] * mh, az[2] * mh], p), alpha, flail: Math.min(life ? life.flail : 0.85 + fast * 0.09, 2.6), tint };
  };
  const figure = figureAt(manX, rot, 0, 0, 1, [0, 0, 0, 0]);
  figure.flail = Math.min(2.6, figure.flail + kick * 1.6);
  const trail = clamp((fast - 2.5) / 12 + (life ? Math.abs(life.vx) * 0.04 - 0.05 : 0), 0, 1) * (1 - open);
  const ghosts: Figure[] = [];
  if (trail > 0.02) {
    const tints: Figure['tint'][] = [[1, 0.85, 0.2, 0.55], [1, 0.45, 0.1, 0.4], [1, 0.2, 0.1, 0.25]];
    tints.forEach((tint, i) => ghosts.push(figureAt(manX - (life ? life.vx * 0.09 : steer * 0.2) * (i + 1), rot * (1 + 0.3 * (i + 1)), Math.sign(v || 1) * (i + 1) * Math.min(fast * 0.045, 0.7) * trail, 0.12 * (i + 1), trail * (0.55 - i * 0.14), tint)));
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
  /** Clouds move on by themselves on a live page. */
  const drift = life && o.lively ? life.time * 0.25 : 0;
  const white: V3 = [1, 1, 1];
  const clouds = Math.round(34 * o.clouds);
  for (let i = 0; i < clouds; i++) {
    const h = (k: number) => hash(i + 1, k);
    const angle = h(1) * TAU;
    const radius = 5.5 + h(2) * 11.5;
    const r = mod((i / 34) * 58 + h(3) * 3 - gone(58, 1) - drift, 58) - 12;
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
    const r = mod((i / 12) * 44 - gone(44, 1.35) - drift, 44) - 12;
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
    const r = mod(h(3) * 36 - gone(36, 1.7) - phase * 36 * windCycles, 36) - 9;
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
    const [many, small, big] = (o.lively && FOIL[sky.id]) || [32, 0.1, 0.52];
    each(Math.round(many * o.confetti), 1000, (h, _r, p, fade) => {
      const size = (small + h(4) * h(4) * (big - small)) * mix(0.72, 1, side);
      if (o.lively) {
        // foil: a sheen runs over each piece as it tumbles (both colours travel in one number each)
        const flat = (small + h(4) * (big - small)) * mix(0.72, 1, side);
        const pack = (v: V3) => Math.round(v[0] * 255) * 65536 + Math.round(v[1] * 255) * 256 + Math.round(v[2] * 255);
        const beat = life ? life.time : turns(1);
        put(mid, 'foil', p, 1, flat * 0.58, flat, spin(h, 6, 1.6), fade, [pack(hex(sky.c1)), pack(hex(sky.c2)), beat * 1.3 + h(5) * 30 + D * 0.4], Math.sin((life ? life.time * (1 + h(9) * 2) : turns(1 + h(9) * 2)) + h(8) * TAU));
        return;
      }
      const c = lerp3(hex(sky.c1), hex(sky.c2), h(5) * h(5));
      put(mid, 'flake', p, 1, size * 0.6, size, spin(h, 6, 1.6), fade, c, h(8) * TAU + turns(1 + h(9) * 2));
    }, 3, 11);
    if (sky.trees) {
      each(13, 2000, (h, _r, p, fade) => put(mid, `tree${h(5) < 0.6 ? 0 : 1}`, p, 0, (2.2 + h(4) * 2.8) * mix(0.72, 1, side), (2.2 + h(4) * 2.8) * mix(0.72, 1, side), h(6) * 0.8 - 0.4, fade, white), 7, 15);
    }
    const which = o.things.length ? o.thingsAt(item) : null;
    if (which) {
      const list = which.length ? which : o.things.map((_, i) => i);
      each(o.lively ? Math.min(29, list.length * 8) : Math.min(18, list.length * 5), 3000, (h, _r, p, fade) => {
        const thing = list[Math.floor(h(9) * list.length)];
        const size = (1 + h(4) * 1.5) * mix(0.72, 1, side);
        put(mid, String(thing), p, 0, size * o.things[thing], size, o.lively ? h(6) * TAU + (life ? life.time * (0.25 + h(7) * 0.65) : turns(0.25 + h(7) * 0.65)) * (h(8) < 0.5 ? -1 : 1) : h(5) * 0.8 - 0.4 + Math.sin(turns(0.7) + h(6) * 9) * 0.5, fade, white);
      }, 2.8, 11);
    }
  }
  far.sort((p, q) => q.d - p.d);
  mid.sort((p, q) => q.d - p.d);
  near.sort((p, q) => q.d - p.d);

  /* things placed by hand */
  const actors: Actor[] = [];
  const clock = life ? life.time : phase * o.loopSeconds;
  o.placed.forEach((p, index) => {
    if (!o.things[p.thing] || open > 0.5) return;
    const depth0 = p.at * SLOT + lead;
    let r = rel(depth0);
    // (what he has already passed is not there under the opening scene)
    let alpha = opening && r < 0 && Math.abs(rel(lead)) < 12 ? smooth(6, 12, Math.abs(rel(lead))) : 1;
    if (alpha < 0.01) return;
    const sc = portrait ? 0.72 : 1;
    let size = p.h * sc;
    if (p.keep) {
      const off = -r;
      if (Math.abs(off) > p.keep * SLOT) return;
      alpha *= smooth(p.keep * SLOT, p.keep * SLOT - 6, Math.abs(off));
      r = off * -0.18 + 3 + Math.sin(clock * 0.9) * 1.2;
    }
    if (r > 40 || r < -12 || (p.mouth && (r > 30 || r < -1.2))) return;
    let x = p.x * (portrait ? 0.5 : 1);
    let y = -r;
    let z = p.z;
    let spin = p.mouth ? 0 : Math.sin(turns(0.5) + p.at * 6) * 0.09 + (p.spin ? clock * p.spin : 0);
    let mouth: number | undefined;
    if (p.fly) {
      x = clamp(-(r - (p.from ?? 0)) * p.fly * (portrait ? 0.5 : 1), -40, 40) + Math.sin(clock * 0.4) * 0.6;
      y = -r * 0.8;
      spin -= p.fly * 0.02;
    }
    if (p.mouth) {
      size = p.h * (portrait ? 17 / 24 : 1);
      x = -0.05 * size * o.things[p.thing] + manX * 0.4;
      y = -r - 0.3;
      z = -0.14 * size;
      mouth = mix(0.085, 1.3, smooth(7.5, -0.6, r) ** 2);
    }
    const loose = !p.fly && !p.mouth;
    if (life && stepped) {
      const was = r > 36 ? undefined : last?.things[index];
      let k = was ? flyOn(was, stepped.sdt) : undefined;
      if (loose && !k) {
        const by = x > manX ? 1 : -1;
        if (Math.abs(r) < 1.3 && Math.abs(x - manX) < p.h * 0.26 + unitH * 0.08) {
          k = knock(index, life.time, by);
          life.shake = Math.max(life.shake, 0.45);
          life.vx -= by * 3.5;
          life.vr += by * 4;
          life.flail = 2.2;
        } else if (tapDir) {
          // swatted: only what is under the finger
          const at2 = project(camera, [x, y, z]);
          const deep = dot(add([x, y, z], camera.eye, -1), camera.forward);
          if (at2 && deep > 0 && Math.hypot((at2[0] * 2 - 1 - o.live!.tapX) * aspect, 1 - at2[1] * 2 - o.live!.tapY) / 2 < (size * 0.45) / (2 * deep * Math.tan((fov * Math.PI) / 360))) k = knock(index, life.time, tapDir);
        }
      }
      if (k) {
        life.things[index] = k;
        x += k.ox;
        y += k.oy;
        spin += k.r;
      }
    } else if (loose && !p.keep) {
      // knocked away when he comes past
      if (r < 1.3 && Math.abs(x - manX) < p.h * 0.26 + unitH * 0.1) {
        const k = 1.3 - r;
        const by = x > manX ? 1 : -1;
        x += by * k * 1.6;
        y += k * 0.5;
        spin -= by * k * 0.8;
      }
      // swatted by a kick
      if (kick > 0 && Math.abs(r - 6) < 9) {
        const by = x > manX ? 1 : -1;
        x += by * kick * 1.4;
        spin -= by * kick * 0.7;
      }
    }
    const c = Math.cos(spin);
    const sn = Math.sin(spin);
    const w = size * o.things[p.thing];
    const xAxis: V3 = [homeR[0] * c + homeU[0] * sn, homeR[1] * c + homeU[1] * sn, homeR[2] * c + homeU[2] * sn];
    const yAxis: V3 = [homeU[0] * c - homeR[0] * sn, homeU[1] * c - homeR[1] * sn, homeU[2] * c - homeR[2] * sn];
    actors.push({ thing: p.thing, m: rows([xAxis[0] * w, xAxis[1] * w, xAxis[2] * w], [yAxis[0] * size, yAxis[1] * size, yAxis[2] * size], [-homeF[0], -homeF[1], -homeF[2]], [x, y, z]), alpha, rel: r, ...(mouth ? { mouth } : {}) });
  });
  actors.sort((p, q) => q.rel - p.rel);

  /* the opening scene's words stand in the world, on planes facing the camera */
  let title: Fall['title'] = null;
  let tag: Fall['tag'] = null;
  if (opening && open === 0) {
    /** The point `dist` metres from the home camera that shows at (u, t) of the picture, t from the top. */
    const spot = (u: number, t: number, dist: number): { at: V3; pixel: number } => {
      const pixel = (2 * dist * Math.tan((fov * Math.PI) / 360)) / o.height;
      return { at: add(add(add(home, homeF, dist), homeR, (u - 0.5) * o.width * pixel), homeU, (centreY - t) * o.height * pixel), pixel };
    };
    const gone = rel(lead);
    if (gone > -13 && gone < 9) {
      const s = spot(0.5, portrait ? 0.32 : 0.43, DIST * 1.55);
      title = { at: [s.at[0], s.at[1] - gone * (gone < 0 ? 2.6 : 1.6), s.at[2]], pixel: s.pixel, right: homeR, up: homeU };
    }
    const alpha = smooth(2.9, 2.3, Math.abs(gone));
    if (alpha > 0.01) {
      const s = spot(0.5, 0.955, 3);
      tag = { at: add(s.at, [eye[0] - home[0], 0, 0]), pixel: s.pixel, alpha, right: homeR, up: homeU };
    }
  }

  return { camera, air, D, vanish, screens, actors, far, mid, near, figure, ghosts, portrait, life, phase, beat: life ? life.beat : null, title, tag };
}

/** The four corners of every picture hanging ahead, far ones first. */
export function fallSpots(fall: Fall, labels: (item: number) => string): Spot[] {
  const out: Spot[] = [];
  for (const s of fall.screens) {
    if (s.broken > 0.1 || s.show !== undefined || s.fade < 0.4 || s.rel > 24) continue;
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
