/**
 * Where everything is on the Endless Road for one frame: the camera, the car, the scenery, the billboards and signs, and the
 * look of the air. Pure. The road is one long loop with a stretch per project; distances are metres along it, x across it,
 * and the camera looks towards -z with the car at z = 0.
 */
import type { Spot } from '../../types';
import { followCamera, LANE_HALF, LANE_REACH, LANE_HOME, stepDrive, stepPull, stepTime, type DriveState, type Hands, type Toy } from './drive';
import { hasEvent, type RoadEvent } from './events';
import { rgb, rows } from './geo';
import type { Look } from './looks';

export type V3 = [number, number, number];
const CELL = 8;
const NEAR = 3;
const FAR = 54;
const TAU = Math.PI * 2;

export const mod = (v: number, n: number): number => ((v % n) + n) % n;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const hash = (a: number, b = 0): number => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const mixC = (a: string, b: string, t: number): V3 => {
  const [p, q] = [rgb(a), rgb(b)];
  return [mix(p[0], q[0], t), mix(p[1], q[1], t), mix(p[2], q[2], t)];
};

/** Where things stand inside a stretch, as shares of its length. */
/** With Signs wait: metres beyond the first drive until the overhead signs are there. */
export const SIGNS_AFTER = 16;

export const AT = { sign: 0.0735, before: 0.279, hero: 0.515, after: 0.779 };

/** "1.9:0.6" = 1.9 times as long as an ordinary stretch, 0.6 of that after its last billboard; the rest of the extra leads in. */
export function parseLengths(text: string): { len: number; tail: number }[] {
  return text.split(/[\s,;]+/).filter(Boolean).map((v) => {
    const [a, b] = v.split(':').map(Number);
    const len = a > 0 ? clamp(a, 0.25, 6) : 1;
    return { len, tail: b > 0 ? clamp(b, 0, Math.max(0, len - 1)) : 0 };
  });
}

/** Where each stretch begins and what stands where in it, in metres. */
export interface Layout {
  start: (j: number) => number;
  len: (j: number) => number;
  /** Metres before the first sign. */
  lead: (j: number) => number;
  /** A share of the ordinary part (see AT), from the start of the stretch. */
  place: (j: number, share: number) => number;
  at: (metres: number) => number;
}

export interface RoadInput {
  width: number;
  height: number;
  /** Projects on the road (at least 1). */
  count: number;
  /** Looks, taken in turn by the projects. */
  looks: Look[];
  /** Width over height of each project's first picture. */
  aspects: number[];
  stretch: number;
  position: number;
  /** Projects per second. */
  speed: number;
  steer: number;
  drive: boolean;
  signsWait?: boolean;
  open: number;
  openItem: number;
  openAt: [number, number];
  openSize: [number, number];
  camera: number;
  bend: number;
  amount: number;
  /** Off = no car is drawn, so nothing is knocked over. */
  car?: boolean;
  phase: number;
  loopSeconds: number;
  /** What happens on each project's stretch (parseEvents). */
  events?: RoadEvent[][];
  /** Each project's stretch compared with `stretch`; missing = 1. */
  lengths?: { len: number; tail: number }[];
  lane?: number;
  gas?: number;
  brake?: number;
  taps?: number;
  /** On a live page: what was kept from the last frame (null on the first) and the time now. The car is then driven. */
  live?: { last: DriveState | null; seconds: number };
}

export interface Board {
  /** Which billboard of the road this is, the same from frame to frame. */
  key: string;
  /** Which project's pictures it shows, which of its pictures, and whether it is the big one. */
  item: number;
  turn: number;
  hero: boolean;
  /** Middle of the screen across the road, its foot above the ground, metres ahead, turn towards the road and size. */
  x: number;
  y: number;
  d: number;
  rot: number;
  w: number;
  h: number;
}

export interface Air {
  top: V3;
  hor: V3;
  fog: V3;
  sun: V3;
  amb: V3;
  sunCol: V3;
  cloudCol: V3;
  ridgeCol: V3;
  night: number;
  stars: number;
  thermal: number;
  cloud: number;
  ridge: number;
  sunSize: number;
  sunX: number;
  sunY: number;
}

