import { describe, expect, it } from 'vitest';
import { makePoints } from '../../lib/points';
import { pointsOnCpu } from '../../lib/points-gpu';
import { emitterData } from '../../lib/points-sim/emitter';
import { PackedPlayer } from '../../lib/points-sim/solver';
import { shapeFrom } from '../../lib/points-sim/spec';
import { gpuPointsTextures } from '../../lib/points-gpu';
import { PointsSimRun, clearPointsRuns } from '../../lib/points-sim/run';
import type { PointsSimSpec } from '../../lib/points-sim/spec';
import { harness, testGpu } from '../../testing';
import type { PointsValue } from '../../types';
import sim, { specOf } from './simulate-points.node';
import { colliderFromPixels } from '../../lib/points-sim/collider';
import { slowFromPixels } from '../../lib/points-sim/slow';
import { runPointsCache } from '../../lib/points-sim/cache';

const FPS = 30;
/** Plain settings: no swirl, no drag, long life, floor off, so the numbers can be checked against a formula. */
const spec = (over: Record<string, unknown> = {}, fps = FPS): PointsSimSpec => specOf({ swirl: 0, drag: 0, life: 100, lifeSpread: 0, randomSpeed: 0, floorOn: false, flowing: false, ...over }, fps);

async function world() {
  const g = await testGpu();
  const alloc = { create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b) };
  return { g, make: (s: PointsSimSpec, emitter = null as ReturnType<typeof emitterData>) => new PointsSimRun(g.device, s, emitter, alloc) };
}
const alive = (pos: Float32Array) => {
  let n = 0;
  for (let i = 3; i < pos.length; i += 4) if (pos[i] > 0) n++;
  return n;
}
const same = (a: Float32Array, b: Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));

