/**
 * What a TV Wall remembers on a web page from one picture to the next: the spring of the set pointed at, the shake of a tap,
 * the fold to a line when the open set is switched off, the rolling set that was hit. Every call of stepWall makes a new state.
 * Not on a page (the editor) nothing is remembered. Pure.
 */
import { inQuad } from '../../../live/spots';
import type { Slot } from './layout';
import type { SetState } from './render';

export interface WallState {
  seconds: number;
  /** Seconds the page has run. */
  age: number;
  /** Open as last wired in, and as drawn. */
  input: number;
  shown: number;
  item: number;
  /** The set that is or was open. */
  set: number;
  /** Seconds since the set was tapped open, and since its switch-off began (-1: none). */
  tapped: number;
  fold: number;
  lean: number[];
  speed: number[];
  /** The set the springs pull out. */
  on: number;
  dim: number;
  fixed: boolean;
  fixAge: number;
  taps: number;
  /** Where the rolling set's front was on the last picture. */
  quad?: number[];
}

export interface WallNow {
  present: boolean;
  seconds: number;
  open: number;
  item: number;
  count: number;
}

const FOLD = 0.3;
const BACK = 7.2;
const tear = (s: number, hold: number) => (s < 0 ? 0 : s < hold ? 1 : Math.exp(-(s - hold) * 16));

export function stepWall(last: WallState | null, now: WallNow) {
  // (a page's clock may wrap with the loop: then one frame's time passes; the same time again passes none)
  const dt = !last || now.seconds === last.seconds ? 0 : now.seconds > last.seconds ? Math.min(0.1, now.seconds - last.seconds) : 1 / 60;
  const state: WallState = {
    seconds: now.seconds,
    age: (last?.age ?? 0) + dt,
    input: now.open,
    shown: now.open,
    item: now.item,
    set: last?.set ?? -1,
    tapped: last && last.tapped >= 0 ? last.tapped + dt : -1,
    fold: last && last.fold >= 0 ? last.fold + dt : -1,
    lean: Array.from({ length: now.count }, (_, i) => last?.lean[i] ?? 0),
    speed: Array.from({ length: now.count }, (_, i) => last?.speed[i] ?? 0),
    on: last?.on ?? -1,
    dim: last?.dim ?? 0,
    fixed: last?.fixed ?? false,
    fixAge: last?.fixed ? last.fixAge + dt : 0,
    taps: last?.taps ?? 0,
    quad: last?.quad,
  };
  // the springs (k 150, damping 15)
  for (let i = 0; i < now.count; i++) {
    for (let left = dt; left > 1e-6; left -= 1 / 60) {
      const h = Math.min(left, 1 / 60);
      state.speed[i] += (((i === state.on ? 1 : 0) - state.lean[i]) * 150 - state.speed[i] * 15) * h;
      state.lean[i] += state.speed[i] * h;
    }
  }
  state.dim += ((state.on >= 0 ? 1 : 0) - state.dim) * (1 - Math.exp(-9 * dt));

  const opening = now.present && now.open > 0 && (!last || last.input <= 0 || last.item !== now.item) && now.open >= (last?.input ?? 0);
  if (opening) {
    state.tapped = 0;
    state.fold = -1;
  }
  let open = now.open;
  let collapse = 0;
  if (now.present && last) {
    // closing from a picture that filled the tube: fold to a line first, then fly back
    if (state.fold < 0 && now.open < last.input - 1e-4 && last.shown > 0.85) state.fold = dt;
    else if (state.fold >= 0 && now.open > last.input + 1e-4) state.fold = -1;
    if (state.fold >= 0) {
      const u = Math.max(0, state.fold - FOLD);
      open = state.fold < FOLD ? 1 : (1 + BACK * u) * Math.exp(-BACK * u);
      collapse = open > 0.5 ? Math.min(1, state.fold / FOLD) : 0;
      if (open < 0.003) {
        state.fold = -1;
        open = now.open;
      }
    }
  }
  state.shown = open;

  let fixedSet = -1;
  return {
    state,
    open,
    collapse,
    opening,
    /** Hit the rolling set: it shakes, its picture jumps into place and its name shows. */
    repair(roller: number, set: SetState, tap: { taps: number; at: [number, number] }) {
      fixedSet = roller;
      if (!state.fixed && last && tap.taps > state.taps && state.quad && inQuad(state.quad, ...tap.at)) {
        state.fixed = true;
        state.fixAge = 0;
      }
      state.taps = tap.taps;
      if (!state.fixed) return;
      const r = 1.001 - 0.381 * Math.exp(-14 * state.fixAge);
      set.roll = state.fixAge > 0.4 ? 0 : r % 1;
      set.tear = Math.max(set.tear, tear(state.fixAge, 0.12));
      if (state.fixAge < 2.5 && set.title) set.osd = 1;
    },
    /** The tears of a tap and of switching off. */
    hit(sets: SetState[]) {
      const set = sets[state.set];
      if (!set) return;
      if (state.tapped >= 0) set.tear = Math.max(set.tear, 0.6 * tear(state.tapped, 0.08));
      if (state.fold >= FOLD) set.tear = Math.max(set.tear, tear(state.fold - FOLD, 0.2));
    },
    shake(): { set: number; amount: number; age: number } | undefined {
      if (state.fixed && state.fixAge < 1 && fixedSet >= 0) return { set: fixedSet, amount: Math.exp(-6 * state.fixAge), age: state.fixAge };
      return state.tapped >= 0 && state.tapped < 1 ? { set: state.set, amount: 0.35 * Math.exp(-6 * state.tapped), age: state.tapped } : undefined;
    },
    /** Which set the springs pull out next: the pointed project's set under the pointer, else its first. */
    lean(item: number, quads: number[][], slots: readonly Slot[], primary: Map<number, number>, at: [number, number]) {
      let on = -1;
      if (item >= 0) {
        slots.forEach((slot, i) => {
          if (slot.item === item && inQuad(quads[i], ...at)) on = i;
        });
        if (on < 0) on = primary.get(item) ?? -1;
      }
      // (a finger leaves no pointer behind: a set already out stays the one)
      if (on >= 0 && state.on >= 0 && slots[state.on]?.item === item && !inQuad(quads[on], ...at)) on = state.on;
      state.on = on;
      const roller = slots.findIndex((q) => q.roll);
      state.quad = roller >= 0 ? quads[roller] : undefined;
    },
  };
}
