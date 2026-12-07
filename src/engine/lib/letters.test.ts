import { describe, expect, it } from 'vitest';
import { colorFx, composeLetters, cursorOf, layoutLetters, letterFx, offsetFx, writeOnAlpha, type LetterInfo } from './letters';
import type { LetterEffect } from '../types';

/** fake rasteriser: every letter is a solid 10px-wide box (plus the rasteriser's padding) */
const SIZE = 20;
const PAD = Math.ceil(SIZE * 0.15) + 2; // 5
const raster = (s: { text: string }) => {
  const w = 10 + 2 * PAD;
  const h = SIZE + 2 * PAD;
  void s;
  return { data: new Uint8ClampedArray(w * h * 4).fill(255), width: w, height: h };
};
const base = { font: 'x', sizePx: SIZE, weight: 400, italic: false, align: 'left' as const, lineHeight: 1.2, maxWidthPx: 0, letterSpacing: 0, wordSpacing: 0 };
const info = (index: number, count = 5, word = 0, wordCount = 1, line = 0, lineCount = 1): LetterInfo => ({ index, count, word, wordCount, line, lineCount });

describe('layoutLetters', () => {
  it('puts letters side by side, spaces are gaps, spaces are not letters', () => {
    const l = layoutLetters(raster, { ...base, text: 'ab c' })!;
    expect(l.glyphs.map((g) => g.x)).toEqual([0, 10, 10 + 10 + 6]);
    expect(l.glyphs.map((g) => g.word)).toEqual([0, 0, 1]);
    expect(l.glyphs[2].count).toBe(3);
  });
  it('letter spacing adds a gap between letters only (not after the last)', () => {
    const l = layoutLetters(raster, { ...base, text: 'abc', letterSpacing: 4 })!;
    expect(l.glyphs.map((g) => g.x)).toEqual([0, 14, 28]);
    expect(l.width).toBe(38);
  });
  it('word spacing widens only the spaces; centre align centres each line', () => {
    const l = layoutLetters(raster, { ...base, text: 'a b', wordSpacing: 10, align: 'center' })!;
    expect(l.glyphs[1].x - l.glyphs[0].x).toBe(10 + 6 + 10);
    expect(l.glyphs[0].x).toBe(-l.width / 2);
  });
  it('wraps at the max width and breaks at newlines', () => {
    const l = layoutLetters(raster, { ...base, text: 'aaa bbb', maxWidthPx: 40 })!;
    expect(l.glyphs.map((g) => g.line)).toEqual([0, 0, 0, 1, 1, 1]);
    const m = layoutLetters(raster, { ...base, text: 'a\nb' })!;
    expect(m.glyphs.map((g) => g.line)).toEqual([0, 1]);
    expect(m.glyphs[1].y - m.glyphs[0].y).toBeCloseTo(SIZE * 1.2);
  });
  it('empty text gives no layout', () => expect(layoutLetters(raster, { ...base, text: '  ' })).toBeNull());
});

const wo = (o: Partial<Extract<LetterEffect, { type: 'write-on' }>> = {}): Extract<LetterEffect, { type: 'write-on' }> => ({ type: 'write-on', mode: 'speed', progress: 0, speed: 2, seconds: 0, delay: 0, by: 'letter', soft: 0, cursor: false, ...o });
describe('Write On', () => {
  it('reveals letters at the speed', () => {
    const at = (seconds: number) => [0, 1, 2, 3, 4].map((i) => writeOnAlpha(wo({ seconds }), info(i)));
    expect(at(0)).toEqual([0, 0, 0, 0, 0]);
    expect(at(1)).toEqual([1, 1, 0, 0, 0]);
    expect(at(10)).toEqual([1, 1, 1, 1, 1]);
  });
  it('waits for the delay', () => expect(writeOnAlpha(wo({ seconds: 1, delay: 1 }), info(0))).toBe(0));
  it('progress mode: 0 shows nothing and 1 shows everything', () => {
    expect([0, 4].map((i) => writeOnAlpha(wo({ mode: 'progress', progress: 0 }), info(i)))).toEqual([0, 0]);
    expect([0, 4].map((i) => writeOnAlpha(wo({ mode: 'progress', progress: 1, soft: 0.5 }), info(i)))).toEqual([1, 1]);
  });
  it('by word reveals whole words; fade gives in-between values', () => {
    const e = wo({ by: 'word', seconds: 1 }); // 2 words/s -> words 0 and 1
    expect(writeOnAlpha(e, info(0, 6, 1, 3))).toBe(1);
    expect(writeOnAlpha(e, info(5, 6, 2, 3))).toBe(0);
    const a = writeOnAlpha(wo({ soft: 1, seconds: 1 }), info(1));
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(1);
  });
  it('the cursor follows the last shown letter and blinks once everything is shown', () => {
    const fx = (n: number) => Array.from({ length: 3 }, (_, i) => ({ fx: { alpha: i < n ? 1 : 0 } as never }));
    expect(cursorOf([wo()], fx(1))).toBeNull();
    expect(cursorOf([wo({ cursor: true })], fx(2))).toEqual({ after: 1, on: true });
    expect(cursorOf([wo({ cursor: true, seconds: 0.75 })], fx(3))).toEqual({ after: 2, on: false });
  });
});

