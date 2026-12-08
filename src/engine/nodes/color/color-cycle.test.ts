import { expect, it } from 'vitest';
import { harness } from '../../testing';
import { CYCLE_LOOKS } from './color-cycle.node';

const to255 = (c: number[]) => c.map((v) => Math.round(v * 255));
const near = (a: ArrayLike<number>, b: number[], tol = 2) => b.every((v, i) => Math.abs(a[i] - v) <= tol);

it('dark and light map to different preset colours', async () => {
  const t = await harness();
  const src = t.fromFn(8, 1, (x) => (x < 4 ? [20, 20, 20, 255] : [230, 230, 230, 255]));
  const px = await t.pixels((await t.run('color-cycle', { bands: 1, speed: 0 }, { image: src })).image as never);
  const w = CYCLE_LOOKS.wrapped;
  expect(near(px.at(1, 0), to255(w[0]))).toBe(true); // 20/255 -> band 0
  expect(near(px.at(6, 0), to255(w[5]))).toBe(true); // 230/255 -> last band
});

it('wraps without a seam: source 0 and 1 give the same colour', async () => {
  const t = await harness();
  const src = t.fromFn(8, 1, (x) => (x < 4 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
  for (const hard of [true, false]) {
    const px = await t.pixels((await t.run('color-cycle', { bands: 1, speed: 0, hard }, { image: src })).image as never);
    expect(near(px.at(1, 0), Array.from(px.at(6, 0)).slice(0, 4), 2)).toBe(true);
  }
});

it('shift moves the colours', async () => {
  const t = await harness();
  const img = t.solid(4, 4, [20, 20, 20, 255]);
  const a = await t.pixels((await t.run('color-cycle', { bands: 1, speed: 0, shift: 0 }, { image: img })).image as never);
  const b = await t.pixels((await t.run('color-cycle', { bands: 1, speed: 0, shift: 0.5 }, { image: img })).image as never);
  expect(near(a.at(1, 1), Array.from(b.at(1, 1)), 6)).toBe(false);
});

it('with speed 0 the result does not depend on time', async () => {
  const t = await harness();
  const img = t.solid(4, 4, [100, 100, 100, 255]);
  const a = await t.pixels((await t.run('color-cycle', { speed: 0 }, { image: img }, { seconds: 0 })).image as never);
  const b = await t.pixels((await t.run('color-cycle', { speed: 0 }, { image: img }, { seconds: 1.3 })).image as never);
  expect(Array.from(a.at(1, 1))).toEqual(Array.from(b.at(1, 1)));
});

it('keeps alpha', async () => {
  const t = await harness();
  const px = await t.pixels((await t.run('color-cycle', {}, { image: t.solid(4, 4, [9, 9, 9, 0]) })).image as never);
  expect(px.at(1, 1)[3]).toBe(0);
});

it('uses My colors when Colors is My colors', async () => {
  const t = await harness();
  const px = await t.pixels((await t.run('color-cycle', { look: 'custom', palette: [[1, 0, 0]], speed: 0 }, { image: t.solid(4, 4, [100, 100, 100, 255]) })).image as never);
  expect(Array.from(px.at(1, 1)).slice(0, 3)).toEqual([255, 0, 0]);
});

it('picture stops: the bands cycle between the wired pictures over the loop', async () => {
  const t = await harness();
  const src = t.solid(8, 8, [0, 0, 0, 255]);
  const red = t.solid(8, 8, [255, 0, 0, 255]);
  const blue = t.solid(8, 8, [0, 0, 255, 255]);
  const params = { look: 'custom', palette: [[0, 0, 0, 1, 1], [0, 0, 0, 1, 1]], bands: 1, speed: 1, hard: true };
  const project = { duration: 4, fps: 10 };
  const at = async (seconds: number) => (await t.pixels((await t.run('color-cycle', params, { image: src, stop1: red, stop2: blue }, { seconds, project })).image as never)).at(4, 4);
  const early = await at(0.5);
  const late = await at(3);
  expect(early[0]).toBeGreaterThan(240);
  expect(early[2]).toBeLessThan(15);
  expect(late[2]).toBeGreaterThan(240);
  expect(late[0]).toBeLessThan(15);
});

it('a stop with half opacity lets half of the original show through', async () => {
  const t = await harness();
  const src = t.solid(4, 4, [0, 0, 0, 255]);
  const px = await t.pixels((await t.run('color-cycle', { look: 'custom', palette: [[1, 1, 1, 0.5], [1, 1, 1, 0.5]], bands: 1, speed: 0 }, { image: src })).image as never);
  expect(Math.abs(px.at(1, 1)[0] - 128)).toBeLessThan(6);
});

it('picture stops need no flag: a wire on a color row is enough', async () => {
  const t = await harness();
  const src = t.solid(8, 8, [0, 0, 0, 255]);
  const red = t.solid(8, 8, [255, 0, 0, 255]);
  const params = { look: 'custom', palette: [[0, 0, 0], [0, 1, 0]], bands: 1, speed: 0, hard: true, shift: 0 };
  const px = await t.pixels((await t.run('color-cycle', params, { image: src, stop1: red })).image as never);
  expect(px.at(4, 4)[0]).toBeGreaterThan(240); // first band is the wired picture
  expect(px.at(4, 4)[1]).toBeLessThan(15);
});

it('picture fit: Fit inside leaves the original showing where a picture of another shape does not reach', async () => {
  const t = await harness();
  const src = t.solid(8, 8, [0, 0, 0, 255]);
  const wide = t.solid(8, 2, [255, 0, 0, 255]);
  const run = async (pictureFit: string) => t.pixels((await t.run('color-cycle', { look: 'custom', palette: [[0, 0, 1], [0, 0, 1]], bands: 1, speed: 0, hard: true, pictureFit }, { image: src, stop1: wide, stop2: wide })).image as never);
  const stretch = await run('stretch');
  expect(stretch.at(4, 0)[0]).toBeGreaterThan(240);
  const fit = await run('fit');
  expect(fit.at(4, 4)[0]).toBeGreaterThan(240);
  expect(fit.at(4, 0)[0]).toBeLessThan(15);
  expect(fit.at(4, 0)[2]).toBeLessThan(15); // not the blue stop color either
});
