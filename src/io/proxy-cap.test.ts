import { describe, expect, it } from 'vitest';
import { lowerProxyCap, MIN_MEMORY_CAP } from './proxy-cap';

describe('lowerProxyCap', () => {
  it('lowers by 30 % per error, which is how a fixed Full preview ended up at about 35 %', () => {
    let cap = 1;
    cap = lowerProxyCap(cap, 1);
    expect(cap).toBeCloseTo(0.7);
    cap = lowerProxyCap(cap, cap);
    cap = lowerProxyCap(cap, cap);
    expect(Math.round(cap * 100)).toBe(34);
  });
  it('never goes below a quarter and never raises the cap', () => {
    expect(lowerProxyCap(0.3, 0.3)).toBe(MIN_MEMORY_CAP);
    expect(lowerProxyCap(0.4, 1)).toBe(0.4);
  });
});
