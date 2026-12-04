import { expect, it } from 'vitest';
import { harness } from '../../testing';

it('pictures wired into Color A, Color B and Edge color paint the pattern pixel by pixel', async () => {
  const t = await harness();
  const pic = t.fromFn(32, 32, (x) => (x < 16 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const out = await t.run('reaction-diffusion', { edgeWidth: 0 }, { size: t.solid(32, 32, [0, 0, 0, 255]), colorA: pic, colorB: pic, edge: pic });
  const px = await t.pixels(out.image as never);
  expect(px.at(4, 16).slice(0, 3)).toEqual([255, 0, 0]);
  expect(px.at(28, 16).slice(0, 3)).toEqual([0, 0, 255]);
});
