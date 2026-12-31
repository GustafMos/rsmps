import { describe, expect, it } from 'vitest';
import { demoShotPicture, demoShots } from '../../lib/match-demo';
import { findCircle } from '../../lib/match-find';
import { harness, LOOP_SEAM_OK } from '../../testing';
import type { ImageValue, NodeGpu } from '../../types';
import { cutCount } from '../../lib/match-cut';
import { candidates, holdSeconds, MAX_CANDIDATES } from './match-cut.node';

const project = { width: 160, height: 90, referenceSide: 90, fps: 8, duration: 2, loop: true };

describe('match-cut', () => {
  it('the circle finder finds the made-up circles where they are known to be', async () => {
    const t = await harness();
    const shots = demoShots(8);
    for (const s of shots.slice(0, 5)) {
      const img = demoShotPicture(t.gpu as unknown as NodeGpu, 320, 180, 1, s);
      const px = await t.pixels(img);
      const m = findCircle(px.data, 320, 180)!;
      expect(m, `picture ${s.seed}`).toBeTruthy();
      expect(Math.hypot((m.cx - s.cx) * 320, (m.cy - s.cy) * 180), `centre ${s.seed}`).toBeLessThan(12);
    }
  });

  it('with nothing wired plays cuts with the circle held at Position', async () => {
    const t = await harness();
    const spot = async (params: Record<string, unknown>, seconds: number) => {
      const out = await t.run('match-cut', params, {}, { seconds, project });
      const img = out.image as ImageValue;
      expect([img.width, img.height]).toEqual([160, 90]);
      return findCircle((await t.pixels(img)).data, 160, 90)!;
    };
    for (const seconds of [0, 0.25, 0.5]) {
      const m = await spot({ size: 0.5, position: [0.5, 0.5], fill: 'black' }, seconds);
      expect(Math.hypot(m.cx * 160 - 80, m.cy * 90 - 45), `at ${seconds}`).toBeLessThan(5);
      expect(m.size).toBeGreaterThan(0.4);
      expect(m.size).toBeLessThan(0.6);
    }
    const moved = await spot({ position: [0.3, 0.4], size: 0.4, fill: 'black' }, 0);
    expect(Math.hypot(moved.cx * 160 - 48, moved.cy * 90 - 36)).toBeLessThan(5);
  });

  it('cuts: the picture changes at a Hold, not within one; transparent fill keeps alpha', async () => {
    const t = await harness();
    const at = async (seconds: number) => (await t.run('match-cut', { fill: 'clear', size: 0.2 }, {}, { seconds, project })).image as ImageValue;
    const a = await at(0);
    const b = await at(0.125);
    expect(await t.diff(a, b)).toBe(0);
    expect(await t.diff(a, await at(0.25))).toBeGreaterThan(1);
    expect((await t.pixels(a)).at(0, 0)[3]).toBeLessThan(255);
  });

  it('loops with a turn per cut', async () => {
    const t = await harness();
    const r = await t.loopCheck('match-cut', { spin: 37, hold: 0.31 }, {}, { frames: 24, size: 64, exact: true });
    expect(r.seam, r.text).toBeLessThanOrEqual(LOOP_SEAM_OK);
    expect(r.motion).toBeGreaterThan(0);
    expect(r.exactDiff).toBe(0);
  });

  it('looks at a moving source every Frame step, a still once, and thins evenly over the cap', () => {
    expect(candidates([{ w: 0, i: 0, duration: 0 }, { w: 1, i: 0, duration: 2 }], 0.5).list).toEqual([
      { w: 0, i: 0, t: 0 }, { w: 1, i: 0, t: 0 }, { w: 1, i: 0, t: 0.5 }, { w: 1, i: 0, t: 1 }, { w: 1, i: 0, t: 1.5 },
    ]);
    const big = candidates([{ w: 0, i: 0, duration: 3000 }, { w: 0, i: 1, duration: 0 }], 0.5);
    expect(big.total).toBe(6001);
    expect(big.list.length).toBe(MAX_CANDIDATES);
  });
});

describe('Hold in frames', () => {
  it('counts frames of the project, seconds otherwise', () => {
    expect(holdSeconds({ hold: 0.25, holdUnit: 'frames', holdFrames: 6 }, 24)).toBe(0.25);
    expect(holdSeconds({ hold: 0.25 }, 24)).toBe(0.25);
    // the length for 5 pictures of one frame each gives exactly 5 cuts
    expect(cutCount(Math.round(5 * holdSeconds({ hold: 1, holdUnit: 'frames', holdFrames: 1 }, 24) * 1e6) / 1e6, 1 / 24)).toBe(5);
    for (const fps of [24, 30, 60, 120]) for (let n = 1; n < 200; n++) expect(cutCount(Math.round((n / fps) * 1e6) / 1e6, 1 / fps)).toBe(n);
  });
});
