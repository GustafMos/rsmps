import { describe, expect, it } from 'vitest';
import { makePoints } from './points';
import { gpuPointsWidth, pointsOnCpu, pointsToGpu } from './points-gpu';
import { testGpu } from '../testing';

const cloud = (n: number) => {
  const P = new Float32Array(n * 3).map((_, i) => ((i * 37) % 101) / 10 - 5);
  const Cd = new Float32Array(n * 4).map((_, i) => ((i * 13) % 17) / 17);
  const size = new Float32Array(n).map((_, i) => 0.01 + (i % 7) / 100);
  const v = new Float32Array(n * 3).map((_, i) => ((i * 11) % 23) - 11);
  const age = new Float32Array(n).map((_, i) => i / 3);
  return makePoints(P, { Cd: { size: 4, data: Cd }, size: { size: 1, data: size }, v: { size: 3, data: v }, age: { size: 1, data: age } });
};

describe('points on the graphics card', () => {
  it('width: the count when small, 2048 when big, never 0', () => {
    expect(gpuPointsWidth(0)).toBe(1);
    expect(gpuPointsWidth(5)).toBe(5);
    expect(gpuPointsWidth(5000)).toBe(2048);
  });

  it('round trip CPU -> GPU -> CPU is equal (small, one row, many rows)', { timeout: 120_000 }, async () => {
    const g = await testGpu();
    const gpu = g.facade();
    for (const n of [1, 7, 2048, 5000]) {
      const src = cloud(n);
      const onCard = g.scoped(() => pointsToGpu(gpu, src));
      expect(onCard.gpu).toBeTruthy();
      expect(onCard.P).toBe(src.P);
      const gpuOnly = { ...onCard, P: new Float32Array(0), attrs: {} };
      const back = await pointsOnCpu(gpu, gpuOnly);
      expect(back.count).toBe(n);
      expect(Array.from(back.P)).toEqual(Array.from(src.P));
      expect(Array.from(back.attrs.Cd.data)).toEqual(Array.from(src.attrs.Cd.data));
      expect(Array.from(back.attrs.size.data)).toEqual(Array.from(src.attrs.size.data));
      expect(Array.from(back.attrs.v.data)).toEqual(Array.from(src.attrs.v.data));
      expect(Array.from(back.attrs.age.data)).toEqual(Array.from(src.attrs.age.data));
      expect(await pointsOnCpu(gpu, gpuOnly)).toBe(back); // read once
      expect(await pointsOnCpu(gpu, back)).toBe(back); // already on the processor
    }
  });

  it('count 0 is cheap and correct', { timeout: 120_000 }, async () => {
    const g = await testGpu();
    const gpu = g.facade();
    const e = makePoints(new Float32Array(0));
    const onCard = g.scoped(() => pointsToGpu(gpu, e));
    expect(onCard.count).toBe(0);
    expect((await pointsOnCpu(gpu, onCard)).P.length).toBe(0);
    expect(await pointsOnCpu(gpu, e)).toBe(e);
  });
});
