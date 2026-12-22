import { describe, expect, it } from 'vitest';
import { clearTearRuns } from '../../lib/tear/run';
import { harness } from '../../testing';
import type { PointsValue } from '../../types';
import { liveViews } from '../../lib/live-view';
import tear, { settingsOf, stillCorners } from './tear-apart.node';

const lit = async (t: Awaited<ReturnType<typeof harness>>, image: unknown) => {
  const px = await t.pixels(image as never);
  let n = 0;
  for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 0) n++;
  return n;
};
const small = { project: { width: 320, height: 240 } as never };

describe('tear-apart node', () => {
  it('shows a printed card being torn at once, with nothing wired, and gives the torn points', async () => {
    clearTearRuns();
    const t = await harness();
    const first = (await t.run('tear-apart', { detail: 40 }, {}, { seconds: 0, ...small })) as Record<string, unknown>;
    expect(first.image).toBeTruthy();
    expect(await lit(t, first.image)).toBeGreaterThan(5000);
    const whole = (first.points as PointsValue).tris!.length;
    expect((first.points as PointsValue).attrs.torn).toBeTruthy();
    expect((first.points as PointsValue).attrs.stretch).toBeTruthy();
    const later = (await t.run('tear-apart', { detail: 40 }, {}, { seconds: 3, ...small })) as Record<string, unknown>;
    // no triangle is removed; a tear splits points, so there are more of them and the pieces come apart
    expect((later.points as PointsValue).tris!.length).toBe(whole);
    expect((later.points as PointsValue).count).toBeGreaterThan((first.points as PointsValue).count + 20);
    expect((later.points as PointsValue).attrs.torn.data.some((v) => v > 0.3)).toBe(true);
    // the picture changed too
    expect(await t.diff(first.image as never, later.image as never)).toBeGreaterThan(0.5);
  });

  it('the same frame is the same picture however it is reached (scrub back and forth)', async () => {
    clearTearRuns();
    const t = await harness();
    const at = (s: number) => t.run('tear-apart', { detail: 32 }, {}, { seconds: s, ...small }) as Promise<Record<string, unknown>>;
    const a = await at(2);
    await at(0.5);
    await at(3);
    const b = await at(2);
    expect(await t.diff(a.image as never, b.image as never)).toBe(0);
  });

  it('Goo is a glossy lump that stretches into strands', async () => {
    clearTearRuns();
    const t = await harness();
    const a = (await t.run('tear-apart', { material: 'goo', detail: 40 }, {}, { seconds: 0, ...small })) as Record<string, unknown>;
    const b = (await t.run('tear-apart', { material: 'goo', detail: 40 }, {}, { seconds: 2.5, ...small })) as Record<string, unknown>;
    expect(await lit(t, a.image)).toBeGreaterThan(3000);
    expect(await t.diff(a.image as never, b.image as never)).toBeGreaterThan(1);
    expect((b.points as PointsValue).attrs.stretch.data.some((v) => v > 1.5)).toBe(true);
  });

  it('a wired picture is what tears: its aspect and colours become the sheet', async () => {
    clearTearRuns();
    const t = await harness();
    const pic = t.fromFn(80, 40, (x) => (x < 40 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const out = (await t.run('tear-apart', { detail: 32 }, { what: pic as never }, { seconds: 0, ...small })) as Record<string, unknown>;
    const pv = out.points as PointsValue;
    // 32 across, a 2:1 picture: 16 rows
    // 32 across, 16 rows (the first cut has split a few points)
    expect(pv.count).toBeGreaterThanOrEqual(32 * 16);
    expect(pv.count).toBeLessThan(32 * 16 + 30);
    const Cd = pv.attrs.Cd.data;
    expect(Cd[0]).toBeGreaterThan(0.9);
    expect(Cd[(31) * 4 + 2]).toBeGreaterThan(0.9);
    const xs = Array.from({ length: pv.count }, (_, i) => pv.P[i * 3]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(3.5);
  });

  it('"Tear here": a drawn line decides where the rip runs', async () => {
    clearTearRuns();
    const t = await harness();
    const line = t.maskFn(64, 48, (x) => (x >= 14 && x <= 17 ? 1 : 0));
    const out = (await t.run('tear-apart', { detail: 48 }, { weak: line as never }, { seconds: 3, ...small })) as Record<string, unknown>;
    const pv = out.points as PointsValue;
    let sx = 0, sw = 0;
    for (let i = 0; i < pv.count; i++) { const w = pv.attrs.torn.data[i]; sx += w * pv.P[i * 3]; sw += w; }
    expect(sw).toBeGreaterThan(5);
    // the line is a quarter of the way across a 4 wide sheet: x = -1
    expect(sx / sw).toBeLessThan(-0.4);
  });

  it('the view stands still: the same camera at the start and late, unless it follows the pieces or a Camera is wired', async () => {
    const box = [-2, -1, 0, 2, 1, 0];
    const height = (c: ReturnType<typeof stillCorners>) => c[1][1] - c[0][1];
    expect(stillCorners(box, 'paper', 'pulled', 4 / 3)).toEqual(stillCorners(box, 'stringy', 'rip', 4 / 3));
    expect(height(stillCorners(box, 'paper', 'pulled', 4 / 3))).toBeCloseTo(2 * Math.max(1.2, (0.82 * 4) / (4 / 3)));
    expect(height(stillCorners(box, 'paper', 'hang', 10))).toBeCloseTo(3);
    expect(height(stillCorners(box, 'goo', 'pulled', 10))).toBeCloseTo(4.9);

    clearTearRuns();
    const t = await harness();
    const seen = async (params: Record<string, unknown>, seconds: number, inputs: Record<string, unknown> = {}) => {
      liveViews.clear();
      const out = (await t.run('tear-apart', { detail: 32, ...params }, inputs as never, { seconds, ...small })) as Record<string, unknown>;
      return { image: out.image, camera: [...liveViews.values()][0]?.camera };
    };
    const first = await seen({}, 0);
    const late = await seen({}, 3);
    expect(first.camera).toBeTruthy();
    expect(late.camera).toEqual(first.camera);
    const followed = await seen({ followPieces: true }, 3);
    expect(followed.camera).not.toEqual(late.camera);
    const camera = { ...first.camera!, position: [6, 2, -8] as [number, number, number] };
    const wired = await seen({}, 3, { camera });
    expect(await t.diff(late.image as never, wired.image as never)).toBeGreaterThan(0.5);
  });

  it('settings: safe values, and the summary says what it is tearing', () => {
    const s = settingsOf({ material: 'goo', how: 'nonsense', pullSpeed: -3, substeps: 99, stiffness: 0 }, 24);
    expect(s.how).toBe('pulled');
    expect(s.pullSpeed).toBeGreaterThan(0);
    expect(s.substeps).toBe(20);
    expect(s.iterations).toBe(1);
    expect(s.fps).toBe(24);
    const sum = tear.summary!({ material: 'paper', how: 'rip', detail: 80 } as never, new Set(['what', 'weak']));
    expect(sum).toBe('Paper, ripped: your picture');
    const goo = tear.summary!({ material: 'goo', how: 'pulled', detail: 0 } as never, new Set());
    expect(goo).toMatch(/^Goo, pulled: 9\d\d points$/); // Auto is 60 for Goo
    expect(goo.length).toBeLessThanOrEqual(28);
    expect(tear.summary!({ material: 'paper', how: 'pulled', detail: 0 } as never, new Set()).length).toBeLessThanOrEqual(28);
  });
});
