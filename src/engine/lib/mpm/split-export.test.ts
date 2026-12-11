/** The Liquid only / Everything else outputs: the kind of each point comes from the live material state (it can change during the run). */
import { describe, expect, it } from 'vitest';
import { testGpu } from '../../testing';
import { seedBox } from './demo';
import { gpuPointsRows, gpuPointsWidth } from '../points-gpu';
import type { NodeGpu, ProcessView } from '../../types';
import { PackedPlayer } from '../points-sim/solver';
import { showCachedSplit } from './cache';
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

  it('playing from the cache gives the same liquid / everything else as the live run, also after a material changed', { timeout: 240_000 }, async () => {
    const g = await testGpu();
    const alloc = { create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b) };
    const s = spec();
    const dx = resolveGrid(s, { min: [0, 0, 0], max: [1, 1, 1] }).dx;
    const P: number[] = [];
    const mat: number[] = [];
    const matTo: number[] = [];
    const nSand = seedBox(P, mat, [-0.4, 0.1, -0.2], [-0.1, 0.4, 0.2], dx / 2, [MAT_SAND, 0.2, 0.1, 0], 1);
    const nLiq = seedBox(P, mat, [0.1, 0.1, -0.2], [0.4, 0.4, 0.2], dx / 2, [MAT_LIQUID, 0.5, 0.2, 0], 2);
    for (let i = 0; i < nSand; i++) matTo.push(-1, 0, 0, 0);
    for (let i = 0; i < nLiq; i++) matTo.push(MAT_SAND, CHANGE_AGE, 0.1, 0); // the liquid turns into sand after 0.1 s
    const count = nSand + nLiq;
    const sv = new MpmSolver(g.device, s, { count, P: new Float32Array(P), mat: new Float32Array(mat), matTo: new Float32Array(matTo) }, alloc);
    const w = gpuPointsWidth(count);
    const rows = gpuPointsRows(count, w);
    const mk = () => g.device.createTexture({ size: [w, rows], format: 'rgba32float', usage: GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST });
    const set = () => ({ width: w, pos: mk(), col: mk(), vel: null as unknown as GPUTexture });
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
    // store two frames (one before the change, one well after) exactly as the cache job does
    const frames: Array<{ packed: Uint32Array; mats: Uint32Array; live: { liq: Float32Array; sol: Float32Array; liqCol: Float32Array; solCol: Float32Array } }> = [];
    for (const steps of [1, 40 * 16]) {
      await sv.advance(steps - sv.step);
      const liquid = set();
      const solids = set();
      sv.copyToTextures(set(), { liquid, solids });
      frames.push({ packed: await sv.readPacked(), mats: await sv.readMaterials(), live: { liq: await read(liquid.pos), sol: await read(solids.pos), liqCol: await read(liquid.col), solCol: await read(solids.col) } });
    }
    expect(frames[1].mats).not.toEqual(frames[0].mats); // the material really differs between the frames
    const cap = sv.cap;
    const mw = Math.ceil(cap / 4);
    const all = new Uint32Array(frames.length * mw);
    frames.forEach((f, i) => all.set(f.mats, i * mw));
    const gpu = { device: g.device, createBuffer: (d: GPUBufferDescriptor, c?: string) => g.createBuffer(d, c ?? 'test'), destroyBuffer: (b: GPUBuffer) => g.destroyBuffer(b) } as unknown as NodeGpu;
    const ps = { result: { createdAt: 1, items: { m0: { id: 'm0' } } }, array: async () => all } as unknown as ProcessView;
    const meta = { sig: 'x', frames: 2, perChunk: 2, chunks: 1, cap, mats: true };
    const player = new PackedPlayer(g.device, count, alloc);
    expect(player.cap).toBe(cap);
    for (let f = 0; f < frames.length; f++) {
      const stored = set();
      const liquid = set();
      const solids = set();
      player.show(frames[f].packed, 0, stored);
      expect(await showCachedSplit(gpu, ps, player, f, meta, { liquid, solids })).toBe(true);
      const cl = await read(liquid.pos);
      const cs = await read(solids.pos);
      const lc = await read(liquid.col);
      const sc = await read(solids.col);
      const L = frames[f].live;
      expect(alive(cl, count)).toEqual(alive(L.liq, count));
      expect(alive(cs, count)).toEqual(alive(L.sol, count));
      expect(Array.from({ length: count }, (_, i) => lc[i * 4 + 3] > 0)).toEqual(alive(L.liq, count));
      expect(Array.from({ length: count }, (_, i) => sc[i * 4 + 3] > 0)).toEqual(alive(L.sol, count));
      for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) {
        const a = alive(L.liq, count)[i] ? [cl, L.liq] : [cs, L.sol];
        expect(Math.abs(a[0][i * 4 + c] - a[1][i * 4 + c])).toBeLessThan(0.01); // half float precision
      }
      // frame 0 has the liquid, frame 1 (after the change) has none
      expect(alive(cl, count).filter(Boolean).length).toBe(f === 0 ? nLiq : 0);
    }
    // a cache made before material bytes were stored: nothing to show, no error
    expect(await showCachedSplit(gpu, ps, player, 0, { ...meta, mats: undefined }, { liquid: set(), solids: set() })).toBe(false);
    player.dispose();
    sv.dispose();
  });
});
