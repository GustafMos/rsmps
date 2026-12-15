import { describe, expect, it } from 'vitest';
import { testGpu } from '../../testing';
import type { NodeGpu, ProcessCtx, ProcessView } from '../../types';
import { GAS_DMAX, GAS_TMAX, GasSolver, getGasRun, gasSignature, type GasSpec } from './sim';
import { cacheLayout, dequantize, fireGeo, fireSpec, blastGeo, blastSpec, fireLook, blastLook, type BlastParams, type FireParams } from './looks';
import { FLAME_COLORS, flameRamp } from './render';
import { cachedField, runGasCache } from './node-run';

/** A tiny box (16 x 24 x 16) so the tests are quick on a software GPU. */
const FIRE: FireParams = { look: 'campfire', size: 1, amount: 1, windStrength: 0, windDirection: 0, sourceX: 0, sourceZ: 0, quality: 'phone', rise: 1, swirl: 1, coolDown: 1, smokeDarkness: 1, flameColor: 'natural', boxHeight: 3, alreadyBurning: false, customFlame: 1, customSmoke: 0.5, customSourceSize: 0.4, customSmokeColor: [0.2, 0.2, 0.2, 1] };
const BLAST: BlastParams = { look: 'fireball', size: 1, power: 1, goOffAt: 0.2, positionX: 0, positionY: -0.4, positionZ: 0, quality: 'phone', smokeLinger: 1, rise: 1, swirl: 1, flash: 1, sparks: 1, customFire: 1, customSmoke: 1, customSmokeColor: [0.1, 0.1, 0.1, 1] };

const small = (spec: GasSpec): GasSpec => ({ ...spec, nx: 16, ny: 24, nz: 16, src: [8, 2, 8], iterations: 8, burst: spec.burst ? { ...spec.burst, pos: [8, 6, 8], radius: 2, grow: 0.3 } : null });
const fireSmall = () => small(fireSpec(FIRE, fireGeo(FIRE, -1), 30));
const blastSmall = () => small(blastSpec(BLAST, blastGeo(BLAST, -1), 30));

const stats = (f: Float32Array) => {
  let dens = 0;
  let maxT = 0;
  let bad = 0;
  for (let i = 0; i < f.length; i += 4) {
    dens += f[i];
    maxT = Math.max(maxT, f[i + 1]);
    if (!Number.isFinite(f[i] + f[i + 1] + f[i + 2])) bad++;
  }
  return { dens, maxT, bad };
};
const same = (a: Float32Array, b: Float32Array) => Buffer.from(a.buffer).equals(Buffer.from(b.buffer));

