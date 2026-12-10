import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { PointsValue } from '../../types';
import { square } from './ops-testutil';

const project = { duration: 4, fps: 24, loop: true };
const run = async (params: Record<string, unknown>, seconds = 0) => {
  const t = await harness();
  return (await t.run('jitter-points', params, { points: square() as never }, { seconds, project })).points as unknown as PointsValue;
};
const maxDiff = (a: Float32Array, b: Float32Array) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);

describe('jitter-points', () => {
  it('moves points by at most Amount, deterministically per seed, and keeps tris and values', async () => {
    const a = await run({ amount: 0.2, seed: 3 });
    const b = await run({ amount: 0.2, seed: 3 });
    const c = await run({ amount: 0.2, seed: 4 });
    const d = maxDiff(a.P, square().P);
    expect(d).toBeGreaterThan(0);
    expect(d).toBeLessThanOrEqual(0.2 + 1e-6);
    expect(Array.from(a.P)).toEqual(Array.from(b.P));
    expect(maxDiff(a.P, c.P)).toBeGreaterThan(0);
    expect(Array.from(a.tris!)).toEqual([0, 1, 2, 0, 2, 3]);
    expect(a.attrs.Cd.data).toEqual(square().attrs.Cd.data);
  });

  it('is still when Every frame is off, changes when on, and the loop closes', async () => {
    const off0 = await run({ amount: 0.2 }, 0);
    const off1 = await run({ amount: 0.2 }, 1);
    expect(Array.from(off0.P)).toEqual(Array.from(off1.P));
    const on0 = await run({ amount: 0.2, everyFrame: true }, 0);
    const on1 = await run({ amount: 0.2, everyFrame: true }, 0.05);
    const onEnd = await run({ amount: 0.2, everyFrame: true }, 4);
    expect(maxDiff(on0.P, on1.P)).toBeGreaterThan(1e-3);
    expect(maxDiff(on0.P, onEnd.P)).toBeLessThan(1e-5);
  });
});
