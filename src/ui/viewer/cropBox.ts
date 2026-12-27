/**
 * The maths behind the crop frame on the picture (CropHandles.tsx). No React, no DOM.
 *
 * Everything is in pixels of the Crop node's INPUT picture ("image px") unless a name says otherwise. The frame writes the node's own
 * settings in the mode it is in: Rectangle (`position` + `size`, 0..1 of the input, snapped to the setting's step) or Trim edges
 * (`left` / `right` / `top` / `bottom`, whole pixels). The result is never smaller than one pixel and never leaves the picture.
 */
import { fitShape, shapeRatio } from '../../engine/lib/crop-shape';
import type { Dims, Params, Patch, Ranges, V2 } from './box2d';

export type CropHandle = 'tl' | 'tr' | 'bl' | 'br' | 'l' | 'r' | 't' | 'b' | 'move';
export const CROP_CORNERS: readonly CropHandle[] = ['tl', 'tr', 'br', 'bl'];
export const CROP_SIDES: readonly CropHandle[] = ['l', 'r', 't', 'b'];

/** The step of the Rectangle settings (the same number as `position` / `size` have in crop.node.ts; a test keeps them equal). */
export const CROP_STEP = 0.005;

/** A rectangle in image px. */
export interface PxRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r4 = (v: number) => Number(v.toFixed(4));
const snap = (v: number) => Number((Math.round(v / CROP_STEP) * CROP_STEP).toFixed(4));
const num = (p: Params, k: string, d: number): number => (typeof p[k] === 'number' && Number.isFinite(p[k] as number) ? (p[k] as number) : d);
const vec = (p: Params, k: string, d: [number, number]): [number, number] => {
  const v = p[k];
  return Array.isArray(v) && Number.isFinite(Number(v[0])) && Number.isFinite(Number(v[1])) ? [Number(v[0]), Number(v[1])] : d;
};
export const isMargins = (p: Params): boolean => p.mode === 'margins';
/** Width / height the frame is held at (the Shape setting), or null when it is free. */
export const lockedRatio = (p: Params): number | null => (isMargins(p) ? null : shapeRatio(p.shape));
const r6 = (v: number) => Number(v.toFixed(6));
/** Position and Size that describe exactly this rectangle. */
const boxPatch = (x0: number, y0: number, w: number, h: number, d: Dims): Patch => ({ position: [r6(x0 / d.w), r6(y0 / d.h)], size: [r6(w / d.w), r6(h / d.h)] });

/** The rectangle the Crop node keeps, from its settings, worked out exactly as the node does it (whole pixels, at least 1 px, inside the picture). */
export function cropRectOf(p: Params, d: Dims): PxRect {
  let x0: number;
  let y0: number;
  let x1: number;
  let y1: number;
  if (!isMargins(p)) {
    const pos = vec(p, 'position', [0, 0]);
    const size = vec(p, 'size', [1, 1]);
    x0 = Math.round(pos[0] * d.w);
    y0 = Math.round(pos[1] * d.h);
    x1 = Math.round((pos[0] + size[0]) * d.w);
    y1 = Math.round((pos[1] + size[1]) * d.h);
  } else {
    x0 = Math.round(num(p, 'left', 0));
    y0 = Math.round(num(p, 'top', 0));
    x1 = d.w - Math.round(num(p, 'right', 0));
    y1 = d.h - Math.round(num(p, 'bottom', 0));
  }
  x0 = Math.min(Math.max(0, x0), d.w - 1);
  y0 = Math.min(Math.max(0, y0), d.h - 1);
  x1 = Math.min(Math.max(x0 + 1, x1), d.w);
  y1 = Math.min(Math.max(y0 + 1, y1), d.h);
  const ratio = lockedRatio(p);
  return ratio ? fitShape({ x0, y0, x1, y1 }, ratio) : { x0, y0, x1, y1 };
}

/** The size of the cropped result, px. */
export function cropSizeOf(p: Params, d: Dims): Dims {
  const r = cropRectOf(p, d);
  return { w: r.x1 - r.x0, h: r.y1 - r.y0 };
}

/** Is nothing cut away? (the Reset button is greyed then) */
export function isFullCrop(p: Params, d: Dims): boolean {
  const r = cropRectOf(p, d);
  return r.x0 === 0 && r.y0 === 0 && r.x1 === d.w && r.y1 === d.h;
}

/** Reset: the settings that show the whole picture, in the mode the node is in. */
export function resetPatch(p: Params): Patch {
  return isMargins(p) ? { left: 0, right: 0, top: 0, bottom: 0 } : { position: [0, 0], size: [1, 1] };
}

/** The settings each handle writes, for greying a handle a wire drives. */
export function cropCaps(p: Params, h: CropHandle): string[] {
  if (isMargins(p)) {
    const e = h === 'move' ? ['left', 'right', 'top', 'bottom'] : [h.includes('l') ? 'left' : '', h.includes('r') ? 'right' : '', h.includes('t') ? 'top' : '', h.includes('b') ? 'bottom' : ''];
    return e.filter(Boolean);
  }
  if (lockedRatio(p)) return ['position', 'size'];
  if (h === 'move') return ['position'];
  return h === 'br' || h === 'r' || h === 'b' ? ['size'] : ['position', 'size'];
}

