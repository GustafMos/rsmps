/** What the horizontal axis of a curve is (CurveParam.axis), and what follows from it for the editor. Pure. */
import type { CurveParam } from '../../engine/types';

export type CurveAxis = NonNullable<CurveParam['axis']>;

/** Does the curve wrap from its last key to its first? A time curve follows the project's loop, the colour wheel always, a value never. */
export const curveLoops = (axis: CurveAxis, projectLoop: boolean): boolean => (axis === 'time' ? projectLoop : axis === 'hue');

/** The colour wheel at sixths, red to red. */
export const HUE_STOPS = ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ff0000'];
const HUE_NAMES = ['Red', 'Yellow', 'Green', 'Cyan', 'Blue', 'Magenta', 'Red'];

/** Vertical grid lines of a value or hue axis (a time axis counts frames instead). */
export function axisTicks(axis: Exclude<CurveAxis, 'time'>): { t: number; label: string }[] {
  if (axis === 'hue') return HUE_NAMES.map((label, i) => ({ t: i / 6, label }));
  return [0, 0.25, 0.5, 0.75, 1].map((t) => ({ t, label: String(t) }));
}

/** Shift-drag on a value or hue axis: steps of 0.05. */
export const snapInput = (t: number, snap: boolean): number => (snap ? Math.round(t * 20) / 20 : t);
