import { expect, it } from 'vitest';
import { harness } from '../../testing';
import { resolutionDiff } from '../../lib/fx-testutil';

it('bright picture gives bright dots on a dark screen, with a regular grid', async () => {
  const t = await harness();
  const bright = [0.5, 0.98, 1, 1];
  const px = await t.pixels((await t.run('dot-screen', { spacing: 8, glow: 0, bright, background: [0, 0, 0.1, 1] }, { image: t.solid(64, 64, [255, 255, 255, 255]) })).image as never);
  // dot centre (4,4) is bright cyan, a corner between four dots stays dark
  expect(px.at(4, 4)[0]).toBeGreaterThan(90);
  expect(px.at(4, 4)[1]).toBeGreaterThan(200);
  expect(px.at(8, 8)[1]).toBeLessThan(120);
  // the grid repeats every 8 px
  expect(px.at(12, 20)[1]).toBe(px.at(4, 4)[1]);
  expect(px.at(4, 4)[3]).toBe(255);
});

it('a dark picture shows only the dark screen colour; two tones use no mid color', async () => {
  const t = await harness();
  const dark = await t.pixels((await t.run('dot-screen', { glow: 0, background: [0, 0, 0.2, 1] }, { image: t.solid(32, 32, [0, 0, 0, 255]) })).image as never);
  expect(dark.at(4, 4)[2]).toBeGreaterThan(40);
  expect(dark.at(4, 4)[2]).toBeLessThan(70);
  expect(dark.at(4, 4)[0]).toBeLessThan(8);
  const two = await t.pixels((await t.run('dot-screen', { glow: 0, tones: 'two', mid: [1, 0, 0, 1], bright: [0, 1, 0, 1], contrast: 1 }, { image: t.solid(32, 32, [140, 140, 140, 255]) })).image as never);
  expect(two.at(4, 4)[0]).toBeLessThan(30);
  expect(two.at(4, 4)[1]).toBeGreaterThan(100);
});

it('keeps transparency and the dot grid follows resolution', async () => {
  const t = await harness();
  expect((await t.pixels((await t.run('dot-screen', {}, { image: t.solid(8, 8, [0, 0, 0, 0]) })).image as never)).at(2, 2)[3]).toBe(0);
  expect(await resolutionDiff(t, 'dot-screen', { spacing: 8 }, () => () => [200, 200, 200, 255])).toBeLessThan(25);
});

it('a picture wired into Screen colors the background pixel by pixel', async () => {
  const t = await harness();
  const pic = t.fromFn(64, 64, (x) => (x < 32 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const px = await t.pixels((await t.run('dot-screen', { glow: 0 }, { image: t.solid(64, 64, [0, 0, 0, 255]), background: pic })).image as never);
  expect(px.at(2, 32)[0]).toBeGreaterThan(240);
  expect(px.at(61, 32)[2]).toBeGreaterThan(240);
});
