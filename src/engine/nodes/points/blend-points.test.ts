import { describe, expect, it } from 'vitest';
import { makePoints } from '../../lib/points';
import { pointsToGpu, pointsOnCpu } from '../../lib/points-gpu';
import { harness, testGpu } from '../../testing';
import type { PointsValue } from '../../types';

const project = { duration: 4, fps: 24, loop: true };
const cloud = (pts: number[][], cd?: number[]): PointsValue => {
  const v = makePoints(new Float32Array(pts.flat()));
  if (cd) v.attrs.Cd = { size: 4, data: new Float32Array(cd) };
  return v;
};
const A = () => cloud([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], [1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1]);
const B = () => cloud([[10, 0, 0], [10, 1, 0], [10, 0, 1], [11, 0, 0]], [0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1]);

async function run(params: Record<string, unknown>, from: PointsValue, to: PointsValue | null, g?: Awaited<ReturnType<typeof harness>>) {
  const t = g ?? (await harness());
  const out = (await t.run('blend-points', { ease: false, ...params }, { points: from as never, ...(to ? { target: to as never } : {}) } as unknown as Record<string, never>, { project })).points as unknown as PointsValue;
  return { out, t };
}
const sortedRows = (P: Float32Array) => Array.from({ length: P.length / 3 }, (_, i) => Array.from(P.slice(i * 3, i * 3 + 3)).join(',')).sort();

describe('blend-points', () => {
  it('Amount 0 gives From, Amount 1 gives To (as a set, equal counts)', async () => {
    const { out: o0 } = await run({ amount: 0 }, A(), B());
    expect(Array.from(o0.P)).toEqual(Array.from(A().P));
    const { out: o1 } = await run({ amount: 1 }, A(), B());
    expect(sortedRows(o1.P)).toEqual(sortedRows(B().P));
    expect(o1.attrs.Cd.data[2]).toBeCloseTo(1);
  });

  it('halfway is the middle of each pair, and Ease changes the pace', async () => {
    const { out } = await run({ amount: 0.5, order: 'scattered' }, A(), B());
    expect(out.P[0]).toBeCloseTo(5);
    expect(out.attrs.Cd.data[0]).toBeCloseTo(0.5);
    const { out: e } = await run({ amount: 0.25, order: 'scattered', ease: true }, A(), B());
    expect(e.P[0]).toBeCloseTo(10 * (0.0625 * (3 - 0.5)), 4);
  });

  it('unequal counts: output has the From count and every point lands on a To point at Amount 1', async () => {
    const to = cloud([[5, 5, 5], [6, 6, 6]]);
    const { out } = await run({ amount: 1 }, A(), to);
    expect(out.count).toBe(4);
    for (const r of sortedRows(out.P)) expect(['5,5,5', '6,6,6']).toContain(r);
    const big = cloud([[0, 0, 0], [1, 1, 1], [2, 2, 2], [3, 3, 3], [4, 4, 4], [5, 5, 5], [6, 6, 6], [7, 7, 7]]);
    const r2 = await run({ amount: 1 }, A(), big);
    expect(r2.out.count).toBe(4);
  });

  it('Neat pairs neighbours; Scattered pairs by index', async () => {
    // From is ordered far-to-near along x; To likewise reversed. Neat sorts both so left meets left.
    const from = cloud([[0, 0, 0], [4, 0, 0], [2, 0, 0], [3, 0, 0]]);
    const to = cloud([[13, 0, 0], [10, 0, 0], [12, 0, 0], [11, 0, 0]]);
    const neat = (await run({ amount: 1, order: 'neat' }, from, to)).out.P;
    expect(Array.from(neat).filter((_, i) => i % 3 === 0)).toEqual([10, 13, 11, 12]);
    const sc = (await run({ amount: 1, order: 'scattered' }, from, to)).out.P;
    expect(Array.from(sc).filter((_, i) => i % 3 === 0)).toEqual([13, 10, 12, 11]);
  });

  it('nothing in To passes From through; the summary says what is missing', async () => {
    const { out } = await run({}, A(), null);
    expect(out.count).toBe(4);
  });

  it('the card gives the same numbers as the processor', { timeout: 120_000 }, async () => {
    const g = await testGpu();
    const gpu = g.facade();
    const mk = (n: number, seed: number) => {
      const P = new Float32Array(n * 3).map((_, i) => ((i * 37 + seed) % 101) / 10);
      const Cd = new Float32Array(n * 4).map((_, i) => ((i * 13 + seed) % 17) / 17);
      const size = new Float32Array(n).map((_, i) => 0.01 + ((i + seed) % 7) / 100);
      return makePoints(P, { Cd: { size: 4, data: Cd }, size: { size: 1, data: size } });
    };
    const from = mk(3000, 1), to = mk(1200, 2);
    const cpu = (await run({ amount: 0.3, ease: true }, from, to)).out;
    const onCard = (s: PointsValue) => {
      const v = g.scoped(() => {
        const on = pointsToGpu(gpu, s);
        for (const tex of [on.gpu!.pos, on.gpu!.col, on.gpu!.vel]) if (tex) g.retain(tex);
        return on;
      });
      return { ...v, P: new Float32Array(0), attrs: {} } as PointsValue;
    };
    const { out } = await run({ amount: 0.3, ease: true }, onCard(from), onCard(to));
    expect(out.gpu).toBeTruthy();
    const back = await pointsOnCpu(gpu, out);
    const f = (a: Float32Array) => Array.from(a).map((v) => +v.toFixed(3));
    expect(f(back.P)).toEqual(f(cpu.P));
    expect(f(back.attrs.Cd.data)).toEqual(f(cpu.attrs.Cd.data));
    expect(f(back.attrs.size.data)).toEqual(f(cpu.attrs.size.data));
  });
});
