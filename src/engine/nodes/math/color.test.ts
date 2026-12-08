import { expect, it } from 'vitest';
import { harness } from '../../testing';

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());

it('Color gives a picture the size of the picture wired into Size from', async () => {
  const t = await H();
  const out = await t.run('color', { color: [1, 0, 0, 1] }, { size: t.solid(20, 10, [0, 0, 0, 255]) });
  expect(out.color).toEqual([1, 0, 0, 1]);
  const img = out.image as { width: number; height: number };
  expect([img.width, img.height]).toEqual([20, 10]);
  expect((await t.pixels(out.image as never)).at(3, 3)).toEqual([255, 0, 0, 255]);
});

it('Color without Size from makes no extra picture (old projects unchanged)', async () => {
  const t = await H();
  const out = await t.run('color', { color: [0, 1, 0, 1] }, {});
  expect(out.color).toEqual([0, 1, 0, 1]);
  expect(out.image ?? null).toBeNull();
});
