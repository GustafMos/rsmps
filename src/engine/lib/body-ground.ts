/**
 * Where a body pose touches the ground, measured on the mannequin posed by it (the figure the moves are authored for). The kneeling,
 * falling and lying moves use it so that knees, hip, shoulder and head rest ON the floor, and Action Sequence uses it after blending.
 */
import type { BodyPerson } from '../types';
import { mannequin } from './character-mannequin';
import { HIPS_LIFT_REF_HEIGHT, retarget } from './character-retarget';
import { applyPose, newSkeleton, worldMatrices, type Skeleton } from './character-skin';

/** A sloping floor through the spot the person stands on: height = x * side + z * forward (the character's own axes). */
export interface Floor {
  side: number;
  forward: number;
}
const FLAT: Floor = { side: 0, forward: 0 };

let skeleton: Skeleton | null = null;

/** The mannequin's vertices in the pose (stored points, as `toStored` makes them). The array is reused by the next call. */
export function posedMannequin(points: ArrayLike<number>[]): Float32Array {
  const m = mannequin();
  skeleton ??= newSkeleton(m.model);
  const person = { world: points, image: [], visibility: points.map(() => 1), score: 1 } as unknown as BodyPerson;
  retarget(m.model.rig!, m.map, person, { mirror: true }, skeleton.pose);
  applyPose(skeleton);
  return skeleton.posed.positions;
}

/** Where every humanoid bone of the mannequin is in the pose (model metres, floor 0 at rest, hips over x = z = 0, no lift). */
export function posedBones(points: ArrayLike<number>[]): Record<string, [number, number, number]> {
  const m = mannequin();
  posedMannequin(points);
  const world = new Float32Array(m.model.rig!.nodes.length * 16);
  worldMatrices(m.model.rig!, skeleton!.pose, world);
  return Object.fromEntries(Object.entries(m.map).map(([slot, i]) => [slot, [world[i! * 16 + 12], world[i! * 16 + 13], world[i! * 16 + 14]]]));
}

/**
 * The `hipsLift` that puts the lowest point of the body on the floor. `shift` = how far the hips stand from the spot the floor goes
 * through, [x, z] in the character's own axes.
 */
export function groundLift(points: ArrayLike<number>[], floor: Floor = FLAT, shift: readonly number[] = [0, 0]): number {
  const P = posedMannequin(points);
  const { min, max } = mannequin().model.bounds;
  let low = Infinity;
  for (let i = 0; i < P.length; i += 3) low = Math.min(low, P[i + 1] - floor.side * (P[i] + shift[0]) - floor.forward * (P[i + 2] + shift[1]));
  return ((min[1] - low) * HIPS_LIFT_REF_HEIGHT) / (max[1] - min[1]);
}
