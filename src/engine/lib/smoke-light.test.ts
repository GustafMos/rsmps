import { describe, expect, it } from 'vitest';
import { smokePhase } from './smoke-light';

describe('smokePhase', () => {
  it('is 1 for light from the front or the side and about 6.9 straight behind', () => {
    expect(smokePhase(-1)).toBe(1);
    expect(smokePhase(0)).toBe(1);
    expect(smokePhase(1)).toBeCloseTo(6.85, 2);
  });
});