describe('simulate-points solver', () => {
  it('Per second: points are born at the rate over time', { timeout: 120_000 }, async () => {
    const { make } = await world();
    const run = make(spec({ born: 'rate', rate: 600, maxPoints: 5000 }));
    for (const f of [0, 15, 30, 60]) {
      await run.ensure(f);
      const { pos } = await run.solver.read();
      expect(Math.abs(alive(pos) - 600 * (f / FPS)), `frame ${f}`).toBeLessThanOrEqual(1);
    }
    run.dispose();
  });

  it('lifespan kills points: alive settles near rate x lifespan', { timeout: 120_000 }, async () => {
    const { make } = await world();
    const run = make(spec({ born: 'rate', rate: 600, life: 0.5, maxPoints: 5000 }));
    await run.ensure(60);
    const { pos } = await run.solver.read();
    expect(Math.abs(alive(pos) - 300)).toBeLessThanOrEqual(25);
    run.dispose();
  });

  it('Already flowing: frame 0 is already full', { timeout: 120_000 }, async () => {
    const { make } = await world();
    const run = make(spec({ born: 'rate', rate: 600, life: 1, flowing: true, maxPoints: 5000 }));
    await run.ensure(0);
    expect(alive((await run.solver.read()).pos)).toBeGreaterThan(550);
    run.dispose();
  });

  it('All at the start: everything is born at once and dies together', { timeout: 120_000 }, async () => {
    const { make } = await world();
    const run = make(spec({ born: 'start', amount: 1234, life: 1, maxPoints: 5000 }));
    await run.ensure(0);
    expect(alive((await run.solver.read()).pos)).toBe(1234);
    await run.ensure(FPS + 2);
    expect(alive((await run.solver.read()).pos)).toBe(0);
    run.dispose();
  });

  it('gravity accelerates: y after n frames matches the formula', { timeout: 120_000 }, async () => {
    const { make } = await world();
    const em = emitterData(makePoints(new Float32Array([0, 5, 0]), { N: { size: 3, data: new Float32Array([0, 1, 0]) } }));
    const run = make(spec({ born: 'start', amount: 1, speed: 0, gravity: 10, maxPoints: 4 }), em);
    const dt = 1 / FPS;
    for (const n of [0, 6, 24]) {
      await run.ensure(n);
      const { pos } = await run.solver.read();
      const y = 5 - 10 * dt * dt * (n * (n + 1)) / 2;
      expect(pos[1]).toBeCloseTo(y, 3);
      expect(pos[0]).toBeCloseTo(0, 5);
    }
    run.dispose();
  });

  it('start speed goes along the normal', { timeout: 120_000 }, async () => {
    const { make } = await world();
    const em = emitterData(makePoints(new Float32Array([1, 0, 0]), { N: { size: 3, data: new Float32Array([1, 0, 0]) } }));
    const run = make(spec({ born: 'start', amount: 1, speed: 3, gravity: 0, maxPoints: 4 }), em);
    await run.ensure(FPS);
    expect((await run.solver.read()).pos[0]).toBeCloseTo(4, 3);
    run.dispose();
  });

  it('the floor holds: no point goes below it, and bouncing points come back up', { timeout: 120_000 }, async () => {
    const { make } = await world();
    const run = make(specOf({ floorOn: true, floorY: -1, bounce: 0.5, rate: 3000, life: 4, maxPoints: 20000, flowing: true, swirl: 0.4 }, FPS));
    for (const f of [10, 45, 90]) {
      await run.ensure(f);
      const { pos } = await run.solver.read();
      let n = 0;
      for (let i = 0; i < pos.length; i += 4) {
        if (pos[i + 3] <= 0) continue;
        n++;
        expect(pos[i + 1]).toBeGreaterThanOrEqual(-1 - 1e-5);
      }
      expect(n).toBeGreaterThan(100);
    }
    run.dispose();
  });

  it('deterministic: frame 30 by playing, by jumping, and by scrubbing back are bit for bit equal', { timeout: 180_000 }, async () => {
    const { make } = await world();
    const s = specOf({ floorOn: true, rate: 3000, life: 3, maxPoints: 20000, swirl: 1, vortex: 2, wind: 1, windStrength: 1 }, FPS);
    const a = make(s);
    await a.ensure(30);
    const A = await a.solver.read();
    const b = make(s);
    for (let f = 1; f <= 30; f++) await b.ensure(f);
    const B = await b.solver.read();
    const c = make(s);
    await c.ensure(110); // past a checkpoint
    expect(c.checkpointCount).toBeGreaterThan(0);
    await c.ensure(30); // scrub back (rebuilds from the start)
    const C = await c.solver.read();
    await c.ensure(100); // forward again from a rebuilt state
    await c.ensure(100);
    expect(same(A.pos, B.pos)).toBe(true);
    expect(same(A.vel, B.vel)).toBe(true);
    expect(same(A.pos, C.pos)).toBe(true);
    expect(same(A.col, C.col)).toBe(true);
    // a rebuild from a checkpoint equals a straight run
    const d = make(s);
    await d.ensure(100);
    const D = await d.solver.read();
    await d.ensure(60);
    await d.ensure(100);
    expect(same(D.pos, (await d.solver.read()).pos)).toBe(true);
    for (const r of [a, b, c, d]) r.dispose();
  });

  it('frees every buffer when the run is dropped', async () => {
    const { g, make } = await world();
    const before = g.stats().objects.liveBuffers;
    const run = make(specOf({ rate: 3000, maxPoints: 30000 }, FPS));
    await run.ensure(100);
    expect(g.stats().objects.liveBuffers).toBeGreaterThan(before);
    run.dispose();
    expect(g.stats().objects.liveBuffers).toBe(before);
  });

  it('cache: a stored frame plays back to the same points (within half float precision)', { timeout: 120_000 }, async () => {
    const { g, make } = await world();
    const run = make(specOf({ rate: 3000, life: 2, maxPoints: 4000, swirl: 0.4 }, FPS));
    await run.ensure(20);
    const live = await run.solver.read();
    const packed = await run.solver.readPacked();
    const player = new PackedPlayer(g.device, 4000);
    const tex = g.scoped(() => gpuPointsTextures(g.facade(), 4000, false));
    player.show(packed, 0, tex);
    const back = await pointsOnCpu(g.facade(), { kind: 'points', count: 4000, P: new Float32Array(0), attrs: {}, gpu: tex });
    let worst = 0;
    for (let i = 0; i < 4000; i++) {
      if (live.pos[i * 4 + 3] <= 0) {
        expect(back.attrs.size.data[i]).toBe(0);
        continue;
      }
      for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(back.P[i * 3 + c] - live.pos[i * 4 + c]));
    }
    expect(worst).toBeLessThan(0.01);
    player.dispose();
    run.dispose();
  });

  it('1,000,000 points: step time', { timeout: 600_000 }, async () => {
    const { make } = await world();
    for (const swirl of [0, 0.4]) {
      const run = make(specOf({ born: 'start', amount: 1_000_000, maxPoints: 1_000_000, swirl, floorOn: true, speed: 4 }, FPS));
      await run.ensure(0);
      const t0 = performance.now();
      await run.ensure(10);
      const ms = (performance.now() - t0) / 10;
      const { pos } = await run.solver.read();
      expect(alive(pos)).toBe(1_000_000);
      console.log(`[points-sim] 1,000,000 points, swirl ${swirl}: ${ms.toFixed(1)} ms per step (software GPU)`);
      run.dispose();
    }
  });
});

