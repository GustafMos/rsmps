import { expect, it } from 'vitest';
import { harness } from '../../testing';
import { resolutionDiff, scalable } from '../../lib/fx-testutil';

function scene(t: Awaited<ReturnType<typeof harness>>) {
  return t.fromFn(64, 64, (x, y) => {
    const n = ((x * 7 + y * 13) % 5) * 5;
    return x < 32 ? [200 + n / 2, 60 + n, 40, 255] : [30, 90 + n, 200 - n, 255];
  });
}

it('renders a painted picture and keeps the edge readable', async () => {
  const t = await harness();
  const px = await t.pixels((await t.run('brush-strokes', { size: 6 }, { image: scene(t) })).image as never);
  expect(px.at(8, 32)[0]).toBeGreaterThan(130);
  expect(px.at(8, 32)[2]).toBeLessThan(120);
  expect(px.at(56, 32)[2]).toBeGreaterThan(120);
  expect(px.at(56, 32)[0]).toBeLessThan(110);
});

it('keeps alpha and Mix 0 shows the original', async () => {
  const t = await harness();
  const sprite = t.fromFn(48, 48, (x, y) => (Math.hypot(x - 24, y - 24) < 12 ? [200, 30, 30, 255] : [0, 0, 0, 0]));
  const px = await t.pixels((await t.run('brush-strokes', { size: 5 }, { image: sprite })).image as never);
  expect(px.at(24, 24)[3]).toBe(255);
  expect(px.at(2, 2)[3]).toBe(0);
  const src = scene(t);
  const m0 = await t.pixels((await t.run('brush-strokes', { size: 5, mix: 0 }, { image: src })).image as never);
  const o = await t.pixels(src);
  expect(m0.at(10, 10)[0]).toBe(o.at(10, 10)[0]);
});

it('passes change the result', async () => {
  const t = await harness();
  const src = scene(t);
  const a = await t.pixels((await t.run('brush-strokes', { size: 5, passes: 1 }, { image: src })).image as never);
  const b = await t.pixels((await t.run('brush-strokes', { size: 5, passes: 3 }, { image: src })).image as never);
  let diff = 0;
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) diff += Math.abs(a.at(x, y)[0] - b.at(x, y)[0]);
  expect(diff).toBeGreaterThan(200);
});

it('brush size follows resolution', async () => {
  const t = await harness();
  expect(await resolutionDiff(t, 'brush-strokes', { size: 8 }, scalable)).toBeLessThan(30);
});
