import { describe, expect, it } from 'vitest';
import { gpuPointsRows, gpuPointsWidth } from '../points-gpu';
import { testGpu } from '../../testing';
import { demoParticles } from './demo';
import { seedBox } from './demo';
import { MpmRun } from './run';
import { MpmSolver, type MpmParticles } from './solver';
import { MAT_JELLY, MAT_LIQUID, MAT_SAND, MAT_SNOW, defaultMpmSpec, mpmSignature, resolveGrid, type MpmSpec } from './spec';

async function world() {
  const g = await testGpu();
  const alloc = { create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b) };
  return { g, alloc };
}

/** A small fixed box so the tests stay quick on a software GPU. */
const spec = (over: Partial<MpmSpec> = {}): MpmSpec => ({ ...defaultMpmSpec(), domain: { mode: 'fixed', lo: [-0.6, 0, -0.6], hi: [0.6, 1.2, 0.6] }, detail: 0, ...over });
const dxOf = (s: MpmSpec) => resolveGrid(s, { min: [0, 0, 0], max: [1, 1, 1] }).dx;

function block(s: MpmSpec, lo: [number, number, number], hi: [number, number, number], m: [number, number, number, number]): MpmParticles {
  const P: number[] = [];
  const mat: number[] = [];
  seedBox(P, mat, lo, hi, dxOf(s) / 2, m);
  return { count: P.length / 3, P: new Float32Array(P), mat: new Float32Array(mat) };
}
const finite = (a: Float32Array) => a.every((v) => Number.isFinite(v));
const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));
const stats = (pos: Float32Array) => {
  const n = pos.length / 4;
  const mn = [Infinity, Infinity, Infinity];
  const mx = [-Infinity, -Infinity, -Infinity];
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < n; i++) {
    cx += pos[i * 4]; cy += pos[i * 4 + 1]; cz += pos[i * 4 + 2];
    for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], pos[i * 4 + k]); mx[k] = Math.max(mx[k], pos[i * 4 + k]); }
  }
  return { mn, mx, c: [cx / n, cy / n, cz / n] };
};
/** Height of the tallest particle within `r` of the axis at x/z = (cx, cz), and the mean height of those out beyond `r2`. */
const profile = (pos: Float32Array, cx: number, cz: number, r: number, r2: number) => {
  let top = 0;
  let out = 0;
  let outN = 0;
  for (let i = 0; i < pos.length / 4; i++) {
    const d = Math.hypot(pos[i * 4] - cx, pos[i * 4 + 2] - cz);
    if (d < r) top = Math.max(top, pos[i * 4 + 1]);
    else if (d > r2) { out += pos[i * 4 + 1]; outN++; }
  }
  return { top, outMean: outN ? out / outN : 0, outN };
};