describe('simulate-points node', () => {
  const project = { duration: 4, fps: 30, loop: true };
  it('with nothing wired, a fountain: a GPU-only Points wire with live points above the floor', { timeout: 180_000 }, async () => {
    const t = await harness();
    const params = { maxPoints: 20000, rate: 4000 };
    const out = (await t.run('simulate-points', params, {}, { seconds: 1, project })).points as unknown as PointsValue;
    expect(out.count).toBe(20000);
    expect(out.gpu).toBeTruthy();
    expect(out.gpu!.pos.format).toBe('rgba32float');
    expect(out.P.length).toBe(0);
    const cpu = await pointsOnCpu(t.gpu.facade(), out);
    const sz = cpu.attrs.size.data;
    let n = 0;
    let top = -9;
    for (let i = 0; i < out.count; i++) {
      if (sz[i] <= 0) continue;
      n++;
      top = Math.max(top, cpu.P[i * 3 + 1]);
      expect(cpu.P[i * 3 + 1]).toBeGreaterThanOrEqual(-1 - 1e-5);
    }
    expect(n).toBeGreaterThan(5000);
    expect(top).toBeGreaterThan(0); // it sprays up
    clearPointsRuns(t.gpu.device);
  });

  it('born from wired points: they leave along the normals and take the colors', { timeout: 180_000 }, async () => {
    const t = await harness();
    const em = makePoints(new Float32Array([2, 0, 0, -2, 0, 0]), { N: { size: 3, data: new Float32Array([1, 0, 0, -1, 0, 0]) }, Cd: { size: 4, data: new Float32Array([1, 0, 0, 1, 0, 1, 0, 1]) } });
    const out = (await t.run('simulate-points', { born: 'start', amount: 100, maxPoints: 1000, gravity: 0, speed: 2, randomSpeed: 0, swirl: 0, drag: 0 }, { points: em as never }, { seconds: 0.5, project })).points as unknown as PointsValue;
    const cpu = await pointsOnCpu(t.gpu.facade(), out);
    let right = 0;
    for (let i = 0; i < 100; i++) {
      const x = cpu.P[i * 3];
      const r = cpu.attrs.Cd.data[i * 4];
      if (x > 0) {
        expect(x).toBeGreaterThan(2);
        expect(r).toBe(1);
        right++;
      } else {
        expect(x).toBeLessThan(-2);
        expect(cpu.attrs.Cd.data[i * 4 + 1]).toBe(1);
      }
    }
    expect(right).toBeGreaterThan(20);
    expect(right).toBeLessThan(80);
  });

  it('Pull into shape: with Pull 1 and gravity on the points settle into the shape; with 0 they fall', { timeout: 240_000 }, async () => {
    const t = await harness();
    // the shape: 8 points on a ring high above the floor; the sim points are born on a different ring
    const ring = (y: number, r: number) => makePoints(new Float32Array(Array.from({ length: 8 }, (_, i) => [r * Math.cos((i / 8) * 6.2832), y, r * Math.sin((i / 8) * 6.2832)]).flat()));
    const shape = ring(2, 1);
    const base = { born: 'start', amount: 64, maxPoints: 1000, speed: 0, randomSpeed: 0, swirl: 0, drag: 0.1, life: 100, floorOn: false, gravity: 9.8 };
    const dist = async (shapePull: number) => {
      const out = (await t.run('simulate-points', { ...base, shapePull }, { points: ring(0, 3) as never, shape: shape as never }, { seconds: 2, project })).points as unknown as PointsValue;
      const cpu = await pointsOnCpu(t.gpu.facade(), out);
      let worst = 0;
      let meanY = 0;
      for (let i = 0; i < 64; i++) {
        const k = i % 8;
        const tx = Math.cos((k / 8) * 6.2832), tz = Math.sin((k / 8) * 6.2832);
        worst = Math.max(worst, Math.hypot(cpu.P[i * 3] - tx, cpu.P[i * 3 + 1] - 2, cpu.P[i * 3 + 2] - tz));
        meanY += cpu.P[i * 3 + 1] / 64;
      }
      return { worst, meanY };
    };
    const pulled = await dist(1);
    expect(pulled.worst).toBeLessThan(0.05);
    const free = await dist(0);
    expect(free.meanY).toBeLessThan(-5); // fell: 0 - 0.5 g t^2 (less the air)
    clearPointsRuns(t.gpu.device);
  });

  it('Pull into shape, animated: playing, scrubbing back and jumping give the same points', { timeout: 240_000 }, async () => {
    const g = await testGpu();
    const alloc = { create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b), createTexture: (d: GPUTextureDescriptor) => g.createTexture(d, 'test'), destroyTexture: (t: GPUTexture) => g.destroyTexture(t) };
    const em = emitterData(makePoints(new Float32Array([0, 5, 0, 1, 5, 0, 2, 5, 0, 3, 5, 0])));
    const sh = shapeFrom(emitterData(makePoints(new Float32Array([0, 0, 0, 0, 0, 1]))));
    const s = specOf({ swirl: 0, drag: 0, life: 100, lifeSpread: 0, randomSpeed: 0, floorOn: false, flowing: false, born: 'start', amount: 4, speed: 0, maxPoints: 8 }, FPS, false, true);
    const pullOf = (f: number) => Math.max(0, Math.min(1, Math.sin((f / 60) * Math.PI)));
    const mk = () => new PointsSimRun(g.device, s, em, alloc, g.device, null, sh);
    const a = mk();
    for (let f = 0; f <= 50; f++) {
      a.setPull(f, pullOf(f));
      await a.ensure(f);
    }
    const played = (await a.solver.read()).pos;
    // scrub back to 20 (frames were all seen), then play on to 50 again
    for (let f = 20; f <= 50; f += 10) {
      a.setPull(f, pullOf(f));
      await a.ensure(f);
    }
    expect(same((await a.solver.read()).pos, played)).toBe(true);
    // a fresh run that sees every frame by jumping through them in a different order reaches the same state
    const b = mk();
    for (const f of [0, 50, 25, 10, 50]) {
      b.setPull(f, pullOf(f));
      await b.ensure(f);
    }
    for (let f = 0; f <= 50; f++) b.setPull(f, pullOf(f));
    await b.ensure(50);
    expect(same((await b.solver.read()).pos, played)).toBe(true);
    // and the pull really did something: points are no longer where gravity alone would leave them
    const free = mk();
    free.setPull(0, 0);
    await free.ensure(50);
    expect(same((await free.solver.read()).pos, played)).toBe(false);
    a.dispose(); b.dispose(); free.dispose();
  });

  it('Pull into shape shows only with a shape wired', () => {
    const def = (sim as { params: Record<string, { showWhenWired?: string }> });
    expect(def.params.shapePull.showWhenWired).toBe('shape');
    expect(def.params.shapeSnap.showWhenWired).toBe('shape');
  });

  it('summary says what it is doing', async () => {
    const t = await harness();
    const def = t.registry.get('simulate-points')!;
    expect(def.summary!(specOfParams(def), new Set())).toMatch(/^fountain: about/);
    expect(def.summary!(specOfParams(def), new Set(['points']))).toMatch(/^born from the points wired in/);
  });
});