export interface Car {
  x: number;
  /** Height above the road. */
  y: number;
  yaw: number;
  /** The whole car tipped forwards and to a side, in the air. */
  nose: number;
  bank: number;
  bob: number;
  pitch: number;
  roll: number;
  steer: number;
  spin: number;
  brake: number;
}

export interface Camera {
  eye: V3;
  right: V3;
  up: V3;
  forward: V3;
  vp: Float32Array;
  tanY: number;
  aspect: number;
  /** Shift of the picture, in clip space: a project that opens keeps room for the words. */
  shift: [number, number];
}

export interface Road {
  camera: Camera;
  car: Car;
  air: Air;
  ground: { a: Look; b: Look; edge: number };
  /** Distance driven along the loop, and the loop's length. */
  s: number;
  length: number;
  /** Everything along the road repeats after this many metres. */
  period: number;
  /** How far the far hills have turned with the bends. */
  turned: number;
  curve: [number, number];
  hill: number;
  /** How fast, m/s, and 0..1 of "fast". */
  v: number;
  fast: number;
  /** 0..1 pulled over. */
  park: number;
  /** Per shape, 12 numbers an instance (three rows of a placement matrix). */
  props: Record<string, number[]>;
  boards: Board[];
  signs: { item: number; d: number }[];
  portrait: boolean;
  layout: Layout;
  /** Exhaust puffs of a driven car (null = the looping ones) and its tyre marks, placed from the car. */
  puffs: { x: number; y: number; z: number; k: number }[] | null;
  marks: { x: number; z: number; a: number }[];
  /** A driven car's state, to keep for the next frame. */
  state?: DriveState;
}

/** Placement matrix (three rows) of a shape turned about the upright, scaled and moved. */
export function placeY(x: number, y: number, z: number, turn: number, sx: number, sy = sx, sz = sx): number[] {
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  return [c * sx, 0, s * sz, x, 0, sy, 0, y, -s * sx, 0, c * sz, z];
}

/** The road bends and dips away with distance: the same maths as the shaders. */
export function bendPoint(p: V3, road: { s: number; curve: [number, number]; hill: number }): V3 {
  const d = Math.max(0, -p[2] - 4);
  const k = road.hill;
  const a = (road.s + d) * k;
  return [p[0] + road.curve[0] * d * d, p[1] + road.curve[1] * (Math.sin(a) - Math.sin(road.s * k) - Math.cos(road.s * k) * k * d) - 0.00032 * d * d, p[2]];
}

/** A point of the world on the picture, 0..1 from the top left; null behind the eye. */
export function project(c: Camera, p: V3): [number, number] | null {
  const m = c.vp;
  const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
  const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
  const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  return w > 0.1 ? [(x / w) * 0.5 + 0.5, 0.5 - (y / w) * 0.5] : null;
}

function makeCamera(eye: V3, at: V3, fov: number, aspect: number, roll: number, shift: [number, number]): Camera {
  const norm = (v: V3): V3 => {
    const l = Math.hypot(...v) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const forward = norm([at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]]);
  let right = norm(cross(forward, [0, 1, 0]));
  let up = cross(right, forward);
  const [cr, sr] = [Math.cos(roll), Math.sin(roll)];
  [right, up] = [
    [right[0] * cr + up[0] * sr, right[1] * cr + up[1] * sr, right[2] * cr + up[2] * sr],
    [up[0] * cr - right[0] * sr, up[1] * cr - right[1] * sr, up[2] * cr - right[2] * sr],
  ];
  const tanY = Math.tan((fov * Math.PI) / 360);
  const near = 0.5;
  const far = 1500;
  const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const view = [right[0], up[0], -forward[0], 0, right[1], up[1], -forward[1], 0, right[2], up[2], -forward[2], 0, -dot(right, eye), -dot(up, eye), dot(forward, eye), 1];
  // column major; the shift is added along w
  const proj = [1 / (tanY * aspect), 0, 0, 0, 0, 1 / tanY, 0, 0, -shift[0], -shift[1], far / (near - far), -1, 0, 0, (far * near) / (near - far), 0];
  const vp = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) vp[c * 4 + r] += proj[k * 4 + r] * view[c * 4 + k];
  return { eye, right, up, forward, vp, tanY, aspect, shift };
}

