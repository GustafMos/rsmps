import { describe, expect, it } from 'vitest';
import { scrubPosition } from './keying';

describe('scrubPosition', () => {
  it('is inside the bar at the length, and 1 far past the end', () => {
    expect(scrubPosition(3, 10)).toBeCloseTo(0.35);
    expect(scrubPosition(9, 10)).toBeCloseTo(0.95); // last frame: still under 1
    expect(scrubPosition(10, 10)).toBe(1);
    expect(scrubPosition(999, 10)).toBe(1);
  });
});
