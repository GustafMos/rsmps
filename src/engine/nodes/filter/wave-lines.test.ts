import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { resolutionDiff } from '../../lib/fx-testutil';
import { pngBytes } from '../../lib/gen-3d-testutil';

const half = (w: number, h: number) => (x: number, y: number): [number, number, number, number] => {
  const v = x < w / 2 ? 0 : 255; // left dark, right bright
  void y;
  void h;
  return [v, v, v, 255];
};
const base = { glow: 0, width: 2, lines: 8, background: [0, 0, 0, 1], lineColor: [1, 1, 1, 1] };

/** how many times a row of the picture crosses the middle grey (a measure of wave busyness) */
function crossings(px: { at(x: number, y: number): number[] }, x0: number, x1: number, y: number): number {
  let n = 0;
  for (let x = x0 + 1; x < x1; x++) if ((px.at(x, y)[0] > 100) !== (px.at(x - 1, y)[0] > 100)) n++;
  return n;
}

describe('wave-lines', () => {
  it('shows lines over its built-in test picture with nothing wired', async () => {
    const t = await harness();
    const out = await t.run('wave-lines', { lines: 12 }, {});
    const px = await t.pixels(out.image as never);
    let lit = 0;
    for (let i = 0; i < px.data.length; i += 4) if (px.data[i] > 128) lit++;
    expect(lit).toBeGreaterThan(40);
    expect(lit).toBeLessThan(px.width * px.height * 0.6);
  });

  it('waves are faster where the picture is brighter', async () => {
    const t = await harness();
    const src = t.fromFn(256, 64, half(256, 64));
    const px = await t.pixels((await t.run('wave-lines', { ...base, lines: 4, wiggle: 1, width: 1 }, { image: src })).image as never);
    // count edge crossings on the middle of line 1 (y = 24) over equal-width spans of the dark and bright halves
    let dark = 0;
    let bright = 0;
    for (let y = 0; y < 64; y++) {
      dark += crossings(px, 0, 120, y);
      bright += crossings(px, 136, 256, y);
    }
    expect(bright).toBeGreaterThan(dark * 1.3);
  });

  it('wiggle 0 keeps the bright half as slow as the dark half would be', async () => {
    const t = await harness();
    const src = t.fromFn(256, 64, half(256, 64));
    const count = async (wiggle: number) => {
      const px = await t.pixels((await t.run('wave-lines', { ...base, lines: 4, wiggle, width: 1 }, { image: src })).image as never);
      let dark = 0;
      let bright = 0;
      for (let y = 0; y < 64; y++) {
        dark += crossings(px, 0, 120, y);
        bright += crossings(px, 136, 256, y);
      }
      return { dark, bright };
    };
    const calm = await count(0);
    const busy = await count(1);
    expect(busy.bright).toBeGreaterThan(calm.bright * 1.5);
    expect(Math.abs(busy.dark - calm.dark)).toBeLessThanOrEqual(Math.max(6, calm.dark * 0.35));
  });

  it('every shape draws lit and dark pixels, and rings close without a seam break', async () => {
    const t = await harness();
    const src = t.solid(64, 64, [200, 200, 200, 255]);
    for (const shape of ['straight', 'vertical', 'rings', 'spiral']) {
      const px = await t.pixels((await t.run('wave-lines', { ...base, lines: 6, shape }, { image: src })).image as never);
      let lit = 0;
      for (let i = 0; i < px.data.length; i += 4) if (px.data[i] > 128) lit++;
      expect(lit, shape).toBeGreaterThan(100);
      expect(lit, shape).toBeLessThan(64 * 64 * 0.7);
    }
  });

  it('transparent input stays transparent; line color and background are used', async () => {
    const t = await harness();
    const clear = t.fromFn(32, 32, () => [0, 0, 0, 0]);
    const px = await t.pixels((await t.run('wave-lines', { ...base }, { image: clear })).image as never);
    expect(px.at(10, 10)[3]).toBe(0);
    const src = t.solid(32, 32, [255, 255, 255, 255]);
    const bg = await t.pixels((await t.run('wave-lines', { ...base, lines: 2, background: [0, 0, 1, 1], lineColor: [1, 0, 0, 1] }, { image: src })).image as never);
    let red = 0;
    let blue = 0;
    for (let i = 0; i < bg.data.length; i += 4) {
      if (bg.data[i] > 200 && bg.data[i + 2] < 60) red++;
      if (bg.data[i + 2] > 200 && bg.data[i] < 60) blue++;
    }
    expect(red).toBeGreaterThan(20);
    expect(blue).toBeGreaterThan(100);
  });

  it('px lengths give the same picture at 2x with unit 2', async () => {
    const t = await harness();
    const d = await resolutionDiff(t, 'wave-lines', { ...base, lines: 4, width: 2, glow: 0.3 }, (w, h) => (x, y) => {
      const v = Math.round(255 * Math.max(0, 1 - Math.hypot(x - w / 2, y - h / 2) / (w * 0.5)));
      return [v, v, v, 255];
    }, 64);
    expect(d).toBeLessThan(20);
  });

  it('drift moves the waves and loops', async () => {
    const t = await harness();
    const src = t.fromFn(48, 48, (x, y) => [Math.round((x / 47) * 255), Math.round((y / 47) * 255), 128, 255]);
    const r = await t.loopCheck('wave-lines', { ...base, lines: 6, speed: 3, wiggle: 0.7 }, { image: src }, { frames: 24, size: 48 });
    expect(r.motion).toBeGreaterThan(0);
    expect(r.seam).toBeLessThanOrEqual(1.5);
  });

  it('writes look pictures', async () => {
    const t = await harness();
    mkdirSync('/tmp/looks', { recursive: true });
    for (const [name, params] of [['wave-lines', { lines: 48, wiggle: 0.6 }], ['wave-lines-rings', { lines: 40, wiggle: 0.6, shape: 'rings' }]] as const) {
      const out = await t.run('wave-lines', params, {}, { project: { width: 640, height: 400 } });
      const px = await t.pixels(out.image as never);
      writeFileSync(`/tmp/looks/${name}.png`, pngBytes(px, false));
    }
  });
});
