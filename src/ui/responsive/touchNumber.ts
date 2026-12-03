/** Decisions for number fields on touch screens (pure; NumberField calls them). */

export type ScrubIntent = 'undecided' | 'scrub' | 'scroll';

/**
 * What a finger that went down on a number field is doing. A mostly horizontal drag scrubs the value; a mostly vertical one is the
 * user scrolling the page (the field leaves it alone). Under `slop` px it is still undecided (it may turn out to be a tap).
 */
export function scrubIntent(dx: number, dy: number, slop = 6): ScrubIntent {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (Math.max(ax, ay) < slop) return 'undecided';
  return ax >= ay * 1.2 ? 'scrub' : 'scroll';
}

export interface StepRange {
  step: number;
  min?: number;
  max?: number;
  integer?: boolean;
}

/** One press of a − / + button: moves by `step` (integers by at least 1), stays inside the range, avoids float dust like 0.30000000000000004. */
export function stepValue(value: number, dir: 1 | -1, r: StepRange): number {
  const step = r.integer ? Math.max(1, Math.round(r.step)) : r.step;
  let v = value + dir * step;
  if (r.integer) v = Math.round(v);
  else {
    const decimals = Math.min(10, Math.max(0, Math.ceil(-Math.log10(step)) + 2));
    v = Number(v.toFixed(decimals));
  }
  if (r.min !== undefined) v = Math.max(r.min, v);
  if (r.max !== undefined) v = Math.min(r.max, v);
  return v;
}

/** True when a − / + pair should be offered: a coarse pointer and a field wide enough to hold it. */
export function wantsSteppers(coarse: boolean, width: number): boolean {
  return coarse && width >= 150;
}

export interface ScrubOpts {
  step: number;
  min?: number;
  max?: number;
  softMax?: number;
  scrubSpan?: number;
  defaultValue?: number;
}

/** The top of the drag range after narrowing a very wide hard range by the default (blur radius 0..400, default 8). */
function dragTop(o: ScrubOpts): number | undefined {
  let top = o.softMax ?? o.max;
  const dv = o.defaultValue;
  if (o.softMax === undefined && top !== undefined && dv !== undefined && dv > 0 && top > dv * 25) top = Math.min(top, Math.max(dv * 16, (o.min ?? 0) + o.step * 400)); // only ever narrows
  return top;
}

/** True when the range is so wide (over 4000 steps, e.g. -1,000,000..1,000,000) that it is not a drag range: no fill bar, value-based scrubbing. */
export function isWideRange(o: ScrubOpts): boolean {
  const top = dragTop(o);
  if (o.min === undefined || top === undefined || !Number.isFinite(o.min) || !Number.isFinite(top) || !(top > o.min)) return false;
  return (top - o.min) / o.step > 4000;
}

/** Units per pixel for scrubbing, computed once from the value at the start of the drag (linear, never accelerating). */
export function scrubRate(v0: number, o: ScrubOpts): number {
  const { step } = o;
  if (o.scrubSpan !== undefined && o.scrubSpan > 0) return Math.max(o.scrubSpan / 400, step / 12);
  const top = dragTop(o);
  if (!isWideRange(o) && o.min !== undefined && top !== undefined && Number.isFinite(o.min) && Number.isFinite(top) && top > o.min) {
    const n = (top - o.min) / step;
    return step / Math.min(12, 400 / n);
  }
  return Math.max(step * 0.5, Math.abs(v0) * 0.005, Math.abs(o.defaultValue ?? 0) * 0.005);
}
