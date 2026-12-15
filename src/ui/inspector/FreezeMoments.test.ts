import { describe, expect, it } from 'vitest';
import { momentLabel, withMoment } from './FreezeMoments';

describe('Freeze now moments', () => {
  it('adds the play-head time, sorted, and refuses a moment that is already there', () => {
    expect(withMoment([0, 2], 1.04)).toEqual([0, 1.04, 2]);
    expect(withMoment([0, 1.04], 1.041)).toBeNull();
    expect(withMoment([], -1)).toEqual([0]);
    expect(withMoment(Array.from({ length: 24 }, (_, i) => i), 30)).toBeNull();
  });
  it('writes seconds with two decimals', () => {
    expect(momentLabel(1.04)).toBe('1.04 s');
    expect(momentLabel(12)).toBe('12.00 s');
  });
});
