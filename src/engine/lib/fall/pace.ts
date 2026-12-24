/**
 * How fast a page falls by itself at each point of a section: slow around the rest point (where the picture is sharp), a little
 * quicker on the way out. The live page and the editor's preview of Page Input follow the same curve. Pure.
 */
export interface Rest {
  /** Progress 0..1 at which the fall hangs. */
  restAt: number;
  /** 0 = even speed, 1 = nearly standing there. */
  rest: number;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export const wrap = (v: number, n: number): number => ((v % n) + n) % n;

/** Speed at progress `ph`, as a part of the Auto fall speed. */
export function fallFactor(ph: number, r: Rest): number {
  const rest = clamp(r.rest, 0, 0.95);
  const out = smooth(r.restAt + 0.1, r.restAt + 0.28, ph);
  const hang = smooth(r.restAt - 0.1, r.restAt - 0.02, ph) * (1 - out);
  return 1 - rest * hang + rest * 0.5 * out;
}

/** True where the fall counts as hanging at the rest point. */
export const atRest = (ph: number, r: Rest): boolean => ph > r.restAt - 0.05 && ph < r.restAt + 0.16;

const STEPS = 200;

/** Share of a section's time spent before progress `ph` (0..1 to 0..1), and back. */
export function timing(r: Rest): { timeAt(ph: number): number; progressAt(t: number): number } {
  const table = new Float64Array(STEPS + 1);
  for (let i = 0; i < STEPS; i++) table[i + 1] = table[i] + 1 / fallFactor((i + 0.5) / STEPS, r);
  const total = table[STEPS];
  return {
    timeAt(ph) {
      const x = clamp(ph, 0, 1) * STEPS;
      const i = Math.min(STEPS - 1, Math.floor(x));
      return (table[i] + (table[i + 1] - table[i]) * (x - i)) / total;
    },
    progressAt(t) {
      const want = clamp(t, 0, 1) * total;
      let lo = 0;
      let hi = STEPS;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (table[mid] <= want) lo = mid;
        else hi = mid;
      }
      return (lo + (want - table[lo]) / (table[hi] - table[lo])) / STEPS;
    },
  };
}
