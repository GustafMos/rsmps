import { beforeAll, describe, expect, it } from 'vitest';
import { testGpu } from '../../testing';
import type { Gpu } from '../../gpu/gpu';
import { LiquidGpuRun, LiquidGpuWorld } from './gpu-sim';
import { LiquidRun, LiquidWorld, type ColliderFeed, type LiquidSpec } from './sim';
import { BODY_V4, collidersFromModels, type BoxCollider, type CapsuleCollider, type ColliderSet, type FloaterSpec } from './colliders';

const SPEC: LiquidSpec = { count: 1500, start: 'pour', volume: 2.4, pour: [0, 0], height: 2, container: 'box', boxW: 2, boxD: 2, floor: -1, gravity: 9.81, viscosity: 0.02, cohesion: 0.1, fps: 30, device: 'gpu' };
let gpu: Gpu;
beforeAll(async () => {
  gpu = await testGpu();
});

const mkBox = (c: [number, number, number], half: [number, number, number]): BoxCollider => ({ c, ax: [1, 0, 0], ay: [0, 1, 0], az: [0, 0, 1], half });
const setOf = (boxes: BoxCollider[], caps: CapsuleCollider[] = []): ColliderSet => ({ boxes, caps, sig: JSON.stringify([boxes, caps]), ignored: 0 });
const constant = (s: ColliderSet): ColliderFeed => ({ get: () => s });
const same = (a: Float32Array<ArrayBufferLike>, b: Float32Array<ArrayBufferLike>) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));

async function gpuFrames(spec: LiquidSpec, frames: number, feed?: ColliderFeed): Promise<{ p: Float32Array; bodies: Float32Array | null; run: LiquidGpuRun }> {
  const run = new LiquidGpuRun(spec, gpu);
  const p = await run.get(frames, feed);
  return { p, bodies: run.bodies(frames), run };
}
function cpuFrames(spec: LiquidSpec, frames: number, feed?: ColliderFeed): { p: Float32Array; bodies: Float32Array | null } {
  const w = new LiquidWorld({ ...spec, device: 'cpu' });
  let prev: ColliderSet | null = feed?.get(0) ?? null;
  for (let f = 1; f <= frames; f++) {
    const cur = feed?.get(f) ?? null;
    w.step(prev, cur);
    prev = cur;
  }
  return { p: w.snapshot(), bodies: w.nFloaters ? w.bodiesState() : null };
}

/** distance of every particle to the surface of an axis aligned box (negative inside) */
const boxDist = (p: Float32Array, b: BoxCollider): number => {
  let worst = Infinity;
  for (let i = 0; i < p.length / 3; i++) {
    const d = [Math.abs(p[i * 3] - b.c[0]) - b.half[0], Math.abs(p[i * 3 + 1] - b.c[1]) - b.half[1], Math.abs(p[i * 3 + 2] - b.c[2]) - b.half[2]];
    const sd = Math.hypot(Math.max(d[0], 0), Math.max(d[1], 0), Math.max(d[2], 0)) + Math.min(Math.max(d[0], d[1], d[2]), 0);
    worst = Math.min(worst, sd);
  }
  return worst;
};
const capDist = (p: Float32Array, c: CapsuleCollider): number => {
  let worst = Infinity;
  for (let i = 0; i < p.length / 3; i++) {
    const ab = [c.b[0] - c.a[0], c.b[1] - c.a[1], c.b[2] - c.a[2]];
    const ap = [p[i * 3] - c.a[0], p[i * 3 + 1] - c.a[1], p[i * 3 + 2] - c.a[2]];
    const t = Math.min(1, Math.max(0, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2)));
    worst = Math.min(worst, Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t) - c.r);
  }
  return worst;
};
const meanX = (p: Float32Array) => {
  let s = 0;
  for (let i = 0; i < p.length / 3; i++) s += p[i * 3];
  return s / (p.length / 3);
};

const BOX = mkBox([0, -0.55, 0], [0.4, 0.2, 0.4]);
const CAP: CapsuleCollider = { a: [0, -0.8, 0], b: [0, -0.2, 0], r: 0.2 };

