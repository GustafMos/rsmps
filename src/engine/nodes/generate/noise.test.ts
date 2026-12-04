import { expect, it } from 'vitest';
import { harness } from '../../testing';

it('noise with no pictures wired mixes its two colors', async () => {
  const t = await harness();
  const out = await t.run('noise', { colorA: [1, 0, 0, 1], colorB: [1, 0, 0, 1] }, { size: t.solid(16, 16, [0, 0, 0, 255]) });
  const px = await t.pixels(out.image as never);
  expect(px.at(8, 8).slice(0, 3)).toEqual([255, 0, 0]);
});

it('pictures wired into Color A and Color B color the noise pixel by pixel', async () => {
  const t = await harness();
  const pic = t.fromFn(32, 32, (x) => (x < 16 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const out = await t.run('noise', {}, { size: t.solid(32, 32, [0, 0, 0, 255]), colorA: pic, colorB: pic });
  const px = await t.pixels(out.image as never);
  expect(px.at(4, 16).slice(0, 3)).toEqual([255, 0, 0]);
  expect(px.at(28, 16).slice(0, 3)).toEqual([0, 0, 255]);
});
