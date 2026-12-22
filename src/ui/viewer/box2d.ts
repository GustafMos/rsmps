/**
 * The maths behind the move / turn / size handles on a 2D picture (Handles2D.tsx). No React, no DOM.
 *
 * Everything here is in IMAGE pixels (the project's pixels: 1920 x 1080, say) unless a name says "screen". The viewer's zoom and pan
 * only matter when a pointer position is turned into image pixels (`toImage`), so the rest does not know about them.
 * Angles are clockwise on screen, like the Transform node's Rotate. The Shape node turns the other way; `boxOf` / `turnPatch` hide that.
 *
 * Three kinds of node have handles: Transform (Move, Rotate, Scale, Stretch, Pivot), Shape (Position, Width, Height, Rotation) and
 * Text (Position, Size). Every number a handle writes is one of the node's normal settings.
 */
import { bounds, readItems, sampleItems, type Box as ItemsBox } from '../../engine/lib/drawing/model';

export type Kind2D = 'transform' | 'shape' | 'text' | 'draw';
export const KINDS_2D: readonly string[] = ['transform', 'shape', 'text', 'draw'];
export const isKind2D = (t: string): t is Kind2D => KINDS_2D.includes(t);

export interface V2 {
  x: number;
  y: number;
}
export interface Dims {
  w: number;
  h: number;
}
export interface ScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}
export type Params = Record<string, unknown>;
export type Patch = Record<string, unknown>;
export type Ranges = Record<string, { min?: number; max?: number } | undefined>;

/** The thing the handles wrap: a rotated rectangle, in image pixels. */
export interface Box {
  centre: V2;
  /** Half the width and height, before turning. */
  hw: number;
  hh: number;
  /** Radians, clockwise on screen. */
  ang: number;
  /** The point it turns and sizes around; null when the node has none (then no pivot dot is shown). */
  pivot: V2 | null;
}

const DEG = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number, d: number) => Number(v.toFixed(d));
const EPS = 1e-6;

/** Turn a vector clockwise (on screen, y down) by `rad`. */
export const turnCw = (v: V2, rad: number): V2 => {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: c * v.x - s * v.y, y: s * v.x + c * v.y };
};

/** A pointer position on screen -> image pixels, given where the picture is on screen right now (zoom and pan included). */
export const toImage = (p: V2, rect: ScreenRect, d: Dims): V2 => ({ x: ((p.x - rect.left) / rect.width) * d.w, y: ((p.y - rect.top) / rect.height) * d.h });
/** Image pixels -> a screen position. */
export const toScreen = (p: V2, rect: ScreenRect, d: Dims): V2 => ({ x: rect.left + (p.x / d.w) * rect.width, y: rect.top + (p.y / d.h) * rect.height });
/** A pointer movement on screen -> image pixels. */
export const deltaToImage = (dx: number, dy: number, rect: ScreenRect, d: Dims): V2 => ({ x: (dx / rect.width) * d.w, y: (dy / rect.height) * d.h });

/** The turn from pointer position `from` to `to` about `pivot`, in degrees clockwise on screen, the short way round (-180..180]. */
export function turnDegrees(pivot: V2, from: V2, to: V2): number {
  const a = Math.atan2(from.y - pivot.y, from.x - pivot.x);
  const b = Math.atan2(to.y - pivot.y, to.x - pivot.x);
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d <= -Math.PI) d += 2 * Math.PI;
  return d / DEG;
}

const num = (p: Params, k: string, d: number): number => (typeof p[k] === 'number' && Number.isFinite(p[k] as number) ? (p[k] as number) : d);
const vec = (p: Params, k: string, d: [number, number]): [number, number] => {
  const v = p[k];
  return Array.isArray(v) && Number.isFinite(Number(v[0])) && Number.isFinite(Number(v[1])) ? [Number(v[0]), Number(v[1])] : d;
};
const range = (r: Ranges, k: string): [number, number] => [r[k]?.min ?? -Infinity, r[k]?.max ?? Infinity];
const clampIn = (r: Ranges, k: string, v: number) => clamp(v, ...range(r, k));

/** The size of the text on the picture, in image pixels (measured by the caller; an estimate when it cannot). */
export function textSize(p: Params): V2 {
  const lines = String(p.text ?? '').split('\n');
  const fs = Math.max(1, num(p, 'fontSize', 96));
  const longest = Math.max(1, ...lines.map((l) => l.length));
  return { x: longest * fs * 0.56, y: lines.length * num(p, 'lineHeight', 1.2) * fs };
}

