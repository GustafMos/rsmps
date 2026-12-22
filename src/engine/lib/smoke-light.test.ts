import { describe, expect, it } from 'vitest';
import { keepHue, smokePhase } from './smoke-light';

describe('smokePhase', () => {
  it('is 1 for light from the front or the side and about 6.9 straight behind', () => {
    expect(smokePhase(-1)).toBe(1);
    expect(smokePhase(0)).toBe(1);
    expect(smokePhase(1)).toBeCloseTo(6.85, 2);
  });
});

describe('keepHue', () => {
  it('leaves soft light alone and holds strong light at its own colour', () => {
    expect(keepHue([0.6, 0.2, 0.1])).toEqual([0.6, 0.2, 0.1]);
    const [r, g, b] = keepHue([20, 10, 2]);
    expect(r).toBeCloseTo(1.5, 3);
    expect(g / r).toBeCloseTo(0.5, 6);
    expect(b / r).toBeCloseTo(0.1, 6);
  });
});
