/**
 * What a live page of rooms remembers between pictures: the wave and the kick of passing through a screen's glass, figures that
 * pop in and hop when tapped, the flash between a screen's pictures and the lean of a turning head. Pure.
 */

/** Numbers of the clickable things that are no project: figures from FIGURE, the screen you fly into is SCREEN. */
export const FIGURE = 1_000_000;
export const SCREEN_SPOT = 2_000_000;
const PER_ROOM = 64;
export const figureItem = (room: number, i: number): number => FIGURE + room * PER_ROOM + i;
export const figureKey = (room: number, i: number): number => room * PER_ROOM + i;

export interface Fig {
  /** Size, 0 before it pops in, and its speed. */
  s: number;
  v: number;
  hop: number;
  hv: number;
}

export interface RoomState {
  seconds: number;
  /** How many screens have been gone through (round the number of rooms). */
  gi: number;
  rip: number;
  ripAge: number;
  fov: number;
  fovV: number;
  taps: number;
  picture: number;
  cut: number;
  look: number;
  lean: number;
  figs: Record<number, Fig>;
  /** With "Fade in": for how long each thing has been there to be seen, seconds. */
  shown: Record<string, number>;
}

/** Things do not all start together: up to this share of the fade time later. */
const STAGGER = 0.35;
/** As long as anything has been there for ever. */
const FULL = 1e9;
export const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How far a thing has faded in, 0..1, `age` seconds after it could first be shown; each thing starts a little on its own. */
export function arrival(age: number, thing: string, time: number): number {
  let h = 2166136261;
  for (let i = 0; i < thing.length; i++) h = Math.imul(h ^ thing.charCodeAt(i), 16777619);
  const late = (((h >>> 0) % 997) / 997) * STAGGER * time;
  return smooth(0, time, age - late);
}

export interface Now {
  /** Time of this picture; when it goes back one frame passes, when it stands nothing moves. */
  seconds: number;
  /** Position minus where the glass is passed, and how many rooms there are. */
  through: number;
  count: number;
  speed: number;
  taps: number;
  tapped: number;
  /** The open project's picture, and whether it is open. */
  picture: number;
  open: boolean;
  /** Where the head is turned, -1..1 and a little more. */
  look: number;
  /** The figures that are there to be seen (figureKey). */
  figures: number[];
  /** "Fade in": the things that can be shown (their pictures are here), and no size spring for figures. */
  fade?: string[];
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

export function stepRooms(last: RoomState | null, now: Now): RoomState {
  const count = Math.max(1, now.count);
  const gi = mod(Math.floor(now.through), count);
  const state: RoomState = last
    ? { ...last, seconds: now.seconds, taps: now.taps, picture: now.picture, figs: { ...last.figs }, shown: {} }
    : { seconds: now.seconds, gi, rip: 0, ripAge: 0, fov: 0, fovV: 0, taps: now.taps, picture: now.picture, cut: 0, look: now.look, lean: 0, figs: {}, shown: {} };
  let dt = 0;
  if (last) dt = now.seconds > last.seconds ? Math.min(0.1, now.seconds - last.seconds) : now.seconds < last.seconds ? 1 / 60 : 0;
  // (kept only for what is still there; with time standing still a thing is there at once)
  for (const k of now.fade ?? []) state.shown[k] = !dt ? FULL : last?.shown?.[k] !== undefined ? last.shown[k] + dt : 0;
  // with time standing still (less motion asked for) nothing is set off either
  if (!dt) {
    for (const k of now.figures) state.figs[k] ??= { s: 1, v: 0, hop: 0, hv: 0 };
    state.gi = gi;
    return state;
  }
  if (gi !== state.gi) {
    let way = mod(gi - state.gi + Math.floor(count / 2), count) - Math.floor(count / 2);
    if (count < 3) way = now.speed < 0 ? -1 : 1;
    state.rip = 1;
    state.ripAge = 0;
    state.fovV += 46 * Math.sign(way);
    state.gi = gi;
  }
  for (const k of now.figures) state.figs[k] ??= { s: now.fade ? 1 : 0, v: 0, hop: 0, hv: 0 };
  if (last && now.taps > last.taps && now.tapped >= FIGURE && now.tapped < SCREEN_SPOT) {
    const f = state.figs[now.tapped - FIGURE];
    if (f) state.figs[now.tapped - FIGURE] = { ...f, hv: f.hv + 5.5 };
  }
  if (now.open && last && now.picture !== last.picture) state.cut = 1;
  for (let left = dt; left > 1e-6; left -= 1 / 60) {
    const h = Math.min(left, 1 / 60);
    state.ripAge += h * 1.9;
    state.rip *= Math.exp(-h * 3.2);
    state.fovV += (-state.fov * 120 - state.fovV * 10) * h;
    state.fov += state.fovV * h;
    state.cut *= Math.exp(-h * 14);
  }
  for (const k of now.figures) {
    const f = { ...state.figs[k] };
    for (let left = dt; left > 1e-6; left -= 1 / 60) {
      const h = Math.min(left, 1 / 60);
      f.v += ((1 - f.s) * 150 - f.v * 11) * h;
      f.s += f.v * h;
      f.hv += (-f.hop * 90 - f.hv * 6) * h;
      f.hop += f.hv * h;
    }
    state.figs[k] = f;
  }
  // (the lean follows how fast the head turns)
  state.lean = (now.look - state.look) / dt;
  state.look = now.look;
  return state;
}