/** Which settings each handle writes. A handle whose settings are driven by a wire is shown greyed and does not drag. */
export interface Caps {
  move: string[];
  /** Empty = this node cannot turn (no turn handle). */
  turn: string[];
  size: string[];
  /** Empty = no pivot setting (no pivot dot). */
  pivot: string[];
}
export function capsOf(kind: Kind2D): Caps {
  if (kind === 'transform') return { move: ['translate'], turn: ['rotate'], size: ['scale', 'stretch'], pivot: ['pivot', 'translate'] };
  if (kind === 'draw') return { move: ['x', 'y'], turn: ['rotation'], size: ['scale'], pivot: [] };
  if (kind === 'shape') return { move: ['x', 'y'], turn: ['rotation'], size: ['width', 'height'], pivot: [] };
  return { move: ['x', 'y'], turn: [], size: ['fontSize'], pivot: [] };
}

/** Does this setting set matter to a handle that is greyed? (any of its settings is driven by a wire) */
export const isDriven = (names: readonly string[], driven: ReadonlySet<string>): boolean => names.some((n) => driven.has(n));

/** The box of a whole drawing in its own units (kept per list: a long drawing is not read again on every move). */
const drawn = new WeakMap<object, ItemsBox | null>();
function drawingBounds(raw: unknown): ItemsBox {
  const key = (raw ?? drawingBounds) as object;
  let b = drawn.get(key);
  if (b === undefined) drawn.set(key, (b = bounds(raw === null || raw === undefined ? sampleItems() : readItems(raw))));
  return b ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
}

/** The rectangle the handles wrap, from the node's current settings. `text` is the measured size of Text (image px); null when unknown. */
export function boxOf(kind: Kind2D, p: Params, d: Dims, text: V2 | null = null): Box {
  if (kind === 'transform') {
    const tr = vec(p, 'translate', [0, 0]);
    const st = vec(p, 'stretch', [1, 1]);
    const sc = num(p, 'scale', 1);
    const pv = vec(p, 'pivot', [0.5, 0.5]);
    const P = { x: pv[0] * d.w, y: pv[1] * d.h };
    const ang = num(p, 'rotate', 0) * DEG;
    const sx = sc * st[0];
    const sy = sc * st[1];
    // the image's middle, scaled and turned about the pivot, then moved
    const off = turnCw({ x: (d.w / 2 - P.x) * sx, y: (d.h / 2 - P.y) * sy }, ang);
    const pivot = { x: P.x + tr[0] * d.w, y: P.y + tr[1] * d.h };
    return { centre: { x: pivot.x + off.x, y: pivot.y + off.y }, hw: (d.w / 2) * sx, hh: (d.h / 2) * sy, ang, pivot };
  }
  if (kind === 'draw') {
    // turned and sized about its own middle (turnPatch / sizePatch move Position to keep it there), so no pivot
    const g = drawingBounds(p.items);
    const k = Math.min(d.w, d.h) * num(p, 'scale', 1);
    const ang = -num(p, 'rotation', 0) * DEG;
    const off = turnCw({ x: ((g.x0 + g.x1) / 2) * k, y: ((g.y0 + g.y1) / 2) * k }, ang);
    return { centre: { x: num(p, 'x', 0.5) * d.w + off.x, y: num(p, 'y', 0.5) * d.h + off.y }, hw: Math.max(2, ((g.x1 - g.x0) / 2) * k), hh: Math.max(2, ((g.y1 - g.y0) / 2) * k), ang, pivot: null };
  }
  if (kind === 'shape') {
    const short = Math.min(d.w, d.h);
    const line = p.kind === 'line';
    // the Shape node turns anticlockwise for a positive Rotation
    return {
      centre: { x: num(p, 'x', 0.5) * d.w, y: num(p, 'y', 0.5) * d.h },
      hw: Math.max(2, (num(p, 'width', 0.5) * short) / 2),
      hh: line ? Math.max(num(p, 'thickness', 24) / 2, 8) : Math.max(2, (num(p, 'height', 0.5) * short) / 2),
      ang: -num(p, 'rotation', 0) * DEG,
      pivot: null,
    };
  }
  const t = text ?? textSize(p);
  const ax = num(p, 'x', 0.5) * d.w;
  const al = p.align === 'left' ? 1 : p.align === 'right' ? -1 : 0;
  return { centre: { x: ax + (al * t.x) / 2, y: num(p, 'y', 0.5) * d.h }, hw: Math.max(2, t.x / 2), hh: Math.max(2, t.y / 2), ang: 0, pivot: null };
}

