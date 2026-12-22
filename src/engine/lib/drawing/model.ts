/**
 * Draw node: the drawing as data. Pure (no GPU), shared by the node, the drawing tools and SVG import.
 *
 * Units: the frame's SHORTER side = 1, origin in the middle of the picture, x right, y down. Colours are straight 0..1 RGBA.
 * Items are drawn first to last.
 */
export type RGBA = [number, number, number, number];
/** An affine transform [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f. */
export type Matrix = [number, number, number, number, number, number];

export interface Sub {
  /** x, y, x, y... */
  p: number[];
  /** Pen pressure 0..1, one per point (absent = full). */
  w?: number[];
  closed?: true;
}
export interface Item {
  id: string;
  subs: Sub[];
  /** A curve through the points (centripetal Catmull-Rom); absent = straight lines. */
  smooth?: true;
  stroke?: RGBA;
  /** Stroke width in short-side units. */
  width?: number;
  fill?: RGBA;
  /** Absent = nonzero. */
  rule?: 'evenodd';
  /** Removes what is under it, like an eraser. */
  erase?: true;
}
/** Everything of an item except its shape. */
export type Style = Omit<Item, 'subs' | 'smooth'>;

export const MAX_ITEMS = 5000;
export const MAX_POINTS = 400_000;
const MAX_COORD = 100;
const MAX_WIDTH = 10;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round4 = (v: number) => Math.round(v * 1e4) / 1e4 + 0; // never -0, which a file cannot hold

function readColor(raw: unknown): RGBA | undefined {
  if (!Array.isArray(raw) || raw.length < 3 || !raw.slice(0, 3).every(Number.isFinite)) return undefined;
  return [0, 1, 2, 3].map((i) => (Number.isFinite(raw[i]) ? clamp(raw[i] as number, 0, 1) : 1)) as RGBA;
}

/** What a file holds, cleaned: bad points, items and numbers are dropped, and the item and point caps are applied. */
export function readItems(raw: unknown): Item[] {
  if (!Array.isArray(raw)) return [];
  const out: Item[] = [];
  let left = MAX_POINTS;
  for (const r of raw as Record<string, unknown>[]) {
    if (out.length >= MAX_ITEMS || left <= 0) break;
    if (!r || typeof r !== 'object' || !Array.isArray(r.subs)) continue;
    const subs: Sub[] = [];
    for (const s of r.subs as Record<string, unknown>[]) {
      if (left <= 0) break;
      if (!s || !Array.isArray(s.p)) continue;
      const src = s.p as unknown[];
      const press = Array.isArray(s.w) && s.w.length === Math.floor(src.length / 2) ? (s.w as unknown[]) : null;
      const p: number[] = [];
      const w: number[] = [];
      for (let i = 0; i + 1 < src.length && left > 0; i += 2) {
        const x = src[i];
        const y = src[i + 1];
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        p.push(clamp(x as number, -MAX_COORD, MAX_COORD), clamp(y as number, -MAX_COORD, MAX_COORD));
        if (press) w.push(Number.isFinite(press[i / 2]) ? clamp(press[i / 2] as number, 0, 1) : 1);
        left--;
      }
      if (p.length) subs.push({ p, ...(press ? { w } : {}), ...(s.closed === true ? { closed: true as const } : {}) });
    }
    if (!subs.length) continue;
    const item: Item = { id: typeof r.id === 'string' ? r.id : `i${out.length}`, subs };
    const stroke = readColor(r.stroke);
    const fill = readColor(r.fill);
    if (r.smooth === true) item.smooth = true;
    if (stroke) item.stroke = stroke;
    if (Number.isFinite(r.width)) item.width = clamp(r.width as number, 0, MAX_WIDTH);
    if (fill) item.fill = fill;
    if (r.rule === 'evenodd') item.rule = 'evenodd';
    if (r.erase === true) item.erase = true;
    out.push(item);
  }
  return out;
}

