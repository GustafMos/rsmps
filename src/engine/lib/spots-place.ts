/** Clickable spots of a picture that was placed in a larger one: `scale` = its size as parts of the frame, `center` where its middle is. */
import type { Spot } from '../types';

export function placedSpots(spots: readonly Spot[], scale: readonly [number, number], center: readonly number[] = [0.5, 0.5]): Spot[] {
  return spots.map((s) => ({ ...s, quad: s.quad.map((v, i) => center[i % 2] + (v - 0.5) * scale[i % 2]) }));
}
