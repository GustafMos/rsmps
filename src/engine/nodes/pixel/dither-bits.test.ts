import { expect, it } from 'vitest';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';

it('Bits per color keeps each channel on 2^bits steps and keeps the average tone', async () => {
  const t = await harness();
  const flat = t.solid(16, 16, [102, 140, 178, 255]);
  const out = await t.pixels((await t.run('dither', { mode: 'bits', bits: 2, algorithm: 'bayer-4' }, { image: flat })).image as ImageValue);
  const levels = new Set<number>();
  const mean = [0, 0, 0];
  for (let i = 0; i < out.data.length; i += 4) for (let c = 0; c < 3; c++) (levels.add(out.data[i + c]), (mean[c] += out.data[i + c] / (out.data.length / 4)));
  expect([...levels].every((v) => v % 85 === 0)).toBe(true);
  for (const [c, want] of [102, 140, 178].entries()) expect(Math.abs(mean[c] - want)).toBeLessThan(12);
});
