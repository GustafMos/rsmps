/**
 * Projectors side by side: N projectors in a row show one wide picture, each overlapping its neighbours by the same amount.
 * `overlapPct` is the overlap as a percent of ONE projector's width.
 */
export interface ProjectorSlice {
  /** Left edge of the slice, 0..1 of the whole picture. */
  x: number;
  /** Width of the slice, 0..1 of the whole picture. */
  w: number;
}

export const MIN_PROJECTORS = 2;
export const MAX_PROJECTORS = 4;
export const MAX_OVERLAP = 40;

/** The slice of the picture each projector shows, left to right. w = 1 / (n - (n - 1) * o), step = w * (1 - o), o = overlap / 100. */
export function projectorSlices(n: number, overlapPct: number): ProjectorSlice[] {
  const count = Math.min(MAX_PROJECTORS, Math.max(MIN_PROJECTORS, Math.round(Number.isFinite(n) ? n : MIN_PROJECTORS)));
  const o = Math.min(MAX_OVERLAP, Math.max(0, Number.isFinite(overlapPct) ? overlapPct : 0)) / 100;
  const w = 1 / (count - (count - 1) * o);
  const step = w * (1 - o);
  return Array.from({ length: count }, (_, i) => ({ x: i === count - 1 ? 1 - w : i * step, w }));
}
