// Dev script: the gate numbers (see metrics.mjs) per scene and setting, on the CPU reference. Not shipped, not run by CI.
//
//   npx tsx scripts/nedo/measure.mjs [--scenes hang,flag,limp,drape] [--fabric silk|cotton|canvas|heavy] [--quality phone|normal]
//        [--frames N] [--bend X] [--small N] [--iterations N] [--fast] [--weights file.pt]
//
// `--bend` is the multiple of NeDO's trained bend stiffness; `--small` small steps per frame; `--iterations` network runs per small step.
// Whatever is left out is the shipped number. `--fast` measures the Fast cloth instead. One JSON line per scene on stdout.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeScene, SCENES, startSolver, warmStart } from './scenes.mjs';
import { summarize } from './metrics.mjs';
import { Cloth } from '../../src/engine/lib/cloth/solver.ts';
import { neuralSettings } from '../../src/engine/lib/cloth/neural/choose.ts';
import { NeuralClothCpu } from '../../src/engine/lib/cloth/neural/cpu.ts';
import { buildNeuralModel, neuralMaterialFor } from '../../src/engine/lib/cloth/neural/model.ts';
import { readNedoCheckpoint } from '../../src/engine/lib/cloth/neural/pt.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const fast = args.includes('--fast');
const quality = opt('quality', 'phone');
const fabric = opt('fabric', 'cotton');
const weights = readNedoCheckpoint(new Uint8Array(readFileSync(resolve(opt('weights', join(root, 'test-assets/nedo/2026-12-05.pt'))))));

for (const name of opt('scenes', SCENES.join(',')).split(',')) {
  const sc = makeScene(name, fabric, quality);
  let nset = neuralSettings(sc.settings, quality);
  const small = Number(opt('small', nset.neural.substeps));
  const iterations = Number(opt('iterations', nset.neural.iterations));
  nset = { ...nset, neural: { ...nset.neural, substeps: small, iterations } };
  const bend = opt('bend', null);
  const material = neuralMaterialFor(nset.density, nset.friction, bend === null ? undefined : Number(bend));
  const model = buildNeuralModel(nset, material);
  const c = startSolver(fast ? new Cloth(sc.settings) : new NeuralClothCpu(nset, weights, { iterations, material }), sc, warmStart(sc), fast);
  const nFrames = Number(opt('frames', sc.frames));
  const frames = [];
  const t0 = performance.now();
  for (let f = 0; f < nFrames; f++) {
    c.step(sc.frameAt(f));
    frames.push(Float64Array.from(c.pos));
  }
  const ms = Math.round((performance.now() - t0) / nFrames);
  console.log(JSON.stringify({
    scene: name, fabric, quality, solver: fast ? 'fast' : 'detailed',
    ...(fast ? {} : { bend: bend === null ? 'shipped' : Number(bend), small, iterations }),
    frames: nFrames, msPerFrame: ms, unstable: c.unstable === true, ...summarize(model, frames),
  }));
}
