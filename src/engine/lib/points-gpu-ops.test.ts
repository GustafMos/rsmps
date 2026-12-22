import { describe, expect, it } from 'vitest';
import { harness, testGpu } from '../testing';
import type { NodeGpu, PointsValue } from '../types';
import { makePoints } from './points';
import { pointsOnCpu, pointsToGpu } from './points-gpu';
import { attractOnGpu, jitterOnGpu, noiseMoveOnGpu, pointsForGpuOp, setValueOnGpu } from './points-gpu-ops';
import { attractPoints, jitterPoints, noiseMovePoints, rampFromPixels, setColor, setNumber } from './points-ops';

const cloud = (n: number): PointsValue => {
  const P = new Float32Array(n * 3).map((_, i) => ((i * 37) % 101) / 10 - 5 + (i % 3) * 0.013);
  const Cd = new Float32Array(n * 4).map((_, i) => ((i * 13) % 17) / 17);
  const size = new Float32Array(n).map((_, i) => 0.01 + (i % 7) / 100);
  const v = new Float32Array(n * 3).map((_, i) => ((i * 11) % 23) - 11);
  const age = new Float32Array(n).map((_, i) => (i % 50) / 3 + 0.1);
  const pv = makePoints(P, { Cd: { size: 4, data: Cd }, size: { size: 1, data: size }, v: { size: 3, data: v }, age: { size: 1, data: age } });
  pv.tris = new Uint32Array([0, 1, 2]);
  return pv;
};
const maxDiff = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  expect(a.length).toBe(b.length);
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
  return m;
};
const N = 5000;
/** Points on the card that outlive the scope that made them (the test keeps them). */
const upload = (g: Awaited<ReturnType<typeof testGpu>>, gpu: ReturnType<Awaited<ReturnType<typeof testGpu>>['facade']>, src: PointsValue) =>
  g.scoped(() => {
    const v = pointsToGpu(gpu, src);
    for (const t of [v.gpu!.pos, v.gpu!.col, v.gpu!.vel!]) g.retain(t);
    return v;
  });

async function setup() {
  const g = await testGpu();
  const gpu = g.facade();
  const src = cloud(N);
  const onCard = upload(g, gpu, src);
  const gpuOnly: PointsValue = { ...onCard, P: new Float32Array(0), attrs: {} };
  return { g, gpu, src, onCard, gpuOnly };
}
const read = async (gpu: NodeGpu, v: PointsValue) => {
  expect(v.gpu).toBeTruthy();
  expect(v.P.length).toBe(0);
  return pointsOnCpu(gpu, v);
};

