import { pivotedPos } from '../gen-3d';
import { spunRotation } from '../gen-common';
import type { ParsedModel } from '../gen-model';
import type { Placement } from './frames';

/** Where the character stands in the scene: exactly what its picture and its Solid use (see the `solid` part of the 3D Character node). */
export function characterPlacement(base: Parameters<typeof spunRotation>[0] & Parameters<typeof pivotedPos>[0], objectScale: number, model: ParsedModel): Placement {
  const R = spunRotation(base, 0);
  const { min, max } = model.bounds;
  const radius = 0.5 * Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1;
  return {
    pos: pivotedPos(base, R) as [number, number, number],
    R: [...R],
    scale: Math.max(0.001, (0.95 / radius) * objectScale),
    centre: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
  };
}
