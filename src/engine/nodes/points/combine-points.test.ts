import { describe, expect, it } from 'vitest';
import { harness, testGpu } from '../../testing';
import type { PointsValue } from '../../types';
import { pointsOnCpu, pointsToGpu } from '../../lib/points-gpu';
import { makePoints } from '../../lib/points';
import { square } from './ops-testutil';

const run = async (inputs: PointsValue[]) => {
  const t = await harness();
  return (await t.run('combine-points', {}, { points: inputs as never })).points as unknown as PointsValue | null;
};
const f = (a: Float32Array) => Array.from(a);

describe('combine-points', () => {
  it('nothing wired gives null', async () => {
    expect(await run([])).toBeNull();
  });

  it('one input passes through unchanged, tris and all', async () => {
    const s = square();
    expect(await run([s])).toBe(s);
  });

  it('joins in wire order and fills missing values with defaults', async () => {
    const a = square(); // Cd, tris
    const b: PointsValue = { kind: 'points', count: 2, P: new Float32Array([5, 5, 5, 6, 6, 6]), attrs: { size: { size: 1, data: new Float32Array([2, 3]) }, mass: { size: 1, data: new Float32Array([7, 8]) } } };
    const r = (await run([a, b]))!;
    expect(r.count).toBe(6);
    expect(f(r.P.subarray(0, 3))).toEqual([0, 0, 0]);
    expect(f(r.P.subarray(12))).toEqual([5, 5, 5, 6, 6, 6]);
    expect(f(r.attrs.Cd.data.subarray(16))).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    expect(f(r.attrs.Cd.data.subarray(0, 4))).toEqual([1, 0, 0, 1]);
    expect(f(r.attrs.size.data)).toEqual([1, 1, 1, 1, 2, 3]);
    expect(f(r.attrs.mass.data)).toEqual([0, 0, 0, 0, 7, 8]);
    expect(r.tris).toBeUndefined();
    expect(r.from).toBeUndefined();
  });

  it('same name with different sizes uses the largest and pads with defaults', async () => {
    const a: PointsValue = { kind: 'points', count: 1, P: new Float32Array(3), attrs: { N: { size: 3, data: new Float32Array([1, 0, 0]) }, Cd: { size: 3, data: new Float32Array([0.5, 0.5, 0.5]) } } };
    const b: PointsValue = { kind: 'points', count: 1, P: new Float32Array(3), attrs: { Cd: { size: 4, data: new Float32Array([0, 0, 0, 0.5]) } } };
    const r = (await run([a, b]))!;
    expect(r.attrs.Cd.size).toBe(4);
    expect(f(r.attrs.Cd.data)).toEqual([0.5, 0.5, 0.5, 1, 0, 0, 0, 0.5]);
    expect(f(r.attrs.N.data)).toEqual([1, 0, 0, 0, 1, 0]);
  });

  it('ids stay unique', async () => {
    const mk = (n: number, ids?: number[]): PointsValue => ({ kind: 'points', count: n, P: new Float32Array(n * 3), attrs: ids ? { id: { size: 1, data: Float32Array.from(ids) } } : {} });
    const r = (await run([mk(3, [0, 1, 2]), mk(2, [0, 1]), mk(2)]))!;
    expect(f(r.attrs.id.data)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    const ids = new Set(r.attrs.id.data);
    expect(ids.size).toBe(7);
  });

  it('GPU inputs give the same result as CPU', { timeout: 120_000 }, async () => {
    const g = await testGpu();
    const gpu = g.facade();
    const cloud = (n: number, seed: number) => {
      const P = new Float32Array(n * 3).map((_, i) => ((i * 37 + seed) % 101) / 10);
      const Cd = new Float32Array(n * 4).map((_, i) => ((i * 13 + seed) % 17) / 17);
      const size = new Float32Array(n).map((_, i) => 0.01 + ((i + seed) % 7) / 100);
      return makePoints(P, { Cd: { size: 4, data: Cd }, size: { size: 1, data: size } });
    };
    const sets = [cloud(30000, 1), cloud(2500, 2), cloud(30000, 3)];
    const cpu = (await run(sets))!;
    const onCard = sets.map((s) => {
      const v = g.scoped(() => {
        const on = pointsToGpu(gpu, s);
        for (const tex of [on.gpu!.pos, on.gpu!.col, on.gpu!.vel]) if (tex) g.retain(tex); // keep the inputs alive past the scope
        return on;
      });
      return { ...v, P: new Float32Array(0), attrs: {} };
    });
    const out = (await run(onCard as PointsValue[]))!;
    expect(out.gpu).toBeTruthy();
    expect(out.count).toBe(62500);
    const back = await pointsOnCpu(gpu, out);
    expect(f(back.P)).toEqual(f(cpu.P));
    expect(f(back.attrs.Cd.data)).toEqual(f(cpu.attrs.Cd.data));
    expect(f(back.attrs.size.data)).toEqual(f(cpu.attrs.size.data));
  });
});