describe('gas solver', () => {
  it('is deterministic: playing forward, a fresh run and scrubbing back give the same numbers', async () => {
    const gpu = await testGpu();
    const dev = gpu.device;
    const spec = fireSmall();
    const a = new GasSolver(dev, spec);
    a.step(24);
    const fresh = await a.readFields();
    const b = new GasSolver(dev, spec);
    b.step(10);
    await b.idle();
    b.step(14);
    expect(same(fresh, await b.readFields())).toBe(true);
    // a kept run: ahead to 30, back to 24 (rebuilds) = the same as frame 24 of a cold run
    const run = getGasRun(dev, { ...spec, seed: 1 } as GasSpec);
    await run.ensure(30);
    await run.ensure(24);
    expect(same(fresh, await run.solver.readFields())).toBe(true);
    a.dispose();
    b.dispose();
  });

  it('a campfire makes heat and smoke that stay finite, and the heat stays near the source', async () => {
    const gpu = await testGpu();
    const spec = fireSmall();
    const s = new GasSolver(gpu.device, spec);
    s.step(45);
    const f = await s.readFields();
    const st = stats(f);
    expect(st.bad).toBe(0);
    expect(st.maxT).toBeGreaterThan(0.4);
    expect(st.dens).toBeGreaterThan(1);
    // the hottest cell is low in the box
    let hot = 0;
    let hotJ = 0;
    for (let i = 0; i < f.length / 4; i++) if (f[i * 4 + 1] > hot) { hot = f[i * 4 + 1]; hotJ = Math.floor(i / 16) % 24; }
    expect(hotJ).toBeLessThan(10);
    s.dispose();
  });

  it('an explosion box is empty before Go off and holds fire and smoke after it', async () => {
    const gpu = await testGpu();
    const spec = blastSmall();
    expect(spec.burst!.frame).toBe(6);
    const s = new GasSolver(gpu.device, spec);
    s.step(6);
    const before = stats(await s.readFields());
    expect(before.dens).toBe(0);
    expect(before.maxT).toBe(0);
    s.step(10);
    const after = stats(await s.readFields());
    expect(after.maxT).toBeGreaterThan(0.5);
    expect(after.dens).toBeGreaterThan(5);
    expect(after.bad).toBe(0);
    s.dispose();
  });

  it('the cache round trip (8 bit) equals the live field within the quantisation step', async () => {
    const gpu = await testGpu();
    const s = new GasSolver(gpu.device, fireSmall());
    s.step(30);
    const live = await s.readFields();
    const packed = await s.readPacked();
    const cells = live.length / 4;
    expect(packed.length).toBe(cells * 2);
    const back = dequantize(packed, 0, cells, new Float32Array(cells * 4));
    let maxD = 0;
    let maxT = 0;
    for (let i = 0; i < cells; i++) {
      maxD = Math.max(maxD, Math.abs(back[i * 4] - live[i * 4]));
      maxT = Math.max(maxT, Math.abs(back[i * 4 + 1] - live[i * 4 + 1]));
    }
    expect(maxD).toBeLessThanOrEqual(GAS_DMAX / 255 / 2 + 1e-4);
    expect(maxT).toBeLessThanOrEqual(GAS_TMAX / 255 / 2 + 1e-4);
    s.dispose();
  });

  it('the Cache simulation job stores every frame and reads back what the live run has', async () => {
    const gpu = await testGpu();
    const spec = { ...fireSmall(), warmup: 4 };
    const frames = 6;
    const stored = new Map<string, Uint8Array>();
    const job = {
      gpu: { device: gpu.device },
      frames,
      yield: async () => {},
      progress: () => {},
      store: { array: (n: string, d: Uint8Array) => stored.set(n, d) },
    } as unknown as ProcessCtx;
    const res = await runGasCache(job, spec);
    const l = cacheLayout(spec.nx * spec.ny * spec.nz, frames);
    expect([...stored.values()].reduce((n, a) => n + a.length, 0)).toBe(l.total);
    const ps = { servable: true, result: { meta: res.meta, items: {}, createdAt: 1 }, array: async (n: string) => stored.get(n) ?? null } as unknown as ProcessView;
    const live = new GasSolver(gpu.device, spec);
    live.step(spec.warmup + 3); // frame 3
    const want = await live.readFields();
    const h = await cachedField(gpu as unknown as NodeGpu, ps, spec, 3);
    expect(h).not.toBeNull();
    const stage = gpu.device.createBuffer({ size: want.byteLength, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const enc = gpu.device.createCommandEncoder();
    enc.copyBufferToBuffer(h!.buffer, 0, stage, 0, want.byteLength);
    gpu.device.queue.submit([enc.finish()]);
    await stage.mapAsync(GPUMapMode.READ);
    const got = new Float32Array(stage.getMappedRange().slice(0));
    stage.unmap();
    let worst = 0;
    for (let i = 0; i < want.length / 4; i++) worst = Math.max(worst, Math.abs(got[i * 4] - want[i * 4]) / GAS_DMAX, Math.abs(got[i * 4 + 1] - want[i * 4 + 1]) / GAS_TMAX);
    expect(worst).toBeLessThan(1 / 255);
    h!.release();
    // a cache made for another spec is not served
    expect(await cachedField(gpu as unknown as NodeGpu, ps, { ...spec, buoyancy: spec.buoyancy + 1 }, 3)).toBeNull();
    expect(gasSignature(spec)).not.toBe(gasSignature({ ...spec, fps: 60 }));
    live.dispose();
  });

  it('the cache is bounded: a long project at High is refused with a readable message', async () => {
    const gpu = await testGpu();
    const spec = { ...fireSmall(), nx: 96, ny: 144, nz: 96 };
    const job = { gpu: { device: gpu.device }, frames: 3000, yield: async () => {}, progress: () => {}, store: { array: () => {} } } as unknown as ProcessCtx;
    await expect(runGasCache(job, spec)).rejects.toThrow(/lower Quality or a shorter project/);
  });

  it('a step at Phone-friendly size costs little (timing sanity)', async () => {
    const gpu = await testGpu();
    const spec = fireSpec(FIRE, fireGeo(FIRE, -1), 30);
    const s = new GasSolver(gpu.device, spec);
    s.step(3);
    await s.idle();
    const t0 = performance.now();
    s.step(6);
    await s.idle();
    // a software GPU is far slower than a real one; this only catches a runaway
    expect((performance.now() - t0) / 6).toBeLessThan(3000);
    s.dispose();
  });
});

describe('flame colors', () => {
  it('named choices are the fixed ramps, unknown falls back to natural', () => {
    for (const k of Object.keys(FLAME_COLORS)) expect(flameRamp(k, [1, 0, 0, 1], [0, 0, 1, 1])).toBe(FLAME_COLORS[k]);
    expect(flameRamp('nope', null, null)).toBe(FLAME_COLORS.natural);
  });
  it('custom builds four stops from the two colors', () => {
    const r = flameRamp('custom', [1, 0.5, 0, 1], [0.5, 0, 0.2, 1]);
    expect(r[1]).toEqual([0.5, 0, 0.2]);
    expect(r[0][0]).toBeCloseTo(0.35);
    expect(r[2]).toEqual([1, 0.5, 0]);
    expect(r[3][0]).toBeCloseTo(1);
    expect(r[3][1]).toBeCloseTo(0.5 + 0.5 * 0.65);
  });
  it('junk input never throws and falls back to natural', () => {
    expect(flameRamp('custom', 'x', undefined)).toBe(FLAME_COLORS.natural);
    expect(flameRamp('custom', [1, 2], [1, 2, 3])).toBe(FLAME_COLORS.natural);
    expect(flameRamp('custom', { image: 1 }, [1, 2, 3])).toBe(FLAME_COLORS.natural);
  });
  it('colors do not change the cache signature', () => {
    const geo = fireGeo(FIRE, -1);
    const a = gasSignature(fireSpec(FIRE, geo, 30));
    const b = gasSignature(fireSpec({ ...FIRE, flameColor: 'custom', flameInner: [0, 1, 0, 1], flameOuter: [0, 0, 1, 1] }, geo, 30));
    expect(b).toBe(a);
    const bb = gasSignature(blastSpec({ ...BLAST, flameColor: 'custom', flameInner: [0, 1, 0, 1], flameOuter: [0, 0, 1, 1] }, blastGeo(BLAST, -1), 30));
    expect(bb).toBe(gasSignature(blastSpec(BLAST, blastGeo(BLAST, -1), 30)));
    expect(blastLook({ ...BLAST, flameColor: 'custom', flameInner: [0, 1, 0, 1], flameOuter: [0, 0, 1, 1] }, 30, 30).flame[2]).toEqual([0, 1, 0]);
    expect(fireLook({ ...FIRE, flameColor: 'custom', flameInner: [0, 1, 0, 1], flameOuter: [0, 0, 1, 1] }).flame[2]).toEqual([0, 1, 0]);
  });
});

describe('gas step batching', () => {
  it('16 steps go to the queue in one submit, and the numbers equal one step at a time', async () => {
    const gpu = await testGpu();
    const dev = gpu.device;
    const spec = fireSmall();
    const a = new GasSolver(dev, spec);
    const orig = dev.queue.submit.bind(dev.queue);
    let submits = 0;
    dev.queue.submit = (b: Iterable<GPUCommandBuffer>) => { submits++; return orig(b); };
    a.step(16);
    dev.queue.submit = orig;
    expect(submits).toBe(1);
    const b = new GasSolver(dev, spec);
    for (let i = 0; i < 16; i++) b.step(1);
    expect(same(await a.readFields(), await b.readFields())).toBe(true);
    a.dispose();
    b.dispose();
  });
});

describe('solid things in the gas', () => {
  const block = (spec: GasSpec) => {
    const g = new Float32Array(spec.nx * spec.ny * spec.nz);
    for (let k = 6; k <= 9; k++) for (let j = 4; j <= 9; j++) for (let i = 6; i <= 9; i++) g[i + spec.nx * (j + spec.ny * k)] = 1;
    return g;
  };

  it('smoke and heat stay at 0 inside a solid block while smoke appears beside it; the block does not leak numbers', async () => {
    const gpu = await testGpu();
    const spec = { ...fireSmall(), solid: true };
    const grid = block(spec);
    const s = new GasSolver(gpu.device, spec);
    s.setSolid(grid);
    s.step(45);
    const f = await s.readFields();
    let inside = 0;
    let beside = 0;
    let bad = 0;
    for (let c = 0; c < grid.length; c++) {
      const v = f[c * 4] + f[c * 4 + 1] + f[c * 4 + 2];
      if (!Number.isFinite(v)) bad++;
      if (grid[c] > 0) inside += v;
      else if (f[c * 4] > 0.01) beside += f[c * 4];
    }
    expect(bad).toBe(0);
    expect(inside).toBe(0);
    expect(beside).toBeGreaterThan(0.5);
    s.dispose();
  });

  it('the block changes where the smoke goes, and the same run twice gives the same numbers', async () => {
    const gpu = await testGpu();
    const spec = { ...fireSmall(), solid: true };
    const run = async (grid: Float32Array | null) => {
      const s = new GasSolver(gpu.device, spec);
      s.setSolid(grid);
      s.step(30);
      const f = await s.readFields();
      s.dispose();
      return f;
    };
    const withBlock = await run(block(spec));
    expect(same(withBlock, await run(block(spec)))).toBe(true);
    expect(same(withBlock, await run(null))).toBe(false);
  });

  it('with the switch on but nothing solid (or left out) the numbers equal the same fire without it', async () => {
    const gpu = await testGpu();
    const base = fireSmall();
    const a = new GasSolver(gpu.device, base);
    a.step(30);
    const without = await a.readFields();
    const b = new GasSolver(gpu.device, { ...base, solid: true });
    b.setSolid(null);
    b.step(30);
    expect(same(without, await b.readFields())).toBe(true);
    // a spec without the switch ignores a grid
    const c = new GasSolver(gpu.device, base);
    c.setSolid(block(base));
    c.step(30);
    expect(same(without, await c.readFields())).toBe(true);
    expect(gasSignature(base)).not.toContain('solid');
    a.dispose();
    b.dispose();
    c.dispose();
  });

  it('a kept run builds again from empty when the things change at the same frame', async () => {
    const gpu = await testGpu();
    const spec = { ...fireSmall(), solid: true, seed: 7 } as GasSpec;
    const grid = block(spec);
    const run = getGasRun(gpu.device, spec);
    await run.ensure(20, undefined, grid);
    const a = await run.solver.readFields();
    await run.ensure(20, undefined, null);
    expect(same(a, await run.solver.readFields())).toBe(false);
    await run.ensure(20, undefined, block(spec));
    expect(same(a, await run.solver.readFields())).toBe(true);
  });
});
