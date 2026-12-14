import { beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { testGpu } from '../../testing';
import type { Gpu } from '../../gpu/gpu';
import { LiquidGpuRun } from './gpu-sim';
import type { LiquidSpec } from './sim';

const SPEC: LiquidSpec = { count: 1500, start: 'pour', volume: 2.4, pour: [0, 0], height: 2, container: 'box', boxW: 2, boxD: 2, floor: -1, gravity: 9.81, viscosity: 0.02, cohesion: 0.1, fps: 30, device: 'gpu' };
// Computed with the one-frame-per-readback code before the change (frame -> sha1 of the positions).
const REFERENCE: Record<number, string> = { 10: '0331ebec4a32', 20: '4de961d532d3', 30: '2575b343d866', 40: '3e7b6161c3c9', 50: 'd4f24561a30e', 60: 'da912028c73d', 70: '6804e835ff7c' };
const sha = (p: Float32Array) => createHash('sha1').update(Buffer.from(p.buffer, p.byteOffset, p.byteLength)).digest('hex').slice(0, 12);

let gpu: Gpu;
beforeAll(async () => {
  gpu = await testGpu();
});

describe('liquid readback', () => {
  it('final (no look-ahead) frames are identical to the stored reference', async () => {
    const run = new LiquidGpuRun(SPEC, gpu);
    for (let f = 1; f <= 70; f++) {
      const p = await run.get(f);
      if (REFERENCE[f]) expect(sha(p)).toBe(REFERENCE[f]);
    }
    run.dispose();
  }, 120_000);

  it('preview play frame by frame gives the same frames and waits for the card about once per batch, not once per frame', async () => {
    const run = new LiquidGpuRun(SPEC, gpu);
    for (let f = 1; f <= 70; f++) {
      const p = await run.get(f, undefined, { lookahead: true });
      if (REFERENCE[f]) expect(sha(p)).toBe(REFERENCE[f]);
      // a real player takes a moment per frame; let the background batch land
      await new Promise((r) => setTimeout(r, 15));
    }
    // before: 70 awaited batches of one frame (+ checkpoints). Now: well under a quarter of that.
    expect(run.awaitedReads).toBeLessThan(70 / 4);
    run.dispose();
  }, 120_000);

  it('a scrub back after look-ahead still gives the exact frames', async () => {
    const run = new LiquidGpuRun(SPEC, gpu);
    await run.get(45, undefined, { lookahead: true });
    expect(sha(await run.get(20, undefined, { lookahead: true }))).toBe(REFERENCE[20]);
    expect(sha(await run.get(50))).toBe(REFERENCE[50]);
    run.dispose();
  }, 120_000);
});