/** The four corners, image px, in the order top-left, top-right, bottom-right, bottom-left. */
export function cornersOf(b: Box): V2[] {
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([sx, sy]) => {
    const o = turnCw({ x: sx * b.hw, y: sy * b.hh }, b.ang);
    return { x: b.centre.x + o.x, y: b.centre.y + o.y };
  });
}
export const CORNER_SIGNS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

/** Move: the node's settings after the picture has been dragged by `d` image pixels from where `start` had it. */
export function movePatch(kind: Kind2D, start: Params, d: V2, dims: Dims, r: Ranges = {}): Patch {
  if (kind === 'transform') {
    const t = vec(start, 'translate', [0, 0]);
    return { translate: [round(clampIn(r, 'translate', t[0] + d.x / dims.w), 4), round(clampIn(r, 'translate', t[1] + d.y / dims.h), 4)] };
  }
  return { x: round(clampIn(r, 'x', num(start, 'x', 0.5) + d.x / dims.w), 4), y: round(clampIn(r, 'y', num(start, 'y', 0.5) + d.y / dims.h), 4) };
}

/** Position after the drawing's zero point has been moved about the middle of its box by `f`. */
function aboutMiddle(start: Params, box: Box, dims: Dims, f: (v: V2) => V2, r: Ranges): Patch {
  const at = { x: num(start, 'x', 0.5) * dims.w - box.centre.x, y: num(start, 'y', 0.5) * dims.h - box.centre.y };
  const to = f(at);
  if (Math.hypot(to.x - at.x, to.y - at.y) < 0.5) return {};
  return { x: round(clampIn(r, 'x', (box.centre.x + to.x) / dims.w), 4), y: round(clampIn(r, 'y', (box.centre.y + to.y) / dims.h), 4) };
}

/** Turn: the settings after turning the picture by `degCw` degrees clockwise (on screen) from `start`. Nothing for nodes that cannot turn. */
export function turnPatch(kind: Kind2D, start: Params, degCw: number, r: Ranges = {}, box?: Box, dims?: Dims): Patch {
  if (kind === 'draw') {
    const rotation = round(clampIn(r, 'rotation', num(start, 'rotation', 0) - degCw), 1);
    const turned = (num(start, 'rotation', 0) - rotation) * DEG;
    return { rotation, ...(box && dims ? aboutMiddle(start, box, dims, (v) => turnCw(v, turned), r) : {}) };
  }
  if (kind === 'transform') return { rotate: round(clampIn(r, 'rotate', num(start, 'rotate', 0) + degCw), 1) };
  if (kind === 'shape') return { rotation: round(clampIn(r, 'rotation', num(start, 'rotation', 0) - degCw), 1) };
  return {};
}

/**
 * Size: the settings after the corner `corner` (an index into CORNER_SIGNS) was dragged to the image point `mouse`.
 * `start` and `box` are what the node had when the drag began. `keepShape` = the picture keeps its proportions (all corners
 * grow together); without it Transform stretches and Shape changes its width and height on their own. Text always keeps its shape.
 */
