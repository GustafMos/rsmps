/**
 * Where everything is on the Endless Road for one frame: the camera, the car, the scenery, the billboards and signs, and the
 * look of the air. Pure. The road is one long loop with a stretch per project; distances are metres along it, x across it,
 * and the camera looks towards -z with the car at z = 0.
 */
import type { Spot } from '../../types';
import { rgb } from './geo';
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
export const AT = { sign: 0.11, before: 0.3, hero: 0.52, after: 0.8 };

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
  open: number;
  openItem: number;
  openAt: [number, number];
  openSize: [number, number];
  camera: number;
  bend: number;
  amount: number;
  phase: number;
  loopSeconds: number;
}

export interface Board {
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
  yaw: number;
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
  const length = P * n;
  const portrait = o.width < o.height;
  const at = mod(o.position, n);
  /** With Drive by itself the road repeats every stretch, so the loop closes: every stretch is this project's. */
  const here = Math.floor(at);
  const period = o.drive ? P : length;
  const itemOf = (j: number) => (o.drive ? here : mod(j, n));
  const lookOf = (j: number) => o.looks[itemOf(j) % o.looks.length];
  const whole = (k: number) => (Math.max(1, Math.round((k * period) / TAU)) * TAU) / period;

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
  const flown = (at + (o.drive ? o.phase : 0)) * P;
  let s = flown;
  let parked: { x: number; y: number; w: number; h: number; rot: number; s: number; side: number; dist: number; fov: number } | null = null;
  if (park > 0) {
    const item = mod(Math.round(o.openItem), n);
    const j = o.drive ? Math.floor(flown / P) : item;
    const b = sizeOf(o.drive ? here : item, true, shapeOf(o.drive ? here : item));
    const bs = (j + AT.hero) * P;
    const fov = portrait ? 62 : 50;
    const t = Math.tan((fov * Math.PI) / 360);
    const aspect = o.width / o.height;
    const dist = Math.max(b.w / (2 * t * aspect * o.openSize[0]), (b.h + 2.4) / (2 * t * o.openSize[1]));
    const gap = clamp(dist - (portrait ? 23 : 13), 4, 30);
    parked = { ...b, y: 2.4, s: bs, dist, fov };
    const goal = bs - gap;
    // the shorter way round the loop
    s = flown + (mod(goal - flown + period / 2, period) - period / 2) * park;
  }
  s = mod(s, length);

  // streaks and the wider view come only with real speed (a throw on the page), not with the easy cruise
  const v = o.speed * P;
  const fast = clamp((Math.abs(v) - 30) / 60, 0, 1) * (1 - park);
  const straight = (1 - park) * o.bend;
  const curve: [number, number] = [
    (Math.sin(s * whole(0.0062)) * 0.00022 + Math.sin(s * whole(0.0023) + 2) * 0.00016) * straight,
    3.4 * straight * (0.4 + 0.6 * Math.sin(s * whole(0.0028) * 0.5 + 1) ** 2),
  ];
  const hill = whole(0.011);
  // the bend added up along the way
  const [f1, f2] = [whole(0.0062), whole(0.0023)];
  const turned = -3 * ((0.00022 / f1) * Math.cos(s * f1) + (0.00016 / f2) * Math.cos(s * f2 + 2)) * straight;

  const sway = Math.sin(o.phase * TAU);
  let carX = 2.4 + sway * 1.1 + o.steer * 6;
  carX = clamp(carX, -8.6, 8.6);
  if (parked) carX = mix(carX, parked.side * (Math.abs(parked.x) - (portrait ? 2.6 : 4)), park);
  const spins = Math.max(1, Math.round(period / (TAU * 0.315)));
  const buzz = Math.max(1, Math.round(o.loopSeconds * 6));
  const car: Car = {
    x: carX,
    yaw: -o.steer * 0.05 - Math.cos(o.phase * TAU) * 0.012 * (1 - park),
    bob: Math.sin(o.phase * TAU * buzz) * 0.006 + Math.sin(o.phase * TAU * Math.max(1, Math.round(o.loopSeconds * 1.3))) * 0.012,
    pitch: 0,
    roll: clamp(o.steer * 0.04 + curve[0] * v * 6, -0.1, 0.1),
    steer: clamp(-o.steer * 0.25, -0.45, 0.45),
    spin: -(s / period) * spins * TAU,
    brake: park > 0.05 && park < 0.95 ? 1 : 0,
  };

  /* the air is that of the road a little ahead, melting over the change */
  const ahead = s + 60;
  const j0 = Math.floor((ahead - (P - 40)) / P);
  const A = lookOf(j0);
  const B = lookOf(j0 + 1);
  const t = ease((j0 + 1) * P - 40, (j0 + 1) * P + 20, ahead);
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
  const gj = Math.floor((s - 40) / P);
  const ground = { a: lookOf(gj), b: lookOf(gj + 1), edge: (gj + 1) * P };

