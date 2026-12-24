import { describe, expect, it } from 'vitest';
import { isItalic } from '../../io/font-style';
import { fadeAt } from './title-draw';
import { fitLines } from './title-fit';

describe('words that fit', () => {
  it('keeps the size when there is room', () => {
    expect(fitLines(['one', 'two'], [30, 30], 10, 100, 1)).toEqual({ scale: 1, lines: ['one two'] });
  });
  it('shrinks to one line, or wraps on the lines allowed', () => {
    const one = fitLines(['alpha', 'beta'], [100, 100], 20, 110, 1);
    expect(one.lines).toEqual(['alpha beta']);
    expect(one.scale * 220).toBeLessThanOrEqual(110);
    expect(fitLines(['alpha', 'beta'], [100, 100], 20, 110, 2)).toEqual({ scale: 1, lines: ['alpha', 'beta'] });
  });
  it('never shows two words at once on the way to the next', () => {
    expect(fadeAt(0)).toEqual({ second: false, alpha: 1 });
    expect(fadeAt(0.3)).toEqual({ second: false, alpha: 1 });
    expect(fadeAt(0.7).second).toBe(true);
    expect(fadeAt(0.7).alpha).toBe(1);
    expect(fadeAt(0.5).alpha).toBeCloseTo(0.6);
  });
});

describe('italic font files', () => {
  /** A font that is only a `head` table with the given macStyle. */
  const sfnt = (macStyle: number) => {
    const b = new Uint8Array(12 + 16 + 54);
    const v = new DataView(b.buffer);
    v.setUint32(0, 0x00010000);
    v.setUint16(4, 1);
    v.setUint32(12, 0x68656164);
    v.setUint32(20, 28);
    v.setUint16(28 + 44, macStyle);
    return b;
  };
  it('reads the font tables, else the name', () => {
    expect(isItalic('a.ttf', sfnt(2))).toBe(true);
    expect(isItalic('a-italic.ttf', sfnt(0))).toBe(false);
    expect(isItalic('serif-500-italic.woff2', new Uint8Array(40))).toBe(true);
    expect(isItalic('serif-800.woff2', new Uint8Array(40))).toBe(false);
  });
});