export function roadScene(o: RoadInput): Road {
  const n = Math.max(1, Math.round(o.count));
  const P = Math.max(CELL * 8, Math.round(o.stretch / CELL) * CELL);
  const portrait = o.width < o.height;
  const at = mod(o.position, n);
  const here = Math.floor(at);

  /* a stretch per project, `lengths` times as long as the others; a longer one leads in before its first sign */
  const lens = Array.from({ length: n }, (_, i) => Math.max(CELL * 8, Math.round((P * (o.lengths?.[i]?.len ?? 1)) / CELL) * CELL));
  const starts: number[] = [];
  let total = 0;
  for (const len of lens) {
    starts.push(total);
    total += len;
  }
  /** With Drive by itself the road repeats every stretch, so the loop closes: every stretch is this project's. */
  const length = o.drive ? lens[here] * n : total;
  const period = o.drive ? lens[here] : total;
  const itemOf = (j: number) => (o.drive ? here : mod(j, n));
  const lenOf = (j: number) => lens[itemOf(j)];
  const startOf = (j: number) => (o.drive ? j * lens[here] : Math.floor(j / n) * total + starts[mod(j, n)]);
  /** Which stretch a place on the road is in. */
  const stretchAt = (m: number) => {
    if (o.drive) return Math.floor(m / lens[here]);
    const inside = mod(m, total);
    let k = n - 1;
    while (starts[k] > inside) k--;
    return Math.floor(m / total) * n + k;
  };
  const leadOf = (j: number) => Math.max(0, lenOf(j) - P - P * (o.lengths?.[itemOf(j)]?.tail ?? 0));
  /** A share of a stretch (see AT), in metres from its start. */
  const inStretch = (j: number, a: number) => leadOf(j) + a * Math.min(P, lenOf(j));
  const lookOf = (j: number) => o.looks[itemOf(j) % o.looks.length];
  const eventsOf = (j: number) => o.events?.[itemOf(j)];
  // stretches that fly and follow each other are one flight: the car comes down only before the last one ends
  const flies = (m: number) => {
    const j = stretchAt(m);
    const has = (q: number) => hasEvent(eventsOf(q), 'fly');
    if (!has(j)) return false;
    let [a, b] = [j, j];
    while (j - a < n && has(a - 1)) a--;
    while (b - j < n && has(b + 1)) b++;
    const [local, len] = [m - startOf(a), startOf(b) + lenOf(b) - startOf(a)];
    return local > Math.min(150, len * 0.25) && local < len - Math.min(230, len * 0.3);
  };
  const whole = (k: number) => (Math.max(1, Math.round((k * period) / TAU)) * TAU) / period;
  const cells = period / CELL;

  /* what stands on the asphalt in one cell (counted from the start of the road) */
  const toysIn = (cell: number): Toy[] => {
    const j = stretchAt(cell * CELL);
    const events = eventsOf(j);
    const cones = hasEvent(events, 'cones');
    const balloons = hasEvent(events, 'balloons');
    const i = mod(cell, cells);
    if (!(cones || balloons) || hash(i, 55) >= 0.055 || cell * CELL - startOf(j) <= 90) return [];
    const lane = (hash(i, 56) < 0.5 ? -1 : 1) * (2.6 + hash(i, 57) * 3);
    const balloon = balloons && (!cones || hash(i, 58) < 0.5);
    return [0, 1, 2].map((q) => ({ key: i * 8 + 4 + q, s: cell * CELL + q * 2.6, x: lane + (q - 1) * 0.7, kind: balloon ? ((i + q) % 2 ? 'balloonB' : 'balloonA') : 'cone' }));
  };
  const rampIn = (cell: number): { s: number; x: number } | null => {
    const j = stretchAt(cell * CELL);
    const i = mod(cell, cells);
    return hasEvent(eventsOf(j), 'ramps') && i % 14 === 5 && cell * CELL - startOf(j) > 40 ? { s: cell * CELL, x: i % 28 === 5 ? 0 : 2.6 } : null;
  };

  const sizeOf = (item: number, hero: boolean, shape: number) => {
    let h = hero ? 9 : 7.6;
    let w = h * shape;
    if (shape < 1) {
      h = hero ? 12 : 10;
      w = h * shape;
    }
    const most = hero ? 16 : 13.6;
    if (w > most) [w, h] = [most, most / shape];
    const side = (o.drive ? 1 : item % 2 ? -1 : 1) * (hero ? 1 : -1);
    return { w, h, side, x: side * (w / 2 + (portrait ? 6.4 : 9.4)), rot: -side * (portrait ? 0.2 : 0.3) };
  };
  const shapeOf = (item: number) => clamp(o.aspects[item] || 1.5, 0.4, 2.4);

  /* the car: on the road by position (and drive), pulled over at a project's billboard while it is open */
  const park = ease(0, 1, o.open);
  const flown = o.drive ? startOf(here) + (at - here + o.phase) * lens[here] : starts[here] + (at - here) * lens[here];
  const last = o.live?.last ?? null;
  const dt = o.live ? stepTime(last, o.live.seconds) : 0;
  // the camera's way to the billboard: a spring on a live page
  const pull = o.live ? stepPull(last?.camera ?? null, park, dt) : { k: park, kv: 0 };
  const k = clamp(pull.k, -0.05, 1.08);
  let s = flown;
  let aside = 0;
  let asideFrom = last && last.open > 0 ? last.asideFrom : (last?.aside ?? 0);
  let parked: { x: number; y: number; w: number; h: number; rot: number; s: number; side: number; dist: number; fov: number; carX: number } | null = null;
  if (park > 0 || Math.abs(k) > 0.002) {
    const item = mod(Math.round(o.openItem), n);
    const j = o.drive ? stretchAt(flown) : item;
    const b = sizeOf(itemOf(j), true, shapeOf(itemOf(j)));
    const bs = startOf(j) + inStretch(j, AT.hero);
    const fov = portrait ? 62 : 50;
    const t = Math.tan((fov * Math.PI) / 360);
    const aspect = o.width / o.height;
    const dist = Math.max(b.w / (2 * t * aspect * o.openSize[0]), (b.h + 2.4) / (2 * t * o.openSize[1]));
    const gap = clamp(dist - (portrait ? 23 : 13), 4, 30);
    parked = { ...b, y: 2.4, s: bs, dist, fov, carX: b.side * (Math.abs(b.x) - (portrait ? 2.6 : 4)) };
    const goal = bs - gap;
    // the shorter way round the loop
    const away = mod(goal - flown + period / 2, period) - period / 2;
    // (a car that drives off again stays where it stood: it does not roll back to Position)
    if (!last || o.open >= last.open) aside = asideFrom + (away - asideFrom) * park;
    else aside = asideFrom = last.aside;
  } else aside = last ? last.aside : 0;
  if (last && o.open <= 0) aside -= Math.sign(aside) * Math.min(Math.abs(aside), 3 * dt);
  s = flown + aside;
  s = mod(s, length);
  const near = (m: number) => mod(m - s + length / 2, length) - length / 2;

  const hands: Hands = { lane: o.lane ?? 0, steer: o.steer, gas: o.gas ?? 0, brake: o.brake ?? 0, taps: o.taps ?? 0 };
  const bendAt = (m: number) => Math.sin(m * whole(0.0062)) * 0.00022 + Math.sin(m * whole(0.0023) + 2) * 0.00016;
  const straight = (1 - clamp(o.live ? k : park, 0, 1)) * o.bend;
  const curve: [number, number] = [bendAt(s) * straight, 3.4 * straight * (0.4 + 0.6 * Math.sin(s * whole(0.0028) * 0.5 + 1) ** 2)];

  let state: DriveState | undefined;
  if (o.live) {
    const cell = Math.floor(s / CELL);
    const about = [-3, -2, -1, 0, 1, 2].map((c) => cell + c);
    const under = stretchAt(s);
    state = stepDrive(last, hands, {
      s, length, speed: o.speed * lens[here], park, parkX: parked?.carX ?? LANE_HOME, curveX: curve[0],
      low: hasEvent(eventsOf(under), 'moon'), fly: flies(s), toys: o.car === false ? [] : about.flatMap(toysIn), ramps: about.flatMap((c) => rampIn(c) ?? []),
    }, o.live.seconds);
    state.aside = aside;
    state.asideFrom = asideFrom;
    state.open = o.open;
  }

  // streaks and the wider view come with real speed
  const v = state ? state.v : o.speed * lens[here];
  const fast = clamp((Math.abs(v) - 24) / 26, 0, 1) * (1 - park);
  const wide = clamp((Math.abs(v) - 15) / 40, 0, 1);
  const hill = whole(0.011);
  // the bend added up along the way
  const [f1, f2] = [whole(0.0062), whole(0.0023)];
  const turned = -3 * ((0.00022 / f1) * Math.cos(s * f1) + (0.00016 / f2) * Math.cos(s * f2 + 2)) * straight;

  const spins = Math.max(1, Math.round(period / (TAU * 0.315)));
  const buzz = Math.max(1, Math.round(o.loopSeconds * 6));
  let car: Car;
  let sideways: number;
  if (state) {
    sideways = state.xv;
    const flying = flies(s) && park <= 0;
    car = {
      x: state.x,
      y: state.y,
      yaw: state.yaw,
      nose: state.y > 0.1 ? clamp(state.vy * 0.035, -0.22, 0.25) : 0,
      bank: flying && state.y > 0.1 ? -state.xv * 0.03 : 0,
      bob: state.bob + Math.sin(state.time * 38) * (hands.gas > 0.5 ? 0.006 : 0.0025),
      pitch: state.pitch,
      roll: state.roll,
      steer: clamp(-state.xv * 0.06 - state.yaw * 0.4, -0.45, 0.45),
      spin: state.spin,
      brake: state.lamp,
    };
  } else {
    // the looping car: the same look, from the slow sway
    const sway = Math.sin(o.phase * TAU);
    sideways = ((1.1 * TAU * Math.cos(o.phase * TAU)) / o.loopSeconds) * (1 - park);
    let carX = clamp(LANE_HOME + sway * 1.1 + hands.lane * LANE_REACH + o.steer * 6, -LANE_HALF, LANE_HALF);
    if (parked) carX = mix(carX, parked.carX, park);
    const yaw = -o.steer * 0.05 - sideways * 0.028;
    car = {
      x: carX,
      y: 0,
      yaw,
      nose: 0,
      bank: 0,
      bob: Math.sin(o.phase * TAU * buzz) * (hands.gas > 0.5 ? 0.012 : 0.006) + Math.sin(o.phase * TAU * Math.max(1, Math.round(o.loopSeconds * 1.3))) * 0.012,
      pitch: clamp(hands.gas * 0.015 - hands.brake * 0.03, -0.07, 0.06),
      roll: clamp(sideways * 0.012 + o.steer * 0.04 + curve[0] * v * 6, -0.1, 0.1),
      steer: clamp(-o.steer * 0.25 - sideways * 0.06 - yaw * 0.4, -0.45, 0.45),
      spin: -(s / period) * spins * TAU,
      brake: hands.brake > 0.5 || park >= 0.45 ? 1 : 0,
    };
  }

  /* the air is that of the road a little ahead, melting over the change */
  const ahead = s + 60;
  const j1 = stretchAt(ahead + 40);
  const A = lookOf(j1 - 1);
  const B = lookOf(j1);
  const t = ease(startOf(j1) - 40, startOf(j1) + 20, ahead);
  const air: Air = {
    top: mixC(A.top, B.top, t),
    hor: mixC(A.hor, B.hor, t),
    fog: mixC(A.fog, B.fog, t),
    sun: mixC(A.sunLight, B.sunLight, t),
    amb: mixC(A.amb, B.amb, t),
    sunCol: mixC(A.sunCol, B.sunCol, t),
    cloudCol: mixC(A.cloudCol, B.cloudCol, t),
    ridgeCol: mixC(A.ridgeCol, B.ridgeCol, t),
    night: mix(A.night, B.night, t),
    stars: mix(A.stars, B.stars, t),
    thermal: mix(A.thermal, B.thermal, t),
    cloud: mix(A.cloud, B.cloud, t),
    ridge: mix(A.ridge, B.ridge, t),
    sunSize: mix(A.sunSize, B.sunSize, t),
    sunX: mix(A.sunX, B.sunX, t) * (portrait ? 0.45 : 1),
    sunY: mix(A.sunY, B.sunY, t) + (portrait ? 0.05 : 0),
  };
  const gj = stretchAt(s - 40);
  const ground = { a: lookOf(gj), b: lookOf(gj + 1), edge: startOf(gj + 1) };

  /* camera */
  const lift = (o.camera - 1) * 2.4 + car.y * 0.85;
  let eye: V3 = portrait ? [car.x * 0.78, 3.5 + lift - wide * 0.4, 7.4 - wide * 0.5] : [car.x * 0.6 - 1.5, 2.8 + lift - wide * 0.35, 6.7 - wide * 0.5];
  let look: V3 = portrait ? [car.x * 0.84, 1.45 + car.y * 0.7, -7] : [car.x * 0.72 - 0.2, 1.15 + car.y * 0.7, -7];
  let fov = (portrait ? 72 : 56) + wide * 13;
  const shift: [number, number] = [0, 0];
  if (parked) {
    const cy = parked.y + parked.h / 2;
    const bz = -near(parked.s);
    const to: V3 = [parked.x + Math.sin(parked.rot) * parked.dist, portrait ? cy * 0.36 : cy * 0.5, bz + Math.cos(parked.rot) * parked.dist];
    const seen: V3 = [parked.x, cy - (portrait ? 0.3 : 0.9), bz];
    eye = eye.map((e, i) => mix(e, to[i], k)) as V3;
    look = look.map((e, i) => mix(e, seen[i], k)) as V3;
    fov = mix(fov, parked.fov, k);
    shift[0] = (o.openAt[0] - 0.5) * 2 * k;
    shift[1] = (0.5 - o.openAt[1]) * 2 * k;
  }
  let roll = (-sideways * 0.004 - curve[0] * 90 * (state ? 1 : 0.6)) * (1 - clamp(k, 0, 1));
  if (state) {
    const cam = followCamera(state.camera, { eye, look, fov, roll }, pull, park > 0, dt);
    state.camera = cam;
    [eye, look, fov, roll] = [cam.eye, cam.look, cam.fov, cam.roll];
    // hits, landings and hard driving shake the picture
    const j = state.shake * 0.12 + (hands.gas > 0.5 ? wide * 0.022 : 0);
    eye = [eye[0] + Math.sin(state.time * 61) * j, eye[1] + Math.sin(state.time * 47) * j, eye[2]];
  } else {
    // the camera shakes at speed
    const rattle = o.phase * TAU * Math.max(1, Math.round(o.loopSeconds * 9));
    eye = [eye[0] + Math.sin(rattle) * fast * 0.07, eye[1] + Math.sin(rattle * 2 + 1) * fast * 0.04, eye[2]];
  }
  const camera = makeCamera(eye, look, fov, o.width / o.height, roll, shift);
  /* scenery, cell by cell */
  const props: Record<string, number[]> = {};
  const put = (kind: string, m: number[]) => (props[kind] ??= []).push(...m);
  const base = Math.floor(s / CELL) * CELL;
  const off = s - base;
  const blocked = (j: number, local: number, right: number) => {
    const item = itemOf(j);
    const hero = o.drive || item % 2 === 0 ? 1 : 0;
    return [AT.before, AT.hero, AT.after].some((a) => {
      const side = a === AT.hero ? hero : 1 - hero;
      return side === right && local >= inStretch(j, a) - 40 && local <= inStretch(j, a) + 8;
    });
  };
  for (let c = -NEAR; c < FAR; c++) {
    const abs = base / CELL + c;
    const i = mod(abs, cells);
    const j = stretchAt(abs * CELL);
    const look = lookOf(j);
    const z = -(c * CELL - off);
    for (let right = 0; right < 2; right++) {
      const side = right ? 1 : -1;
      const hide = blocked(j, abs * CELL - startOf(j), right);
      look.props.forEach(([kind, chance, x0, x1, s0, s1], k) => {
        const h = hash(i * 2 + right, k + (o.looks.indexOf(look) % 14) * 13);
        const steady = kind === 'rail' || kind === 'rwlight';
        const many = Math.round((Math.floor(chance) + (h < chance % 1 ? 1 : 0)) * 1);
        for (let q = 0; q < many; q++) {
          const h2 = hash(i + q * 7.7, k * 3 + right);
          const h3 = hash(i * 3 + q, k + right * 5);
          let x = x0 + (x1 - x0) * h2;
          if (hide && !steady && x < 46) continue;
          if (!steady && kind !== 'lamp' && hash(i * 5 + right + q, k * 11) > o.amount) continue;
          if (portrait && !steady && x > 24) x = 24 + (x - 24) * 0.6;
          const sc = s0 + (s1 - s0) * h3;
          const turn = kind === 'lamp' ? (side > 0 ? 0 : Math.PI) : steady ? 0 : h2 * 9;
          const y = kind === 'puff' ? (flies(abs * CELL) ? -2 : -3) + h3 * 4 : 0;
          put(kind, placeY(side * x, y, z - (steady ? 0 : h3 * 5), turn, sc));
        }
      });
      // (no marker posts above the clouds)
      if (i % 3 === 0 && look.ground !== 3) put('post', placeY(side * 9.3, 0, z, 0, 1));
    }
    const ramp = rampIn(abs);
    if (ramp) put('ramp', placeY(ramp.x, 0, z, 0, 1));
    for (const toy of toysIn(abs)) {
      const d = near(toy.s);
      // a looping car has no memory: how far it is past a toy says how far that has flown
      const past = !state && o.car !== false && park <= 0 && Math.abs(toy.x - car.x) < 1.25 ? 0.6 - d : 0;
      if (past > 0) {
        const t = (past / period) * o.loopSeconds;
        const h = hash(toy.key, 3);
        put(toy.kind, rows([toy.x + (toy.x - car.x) * 5 * t, Math.max(0.2, 0.5 + (9 + h * 6) * t - 13 * t * t), -d - 12 * t], [-(6 + h * 8) * t, 0, (h - 0.5) * 12 * t]));
      } else if (!state?.gone.some((g) => g.key === toy.key)) put(toy.kind, placeY(toy.x, 0, -d, 0, 1));
    }
  }
  for (const f of state?.flyers ?? []) put(f.kind, rows([f.x, f.y, -near(f.s)], [f.rx, 0, f.rz]));

  /* billboards and signs of the stretches in reach */
  const boards: Board[] = [];
  const signs: { item: number; d: number }[] = [];
  const first = stretchAt(s) - 1;
  const reach = Math.ceil(430 / Math.min(...lens)) + 2;
  for (let j = first; j < first + reach; j++) {
    const item = itemOf(j);
    const each: [number, number, boolean, number][] = [
      [AT.before, o.drive ? mod(item + 1, n) : item, false, 1],
      [AT.hero, item, true, 0],
      [AT.after, o.drive ? mod(item + 2, n) : item, false, 2],
    ];
    for (const [slot, [a, shows, hero, turn]] of each.entries()) {
      const d = startOf(j) + inStretch(j, a) - s;
      if (d < -30 || d > 430) continue;
      const size = sizeOf(item, hero, shapeOf(shows));
      boards.push({ key: `${mod(j, n)}:${slot}`, item: shows, turn: o.drive ? 0 : turn, hero, x: size.x, y: 2.4, d, rot: size.rot, w: size.w, h: size.h });
      const cy = Math.cos(size.rot);
      const sy = Math.sin(size.rot);
      const at2 = (lx: number, y: number, lz: number, sx: number, sY: number, sz: number, kind = 'block') =>
        put(kind, placeY(size.x + lx * cy + lz * sy, y, -d - lx * sy + lz * cy, size.rot, sx, sY, sz));
      at2(0, 2.4 + size.h / 2, -0.25, size.w + 0.7, size.h + 0.7, 0.3);
      for (const side of [-0.34, 0.34]) at2(side * size.w, 1.3, -0.45, 0.45, 2.6, 0.45);
      at2(0, 1.9, 0.2, size.w + 0.9, 0.2, 1);
      for (let q = -1; q <= 1; q++) {
        at2(q * size.w * 0.32, 2.4 + size.h + 0.55, 0.5, 0.12, 0.12, 1.3);
        at2(q * size.w * 0.32, 2.4 + size.h + 0.5, 1.15, 0.7, 0.16, 0.34, 'bulb');
      }
    }
    const d = startOf(j) + inStretch(j, AT.sign) - s;
    if (d > -20 && d < 430 && !(o.signsWait && state && state.away < SIGNS_AFTER)) {
      signs.push({ item, d });
      for (const x of [-9.4, 9.4]) put('block', placeY(x, 4.9, -d - 0.3, 0, 0.42, 9.8, 0.42));
      put('block', placeY(0, 9.7, -d - 0.3, 0, 19.2, 0.32, 0.32));
      put('block', placeY(0, 7.9, -d - 0.25, 0, 14.4, 4.2, 0.12));
    }
  }
  boards.sort((a, b) => b.d - a.d);
  signs.sort((a, b) => b.d - a.d);

  const marks = (state?.marks ?? []).flatMap((m) => (near(m.s) > -30 && near(m.s) < 20 ? [{ x: m.x, z: -near(m.s), a: m.a }] : []));
  const gas = hands.gas > 0.5;
  const puffs = state ? state.puffs.map((p) => ({ x: p.x, y: p.y, z: -near(p.s), k: Math.sin(p.life * Math.PI) * (gas ? 0.04 + (1 - p.life) * 0.14 : 0.03) })) : null;

  return { camera, car, air, ground, s, length, period, turned, curve, hill, v, fast, park, props, boards, signs, portrait, layout: { start: startOf, len: lenOf, lead: leadOf, place: inStretch, at: stretchAt }, puffs, marks, state };
}

