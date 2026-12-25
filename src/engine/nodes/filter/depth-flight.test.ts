import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';
import { frameOf, moment } from '../../lib/fall/flight';

const W = 320;
const H = 180;
const project = { width: W, height: H, fps: 25, duration: 4, loop: true };
const times = { forms: 0.08, sharp: 0.27, leaves: 0.77 };

const make = async () => {
  const t = await harness();
  const picture = t.fromFn(W, H, (x, y) => [(x * 255) / W, (y * 255) / H, (Math.floor(x / 20) + Math.floor(y / 20)) % 2 ? 200 : 40, 255]);
  const depth = t.fromFn(W, H, (x, y) => {
    const d = Math.round(255 * Math.max(0, 1 - Math.hypot(x - W / 2, y - H / 2) / 120));
    return [d, d, d, 255];
  });
  return { t, picture, depth };
};

describe('Depth Flight', () => {
  it('frames a wide picture to fill a wide screen exactly', () => {
    const f = frameOf(16 / 9, 16 / 9, 0.5);
    expect(f.hy).toBeCloseTo(0.466, 6);
    expect(f.hx).toBeCloseTo(0.466 * (16 / 9), 6);
    expect(moment(0.47, times)).toMatchObject({ camZ: 0, still: 1, through: 0, toPoint: 0, tear: 0 });
  });

  it('on a tall screen it keeps the focus column, or shows the whole width when asked', () => {
    const A = 390 / 844;
    const half = 0.466 * A;
    const cropped = frameOf(16 / 9, A, 0.7);
    expect(cropped.hx).toBeGreaterThan(half * 2);
    expect(cropped.fu).toBeCloseTo(0.7, 6);
    const whole = frameOf(16 / 9, A, 0.5, 1);
    expect(whole.hx).toBeCloseTo(half * 1.04, 6);
  });

  it('at the sharp moment, straight on, it is exactly the picture', async () => {
    const { t, picture, depth } = await make();
    const out = await t.run('depth-flight', { progress: 0.47, softEdge: 0 }, { image: picture, depth }, { project });
    const got = await t.pixels(out.image as ImageValue);
    const want = await t.pixels(picture);
    expect([got.width, got.height]).toEqual([W, H]);
    let worst = 0;
    let sum = 0;
    for (let i = 0; i < want.data.length; i++) {
      const d = Math.abs(got.data[i] - want.data[i]);
      worst = Math.max(worst, d);
      sum += d;
    }
    expect(sum / want.data.length).toBeLessThan(0.6);
    expect(worst).toBeLessThanOrEqual(3);
  });

  it('Alive at rest keeps loose dust on the sharp picture, and Open moves it aside', async () => {
    const { t, picture, depth } = await make();
    const at = async (params: Record<string, unknown>) => (await t.run('depth-flight', { progress: 0.47, softEdge: 0, sway: 0, ...params }, { image: picture, depth }, { project })).image as ImageValue;
    const still = await at({});
    expect(await t.diff(still, await at({ restLife: 1 }))).toBeGreaterThan(0.02);
    const open = await t.pixels(await at({ open: 1 }));
    // the picture has gone to the left: its right side is see-through now
    expect(open.at(W - 10, H / 2)[3]).toBeLessThan(128);
    expect((await t.pixels(still)).at(W - 10, H / 2)[3]).toBe(255);
  });

  it('is empty before it gathers and after it has flown through, and transparent around in between', async () => {
    const { t, picture } = await make();
    for (const progress of [-0.4, 1]) {
      const px = await t.pixels((await t.run('depth-flight', { progress }, { image: picture }, { project })).image as ImageValue);
      expect(px.data.every((v) => v === 0)).toBe(true);
    }
    const mid = await t.pixels((await t.run('depth-flight', { progress: 0.2 }, { image: picture }, { project })).image as ImageValue);
    expect(mid.at(0, 0)[3]).toBeLessThan(128);
    expect(mid.at(W / 2, H / 2)[3]).toBeGreaterThan(200);
  });

  it('gives a depth map: bright is near, black is nothing', async () => {
    const { t, picture, depth } = await make();
    const out = await t.run('depth-flight', { progress: 0.47 }, { image: picture, depth }, { project });
    const px = await t.pixels(out.depth as ImageValue);
    // half the picture's size
    expect((out.depth as ImageValue).width).toBe(W / 2);
    expect(px.at(W / 4, H / 4)[0]).toBeGreaterThan(200);
    expect(px.at(1, 1)[0]).toBeLessThan(20);
  });

  it('repeats exactly with the loop', async () => {
    const { t, picture } = await make();
    const r = await t.loopCheck('depth-flight', { progress: 0.2 }, { image: picture }, { frames: 24, size: { width: W, height: H }, exact: true });
    expect(r.motion, r.text).toBeGreaterThan(0.05);
    expect(r.exactDiff, r.text).toBe(0);
  });

  it('draws Behind under the flight, also when nothing of the flight shows', async () => {
    const { t, picture } = await make();
    const behind = t.solid(W, H, [10, 200, 30, 255]);
    const at = async (progress: number) => t.pixels((await t.run('depth-flight', { progress }, { image: picture, behind }, { project })).image as ImageValue);
    expect((await at(1)).at(5, 5)).toEqual([10, 200, 30, 255]);
    const some = await at(0.47);
    expect(some.at(1, 1)[3]).toBe(255);
  });

  it('Gathered below 1 leaves the picture not yet formed', async () => {
    const { t, picture } = await make();
    const run = async (gathered: number) => (await t.run('depth-flight', { progress: 0.09, gathered }, { image: picture }, { project })).image as ImageValue;
    expect(await t.diff(await run(1), await run(0.55))).toBeGreaterThan(1);
  });
});
