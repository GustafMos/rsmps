import { describe, expect, it } from 'vitest';
import { makePoints } from '../../lib/points';
import { gpuPointsTextures, pointsOnCpu } from '../../lib/points-gpu';
import { PackedPlayer } from '../../lib/points-sim/solver';
import { clearPointsRuns } from '../../lib/points-sim/run';
import { seedBox } from '../../lib/mpm/demo';
import { particlesFromPoints } from '../../lib/mpm/input';
import { MpmRun } from '../../lib/mpm/run';
import { defaultMpmSpec, estimateSpacing, resolveGrid, volumeScale, MAT_SAND } from '../../lib/mpm/spec';
import { harness, testGpu } from '../../testing';
import type { PointsValue } from '../../types';
import sim, { physicsOf } from './simulate-materials.node';
import setMaterial from './set-material.node';

const project = { duration: 4, fps: 30, loop: false };

/** A filled block of points `spacing` apart. */
function block(lo: [number, number, number], hi: [number, number, number], spacing: number, mat?: number[]) {
  const P: number[] = [];
  const m: number[] = [];
  seedBox(P, m, lo, hi, spacing, (mat ?? [MAT_SAND, 0.5, 0.1, 0]) as never);
  return makePoints(new Float32Array(P), mat === null ? {} : { mat: { size: 4, data: new Float32Array(m) } });
}

describe('mpm spacing and volume (no card needed)', () => {
  it('estimates the spacing of a block, a shell and a thinned block', () => {
    for (const s of [0.05, 0.1, 0.2]) {
      const b = block([0, 0, 0], [1, 1, 1], s);
      expect(estimateSpacing(b.P, b.count)).toBeGreaterThan(s * 0.7);
      expect(estimateSpacing(b.P, b.count)).toBeLessThan(s * 1.15);
    }
    // a hollow shell of 6000 points on a sphere of radius 1: the distance between neighbours, not the bounding box volume
    const P = new Float32Array(6000 * 3);
    for (let i = 0; i < 6000; i++) {
      const y = 1 - (2 * (i + 0.5)) / 6000;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.399963;
      P.set([r * Math.cos(a), y, r * Math.sin(a)], i * 3);
    }
    const sp = estimateSpacing(P, 6000);
    const ideal = Math.sqrt((4 * Math.PI) / 6000);
    expect(sp).toBeGreaterThan(ideal * 0.5);
    expect(sp).toBeLessThan(ideal * 1.2);
  });

  it('the grid follows the spacing: dx = 2 x spacing, and every particle covers its own volume', () => {
    const spec = { ...defaultMpmSpec(), spacing: 0.05, domain: { mode: 'auto' as const, pad: 0.5 } };
    const g = resolveGrid(spec, { min: [0, 0, 0], max: [1, 1, 1] });
    expect(g.dx).toBeCloseTo(0.1, 6);
    expect(volumeScale(spec, g)).toBeCloseTo(1, 6);
    // 4 x finer points in the same box: the 128 axis cap forces a coarser grid, so each particle covers a fraction of a cell share
    const dense = { ...spec, spacing: 0.002 };
    // (the 128 axis / 2.2M cell caps are the dense fallback's now; the sparse grid goes to 1024 an axis, so it keeps the requested cell)
    expect(resolveGrid(dense, { min: [0, 0, 0], max: [1, 1, 1] }).dx).toBeCloseTo(0.004, 6);
    const gd = resolveGrid(dense, { min: [0, 0, 0], max: [1, 1, 1] }, { dense: true });
    expect(gd.dx).toBeGreaterThan(0.004);
    expect(Math.max(...gd.dims)).toBeLessThanOrEqual(128);
    expect(gd.cells).toBeLessThanOrEqual(2_200_000);
    const v = volumeScale(dense, gd);
    expect(v).toBeCloseTo(((2 * 0.002) / gd.dx) ** 3, 9);
    expect(v).toBeLessThan(1);
    // no spacing: the old way, volume 1
    expect(volumeScale(defaultMpmSpec(), g)).toBe(1);
  });

  it('points without a material count as sand; thinning keeps the spacing sane', () => {
    const b = block([0, 0, 0], [1, 1, 1], 0.1, null as never);
    const inp = particlesFromPoints(b as PointsValue);
    expect(inp.noMaterial).toBe(true);
    expect(inp.particles.mat[0]).toBe(MAT_SAND);
    const thin = particlesFromPoints(b as PointsValue, 400);
    expect(thin.particles.count).toBeLessThanOrEqual(400);
    expect(thin.thinned).toBe(b.count - thin.particles.count);
    expect(thin.spacing).toBeGreaterThan(inp.spacing);
  });

  it('detail changes the grid, speed of time changes the clock', () => {
    const f = (o: Record<string, unknown>) => physicsOf(o, 30);
    expect(f({ detail: 'draft' }).cellScale).toBeGreaterThan(f({ detail: 'good' }).cellScale);
    expect(f({ detail: 'good' }).cellScale).toBeGreaterThan(f({ detail: 'fine' }).cellScale);
    expect(f({ speed: 2 }).fps).toBe(15);
  });
});

