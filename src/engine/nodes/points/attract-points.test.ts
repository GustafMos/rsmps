import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { buildPath } from '../../lib/path';
import type { PointsValue } from '../../types';
import { square } from './ops-testutil';

const run = async (params: Record<string, unknown>, inputs: Record<string, unknown> = {}) => {
  const t = await harness();
  return (await t.run('attract-points', params, { points: square() as never, ...inputs } as never)).points as unknown as PointsValue;
};

describe('attract-points', () => {
  it('Strength 1 puts every point on the position; 0.5 goes half way; 0 does nothing', async () => {
    const all = await run({ strength: 1, positionX: 5, positionY: 6, positionZ: 7 });
    for (let i = 0; i < 4; i++) expect([all.P[i * 3], all.P[i * 3 + 1], all.P[i * 3 + 2]]).toEqual([5, 6, 7]);
    const half = await run({ strength: 0.5, positionX: 4 });
    expect(half.P[0]).toBeCloseTo(2, 5);
    expect(Array.from((await run({ strength: 0 })).P)).toEqual(Array.from(square().P));
    expect(Array.from(half.tris!)).toEqual([0, 1, 2, 0, 2, 3]);
  });

  it('Reach only pulls points that are near', async () => {
    const r = await run({ strength: 1, radius: 1.5, positionX: 0 }); // target is the origin: point 0 at distance 0 lands, (1,2,0) at 2.2 stays
    expect(r.P[0]).toBe(0);
    expect(r.P[3]).toBeLessThan(1); // (1,0,0) is pulled in
    expect([r.P[6], r.P[7]]).toEqual([1, 2]);
  });

  it('a wired path pulls toward its nearest point', async () => {
    const rail = buildPath([[-10, 5, 0], [10, 5, 0]], false, 'sharp');
    const r = await run({ strength: 1 }, { path: rail });
    for (let i = 0; i < 4; i++) {
      expect(r.P[i * 3 + 1]).toBeCloseTo(5, 3);
      expect(Math.abs(r.P[i * 3] - square().P[i * 3])).toBeLessThan(0.2);
    }
  });
});
