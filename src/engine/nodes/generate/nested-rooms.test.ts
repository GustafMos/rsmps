import { expect, it } from 'vitest';
import { harness } from '../../testing';

it('three made-up rooms show with nothing wired', async () => {
  const t = await harness();
  const out = await t.run('nested-rooms', {}, {});
  const px = await t.pixels(out.image as never);
  expect(px.at(32, 32)[3]).toBe(255);
});