describe('liquid obstacles', () => {
  it('particles stay out of a box and a capsule (graphics card and processor)', async () => {
    for (const [name, set, dist] of [['box', setOf([BOX]), (p: Float32Array) => boxDist(p, BOX)], ['capsule', setOf([], [CAP]), (p: Float32Array) => capDist(p, CAP)]] as const) {
      const g = await gpuFrames(SPEC, 80, constant(set));
      const c = cpuFrames(SPEC, 80, constant(set));
      expect(g.p.length / 3, name).toBeGreaterThan(500);
      expect(dist(g.p), `gpu ${name}`).toBeGreaterThan(-0.005);
      expect(dist(c.p), `cpu ${name}`).toBeGreaterThan(-0.005);
      g.run.dispose();
    }
  }, 120000);

  it('with nothing wired the positions are the same as with an empty feed', async () => {
    const a = await gpuFrames(SPEC, 40);
    const b = await gpuFrames(SPEC, 40, constant({ boxes: [], caps: [], sig: '', ignored: 0 }));
    expect(same(a.p, b.p)).toBe(true);
    expect(same(cpuFrames(SPEC, 40).p, cpuFrames(SPEC, 40, constant({ boxes: [], caps: [], sig: '', ignored: 0 })).p)).toBe(true);
  }, 120000);

  it('a moving obstacle pushes the liquid along', async () => {
    const spec: LiquidSpec = { ...SPEC, start: 'dam', volume: 3 };
    const still = (f: number) => setOf([mkBox([-0.9 + 0 * f, -0.5, 0], [0.1, 0.5, 0.9])]);
    const push = (f: number) => setOf([mkBox([-0.9 + Math.min(1.2, f * 0.04), -0.5, 0], [0.1, 0.5, 0.9])]);
    for (const dev of ['gpu', 'cpu'] as const) {
      const run = async (fn: (f: number) => ColliderSet) => (dev === 'gpu' ? (await gpuFrames(spec, 45, { get: fn })).p : cpuFrames(spec, 45, { get: fn }).p);
      const a = meanX(await run(still));
      const b = meanX(await run(push));
      expect(b, dev).toBeGreaterThan(a + 0.05);
    }
  }, 180000);

  it('changing the obstacle drops the later frames and simulates them again', async () => {
    const run = new LiquidGpuRun(SPEC, gpu);
    const feedA = { get: () => setOf([BOX]) };
    await run.get(40, feedA);
    expect(run.frontier).toBe(40);
    expect(run.setSig(20)).toBe(feedA.get().sig);
    run.invalidateFrom(25);
    expect(run.setSig(30)).toBeUndefined();
    expect(run.setSig(20)).toBe(feedA.get().sig);
    const moved = setOf([mkBox([0.3, -0.55, 0], [0.4, 0.2, 0.4])]);
    const again = await run.get(40, { get: (f) => (f >= 25 ? moved : feedA.get()) });
    const fresh = await gpuFrames(SPEC, 40, { get: (f) => (f >= 25 ? moved : feedA.get()) });
    expect(same(again, fresh.p)).toBe(true);
    run.dispose();
    fresh.run.dispose();
  }, 180000);

  it('the processor run does the same', async () => {
    const run = new LiquidRun({ ...SPEC, device: 'cpu' });
    const a = setOf([BOX]);
    await run.get(30, constant(a));
    run.invalidateFrom(20);
    expect(run.frontier).toBe(19);
    const moved = setOf([mkBox([0.3, -0.55, 0], [0.4, 0.2, 0.4])]);
    const again = Float32Array.from(await run.get(30, { get: (f) => (f >= 20 ? moved : a) }));
    expect(same(again, cpuFrames(SPEC, 30, { get: (f) => (f >= 20 ? moved : a) }).p)).toBe(true);
  }, 120000);

  it('reads boxes from a model and capsules from a posed character, with a cap', () => {
    const mesh = { bounds: { min: [-1, -1, -1], max: [1, 1, 1] } } as never;
    const m = [2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 0, 0, 1];
    const set = collidersFromModels([{ kind: 'model', parts: [{ mesh, matrix: m }] }]);
    expect(set.boxes).toHaveLength(1);
    expect(set.boxes[0].c).toEqual([3, 0, 0]);
    expect(set.boxes[0].half).toEqual([2, 1, 1]);
    const body = { capsules: Array.from({ length: 40 }, () => ({ a: [0, 0, 0] as [number, number, number], b: [0, 1, 0] as [number, number, number], radius: 0.1 })) };
    const ch = collidersFromModels([{ kind: 'model', parts: [{ mesh, matrix: m, body } as never] }]);
    expect(ch.caps).toHaveLength(32);
    expect(ch.ignored).toBe(8);
    expect(ch.boxes).toHaveLength(0);
  });
});

