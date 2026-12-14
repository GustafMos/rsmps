/**
 * 3D workspace handles, the maths for one drag. Each function takes where the object was when the drag began and where the pointer
 * is now, and returns the params to write (or null for "no change"). Pure, so the param edits are tested without a screen.
 */
import type { AnyNodeDef } from '../../engine/types';
import { OBJECT_KEYS } from '../lib/xform3d';
import { clampTo, dragDepth, dragMove, dragScale, roundTo, turnRoll, turnTrackball, type Euler, type Lens, type V3 } from '../viewer/gizmoMath';

export type Tool = 'move' | 'turn' | 'size';

export const rangeOf = (def: AnyNodeDef, k: string): [number, number] => {
  const p = (def.params as Record<string, { min?: number; max?: number }>)[k];
  return [p?.min ?? -Infinity, p?.max ?? Infinity];
};

export const posPatch = (def: AnyNodeDef, p: V3): Record<string, number> =>
  Object.fromEntries(OBJECT_KEYS.pos.map((k, i) => [k, roundTo(clampTo(p[i], ...rangeOf(def, k)), 3)]));
export const rotPatch = (def: AnyNodeDef, r: Euler): Record<string, number> =>
  Object.fromEntries(OBJECT_KEYS.rot.map((k, i) => [k, roundTo(clampTo(r[i], ...rangeOf(def, k)), 1)]));
export const sizePatch = (def: AnyNodeDef, size0: number, d0: number, d1: number): Record<string, number> => ({
  [OBJECT_KEYS.scale]: roundTo(dragScale(size0, d0, d1, ...rangeOf(def, OBJECT_KEYS.scale)), 3),
});

/** Free move in the plane of the picture. Frame coordinates (0..1) for the grab point and the pointer. */
export function moveDrag(def: AnyNodeDef, lens: Lens, p0: V3, grab: { x: number; y: number }, now: { x: number; y: number }): Record<string, number> | null {
  const p = dragMove(lens, p0, grab, now);
  return p ? posPatch(def, p) : null;
}
/** Push away / pull closer: `dyPx` is the vertical drag (down = closer). */
export const depthDrag = (def: AnyNodeDef, lens: Lens, p0: V3, dyPx: number): Record<string, number> => posPatch(def, dragDepth(lens, p0, Math.exp(-dyPx / 216)));
/** Turn freely: a drag on the object. */
export const turnDrag = (def: AnyNodeDef, lens: Lens, rot0: Euler, near: Euler, dx: number, dy: number, radiusPx: number): { patch: Record<string, number>; near: Euler } => {
  const next = turnTrackball(lens, rot0, dx, dy, radiusPx, near);
  return { patch: rotPatch(def, next), near: next };
};
/** Roll: a drag round the outer ring (`rad` = the angle gone round so far). */
export const rollDrag = (def: AnyNodeDef, lens: Lens, rot0: Euler, near: Euler, rad: number): { patch: Record<string, number>; near: Euler } => {
  const next = turnRoll(lens, rot0, rad, near);
  return { patch: rotPatch(def, next), near: next };
};