describe('point effects on the card match the processor', () => {
  it('Jitter: still, moving, and the loop closes', { timeout: 120_000 }, async () => {
    const { g, gpu, src, onCard } = await setup();
    for (const [phase, cycles] of [[0, 0], [0.3, 8], [0.77, 8]]) {
      const out = await g.scopedAsync(async () => read(gpu, jitterOnGpu(gpu, onCard, 0.4, 5, phase, cycles)));
      expect(maxDiff(out.P, jitterPoints(src, 0.4, 5, phase, cycles).P), `phase ${phase}`).toBeLessThan(1e-5);
      expect(Array.from(out.tris!)).toEqual([0, 1, 2]);
      expect(maxDiff(out.attrs.Cd.data, src.attrs.Cd.data)).toBe(0);
      expect(maxDiff(out.attrs.age.data, src.attrs.age.data)).toBe(0);
    }
    const a = await g.scopedAsync(async () => read(gpu, jitterOnGpu(gpu, onCard, 0.4, 5, 0, 8)));
    const b = await g.scopedAsync(async () => read(gpu, jitterOnGpu(gpu, onCard, 0.4, 5, 1, 8)));
    expect(maxDiff(a.P, b.P)).toBeLessThan(1e-5);
  });

  it('Noise Move: same numbers, the loop closes, input textures untouched', { timeout: 120_000 }, async () => {
    const { g, gpu, src, onCard } = await setup();
    for (const [phase, cycles] of [[0, 0], [0.31, 2]]) {
      const out = await g.scopedAsync(async () => read(gpu, noiseMoveOnGpu(gpu, onCard, 0.5, 2, 3, phase, cycles)));
      expect(maxDiff(out.P, noiseMovePoints(src, 0.5, 2, 3, phase, cycles).P), `phase ${phase}`).toBeLessThan(2e-4);
    }
    const a = await g.scopedAsync(async () => read(gpu, noiseMoveOnGpu(gpu, onCard, 0.5, 2, 3, 0, 2)));
    const b = await g.scopedAsync(async () => read(gpu, noiseMoveOnGpu(gpu, onCard, 0.5, 2, 3, 1, 2)));
    expect(maxDiff(a.P, b.P)).toBeLessThan(2e-4);
    const input = await pointsOnCpu(gpu, { ...onCard, P: new Float32Array(0), attrs: {} });
    expect(maxDiff(input.P, src.P)).toBe(0);
  });

  it('Attract: to a spot, with reach, and to a path', { timeout: 120_000 }, async () => {
    const { g, gpu, src, onCard } = await setup();
    const path = { pts: [[0, 0, 0], [3, 1, 0], [-2, -1, 4]] as [number, number, number][] };
    for (const [r, p] of [[0, null], [4, null], [0, path], [3, path]] as const) {
      const out = await g.scopedAsync(async () => read(gpu, attractOnGpu(gpu, onCard, [1, 2, 3], 0.6, r, p)));
      expect(maxDiff(out.P, attractPoints(src, [1, 2, 3], 0.6, r, p as never).P)).toBeLessThan(1e-4);
    }
  });

  it('Set Attribute: colour and size by every rule', { timeout: 120_000 }, async () => {
    const { g, gpu, src, onCard } = await setup();
    const colors: [number, number, number][] = [[0.1, 0.2, 0.9], [0.95, 0.35, 0.5], [1, 0.9, 0.4]];
    const fixed: [number, number, number, number] = [0.2, 0.4, 0.6, 0.8];
    for (const how of ['fixed', 'height', 'distance', 'random', 'age', 'speed'] as const) {
      const c = await g.scopedAsync(async () => read(gpu, await setValueOnGpu(gpu, onCard, 'Cd', how, { fixed, value: 0.3, from: 0.02, to: 0.2, colors, seed: 4 })));
      expect(maxDiff(c.attrs.Cd.data, setColor(src, how, fixed, colors, 4).attrs.Cd.data), `Cd ${how}`).toBeLessThan(2e-5);
      const s = await g.scopedAsync(async () => read(gpu, await setValueOnGpu(gpu, onCard, 'size', how, { fixed, value: 0.3, from: 0.02, to: 0.2, colors, seed: 4 })));
      expect(maxDiff(s.attrs.size.data, setNumber(src, 'size', how, 0.3, 0.02, 0.2, 4).attrs.size.data), `size ${how}`).toBeLessThan(2e-5);
      expect(maxDiff(s.P, src.P)).toBe(0);
    }
  });

  it('a 33-step ramp from a gradient picture gives the same colours on the card and on the processor', async () => {
    const { g, gpu, src, onCard } = await setup();
    const w = 16, h = 4, px = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set(x < 8 ? [255, 0, 0, 255] : [0, 0, 255, 255], (y * w + x) * 4);
    const colors = rampFromPixels(px, w, h);
    expect(colors.length).toBe(33);
    const fixed: [number, number, number, number] = [0, 0, 0, 1];
    for (const how of ['height', 'age'] as const) {
      const c = await g.scopedAsync(async () => read(gpu, await setValueOnGpu(gpu, onCard, 'Cd', how, { fixed, value: 0, from: 0, to: 1, colors, seed: 1 })));
      expect(maxDiff(c.attrs.Cd.data, setColor(src, how, fixed, colors, 1).attrs.Cd.data), how).toBeLessThan(2e-5);
    }
  });

  it('chooses the card for GPU-only and big clouds, the processor for small ones', async () => {
    const { g, gpu, src, gpuOnly } = await setup();
    expect(pointsForGpuOp(gpu, gpuOnly)).toBe(gpuOnly);
    expect(pointsForGpuOp(gpu, src)).toBeNull();
    const up = g.scoped(() => pointsForGpuOp(gpu, src, 100));
    expect(up?.gpu).toBeTruthy();
    // values of their own go to the card too, up to 8 numbers a point
    expect(g.scoped(() => pointsForGpuOp(gpu, makePoints(new Float32Array(300), { mine: { size: 1, data: new Float32Array(100) } }), 10))?.gpu?.extra).toBeTruthy();
    const nine = { a: { size: 4 as const, data: new Float32Array(400) }, b: { size: 4 as const, data: new Float32Array(400) }, c: { size: 1 as const, data: new Float32Array(100) } };
    expect(pointsForGpuOp(gpu, makePoints(new Float32Array(300), nine), 10)).toBeNull();
  });

  it('sends clouds the processor would leave alone, or with wrong attribute sizes, to the processor', async () => {
    const { gpu } = await setup();
    const P = new Float32Array(300);
    const noAge = makePoints(P, { v: { size: 3, data: new Float32Array(300) } });
    expect(pointsForGpuOp(gpu, noAge, 10, true)).toBeNull();
    const badSize = makePoints(P, { Cd: { size: 3, data: new Float32Array(300) } });
    expect(pointsForGpuOp(gpu, badSize, 10)).toBeNull();
  });

  it('Set Attribute by distance counts size-0 points like the processor', { timeout: 120_000 }, async () => {
    const { g, gpu, src } = await setup();
    const zero = { ...src, attrs: { ...src.attrs, size: { size: 1 as const, data: new Float32Array(N).map((_, i) => (i % 3 === 0 ? 0 : 0.05)) } } } as PointsValue;
    const onCard = upload(g, gpu, zero);
    const colors: [number, number, number][] = [[0.1, 0.2, 0.9], [1, 0.9, 0.4]];
    const fixed: [number, number, number, number] = [0, 0, 0, 1];
    for (const how of ['height', 'distance', 'age', 'speed'] as const) {
      const c = await g.scopedAsync(async () => read(gpu, await setValueOnGpu(gpu, onCard, 'Cd', how, { fixed, value: 0.3, from: 0.02, to: 0.2, colors, seed: 4 })));
      expect(maxDiff(c.attrs.Cd.data, setColor(zero, how, fixed, colors, 4).attrs.Cd.data), `Cd ${how}`).toBeLessThan(2e-5);
    }
  });

  it('nodes: a big cloud comes out GPU-only and equals the processor result', { timeout: 120_000 }, async () => {
    const t = await harness();
    const src = cloud(60000);
    const project = { duration: 4, fps: 24, loop: true };
    const jit = (await t.run('jitter-points', { amount: 0.2, seed: 2 }, { points: src as never }, { seconds: 0, project })).points as unknown as PointsValue;
    expect(jit.gpu).toBeTruthy();
    expect(jit.P.length).toBe(0);
    const back = await pointsOnCpu(t.gpu.facade(), jit);
    expect(maxDiff(back.P, jitterPoints(src, 0.2, 2, 0, 0).P)).toBeLessThan(1e-5);
    const custom = (await t.run('set-point-value', { name: 'custom', custom: 'mine', how: 'fixed', value: 2 }, { points: src as never }, { project })).points as unknown as PointsValue;
    expect(custom.attrs.mine.data[0]).toBe(2);
  });
});

