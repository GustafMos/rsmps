/**
 * The project clock: ONE place for the maths of "how long is the loop" and "where in it are we". Pure functions on plain numbers
 * (no GPU, no engine state), shared by the engine, the nodes, the player and the UI.
 *
 * Two lengths exist:
 *  - the LOOP (`project.loopLength`, seconds; absent = `duration`): what everything that repeats follows. `phase` is the position in it.
 *  - the PROJECT LENGTH (`project.duration`, seconds): how long the project runs (playback, export). Normally a whole number of loops.
 * With `loopLength` absent the two are the same number, exactly as in files from before the split.
 */

/** The part of ProjectSettings the clock needs. */
export interface ClockSettings {
  fps: number;
  /** Project length in seconds. */
  duration: number;
  /** Master loop length in seconds. Absent = `duration`. */
  loopLength?: number;
  loop: boolean;
}

export interface Clock {
  fps: number;
  /** True when the project is in loop mode. */
  loop: boolean;
  /** Master loop length in seconds (`loopLength`, or `duration` when absent). */
  loopSeconds: number;
  /** Master loop length in frames (at least 1). */
  loopFrames: number;
  /** Project length in frames (at least 1). */
  totalFrames: number;
  /** Project length in seconds. */
  duration: number;
}

/** A usable loop length: a finite number above zero, else undefined. */
export function validLoopLength(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;
}

/** The project length that fits `end` to the master loop: the nearest whole number of loops, at least one. */
export function fittedLength(end: number, loopSeconds: number): number {
  return Math.max(1, Math.round(end / loopSeconds)) * loopSeconds;
}

/** Times of the whole-loop boundaries after 0 and up to `total` (included when it falls on one). Empty for an unusable loop length. */
export function loopMarks(loopSeconds: number, total: number): number[] {
  if (!(loopSeconds > 0) || !(total > 0) || !Number.isFinite(total)) return [];
  const n = Math.min(10000, Math.floor(total / loopSeconds + 1e-6));
  return Array.from({ length: n }, (_, i) => (i + 1) * loopSeconds);
}

/** Project settings -> clock. */
export function clockOf(p: ClockSettings): Clock {
  const loopSeconds = validLoopLength(p.loopLength) ?? p.duration;
  return {
    fps: p.fps,
    loop: p.loop,
    loopSeconds,
    loopFrames: Math.max(1, Math.round(loopSeconds * p.fps)),
    totalFrames: Math.max(1, Math.round(p.duration * p.fps)),
    duration: p.duration,
  };
}

/**
 * Position in the master loop, 0..1. Loop on (or a negative frame): wraps. Loop off: frame / loopFrames, so it runs on past 1 when
 * time runs on past the end (live recording) and nothing jumps back.
 */
export function phaseAt(frame: number, c: Clock): number {
  const n = c.loopFrames;
  return c.loop || frame < 0 ? (((frame % n) + n) % n) / n : frame / n;
}

/** Signed distance from `fromFrame` to `toFrame` in frames, the short way round the LOOP when Loop is on. */
export function frameDistance(fromFrame: number, toFrame: number, c: Clock): number {
  const d = toFrame - fromFrame;
  if (!c.loop) return d;
  const total = c.loopFrames;
  const m = ((d % total) + total) % total;
  return m > total / 2 ? m - total : m;
}

/** Whole loops in the project length (duration / loop length), or null when the length is not a whole number of loops. */
export function wholeLoops(c: Pick<Clock, 'loopSeconds' | 'duration'>): number | null {
  const n = Math.round(c.duration / c.loopSeconds);
  return n >= 1 && Math.abs(n * c.loopSeconds - c.duration) < 1e-6 ? n : null;
}

/** The loop length (seconds) a sound node follows when it "loops with the project": the transport's master loop, else the project length. 0 = unknown. */
export function soundLoopSeconds(t: { duration: number; loopSeconds?: number }): number {
  return t.loopSeconds !== undefined && t.loopSeconds > 0 ? t.loopSeconds : t.duration;
}