export function sizePatch(kind: Kind2D, start: Params, box: Box, corner: number, mouse: V2, keepShape: boolean, dims: Dims, r: Ranges = {}): Patch {
  const [sx, sy] = CORNER_SIGNS[corner];
  if (kind === 'draw') {
    const c = cornersOf(box)[corner];
    const s0 = num(start, 'scale', 1);
    const f = Math.hypot(mouse.x - box.centre.x, mouse.y - box.centre.y) / Math.max(1, Math.hypot(c.x - box.centre.x, c.y - box.centre.y));
    const scale = round(clampIn(r, 'scale', Math.max(0.01, s0 * f)), 3);
    const by = s0 ? scale / s0 : 1;
    return { scale, ...aboutMiddle(start, box, dims, (v) => ({ x: v.x * by, y: v.y * by }), r) };
  }
  if (kind === 'transform') {
    const pv = vec(start, 'pivot', [0.5, 0.5]);
    const tr = vec(start, 'translate', [0, 0]);
    const st = vec(start, 'stretch', [1, 1]);
    const sc = num(start, 'scale', 1);
    const P = { x: pv[0] * dims.w, y: pv[1] * dims.h };
    // the corner, in the picture's own pixels, from the pivot
    const a = { x: dims.w / 2 + (sx * dims.w) / 2 - P.x, y: dims.h / 2 + (sy * dims.h) / 2 - P.y };
    const l = turnCw({ x: mouse.x - (P.x + tr[0] * dims.w), y: mouse.y - (P.y + tr[1] * dims.h) }, -box.ang);
    if (keepShape) {
      // the corner on screen now, from the pivot, in the picture's turned frame
      const c0 = { x: a.x * sc * st[0], y: a.y * sc * st[1] };
      const den = c0.x * c0.x + c0.y * c0.y;
      if (den < EPS) return {};
      const f = (l.x * c0.x + l.y * c0.y) / den;
      return { scale: round(clampIn(r, 'scale', sc * Math.max(f, 0)), 3) };
    }
    const next: [number, number] = [st[0], st[1]];
    if (Math.abs(a.x) > 1) next[0] = (l.x / a.x / sc);
    if (Math.abs(a.y) > 1) next[1] = (l.y / a.y / sc);
    return { stretch: [round(clampIn(r, 'stretch', next[0]), 3), round(clampIn(r, 'stretch', next[1]), 3)] };
  }
  if (kind === 'shape') {
    const short = Math.min(dims.w, dims.h);
    const l = turnCw({ x: mouse.x - box.centre.x, y: mouse.y - box.centre.y }, -box.ang);
    const w0 = num(start, 'width', 0.5);
    const h0 = num(start, 'height', 0.5);
    if (start.kind === 'line') return { width: round(clampIn(r, 'width', (2 * Math.abs(l.x)) / short), 3) };
    if (keepShape) {
      const den = box.hw * box.hw + box.hh * box.hh;
      const f = Math.max(0, (Math.abs(l.x) * box.hw + Math.abs(l.y) * box.hh) / den);
      return { width: round(clampIn(r, 'width', w0 * f), 3), height: round(clampIn(r, 'height', h0 * f), 3) };
    }
    return { width: round(clampIn(r, 'width', (2 * Math.abs(l.x)) / short), 3), height: round(clampIn(r, 'height', (2 * Math.abs(l.y)) / short), 3) };
  }
  // Text: the size grows with the distance from the point the text hangs on
  const A = { x: num(start, 'x', 0.5) * dims.w, y: num(start, 'y', 0.5) * dims.h };
  const c = cornersOf(box)[corner];
  const d0 = Math.hypot(c.x - A.x, c.y - A.y);
  if (d0 < 1) return {};
  const f = Math.hypot(mouse.x - A.x, mouse.y - A.y) / d0;
  return { fontSize: round(clampIn(r, 'fontSize', num(start, 'fontSize', 96) * f), 1) };
}

/** The four sides of the box: left, right, top, bottom. */
export type Side = 'l' | 'r' | 't' | 'b';
export const SIDES: readonly Side[] = ['l', 'r', 't', 'b'];
const SIDE_SIGNS: Record<Side, readonly [number, number]> = { l: [-1, 0], r: [1, 0], t: [0, -1], b: [0, 1] };
const horizontal = (s: Side) => s === 'l' || s === 'r';

/** The middle of one side of the box, image px. */
export function sidePoint(b: Box, side: Side): V2 {
  const [sx, sy] = SIDE_SIGNS[side];
  const o = turnCw({ x: sx * b.hw, y: sy * b.hh }, b.ang);
  return { x: b.centre.x + o.x, y: b.centre.y + o.y };
}

/** Which settings a side handle writes (Text has no side handles). Used to grey the handle when a wire drives them. */
export function sideCaps(kind: Kind2D, side: Side): string[] {
  if (kind === 'transform') return ['stretch'];
  if (kind === 'shape') return [horizontal(side) ? 'width' : 'height'];
  return [];
}

/**
 * Can this side be dragged at all? Text has no side handles, a line has only its left and right ones, and a Transform side that
 * passes through the pivot cannot stretch (the pivot stays put, so there is nothing to pull).
 */
export function sideAllowed(kind: Kind2D, start: Params, side: Side, dims: Dims): boolean {
  if (kind === 'text' || kind === 'draw') return false;
  if (kind === 'shape') return !(start.kind === 'line' && !horizontal(side));
  const pv = vec(start, 'pivot', [0.5, 0.5]);
  const a = horizontal(side) ? (side === 'r' ? 1 - pv[0] : -pv[0]) * dims.w : (side === 'b' ? 1 - pv[1] : -pv[1]) * dims.h;
  return Math.abs(a) > 1;
}

