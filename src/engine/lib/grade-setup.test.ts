import { describe, expect, it } from 'vitest';
import { harness } from '../testing';
import { GRADE_CHAIN } from './grade-setup';

describe('Grade this: the four nodes start neutral', () => {
  it('each node passes a picture through unchanged with its default settings', async () => {
    const t = await harness();
    const image = t.fromFn(32, 8, (x, y) => [x * 8, 255 - x * 8, (y * 30) % 256, 255]);
    const a = await t.pixels(image);
    for (const type of GRADE_CHAIN) {
      const b = await t.pixels((await t.run(type, {}, { image })).image as never);
      let worst = 0;
      for (let i = 0; i < a.data.length; i++) worst = Math.max(worst, Math.abs(a.data[i] - b.data[i]));
      expect(worst, type).toBeLessThanOrEqual(2);
    }
  });
});