// A speed measurement, not a correctness check: on CI the "card" is lavapipe on a shared CPU, so card vs processor time
// is noise there (219 vs 215 ms on one run). Run it by hand like the edit bench: BENCH_RUN=1 npx vitest run <this file>
describe('timing, 1M points (manual: BENCH_RUN=1)', () => {
  it.skipIf(process.env.BENCH_RUN !== '1')('report', { timeout: 300_000 }, async () => {
    const g = await testGpu();
    const gpu = g.facade();
    const n = 1_000_000;
    const src = cloud(n);
    const onCard = upload(g, gpu, src);
    const gpuOnly: PointsValue = { ...onCard, P: new Float32Array(0), attrs: {} };
    const time = async (f: () => Promise<unknown>) => {
      const t0 = performance.now();
      await f();
      return Math.round(performance.now() - t0);
    };
    const before = await g.scopedAsync(() => time(async () => jitterPoints(await pointsOnCpu(gpu, { ...gpuOnly }), 0.1, 1, 0, 0)));
    const after = await g.scopedAsync(() => time(async () => { jitterOnGpu(gpu, gpuOnly, 0.1, 1, 0, 0); await g.device.queue.onSubmittedWorkDone(); }));
    const noiseBefore = await g.scopedAsync(() => time(async () => noiseMovePoints(await pointsOnCpu(gpu, { ...gpuOnly }), 0.5, 2, 1, 0, 0)));
    const noiseAfter = await g.scopedAsync(() => time(async () => { noiseMoveOnGpu(gpu, gpuOnly, 0.5, 2, 1, 0, 0); await g.device.queue.onSubmittedWorkDone(); }));
    console.log(`TIMING 1M jitter before ${before} ms, after ${after} ms; noise before ${noiseBefore} ms, after ${noiseAfter} ms`);
    expect(after).toBeLessThan(before);
  });
});
