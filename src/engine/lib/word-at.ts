/** A fractional word (line) number as the whole word, wrapping round, and the share of the way to the next. Pure. */
export function wordAt(index: number, count: number): { word: number; next: number; f: number } {
  const x = Number.isFinite(index) ? index : 0;
  const whole = Math.floor(x + 1e-6);
  const word = ((whole % count) + count) % count;
  return { word, next: (word + 1) % count, f: Math.max(0, x - whole) };
}
