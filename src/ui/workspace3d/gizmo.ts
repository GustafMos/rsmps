/**
 * 3D workspace handles, the maths for one drag. Each function takes where the object was when the drag began and where the pointer
 * is now, and returns the params to write (or null for "no change"). Pure, so the param edits are tested without a screen.
 */
import { pivotChangePatch, pivotToWorldPoint } from '../../engine/lib/gen-3d';
import { rotationZYX } from '../../engine/lib/gen-common';
import type { ArrowGeom } from '../viewer/GizmoShapes';
import type { AnyNodeDef } from '../../engine/types';
import { OBJECT_KEYS } from '../lib/xform3d';
import { axisLook, clampTo, dragDepth, FORESHORTENED, dragMove, dragScale, roundTo, turnRoll, turnTrackball, type Euler, type Lens, type V3 } from '../viewer/gizmoMath';
import { AXIS_INDEX, AXIS_VEC, moveAlongAxis, radToDeg, turnOneAxis, turnSign, type Axis } from '../viewer/xformKeys';

export type Tool = 'move' | 'turn' | 'size' | 'pivot';
export type { Axis };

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

/**
 * Scale along ONE of the object's own axes: the same "farther from the middle = larger" drag as Size, but only that Scale X / Y / Z value is
 * written and Size stays as it is.
 */
export const stretchPatch = (def: AnyNodeDef, axis: Axis, v0: number, d0: number, d1: number): Record<string, number> => {
  const k = OBJECT_KEYS.stretch[AXIS_INDEX[axis]];
  return { [k]: roundTo(dragScale(v0, d0, d1, ...rangeOf(def, k)), 3) };
};

/** The object's OWN X / Y / Z (turned with it) as they look on screen: where the per-axis Scale handles point. */
export function scaleAxes(lens: Lens, pos: V3, rot: Euler, frameW: number, frameH: number): ArrowGeom[] {
  const R = rotationZYX(rot[0], rot[1], rot[2]);
  return (['x', 'y', 'z'] as const).map((axis, i) => {
    const look = axisLook(lens, pos, [R[i], R[3 + i], R[6 + i]], frameW, frameH);
    return { axis, dir: look.dir, frac: look.frac, usable: look.frac >= FORESHORTENED };
  });
}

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

/* ---------------- axis lock: only one of X / Y / Z changes ---------------- */

/** Slide along one axis only: the pointer's movement is measured along the axis as it looks on screen. Only that one Move value is written. */
export function axisMoveDrag(def: AnyNodeDef, lens: Lens, p0: V3, axis: Axis, dxPx: number, dyPx: number, frameW: number, frameH: number): Record<string, number> {
  const i = AXIS_INDEX[axis];
  const k = OBJECT_KEYS.pos[i];
  return { [k]: posPatch(def, p0.map((v, j) => (j === i ? v + moveAlongAxis(lens, p0, axis, dxPx, dyPx, frameW, frameH) : v)) as V3)[k] };
}
/** Push / pull along one axis (the depth handle or Alt + wheel while an axis is locked): `factor` > 1 = further along the axis. */
export function axisDepth(def: AnyNodeDef, p0: V3, axis: Axis, factor: number): Record<string, number> {
  const i = AXIS_INDEX[axis];
  const k = OBJECT_KEYS.pos[i];
  return { [k]: posPatch(def, p0.map((v, j) => (j === i ? v + Math.log(Math.max(1e-3, factor)) * 2 : v)) as V3)[k] };
}
/** Turn about one axis only: `rad` is the way round a ring drag has gone. Only that one Turn value is written. */
export function axisTurnDrag(def: AnyNodeDef, lens: Lens, rot0: Euler, axis: Axis, rad: number): Record<string, number> {
  const k = OBJECT_KEYS.rot[AXIS_INDEX[axis]];
  return { [k]: rotPatch(def, turnOneAxis(rot0, axis, radToDeg(rad) * turnSign(lens, axis)))[k] };
}
/** A ring drag: `rad` is the way round the ring (about the axis that value really turns the object about, see gimbalNormals). Only that one Rotate value is written. */
export function ringTurnDrag(def: AnyNodeDef, rot0: Euler, axis: Axis, rad: number): Record<string, number> {
  const k = OBJECT_KEYS.rot[AXIS_INDEX[axis]];
  return { [k]: rotPatch(def, turnOneAxis(rot0, axis, radToDeg(rad)))[k] };
}
export { AXIS_VEC };

/* ---------------- pivot: the point Rotate and Scale work around (the 3D Object's own Pivot settings) ---------------- */

const round3 = (patch: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, roundTo(v, 3)]));
/** Drag the pivot to where the pointer is: the object stays exactly where it is (Pivot and Move change together). */
export function pivotDrag(params: Record<string, unknown>, lens: Lens, p0: V3, grab: { x: number; y: number }, now: { x: number; y: number }): Record<string, number> | null {
  const w = dragMove(lens, p0, grab, now);
  return w ? round3(pivotToWorldPoint(params, w)) : null;
}
/** "Middle" / "Bottom": put the pivot at a point of the object (its own units, from its middle). The object does not move. */
export const pivotAt = (params: Record<string, unknown>, point: V3): Record<string, number> => round3(pivotChangePatch(params, point));
export const pivotIsMiddle = (params: Record<string, unknown>): boolean => ['pivotX', 'pivotY', 'pivotZ'].every((k) => !Number(params[k]));
