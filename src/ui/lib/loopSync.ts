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
