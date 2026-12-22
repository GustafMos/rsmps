/**
 * Pure maths and wording of the Blender-style transform keys (G / M = Move, R = Turn, S = Size, see keyOp.ts and XformGizmo.tsx).
 * No DOM, no store: everything here is unit-tested in xformKeys.test.ts.
 */
import { projectPoint, type Euler, type Lens, type V3 } from './gizmoMath';

export type Axis = 'x' | 'y' | 'z';
export type OpKind = 'move' | 'turn' | 'size';
export const AXES: Axis[] = ['x', 'y', 'z'];
export const AXIS_INDEX: Record<Axis, number> = { x: 0, y: 1, z: 2 };
export const AXIS_VEC: Record<Axis, V3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
export const OP_LABEL: Record<OpKind, string> = { move: 'Move', turn: 'Rotate', size: 'Scale' };
const DEG = Math.PI / 180;

/** The axis button of the tool bar: Any -> X -> Y -> Z -> Any. */
export const cycleLock = (cur: Axis | null): Axis | null => (cur === null ? 'x' : cur === 'x' ? 'y' : cur === 'y' ? 'z' : null);

/** Pressing the key of the axis that is already locked frees it again. */
export const toggleLock = (cur: Axis | null, pressed: Axis): Axis | null => (cur === pressed ? null : pressed);

/**
 * One key press into the typed number. Digits and "." append, "-" flips the sign, Backspace removes the last character.
 * Returns the new text, or null when the key is not a number key.
 */
export function typeKey(buf: string, key: string): string | null {
  if (key === 'Backspace') return buf.slice(0, -1);
  if (key === '-') return buf.startsWith('-') ? buf.slice(1) : '-' + buf;
  if (/^[0-9]$/.test(key)) return buf + key;
  if (key === '.' || key === ',') return buf.includes('.') ? buf : buf + '.';
  return null;
}

/** The number typed so far, or null when nothing is typed (the mouse decides). A lone "-" or "." counts as 0. */
export function parseTyped(buf: string): number | null {
  if (!buf) return null;
  const n = Number(buf);
  return Number.isFinite(n) ? n : 0;
}

/**
 * How far along a world axis the mouse has gone: the axis is projected onto the picture and the mouse movement `(dxPx, dyPx)` (screen
 * pixels, y down) is measured along it. Returns world units. 0 when the axis points straight at the camera (it has no length on screen).
 */
export function moveAlongAxis(lens: Lens, p0: V3, axis: Axis, dxPx: number, dyPx: number, frameW: number, frameH: number): number {
  const step = 0.25;
  const a = AXIS_VEC[axis];
  const c = projectPoint(lens, p0);
  const e = projectPoint(lens, [p0[0] + a[0] * step, p0[1] + a[1] * step, p0[2] + a[2] * step]);
  if (!e.visible || !c.visible) return 0;
  const sx = (e.x - c.x) * frameW;
  const sy = (e.y - c.y) * frameH;
  const len2 = sx * sx + sy * sy;
  if (len2 < 1e-6) return 0;
  return ((dxPx * sx + dyPx * sy) / len2) * step;
}

/** The unit direction an axis has on screen (px, y down) at `p`, or null when it points at the camera. For drawing the lock line. */
export function axisScreenDir(lens: Lens, p: V3, axis: Axis, frameW: number, frameH: number): [number, number] | null {
  const a = AXIS_VEC[axis];
  const c = projectPoint(lens, p);
  const e = projectPoint(lens, [p[0] + a[0] * 0.25, p[1] + a[1] * 0.25, p[2] + a[2] * 0.25]);
  if (!e.visible || !c.visible) return null;
  const sx = (e.x - c.x) * frameW;
  const sy = (e.y - c.y) * frameH;
  const n = Math.hypot(sx, sy);
  return n < 1e-3 ? null : [sx / n, sy / n];
}

/** Which way a turn about `axis` looks on screen: +1 when a counter-clockwise mouse circle turns the object positively, else -1. */
export function turnSign(lens: Pick<Lens, 'fwd'>, axis: Axis, parent?: number[]): 1 | -1 {
  const col = AXIS_INDEX[axis];
  const a: V3 = parent ? [parent[col], parent[3 + col], parent[6 + col]] : AXIS_VEC[axis];
  return a[0] * lens.fwd[0] + a[1] * lens.fwd[1] + a[2] * lens.fwd[2] < -1e-6 ? -1 : 1;
}

/** Add `deg` to one of the three Rotate X / Y / Z values and leave the other two alone. */
export function turnOneAxis(rot0: Euler, axis: Axis, deg: number): Euler {
  const r: Euler = [rot0[0], rot0[1], rot0[2]];
  r[AXIS_INDEX[axis]] = rot0[AXIS_INDEX[axis]] + deg;
  return r;
}

export const radToDeg = (rad: number): number => rad / DEG;

const fmt = (n: number, d = 2): string => {
  const s = Number(n.toFixed(d)).toString();
  return s === '-0' ? '0' : s;
};
export const signed = (n: number, d = 2): string => (n > 0 ? '+' : '') + fmt(n, d);

/** What the running operation shows in the hint chip. */
export interface OpInfo {
  kind: OpKind;
  axis: Axis | null;
  /** What the user typed so far ('' = the mouse decides). */
  typed: string;
  /** The current value in words: "45°", "x1.5", "+0.5". */
  value: string;
  note?: string;
}

/** The text of the hint chip. Plain words, no jargon. */
export function hintText(i: OpInfo, twoD = false, sizeAxes = twoD): string {
  const where = i.axis ? `${i.axis.toUpperCase()} axis` : i.kind === 'turn' ? 'around the view' : i.kind === 'move' ? 'any direction' : null;
  const head = [OP_LABEL[i.kind], where, i.typed ? `${i.typed}` + (i.value ? ` (${i.value})` : '') : i.value].filter(Boolean).join(' · ');
  const keys = i.kind === 'size' && !sizeAxes ? 'type a number · Enter or click: done · Esc: cancel' : 'X Y Z: lock an axis · type a number · Enter or click: done · Esc: cancel';
  return `${head}  —  ${i.note ? i.note + ' · ' : ''}${keys}`;
}

export const wiredNote = (physics: boolean): string => (physics ? 'Driven by Physics: go to the start (time 0) to change where it starts.' : 'This setting is driven by another node. Disconnect the wire in the inspector to set it by hand.');
export const selectNote = (kind: OpKind): string => `Select an object to ${kind === 'move' ? 'move' : kind === 'turn' ? 'turn' : 'resize'} first`;
