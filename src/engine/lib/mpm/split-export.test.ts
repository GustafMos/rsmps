/** The Liquid only / Everything else outputs: the kind of each point comes from the live material state (it can change during the run). */
import { describe, expect, it } from 'vitest';
import { testGpu } from '../../testing';
import { seedBox } from './demo';
import { gpuPointsRows, gpuPointsWidth } from '../points-gpu';
import { MpmSolver } from './solver';
import { CHANGE_AGE, MAT_LIQUID, MAT_SAND, defaultMpmSpec, resolveGrid, type MpmSpec } from './spec';

const spec = (): MpmSpec => ({ ...defaultMpmSpec(), domain: { mode: 'fixed', lo: [-0.6, 0, -0.6], hi: [0.6, 1.2, 0.6] }, detail: 0 });

async function sets(withChange: boolean, steps: number) {
  const g = await testGpu();
  const alloc = { create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b) };
  const s = spec();
  const dx = resolveGrid(s, { min: [0, 0, 0], max: [1, 1, 1] }).dx;
  const P: number[] = [];
  const mat: number[] = [];
  const matTo: number[] = [];
  // sand on the left, liquid on the right; the liquid turns into sand after 0.1 s when withChange
  const nSand = seedBox(P, mat, [-0.4, 0.1, -0.2], [-0.1, 0.4, 0.2], dx / 2, [MAT_SAND, 0.2, 0.1, 0], 1);
  const nLiq = seedBox(P, mat, [0.1, 0.1, -0.2], [0.4, 0.4, 0.2], dx / 2, [MAT_LIQUID, 0.5, 0.2, 0], 2);
  for (let i = 0; i < nSand; i++) matTo.push(-1, 0, 0, 0);
  for (let i = 0; i < nLiq; i++) matTo.push(...(withChange ? [MAT_SAND, CHANGE_AGE, 0.1, 0] : [-1, 0, 0, 0]));
  const count = nSand + nLiq;
  const sv = new MpmSolver(g.device, s, { count, P: new Float32Array(P), mat: new Float32Array(mat), matTo: new Float32Array(matTo) }, alloc);
  await sv.advance(steps);
  const w = gpuPointsWidth(count);
  const rows = gpuPointsRows(count, w);
  const mk = () => g.device.createTexture({ size: [w, rows], format: 'rgba32float', usage: GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST });
  const set = () => ({ width: w, pos: mk(), col: mk(), vel: mk() });
  const all = set();
  const liquid = set();
  const solids = set();
  sv.copyToTextures(all, { liquid, solids });
  const read = async (t: GPUTexture) => {
    const stage = g.device.createBuffer({ size: w * rows * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = g.device.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: t }, { buffer: stage, bytesPerRow: w * 16 }, [w, rows]);
    g.device.queue.submit([enc.finish()]);
    await stage.mapAsync(GPUMapMode.READ);
    const out = new Float32Array(stage.getMappedRange().slice(0));
    stage.unmap();
    stage.destroy();
    return out;
  };
  const r = { count, nSand, nLiq, all: await read(all.pos), allCol: await read(all.col), liq: await read(liquid.pos), liqCol: await read(liquid.col), sol: await read(solids.pos), solCol: await read(solids.col) };
  sv.dispose();
  return r;
}

const alive = (a: Float32Array, n: number) => Array.from({ length: n }, (_, i) => a[i * 4 + 3] > 0);

describe('split export (GPU)', () => {
  it('liquid only and everything else partition the points; the other kind has size 0 and alpha 0', { timeout: 120_000 }, async () => {
    const r = await sets(false, 4);
    const liq = alive(r.liq, r.count);
    const sol = alive(r.sol, r.count);
    const all = alive(r.all, r.count);
    for (let i = 0; i < r.count; i++) {
      expect(all[i]).toBe(true);
      expect(liq[i]).toBe(i >= r.nSand);
      expect(sol[i]).toBe(i < r.nSand);
      expect(r.liqCol[i * 4 + 3] > 0).toBe(liq[i]);
      expect(r.solCol[i * 4 + 3] > 0).toBe(sol[i]);
      // a kept point keeps its position and colour
      const src = liq[i] ? r.liq : r.sol;
      expect([src[i * 4], src[i * 4 + 1], src[i * 4 + 2]]).toEqual([r.all[i * 4], r.all[i * 4 + 1], r.all[i * 4 + 2]]);
      expect(r.allCol[i * 4 + 3]).toBeGreaterThan(0);
    }
  });

  it('a point that changes material during the run moves to the other output', { timeout: 120_000 }, async () => {
    const before = await sets(true, 1);
    expect(alive(before.liq, before.count).filter(Boolean).length).toBe(before.nLiq);
    const after = await sets(true, 40 * 16); // far past 0.1 s of simulated time
    expect(alive(after.liq, after.count).filter(Boolean).length).toBe(0);
    expect(alive(after.sol, after.count).filter(Boolean).length).toBe(after.count);
  });
});
