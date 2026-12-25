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
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

export function stepRooms(last: RoomState | null, now: Now): RoomState {
  const count = Math.max(1, now.count);
  const gi = mod(Math.floor(now.through), count);
  const state: RoomState = last
    ? { ...last, seconds: now.seconds, taps: now.taps, picture: now.picture, figs: { ...last.figs } }
    : { seconds: now.seconds, gi, rip: 0, ripAge: 0, fov: 0, fovV: 0, taps: now.taps, picture: now.picture, cut: 0, look: now.look, lean: 0, figs: {} };
  let dt = 0;
  if (last) dt = now.seconds > last.seconds ? Math.min(0.1, now.seconds - last.seconds) : now.seconds < last.seconds ? 1 / 60 : 0;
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
  for (const k of now.figures) state.figs[k] ??= { s: 0, v: 0, hop: 0, hv: 0 };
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