const off = (o: Partial<Extract<LetterEffect, { type: 'offset' }>> = {}): Extract<LetterEffect, { type: 'offset' }> => ({ type: 'offset', vary: 'same', x: 3, y: 4, rotate: 10, scale: 2, seed: 1, rate: 1, waveLength: 4, seconds: 0, ...o });
describe('Letter Offset', () => {
  it('same: every letter moves the same', () => {
    expect(offsetFx(off(), info(0))).toEqual({ dx: 3, dy: 4, rot: 10, scale: 2 });
    expect(offsetFx(off(), info(3))).toEqual(offsetFx(off(), info(0)));
  });
  it('random: differs per letter, repeatable, changes with the seed, stays within the amount; still when rate is 0', () => {
    const r = (i: number, o = {}) => offsetFx(off({ vary: 'random', rate: 0, ...o }), info(i));
    expect(r(0)).toEqual(r(0));
    expect(r(0)).not.toEqual(r(1));
    expect(r(0)).not.toEqual(r(0, { seed: 2 }));
    for (let i = 0; i < 20; i++) expect(Math.abs(r(i).dx)).toBeLessThanOrEqual(3);
    expect(offsetFx(off({ vary: 'random', rate: 0, seconds: 5 }), info(0))).toEqual(r(0));
    expect(offsetFx(off({ vary: 'random', rate: 2, seconds: 5 }), info(0))).not.toEqual(r(0));
  });
  it('wave: a sine along the letters that moves with time', () => {
    const w = (i: number, seconds = 0) => offsetFx(off({ vary: 'wave', seconds }), info(i)).dy;
    expect(w(0)).toBeCloseTo(0);
    expect(w(1)).toBeCloseTo(4); // quarter wave: waveLength 4
    expect(w(3)).toBeCloseTo(-4);
    expect(w(0, 0.25)).toBeCloseTo(-4); // rate 1 per second
  });
});

const col = (o: Partial<Extract<LetterEffect, { type: 'colors' }>> = {}): Extract<LetterEffect, { type: 'colors' }> => ({ type: 'colors', by: 'letter', mode: 'cycle', colors: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], seed: 1, speed: 0, seconds: 0, ...o });
describe('Letter Colors', () => {
  it('cycle takes turns, by letter / word / line', () => {
    expect([0, 1, 2, 3].map((i) => colorFx(col(), info(i)))).toEqual([[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 0, 0]]);
    expect(colorFx(col({ by: 'word' }), info(0, 5, 1, 3))).toEqual([0, 1, 0]);
    expect(colorFx(col({ by: 'word' }), info(4, 5, 1, 3))).toEqual([0, 1, 0]);
    expect(colorFx(col({ by: 'line' }), info(0, 5, 0, 1, 2, 3))).toEqual([0, 0, 1]);
  });
  it('speed shifts the cycle', () => expect(colorFx(col({ speed: 1, seconds: 1 }), info(0))).toEqual([0, 1, 0]));
  it('gradient runs from the first color at the first letter to the last at the last', () => {
    const g = col({ mode: 'gradient', colors: [[0, 0, 0], [1, 1, 1]] });
    expect(colorFx(g, info(0))).toEqual([0, 0, 0]);
    expect(colorFx(g, info(4))).toEqual([1, 1, 1]);
    expect(colorFx(g, info(2))![0]).toBeCloseTo(0.5);
  });
  it('random picks from the list, repeatably', () => {
    const r = (i: number) => colorFx(col({ mode: 'random' }), info(i))!;
    expect(r(2)).toEqual(r(2));
    const seen = new Set(Array.from({ length: 30 }, (_, i) => r(i).join()));
    expect(seen.size).toBe(3);
  });
});

describe('letterFx and composeLetters', () => {
  it('stacks effects in order: alpha multiplies, moves add, last color wins', () => {
    const fx = letterFx([wo({ seconds: 10 }), off({ x: 1, y: 2, rotate: 0, scale: 1 }), off({ x: 1, y: 2, rotate: 0, scale: 1 }), col({ colors: [[1, 0, 0]] }), col({ colors: [[0, 1, 0]] })], info(0));
    expect(fx).toEqual({ alpha: 1, dx: 2, dy: 4, rot: 0, scale: 1, color: [0, 1, 0] });
  });
  it('draws shown letters where the layout says, hidden ones not, colors baked in', () => {
    const l = layoutLetters(raster, { ...base, text: 'ab' })!;
    const all = composeLetters(l, [], { sizePx: SIZE })!;
    const one = composeLetters(l, [wo({ seconds: 0.25 })], { sizePx: SIZE })!;
    expect(all.width).toBeGreaterThan(one.width);
    const red = composeLetters(l, [col({ colors: [[1, 0, 0]] })], { sizePx: SIZE })!;
    const mid = (red.ay * red.width + red.ax + 2) * 4;
    expect([...red.data.slice(mid, mid + 4)]).toEqual([255, 0, 0, 255]);
    expect(composeLetters(l, [wo({ seconds: 0 })], { sizePx: SIZE })).toBeNull();
  });
  it('a moved letter moves the picture, and the anchor stays with the layout', () => {
    const l = layoutLetters(raster, { ...base, text: 'a' })!;
    const a = composeLetters(l, [], { sizePx: SIZE })!;
    const b = composeLetters(l, [off({ x: 0, y: 30, rotate: 0, scale: 1 })], { sizePx: SIZE })!;
    expect(b.ay).toBe(a.ay - 30); // the anchor is now 30px above the picture's top edge: the letter sits 30px lower
    expect(b.height).toBe(a.height);
  });
});
