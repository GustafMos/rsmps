/**
 * Loop sync: the plain words for a setting that counts whole repetitions per master loop (`unit: 'cycles'`).
 * Pure functions, no UI. "x2" is the value, "every 2 s" is what it means in time for the project's current Loop.
 */

/** "x2", "x-1", "x0": the value as people say it. Whole numbers show whole; others keep up to 2 decimals. */
export function timesText(value: number): string {
  if (!Number.isFinite(value)) return 'x0';
  const r = Math.abs(value - Math.round(value)) < 1e-9 ? Math.round(value) : Number(value.toFixed(2));
  return `x${r}`;
}

/** A length of time in plain words: "2 s", "0.5 s", "1.33 s", "2 min", "1 min 30 s". */
export function plainSeconds(seconds: number): string {
  if (!Number.isFinite(seconds)) return '0 s';
  const s = Math.abs(seconds);
  if (s >= 120) {
    const m = Math.floor(s / 60);
    const rest = Math.round(s - m * 60);
    return rest ? `${m} min ${rest} s` : `${m} min`;
  }
  const digits = s >= 10 ? 1 : 2;
  return `${Number(s.toFixed(digits))} s`;
}

/**
 * What a speed means in time: "every 2 s" (loop seconds / value), "still" for 0, "every 2 s, backwards" for negative values.
 * `loopSeconds` is the master loop length (project Loop).
 */
export function everyText(value: number, loopSeconds: number): string {
  if (!Number.isFinite(value) || value === 0 || !(loopSeconds > 0)) return 'still';
  const t = `every ${plainSeconds(loopSeconds / Math.abs(value))}`;
  return value < 0 ? `${t}, backwards` : t;
}

/** The number that keeps the speed when the unit changes: per second = per loop / loop length; back = whole, never 0 unless it was 0. */
export function convertRate(value: number, toSecond: boolean, loopSeconds: number, min?: number, max?: number): number {
  const L = loopSeconds > 0 ? loopSeconds : 1;
  let v: number;
  if (toSecond) v = value / L;
  else {
    v = Math.sign(value) * Math.round(Math.abs(value * L));
    if (v === 0 && value !== 0) v = Math.sign(value);
  }
  // per second a positive minimum (one repetition) is lowered, like in the engine
  const low = min === undefined ? undefined : toSecond && min > 0 ? Math.min(min, 0.01) : min;
  if (low !== undefined) v = Math.max(low, v);
  if (max !== undefined) v = Math.min(max, v);
  return v;
}

/** With Loop on, a per second speed only closes when a whole number of repetitions fits the project. */
export function jumpsAtLoop(perSecond: number, projectSeconds: number, loop: boolean): boolean {
  const turns = perSecond * projectSeconds;
  return loop && Math.abs(turns - Math.round(turns)) > 1e-6;
}

export const JUMP_WORDS = 'jumps at the loop point';
