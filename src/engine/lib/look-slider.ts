/** Look Slider: which two looks show at a number. Pure. */
import { wrapIndex } from './wrap-index';

export interface Seam {
  /** The look on the left (at `f` = 0 the only one) and the one coming in from the right. */
  a: number;
  b: number;
  /** How far the next one has come in, 0..1 (under 1). */
  f: number;
}

export function seamAt(index: number, looks: number): Seam {
  const x = Number.isFinite(index) ? index : 0;
  let k = Math.floor(x);
  let f = x - k;
  if (f > 0.999) {
    k += 1;
    f = 0;
  }
  if (f < 0.001 || looks < 2) f = 0;
  const a = looks > 0 ? wrapIndex(k, looks) : 0;
  return { a, b: looks > 0 ? wrapIndex(k + 1, looks) : 0, f };
}
