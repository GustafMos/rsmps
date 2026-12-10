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
});
