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

/** About half of the column's width stays free beside the card (and half of its height below it). */
export const DEFAULT_FLOAT_VIEWER: FloatViewerPref = { w: 0.48, h: 0.5 };
/** A centre column narrower than this gets the card across the whole top instead of in the corner. */
export const NARROW_COLUMN = 560;
export const NARROW_FLOAT_VIEWER: FloatViewerPref = { w: 1, h: 0.42 };
/** The card's default fractions for a column this wide (a stored pref of the user wins over this, see App). */
export const defaultFloatViewer = (colW: number): FloatViewerPref => (colW < NARROW_COLUMN ? NARROW_FLOAT_VIEWER : DEFAULT_FLOAT_VIEWER);
/** Floating cards look: the automatic fit never zooms below this (nodes stay readable); classic keeps its 15% floor. */
export const FIT_MIN_ZOOM = 0.7;
export const FLOAT_VIEWER_MIN = { w: 240, h: 200 };

/** A stored pref made safe: anything that is not two sensible fractions becomes the default. */
export function sanitizeFloatViewer(v: unknown): FloatViewerPref {
  const o = (v ?? {}) as { w?: unknown; h?: unknown };
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0.05 && n <= 1;
  return { w: ok(o.w) ? o.w : DEFAULT_FLOAT_VIEWER.w, h: ok(o.h) ? o.h : DEFAULT_FLOAT_VIEWER.h };
}

/** A stored pref, or undefined when the user never set one (the first beta's default of 0.55 x 0.56 counts as never set). */
export function storedFloatViewer(v: unknown): FloatViewerPref | undefined {
  const o = (v ?? undefined) as { w?: unknown; h?: unknown } | undefined;
  if (!o || typeof o !== 'object') return undefined;
  const p = sanitizeFloatViewer(o);
  if ((o.w === 0.55 && o.h === 0.56) || p.w !== o.w || p.h !== o.h) return undefined;
  return p;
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

/**
 * Where to put the view so `bounds` (world) is framed. The classic look passes no `floor`: the plain fit, centred, down to 15%.
 * The Floating cards look passes `floor` (FIT_MIN_ZOOM, 70%) so node text stays readable, with or without the viewer card:
 * the nodes are framed in the free area, but never below the floor; when they do not fit there at the floor, the graph's
 * top-left is put at the free area's top-left (plus the padding), so the start of the chain stays readable.
 * A card (a `free` area smaller than `whole`) implies the floor.
 */
export function fitView(bounds: Box, free: Box, whole: Box, maxZoom = 1.2, pad = 56, floor?: number): { x: number; y: number; zoom: number } {
  const zoomFor = (r: Box) => Math.min((r.w - pad * 2) / Math.max(1, bounds.w), (r.h - pad * 2) / Math.max(1, bounds.h));
  const clamp = (z: number, lo: number) => Math.min(maxZoom, Math.max(lo, z));
  const carded = free.w < whole.w || free.h < whole.h || free.x > 0 || free.y > 0;
  const lo = floor ?? (carded ? FIT_MIN_ZOOM : undefined);
  const want = zoomFor(free);
  if (lo === undefined || want >= lo) {
    const z = clamp(want, lo ?? 0.15);
    return { zoom: z, x: free.x + (free.w - bounds.w * z) / 2 - bounds.x * z, y: free.y + (free.h - bounds.h * z) / 2 - bounds.y * z };
  }
  return { zoom: lo, x: free.x + pad - bounds.x * lo, y: free.y + pad - bounds.y * lo };
}