function specOfParams(def: { params: Record<string, { default?: unknown }> }) {
  return Object.fromEntries(Object.entries(def.params).map(([k, v]) => [k, v.default])) as never;
}

/** A 128 x 64 picture (4 x 2 scene units): transparent, with `solid(x, y)` pixels white. */
const picture = (solid: (x: number, y: number) => boolean) => {
  const d = new Uint8ClampedArray(128 * 64 * 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 128; x++) if (solid(x, y)) d.fill(255, (y * 128 + x) * 4, (y * 128 + x) * 4 + 4);
  return colliderFromPixels(d, 128, 64);
};
const UNIT = 4 / 128;

describe('simulate-points: bump into picture', () => {
  async function drop(solid: (x: number, y: number) => boolean, at: [number, number], over: Record<string, unknown>, frames: number) {
    const { g } = await world();
    const alloc = {
      create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b),
      createTexture: (d: GPUTextureDescriptor) => g.createTexture(d, 'test'), destroyTexture: (t: GPUTexture) => g.destroyTexture(t),
    };
    const em = emitterData(makePoints(new Float32Array([at[0], at[1], 0]), { N: { size: 3, data: new Float32Array([0, 1, 0]) } }));
    const s = specOf({ swirl: 0, drag: 0, life: 100, lifeSpread: 0, randomSpeed: 0, floorOn: false, flowing: false, born: 'start', amount: 1, speed: 0, gravity: 10, maxPoints: 4, ...over }, FPS, true);
    const run = new PointsSimRun(g.device, s, em, alloc, g.device, picture(solid));
    await run.ensure(frames);
    const r = await run.solver.read();
    run.dispose();
    return r;
  }

  it('the field is negative inside, positive outside, about zero at the edge', () => {
    const c = picture((x, y) => x >= 40 && x < 90 && y >= 20 && y < 40);
    const at = (x: number, y: number) => c.field[y * c.gw + x];
    expect(at(60, 30)).toBeLessThan(-0.1);
    expect(at(60, 5)).toBeGreaterThan(0.3);
    expect(Math.abs(at(60, 19)) + Math.abs(at(60, 20))).toBeLessThan(0.1);
    expect(c.fromBrightness).toBe(false);
  });

  it('a point dropped on a bar stays on top of it and stops (Grip 1)', { timeout: 120_000 }, async () => {
    const top = (32 - 36) * UNIT; // the bar's top edge, scene units
    const r = await drop((x, y) => x >= 20 && x < 108 && y >= 36 && y < 44, [0, 0.8], { grip: 1, thickness: 0.03, leaveEdge: false }, 90);
    expect(r.pos[3]).toBeGreaterThan(0);
    expect(r.pos[1]).toBeGreaterThanOrEqual(top - 0.03);
    expect(r.pos[1]).toBeLessThan(top + 0.08);
    expect(Math.hypot(r.vel[0], r.vel[1])).toBeLessThan(0.3);
    expect(r.pos[2]).toBe(0);
    expect(Math.abs(r.pos[0])).toBeLessThan(0.01);
  });

  it('with Grip 0 it slides off a slanted edge; with Grip 1 it stays', { timeout: 120_000 }, async () => {
    const ramp = (x: number, y: number) => y >= 14 + 0.5 * x; // falls to the right
    const free = await drop(ramp, [-1.5, 0.9], { grip: 0, leaveEdge: false }, 60);
    const stuck = await drop(ramp, [-1.5, 0.9], { grip: 1, leaveEdge: false }, 60);
    expect(free.pos[0]).toBeGreaterThan(-1.5 + 0.8);
    expect(Math.abs(stuck.pos[0] + 1.5)).toBeLessThan(0.4);
    expect(free.pos[0]).toBeGreaterThan(stuck.pos[0] + 0.5);
    // never inside the ramp
    const c = picture(ramp);
    for (const r of [free, stuck]) {
      const px = Math.floor((r.pos[0] + 2) / UNIT);
      const py = Math.floor((1 - r.pos[1]) / UNIT);
      if (px >= 0 && px < 128 && py >= 0 && py < 64) expect(c.field[py * c.gw + px]).toBeGreaterThan(-0.02);
    }
  });

  it('Leave at the picture edge: a point that falls below the frame disappears, otherwise it keeps falling', { timeout: 120_000 }, async () => {
    const bar = (x: number, y: number) => x >= 20 && x < 60 && y >= 36 && y < 44;
    const gone = await drop(bar, [1.6, 0.8], { leaveEdge: true }, 60);
    const kept = await drop(bar, [1.6, 0.8], { leaveEdge: false }, 60);
    expect(gone.pos[3]).toBe(0);
    expect(kept.pos[3]).toBeGreaterThan(0);
    expect(kept.pos[1]).toBeLessThan(-1);
  });
});

