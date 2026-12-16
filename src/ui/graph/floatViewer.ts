/**
 * The floating viewer card (look "Floating cards", desktop): a card lying over the top-left of the node graph.
 * Pure helpers: how big the card is (the pref is a fraction of the centre column) and which part of the graph it leaves free,
 * so "fit view" can frame the nodes where they stay visible.
 */

export interface FloatViewerPref {
  /** Card width and height as fractions of the centre column. */
  w: number;
  h: number;
}
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** About 45% of the column's width stays free beside the card (and 44% of its height below it): room for the nodes at 1280x720. */
export const DEFAULT_FLOAT_VIEWER: FloatViewerPref = { w: 0.55, h: 0.56 };
export const FLOAT_VIEWER_MIN = { w: 240, h: 200 };

/** A stored pref made safe: anything that is not two sensible fractions becomes the default. */
export function sanitizeFloatViewer(v: unknown): FloatViewerPref {
  const o = (v ?? {}) as { w?: unknown; h?: unknown };
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0.05 && n <= 1;
  return { w: ok(o.w) ? o.w : DEFAULT_FLOAT_VIEWER.w, h: ok(o.h) ? o.h : DEFAULT_FLOAT_VIEWER.h };
}

/** The card's size in px for a column of this size: at least 240x200 (when the column is that big), never larger than the column. */
export function floatViewerSize(pref: FloatViewerPref, col: { w: number; h: number }): { w: number; h: number } {
  const fit = (f: number, size: number, min: number) => Math.round(Math.min(size, Math.max(Math.min(min, size), f * size)));
  return { w: fit(pref.w, col.w, FLOAT_VIEWER_MIN.w), h: fit(pref.h, col.h, FLOAT_VIEWER_MIN.h) };
}

/** The fraction pref for a card whose bottom-right corner is dragged to (px, py) from the column's top-left. */
export function floatViewerFromDrag(px: number, py: number, col: { w: number; h: number }): FloatViewerPref {
  const f = (p: number, size: number, min: number) => Math.min(1, Math.max(Math.min(min, size) / Math.max(1, size), p / Math.max(1, size)));
  return { w: f(px, col.w, FLOAT_VIEWER_MIN.w), h: f(py, col.h, FLOAT_VIEWER_MIN.h) };
}

/**
 * The larger free rectangle of a graph of size `graph` with a card covering `card` (both relative to the graph): the strip right of
 * the card or the strip below it, whichever has more area. Without a card (or one that covers nothing) the whole graph.
 */
export function largestFreeRect(graph: { w: number; h: number }, card: Box | null): Box {
  const whole: Box = { x: 0, y: 0, w: graph.w, h: graph.h };
  if (!card || card.w <= 0 || card.h <= 0) return whole;
  const right: Box = { x: Math.min(graph.w, card.x + card.w), y: 0, w: Math.max(0, graph.w - (card.x + card.w)), h: graph.h };
  const below: Box = { x: 0, y: Math.min(graph.h, card.y + card.h), w: graph.w, h: Math.max(0, graph.h - (card.y + card.h)) };
  const best = right.w * right.h >= below.w * below.h ? right : below;
  return best.w * best.h > 0 ? best : whole;
}