  /* camera */
  const lift = (o.camera - 1) * 2.4;
  let eye: V3 = portrait ? [car.x * 0.78, 3.5 + lift - fast * 0.4, 7.4 - fast * 0.5] : [car.x * 0.6 - 1.5, 2.8 + lift - fast * 0.35, 6.7 - fast * 0.5];
  let look: V3 = portrait ? [car.x * 0.84, 1.45, -7] : [car.x * 0.72 - 0.2, 1.15, -7];
  let fov = (portrait ? 72 : 56) + fast * 13;
  const shift: [number, number] = [0, 0];
  if (parked) {
    const cy = parked.y + parked.h / 2;
    const bz = -(mod(parked.s - s + length / 2, length) - length / 2);
    const to: V3 = [parked.x + Math.sin(parked.rot) * parked.dist, portrait ? cy * 0.36 : cy * 0.5, bz + Math.cos(parked.rot) * parked.dist];
    const seen: V3 = [parked.x, cy - (portrait ? 0.3 : 0.9), bz];
    eye = eye.map((e, i) => mix(e, to[i], park)) as V3;
    look = look.map((e, i) => mix(e, seen[i], park)) as V3;
    fov = mix(fov, parked.fov, park);
    shift[0] = (o.openAt[0] - 0.5) * 2 * park;
    shift[1] = (0.5 - o.openAt[1]) * 2 * park;
  }
  // the camera shakes at speed
  const rattle = o.phase * TAU * Math.max(1, Math.round(o.loopSeconds * 9));
  eye = [eye[0] + Math.sin(rattle) * fast * 0.07, eye[1] + Math.sin(rattle * 2 + 1) * fast * 0.04, eye[2]];
  const camera = makeCamera(eye, look, fov, o.width / o.height, -curve[0] * 90 * (1 - park) * 0.6, shift);

  /* scenery, cell by cell */
  const props: Record<string, number[]> = {};
  const put = (kind: string, m: number[]) => (props[kind] ??= []).push(...m);
  const cellsPer = P / CELL;
  const cells = period / CELL;
  const base = Math.floor(s / CELL) * CELL;
  const off = s - base;
  const blocked = (cell: number, right: number) => {
    const local = mod(cell, cellsPer) * CELL;
    const item = itemOf(Math.floor(cell / cellsPer));
    const hero = o.drive || item % 2 === 0 ? 1 : 0;
    return [AT.before, AT.hero, AT.after].some((a) => {
      const side = a === AT.hero ? hero : 1 - hero;
      return side === right && local >= a * P - 40 && local <= a * P + 8;
    });
  };
  for (let c = -NEAR; c < FAR; c++) {
    const abs = base / CELL + c;
    const i = mod(abs, cells);
    const look = lookOf(Math.floor(abs / cellsPer));
    const z = -(c * CELL - off);
    for (let right = 0; right < 2; right++) {
      const side = right ? 1 : -1;
      const hide = blocked(abs, right);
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
          const y = kind === 'puff' ? -3 + h3 * 4 : 0;
          put(kind, placeY(side * x, y, z - (steady ? 0 : h3 * 5), turn, sc));
        }
      });
      if (i % 3 === 0) put('post', placeY(side * 9.3, 0, z, 0, 1));
    }
  }

  /* billboards and signs of the stretches in reach */
  const boards: Board[] = [];
  const signs: { item: number; d: number }[] = [];
  const first = Math.floor(s / P) - 1;
  const reach = Math.ceil(430 / P) + 2;
  for (let j = first; j < first + reach; j++) {
    const item = itemOf(j);
    const each: [number, number, boolean, number][] = [
      [AT.before, o.drive ? mod(item + 1, n) : item, false, 1],
      [AT.hero, item, true, 0],
      [AT.after, o.drive ? mod(item + 2, n) : item, false, 2],
    ];
    for (const [a, shows, hero, turn] of each) {
      const d = (j + a) * P - s;
      if (d < -30 || d > 430) continue;
      const size = sizeOf(item, hero, shapeOf(shows));
      boards.push({ item: shows, turn: o.drive ? 0 : turn, hero, x: size.x, y: 2.4, d, rot: size.rot, w: size.w, h: size.h });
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
    const d = (j + AT.sign) * P - s;
    if (d > -20 && d < 430) {
      signs.push({ item, d });
      for (const x of [-9.4, 9.4]) put('block', placeY(x, 4.9, -d - 0.3, 0, 0.42, 9.8, 0.42));
      put('block', placeY(0, 9.7, -d - 0.3, 0, 19.2, 0.32, 0.32));
      put('block', placeY(0, 7.9, -d - 0.25, 0, 14.4, 4.2, 0.12));
    }
  }
  boards.sort((a, b) => b.d - a.d);
  signs.sort((a, b) => b.d - a.d);

  return { camera, car, air, ground, s, length, period, turned, curve, hill, v, fast, park, props, boards, signs, portrait };
}

/** The four corners of every billboard ahead on the picture, far ones first. */
export function roadSpots(road: Road, labels: (item: number) => string): Spot[] {
  const out: Spot[] = [];
  for (const b of road.boards) {
    if (b.d < 0 || b.d > 230) continue;
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const quad: number[] = [];
    for (const [u, v] of [[-0.5, 1], [0.5, 1], [0.5, 0], [-0.5, 0]]) {
      const p = project(road.camera, bendPoint([b.x + c * u * b.w, b.y + v * b.h, -b.d - s * u * b.w], road));
      if (p) quad.push(p[0], p[1]);
    }
    if (quad.length === 8) out.push({ item: b.item, label: labels(b.item), quad });
  }
  return out;
}
