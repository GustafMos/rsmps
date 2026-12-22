/**
 * Detailed cloth timings (design section 6, replaced by measured numbers). Off unless BENCH_RUN=1:
 *   BENCH_RUN=1 VK_ICD_FILENAMES=/opt/lavapipe/lvp_icd.json npx vitest run src/engine/lib/cloth/neural/bench.test.ts --disable-console-intercept
 * Lavapipe is a software card: expect seconds per frame. A real card is several hundred times faster, so run it there for the table in docs/CLOTH.md.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { testGpu } from '../../../testing';
import { NEURAL_ITERATIONS } from './choose';
import { NeuralClothCpu } from './cpu';
import { NeuralClothGpu, neuralCompileMs } from './gpu';
import { buildNeuralModel } from './model';
import { QUALITY, clothSettings, type Quality } from '../presets';
import { readNedoCheckpoint } from './pt';

const weights = readNedoCheckpoint(new Uint8Array(readFileSync('test-assets/nedo/2026-12-05.pt')));
const on = process.env.BENCH_RUN === '1';

function sheet(quality: Quality) {
  const s = clothSettings({ width: 1, height: 1, fabric: 'cotton', quality, fps: 30, pins: [] });
  s.pins = [0, s.nx - 1];
  const start = new Float32Array(s.nx * s.ny * 3);
  for (let j = 0; j < s.ny; j++) for (let i = 0; i < s.nx; i++) {
    const k = (j * s.nx + i) * 3;
    start[k] = Math.fround((i / (s.nx - 1)) * s.width);
    start[k + 1] = Math.fround(1.2 - (j / (s.ny - 1)) * s.height);
  }
  return { s, start };
}

describe.skipIf(!on)('Detailed cloth bench', () => {
  for (const [quality, frames] of [['phone', 3], ['normal', 2], ['high', 1]] as const) {
    it(`${quality}: ms per frame on this card`, async () => {
      const { s, start } = sheet(quality);
      const gpu = await testGpu();
      const iterations = NEURAL_ITERATIONS[quality];
      const model = buildNeuralModel(s);
      const t0 = performance.now();
      const solver = await NeuralClothGpu.create(gpu, model, weights, s, { iterations, pace: false });
      const setup = performance.now() - t0;
      await solver.reset(start);
      const times: number[] = [];
      for (let f = 0; f < frames; f++) {
        await solver.step({});
        times.push(solver.lastFrameMs);
      }
      const runs = model.substeps * iterations;
      console.log(`BENCH ${quality}: ${s.nx}x${s.ny} = ${model.count} points, ${model.substeps} small steps x ${iterations} iterations = ${runs} network runs per frame; ` +
        `ms per frame ${times.map((t) => Math.round(t)).join(', ')}; setup ${Math.round(setup)} ms; compile ms ${JSON.stringify(Object.fromEntries(Object.entries(neuralCompileMs).map(([k, v]) => [k, Math.round(v)])))}; ` +
        `${((model.count * runs * 102_500) / 1e9).toFixed(1)} G multiply-adds per frame; longest slice ${Math.round(solver.stats.longestSliceMs)} ms, ${solver.stats.slices} slices, ${solver.stats.msPerNetworkRun.toFixed(1)} ms per network run`);
      for (const v of solver.pos) expect(Number.isFinite(v)).toBe(true);
      expect(QUALITY[quality]).toBeTruthy();
      solver.dispose();
    }, 1_800_000);
  }

  it('phone: GPU against the CPU reference after one frame', async () => {
    const { s, start } = sheet('phone');
    const gpu = await testGpu();
    const iterations = NEURAL_ITERATIONS.phone;
    const solver = new NeuralClothGpu(gpu, s, weights, { iterations, pace: false });
    await solver.reset(start);
    await solver.step({});
    const cpu = new NeuralClothCpu(s, weights, { iterations });
    cpu.reset(start);
    const t0 = performance.now();
    cpu.step({});
    const cpuMs = performance.now() - t0;
    let d = 0, moved = 0;
    for (let k = 0; k < cpu.pos.length; k++) { d = Math.max(d, Math.abs(solver.pos[k] - cpu.pos[k])); moved = Math.max(moved, Math.abs(cpu.pos[k] - start[k])); }
    console.log(`BENCH agreement phone: GPU vs CPU after one frame ${d.toExponential(2)} m (cloth moved ${moved.toExponential(2)} m); CPU ${Math.round(cpuMs)} ms, GPU ${Math.round(solver.lastFrameMs)} ms`);
    expect(d).toBeLessThan(5e-3);
    solver.dispose();
  }, 600_000);
});