/**
 * Side: the settings after the middle handle of `side` was dragged to the image point `mouse` (stretch in ONE direction only).
 * Transform changes only the X (left / right) or only the Y (top / bottom) of Stretch, about the pivot, the same maths as a corner
 * dragged without keeping its shape. Shape changes only Width (left / right) or only Height (top / bottom); a line only has Width.
 */
export function sidePatch(kind: Kind2D, start: Params, box: Box, side: Side, mouse: V2, dims: Dims, r: Ranges = {}): Patch {
  if (!sideAllowed(kind, start, side, dims)) return {};
  const h = horizontal(side);
  if (kind === 'transform') {
    const pv = vec(start, 'pivot', [0.5, 0.5]);
    const tr = vec(start, 'translate', [0, 0]);
    const st = vec(start, 'stretch', [1, 1]);
    const sc = num(start, 'scale', 1);
    const P = { x: pv[0] * dims.w, y: pv[1] * dims.h };
    const l = turnCw({ x: mouse.x - (P.x + tr[0] * dims.w), y: mouse.y - (P.y + tr[1] * dims.h) }, -box.ang);
    const next: [number, number] = [st[0], st[1]];
    if (h) next[0] = l.x / ((side === 'r' ? dims.w - P.x : -P.x) * sc);
    else next[1] = l.y / ((side === 'b' ? dims.h - P.y : -P.y) * sc);
    return { stretch: [round(clampIn(r, 'stretch', next[0]), 3), round(clampIn(r, 'stretch', next[1]), 3)] };
  }
  const short = Math.min(dims.w, dims.h);
  const l = turnCw({ x: mouse.x - box.centre.x, y: mouse.y - box.centre.y }, -box.ang);
  return h ? { width: round(clampIn(r, 'width', (2 * Math.abs(l.x)) / short), 3) } : { height: round(clampIn(r, 'height', (2 * Math.abs(l.y)) / short), 3) };
}

/** The resize cursor for a side, turned with the box: one of the four the browser has, nearest to the side's direction on screen. */
export function sideCursor(side: Side, angRad: number): string {
  const [sx, sy] = SIDE_SIGNS[side];
  const v = turnCw({ x: sx, y: sy }, angRad);
  let deg = (Math.atan2(v.y, v.x) / DEG + 180) % 180;
  if (deg < 0) deg += 180;
  const k = Math.round(deg / 45) % 4;
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][k];
}

/**
 * Pivot (Transform only): the pivot goes to the image point `mouse`, and Move changes with it so the picture does not jump.
 * (Rotate and Scale then work about the new point.)
 */
export function pivotPatch(start: Params, mouse: V2, dims: Dims, r: Ranges = {}): Patch {
  const pv = vec(start, 'pivot', [0.5, 0.5]);
  const tr = vec(start, 'translate', [0, 0]);
  const st = vec(start, 'stretch', [1, 1]);
  const sc = num(start, 'scale', 1);
  const ang = num(start, 'rotate', 0) * DEG;
  const P = { x: pv[0] * dims.w, y: pv[1] * dims.h };
  const M = (v: V2): V2 => {
    const o = turnCw({ x: v.x * sc * st[0], y: v.y * sc * st[1] }, ang);
    return o;
  };
  const Minv = (v: V2): V2 => {
    const o = turnCw(v, -ang);
    return { x: o.x / (sc * st[0]), y: o.y / (sc * st[1]) };
  };
  const here = { x: P.x + tr[0] * dims.w, y: P.y + tr[1] * dims.h };
  const q = Minv({ x: mouse.x - here.x, y: mouse.y - here.y });
  const P2 = { x: P.x + q.x, y: P.y + q.y };
  // keep the picture where it is: tr' = tr + (P - P') + M (P' - P)
  const m = M({ x: P2.x - P.x, y: P2.y - P.y });
  const tr2 = { x: tr[0] * dims.w + (P.x - P2.x) + m.x, y: tr[1] * dims.h + (P.y - P2.y) + m.y };
  return {
    pivot: [round(clampIn(r, 'pivot', P2.x / dims.w), 4), round(clampIn(r, 'pivot', P2.y / dims.h), 4)],
    translate: [round(clampIn(r, 'translate', tr2.x / dims.w), 4), round(clampIn(r, 'translate', tr2.y / dims.h), 4)],
  };
}
