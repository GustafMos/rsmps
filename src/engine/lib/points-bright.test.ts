import { describe, expect, it } from 'vitest';
import { brightPointsFromPixels } from './points-bright';

describe('To Points: Brighter parts more', () => {
  it('puts many more points on the bright half than on the dark half, all inside the picture', () => {
    const w = 64, h = 64;
    const d = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set([x < 32 ? 0 : 255, x < 32 ? 0 : 255, x < 32 ? 0 : 255, 255], (y * w + x) * 4);
    const p = brightPointsFromPixels(d, w, h, 2);
    let left = 0, right = 0;
    for (let i = 0; i < p.count; i++) {
      const x = p.P[i * 3], y = p.P[i * 3 + 1];
      expect(Math.abs(x)).toBeLessThanOrEqual(2);
      expect(Math.abs(y)).toBeLessThanOrEqual(2);
      if (x < 0) left++; else right++;
    }
    expect(left).toBeGreaterThan(0); // dark parts still get a few
    expect(right).toBeGreaterThan(8 * left);
    // same picture, same points
    expect(brightPointsFromPixels(d, w, h, 2).count).toBe(p.count);
  });
  it('skips fully clear pixels', () => {
    const p = brightPointsFromPixels(new Uint8ClampedArray(16 * 16 * 4), 16, 16, 1);
    expect(p.count).toBe(0);
  });
});
