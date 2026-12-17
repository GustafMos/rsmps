import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { readScreens, type WallScreen } from '../../lib/wall-layout';
import { wallLiveSummary, wallSummary } from './screen-wall.node';
import { wallPictureSize } from '../../lib/wall-picture';

const W = 128;
const H = 128;
const screen = (id: string, x0: number, y0: number, x1: number, y1: number, extra: Partial<WallScreen> = {}): WallScreen => ({
  id, name: id, code: 0, quad: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], w: 390, h: 844, on: true, ...extra,
});

describe('wall picture (what the screens get)', () => {
  it('is sized by the wall shape and the quality, with even sides', () => {
    expect(wallPictureSize(16 / 9, 1920)).toEqual({ width: 1920, height: 1080 });
    expect(wallPictureSize(0.5, 1920)).toEqual({ width: 960, height: 1920 });
    expect(wallPictureSize(1, 1280)).toEqual({ width: 1280, height: 1280 });
    expect(wallPictureSize(NaN, NaN)).toEqual({ width: 1920, height: 1080 });
  });
  // the picture: left half red, right half blue, so a crop or a squeeze can be told apart; top-to-bottom marks (green top row band)
  const stripes = (t: Awaited<ReturnType<typeof harness>>, w: number, h: number) =>
    t.fromFn(w, h, (x, y) => (y < h / 8 ? [0, 255, 0, 255] : x < w / 2 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  it('Fill crops the picture to the wall shape (the top and bottom are cut off for a wide wall)', async () => {
    const t = await harness();
    const src = stripes(t, 128, 128);
    const out = (await t.run('screen-wall', { guides: false, aspect: 2, quality: '1280', fit: 'fill' }, { image: src })).wall as never as { width: number; height: number };
    expect([out.width, out.height]).toEqual([1280, 640]);
    const px = await t.pixels(out as never);
    // 128x128 -> cover 128x64: the middle 64 rows of the source. The green band (rows 0..15) is gone, red and blue halves stay.
    expect(px.at(100, 20)).toEqual([255, 0, 0, 255]);
    expect(px.at(1200, 20)).toEqual([0, 0, 255, 255]);
    expect(px.at(100, 610)).toEqual([255, 0, 0, 255]);
  });
  it('Stretch squeezes the whole picture into the wall shape (the top band stays)', async () => {
    const t = await harness();
    const src = stripes(t, 128, 128);
    const out = (await t.run('screen-wall', { guides: false, aspect: 2, quality: '1280', fit: 'stretch' }, { image: src })).wall as never as { width: number; height: number };
    expect([out.width, out.height]).toEqual([1280, 640]);
    const px = await t.pixels(out as never);
    expect(px.at(100, 20)).toEqual([0, 255, 0, 255]);
    expect(px.at(100, 400)).toEqual([255, 0, 0, 255]);
  });
});

describe('screen-wall node', () => {
  it('the live line says how many screens are in and how many show the picture', () => {
    expect(wallLiveSummary([], 0, 0)).toBe('No screens yet: scan the QR code on each device');
    expect(wallLiveSummary([], 5, 4)).toBe('5 screens · 4 showing the picture');
    expect(wallLiveSummary([], 1, 0)).toBe('1 screen · none showing the picture yet');
  });
  it('with Show Screens on, the outline of a screen is drawn on its edge; the middle of the picture is kept', async () => {
    const t = await harness();
    const src = t.solid(W, H, [0, 0, 255, 255]);
    const screens = [screen('a', 0.25, 0.25, 0.75, 0.75)];
    const out = await t.pixels((await t.run('screen-wall', { screens, guides: true }, { image: src })).image as never);
    // somewhere within 2 px of the left edge (x = 32) on the middle row the line is amber
    let amber = false;
    for (let x = 30; x <= 34; x++) {
      const p = out.at(x, 64);
      if (p[0] > 200 && p[1] > 150 && p[2] < 120) amber = true;
    }
    expect(amber).toBe(true);
    expect(out.at(96, 100)).toEqual([0, 0, 255, 255]);
    expect(out.at(2, 2)).toEqual([0, 0, 255, 255]);
  });
  it('with Show Screens off, or with no screens, the picture goes through unchanged', async () => {
    const t = await harness();
    const src = t.solid(W, H, [10, 20, 30, 255]);
    const screens = [screen('a', 0.25, 0.25, 0.75, 0.75)];
    expect((await t.run('screen-wall', { screens, guides: false }, { image: src })).image).toBe(src);
    expect((await t.run('screen-wall', { screens: [], guides: true }, { image: src })).image).toBe(src);
    expect((await t.run('screen-wall', { screens: [screen('a', 0.25, 0.25, 0.75, 0.75, { on: false })], guides: true }, { image: src })).image).toBe(src);
  });
  it('a screen that was not found is not drawn', async () => {
    const t = await harness();
    const src = t.solid(W, H, [10, 20, 30, 255]);
    expect((await t.run('screen-wall', { screens: [screen('a', 0.25, 0.25, 0.75, 0.75, { found: false })], guides: true }, { image: src })).image).toBe(src);
  });
  it('the summary says what the node is doing or missing', () => {
    expect(wallSummary({ screens: [] })).toBe('No screens yet: drop a photo of the screens');
    expect(wallSummary({ screens: Array.from({ length: 5 }, (_, i) => screen(`s${i}`, 0, 0, 1, 1)) })).toBe('5 screens');
    expect(wallSummary({ screens: [screen('a', 0, 0, 1, 1)] })).toBe('1 screen');
    expect(wallSummary({ screens: [screen('a', 0, 0, 1, 1), screen('b', 0, 0, 1, 1, { wired: true }), screen('c', 0, 0, 1, 1, { wired: true })] })).toBe('3 screens · 2 wired');
    expect(wallSummary({ screens: [screen('a', 0, 0, 1, 1), screen('b', 0, 0, 1, 1), screen('c', 0, 0, 1, 1, { found: false })] })).toBe('3 screens · 1 not found in the photo');
  });
  it('readScreens keeps found: false and drops junk', () => {
    const l = readScreens([{ id: 'a', found: false }, 5]);
    expect(l).toHaveLength(1);
    expect(l[0].found).toBe(false);
  });
});