const FILLED: LiquidSpec = { ...SPEC, start: 'dam', volume: 4.6, count: 1500 };
const floater = (heavy: 'floats' | 'sinks', pos: [number, number, number] = [0, 0.4, 0]): FloaterSpec => ({ shape: 'box', size: [0.5, 0.5, 0.5], pos, rot: [0, 0, 0], heavy });

describe('liquid floaters', () => {
  it('a floater rests near the surface and a sinker reaches the floor (card and processor roughly agree)', async () => {
    const spec: LiquidSpec = { ...FILLED, floaters: [floater('floats', [-0.4, 0.5, 0]), floater('sinks', [0.4, 0.5, 0])] };
    const g = await gpuFrames(spec, 150);
    const c = cpuFrames(spec, 150);
    const y = (b: Float32Array, i: number) => b[i * BODY_V4 * 4 + 1];
    // liquid surface: the top of the settled particles
    const tops = (p: Float32Array) => {
      const ys = Array.from({ length: p.length / 3 }, (_, i) => p[i * 3 + 1]).sort((a, b) => a - b);
      return ys[Math.floor(ys.length * 0.9)];
    };
    process.stderr.write(`gpu float ${y(g.bodies!, 0).toFixed(3)} sink ${y(g.bodies!, 1).toFixed(3)} surface ${tops(g.p).toFixed(3)} | cpu float ${y(c.bodies!, 0).toFixed(3)} sink ${y(c.bodies!, 1).toFixed(3)} surface ${tops(c.p).toFixed(3)}\n`);
    for (const [name, b, p] of [['gpu', g.bodies!, g.p], ['cpu', c.bodies!, c.p]] as const) {
      const top = tops(p);
      expect(Math.abs(y(b, 0) - top), `${name} float`).toBeLessThan(0.2);
      expect(y(b, 0), `${name} float above the sinker`).toBeGreaterThan(y(b, 1) + 0.3);
      expect(y(b, 1), `${name} sinker on the floor`).toBeLessThan(-1 + 0.25 + 0.15);
    }
    expect(Math.abs(y(g.bodies!, 0) - y(c.bodies!, 0))).toBeLessThan(0.25);
    g.run.dispose();
  }, 240000);

  it('is deterministic with a floater, and scrubbing back gives the same poses', async () => {
    const spec: LiquidSpec = { ...FILLED, count: 800, floaters: [floater('floats')] };
    const a = await gpuFrames(spec, 70);
    const b = await gpuFrames(spec, 70);
    expect(same(a.p, b.p)).toBe(true);
    expect(same(a.bodies!, b.bodies!)).toBe(true);
    const first = new Map<number, [Float32Array, Float32Array]>();
    const run = new LiquidGpuRun(spec, gpu);
    for (const f of [10, 29, 30, 45, 65]) first.set(f, [Float32Array.from(await run.get(f)), Float32Array.from(run.bodies(f)!)]);
    for (const f of [90, 150]) await run.get(f);
    for (const f of [65, 45, 30, 10, 29]) {
      expect(same(await run.get(f), first.get(f)![0]), `frame ${f}`).toBe(true);
      expect(same(run.bodies(f)!, first.get(f)![1]), `pose ${f}`).toBe(true);
    }
    run.dispose();
    a.run.dispose();
    b.run.dispose();
  }, 240000);

  it('a floater that is not there changes nothing', async () => {
    const a = await gpuFrames(SPEC, 30);
    const b = await gpuFrames({ ...SPEC, floaters: [] }, 30);
    expect(same(a.p, b.p)).toBe(true);
  }, 60000);
});
