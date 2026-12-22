/**
 * Drawing on the picture, the parts without React (DrawTools.tsx): when it is on, where the drawing's frame is on the viewed
 * picture, and what a stroke or a shape becomes.
 *
 * "Frame" = the Draw node's own picture, in its pixels (fw x fh). Strokes are collected there and turned into drawing units with
 * the inverse of the node's Position / Size / Rotation (lib/drawing/model.ts).
 */
import type { Registry } from '../../engine/define';
import { PATH_SEP } from '../../engine/group';
import { wiresInto } from '../../engine/graph';
import { readRows } from '../../engine/lib/layer-rows';
import { STACK_ID } from '../../engine/lib/stack-layers';
import type { GraphDoc } from '../../engine/types';
import { bounds, makeEllipse, makeLine, makeRect, MAX_ITEMS, MAX_POINTS, readItems, sampleItems, simplify, transform, type Box, type Item, type Matrix, type RGBA } from '../../engine/lib/drawing/model';
import { flatten, type Line } from '../../engine/lib/drawing/outline';
import { rowHolds } from '../layers-panel/model';

export const DRAW_TYPE = 'draw';
export type DrawTool = 'pen' | 'eraser' | 'line' | 'rect' | 'ellipse' | 'move';

export interface DrawTarget {
  /** The Draw node on the shown level, and the id the viewer knows it by. */
  id: string;
  fullId: string;
  /** The viewer shows the drawing: itself, a Stack with it in a row, or an Output fed by one of those. */
  on: boolean;
  /** The Stack it is seen through, when it is one. */
  stack?: string;
}

export function drawTarget(g: GraphDoc, registry: Registry, path: readonly string[], selection: readonly string[], viewed: string | null): DrawTarget | null {
  const node = selection.length === 1 ? g.nodes.find((n) => n.id === selection[0]) : undefined;
  if (!node || node.type !== DRAW_TYPE || node.bypass) return null;
  const full = (id: string) => [...path, id].join(PATH_SEP);
  const base = { id: node.id, fullId: full(node.id) };
  let seen = g.nodes.find((n) => full(n.id) === viewed);
  if (seen?.type === 'image-out') {
    const from = wiresInto(g, seen.id, 'image')[0]?.from.node;
    seen = g.nodes.find((n) => n.id === from);
  }
  if (seen?.id === node.id) return { ...base, on: true };
  if (seen?.type === STACK_ID && readRows(g, registry, seen.id).some((r) => rowHolds(r, node.id) && !r.settings.hidden)) return { ...base, on: true, stack: seen.id };
  return { ...base, on: false };
}

