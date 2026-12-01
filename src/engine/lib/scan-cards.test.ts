import { describe, expect, it } from 'vitest';
import type { Quat, Vec3 } from './motion-math';
import { lookAtQuat } from './scan-coverage';
import { ATLAS_CELL, CARD_MAX_HEIGHT, CARD_WIDTH, CardSet, INSTANCE_FLOATS, MAX_TEXTURED, PAGE_SIZE, PAGE_SLOTS, THUMB_LONG, cardCornersOf, cardFade, cardHalfSize, cardLooks, thumbSize, type Thumb } from './scan-cards';

const thumb = (w = 54, h = 96, fill = 200): Thumb => ({ w, h, data: new Uint8ClampedArray(w * h * 4).fill(fill) });
const shot = (pos: Vec3 = [0, 1.4, 0], quat: Quat = [0, 0, 0, 1], w = 1080, h = 1920) => ({ pos, quat, w, h });

describe('thumbnail size and card size', () => {
  it('the long side of a thumbnail is 96 pixels, the shape is the photo\'s, and nothing is scaled up', () => {
    expect(thumbSize(1080, 1920)).toEqual({ w: 54, h: 96 });
    expect(thumbSize(1920, 1080)).toEqual({ w: 96, h: 54 });
    expect(thumbSize(40, 30)).toEqual({ w: 40, h: 30 });
    expect(THUMB_LONG).toBe(ATLAS_CELL);
  });
  it('a card is 13 cm wide for a landscape photo and never more than 17 cm tall for a portrait one', () => {
    const land = cardHalfSize(16 / 9);
    expect(land.hw * 2).toBeCloseTo(CARD_WIDTH, 6);
    expect(land.hh * 2).toBeCloseTo(CARD_WIDTH / (16 / 9), 6);
    const port = cardHalfSize(9 / 16);
    expect(port.hh * 2).toBeCloseTo(CARD_MAX_HEIGHT, 6);
    expect(port.hw * 2).toBeCloseTo(CARD_MAX_HEIGHT * (9 / 16), 6);
    expect(port.hw * 2).toBeLessThan(CARD_WIDTH);
  });
});

describe('card transforms from stored phone positions', () => {
  it('a card sits at the phone position, in the phone\'s picture plane, facing the way it looked', () => {
    const pos: Vec3 = [1, 1.5, -2];
    const q = lookAtQuat(pos, [4, 1.5, -2]); // looking along +x
    const [bl, br, tr, tl] = cardCornersOf(pos, q, 16 / 9);
    const mid: Vec3 = [(bl[0] + tr[0]) / 2, (bl[1] + tr[1]) / 2, (bl[2] + tr[2]) / 2];
    for (let k = 0; k < 3; k++) expect(mid[k]).toBeCloseTo(pos[k], 6);
    // looking along +x with y up: the picture's right is +z... the card is in the plane x = 1 (the looking direction is its normal)
    for (const c of [bl, br, tr, tl]) expect(c[0]).toBeCloseTo(1, 6);
    expect(tr[1]).toBeGreaterThan(bl[1]); // up is up
    expect(Math.hypot(br[0] - bl[0], br[1] - bl[1], br[2] - bl[2])).toBeCloseTo(CARD_WIDTH, 6);
    const look = cardLooks(q);
    expect(look[0]).toBeCloseTo(1, 6);
    expect(look[1]).toBeCloseTo(0, 6);
  });
  it('the draw data holds the position, the two axes, the half sizes and the picture rectangle', () => {
    const s = new CardSet();
    const q = lookAtQuat([0, 1.4, 0], [0, 1.4, -3]);
    s.add(shot([0.5, 1.2, 0.1], q), thumb());
    const lists = s.drawLists();
    expect(lists.length).toBe(2); // one page and the plain list
    const d = lists[0].data;
    expect(lists[0].count).toBe(1);
    expect(d.length).toBe(INSTANCE_FLOATS);
    expect([d[0], d[1], d[2]].map((x) => +x.toFixed(6))).toEqual([0.5, 1.2, 0.1]);
    // looking along -z with no turn: the picture's right is +x and up is +y
    expect([d[3], d[4], d[5]].map((x) => Math.abs(+x.toFixed(6)))).toEqual([1, 0, 0]);
    expect([d[6], d[7], d[8]].map((x) => +x.toFixed(6))).toEqual([0, 1, 0]);
    expect(d[9]).toBeGreaterThan(0.04);
    expect(d[11]).toBeGreaterThan(0);
    expect(d[13]).toBeGreaterThan(d[11]);
    expect(d[14]).toBeGreaterThan(d[12]);
    expect(lists[1].count).toBe(0);
  });
});