/** The point of the frame a handle sits on, image px. */
export function cropHandleAt(r: PxRect, h: CropHandle): V2 {
  const mx = (r.x0 + r.x1) / 2;
  const my = (r.y0 + r.y1) / 2;
  const x = h.includes('l') ? r.x0 : h.includes('r') ? r.x1 : mx;
  const y = h.includes('t') ? r.y0 : h.includes('b') ? r.y1 : my;
  return { x, y };
}

/** The resize cursor for a handle. */
export const cropCursor = (h: CropHandle): string => (h === 'move' ? 'move' : h === 'l' || h === 'r' ? 'ew-resize' : h === 't' || h === 'b' ? 'ns-resize' : h === 'tl' || h === 'br' ? 'nwse-resize' : 'nesw-resize');

/**
 * Drag an edge or corner: the settings after handle `h` was dragged to the image point `mouse`. The opposite edges stay where they are.
 * (`move` is `cropMovePatch`.) Only the settings that change are in the patch: a bottom-right corner only changes Size.
 */
export function cropPatch(start: Params, h: Exclude<CropHandle, 'move'>, mouse: V2, d: Dims, r: Ranges = {}): Patch {
  const L = h.includes('l');
  const R = h.includes('r');
  const T = h.includes('t');
  const B = h.includes('b');
  if (isMargins(start)) {
    const left = Math.round(num(start, 'left', 0));
    const right = Math.round(num(start, 'right', 0));
    const top = Math.round(num(start, 'top', 0));
    const bottom = Math.round(num(start, 'bottom', 0));
    const cap = (k: string, v: number, hi: number) => clamp(Math.round(v), Math.max(0, r[k]?.min ?? 0), Math.min(Math.max(0, hi), r[k]?.max ?? Infinity));
    const out: Patch = {};
    if (L) out.left = cap('left', mouse.x, d.w - 1 - right);
    if (R) out.right = cap('right', d.w - mouse.x, d.w - 1 - left);
    if (T) out.top = cap('top', mouse.y, d.h - 1 - bottom);
    if (B) out.bottom = cap('bottom', d.h - mouse.y, d.h - 1 - top);
    return out;
  }
  const ratio = lockedRatio(start);
  if (ratio) {
    // the opposite corner stays; the frame follows whichever direction the pointer went further, and stops at the picture's edge
    const c = cropRectOf(start, d);
    const ax = L ? c.x1 : c.x0;
    const ay = T ? c.y1 : c.y0;
    const want = Math.max(L ? ax - mouse.x : mouse.x - ax, (T ? ay - mouse.y : mouse.y - ay) * ratio);
    const w = clamp(want, 2, Math.min(L ? ax : d.w - ax, (T ? ay : d.h - ay) * ratio));
    const tall = w / ratio;
    return boxPatch(L ? ax - w : ax, T ? ay - tall : ay, w, tall, d);
  }
  const pos = vec(start, 'position', [0, 0]);
  const size = vec(start, 'size', [1, 1]);
  const minW = 1 / d.w;
  const minH = 1 / d.h;
  let x0 = pos[0];
  let y0 = pos[1];
  let x1 = pos[0] + size[0];
  let y1 = pos[1] + size[1];
  if (L) x0 = clamp(snap(mouse.x / d.w), 0, x1 - minW);
  if (R) x1 = clamp(snap(mouse.x / d.w), x0 + minW, 1);
  if (T) y0 = clamp(snap(mouse.y / d.h), 0, y1 - minH);
  if (B) y1 = clamp(snap(mouse.y / d.h), y0 + minH, 1);
  const out: Patch = {};
  if (L || T) out.position = [L ? r4(x0) : pos[0], T ? r4(y0) : pos[1]];
  out.size = [L || R ? r4(x1 - x0) : size[0], T || B ? r4(y1 - y0) : size[1]];
  return out;
}

/** Slide the whole frame by `delta` image px, keeping its size and staying inside the picture. Only Position (or the four Trims) changes. */
export function cropMovePatch(start: Params, delta: V2, d: Dims): Patch {
  if (isMargins(start)) {
    const left = Math.round(num(start, 'left', 0));
    const right = Math.round(num(start, 'right', 0));
    const top = Math.round(num(start, 'top', 0));
    const bottom = Math.round(num(start, 'bottom', 0));
    const dx = clamp(Math.round(delta.x), -left, right);
    const dy = clamp(Math.round(delta.y), -top, bottom);
    return { left: left + dx, right: right - dx, top: top + dy, bottom: bottom - dy };
  }
  if (lockedRatio(start)) {
    const c = cropRectOf(start, d);
    const w = c.x1 - c.x0;
    const h = c.y1 - c.y0;
    return boxPatch(clamp(Math.round(c.x0 + delta.x), 0, d.w - w), clamp(Math.round(c.y0 + delta.y), 0, d.h - h), w, h, d);
  }
  const pos = vec(start, 'position', [0, 0]);
  const size = vec(start, 'size', [1, 1]);
  return { position: [r4(clamp(snap(pos[0] + delta.x / d.w), 0, Math.max(0, 1 - size[0]))), r4(clamp(snap(pos[1] + delta.y / d.h), 0, Math.max(0, 1 - size[1])))] };
}
