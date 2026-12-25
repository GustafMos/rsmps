/** Stills of a live page: their order, cutting the file as it arrives, which two show and how. */
import { describe, expect, it } from 'vitest';
import { judge, SLOW_PICTURE_MS } from './pace';
import { cutter, pickStills, stillLooks, stillPair, stillsOrder } from './stills';

describe('stills', () => {
  it('are ordered by distance from the first section', () => {
    expect(stillsOrder(5, true)).toEqual([0, 1, 4, 2, 3]);
    expect(stillsOrder(6, true)).toEqual([0, 1, 5, 2, 4, 3]);
    expect(stillsOrder(4, false)).toEqual([0, 1, 2, 3]);
  });

  it('skips the file\'s own first bytes, however they arrive', () => {
    const file = new Uint8Array([9, 9, 9, 1, 2, 3]);
    const cut = cutter([2, 1], 3);
    const got = [...cut(file.subarray(0, 2)), ...cut(file.subarray(2))].map((p) => p.parts.flatMap((x) => [...x]));
    expect(got).toEqual([[1, 2], [3]]);
  });

  it('are cut out of the file as soon as their bytes are here, however the chunks fall', () => {
    const all = Uint8Array.from({ length: 12 }, (_, i) => i);
    const sizes = [3, 5, 4];
    for (const chunk of [1, 2, 3, 7, 12]) {
      const cut = cutter(sizes, 0);
      const got: number[][] = [];
      for (let at = 0; at < all.length; at += chunk) {
        for (const { slot, parts } of cut(all.subarray(at, at + chunk))) {
          expect(slot).toBe(got.length);
          got.push(parts.flatMap((p) => [...p]));
        }
        // nothing is held back once its last byte has arrived
        expect(got.length).toBe([3, 8, 12].filter((end) => end <= at + chunk).length);
      }
      expect(got).toEqual([[0, 1, 2], [3, 4, 5, 6, 7], [8, 9, 10, 11]]);
    }
  });

  it('are the two neighbours of a position, round or stopping at the ends', () => {
    expect(stillPair(0.5, 0.5, 5, true)).toEqual({ a: 0, b: 0, t: 0 });
    expect(stillPair(1.75, 0.5, 5, false)).toEqual({ a: 1, b: 2, t: 0.25 });
    expect(stillPair(0.25, 0.5, 5, true)).toEqual({ a: 4, b: 0, t: 0.75 });
    expect(stillPair(0.25, 0.5, 5, false)).toEqual({ a: 0, b: 0, t: 0 });
    expect(stillPair(4.9, 0.5, 5, false)).toEqual({ a: 4, b: 4, t: 0 });
    expect(stillPair(-5.5, 0.5, 5, true)).toEqual({ a: 4, b: 4, t: 0 });
  });

  it('show what has arrived: both, else the nearer one, else the last one stays', () => {
    const pair = { a: 1, b: 2, t: 0.25 };
    expect(pickStills(pair, () => true)).toEqual(pair);
    expect(pickStills(pair, (i) => i === 1)).toEqual({ a: 1, b: 1, t: 0 });
    expect(pickStills(pair, (i) => i === 2)).toBeNull();
  });

  it('slide on a page that turns up and down, and cross-fade otherwise', () => {
    expect(stillLooks(0.25, true).map((l) => l.transform)).toEqual(['translateY(-25%)', 'translateY(75%)']);
    expect(stillLooks(0.5, false).map((l) => l.opacity)).toEqual([1, 0.5]);
    expect(stillLooks(0, false)[1].opacity).toBe(0);
  });
});

describe('is this machine fast enough', () => {
  it('two timed pictures of a kind decide; one far too slow only sends it to the smaller size', () => {
    const slow = SLOW_PICTURE_MS + 50;
    expect(judge([])).toBe('more');
    expect(judge([30])).toBe('more');
    expect(judge([30, slow])).toBe('more');
    expect(judge([30, slow, 40])).toBe('fast');
    expect(judge([slow, 30, slow])).toBe('slow');
    expect(judge([SLOW_PICTURE_MS * 5], true)).toBe('slow');
    expect(judge([SLOW_PICTURE_MS * 5])).toBe('more');
  });
});
