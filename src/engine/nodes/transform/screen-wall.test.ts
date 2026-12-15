import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { readScreens, type WallScreen } from '../../lib/wall-layout';
import { wallSummary } from './screen-wall.node';

const W = 128;
const H = 128;
const screen = (id: string, x0: number, y0: number, x1: number, y1: number, extra: Partial<WallScreen> = {}): WallScreen => ({
  id, name: id, code: 0, quad: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], w: 390, h: 844, on: true, ...extra,
});

describe('screen-wall node', () => {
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
    expect(wallSummary({ screens: [screen('a', 0, 0, 1, 1), screen('b', 0, 0, 1, 1), screen('c', 0, 0, 1, 1, { found: false })] })).toBe('3 screens · 1 not found in the photo');
  });
  it('readScreens keeps found: false and drops junk', () => {
    const l = readScreens([{ id: 'a', found: false }, 5]);
    expect(l).toHaveLength(1);
    expect(l[0].found).toBe(false);
  });
});
