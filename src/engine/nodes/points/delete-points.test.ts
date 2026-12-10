import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { PointsValue } from '../../types';
import { square } from './ops-testutil';

const run = async (params: Record<string, unknown>, pts: PointsValue = square()) => {
  const t = await harness();
  return (await t.run('delete-points', params, { points: pts as never })).points as unknown as PointsValue;
};

describe('delete-points', () => {
  it('Above a height removes those points, remaps attributes, keeps only whole triangles, drops from', async () => {
    const pts = { ...square(), from: { kind: 'path', closed: true } } as PointsValue;
    const r = await run({ rule: 'above', height: 1 }, pts);
    expect(r.count).toBe(2);
    expect(Array.from(r.P)).toEqual([0, 0, 0, 1, 0, 0]);
    expect(Array.from(r.attrs.Cd.data)).toEqual([1, 0, 0, 1, 0, 1, 0, 1]);
    expect(r.tris).toBeUndefined();
    expect(r.from).toBeUndefined();
  });

  it('keeps triangles whose three points survive, renumbered', async () => {
    const r = await run({ rule: 'below', height: 0.5 }); // keeps points 2 and 3 only... y=2
    expect(r.count).toBe(2);
    const keep0 = await run({ rule: 'outside-sphere', radius: 2.3 }); // (1,2,0) is 2.24: all stay
    expect(keep0.count).toBe(4);
    expect(Array.from(keep0.tris!)).toEqual([0, 1, 2, 0, 2, 3]);
    const pts = { ...square(), count: 5, P: new Float32Array([0, 0, 0, 1, 0, 0, 1, 2, 0, 0, 2, 0, 9, 9, 9]), attrs: { Cd: { size: 4 as const, data: new Float32Array(20) } } };
    const r2 = await run({ rule: 'outside-sphere', radius: 5 }, pts as PointsValue);
    expect(r2.count).toBe(4);
    expect(Array.from(r2.tris!)).toEqual([0, 1, 2, 0, 2, 3]);
    const r3 = await run({ rule: 'outside-box', boxX: 0.5, boxY: 5, boxZ: 5 }); // points with x = 1 go
    expect(r3.count).toBe(2);
    expect(r3.tris).toBeUndefined();
  });

  it('random share is seeded and about right; value rules use a named value', async () => {
    const n = 2000;
    const big: PointsValue = { kind: 'points', count: n, P: new Float32Array(n * 3), attrs: { size: { size: 1, data: Float32Array.from({ length: n }, (_, i) => i / n) } } };
    const a = await run({ rule: 'random', fraction: 0.25, seed: 9 }, big);
    const b = await run({ rule: 'random', fraction: 0.25, seed: 9 }, big);
    expect(a.count).toBe(b.count);
    expect(Math.abs(a.count - 1500)).toBeLessThan(100);
    const lo = await run({ rule: 'value-below', attr: 'size', value: 0.5 }, big);
    expect(lo.count).toBe(1000);
    expect(Math.min(...lo.attrs.size.data)).toBeGreaterThanOrEqual(0.5);
    expect((await run({ rule: 'value-above', attr: 'nope', value: 0 }, big)).count).toBe(n);
  });
});