describe('showWhenWired and the summary count', () => {
  it('Grip, Rest distance and Leave at the picture edge show only with a picture wired into Bump into picture', async () => {
    const { visibleParams } = await import('../../../ui/lib/layout');
    const keys = (w: string[]) => visibleParams(sim as never, {}, new Set(w)).map(([k]) => k);
    for (const k of ['grip', 'thickness', 'leaveEdge']) {
      expect(keys([])).not.toContain(k);
      expect(keys(['collide'])).toContain(k);
    }
  });
  it('the summary gives the number alive without "about" when it is known', () => {
    const s = (p: object, w: string[] = []) => sim.summary!({ ...Object.fromEntries(Object.entries(sim.params).map(([k, d]) => [k, (d as { default: unknown }).default])), ...p } as never, new Set(w) as never);
    expect(s({ rate: 1000, life: 2, lifeSpread: 0 })).toContain('2,000 points alive');
    expect(s({ rate: 1000, life: 2, lifeSpread: 0 })).not.toContain('about');
    expect(s({ rate: 1000, life: 2, lifeSpread: 0.3 })).toContain('about 2,000');
    expect(s({ rate: 1000, life: 2, lifeSpread: 0, maxPoints: 1500 })).toContain('the most it allows');
    expect(s({ rate: 1000, life: 2, lifeSpread: 0 }, ['collide'])).toContain('fewer where they leave');
  });
});

