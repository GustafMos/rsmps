/**
 * The tone bands of Shape Dither: pure helpers shared by the node (render, summary) and its inspector panel.
 * A band list is an ordered array; band k covers brightness (upTo of band k-1) .. (upTo of band k), the last one ends at 255.
 */
export type ShapeId = 'empty' | 'circle' | 'square' | 'rounded' | 'octagon' | 'diamond' | 'triangle' | 'star' | 'star4' | 'cross' | 'heart' | 'shapeA' | 'shapeB' | 'shapeC' | 'shapeD';

export const SHAPES: readonly { id: ShapeId; label: string; plural: string }[] = [
  { id: 'empty', label: 'Empty', plural: 'empty' },
  { id: 'circle', label: 'Circle', plural: 'circles' },
  { id: 'square', label: 'Square', plural: 'squares' },
  { id: 'rounded', label: 'Rounded square', plural: 'rounded squares' },
  { id: 'octagon', label: 'Octagon', plural: 'octagons' },
  { id: 'diamond', label: 'Diamond', plural: 'diamonds' },
  { id: 'triangle', label: 'Triangle', plural: 'triangles' },
  { id: 'star', label: 'Star', plural: 'stars' },
  { id: 'star4', label: '4-point star', plural: 'sparkles' },
  { id: 'cross', label: 'Plus', plural: 'plus signs' },
  { id: 'heart', label: 'Heart', plural: 'hearts' },
  { id: 'shapeA', label: 'Shape A', plural: 'shape A' },
  { id: 'shapeB', label: 'Shape B', plural: 'shape B' },
  { id: 'shapeC', label: 'Shape C', plural: 'shape C' },
  { id: 'shapeD', label: 'Shape D', plural: 'shape D' },
];
export const STAMP_IDS = ['shapeA', 'shapeB', 'shapeC', 'shapeD'] as const;
/** 0..3 for Shape A..D, -1 for a built-in shape. */
export const stampIndex = (id: string): number => (STAMP_IDS as readonly string[]).indexOf(id);
export const SHAPE_IDS: readonly string[] = SHAPES.map((s) => s.id);

export interface Band {
  /** Brightness (0..255) where this band ends. */
  upTo: number;
  shape: ShapeId;
  /** Size multiplier in % (100 = as set by Shape size). */
  size: number;
  /** Horizontal stretch in % (100 = not stretched). */
  width: number;
}

export const MIN_BANDS = 2;
export const MAX_BANDS = 8;

export const DEFAULT_BANDS: Band[] = [
  { upTo: 50, shape: 'empty', size: 100, width: 100 },
  { upTo: 101, shape: 'circle', size: 55, width: 100 },
  { upTo: 170, shape: 'circle', size: 100, width: 100 },
  { upTo: 255, shape: 'heart', size: 100, width: 100 },
];

const num = (v: unknown, d: number, lo: number, hi: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** Turns whatever is stored (old file, hand edit, nothing) into 2..8 valid bands whose ends rise and whose last end is 255. */
export function normalizeBands(raw: unknown): Band[] {
  const list = Array.isArray(raw) ? raw.filter((b) => b && typeof b === 'object') : [];
  if (list.length < MIN_BANDS) return DEFAULT_BANDS.map((b) => ({ ...b }));
  const out: Band[] = list.slice(0, MAX_BANDS).map((b: Record<string, unknown>, i, a) => ({
    upTo: Math.round(num(b.upTo, ((i + 1) * 255) / a.length, 0, 255)),
    shape: (SHAPE_IDS.includes(b.shape as string) ? b.shape : 'circle') as ShapeId,
    size: num(b.size, 100, 5, 300),
    width: num(b.width, 100, 10, 300),
  }));
  for (let i = 0; i < out.length - 1; i++) out[i].upTo = Math.min(out[i].upTo, 254);
  for (let i = 1; i < out.length; i++) out[i].upTo = Math.max(out[i].upTo, out[i - 1].upTo);
  out[out.length - 1].upTo = 255;
  return out;
}

/** Brightness where band `i` starts. */
export const bandStart = (bands: readonly Band[], i: number): number => (i === 0 ? 0 : bands[i - 1].upTo);

/** Split band `i` in two halves (the new band after it, with the next shape in the list so the split is visible). Null at the limit. */
export function splitBand(bands: readonly Band[], i: number): Band[] | null {
  if (bands.length >= MAX_BANDS || i < 0 || i >= bands.length) return null;
  const lo = bandStart(bands, i);
  const hi = bands[i].upTo;
  const mid = Math.round((lo + hi) / 2);
  const builtIn = SHAPES.filter((s) => stampIndex(s.id) < 0);
  const next = builtIn[(builtIn.findIndex((s) => s.id === bands[i].shape) + 1) % builtIn.length].id;
  const out = bands.map((b) => ({ ...b }));
  out[i].upTo = mid;
  out.splice(i + 1, 0, { ...bands[i], upTo: hi, shape: next === 'empty' ? 'circle' : next });
  return out;
}

/** Remove band `i`: its neighbour takes over its brightness range. Null at the minimum. */
export function removeBand(bands: readonly Band[], i: number): Band[] | null {
  if (bands.length <= MIN_BANDS || i < 0 || i >= bands.length) return null;
  const out = bands.map((b) => ({ ...b }));
  out.splice(i, 1);
  out[out.length - 1].upTo = 255;
  return out;
}

/** Every band the same height. */
export function evenOut(bands: readonly Band[]): Band[] {
  return bands.map((b, i) => ({ ...b, upTo: i === bands.length - 1 ? 255 : Math.round(((i + 1) * 255) / bands.length) }));
}

/** Turn the order of the shapes around (dark shapes become light ones); the brightness ranges stay where they are. */
export function reverseBands(bands: readonly Band[]): Band[] {
  return bands.map((b, i) => ({ ...bands[bands.length - 1 - i], upTo: b.upTo }));
}

/** Set one band's end (kept between its neighbours). The last band always ends at 255. */
export function setBandEnd(bands: readonly Band[], i: number, v: number): Band[] {
  const out = bands.map((b) => ({ ...b }));
  if (i >= out.length - 1) return out;
  out[i].upTo = Math.round(Math.min(out[i + 1].upTo, Math.max(bandStart(bands, i), v)));
  return out;
}

/** Stamp sockets (0..3) that the bands use, in order. */
export function stampsUsed(bands: readonly Band[]): number[] {
  return [...new Set(bands.map((b) => stampIndex(b.shape)).filter((i) => i >= 0))].sort();
}

/** The first Shape socket (A..D) that is not used by a band and not wired, or -1. `wired` = socket names ('shapeA'..). */
export function nextFreeStamp(bands: readonly Band[], wired: ReadonlySet<string>): number {
  const used = stampsUsed(bands);
  return [0, 1, 2, 3].find((i) => !wired.has(STAMP_IDS[i]) && !used.includes(i)) ?? -1;
}

/** Words for the node's summary line: the shapes used, in order, once each ("circles, hearts"). */
export function shapeWords(bands: readonly Band[]): string {
  const seen: string[] = [];
  for (const b of bands) {
    if (b.shape === 'empty') continue;
    const w = SHAPES.find((s) => s.id === b.shape)!.plural;
    if (!seen.includes(w)) seen.push(w);
  }
  return seen.join(', ') || 'nothing';
}
