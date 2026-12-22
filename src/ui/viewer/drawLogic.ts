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
import { makeEllipse, makeLine, makeRect, simplify, transform, type Item, type Matrix, type RGBA } from '../../engine/lib/drawing/model';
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
