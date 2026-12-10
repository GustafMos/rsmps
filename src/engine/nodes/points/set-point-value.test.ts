import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { PointsValue } from '../../types';
import { square } from './ops-testutil';

const run = async (params: Record<string, unknown>) => {
  const t = await harness();
  return (await t.run('set-point-value', params, { points: square() as never })).points as unknown as PointsValue;
};

describe('set-point-value', () => {
  it('sets one fixed colour on every point, leaving positions and tris alone', async () => {
    const r = await run({ name: 'Cd', how: 'fixed', color: [0.2, 0.4, 0.6, 1] });
    expect(r.attrs.Cd.size).toBe(4);
    for (let i = 0; i < 4; i++) expect(Array.from(r.attrs.Cd.data.slice(i * 4, i * 4 + 4)).map((v) => +v.toFixed(3))).toEqual([0.2, 0.4, 0.6, 1]);
    expect(Array.from(r.tris!)).toEqual([0, 1, 2, 0, 2, 3]);
  });

  it('colours by height through the gradient: lowest first stop, highest last stop', async () => {
    const r = await run({ name: 'Cd', how: 'height', palette: [[1, 0, 0], [0, 0, 1]] });
    expect(Array.from(r.attrs.Cd.data.slice(0, 4))).toEqual([1, 0, 0, 1]); // y = 0
    expect(Array.from(r.attrs.Cd.data.slice(8, 12))).toEqual([0, 0, 1, 1]); // y = 2
  });

  it('sizes by height From..To, sets custom names, random is seeded', async () => {
    const s = await run({ name: 'size', how: 'height', from: 1, to: 3 });
    expect(Array.from(s.attrs.size.data)).toEqual([1, 1, 3, 3]);
    const c = await run({ name: 'custom', custom: 'heat', how: 'fixed', value: 7 });
    expect(Array.from(c.attrs.heat.data)).toEqual([7, 7, 7, 7]);
    const r1 = await run({ name: 'size', how: 'random', from: 0, to: 1, seed: 5 });
    const r2 = await run({ name: 'size', how: 'random', from: 0, to: 1, seed: 5 });
    const r3 = await run({ name: 'size', how: 'random', from: 0, to: 1, seed: 6 });
    expect(Array.from(r1.attrs.size.data)).toEqual(Array.from(r2.attrs.size.data));
    expect(Array.from(r1.attrs.size.data)).not.toEqual(Array.from(r3.attrs.size.data));
    const d = await run({ name: 'size', how: 'distance', from: 0, to: 1 });
    expect(Math.max(...d.attrs.size.data)).toBeCloseTo(1, 5);
  });
});
