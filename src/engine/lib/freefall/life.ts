/**
 * What the Free Fall remembers on a live page: the figure's own weight (it steers on a spring, leans, overshoots and is jolted by
 * a tap), pictures breaking and coming back together over time, things knocked flying, and a clock that slows while a picture is
 * open. In the editor nothing is kept and the picture is the same at the same moment. A step gives a new object.
 */

export interface Broken {
  /** Seconds it has been flying apart. */
  t: number;
  broken: boolean;
  hit: [number, number];
}

export interface Knock {
  ox: number;
  oy: number;
  r: number;
  vx: number;
  vy: number;
  vr: number;
  hit: boolean;
}

export interface Life {
  seconds: number;
  /** The world's own clock: it does not wrap, and nearly stands while a picture is open. */
  time: number;
  slow: number;
  /** How far fallen at the last step. */
  D: number;
  x: number;
  vx: number;
  rot: number;
  vr: number;
  flail: number;
  /** Where the arms are in their swing, radians. */
  beat: number;
  shake: number;
  /** Taps already answered. */
  taps: number;
  films: Record<string, Broken>;
  things: Record<string, Knock>;
  /** The picture an open project showed, and the one flying off since it changed. */
  shown: { item: number; k: number } | null;
  fly: { item: number; k: number; t: number; hit: [number, number] } | null;
}

export interface LiveIn {
  last: Life | null;
  seconds: number;
  /** Counts up with each tap, and where the last one was: -1..1, up is 1. */
  tap: number;
  tapX: number;
  tapY: number;
  /** The picture the open project shows. */
  picture: number;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** A made-up number 0..1 that stays the same for the same things. */
export const rand = (a: number, b: number): number => {
  const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** The next step's start: the clock has moved on. `dt` is one frame when the clock went back, never more than a tenth. */
export function lifeStep(live: LiveIn, open: number, D: number): { life: Life; dt: number; sdt: number; tapped: boolean } {
  const last = live.last;
  const dt = last && live.seconds > last.seconds ? Math.min(0.1, live.seconds - last.seconds) : 1 / 60;
  const before = last?.slow ?? 1;
  const slow = before + ((open > 0.02 ? 0.03 : 1) - before) * Math.min(1, dt * 7);
  const sdt = dt * slow;
  const life: Life = {
    seconds: live.seconds,
    time: (last?.time ?? 0) + sdt,
    slow,
    D,
    x: last?.x ?? 0,
    vx: last?.vx ?? 0,
    rot: last?.rot ?? 0,
    vr: last?.vr ?? 0,
    flail: last?.flail ?? 1,
    beat: last?.beat ?? 0,
    shake: (last?.shake ?? 0) * Math.exp(-5 * dt),
    taps: live.tap,
    films: {},
    things: {},
    shown: null,
    fly: null,
  };
  return { life, dt, sdt, tapped: !!last && live.tap > last.taps };
}

/** A tap on the empty sky: he is kicked away from the finger. Returns the side, 1 or -1. */
export function kickFigure(life: Life, tapX: number): number {
  const dir = tapX < 0 ? 1 : -1;
  life.vr += dir * 5;
  life.vx += dir * 4;
  life.shake = Math.max(life.shake, 0.35);
  life.flail = 2.4;
  return dir;
}

/** Steer on a spring towards `target`; bank and overshoot; arms by the speed (projects a second times 17). */
export function moveFigure(life: Life, target: number, swing: number, speed: number, dt: number, sdt: number): void {
  for (let left = Math.min(sdt, 0.1); left > 1e-6; left -= 1 / 60) {
    const h = Math.min(left, 1 / 60);
    life.vx += ((target - life.x) * 16 - life.vx * 4.6) * h;
    life.x += life.vx * h;
    const lean = -life.vx * 0.11 + swing;
    life.vr += ((lean - life.rot) * 11 - life.vr * 2.8) * h;
    life.rot += life.vr * h;
  }
  life.flail += (0.85 + speed * 0.09 - life.flail) * Math.min(1, dt * 3);
  life.beat = (life.beat + sdt * (6 + speed * 0.55)) % (Math.PI * 2);
}

/**
 * One picture: it breaks as he comes to it (`prevRel` to `rel` passes .7 while he is in the way), flies for as long as he stays
 * below it, and goes back together when he climbs back.
 */
export function stepFilm(last: Broken | undefined, o: { rel: number; prevRel: number; inWay: boolean; hit: [number, number]; dt: number; sdt: number }): { film: Broken; hitNow: boolean } {
  const film: Broken = last ? { ...last } : { t: 0, broken: false, hit: [0, 0] };
  let hitNow = false;
  if (!film.broken && o.rel <= 0.7 && o.prevRel > 0.7 && o.inWay) {
    Object.assign(film, { broken: true, hit: o.hit });
    hitNow = true;
  }
  if (film.broken && o.rel > 1.6) film.broken = false;
  film.t = film.broken ? film.t + o.sdt : Math.max(0, Math.min(film.t, 0.8) - o.dt * 2.4);
  return { film, hitNow };
}

export function knock(seed: number, time: number, dir: number): Knock {
  return { ox: 0, oy: 0, r: 0, hit: true, vx: dir * (7 + 5 * rand(seed, time)), vy: 2 + 4 * rand(seed, time + 1), vr: -dir * (4 + 5 * rand(seed, time + 2)) };
}

export function flyOn(k: Knock, sdt: number): Knock {
  return { ...k, ox: k.ox + k.vx * sdt, oy: k.oy + k.vy * sdt, r: k.r + k.vr * sdt, vx: k.vx * clamp(1 - sdt * 0.9, 0, 1), vr: k.vr * clamp(1 - sdt * 0.5, 0, 1) };
}
