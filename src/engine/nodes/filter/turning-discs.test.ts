import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { layoutOf, makeCloud, momentOf, staged } from '../../lib/turning-discs';
import type { ImageValue } from '../../types';

const N = 200;
const project = { width: N, height: N, fps: 25, duration: 4, loop: true };
const full = { size: 1, tallSize: 1, discs: 100 };

const make = async () => {
  const t = await harness();
  // A: red left, green right, B: blue top, yellow bottom
  const a = t.fromFn(N, N, (x) => (x < N / 2 ? [220, 30, 30, 255] : [30, 200, 30, 255]));
  const b = t.fromFn(N, N, (_x, y) => (y < N / 2 ? [30, 40, 210, 255] : [230, 210, 30, 255]));
  return { t, a, b };
};

describe('Turning Discs', () => {
  it('every row is a real shuffle, so front and side each cover every column once', () => {
    const c = makeCloud(90, 40);
    let moved = 0;
    for (let j = 0; j < 40; j++) {
      const row = Array.from(c.order.slice(j * 90, (j + 1) * 90));
      expect([...row].sort((x, y) => x - y)).toEqual(Array.from({ length: 90 }, (_, i) => i));
      moved += row.filter((v, k) => Math.abs(v - k) > 9).length;
    }
    expect(moved).toBeGreaterThan(90 * 40 * 0.3);
  });

  it('is sharp and flat at the two ends and loose in between', () => {
    expect(momentOf(0, 0, 1)).toMatchObject({ turn: 0, mess: 0, sharpA: 1, sharpB: 0 });
    expect(momentOf(1, 0, 1)).toMatchObject({ turn: 1, mess: 0, sharpA: 0, sharpB: 1 });
    expect(momentOf(0.5, 0, 1)).toMatchObject({ turn: 0.5, mess: 1, sharpA: 0, sharpB: 0 });
    const l = layoutOf(1440, 900, 1, 1, { size: 0.74, center: [0.5, 0.6], tallSize: 0.92, tallCenter: [0.5, 0.5] });
    expect(l).toMatchObject({ cx: 720, cy: 540, sideA: 666 });
    expect(layoutOf(390, 844, 1, 1, { size: 0.74, center: [0.5, 0.6], tallSize: 0.92, tallCenter: [0.5, 0.5] }).sideA).toBeCloseTo(358.8, 3);
  });

  it('at the ends it is the source picture', async () => {
    const { t, a, b } = await make();
    for (const [progress, want] of [[0, a], [1, b]] as const) {
      const out = await t.run('turning-discs', { ...full, progress }, { image: a, next: b }, { project });
      const got = await t.pixels(out.image as ImageValue);
      const px = await t.pixels(want);
      let worst = 0;
      for (let i = 0; i < px.data.length; i++) worst = Math.max(worst, Math.abs(got.data[i] - px.data[i]));
      expect(worst).toBeLessThanOrEqual(2);
    }
  });

  it('the discs alone read A from the front and B from the side', async () => {
    const { t, a, b } = await make();
    // just past each end the real picture is gone and the discs still stand on their grid
    for (const [progress, left, top] of [[0.1, [220, 30, 30], [220, 30, 30]], [0.9, [30, 40, 210], [30, 40, 210]]] as const) {
      const out = await t.run('turning-discs', { ...full, progress, mess: 0 }, { image: a, next: b }, { project });
      const px = await t.pixels(out.image as ImageValue);
      // mean colour over a patch in the upper left quarter
      const sum = [0, 0, 0];
      for (let y = 40; y < 60; y++) for (let x = 40; x < 60; x++) px.at(x, y).slice(0, 3).forEach((v, c) => (sum[c] += v / 400));
      const want = progress < 0.5 ? left : top;
      for (let c = 0; c < 3; c++) expect(Math.abs(sum[c] - want[c])).toBeLessThan(45);
    }
  });

  it('leaves everything around transparent when asked, and works with one picture', async () => {
    const { t, a } = await make();
    for (const progress of [0, 0.5, 1]) {
      const out = await t.run('turning-discs', { progress, size: 0.5, tallSize: 0.5, transparent: true, discs: 80 }, { image: a }, { project });
      const px = await t.pixels(out.image as ImageValue);
      expect(px.at(2, 2)[3]).toBe(0);
      expect(px.data.some((v) => v > 0)).toBe(true);
    }
    // alone, B is the mirror image of A
    const end = await t.pixels((await t.run('turning-discs', { ...full, progress: 1 }, { image: a }, { project })).image as ImageValue);
    expect(end.at(40, 100)[1]).toBeGreaterThan(150);
    expect(end.at(160, 100)[0]).toBeGreaterThan(150);
  });

  it('at rest, drawn only where the picture stands, it is the same as drawn whole', async () => {
    const { t, a, b } = await make();
    const flat = (n: number) => t.fromFn(n, n, () => [90, 120, 60, 255]);
    for (const progress of [0, 1]) {
      const p = { size: 0.5, tallSize: 0.5, discs: 60, transparent: true, background: [0, 0, 0, 0], shadow: 0.6, progress };
      const part = await t.pixels((await t.run('turning-discs', p, { image: a, next: b, behind: flat(N) }, { project })).image as ImageValue);
      // (another size behind: every pixel is drawn)
      const whole = await t.pixels((await t.run('turning-discs', p, { image: a, next: b, behind: flat(N / 2) }, { project })).image as ImageValue);
      let worst = 0;
      for (let i = 0; i < part.data.length; i++) worst = Math.max(worst, Math.abs(part.data[i] - whole.data[i]));
      expect(worst).toBeLessThanOrEqual(1);
    }
  });

  it('drawn straight onto what is behind, it looks as the discs laid over it', async () => {
    const { t, a, b } = await make();
    const grey = t.solid(N, N, [120, 130, 140, 255]);
    const p = { size: 0.6, tallSize: 0.6, discs: 80, transparent: true, progress: 0.5 };
    const over = await t.pixels((await t.run('turning-discs', p, { image: a, next: b, behind: grey }, { project })).image as ImageValue);
    const alone = await t.pixels((await t.run('turning-discs', p, { image: a, next: b }, { project })).image as ImageValue);
    let worst = 0;
    for (let i = 0; i < over.data.length; i += 4) {
      // the picture read back has straight alpha
      const al = alone.data[i + 3] / 255;
      // a highlight can be brighter than its own cover: reading it back with straight alpha cuts it off
      if (Math.max(alone.data[i], alone.data[i + 1], alone.data[i + 2]) > 250) continue;
      for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(over.data[i + c] - (alone.data[i + c] * al + [120, 130, 140][c] * (1 - al))));
    }
    // blending disc by disc onto a picture rounds a little differently at soft edges and highlights than laying the finished sheet on it
    expect(worst).toBeLessThanOrEqual(10);
  });

  it('repeats exactly with the loop', async () => {
    const { t, a, b } = await make();
    const r = await t.loopCheck('turning-discs', { progress: 0.5, discs: 60 }, { image: a, next: b }, { frames: 24, size: { width: N, height: N }, exact: true });
    expect(r.motion, r.text).toBeGreaterThan(0.05);
    expect(r.exactDiff, r.text).toBe(0);
  });

  it('the sharp picture can be clicked when Opens project is set, the cloud cannot', async () => {
    const { t, a, b } = await make();
    const spots = async (p: Record<string, unknown>) => ((await t.run('turning-discs', { ...full, ...p }, { image: a, next: b }, { project })).image as ImageValue).spots;
    expect(await spots({ progress: 0 })).toBeUndefined();
    expect(await spots({ progress: 0, opens: 3 })).toEqual([{ item: 3, quad: [0, 0, 1, 0, 1, 1, 0, 1] }]);
    expect(await spots({ progress: 0.5, opens: 3 })).toBeUndefined();
  });
});

describe('the open stage', () => {
  const home = { cx: 0.5, cy: 0.5, sideA: 0.4, sideB: 0.4, a: [1, 1] as [number, number], b: [1, 1] as [number, number] };
  const to = (amount: number) => staged(home, 2, 1, { amount, x: 0.4, y: 0.1, w: 0.5, h: 0.8 });
  it('goes from where it was to the box, keeping the shape of the picture', () => {
    expect(to(0)).toMatchObject({ cx: 0.5, cy: 0.5, sideA: 0.4 });
    const open = to(1);
    expect(open.cx).toBeCloseTo(0.65, 6);
    expect(open.cy).toBeCloseTo(0.5, 6);
    expect(open.a).toEqual([0.5, 0.25]);
  });
});
