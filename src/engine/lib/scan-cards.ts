/**
 * Small copies of the scan's photos hovering in the AR view where each was taken (pure bookkeeping; the painter draws them).
 *
 * One card per kept photo: a rectangle about 13 cm wide (never more than 17 cm tall, the photo's own shape) at the place the phone was,
 * turned the way the phone was turned, with a thin spike pointing the way it looked. The picture on it is a thumbnail whose longer side is
 * `THUMB_LONG` pixels, kept in an atlas made of PAGES: a page is one 768 x 768 texture holding 8 x 8 cells of 96 x 96 pixels (64 photos,
 * 2.3 MB). A page is made only when the first photo for it arrives, so memory grows in fixed steps, and no more than `MAX_TEXTURED`
 * photos get a thumbnail (4 pages, 9.4 MB, which is more than a scan keeps); older photos beyond that are plain coloured cards.
 * Nothing here keeps the pixels once the painter has taken them.
 */
import { rotate, type Quat, type Vec3 } from './motion-math';

export const CARD_WIDTH = 0.13;
export const CARD_MAX_HEIGHT = 0.17;
export const THUMB_LONG = 96;
export const ATLAS_CELL = 96;
export const ATLAS_COLS = 8;
export const PAGE_SIZE = ATLAS_CELL * ATLAS_COLS;
export const PAGE_SLOTS = ATLAS_COLS * ATLAS_COLS;
export const MAX_TEXTURED = 256;
/** The card is see-through by this much (1 = solid). */
export const CARD_ALPHA = 0.5;
/** Floats per card for the painter: position 3, right axis 3, up axis 3, half width, half height, picture rectangle 4, hue. */
export const INSTANCE_FLOATS = 16;
/** A card nearer to the phone than the first number is gone, and fully there from the second (so the photo just taken does not cover the screen). */
export const FADE_NEAR = 0.15;
export const FADE_FAR = 0.35;

/** A small RGBA picture (first row = top). */
export interface Thumb {
  w: number;
  h: number;
  data: Uint8ClampedArray | Uint8Array;
}

export interface CardShot {
  pos: Vec3;
  quat: Quat;
  w: number;
  h: number;
}

export interface Card {
  pos: Vec3;
  quat: Quat;
  /** width / height of the photo. */
  aspect: number;
  /** The atlas page and slot of its thumbnail, or -1 for a plain coloured card. */
  page: number;
  slot: number;
  /** The size of the thumbnail inside its cell. */
  tw: number;
  th: number;
  hue: number;
}

/** What the painter has to upload: one thumbnail into a cell of a page. */
export interface ThumbUpload {
  page: number;
  slot: number;
  thumb: Thumb;
}

