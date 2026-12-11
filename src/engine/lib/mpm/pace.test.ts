import { describe, expect, it } from 'vitest';
import { testGpu } from '../../testing';
import { seedBox } from './demo';
import { DutyPacer, livePacer, type Pacer } from './pace';
import { MpmRun } from './run';
import type { MpmParticles } from './solver';
import { MAT_SAND, defaultMpmSpec, resolveGrid, type MpmSpec } from './spec';

/** A pacer on a clock the test moves: work of `ms` costs `ms`, a wait of `ms` moves it on by `ms`. */
function fake(duty: number, burst = 100) {
  let t = 0;
  const p = new DutyPacer(duty, burst, () => t, async (ms) => void (t += ms));
  return { p, at: () => t, advance: (ms: number) => void (t += ms) };
}

describe('DutyPacer', () => {
  it('lets a short burst through without waiting (a scrub, one frame of catching up)', () => {
    const f = fake(0.7, 150);
    expect(f.p.wait()).toBe(0);
    f.p.spent(100);
    f.advance(100);
    expect(f.p.wait()).toBe(0);
  });

  it('spreads sustained work so the card is busy at most `duty` of the time', async () => {
    for (const duty of [0.5, 0.7]) {
      const f = fake(duty, 50);
      let busy = 0;
      for (let i = 0; i < 400; i++) {
        const w = f.p.wait();
        if (w > 0) await f.p.sleep(w);
        f.p.spent(20); // a piece of work that takes the card 20 ms
        f.advance(20);
        busy += 20;
      }
      expect(busy / f.at()).toBeLessThanOrEqual(duty + 0.02);
      expect(busy / f.at()).toBeGreaterThan(duty - 0.05); // and it does not idle more than it must
    }
  });

  it('is idle again after a rest: the credit comes back, up to the burst', () => {
    const f = fake(0.5, 100);
    f.p.spent(400);
    expect(f.p.wait()).toBeGreaterThan(0);
    f.advance(2000);
    expect(f.p.wait()).toBe(0);
  });

  it('one pacer per card', async () => {
    const g = await testGpu();
    expect(livePacer(g.device)).toBe(livePacer(g.device));
    expect(livePacer(g.device).duty).toBeLessThan(1);
  });
});

const spec = (): MpmSpec => ({ ...defaultMpmSpec(), domain: { mode: 'fixed', lo: [-0.6, 0, -0.6], hi: [0.6, 1.2, 0.6] }, detail: 0 });
function sand(s: MpmSpec): MpmParticles {
  const dx = resolveGrid(s, { min: [0, 0, 0], max: [1, 1, 1] }).dx;
  const P: number[] = [];
  const mat: number[] = [];
  seedBox(P, mat, [-0.2, 0.5, -0.2], [0.2, 0.8, 0.2], dx / 2, [MAT_SAND, 0, 0, 0]);
  return { count: P.length / 3, P: new Float32Array(P), mat: new Float32Array(mat) };
}

describe('MpmRun with a pacer and when it loops', () => {
  it('a paced run is asked to wait between pieces, and reaches the same bytes as an unpaced one', async () => {
    const g = await testGpu();
    const alloc = { create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b) };
    const s = spec();
    const a = new MpmRun(g.device, s, sand(s), alloc);
    const b = new MpmRun(g.device, s, sand(s), alloc);
    let waits = 0;
    let spent = 0;
    const pacer: Pacer = { wait: () => (waits++ % 2 ? 0 : 3), spent: (ms) => void (spent += ms >= 0 ? 1 : 0), now: () => performance.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
    b.pacer = pacer;
    await a.frame(9);
    await b.frame(9);
    expect(waits).toBeGreaterThanOrEqual(3); // 9 frames at 4 per piece
    expect(spent).toBe(waits);
    const ra = (await a.solver.read()).raw;
    const rb = (await b.solver.read()).raw;
    expect(Buffer.from(ra).equals(Buffer.from(rb))).toBe(true);
    a.dispose();
    b.dispose();
  }, 60_000);

  it('looping back never simulates from scratch: frame 0 is a reset, any other frame starts from the nearest checkpoint', async () => {
    const g = await testGpu();
    const alloc = { create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b) };
    const s = spec();
    const run = new MpmRun(g.device, s, sand(s), alloc);
    let substeps = 0;
    const real = run.solver.advance.bind(run.solver);
    run.solver.advance = (n: number) => {
      substeps += n;
      return real(n);
    };
    const per = run.solver.substepsPerFrame;
    await run.frame(30); // passes the checkpoint at frame 24
    expect(run.checkpointCount).toBeGreaterThan(0);
    const end = (await run.solver.read()).raw;
    substeps = 0;
    await run.frame(0); // the loop wrapped
    expect(substeps).toBe(0);
    expect(run.current).toBe(0);
    substeps = 0;
    await run.frame(26); // not from the start: from the checkpoint at 24
    expect(substeps).toBe(2 * per);
    await run.frame(30);
    expect(Buffer.from((await run.solver.read()).raw).equals(Buffer.from(end))).toBe(true); // same bytes however it was reached
    run.dispose();
  }, 120_000);
});