describe('the thumbnail atlas', () => {
  it('fills slot after slot and makes a new page of 64 only when the first is full', () => {
    const s = new CardSet();
    expect(s.pages).toBe(0);
    for (let i = 0; i < PAGE_SLOTS; i++) s.add(shot(), thumb());
    expect(s.pages).toBe(1);
    s.add(shot(), thumb());
    expect(s.pages).toBe(2);
    expect(s.cards[0]).toMatchObject({ page: 0, slot: 0 });
    expect(s.cards[63]).toMatchObject({ page: 0, slot: 63 });
    expect(s.cards[64]).toMatchObject({ page: 1, slot: 0 });
    expect(s.stats()).toEqual({ photos: 65, textured: 65, pages: 2, bytes: 2 * PAGE_SIZE * PAGE_SIZE * 4 });
  });

  it('cells do not overlap and the picture rectangle stays inside its own cell', () => {
    const s = new CardSet();
    for (let i = 0; i < 70; i++) s.add(shot(), thumb(54, 96));
    const seen = new Set<string>();
    for (const c of s.cards) {
      const key = `${c.page}/${c.slot}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      const [u0, v0, u1, v1] = s.rectOf(c);
      const o = CardSet.cellOrigin(c.slot);
      expect(u0).toBeGreaterThan(o.x / PAGE_SIZE);
      expect(u1).toBeLessThan((o.x + ATLAS_CELL) / PAGE_SIZE);
      expect(v0).toBeGreaterThan(o.y / PAGE_SIZE);
      expect(v1).toBeLessThan((o.y + ATLAS_CELL) / PAGE_SIZE);
    }
  });

  it('stops at the cap: later photos get plain coloured cards and no memory', () => {
    const s = new CardSet(130);
    for (let i = 0; i < 140; i++) s.add(shot(), thumb(8, 8));
    expect(s.stats().textured).toBe(130);
    expect(s.stats().pages).toBe(3);
    expect(s.cards.filter((c) => c.page < 0).length).toBe(10);
    expect(s.drawLists()[3].count).toBe(10); // the plain list
    expect(s.drawLists().slice(0, 3).reduce((n, l) => n + l.count, 0)).toBe(130);
    expect(new CardSet().maxTextured).toBe(MAX_TEXTURED);
    expect(MAX_TEXTURED * ATLAS_CELL * ATLAS_CELL * 4).toBeLessThan(10 * 1024 * 1024); // under 10 MB at the cap
  });

  it('a card made without a picture is plain, and gets its picture when it arrives', () => {
    const s = new CardSet();
    const i = s.add(shot());
    expect(s.cards[i].page).toBe(-1);
    expect(s.pages).toBe(0);
    expect(s.drawLists()[0].count).toBe(1); // in the plain list (the only one: no page yet)
    expect(s.attachThumb(i, thumb())).toBe(true);
    expect(s.cards[i].page).toBe(0);
    expect(s.attachThumb(i, thumb())).toBe(false); // only once
    expect(s.drawLists()[0].count).toBe(1);
    expect(s.drawLists()[1].count).toBe(0);
  });

  it('refuses a picture that does not fit a cell or is too short', () => {
    const s = new CardSet();
    const i = s.add(shot());
    expect(s.attachThumb(i, { w: 200, h: 10, data: new Uint8Array(200 * 10 * 4) })).toBe(false);
    expect(s.attachThumb(i, { w: 10, h: 10, data: new Uint8Array(10) })).toBe(false);
    expect(s.cards[i].page).toBe(-1);
  });

  it('hands the uploads out a few at a time, once each', () => {
    const s = new CardSet();
    for (let i = 0; i < 10; i++) s.add(shot(), thumb());
    expect(s.pendingUploads).toBe(10);
    expect(s.takeUploads(4).length).toBe(4);
    expect(s.takeUploads(4).length).toBe(4);
    expect(s.takeUploads(4).map((u) => u.slot)).toEqual([8, 9]);
    expect(s.takeUploads(4)).toEqual([]);
  });

  it('150 photos take 3 pages (7 MB) and the draw lists are rebuilt only when something changed', () => {
    const s = new CardSet();
    for (let i = 0; i < 150; i++) s.add(shot([i * 0.01, 1.4, 0]), thumb());
    expect(s.pages).toBe(3);
    expect(s.stats().bytes).toBeLessThan(8 * 1024 * 1024);
    const a = s.drawLists();
    expect(s.drawLists()).toBe(a);
    s.add(shot());
    expect(s.drawLists()).not.toBe(a);
  });
});

describe('cards near the phone fade out', () => {
  it('gone at the phone, full from 35 cm, about half at 25 cm', () => {
    expect(cardFade(0)).toBe(0);
    expect(cardFade(0.15)).toBe(0);
    expect(cardFade(0.35)).toBe(1);
    expect(cardFade(2)).toBe(1);
    expect(cardFade(0.25)).toBeCloseTo(0.5, 6);
    let last = -1;
    for (let d = 0; d <= 0.4; d += 0.02) {
      expect(cardFade(d)).toBeGreaterThanOrEqual(last);
      last = cardFade(d);
    }
  });
});