/** The item with its numbers rounded to 4 decimals (what is stored). */
export function roundItem(item: Item): Item {
  return {
    ...item,
    subs: item.subs.map((s) => ({ ...s, p: s.p.map(round4), ...(s.w ? { w: s.w.map(round4) } : {}) })),
    ...(item.stroke ? { stroke: item.stroke.map(round4) as RGBA } : {}),
    ...(item.fill ? { fill: item.fill.map(round4) as RGBA } : {}),
    ...(item.width !== undefined ? { width: round4(item.width) } : {}),
  };
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function makeLine(box: Box, style: Style): Item {
  return roundItem({ ...style, subs: [{ p: [box.x0, box.y0, box.x1, box.y1] }] });
}
export function makeRect({ x0, y0, x1, y1 }: Box, style: Style): Item {
  return roundItem({ ...style, subs: [{ p: [x0, y0, x1, y0, x1, y1, x0, y1], closed: true }] });
}
export function makeEllipse({ x0, y0, x1, y1 }: Box, style: Style): Item {
  const p: number[] = [];
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    p.push((x0 + x1) / 2 + (Math.cos(a) * (x1 - x0)) / 2, (y0 + y1) / 2 + (Math.sin(a) * (y1 - y0)) / 2);
  }
  return roundItem({ ...style, smooth: true, subs: [{ p, closed: true }] });
}

/** Fewer points, same look (Douglas-Peucker). A point stays when it is `tolerance` off the line or its pressure does not fit it. */
export function simplify(sub: Sub, tolerance: number): Sub {
  const { p, w } = sub;
  const n = p.length / 2;
  if (n < 3) return sub;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const todo: [number, number][] = [[0, n - 1]];
  while (todo.length) {
    const [a, b] = todo.pop()!;
    const dx = p[b * 2] - p[a * 2];
    const dy = p[b * 2 + 1] - p[a * 2 + 1];
    const len2 = dx * dx + dy * dy;
    let worst = 1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = p[i * 2] - p[a * 2];
      const py = p[i * 2 + 1] - p[a * 2 + 1];
      const t = len2 > 0 ? clamp((px * dx + py * dy) / len2, 0, 1) : 0;
      let err = Math.hypot(px - dx * t, py - dy * t) / Math.max(tolerance, 1e-9);
      if (w) err = Math.max(err, Math.abs(w[i] - w[a] - (w[b] - w[a]) * t) / 0.08);
      if (err > worst) {
        worst = err;
        at = i;
      }
    }
    if (at >= 0) {
      keep[at] = 1;
      todo.push([a, at], [at, b]);
    }
  }
  const at = [...keep.keys()].filter((i) => keep[i]);
  return { ...sub, p: at.flatMap((i) => [p[i * 2], p[i * 2 + 1]]), ...(w ? { w: at.map((i) => w[i]) } : {}) };
}

/** The box around the items' points, stroke widths included; null for nothing. */
export function bounds(items: Item[]): Box | null {
  let box: Box | null = null;
  for (const item of items) {
    const r = item.stroke || item.erase ? (item.width ?? 0) / 2 : 0;
    for (const { p } of item.subs) {
      for (let i = 0; i < p.length; i += 2) {
        box ??= { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
        box.x0 = Math.min(box.x0, p[i] - r);
        box.y0 = Math.min(box.y0, p[i + 1] - r);
        box.x1 = Math.max(box.x1, p[i] + r);
        box.y1 = Math.max(box.y1, p[i + 1] + r);
      }
    }
  }
  return box;
}

/** New items moved / scaled / turned by `m`; stroke widths follow the area scale. */
export function transform(items: Item[], m: Matrix): Item[] {
  const [a, b, c, d, e, f] = m;
  const k = Math.sqrt(Math.abs(a * d - b * c));
  return items.map((item) =>
    roundItem({
      ...item,
      ...(item.width !== undefined ? { width: item.width * k } : {}),
      subs: item.subs.map((s) => {
        const p = new Array<number>(s.p.length);
        for (let i = 0; i < s.p.length; i += 2) {
          p[i] = a * s.p[i] + c * s.p[i + 1] + e;
          p[i + 1] = b * s.p[i] + d * s.p[i + 1] + f;
        }
        return { ...s, p };
      }),
    }),
  );
}

/* The built-in sample: a flower sketched by hand. */

const CORAL: RGBA = [1, 0.45, 0.38, 1];
const AMBER: RGBA = [1, 0.76, 0.24, 1];
const LEAF: RGBA = [0.38, 0.8, 0.55, 1];
const see = (c: RGBA, a: number): RGBA => [c[0], c[1], c[2], a];

/** A hand-like line through `n` + 1 places of `at(t)`: a little wobble, pressure light at both ends and heavier in the middle. */
function hand(n: number, at: (t: number) => [number, number], seed: number, wobble = 0.004): Sub {
  const p: number[] = [];
  const w: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const [x, y] = at(t);
    p.push(x + wobble * Math.sin(t * 9 + seed * 2.3), y + wobble * Math.sin(t * 11 + seed * 4.1));
    w.push(clamp(0.12 + 0.88 * Math.sin(Math.PI * (0.06 + 0.9 * t)) ** 0.7 + 0.1 * Math.sin(t * 7 + seed), 0, 1));
  }
  return { p, w };
}

