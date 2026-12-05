import { describe, expect, it } from 'vitest';
import { buildTextStrip, rasterPad, textStart, type Raster } from './path-text';

const SIZE = 20;
const pad = rasterPad(SIZE);
/** Every letter is a solid block 10 wide (plus the host's padding), 14 tall. */
const raster: Raster = () => ({ data: new Uint8ClampedArray((10 + 2 * pad) * (14 + 2 * pad) * 4).fill(255), width: 10 + 2 * pad, height: 14 + 2 * pad });

describe('path-text', () => {
  it('lays letters side by side with the spacing between them; spaces are a gap', () => {
    const a = buildTextStrip(raster, { text: 'ab', font: 'x', sizePx: SIZE, weight: 700, italic: false, spacing: 0 })!;
    expect(a.length).toBeCloseTo(20, 4);
    expect(a.width).toBe(Math.ceil(20 + 2 * pad));
    const b = buildTextStrip(raster, { text: 'ab', font: 'x', sizePx: SIZE, weight: 700, italic: false, spacing: 6 })!;
    expect(b.length).toBeCloseTo(26, 4);
    const c = buildTextStrip(raster, { text: 'a b', font: 'x', sizePx: SIZE, weight: 700, italic: false, spacing: 0 })!;
    expect(c.length).toBeCloseTo(20 + SIZE * 0.3, 4);
  });

  it('nothing to write gives no strip', () => {
    expect(buildTextStrip(raster, { text: '   ', font: 'x', sizePx: SIZE, weight: 700, italic: false, spacing: 0 })).toBeNull();
    expect(buildTextStrip(() => null, { text: 'a', font: 'x', sizePx: SIZE, weight: 700, italic: false, spacing: 0 })).toBeNull();
  });

  it('where the text starts: a loop wraps, a line slides so 1 = ends at the end, scrolling comes back to its start', () => {
    const o = { offset: 0.25, laps: 0, phase: 0, closed: true, pathLen: 400, textLen: 100 };
    expect(textStart(o)).toBeCloseTo(100, 6);
    expect(textStart({ ...o, offset: 1.25 })).toBeCloseTo(100, 6);
    expect(textStart({ ...o, closed: false, offset: 1 })).toBeCloseTo(300, 6);
    expect(textStart({ ...o, closed: false, textLen: 500, offset: 1 })).toBe(0);
    expect(textStart({ ...o, laps: 2, phase: 0.5 })).toBeCloseTo(textStart({ ...o, laps: 0, offset: 0.25 }), 6);
    const line = { ...o, closed: false, laps: 1, offset: 0 };
    expect(textStart({ ...line, phase: 0 })).toBeCloseTo(textStart({ ...line, phase: 1 }), 6);
    expect(textStart({ ...line, phase: 0.5 })).toBeCloseTo(300, 6);
  });
});
