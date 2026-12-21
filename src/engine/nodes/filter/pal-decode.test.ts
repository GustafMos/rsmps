import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';

async function mean(t: Awaited<ReturnType<typeof harness>>, v: unknown): Promise<number[][]> {
  const px = await t.pixels(v as never);
  const rows: number[][] = [];
  for (let y = 0; y < 16; y++) {
    const r = [0, 0, 0];
    for (let x = 8; x < 24; x++) { const c = px.at(x, y); r[0] += c[0] / 16; r[1] += c[1] / 16; r[2] += c[2] / 16; }
    rows.push(r);
  }
  return rows;
}

describe('pal-decode', () => {
  const src = (t: Awaited<ReturnType<typeof harness>>) => t.fromFn(32, 16, (x) => [200, 90 + x, 60, 255]);
  const base = { lines: 16, crosstalk: 0, chromaBw: 0 };

  it('changes the picture at its defaults', async () => {
    const t = await harness();
    const s = src(t);
    const a = await mean(t, s);
    const b = await mean(t, (await t.run('pal-decode', {}, { image: s })).image);
    let d = 0;
    for (let i = 0; i < 16; i++) d += Math.abs(a[i][0] - b[i][0]) + Math.abs(a[i][2] - b[i][2]);
    expect(d).toBeGreaterThan(40);
  });

  it('Delay Line off shows Hanover bars (even and odd lines differ), on evens them out', async () => {
    const t = await harness();
    const s = src(t);
    const off = await mean(t, (await t.run('pal-decode', { ...base, phaseError: 30, delayLine: false }, { image: s })).image);
    const on = await mean(t, (await t.run('pal-decode', { ...base, phaseError: 30, delayLine: true }, { image: s })).image);
    expect(Math.abs(off[4][0] - off[5][0])).toBeGreaterThan(15);
    expect(Math.abs(on[4][0] - on[5][0])).toBeLessThan(4);
    expect(on).not.toEqual(off);
  });

  it('phase 0 with the delay line on keeps the brightness', async () => {
    const t = await harness();
    const s = src(t);
    const out = await t.pixels((await t.run('pal-decode', { phaseError: 0, delayLine: true }, { image: s })).image as never);
    const ref = await t.pixels(s as never);
    const luma = (c: ArrayLike<number>) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
    for (const [x, y] of [[8, 4], [16, 8], [22, 12]]) expect(Math.abs(luma(out.at(x, y)) - luma(ref.at(x, y)))).toBeLessThan(15);
  });

  it('grey stays grey', async () => {
    const t = await harness();
    const out = await t.pixels((await t.run('pal-decode', { phaseError: 60 }, { image: t.solid(16, 16, [128, 128, 128, 255]) })).image as never);
    const [r, g, b] = out.at(8, 8);
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(6);
  });
});
