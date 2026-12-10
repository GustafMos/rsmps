import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { resolutionDiff } from '../../lib/fx-testutil';
import { pngBytes } from '../../lib/gen-3d-testutil';

const photo = (w: number, h: number) => (x: number, y: number): [number, number, number, number] => {
  const inside = x > w * 0.3 && x < w * 0.7 && y > h * 0.3 && y < h * 0.7;
  return inside ? [230, 60, 50, 255] : [60 + (x / w) * 120, 120, 200 - (y / h) * 100, 255];
};

describe('generation-loss', () => {
  it('more generations = more damage, for every medium', async () => {
    const t = await harness();
    const src = t.fromFn(64, 64, photo(64, 64));
    for (const medium of ['tape', 'compressed', 'photocopy']) {
      const one = await t.run('generation-loss', { medium, generations: 1 }, { image: src });
      const many = await t.run('generation-loss', { medium, generations: 12 }, { image: src });
      const d1 = await t.diff(src, one.image as never);
      const d12 = await t.diff(src, many.image as never);
      expect(d12, medium).toBeGreaterThan(d1);
      expect(d12, medium).toBeGreaterThan(2);
    }
  });

  it('tape bleeds colour sideways but keeps the shape', async () => {
    const t = await harness();
    const src = t.fromFn(64, 32, (x) => (x < 32 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const px = await t.pixels((await t.run('generation-loss', { medium: 'tape', generations: 6, wear: 1 }, { image: src })).image as never);
    // the red has leaked right past the edge at x = 32, and far left is still reddish
    const mid = px.at(34, 16);
    const near = px.at(28, 16);
    expect(mid[0]).toBeGreaterThan(40);
    expect(near[2]).toBeGreaterThan(20);
    expect(px.at(4, 16)[0]).toBeGreaterThan(px.at(4, 16)[2]);
  });

  it('compressed video makes 8x8 blocks and rounds a smooth ramp into steps', async () => {
    const t = await harness();
    const src = t.fromFn(64, 32, (x) => [x * 3 + 20, x * 3 + 20, x * 3 + 20, 255]);
    const px = await t.pixels((await t.run('generation-loss', { medium: 'compressed', generations: 1, wear: 2, seed: 3 }, { image: src })).image as never);
    const vals = new Set<number>();
    for (let x = 0; x < 64; x++) vals.add(px.at(x, 16)[0]);
    expect(vals.size).toBeGreaterThan(4);
    // not the original ramp
    let diff = 0;
    for (let x = 0; x < 64; x++) diff += Math.abs(px.at(x, 16)[0] - (x * 3 + 20));
    expect(diff / 64).toBeGreaterThan(0.8);
  });

  it('photocopy crushes contrast and fades colour', async () => {
    const t = await harness();
    const src = t.solid(48, 48, [170, 110, 90, 255]);
    const px = await t.pixels((await t.run('generation-loss', { medium: 'photocopy', generations: 8, wear: 0.3 }, { image: src })).image as never);
    const c = px.at(10, 10);
    expect(Math.abs(c[0] - c[2])).toBeLessThan(170 - 90 - 10); // less colour than the source
    const grey = t.solid(48, 48, [90, 90, 90, 255]);
    const g = await t.pixels((await t.run('generation-loss', { medium: 'photocopy', generations: 8, wear: 0.3 }, { image: grey })).image as never);
    expect(g.at(10, 10)[0]).toBeLessThan(80); // darker greys are pushed darker
  });

  it('is deterministic per seed, and the seed changes the damage', async () => {
    const t = await harness();
    const src = t.fromFn(48, 48, photo(48, 48));
    for (const medium of ['tape', 'compressed', 'photocopy']) {
      const a = await t.run('generation-loss', { medium, generations: 5, seed: 4 }, { image: src });
      const b = await t.run('generation-loss', { medium, generations: 5, seed: 4 }, { image: src });
      const c = await t.run('generation-loss', { medium, generations: 5, seed: 5 }, { image: src });
      expect(await t.diff(a.image as never, b.image as never), medium).toBe(0);
      expect(await t.diff(a.image as never, c.image as never), medium).toBeGreaterThan(0);
    }
  });

  it('transparent input stays transparent, partly transparent keeps its alpha', async () => {
    const t = await harness();
    const clear = t.fromFn(32, 32, () => [0, 0, 0, 0]);
    const half = t.fromFn(32, 32, () => [200, 100, 50, 128]);
    for (const medium of ['tape', 'compressed', 'photocopy']) {
      const c = await t.pixels((await t.run('generation-loss', { medium, generations: 4 }, { image: clear })).image as never);
      expect(c.at(10, 10)[3], medium).toBe(0);
      const h = await t.pixels((await t.run('generation-loss', { medium, generations: 4 }, { image: half })).image as never);
      expect(Math.abs(h.at(16, 16)[3] - 128), medium).toBeLessThanOrEqual(2);
    }
  });

  it('shimmer changes the damage between frames and repeats with the loop', async () => {
    const t = await harness();
    const src = t.fromFn(48, 48, photo(48, 48));
    const project = { fps: 10, duration: 1.2, loop: true, width: 48, height: 48, referenceSide: 48 };
    const at = async (shimmer: boolean, seconds: number) => (await t.run('generation-loss', { medium: 'photocopy', generations: 3, shimmer }, { image: src }, { seconds, project })).image as never;
    expect(await t.diff(await at(false, 0), await at(false, 0.5))).toBe(0);
    expect(await t.diff(await at(true, 0), await at(true, 0.5))).toBeGreaterThan(0);
    const r = await t.loopCheck('generation-loss', { medium: 'photocopy', generations: 3, shimmer: true }, { image: src }, { frames: 12, size: 48 });
    expect(r.motion).toBeGreaterThan(0);
    expect(r.seam).toBeLessThanOrEqual(2);
  });

  it('px lengths give the same result at 2x with unit 2', async () => {
    const t = await harness();
    for (const [medium, tol] of [['tape', 6], ['compressed', 8], ['photocopy', 8]] as const) {
      const d = await resolutionDiff(t, 'generation-loss', { medium, generations: 3, wear: 0.5 }, (w, h) => photo(w, h), 64);
      expect(d, medium).toBeLessThan(tol);
    }
  });

  it('writes a look picture', async () => {
    const t = await harness();
    mkdirSync('/tmp/looks', { recursive: true });
    const w = 640;
    const h = 400;
    const src = t.fromFn(w, h, (x, y) => {
      const d = Math.hypot(x - w * 0.5, y - h * 0.5);
      const stripe = Math.floor(x / 80) % 2 ? 1 : 0.55;
      if (d < 120) return [240, 70, 60, 255];
      if (y > h * 0.75) return [Math.round(30 * stripe), Math.round(180 * stripe), Math.round(110 * stripe), 255];
      return [Math.round(40 + 120 * (x / w)), 150, 230, 255];
    });
    const parts: Uint8ClampedArray[] = [];
    for (const medium of ['tape', 'compressed', 'photocopy']) {
      const px = await t.pixels((await t.run('generation-loss', { medium, generations: 14 }, { image: src })).image as never);
      parts.push(px.data);
    }
    // three looks side by side (each squeezed to a third of the width by taking every column band)
    const outW = 3 * 320;
    const data = new Uint8ClampedArray(outW * h * 4);
    parts.forEach((d, k) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < 320; x++) for (let c = 0; c < 4; c++) data[(y * outW + k * 320 + x) * 4 + c] = d[(y * w + x + 160) * 4 + c];
    });
    writeFileSync('/tmp/looks/generation-loss.png', pngBytes({ data, width: outW, height: h }, false));
  });
});
