import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { PointsValue } from '../../types';
import { square } from './ops-testutil';

const project = { duration: 4, fps: 24, loop: true };
const run = async (params: Record<string, unknown>, seconds = 0) => {
  const t = await harness();
  return (await t.run('noise-move-points', params, { points: square() as never }, { seconds, project })).points as unknown as PointsValue;
};
const maxDiff = (a: Float32Array, b: Float32Array) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);

describe('noise-move-points', () => {
  it('moves points, bounded by Strength, deterministic, with tris kept', async () => {
    const a = await run({ strength: 0.3, seed: 2 });
    const b = await run({ strength: 0.3, seed: 2 });
    expect(maxDiff(a.P, square().P)).toBeGreaterThan(0);
    expect(maxDiff(a.P, square().P)).toBeLessThanOrEqual(0.3 + 1e-6);
    expect(Array.from(a.P)).toEqual(Array.from(b.P));
    expect(Array.from(a.tris!)).toEqual([0, 1, 2, 0, 2, 3]);
    expect(maxDiff((await run({ strength: 0 })).P, square().P)).toBe(0);
  });

  it('is still at Speed 0, flows above 0, and the loop closes', async () => {
    expect(Array.from((await run({ strength: 1 }, 0)).P)).toEqual(Array.from((await run({ strength: 1 }, 2)).P));
    const f0 = await run({ strength: 1, size: 0.7, speed: 2 }, 0);
    const f1 = await run({ strength: 1, size: 0.7, speed: 2 }, 0.5);
    const fEnd = await run({ strength: 1, size: 0.7, speed: 2 }, 4);
    expect(maxDiff(f0.P, f1.P)).toBeGreaterThan(1e-3);
    expect(maxDiff(f0.P, fEnd.P)).toBeLessThan(1e-4);
  });
});
