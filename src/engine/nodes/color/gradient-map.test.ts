import { expect, it } from 'vitest';
import { harness } from '../../testing';

const pal: [number, number, number][] = [[1, 0, 0], [0, 0, 1]];

it('maps dark to the first colour and light to the last', async () => {
  const t = await harness();
  const src = t.fromFn(8, 1, (x) => (x < 4 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
  const px = await t.pixels((await t.run('gradient-map', { palette: pal }, { image: src })).image as never);
  expect(px.at(1, 0).slice(0, 3)).toEqual([255, 0, 0]);
  expect(px.at(6, 0).slice(0, 3)).toEqual([0, 0, 255]);
});

it('interpolates in between, can reverse, and keeps alpha', async () => {
  const t = await harness();
  const mid = await t.pixels((await t.run('gradient-map', { palette: pal }, { image: t.solid(4, 4, [188, 188, 188, 255]) })).image as never);
  expect(mid.at(1, 1)[0]).toBeGreaterThan(40);
  expect(mid.at(1, 1)[0]).toBeLessThan(215);
  const rev = await t.pixels((await t.run('gradient-map', { palette: pal, reverse: true }, { image: t.solid(4, 4, [0, 0, 0, 255]) })).image as never);
  expect(rev.at(1, 1)[2]).toBe(255);
  const clear = await t.pixels((await t.run('gradient-map', {}, { image: t.solid(4, 4, [9, 9, 9, 0]) })).image as never);
  expect(clear.at(1, 1)[3]).toBe(0);
});

it('a single-colour palette in stepped mode gives a flat colour', async () => {
  const t = await harness();
  const px = await t.pixels((await t.run('gradient-map', { palette: [[0, 1, 0]], stepped: true }, { image: t.solid(4, 4, [10, 10, 10, 255]) })).image as never);
  expect(px.at(1, 1).slice(0, 3)).toEqual([0, 255, 0]);
});

it('picture stops: a picture wired to the dark stop shows in the dark part only', async () => {
  const t = await harness();
  const src = t.fromFn(8, 1, (x) => (x < 4 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
  const green = t.solid(8, 1, [0, 255, 0, 255]);
  const px = await t.pixels((await t.run('gradient-map', { palette: pal, stepped: true }, { image: src, stop1: green })).image as never);
  expect(px.at(1, 0).slice(0, 3)).toEqual([0, 255, 0]); // dark side shows the picture
  expect(px.at(6, 0).slice(0, 3)).toEqual([0, 0, 255]); // light side stays its color
});

it('picture stops: smooth mode blends toward the picture; old files (no wires, no blend) are unchanged', async () => {
  const t = await harness();
  const mid = t.solid(4, 4, [188, 188, 188, 255]);
  const green = t.solid(4, 4, [0, 255, 0, 255]);
  const plain = await t.pixels((await t.run('gradient-map', { palette: pal }, { image: mid })).image as never);
  const withPic = await t.pixels((await t.run('gradient-map', { palette: pal }, { image: mid, stop1: green })).image as never);
  expect(withPic.at(1, 1)[1]).toBeGreaterThan(plain.at(1, 1)[1] + 40);
  // stop opacity is still ignored for plain colors (old behaviour)
  const old = await t.pixels((await t.run('gradient-map', { palette: [[1, 0, 0, 0.2], [0, 0, 1, 0.2]] }, { image: t.solid(4, 4, [0, 0, 0, 255]) })).image as never);
  expect(old.at(1, 1)[3]).toBe(255);
  expect(old.at(1, 1)[0]).toBe(255);
});
