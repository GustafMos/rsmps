import { expect, it } from 'vitest';
import { harness } from '../../testing';

it('a picture wired into Core and Outer color tints the light pixel by pixel', async () => {
  const t = await harness();
  const pic = t.fromFn(64, 64, (x) => (x < 32 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const out = await t.run(
    'light-leak',
    { look: 'custom', only: true, animated: false, amount: 4, size: 2, count: 4, duty: 1 },
    { image: t.solid(64, 64, [0, 0, 0, 255]), core: pic, rim: pic },
  );
  const px = await t.pixels(out.image as never);
  const l = px.at(8, 32);
  const r = px.at(56, 32);
  expect(l[0]).toBeGreaterThan(20);
  expect(l[0]).toBeGreaterThan(l[2]);
  expect(r[2]).toBeGreaterThan(20);
  expect(r[2]).toBeGreaterThan(r[0]);
});
