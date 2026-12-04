import { expect, it } from 'vitest';
import { harness } from '../../testing';

it('a picture wired into Background paints the sky around the bulb pixel by pixel', async () => {
  const t = await harness();
  const pic = t.fromFn(64, 64, (x) => (x < 32 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const out = await t.run('mandelbulb', { resolution: 'full' }, { size: t.solid(64, 64, [0, 0, 0, 255]), background: pic });
  const px = await t.pixels(out.image as never);
  const l = px.at(2, 4);
  const r = px.at(61, 4);
  expect(l[0]).toBeGreaterThan(l[2] + 100);
  expect(r[2]).toBeGreaterThan(r[0] + 100);
});

it('Background alpha 0 stays transparent around the bulb', async () => {
  const t = await harness();
  const out = await t.run('mandelbulb', { resolution: 'full', background: [0, 0, 0, 0] }, { size: t.solid(32, 32, [0, 0, 0, 255]) });
  const px = await t.pixels(out.image as never);
  expect(px.at(1, 1)[3]).toBe(0);
});