/** The four corners of every billboard ahead on the picture, far ones first. */
export function roadSpots(road: Road, labels: (item: number) => string): Spot[] {
  const out: Spot[] = [];
  // a far billboard is still 44 px to tap (on a phone 390 px wide, a computer 1280)
  const wide = road.portrait ? 390 : 1280;
  const high = wide / road.camera.aspect;
  for (const b of road.boards) {
    if (b.d < 0 || b.d > 230) continue;
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const quad: number[] = [];
    for (const [u, v] of [[-0.5, 1], [0.5, 1], [0.5, 0], [-0.5, 0]]) {
      const p = project(road.camera, bendPoint([b.x + c * u * b.w, b.y + v * b.h, -b.d - s * u * b.w], road));
      if (p) quad.push(p[0], p[1]);
    }
    if (quad.length === 8) {
      const xs = [quad[0], quad[2], quad[4], quad[6]];
      const pad = (Math.max(0, (44 - (Math.max(...xs) - Math.min(...xs)) * wide) / 2) + 6) / wide;
      // corners in turn: top left, top right, foot right, foot left
      for (let q = 0; q < 4; q++) {
        quad[q * 2] += q === 1 || q === 2 ? pad : -pad;
        quad[q * 2 + 1] += q < 2 ? -6 / high : 6 / high;
      }
      out.push({ item: b.item, label: labels(b.item), quad });
    }
  }
  return out;
}
