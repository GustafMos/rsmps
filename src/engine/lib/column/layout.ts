/**
 * Picture Column, where every picture stands: one loose group per project, magazine style, scrolling up and down. Position and open
 * alone decide the picture. Pure: no GPU, no clock. All the numbers of the design are here.
 */
import { isTall, mod, stillCounts, stillStart } from '../gallery/layout';

/** One place of a group: width as part of the picture width, shape (width over height), centre as parts of width and height. */
export interface Place {
  w: number;
  shape: number;
  x: number;
  y: number;
  /** How much faster than the big picture it moves while scrolling (times Depth drift). */
  speed: number;
}

/** A wide picture (1440 x 900): the big one, then the small ones in the order they are filled. */
export const WIDE: readonly Place[] = [
  { w: 0.6, shape: 16 / 9, x: 0.555, y: 0.45, speed: 0 },
  { w: 0.19, shape: 4 / 5, x: 0.165, y: 0.3, speed: 0.6 },
  { w: 0.22, shape: 3 / 2, x: 0.845, y: 0.69, speed: 1 },
  { w: 0.12, shape: 1, x: 0.325, y: 0.78, speed: 1.4 },
];

/** A tall picture (a phone): the big one is as wide as the screen with its top at `TALL_TOP` (`y` unused); the fourth is left out. */
export const TALL: readonly Place[] = [
  { w: 1, shape: 4 / 5, x: 0.5, y: 0, speed: 0 },
  { w: 0.5, shape: 3 / 2, x: 0.96 - 0.25, y: 0.735, speed: 0.8 },
  { w: 0.34, shape: 4 / 5, x: 0.04 + 0.17, y: 0.7, speed: 0.45 },
];
export const TALL_TOP = 0.08;
/** The most of the height the big picture of a wide screen takes (a short, very wide window). */
const BIG_MAX_HEIGHT = 0.74;
/** An upright picture in the big place of a wide screen stands upright there, this high and at least this shape: a portrait keeps its head. */
const UPRIGHT = { height: 0.76, least: 0.62 };

export const TALL_SHAPES: Record<string, number> = { '4:5': 4 / 5, '1:1': 1, '16:9': 16 / 9 };

/** How far the column slides up, in picture heights, while a project opens. */
export const OPEN_SLIDE = 0.12;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where place `slot` of a group stands at rest, in pixels; null where this shape of screen has no such place. `aspect` is the picture's own. */
export function placeBox(W: number, H: number, slot: number, size: number, tallShape: string, mirrored: boolean, aspect = 16 / 9): (Box & { speed: number }) | null {
  const tall = isTall(W, H);
  const p = (tall ? TALL : WIDE)[slot];
  if (!p) return null;
  const big = slot === 0;
  const shape = tall && big ? (TALL_SHAPES[tallShape] ?? p.shape) : p.shape;
  let w = p.w * W * size;
  let h = w / shape;
  if (!tall && big && h > BIG_MAX_HEIGHT * H * size) {
    h = BIG_MAX_HEIGHT * H * size;
    w = h * shape;
  }
  if (!tall && big && aspect < 0.95) {
    h = UPRIGHT.height * H * size;
    w = h * Math.max(UPRIGHT.least, aspect);
  }
  const cx = (mirrored ? 1 - p.x : p.x) * W;
  const y = tall && big ? TALL_TOP * H : p.y * H - h / 2;
  return { x: cx - w / 2, y, w, h, speed: p.speed };
}

export interface Group {
  /** Asset ids, the main picture first, at most `perGroup`. */
  ids: string[];
  /** Where each one's subject point is in the Subjects list (pictures first, then stills). */
  points: number[];
}

/** One group for each picture: the picture itself and its stills. No picture is used twice. */
export function columnGroups(pictures: readonly string[], stills: readonly string[], counts: string, perGroup: number): Group[] {
  const n = pictures.length;
  const per = Math.min(4, Math.max(1, Math.round(perGroup) || 1));
  const each = stillCounts(n, stills.length, counts, 0);
  return pictures.map((id, i) => {
    const from = stillStart(each, i);
    const mine = stills.slice(from, from + Math.min(each[i] ?? 0, per - 1));
    return { ids: [id, ...mine], points: [i, ...mine.map((_, k) => n + from + k)] };
  });
}

export interface ColumnInput {
  W: number;
  H: number;
  /** How many pictures each group has. */
  counts: readonly number[];
  /** The shape (width over height) of each group's big picture, where it is known. */
  aspects?: readonly number[];
  position: number;
  open: number;
  spacing: number;
  drift: number;
  size: number;
  tallShape: string;
  mirror: boolean;
  loop: boolean;
  pointerX: number;
  pointerY: number;
  /** Room round a picture that may still show (its shadow), in pixels. */
  margin: number;
}

export interface Card extends Box {
  group: number;
  slot: number;
  /** Which turn of a looping column: group + turn * groups. */
  turn: number;
  alpha: number;
}

/** The pictures on screen, the ones under first. */
export function columnCards(s: ColumnInput): Card[] {
  const n = s.counts.length;
  const open = Math.min(1, Math.max(0, s.open));
  const alpha = 1 - open;
  if (!n || alpha <= 0.003) return [];
  const { W, H } = s;
  const spacing = Math.max(0.3, s.spacing);
  const reach = Math.ceil(2.5 / spacing) + 1;
  const near = Math.round(s.position);
  const out: Card[] = [];
  for (let k = near - reach; k <= near + reach; k++) {
    if (!s.loop && (k < 0 || k >= n)) continue;
    const group = mod(k, n);
    const d = k - s.position;
    for (let slot = 0; slot < s.counts[group]; slot++) {
      const box = placeBox(W, H, slot, s.size, s.tallShape, s.mirror && group % 2 === 1, s.aspects?.[group]);
      if (!box) continue;
      const extra = box.speed * s.drift;
      // (the pointer moves only the small ones, a little)
      const x = box.x - s.pointerX * extra * 0.025 * H;
      const y = box.y + d * spacing * H * (1 + extra) + s.pointerY * extra * 0.025 * H - open * OPEN_SLIDE * H;
      if (y > H + s.margin || y + box.h < -s.margin || x > W + s.margin || x + box.w < -s.margin) continue;
      out.push({ x, y, w: box.w, h: box.h, group, slot, turn: (k - group) / n, alpha });
    }
  }
  return out;
}

/** The turn-counted number of the group in the picture now. */
export function nearest(position: number, n: number, loop: boolean): { group: number; turn: number } {
  let k = Math.round(position);
  if (!loop) k = Math.min(n - 1, Math.max(0, k));
  const group = mod(k, n);
  return { group, turn: (k - group) / n };
}

/** The sizes pictures are asked at (long side): a few steps, so a window dragged a little does not fetch everything again. */
const SIDES = [256, 384, 512, 768, 1024, 1280, 1600, 2048, 2560];

/** The long side a picture of this shape needs so that, cropped to cover a box of w x h real pixels, it is drawn one to one. */
export function askSide(w: number, h: number, pictureAspect: number): number {
  const boxAspect = w / h;
  const width = pictureAspect > boxAspect ? h * pictureAspect : w;
  const long = pictureAspect >= 1 ? width : width / pictureAspect;
  return SIDES.find((s) => s >= long - 1) ?? SIDES[SIDES.length - 1];
}
