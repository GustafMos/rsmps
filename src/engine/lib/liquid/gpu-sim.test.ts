import { beforeAll, describe, expect, it } from 'vitest';
import { testGpu } from '../../testing';
import type { Gpu } from '../../gpu/gpu';
import { LiquidGpuRun, LiquidGpuWorld, makeLiquidGpuRun, canRunLiquidOnGpu } from './gpu-sim';
import { LiquidWorld, type LiquidSpec } from './sim';

const SPEC: LiquidSpec = { count: 1500, start: 'pour', volume: 2.4, pour: [0, 0], height: 2, container: 'box', boxW: 2, boxD: 2, floor: -1, gravity: 9.81, viscosity: 0.02, cohesion: 0.1, fps: 30, device: 'gpu' };
let gpu: Gpu;
beforeAll(async () => {
  gpu = await testGpu();
});

const same = (a: Float32Array<ArrayBufferLike>, b: Float32Array<ArrayBufferLike>) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));

async function runFrames(spec: LiquidSpec, frames: number): Promise<Float32Array> {
  const w = new LiquidGpuWorld(spec, gpu);
  let last = await w.snapshot();
  let left = frames;
  while (left > 0) {
    const k = Math.min(left, w.batch);
    const s = await w.stepFrames(k);
    last = s[s.length - 1];
    left -= k;
  }
  w.dispose();
  return last;
}

const stats = (p: Float32Array) => {
  const n = p.length / 3;
  let my = 0;
  let mx = 0;
  let mz = 0;
  for (let i = 0; i < n; i++) {
    mx += p[i * 3];
    my += p[i * 3 + 1];
    mz += p[i * 3 + 2];
  }
  mx /= n;
  my /= n;
  mz /= n;
  let sx = 0;
  for (let i = 0; i < n; i++) sx += (p[i * 3] - mx) ** 2;
  return { n, mx, my, mz, sx: Math.sqrt(sx / n) };
};

/** mean distance to the nearest other particle (brute force over a sample) */
const meanNearest = (p: Float32Array, sample = 200) => {
  const n = p.length / 3;
  const step = Math.max(1, Math.floor(n / sample));
  let tot = 0;
  let c = 0;
  for (let i = 0; i < n; i += step) {
    let best = 1e9;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const d = Math.hypot(p[i * 3] - p[j * 3], p[i * 3 + 1] - p[j * 3 + 1], p[i * 3 + 2] - p[j * 3 + 2]);
      if (d < best) best = d;
    }
    tot += best;
    c++;
  }
  return tot / c;
};

describe('liquid gpu solver', () => {
  it('keeps every particle inside the container and finite, for every start, and the liquid does not collapse', async () => {
    for (const start of ['pour', 'drop', 'dam'] as const) {
      const spec = { ...SPEC, start };
      const w = new LiquidGpuWorld(spec, gpu);
      let p: Float32Array = new Float32Array(0);
      for (let f = 0; f < 90; f += w.batch) p = (await w.stepFrames(Math.min(w.batch, 90 - f))).at(-1)!;
      const { lo, hi } = w.bounds();
      expect(p.length / 3, start).toBeGreaterThan(500);
      for (let i = 0; i < p.length / 3; i++) {
        expect(Number.isFinite(p[i * 3] + p[i * 3 + 1] + p[i * 3 + 2])).toBe(true);
        expect(p[i * 3 + 1]).toBeGreaterThanOrEqual(lo[1] - 1e-4);
        expect(p[i * 3]).toBeGreaterThanOrEqual(lo[0] - 1e-4);
        expect(p[i * 3]).toBeLessThanOrEqual(hi[0] + 1e-4);
        expect(p[i * 3 + 2]).toBeGreaterThanOrEqual(lo[2] - 1e-4);
        expect(p[i * 3 + 2]).toBeLessThanOrEqual(hi[2] + 1e-4);
      }
      // particles keep about the spacing the CPU solver keeps (no collapse into a point, no explosion)
      const cpu = new LiquidWorld({ ...spec, device: 'cpu' });
      for (let f = 0; f < 90; f++) cpu.step();
      const nn = meanNearest(p);
      const nnCpu = meanNearest(cpu.snapshot());
      process.stderr.write(`nn ${start} gpu ${(nn / w.d).toFixed(3)} cpu ${(nnCpu / w.d).toFixed(3)}\n`);
      expect(nn, start).toBeGreaterThan(nnCpu * 0.85);
      expect(nn, start).toBeLessThan(nnCpu * 1.15);
      w.dispose();
    }
  }, 120000);

  it('is deterministic: two fresh runs give the same frame 40', async () => {
    const a = await runFrames(SPEC, 40);
    const b = await runFrames(SPEC, 40);
    expect(a.length).toBeGreaterThan(1500);
    expect(same(a, b)).toBe(true);
  }, 120000);

  it('scrubbing back through a checkpoint gives the same numbers as the first pass', async () => {
    const run = new LiquidGpuRun({ ...SPEC, count: 800 }, gpu);
    const first = new Map<number, Float32Array>();
    for (const f of [10, 29, 30, 31, 45, 70]) first.set(f, Float32Array.from(await run.get(f)));
    expect(run.held.checkpoints).toBeGreaterThanOrEqual(3);
    // squeeze the window so the early frames are gone, then ask for them again
    for (const f of [90, 150]) await run.get(f);
    for (const f of [70, 45, 31, 10, 29, 30]) expect(same(await run.get(f), first.get(f)!), `frame ${f}`).toBe(true);
    run.dispose();
  }, 120000);

  it('keeps simulating past the old memory cap, holding only a window and checkpoints', async () => {
    const run = new LiquidGpuRun({ ...SPEC, count: 1500 }, gpu);
    const p = await run.get(130);
    expect(p.length / 3).toBeGreaterThan(500);
    expect(run.held.frames).toBeLessThanOrEqual(131);
    expect(run.held.checkpoints).toBe(5);
    run.dispose();
  }, 120000);

  it('settles like the CPU solver (dam break: mean height and spread)', async () => {
    const spec: LiquidSpec = { ...SPEC, start: 'dam', count: 1500 };
    const cpu = new LiquidWorld({ ...spec, device: 'cpu' });
    for (let f = 0; f < 120; f++) cpu.step();
    const g = stats(await runFrames(spec, 120));
    const c = stats(cpu.snapshot());
    expect(g.n).toBe(c.n);
    expect(Math.abs(g.my - c.my)).toBeLessThan(0.08);
    expect(Math.abs(g.mx - c.mx)).toBeLessThan(0.15);
    expect(Math.abs(g.sx - c.sx)).toBeLessThan(0.12);
  }, 180000);

  it('reports when the card cannot hold the particles', () => {
    expect(canRunLiquidOnGpu(gpu, 100000)).toBe(true);
    expect(canRunLiquidOnGpu(gpu, 1e9)).toBe(false);
    expect(canRunLiquidOnGpu(null, 1500)).toBe(false);
    expect(makeLiquidGpuRun({ ...SPEC, count: 1e9 }, gpu)).toBeNull();
  });
});
