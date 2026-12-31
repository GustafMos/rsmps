import { describe, expect, it } from 'vitest';
import { decodersToClose } from './decoder-budget';

const r = (askedAt: number, open = true) => ({ askedAt, open });

describe('video decoder budget', () => {
  it('closes nothing under the limit', () => {
    expect(decodersToClose([r(0), r(1), r(2, false)], 9000, 2)).toEqual([]);
  });
  it('closes the ones asked longest ago, never one in use', () => {
    const list = [r(5000), r(100), r(9900), r(200), r(9800)];
    expect(decodersToClose(list, 10000, 2).map((x) => x.askedAt)).toEqual([100, 200, 5000]);
    expect(decodersToClose([r(9900), r(9950), r(9960)], 10000, 1)).toEqual([]);
  });
});