/** A 128 x 64 picture (4 x 2 scene units): `lum(x, y)` is the grey level (0..255) of every pixel. */
const grey = (lum: (x: number, y: number) => number) => {
  const d = new Uint8ClampedArray(128 * 64 * 4);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 128; x++) {
      const v = lum(x, y);
      d.set([v, v, v, 255], (y * 128 + x) * 4);
    }
  return slowFromPixels(d, 128, 64);
};

describe('simulate-points: slow down on picture', () => {
  async function fall(picture: ReturnType<typeof grey> | null, over: Record<string, unknown>, frames: number, n = 400) {
    const { g } = await world();
    const alloc = {
      create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b),
      createTexture: (d: GPUTextureDescriptor) => g.createTexture(d, 'test'), destroyTexture: (t: GPUTexture) => g.destroyTexture(t),
    };
    // n points in a row across the top of the picture (x from -1.9 to 1.9), falling straight down
    const P = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) P.set([-1.9 + (3.8 * i) / (n - 1), 0.95, 0], i * 3);
    const em = emitterData(makePoints(P, { N: { size: 3, data: new Float32Array(n * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)) } }));
    const s = specOf({ swirl: 0, drag: 0.2, life: 100, lifeSpread: 0, randomSpeed: 0, floorOn: false, flowing: false, born: 'start', amount: n, speed: 0, gravity: 2.5, maxPoints: n, leaveEdge: false, ...over }, FPS, false, false, !!picture);
    const run = new PointsSimRun(g.device, s, em, alloc, g.device, null, null, picture);
    await run.ensure(frames);
    const r = await run.solver.read();
    run.dispose();
    return r;
  }
  const ys = (pos: Float32Array) => Array.from({ length: pos.length / 4 }, (_, i) => pos[i * 4 + 1]);

  it('a dark picture adds no drag: points fall exactly as with nothing wired', { timeout: 120_000 }, async () => {
    const dark = await fall(grey(() => 0), {}, 40);
    const none = await fall(null, {}, 40);
    expect(Buffer.from(dark.pos.buffer).equals(Buffer.from(none.pos.buffer))).toBe(true);
  });

  it('points crossing a bright band slow down and gather there', { timeout: 120_000 }, async () => {
    // picture 2 units tall: rows 20..39 (y from 0.375 down to -0.25... the middle fifth) are white, the rest black
    const band = grey((_x, y) => (y >= 24 && y < 40 ? 255 : 0));
    const slowed = await fall(band, {}, 60);
    const free = await fall(null, {}, 60);
    // band rows 24..39 = y from 0.25 down to -0.25 (row r is at y = 1 - (r + 0.5) / 32)
    const inBand = (y: number) => y < 0.25 && y > -0.25;
    const countIn = (r: { pos: Float32Array }) => ys(r.pos).filter(inBand).length;
    expect(countIn(slowed)).toBeGreaterThan(countIn(free) + 100);
    // far fewer have reached the bottom half than without the picture
    expect(ys(slowed.pos).filter((y) => y < -0.5).length).toBeLessThan(ys(free.pos).filter((y) => y < -0.5).length);
  });

  it('Hold on bright = 0 gives no drag at all', { timeout: 120_000 }, async () => {
    const band = grey(() => 255);
    const off = await fall(band, { slowHold: 0 }, 40);
    const none = await fall(null, {}, 40);
    expect(Buffer.from(off.pos.buffer).equals(Buffer.from(none.pos.buffer))).toBe(true);
  });

  it('Leave at the edge: points that fall below the picture disappear', { timeout: 120_000 }, async () => {
    const r = await fall(grey(() => 0), { leaveEdge: true, gravity: 20 }, 60);
    let alive = 0;
    for (let i = 3; i < r.pos.length; i += 4) if (r.pos[i] > 0) alive++;
    expect(alive).toBe(0);
  });

  it('deterministic: play, jump and scrub back agree bit for bit with a picture wired', { timeout: 180_000 }, async () => {
    const { g } = await world();
    const alloc = {
      create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b),
      createTexture: (d: GPUTextureDescriptor) => g.createTexture(d, 'test'), destroyTexture: (t: GPUTexture) => g.destroyTexture(t),
    };
    const pic = grey((x, y) => (((x >> 3) + (y >> 3)) % 2 ? 230 : 20));
    const s = specOf({ rate: 3000, life: 3, maxPoints: 20000, swirl: 1, gravity: 2.5, drag: 0.5, floorOn: false, leaveEdge: true }, FPS, false, false, true);
    const mk = () => new PointsSimRun(g.device, s, null, alloc, g.device, null, null, pic);
    const a = mk();
    await a.ensure(30);
    const A = await a.solver.read();
    const b = mk();
    for (let f = 1; f <= 30; f++) await b.ensure(f);
    const B = await b.solver.read();
    const c = mk();
    await c.ensure(110);
    await c.ensure(30);
    const C = await c.solver.read();
    for (const [x, y] of [[A, B], [A, C]] as const) {
      expect(same(x.pos, y.pos)).toBe(true);
      expect(same(x.vel, y.vel)).toBe(true);
    }
    a.dispose();
    b.dispose();
    c.dispose();
  });

  it('the node: Slow down on picture is an optional picture input, Hold on bright shows only when wired', () => {
    const def = sim as unknown as { inputs: Record<string, { type: string; lazy?: boolean }>; params: Record<string, { showWhenWired?: string; default?: unknown }> };
    expect(def.inputs.slow.type).toBe('image');
    expect(def.inputs.slow.lazy).toBe(true);
    expect(def.params.slowHold.showWhenWired).toBe('slow');
    expect(def.params.slowHold.default).toBe(0.85);
  });
});

