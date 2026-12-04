import { describe, expect, it } from 'vitest';
import { graphOverDefault } from './graphOver';

describe('graphOverDefault', () => {
  it('follows the saved choice', () => {
    expect(graphOverDefault(true, false)).toBe(true);
    expect(graphOverDefault(false, true)).toBe(false);
  });
  it('defaults to on for touch and off for a mouse', () => {
    expect(graphOverDefault(undefined, true)).toBe(true);
    expect(graphOverDefault(undefined, false)).toBe(false);
  });
});
