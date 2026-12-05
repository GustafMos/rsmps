import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parseHdr } from './hdr';
import { buildSkyData, loadBuiltInSky, shEval, skyHarmonics, skyLevels, SKY_CHOICES, studioPanorama, toHalf } from './sky';

const constant = (w: number, h: number, c: number[]) => {
  const d = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) d.set([c[0], c[1], c[2], 1], i * 4);
  return d;
};

it('the harmonics of a sky of one colour give that colour in every direction', () => {
  const sh = skyHarmonics(constant(64, 32, [0.2, 0.5, 0.9]), 64, 32);
  for (const n of [[0, 1, 0], [0, -1, 0], [1, 0, 0], [0.577, 0.577, 0.577]]) {
    const c = shEval(sh, n[0], n[1], n[2]);
    expect(c[0]).toBeCloseTo(0.2, 2);
    expect(c[1]).toBeCloseTo(0.5, 2);
    expect(c[2]).toBeCloseTo(0.9, 2);
  }
});

it('a sky that is bright only on top lights a surface facing up more than one facing down', () => {
  const w = 64;
  const h = 32;
  const d = new Float32Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) d.set(j < h / 2 ? [1, 1, 1, 1] : [0, 0, 0, 1], (j * w + i) * 4);
  const sh = skyHarmonics(d, w, h);
  expect(shEval(sh, 0, 1, 0)[0]).toBeGreaterThan(0.8);
  expect(shEval(sh, 0, -1, 0)[0]).toBeLessThan(0.2);
});

it('builds a mip chain down to one pixel and a half float conversion that round trips common values', () => {
  const lv = skyLevels(constant(16, 8, [1, 2, 3]), 16, 8);
  expect(lv.length).toBe(5);
  expect(lv[4].width).toBe(1);
  expect(lv[4].data[1]).toBeCloseTo(2, 5);
  expect(toHalf(1)).toBe(0x3c00);
  expect(toHalf(0.5)).toBe(0x3800);
  expect(toHalf(-2)).toBe(0xc000);
  expect(toHalf(1e9)).toBe(0x7bff);
});

it('the studio is mostly dark with bright panels, so its light is soft and from above', () => {
  const d = buildSkyData('studio', studioPanorama(256, 128), 256, 128);
  const up = shEval(d.sh, 0, 1, 0);
  expect(up[0]).toBeGreaterThan(0.3);
  expect(up[0]).toBeLessThan(6);
  let max = 0;
  for (let i = 0; i < 256 * 128; i++) max = Math.max(max, d.levels[0].data[i * 4]);
  expect(max).toBeGreaterThan(3);
});

it('every shipped sky file can be read', async () => {
  for (const c of SKY_CHOICES) {
    if (!c.file) continue;
    const bytes = new Uint8Array(readFileSync(new URL(`../../../public/skies/${c.file}`, import.meta.url)));
    const img = parseHdr(bytes);
    expect(img.width).toBe(1024);
    expect(img.height).toBe(512);
    const d = await loadBuiltInSky(c, async () => bytes);
    expect(d.sh).toHaveLength(27);
    expect(d.sh.every(Number.isFinite)).toBe(true);
  }
});