/** The thumbnail size for a photo of this size: long side `THUMB_LONG`, never bigger than the photo. */
export function thumbSize(w: number, h: number): { w: number; h: number } {
  const k = Math.min(1, THUMB_LONG / Math.max(1, w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** Half width and half height of a card in metres. */
export function cardHalfSize(aspect: number): { hw: number; hh: number } {
  const a = aspect > 0.05 && Number.isFinite(aspect) ? aspect : 1;
  const w = Math.min(CARD_WIDTH, CARD_MAX_HEIGHT * a);
  return { hw: w / 2, hh: w / a / 2 };
}

/** The same fade the painter's shader uses: 0 right at the phone, 1 from `FADE_FAR` away. */
export function cardFade(distance: number): number {
  const t = Math.min(1, Math.max(0, (distance - FADE_NEAR) / (FADE_FAR - FADE_NEAR)));
  return t * t * (3 - 2 * t);
}

/** The four corners of a card in the room (bottom-left, bottom-right, top-right, top-left), as the phone's picture would show it. */
export function cardCornersOf(pos: Vec3, quat: Quat, aspect: number): [Vec3, Vec3, Vec3, Vec3] {
  const { hw, hh } = cardHalfSize(aspect);
  const ax = rotate(quat, [1, 0, 0]);
  const ay = rotate(quat, [0, 1, 0]);
  const at = (sx: number, sy: number): Vec3 => [pos[0] + ax[0] * hw * sx + ay[0] * hh * sy, pos[1] + ax[1] * hw * sx + ay[1] * hh * sy, pos[2] + ax[2] * hw * sx + ay[2] * hh * sy];
  return [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
}

/** The way a card's spike points: the way the phone looked. */
export const cardLooks = (quat: Quat): Vec3 => rotate(quat, [0, 0, -1]);

export class CardSet {
  cards: Card[] = [];
  /** Counts up whenever a card is added or gets its picture (the painter rebuilds its draw lists then). */
  version = 0;
  private uploads: ThumbUpload[] = [];
  private textured = 0;
  private built = -1;
  private lists: { data: Float32Array; count: number }[] = [];

  constructor(readonly maxTextured: number = MAX_TEXTURED) {}

  /** A photo was kept. `thumb` may be null (made a moment later: `attachThumb`). Returns the card's number. */
  add(shot: CardShot, thumb: Thumb | null = null): number {
    const i = this.cards.length;
    this.cards.push({ pos: [...shot.pos] as Vec3, quat: [...shot.quat] as Quat, aspect: shot.w / Math.max(1, shot.h), page: -1, slot: -1, tw: 0, th: 0, hue: (i * 0.618034) % 1 });
    this.version++;
    if (thumb) this.attachThumb(i, thumb);
    return i;
  }

  /** Give a card its picture (a plain card becomes a photo card), unless the memory cap is reached. Returns whether it got a slot. */
  attachThumb(i: number, thumb: Thumb): boolean {
    const c = this.cards[i];
    if (!c || c.page >= 0 || this.textured >= this.maxTextured) return false;
    if (!(thumb.w > 0 && thumb.h > 0 && thumb.w <= ATLAS_CELL && thumb.h <= ATLAS_CELL) || thumb.data.length < thumb.w * thumb.h * 4) return false;
    c.page = Math.floor(this.textured / PAGE_SLOTS);
    c.slot = this.textured % PAGE_SLOTS;
    c.tw = thumb.w;
    c.th = thumb.h;
    this.textured++;
    this.uploads.push({ page: c.page, slot: c.slot, thumb });
    this.version++;
    return true;
  }

  /** Thumbnails not yet in the painter's textures; at most `max` are handed out, so a burst never costs one frame much. */
  takeUploads(max = 4): ThumbUpload[] {
    return this.uploads.splice(0, max);
  }

  get pendingUploads(): number {
    return this.uploads.length;
  }

  /** How many atlas pages exist (made as the photos arrive). */
  get pages(): number {
    return Math.ceil(this.textured / PAGE_SLOTS);
  }

  /** The numbers worth showing: photos, photos with a picture, pages, and the texture memory in bytes. */
  stats(): { photos: number; textured: number; pages: number; bytes: number } {
    return { photos: this.cards.length, textured: this.textured, pages: this.pages, bytes: this.pages * PAGE_SIZE * PAGE_SIZE * 4 };
  }

  /** The cell of a card in its page as a picture rectangle (u0, v0, u1, v1; v0 is the top row), half a texel in from the edge. */
  rectOf(c: Pick<Card, 'slot' | 'tw' | 'th'>): [number, number, number, number] {
    const x = (c.slot % ATLAS_COLS) * ATLAS_CELL;
    const y = Math.floor(c.slot / ATLAS_COLS) * ATLAS_CELL;
    return [(x + 0.5) / PAGE_SIZE, (y + 0.5) / PAGE_SIZE, (x + c.tw - 0.5) / PAGE_SIZE, (y + c.th - 0.5) / PAGE_SIZE];
  }

  /** Where in a page's texture a slot's thumbnail goes, in pixels. */
  static cellOrigin(slot: number): { x: number; y: number } {
    return { x: (slot % ATLAS_COLS) * ATLAS_CELL, y: Math.floor(slot / ATLAS_COLS) * ATLAS_CELL };
  }

  /**
   * The draw lists: one per atlas page (cards with a picture on it), and a last one for the plain cards. Each is the instance data of
   * `INSTANCE_FLOATS` per card. Rebuilt only when something changed; the returned arrays are reused until then.
   */
  drawLists(): { data: Float32Array; count: number }[] {
    if (this.built === this.version) return this.lists;
    this.built = this.version;
    const n = this.pages + 1;
    const counts = new Array<number>(n).fill(0);
    for (const c of this.cards) counts[c.page >= 0 ? c.page : n - 1]++;
    this.lists = counts.map((k) => ({ data: new Float32Array(k * INSTANCE_FLOATS), count: 0 }));
    for (const c of this.cards) {
      const l = this.lists[c.page >= 0 ? c.page : n - 1];
      const o = l.count++ * INSTANCE_FLOATS;
      const { hw, hh } = cardHalfSize(c.aspect);
      const ax = rotate(c.quat, [1, 0, 0]);
      const ay = rotate(c.quat, [0, 1, 0]);
      const d = l.data;
      d[o] = c.pos[0];
      d[o + 1] = c.pos[1];
      d[o + 2] = c.pos[2];
      d[o + 3] = ax[0];
      d[o + 4] = ax[1];
      d[o + 5] = ax[2];
      d[o + 6] = ay[0];
      d[o + 7] = ay[1];
      d[o + 8] = ay[2];
      d[o + 9] = hw;
      d[o + 10] = hh;
      if (c.page >= 0) {
        const r = this.rectOf(c);
        d[o + 11] = r[0];
        d[o + 12] = r[1];
        d[o + 13] = r[2];
        d[o + 14] = r[3];
      }
      d[o + 15] = c.hue;
    }
    return this.lists;
  }
}