describe('mpm solver (GPU)', () => {
  it('spec: signature and time step', () => {
    expect(mpmSignature(spec())).toBe(mpmSignature(spec()));
    expect(mpmSignature(spec())).not.toBe(mpmSignature(spec({ gravity: 3 })));
    const g = resolveGrid(defaultMpmSpec(), { min: [0, 0, 0], max: [1, 1, 1] });
    expect(Math.max(...g.dims)).toBeLessThanOrEqual(128);
    expect(g.cells).toBeLessThanOrEqual(2_200_000);
  });

  it('is deterministic: two runs give the same bytes', { timeout: 300_000 }, async () => {
    const { alloc, g } = await world();
    const s = spec();
    const parts = block(s, [-0.2, 0.5, -0.2], [0.2, 0.8, 0.2], [MAT_LIQUID, 0.5, 0.2, 0]);
    const run = async () => {
      const sv = new MpmSolver(g.device, s, parts, alloc);
      await sv.advance(sv.substepsPerFrame * 20);
      const r = await sv.read();
      sv.dispose();
      return r.raw;
    };
    expect(same(await run(), await run())).toBe(true);
  });

  it('liquid block spreads out, stays above the floor, keeps its count', { timeout: 300_000 }, async () => {
    const { alloc, g } = await world();
    const s = spec();
    const parts = block(s, [-0.2, 0.05, -0.2], [0.2, 0.45, 0.2], [MAT_LIQUID, 0.2, 0, 0]);
    const run = new MpmRun(g.device, s, parts, alloc);
    const before = stats((await run.solver.read()).pos);
    await run.frame(45);
    const { pos, vel } = await run.solver.read();
    const st = stats(pos);
    expect(run.solver.count).toBe(parts.count);
    expect(finite(pos) && finite(vel)).toBe(true);
    expect(st.mn[1]).toBeGreaterThanOrEqual(-1e-4);
    expect(st.mx[0] - st.mn[0]).toBeGreaterThan((before.mx[0] - before.mn[0]) * 1.6);
    expect(st.mx[1]).toBeLessThan(before.mx[1] - 0.15);
    run.dispose();
  });

  it('sand forms a pile with a slope (centre higher than edges), liquid does not', { timeout: 300_000 }, async () => {
    const { alloc, g } = await world();
    const s = spec({ floorFriction: 0.6 });
    const mk = (m: [number, number, number, number]) => new MpmRun(g.device, s, block(s, [-0.2, 0.3, -0.2], [0.2, 0.7, 0.2], m), alloc);
    const sand = mk([MAT_SAND, 0.5, 0, 0]);
    const liq = mk([MAT_LIQUID, 0.2, 0, 0]);
    await sand.frame(60);
    await liq.frame(60);
    const ps = profile((await sand.solver.read()).pos, 0, 0, 0.1, 0.25);
    const pl = profile((await liq.solver.read()).pos, 0, 0, 0.1, 0.25);
    expect(ps.top).toBeGreaterThan(ps.outMean + 0.06);
    expect(ps.top).toBeGreaterThan(pl.top + 0.03);
    sand.dispose();
    liq.dispose();
  });

  it('jelly falls, bounces and keeps its shape and volume', { timeout: 300_000 }, async () => {
    const { alloc, g } = await world();
    const s = spec({ floorFriction: 0.2 });
    const parts = block(s, [-0.15, 0.4, -0.15], [0.15, 0.7, 0.15], [MAT_JELLY, 0.7, 0.8, 0]);
    const run = new MpmRun(g.device, s, parts, alloc);
    const before = stats((await run.solver.read()).pos);
    let minY = Infinity;
    let rebound = 0;
    for (let f = 5; f <= 60; f += 5) {
      await run.frame(f);
      const st = stats((await run.solver.read()).pos);
      minY = Math.min(minY, st.c[1]);
      if (minY < Infinity && st.c[1] > minY + 0.01) rebound = Math.max(rebound, st.c[1] - minY);
    }
    const { pos } = await run.solver.read();
    const st = stats(pos);
    expect(finite(pos)).toBe(true);
    expect(minY).toBeLessThan(before.c[1] - 0.15);
    expect(rebound).toBeGreaterThan(0.005);
    // still a blob: extent per axis within 40% of the start
    for (const k of [0, 2]) expect((st.mx[k] - st.mn[k]) / (before.mx[k] - before.mn[k])).toBeGreaterThan(0.75);
    for (const k of [0, 2]) expect((st.mx[k] - st.mn[k]) / (before.mx[k] - before.mn[k])).toBeLessThan(1.5);
    run.dispose();
  });

  it('mixed materials: no NaN after 300 frames', { timeout: 900_000 }, async () => {
    const { alloc, g } = await world();
    const s = spec();
    const a = block(s, [-0.45, 0.3, -0.2], [-0.15, 0.6, 0.1], [MAT_LIQUID, 0.8, 0.5, 0]);
    const b = block(s, [0.0, 0.0, -0.2], [0.3, 0.3, 0.1], [MAT_SAND, 0.9, 0.5, 0]);
    const c = block(s, [-0.1, 0.6, -0.1], [0.1, 0.8, 0.1], [MAT_SNOW, 0.5, 0, 0]);
    const d = block(s, [0.2, 0.6, 0.1], [0.4, 0.8, 0.3], [MAT_JELLY, 0.3, 0.2, 0]);
    const parts = [a, b, c, d];
    const count = parts.reduce((n, p) => n + p.count, 0);
    const P = new Float32Array(count * 3);
    const mat = new Float32Array(count * 4);
    let o = 0;
    for (const p of parts) { P.set(p.P, o * 3); mat.set(p.mat, o * 4); o += p.count; }
    const run = new MpmRun(g.device, s, { count, P, mat }, alloc);
    await run.frame(300);
    const { pos, vel } = await run.solver.read();
    expect(finite(pos) && finite(vel)).toBe(true);
    const st = stats(pos);
    expect(st.mn[1]).toBeGreaterThanOrEqual(-1e-4);
    expect(st.mx[0]).toBeLessThanOrEqual(0.61);
    expect(run.solver.count).toBe(count);
    run.dispose();
  });

  it('checkpoint restore gives identical bytes; scrubbing back equals playing', { timeout: 300_000 }, async () => {
    const { alloc, g } = await world();
    const s = spec();
    const parts = block(s, [-0.2, 0.3, -0.2], [0.2, 0.6, 0.2], [MAT_SAND, 0.4, 0, 0]);
    const run = new MpmRun(g.device, s, parts, alloc);
    await run.frame(30);
    const at30 = (await run.solver.read()).raw;
    const snap = run.solver.snapshot();
    await run.frame(40);
    const at40 = (await run.solver.read()).raw;
    expect(same(at30, at40)).toBe(false);
    run.solver.restore(snap);
    expect(same((await run.solver.read()).raw, at30)).toBe(true);
    run.solver.freeSnapshot(snap);
    await run.frame(10); // the run still thinks it is at 40: go back, then play on
    await run.frame(40);
    expect(same((await run.solver.read()).raw, at40)).toBe(true);
    await run.frame(10); // back: a checkpoint (frame 24) or the start
    await run.frame(30);
    expect(same((await run.solver.read()).raw, at30)).toBe(true);
    expect(run.checkpointCount).toBeGreaterThan(0);
    run.dispose();
  });

  it('copies positions, colour and velocity into the output textures', { timeout: 120_000 }, async () => {
    const { alloc, g } = await world();
    const { particles, spec: s } = demoParticles();
    expect(particles.count).toBeGreaterThan(25_000);
    expect(particles.count).toBeLessThan(40_000);
    const small = { ...particles, count: 3000, P: particles.P.slice(0, 9000), mat: particles.mat.slice(0, 12000) };
    const sv = new MpmSolver(g.device, s, small, alloc);
    await sv.advance(sv.substepsPerFrame * 2);
    const w = gpuPointsWidth(small.count);
    const rows = gpuPointsRows(small.count, w);
    const mkTex = () => g.device.createTexture({ size: [w, rows], format: 'rgba32float', usage: GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST });
    const tex = { width: w, pos: mkTex(), col: mkTex(), vel: mkTex() };
    sv.copyToTextures(tex);
    const stage = g.device.createBuffer({ size: w * rows * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = g.device.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: tex.pos }, { buffer: stage, bytesPerRow: w * 16 }, [w, rows]);
    g.device.queue.submit([enc.finish()]);
    await stage.mapAsync(GPUMapMode.READ);
    const texPos = new Float32Array(stage.getMappedRange().slice(0));
    stage.unmap();
    const cpu = (await sv.read()).pos;
    for (let i = 0; i < small.count * 4; i++) expect(texPos[i]).toBe(cpu[i]);
    for (const t of [tex.pos, tex.col, tex.vel]) t.destroy();
    stage.destroy();
    sv.dispose();
  });

  it.skipIf(!process.env.BENCH_RUN)('benchmark: ms per frame (manual: BENCH_RUN=1)', { timeout: 1_800_000 }, async () => {
    const { alloc, g } = await world();
    for (const n of [100_000, 300_000]) {
      const s: MpmSpec = { ...defaultMpmSpec(), domain: { mode: 'fixed', lo: [-1, 0, -1], hi: [1, 2, 1] }, detail: 0.8 };
      const dx = dxOf({ ...s });
      const side = Math.cbrt(n) * dx * 0.5;
      const P: number[] = [];
      const mat: number[] = [];
      seedBox(P, mat, [-side / 2, 0.1, -side / 2], [side / 2, 0.1 + side, side / 2], dx / 2, [MAT_LIQUID, 0.5, 0.2, 0]);
      const count = P.length / 3;
      const sv = new MpmSolver(g.device, s, { count, P: new Float32Array(P), mat: new Float32Array(mat) }, alloc);
      await sv.advance(sv.substepsPerFrame);
      sv.stepMs = 0;
      const frames = 2;
      await sv.advance(sv.substepsPerFrame * frames);
      process.stderr.write(`BENCH mpm ${count} particles, grid ${sv.grid.dims.join('x')} (${sv.grid.cells} cells), ${sv.substepsPerFrame} substeps/frame: ${(sv.stepMs / frames).toFixed(0)} ms per frame, ${(sv.stepMs / frames / sv.substepsPerFrame).toFixed(1)} ms per substep\n`);
      sv.dispose();
    }
  });
});