/** A cubic Bezier as a function of t. */
const curve = (c: number[]) => (t: number): [number, number] => {
  const s = 1 - t;
  const k = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
  return [0, 1].map((o) => k[0] * c[o] + k[1] * c[2 + o] + k[2] * c[4 + o] + k[3] * c[6 + o]) as [number, number];
};

export function sampleItems(): Item[] {
  const items: Item[] = [];
  const add = (sub: Sub, style: Omit<Style, 'id'>) => items.push(roundItem({ id: `sample${items.length + 1}`, smooth: true, subs: [sub], ...style }));
  const cx = 0.01;
  const cy = -0.12;
  // stem and leaves first, so the petals sit on top
  add(hand(24, curve([0.012, -0.06, 0.06, 0.1, -0.05, 0.24, 0.01, 0.43]), 1), { stroke: LEAF, width: 0.022 });
  const leaf = (c: number[], back: number[], seed: number) => {
    const top = hand(14, curve(c), seed);
    const under = hand(14, curve(back), seed + 1);
    add({ p: [...top.p, ...under.p], closed: true }, { fill: see(LEAF, 0.3) });
    add(top, { stroke: LEAF, width: 0.015 });
    add(under, { stroke: LEAF, width: 0.012 });
  };
  leaf([0.008, 0.27, 0.06, 0.15, 0.17, 0.13, 0.27, 0.16], [0.27, 0.16, 0.2, 0.26, 0.1, 0.3, 0.008, 0.27], 2);
  leaf([-0.004, 0.34, -0.06, 0.24, -0.15, 0.23, -0.23, 0.26], [-0.23, 0.26, -0.17, 0.34, -0.09, 0.37, -0.004, 0.34], 4);
  // six loose petals: each a loop out from the middle and back
  const lengths = [0.3, 0.27, 0.29, 0.26, 0.3, 0.28];
  lengths.forEach((r, i) => {
    const a = -Math.PI / 2 + 0.14 + (i / 6) * Math.PI * 2;
    const at = (along: number, side: number) => [cx + Math.cos(a) * along - Math.sin(a) * side, cy + Math.sin(a) * along + Math.cos(a) * side];
    const c = [...at(0.04, -0.02), ...at(r * 1.22, -0.17), ...at(r * 1.22, 0.17), ...at(0.035, 0.028)];
    add(hand(28, curve(c), i + 7), { stroke: CORAL, width: 0.017, fill: [0.52, 0.21, 0.22, 0.94] });
  });
  // the middle: a soft disc and a scribbled spiral
  items.push(makeEllipse({ x0: cx - 0.07, y0: cy - 0.068, x1: cx + 0.07, y1: cy + 0.068 }, { id: `sample${items.length + 1}`, fill: AMBER }));
  add(hand(60, (t) => {
    const a = t * Math.PI * 5.2 + 1;
    const r = 0.012 + 0.066 * t;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.95];
  }, 3, 0.003), { stroke: [0.86, 0.42, 0.13, 1], width: 0.012 });
  // little marks around it
  for (const [x, y, dx, dy] of [[0.31, -0.34, 0.06, -0.045], [0.35, -0.27, 0.07, -0.01], [-0.33, -0.3, -0.065, -0.04]]) {
    add(hand(6, (t) => [x + dx * t, y + dy * t], x * 10, 0.002), { stroke: AMBER, width: 0.014 });
  }
  return items;
}
