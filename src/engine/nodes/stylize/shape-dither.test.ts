import { expect, it } from 'vitest';
import { harness } from '../../testing';
import { Registry } from '../../define';
import { registerBuiltins } from '..';
import { DEFAULT_BANDS, evenOut, normalizeBands, removeBand, reverseBands, splitBand } from './shape-dither-bands';

const bg: [number, number, number, number] = [0, 0, 0.2, 1];
const circles = (shape = 'circle') => [{ upTo: 128, shape, size: 100, width: 100 }, { upTo: 255, shape, size: 100, width: 100 }];

it('renders with the defaults: bright picture gets shapes in picture colours on the background', async () => {
  const t = await harness();
  const px = await t.pixels((await t.run('shape-dither', { cell: 16, background: bg }, { image: t.solid(64, 64, [255, 128, 0, 255]) })).image as never);
  // heart band: the middle of a cell is the picture colour, the corner between cells is background
  expect(px.at(8, 8)[0]).toBeGreaterThan(200);
  expect(px.at(8, 8)[2]).toBeLessThan(60);
  expect(px.at(0, 0)[2]).toBeGreaterThan(30);
  expect(px.at(0, 0)[0]).toBeLessThan(20);
  expect(px.at(8, 8)[3]).toBe(255);
});

it('the empty band gives plain background; transparency gives nothing', async () => {
  const t = await harness();
  const dark = await t.pixels((await t.run('shape-dither', { cell: 16, background: bg }, { image: t.solid(32, 32, [0, 0, 0, 255]) })).image as never);
  expect(dark.at(8, 8)[0]).toBeLessThan(5);
  expect(dark.at(8, 8)[2]).toBeGreaterThan(40);
  expect(dark.at(8, 8)[2]).toBeLessThan(60);
  const clear = await t.pixels((await t.run('shape-dither', { cell: 16 }, { image: t.solid(32, 32, [0, 0, 0, 0]) })).image as never);
  expect(clear.at(8, 8)[3]).toBe(0);
});

it('swap dark and light turns an empty-band picture into shapes', async () => {
  const t = await harness();
  const img = t.solid(32, 32, [0, 0, 0, 255]);
  const plain = await t.pixels((await t.run('shape-dither', { cell: 16, background: bg, colorMode: 'one', ink: [1, 1, 0, 1] }, { image: img })).image as never);
  const swapped = await t.pixels((await t.run('shape-dither', { cell: 16, background: bg, colorMode: 'one', ink: [1, 1, 0, 1], invert: true }, { image: img })).image as never);
  expect(plain.at(8, 8)[0]).toBeLessThan(5);
  expect(swapped.at(8, 8)[0]).toBeGreaterThan(200);
  expect(swapped.at(8, 8)[1]).toBeGreaterThan(200);
});

it('Your shape is used when wired, and a circle is drawn when it is not', async () => {
  const t = await harness();
  const params = { cell: 16, background: bg, bands: circles('shapeA'), colorMode: 'one', ink: [1, 1, 1, 1], feather: 0, toneScale: 0, sizePct: 100 };
  const image = t.solid(32, 32, [255, 255, 255, 255]);
  // an opaque white square stamp fills the cell (its corner is lit); a circle leaves the corner dark
  const stamped = await t.pixels((await t.run('shape-dither', params, { image, shapeA: t.solid(8, 8, [255, 255, 255, 255]) })).image as never);
  const fallback = await t.pixels((await t.run('shape-dither', params, { image })).image as never);
  expect(stamped.at(2, 2)[0]).toBeGreaterThan(200);
  expect(fallback.at(0, 0)[0]).toBeLessThan(40);
  expect(fallback.at(8, 8)[0]).toBeGreaterThan(200);
});

it('a transparent stamp uses its alpha, an opaque one its brightness', async () => {
  const t = await harness();
  const params = { cell: 16, background: bg, bands: circles('shapeA'), colorMode: 'one', ink: [1, 1, 1, 1], feather: 0, toneScale: 0 };
  const image = t.solid(32, 32, [255, 255, 255, 255]);
  const black = await t.pixels((await t.run('shape-dither', params, { image, shapeA: t.solid(8, 8, [0, 0, 0, 255]) })).image as never);
  expect(black.at(8, 8)[0]).toBeLessThan(10); // opaque black stamp = no shape
});

it('crops a small stamp on a big transparent picture to its drawn part', async () => {
  const t = await harness();
  const params = { cell: 16, background: bg, bands: circles('shapeA'), colorMode: 'one', ink: [1, 1, 1, 1], feather: 0, toneScale: 0 };
  // a 10x10 white block in the middle of a 128x128 see-through picture: cropped, it fills the whole cell
  const stamp = t.fromFn(128, 128, (x, y) => (x > 59 && x < 70 && y > 59 && y < 70 ? [255, 255, 255, 255] : [0, 0, 0, 0]));
  const px = await t.pixels((await t.run('shape-dither', params, { image: t.solid(32, 32, [255, 255, 255, 255]), shapeA: stamp })).image as never);
  expect(px.at(8, 8)[0]).toBeGreaterThan(200);
  expect(px.at(3, 3)[0]).toBeGreaterThan(150);
});

it('says what is missing in the summary', () => {
  const reg = new Registry();
  registerBuiltins(reg);
  const def = reg.get('shape-dither')!;
  const params = { cell: 12, bands: circles('shapeA') };
  expect(def.summary!({ ...params } as never, new Set())).toMatch(/Wire a picture into Shape A/);
  expect(def.summary!({ ...params } as never, new Set(['shapeA']))).toMatch(/12 px cells · 2 tones · shape A/);
  expect(def.summary!({ cell: 12, bands: DEFAULT_BANDS } as never, new Set())).toBe('12 px cells · 4 tones · circles, hearts');
});

it('band helpers keep the list valid', () => {
  expect(normalizeBands(null)).toEqual(DEFAULT_BANDS);
  const messy = normalizeBands([{ upTo: 200, shape: 'nope' }, { upTo: 10, shape: 'heart' }]);
  expect(messy.map((b) => b.upTo)).toEqual([200, 255]);
  expect(messy[0].shape).toBe('circle');
  const split = splitBand(DEFAULT_BANDS, 3)!;
  expect(split).toHaveLength(5);
  expect(split[3].upTo).toBe(213);
  expect(split[4].upTo).toBe(255);
  expect(removeBand(split, 4)![3].upTo).toBe(255);
  expect(removeBand(circles() as never, 0)).toBeNull();
  expect(evenOut(DEFAULT_BANDS).map((b) => b.upTo)).toEqual([64, 128, 191, 255]);
  expect(reverseBands(DEFAULT_BANDS).map((b) => b.shape)).toEqual(['heart', 'circle', 'circle', 'empty']);
  expect(reverseBands(DEFAULT_BANDS).map((b) => b.upTo)).toEqual([50, 101, 170, 255]);
});

it('a picture wired into Background paints the background pixel by pixel', async () => {
  const t = await harness();
  const pic = t.fromFn(64, 64, (x) => (x < 32 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const out = await t.run('shape-dither', {}, { image: t.solid(64, 64, [0, 0, 0, 255]), background: pic });
  const px = await t.pixels(out.image as never);
  expect(px.at(2, 32).slice(0, 3)).toEqual([255, 0, 0]);
  expect(px.at(61, 32).slice(0, 3)).toEqual([0, 0, 255]);
});