/** The part of the viewed picture (iw x ih) a layer of another shape covers, as fractions of it (Stack Layers' "Top size"). */
export function layerFrame(fit: unknown, fw: number, fh: number, iw: number, ih: number): { x: number; y: number; w: number; h: number } {
  if (fit === 'stretch') return { x: 0, y: 0, w: 1, h: 1 };
  const k = fit === 'cover' ? Math.max(iw / fw, ih / fh) : Math.min(iw / fw, ih / fh);
  const w = (fw * k) / iw;
  const h = (fh * k) / ih;
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Drawing units -> frame pixels: the same as draw.node.ts. */
export function drawMatrix(p: Record<string, unknown>, fw: number, fh: number): Matrix {
  const k = Math.min(fw, fh) * num(p.scale, 1);
  const a = (-num(p.rotation, 0) * Math.PI) / 180;
  return [Math.cos(a) * k, Math.sin(a) * k, -Math.sin(a) * k, Math.cos(a) * k, num(p.x, 0.5) * fw, num(p.y, 0.5) * fh];
}

/** Null when there is no way back (Size 0). */
export function invert([a, b, c, d, e, f]: Matrix): Matrix | null {
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-9) return null;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

export interface Point {
  x: number;
  y: number;
  /** Pen pressure; absent for a mouse or finger. */
  w?: number;
}

/** Shift: a line in steps of 45 degrees, a square, a circle. */
export function constrain(tool: DrawTool, a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (tool === 'line') {
    const step = Math.PI / 4;
    const ang = Math.round(Math.atan2(dy, dx) / step) * step;
    const len = Math.hypot(dx, dy);
    return { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
  }
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: a.x + (dx < 0 ? -side : side), y: a.y + (dy < 0 ? -side : side) };
}

export interface Brush {
  tool: DrawTool;
  color: RGBA;
  /** Line width in frame pixels. */
  width: number;
  fill: boolean;
  smooth: boolean;
}

/** What a gesture draws, in frame pixels (also what the preview shows). `min` = the smallest shape that counts, frame px. */
export function gestureItem(points: Point[], brush: Brush, id: string, shift = false, min = 2): Item | null {
  const { tool, color, width, fill } = brush;
  const a = points[0];
  if (!a || tool === 'move') return null;
  if (tool === 'pen' || tool === 'eraser') {
    const sub = { p: points.flatMap((q) => [q.x, q.y]), ...(a.w !== undefined ? { w: points.map((q) => q.w ?? 1) } : {}) };
    const smooth = brush.smooth ? { smooth: true as const } : {};
    if (tool === 'eraser') return { id, subs: [sub], ...smooth, width, erase: true };
    return { id, subs: [fill && points.length > 2 ? { ...sub, closed: true as const } : sub], ...smooth, stroke: color, width, ...(fill && points.length > 2 ? { fill: color } : {}) };
  }
  let b = points[points.length - 1];
  if (shift) b = constrain(tool, a, b);
  if (Math.hypot(b.x - a.x, b.y - a.y) < min) return null;
  const box = { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
  if (tool === 'line') return makeLine(box, { id, stroke: color, width });
  const style = fill ? { id, fill: color } : { id, stroke: color, width };
  return (tool === 'rect' ? makeRect : makeEllipse)(box, style);
}

/** The frame-pixel item as it is stored: fewer points (freehand), in drawing units; its width follows, divided by the node's Size. */
export function storedItem(item: Item, brush: Brush, toDrawing: Matrix, tolerance: number): Item {
  const free = brush.tool === 'pen' || brush.tool === 'eraser';
  return transform([free ? { ...item, subs: item.subs.map((s) => simplify(s, tolerance)) } : item], toDrawing)[0];
}

/** Which pointers draw: once a pen has been seen a finger only moves the picture (a resting palm draws nothing). */
export const draws = (pointerType: string, penSeen: boolean): boolean => pointerType !== 'touch' || !penSeen;

/* ---- picking single strokes (the Move tool) ---- */

const read = new WeakMap<object, Item[]>();
let sample: Item[] | undefined;
/** What the node's `items` setting holds, as items (null = the sample). Kept per list, so an item stays the same object between reads. */
export function readDrawing(raw: unknown): Item[] {
  if (raw === null || raw === undefined) return (sample ??= sampleItems());
  let items = read.get(raw as object);
  if (!items) read.set(raw as object, (items = readItems(raw)));
  return items;
}

/** Curves are cut into pieces at this many steps per drawing unit (flatten works to a fifth of a step). */
const FINE = 2000;
const shaped = new WeakMap<Item, { box: Box; lines?: Line[] }>();

/** Is (x, y) on this item? `tol`: how far from a line still counts. All in drawing units. */
function onItem(item: Item, x: number, y: number, tol: number): boolean {
  let s = shaped.get(item);
  if (!s) {
    const b = bounds([item])!;
    // (a smooth curve can swing a little past its points)
    const pad = item.smooth ? 0.1 * Math.max(b.x1 - b.x0, b.y1 - b.y0) : 0;
    shaped.set(item, (s = { box: { x0: b.x0 - pad, y0: b.y0 - pad, x1: b.x1 + pad, y1: b.y1 + pad } }));
  }
  const { box } = s;
  if (x < box.x0 - tol || x > box.x1 + tol || y < box.y0 - tol || y > box.y1 + tol) return false;
  const half = (item.width ?? 0) / 2;
  s.lines ??= item.subs.map((sub) => flatten(sub, !!item.smooth, [FINE, 0, 0, FINE, 0, 0], half * FINE));
  const px = x * FINE;
  const py = y * FINE;
  let winding = 0;
  let crossings = 0;
  for (const { p, r, closed } of s.lines) {
    const n = r.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = p[i * 2];
      const ay = p[i * 2 + 1];
      const dx = p[j * 2] - ax;
      const dy = p[j * 2 + 1] - ay;
      // the fill closes every part of it; the line only closes a closed one
      if (item.fill && ay > py !== p[j * 2 + 1] > py && px < ax + ((py - ay) / dy) * dx) {
        crossings++;
        winding += dy > 0 ? 1 : -1;
      }
      if (!item.stroke || (i === n - 1 && !closed && n > 1)) continue;
      const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
      if (Math.hypot(px - ax - dx * t, py - ay - dy * t) <= Math.max(r[i] + (r[j] - r[i]) * t, tol * FINE)) return true;
    }
  }
  return !!item.fill && (item.rule === 'evenodd' ? crossings % 2 === 1 : winding !== 0);
}

/** The topmost stroke or shape at (x, y), in drawing units; erasers cannot be picked. */
export function hitItem(items: readonly Item[], x: number, y: number, tol: number): string | null {
  for (let i = items.length - 1; i >= 0; i--) if (!items[i].erase && onItem(items[i], x, y, tol)) return items[i].id;
  return null;
}

/** `a` after `b`. */
export const compose = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

/** Size by `k` and turn `deg` clockwise about (cx, cy), then move by (dx, dy). */
export function around(cx: number, cy: number, k: number, deg: number, dx = 0, dy = 0): Matrix {
  const a = (deg * Math.PI) / 180;
  const cos = Math.cos(a) * k;
  const sin = Math.sin(a) * k;
  return [cos, sin, -sin, cos, cx + dx - cos * cx + sin * cy, cy + dy - sin * cx - cos * cy];
}

/** The picked ones changed by `m` (drawing units, widths follow); every other item is the same object. */
export const transformPicked = (items: readonly Item[], ids: ReadonlySet<string>, m: Matrix): Item[] => items.map((i) => (ids.has(i.id) ? transform([i], m)[0] : i));

export interface Restyle {
  color?: RGBA;
  /** Line width in drawing units. */
  width?: number;
  fill?: boolean;
}

/**
 * Colour, width and Fill on the picked ones. A new colour goes on the line; the inside follows only when it had the line's colour
 * (or there is no line), so a two-colour shape stays two-colour. `pen` is used when a shape gets a line it did not have.
 */
export function restyle(items: readonly Item[], ids: ReadonlySet<string>, how: Restyle, pen: { color: RGBA; width: number }): Item[] {
  return items.map((item) => {
    if (!ids.has(item.id) || item.erase) return item;
    const next: Item = { ...item };
    const { color, width, fill } = how;
    if (color) {
      if (next.fill && (!next.stroke || next.fill.join() === next.stroke.join())) next.fill = color;
      if (next.stroke) next.stroke = color;
    }
    if (width !== undefined && next.stroke) next.width = width;
    if (fill === true && !next.fill) {
      next.fill = next.stroke ?? pen.color;
      next.subs = next.subs.map((s) => (s.p.length > 4 ? { ...s, closed: true as const } : s));
    } else if (fill === false && next.fill) {
      if (!next.stroke) Object.assign(next, { stroke: next.fill, width: pen.width });
      delete next.fill;
    }
    return next;
  });
}

/** The picked ones drawn last (on top) or first, keeping their order among themselves. */
export function reorder(items: readonly Item[], ids: ReadonlySet<string>, to: 'front' | 'back'): Item[] {
  const a = items.filter((i) => ids.has(i.id));
  const b = items.filter((i) => !ids.has(i.id));
  return to === 'front' ? [...b, ...a] : [...a, ...b];
}

/** Copies of the picked ones, on top and a little down and right; null when the drawing has no room for them. */
export function duplicate(items: readonly Item[], ids: ReadonlySet<string>, by: number, newId: (i: number) => string): { items: Item[]; ids: string[] } | null {
  const points = (list: readonly Item[]) => list.reduce((n, i) => n + i.subs.reduce((m, s) => m + s.p.length / 2, 0), 0);
  const chosen = items.filter((i) => ids.has(i.id));
  if (items.length + chosen.length > MAX_ITEMS || points(items) + points(chosen) > MAX_POINTS) return null;
  const copies = transform(chosen, [1, 0, 0, 1, by, by]).map((item, i) => ({ ...item, id: newId(i) }));
  return { items: [...items, ...copies], ids: copies.map((c) => c.id) };
}
