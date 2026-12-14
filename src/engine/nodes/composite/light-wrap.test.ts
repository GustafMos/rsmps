import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';

describe('light-wrap', () => {
  it('brightens the foreground edges only; the deep inside and the plain background stay as they are', async () => {
    const t = await harness();
    // a dark red square in the middle of a transparent picture, over a bright white background
    const fg = t.fromFn(64, 64, (x, y) => (x >= 16 && x < 48 && y >= 16 && y < 48 ? [50, 0, 0, 255] : [0, 0, 0, 0]));
    const bg = t.solid(64, 64, [255, 255, 255, 255]);
    const off = await t.pixels((await t.run('light-wrap', { width: 8, strength: 0 }, { foreground: fg, background: bg })).image as never);
    const on = await t.pixels((await t.run('light-wrap', { width: 8, strength: 1 }, { foreground: fg, background: bg })).image as never);
    // edge pixel inside the square: green rises (white light added); deep inside barely changes
    expect(on.at(17, 32)[1]).toBeGreaterThan(off.at(17, 32)[1] + 40);
    expect(Math.abs(on.at(32, 32)[1] - off.at(32, 32)[1])).toBeLessThan(25);
    expect(on.at(32, 32)[1]).toBeLessThan(on.at(17, 32)[1]);
    // outside the square: the background, untouched
    expect(on.at(4, 4)).toEqual(off.at(4, 4));
    expect(on.at(4, 4)[0]).toBe(255);
  });

  it('says what is missing', async () => {
    const { default: node } = await import('./light-wrap.node');
    expect(node.summary!(node.params as never, new Set())).toMatch(/Foreground/);
    expect(node.summary!({ width: 24, strength: 0.7 } as never, new Set(['foreground']))).toMatch(/Background/);
  });
});
