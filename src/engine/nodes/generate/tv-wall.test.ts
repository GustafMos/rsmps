import { expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';

it('tmp look', async () => {
  const t = await harness();
  for (const [name, params, size] of [
    ['a', {}, { width: 960, height: 600 }],
    ['b', { open: 1 }, { width: 960, height: 600 }],
    ['c', { open: 0.5, hover: 0 }, { width: 960, height: 600 }],
    ['d', {}, { width: 390, height: 844 }],
  ] as const) {
    const img = (await t.run('tv-wall', params, {}, { project: size })).image as ImageValue;
    const px = await t.pixels(img);
    writeFileSync(`/tmp/work/show/${name}.raw`, Buffer.from((px as unknown as { data: Uint8Array }).data));
    expect(px.width).toBe(size.width);
  }
}, 90000);
