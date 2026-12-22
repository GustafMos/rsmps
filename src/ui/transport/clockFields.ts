import { clockOf, wholeLoops } from '../../engine/lib/clock';
import type { ProjectSettings } from '../../engine/types';

/**
 * The three project clock fields of the transport (Loop, FPS, Length) and what editing them writes.
 * Loop is the master loop in seconds (`loopLength`, absent = same as the length). Length is shown as a whole number of loops and stored as
 * seconds (`duration = loop * n`); a length that is not a whole number of loops (old files, a Media Timeline that sets the length) is shown in seconds.
 */

export interface ClockFieldView {
  /** Loop length in seconds. */
  loopSeconds: number;
  /** Whole loops in the project length, or null when the length is not a multiple of the loop. */
  loops: number | null;
  /** Value and unit of the Length field. */
  length: { value: number; unit: string; whole: boolean };
}

export function clockFieldView(p: Pick<ProjectSettings, 'duration' | 'loopLength' | 'fps' | 'loop'>): ClockFieldView {
  const c = clockOf(p);
  const loops = wholeLoops(c);
  const length = loops !== null ? { value: loops, unit: loops === 1 ? 'loop' : 'loops', whole: true } : { value: p.duration, unit: 's', whole: false };
  return { loopSeconds: c.loopSeconds, loops, length };
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** Typing a Loop length. A project of N whole loops keeps N loops (a 1-loop project: loop and length change together, as before the split). */
export function patchLoop(p: Pick<ProjectSettings, 'duration' | 'loopLength' | 'fps' | 'loop'>, seconds: number, lengthLocked: boolean): Partial<ProjectSettings> {
  const v = round(Math.max(0.01, seconds));
  const n = lengthLocked ? null : wholeLoops(clockOf(p));
  if (n === null) {
    // the length cannot follow (not a whole number of loops, or set by the Media Timeline): only the loop changes
    // (a length set by the Media Timeline keeps its own loop even when the two are equal now: the edit may still grow)
    return { loopLength: !lengthLocked && Math.abs(v - p.duration) < 1e-9 ? undefined : v };
  }
  return n === 1 ? { duration: v, loopLength: undefined } : { duration: round(v * n), loopLength: v };
}

/** Typing the number of loops of the Length field. */
export function patchLoops(p: Pick<ProjectSettings, 'duration' | 'loopLength' | 'fps' | 'loop'>, n: number): Partial<ProjectSettings> {
  const loops = Math.max(1, Math.round(n));
  const loopSeconds = clockOf(p).loopSeconds;
  return loops === 1 ? { duration: loopSeconds, loopLength: undefined } : { duration: round(loopSeconds * loops), loopLength: loopSeconds };
}

export const LOOP_HINT = 'How long one loop is, in seconds. Everything that repeats (animated nodes, loops, patterns) follows it, and fps does not change it.';
export const FPS_HINT = 'Pictures per second. Changing it does not make anything faster or slower.';
export function lengthHint(whole: boolean, locked: boolean): string {
  if (locked) return 'The length follows the Media Timeline (untick "Set project length" on it to type a length).';
  if (whole) return 'How long the project runs, in loops. 3 loops plays everything three times.';
  return 'How long the project runs, in seconds. It is not a whole number of loops (an older project, or a Media Timeline sets it), so it is shown in seconds; type a number of seconds to change it.';
}