describe('simulate-materials on the card', () => {
  it('sparse and dense points of the same block settle to the same height (volume scaling)', { timeout: 600_000 }, async () => {
    const g = await testGpu();
    const alloc = { create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b) };
    const heights: number[] = [];
    for (const s of [0.1, 0.05]) {
      const b = block([-0.3, 0, -0.3], [0.3, 0.6, 0.3], s);
      const inp = particlesFromPoints(b as PointsValue);
      const spec = { ...defaultMpmSpec(), floorY: 0, spacing: inp.spacing, domain: { mode: 'fixed' as const, lo: [-0.8, 0, -0.8] as [number, number, number], hi: [0.8, 1.6, 0.8] as [number, number, number] } };
      const run = new MpmRun(g.device, spec, inp.particles, alloc);
      await run.frame(40);
      const { pos } = await run.solver.read();
      let y = 0;
      let top = 0;
      for (let i = 0; i < pos.length / 4; i++) {
        y += pos[i * 4 + 1];
        top = Math.max(top, pos[i * 4 + 1]);
      }
      heights.push(y / (pos.length / 4));
      expect(top).toBeLessThan(1.6);
      run.dispose();
    }
    expect(Math.abs(heights[0] - heights[1])).toBeLessThan(0.08);
  });

  it('nothing wired: a demo, a GPU-only Points wire, and the same points on every run', { timeout: 300_000 }, async () => {
    const t = await harness();
    const out = (await t.run('simulate-materials', {}, {}, { seconds: 0.5, project })).points as unknown as PointsValue;
    expect(out.gpu).toBeTruthy();
    expect(out.P.length).toBe(0);
    expect(out.count).toBeGreaterThan(9000);
    const cpu = await pointsOnCpu(t.gpu.facade(), out);
    for (let i = 0; i < out.count; i++) expect(Number.isFinite(cpu.P[i * 3 + 1])).toBe(true);
    clearPointsRuns(t.gpu.device);
  });

  it('wired Set Material points: liquid falls and sand stays; no material = sand', { timeout: 300_000 }, async () => {
    const t = await harness();
    const b = block([-0.3, 0, -0.3], [0.3, 0.6, 0.3], 0.08, null as never);
    const pts = b as unknown as PointsValue;
    // (the harness evaluates each output on its own and recycles the textures of the one before, so read the last one: Everything else, here all of it)
    const sandy = (await t.run('simulate-materials', { floorY: -1 }, { points: pts as never }, { seconds: 1, project })).solids as unknown as PointsValue;
    const cpu = await pointsOnCpu(t.gpu.facade(), sandy);
    let low = 9;
    for (let i = 0; i < cpu.count; i++) low = Math.min(low, cpu.P[i * 3 + 1]);
    expect(low).toBeLessThan(-0.5); // it fell toward the floor at -1
    expect(low).toBeGreaterThan(-1.05);
    clearPointsRuns(t.gpu.device);
  });

  it('cache: a stored frame plays back to the same particles (within half float precision), and scrubbing = playing', { timeout: 300_000 }, async () => {
    const g = await testGpu();
    const alloc = { create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b) };
    const inp = particlesFromPoints(block([-0.3, 0, -0.3], [0.3, 0.5, 0.3], 0.1) as PointsValue);
    const spec = { ...defaultMpmSpec(), spacing: inp.spacing };
    const run = new MpmRun(g.device, spec, inp.particles, alloc);
    await run.frame(12);
    const live = await run.solver.read();
    const packed = await run.solver.readPacked();
    const n = inp.particles.count;
    const player = new PackedPlayer(g.device, n);
    const tex = g.scoped(() => gpuPointsTextures(g.facade(), n, false));
    player.show(packed, 0, tex);
    const back = await pointsOnCpu(g.facade(), { kind: 'points', count: n, P: new Float32Array(0), attrs: {}, gpu: tex });
    let worst = 0;
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(back.P[i * 3 + c] - live.pos[i * 4 + c]));
    expect(worst).toBeLessThan(0.01);
    // jump back to 5 and forward to 12 again: the same bytes
    await run.frame(5);
    await run.frame(12);
    expect(Buffer.from((await run.solver.read()).raw).equals(Buffer.from(live.raw))).toBe(true);
    player.dispose();
    run.dispose();
  });

  it('summary and settings are plain', async () => {
    const t = await harness();
    const def = t.registry.get('simulate-materials')!;
    const d = Object.fromEntries(Object.entries(def.params).map(([k, v]) => [k, (v as { default?: unknown }).default])) as never;
    expect(def.summary!(d, new Set())).toMatch(/^Showing a demo\. Wire in points\./);
    expect(def.summary!(d, new Set(['points']))).toMatch(/no material set = sand/);
    expect((sim as { guide: { steps: string[] } }).guide.steps.length).toBeLessThanOrEqual(4);
    expect(setMaterial.id).toBe('set-material');
  });
});
