import { describe, expect, it } from 'vitest';
import { seamRatio } from '../../lib/copy-testutil';
import { LOOP_SEAM_OK, harness } from '../../testing';

const flat = { squeeze: 0, shiftX: 0, shiftY: 0, edges: 'square', rotation: 0, zoom: 1, stretchY: 1, random: 0, speed: 0 };

describe('fragment-grid', () => {
  it('squeeze 0, no shift, square edges: the picture is unchanged', async () => {
    const t = await harness();
    const src = t.fromFn(32, 32, (x, y) => [x * 8, y * 8, 60, 255]);
    const out = await t.pixels((await t.run('fragment-grid', flat, { image: src })).image as never);
    for (const [x, y] of [[3, 5], [16, 16], [28, 9], [10, 27]]) {
      const a = out.at(x, y);
      const b = [x * 8, y * 8, 60];
      expect(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])).toBeLessThanOrEqual(30);
    }
  });

  it('squeeze 1 makes two tiles show the same piece', async () => {
    const t = await harness();
    const src = t.fromFn(40, 40, (x, y) => [x * 6, y * 6, (x ^ y) * 5, 255]);
    const out = await t.pixels((await t.run('fragment-grid', { ...flat, squeeze: 1, tiles: 4 }, { image: src })).image as never);
    // tiles are 10 px wide: the pixel at the same spot of two different tiles is identical
    for (const [x, y] of [[2, 3], [5, 7]]) {
      const a = out.at(x, y);
      const b = out.at(x + 20, y + 10);
      expect(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])).toBeLessThanOrEqual(6);
    }
  });

  it('sawtooth edges differ from square edges', async () => {
    const t = await harness();
    const src = t.fromFn(40, 40, (x, y) => [x * 6, y * 6, 80, 255]);
    const a = await t.pixels((await t.run('fragment-grid', { ...flat, edges: 'square', squeeze: 0.5, shiftX: 0.2 }, { image: src })).image as never);
    const b = await t.pixels((await t.run('fragment-grid', { ...flat, edges: 'saw', squeeze: 0.5, shiftX: 0.2 }, { image: src })).image as never);
    let diff = 0;
    for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) diff += Math.abs(a.at(x, y)[0] - b.at(x, y)[0]);
    expect(diff).toBeGreaterThan(500);
  });

  it('default settings visibly fragment a picture', async () => {
    const t = await harness();
    const src = t.fromFn(48, 48, (x, y) => [x * 5, y * 5, 90, 255]);
    const a = await t.pixels(src as never);
    const b = await t.pixels((await t.run('fragment-grid', {}, { image: src })).image as never);
    let diff = 0;
    for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) diff += Math.abs(a.at(x, y)[0] - b.at(x, y)[0]);
    expect(diff).toBeGreaterThan(2000);
  });

  it('wobbles in loops that close', async () => {
    const t = await harness();
    const src = t.fromFn(48, 48, (x, y) => [x * 5, y * 5, (x ^ y) * 4, 255]);
    for (const params of [{ speed: 1 }, { speed: 3, random: 0.6, rotation: 20, edges: 'triangles' }]) {
      const r = await seamRatio(t, 'fragment-grid', params, { image: src });
      expect(r.motion, r.text).toBeGreaterThan(0.1);
      expect(r.seam, r.text).toBeLessThan(LOOP_SEAM_OK);
    }
  });

  it('Flat is the default and Glass differs, with brighter top and left edges', async () => {
    const t = await harness();
    const src = t.fromFn(80, 80, (x, y) => [60 + x, 70 + y, 90, 255]);
    const cfg = { ...flat, squeeze: 0.2, tiles: 4 };
    const a = await t.pixels((await t.run('fragment-grid', cfg, { image: src })).image as never);
    const f = await t.pixels((await t.run('fragment-grid', { ...cfg, material: 'flat' }, { image: src })).image as never);
    const g = await t.pixels((await t.run('fragment-grid', { ...cfg, material: 'glass' }, { image: src })).image as never);
    let same = 0, diff = 0, edge = 0, mid = 0;
    for (let y = 0; y < 80; y++) for (let x = 0; x < 80; x++) {
      same += Math.abs(a.at(x, y)[0] - f.at(x, y)[0]);
      diff += Math.abs(g.at(x, y)[0] - f.at(x, y)[0]);
    }
    // tiles are 20 px: row / column 41 is the second pixel of a tile (its lit top / left bevel; the first is the dark joint)
    for (const k of [5, 10, 15, 25, 30, 35, 45, 50, 55]) {
      edge += g.at(41, k)[0] - f.at(41, k)[0] + g.at(k, 41)[0] - f.at(k, 41)[0];
      mid += g.at(50, k)[0] - f.at(50, k)[0];
    }
    expect(same).toBe(0);
    expect(diff).toBeGreaterThan(2000);
    expect(edge).toBeGreaterThan(0);
    void mid;
  });

  it('Glass: a bevel is a flat facet with a clear edge, and the glass shows over see-through parts', async () => {
    const t = await harness();
    const cfg = { ...flat, tiles: 2, material: 'glass', bevel: 0.2 };
    const grey = t.fromFn(80, 80, () => [120, 120, 120, 255]);
    const g = await t.pixels((await t.run('fragment-grid', cfg, { image: grey })).image as never);
    // across the right-hand bevel of the first tile (x 32..40, y in the middle): evenly dark, not a fade
    const facet = [34, 35, 36, 37].map((x) => g.at(x, 30)[0]);
    expect(Math.max(...facet) - Math.min(...facet)).toBeLessThanOrEqual(3);
    expect(g.at(28, 30)[0] - facet[0]).toBeGreaterThan(20);
    const none = t.fromFn(80, 80, () => [0, 0, 0, 0]);
    const n = await t.pixels((await t.run('fragment-grid', cfg, { image: none })).image as never);
    expect(n.at(36, 30)[3]).toBeGreaterThan(20);
  });
});