describe('simulate-points: cached run honours Slow down on picture', () => {
  async function cached(wired: boolean, over: Record<string, unknown>) {
    const g = await testGpu();
    const pixels = new Uint8ClampedArray(128 * 64 * 4).fill(255);
    const image = { kind: 'image', width: 128, height: 64 } as never;
    const gpu = new Proxy(g, { get: (t, k) => (k === 'read' ? async () => pixels : typeof (t as never)[k] === 'function' ? ((t as never)[k] as () => unknown).bind(t) : (t as never)[k]) }) as never;
    const chunks: Uint32Array[] = [];
    const job = {
      frames: 6,
      fps: FPS,
      gpu,
      yield: async () => undefined,
      progress: () => undefined,
      store: { array: (_n: string, a: Uint32Array) => void chunks.push(a) },
      pull: async (name: string) => ({ value: name === 'slow' && wired ? image : null, release: () => undefined }),
    } as never;
    const params = { rate: 400, life: 100, maxPoints: 600, swirl: 0, drag: 0.2, randomSpeed: 0, floorOn: false, gravity: 2, slowHold: 1, ...over };
    await runPointsCache(job, specOf(params, FPS), 'sig');
    const lastFrame = (c: Uint32Array[]) => { const all = c.length === 1 ? c[0] : c[c.length - 1]; return all; };
    return { frames: chunks, params, g, lastFrame };
  }

  it('with a picture wired the cached frames match the live run, and differ from no picture', { timeout: 180_000 }, async () => {
    const a = await cached(true, {});
    const b = await cached(false, {});
    expect(Buffer.from(a.frames[0].buffer).equals(Buffer.from(b.frames[0].buffer))).toBe(false);
    const pixels = new Uint8ClampedArray(128 * 64 * 4).fill(255);
    const g = a.g;
    const alloc = {
      create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (x: GPUBuffer) => g.destroyBuffer(x),
      createTexture: (d: GPUTextureDescriptor) => g.createTexture(d, 'test'), destroyTexture: (x: GPUTexture) => g.destroyTexture(x),
    };
    const run = new PointsSimRun(g.device, specOf(a.params, FPS, false, false, true), null, alloc, g.device, null, null, slowFromPixels(pixels, 128, 64));
    await run.ensure(5);
    const live = await run.solver.readPacked();
    const cap = live.length / 3;
    const last = a.frames[0].subarray(5 * cap * 3, 6 * cap * 3);
    let worst = 0;
    for (let i = 0; i < live.length; i++) worst = Math.max(worst, Math.abs(last[i] - live[i]) > 0 ? 1 : 0);
    expect(worst).toBe(0);
    run.dispose();
  });
});
