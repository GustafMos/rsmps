/**
 * A live run far behind the frame asked for catches up in pieces (one ask steps at most a work budget), and frame N has the same bytes
 * however it was reached.
 */
import { describe, expect, it } from 'vitest';
import { testGpu } from '../../testing';
import { seedBox } from './demo';
import { liveWork, LIVE_WORK_BUDGET } from './pace';
import { MpmRun } from './run';
import type { MpmParticles } from './solver';
import { MAT_SAND, defaultMpmSpec, resolveGrid, type MpmSpec } from './spec';

const spec = (): MpmSpec => ({ ...defaultMpmSpec(), domain: { mode: 'fixed', lo: [-0.6, 0, -0.6], hi: [0.6, 1.2, 0.6] }, detail: 0 });
function sand(s: MpmSpec): MpmParticles {
  const dx = resolveGrid(s, { min: [0, 0, 0], max: [1, 1, 1] }).dx;
  const P: number[] = [];
  const mat: number[] = [];
  seedBox(P, mat, [-0.2, 0.5, -0.2], [0.2, 0.8, 0.2], dx / 2, [MAT_SAND, 0, 0, 0]);
  return { count: P.length / 3, P: new Float32Array(P), mat: new Float32Array(mat) };
}

describe('MpmRun catching up in pieces', () => {
  it('reaches the frame over several asks, each within the work budget, with the bytes of a straight run', async () => {
    const g = await testGpu();
    const alloc = { create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b) };
    const s = spec();
    const straight = new MpmRun(g.device, s, sand(s), alloc);
    const pieces = new MpmRun(g.device, s, sand(s), alloc);
    await straight.frame(30);
    const want = (await straight.solver.read()).raw;

    // a budget of 4.5 frames: every ask steps 4 frames at most
    const budget = pieces.frameCost * 4.5;
    let substeps = 0;
    const real = pieces.solver.advance.bind(pieces.solver);
    pieces.solver.advance = (n: number) => {
      substeps += n;
      return real(n);
    };
    const per = pieces.solver.substepsPerFrame;
    const seen: number[] = [];
    let asks = 0;
    while (pieces.current < 30 && asks < 20) {
      substeps = 0;
      const reach = pieces.nextReach(30, budget);
      const got = await pieces.frame(30, budget);
      expect(got).toBe(reach); // the node pulls what the run needs up to nextReach: it must be right
      expect(substeps).toBeLessThanOrEqual(4 * per);
      seen.push(got);
      asks++;
    }
    expect(seen.length).toBeGreaterThanOrEqual(8); // 30 frames in pieces of 4 (the checkpoint at 24 cuts one piece short)
    expect(seen[0]).toBe(4);
    expect(seen[seen.length - 1]).toBe(30);
    expect(seen).toEqual([...seen].sort((a, b) => a - b)); // always a finished frame, always forward
    expect(Buffer.from((await pieces.solver.read()).raw).equals(Buffer.from(want))).toBe(true);
    straight.dispose();
    pieces.dispose();
  }, 180_000);

  it('at least one frame an ask, even when one frame costs more than the budget; no budget = all the way', async () => {
    const g = await testGpu();
    const alloc = { create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b) };
    const s = spec();
    const run = new MpmRun(g.device, s, sand(s), alloc);
    expect(await run.frame(5, 1)).toBe(1);
    expect(await run.frame(5, 1)).toBe(2);
    expect(await run.frame(5)).toBe(5);
    expect(run.nextReach(9)).toBe(9);
    // a jump back restarts from frame 0 (a reset costs nothing): the piece counts from there
    expect(run.nextReach(3, run.frameCost * 2)).toBe(2);
    run.dispose();
  }, 120_000);

  it('the live budget is about 120 ms: a phone sized frame is a few frames per ask, a light one many', () => {
    expect(liveWork.budget).toBe(LIVE_WORK_BUDGET);
    expect(LIVE_WORK_BUDGET).toBeLessThan(24_000_000 / 1.5); // well under the submit budget (a quarter of a second)
  });
});
