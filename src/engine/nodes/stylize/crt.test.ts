import { expect, it } from 'vitest';
import { LOOP_SEAM_OK, harness } from '../../testing';
import { resolutionDiff, scalable } from '../../lib/fx-testutil';
import { tubeFrame } from '../../lib/tube-testutil';

it('curves the screen: corners go black, centre stays', async () => {
  const t = await harness();
  const src = t.solid(64, 64, [200, 200, 200, 255]);
  const px = await t.pixels((await t.run('crt', { curvature: 0.8, scanlines: 0, mask: 0, glow: 0, motion: 0 }, { image: src })).image as never);
  expect(px.at(0, 0).slice(0, 3)).toEqual([0, 0, 0]);
  expect(px.at(0, 0)[3]).toBe(255);
  expect(Math.abs(px.at(32, 32)[0] - 200)).toBeLessThan(8);
});

it('scanlines and phosphor mask add structure; transparent outside option', async () => {
  const t = await harness();
  const src = t.solid(48, 48, [180, 180, 180, 255]);
  const px = await t.pixels((await t.run('crt', { curvature: 0, scanlines: 1, mask: 1, glow: 0, lineSize: 4, motion: 0 }, { image: src })).image as never);
  const rows = [0, 1, 2, 3].map((y) => px.at(20, y + 20)[1]);
  expect(Math.max(...rows) - Math.min(...rows)).toBeGreaterThan(30);
  const cols = [0, 1, 2, 3, 4, 5].map((x) => px.at(x + 20, 22));
  expect(cols.some((c) => c[0] !== c[2])).toBe(true);
  const open = await t.pixels((await t.run('crt', { curvature: 0.8, blackCorners: false, motion: 0 }, { image: src })).image as never);
  expect(open.at(0, 0)[3]).toBe(0);
});

it('keeps source transparency inside the screen; all-zero is a no-op; resolution independent', async () => {
  const t = await harness();
  const clear = t.solid(32, 32, [0, 0, 0, 0]);
  expect((await t.pixels((await t.run('crt', { curvature: 0.2, motion: 0 }, { image: clear })).image as never)).at(16, 16)[3]).toBe(0);
  const src = t.solid(8, 8, [1, 2, 3, 255]);
  expect((await t.run('crt', { curvature: 0, scanlines: 0, mask: 0, glow: 0, motion: 0 }, { image: src })).image).toBe(src);
  expect(await resolutionDiff(t, 'crt', { lineSize: 4, motion: 0 }, scalable)).toBeLessThan(10);
});

it('Movement animates a solid picture and loops; a node saved without it stays still', async () => {
  const t = await harness();
  const src = t.solid(48, 48, [150, 150, 150, 255]);
  const r = await t.loopCheck('crt', { motion: 0.5 }, { image: src });
  expect(r.seam).toBeLessThan(LOOP_SEAM_OK);
  expect(r.motion).toBeGreaterThan(0.3);
  const old = await tubeFrame(t, 'crt', src, {});
  expect(old).toEqual(await tubeFrame(t, 'crt', src, {}, 0));
  expect(old).not.toEqual(await tubeFrame(t, 'crt', src, {}, 0.5));
  const means: number[] = [];
  for (let f = 0; f < 20; f++) {
    const d = (await t.pixels((await t.run('crt', { motion: 1 }, { image: src }, { seconds: f / 10, project: { fps: 10, duration: 2, loop: true } })).image as never)).data;
    means.push(d.reduce((a, b) => a + b, 0) / d.length);
  }
  expect(Math.max(...means) / Math.min(...means)).toBeLessThan(1.1);
});

it('high Line jitter brings glitches: the picture slips and shows its black bar', async () => {
  const t = await harness();
  // a solid picture: shaking cannot change it, a blanking bar can
  const src = t.solid(96, 96, [180, 180, 180, 255]);
  const darkest = async (jitter: number) => {
    let low = 255;
    for (let f = 0; f < 40; f++) {
      const px = await t.pixels((await t.run('crt', { motion: 0.5, jitter, roll: 0, curvature: 0, scanlines: 0, mask: 0, glow: 0 }, { image: src }, { seconds: f / 10, project: { fps: 10, duration: 4, loop: true } })).image as never);
      for (let y = 2; y < 94; y++) low = Math.min(low, px.at(48, y)[0]);
    }
    return low;
  };
  expect(await darkest(0.5)).toBeGreaterThan(120);
  expect(await darkest(1)).toBeLessThan(60);
});
