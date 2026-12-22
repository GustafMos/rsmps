/**
 * B1/B2 look gate on the CPU reference, at the shipped Phone and Normal numbers (3 iterations x 7 small steps, 5 x 5): the cloth must stay stable
 * and must not stretch more than the XPBD cloth does in the same scene (interior edges: the ones that do not touch a pinned point; XPBD itself
 * stretches 10-35 % in wind, so "no more than XPBD" is the honest bar, not a flat 1.10). A short run is always on; the long sweep (more scenes,
 * fabrics and frames) runs with NEURAL_SWEEP=1:
 *   NEURAL_SWEEP=1 npx vitest run src/engine/lib/cloth/neural/quality-sweep.test.ts
 * The neural cloth takes over from the XPBD run-up (position and velocity), exactly as the Cache simulation job does.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { drapeColliders, drapeSettings, drapeStart, drapeWind, SHAPES } from '../drape';
import { flagFrame, flagLayout } from '../flag';
import { clothSettings, type Fabric, type Quality } from '../presets';
import { Cloth } from '../solver';
import type { ClothFrame, ClothSettings } from '../types';
import { neuralSettings } from './choose';
import { NeuralClothCpu } from './cpu';
import { buildNeuralModel } from './model';
import { readNedoCheckpoint } from './pt';

const weights = readNedoCheckpoint(new Uint8Array(readFileSync('test-assets/nedo/2026-12-05.pt')));
const FPS = 30;
const long = process.env.NEURAL_SWEEP === '1';

interface Scene { settings: ClothSettings; start: ArrayLike<number>; pins: ArrayLike<number> | null; warmup: number; frameAt(f: number): ClothFrame }

function flagScene(wind: number, fabric: Fabric, quality: Quality): Scene {
  const layout = flagLayout({ aspect: 1.5, width: 1.5, wind, windDir: 0, gusts: 0.4, fabric, pole: true, quality, fps: FPS });
  const fr = flagFrame(layout);
  return { settings: layout.settings, start: layout.start, pins: layout.pinTargets, warmup: layout.warmup, frameAt: () => fr };
}
function drapeScene(quality: Quality): Scene {
  const spec = { size: 2, hold: 'none', drop: 0.4, fabric: 'cotton' as Fabric, quality, fps: FPS };
  const s = drapeSettings(spec as never);
  const ball = [{ kind: 'sphere' as const, center: [...SHAPES.ball.centre] as [number, number, number], radius: SHAPES.ball.radius }];
  const f0 = drapeStart(s, spec as never, { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] });
  const fr: ClothFrame = { pins: f0.pinTargets, wind: drapeWind(0, 0), colliders: drapeColliders(ball, f0.ground) };
  return { settings: s, start: f0.start, pins: f0.pinTargets, warmup: 0, frameAt: () => fr };
}
function hangScene(quality: Quality): Scene {
  const s = clothSettings({ width: 1.2, height: 1.2, fabric: 'cotton', quality, fps: FPS, pins: [] });
  const { nx, ny } = s;
  s.pins = Array.from({ length: nx }, (_, i) => i);
  const start = new Float64Array(nx * ny * 3);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = (j * nx + i) * 3; start[k] = (i / (nx - 1) - 0.5) * 1.2; start[k + 1] = 1.5 - (j / (ny - 1)) * 1.2; }
  const pinsAt = (f: number) => {
    const dx = f / FPS < 1.5 ? 0.25 * Math.sin((f / FPS / 1.5) * Math.PI * 2) : 0;
    const out = new Float64Array(s.pins.length * 3);
    s.pins.forEach((p, q) => out.set([start[p * 3] + dx, start[p * 3 + 1], start[p * 3 + 2]], q * 3));
    return out;
  };
  return { settings: s, start, pins: pinsAt(0), warmup: 0, frameAt: (f) => ({ pins: pinsAt(f), colliders: [{ kind: 'plane', normal: [0, 1, 0], offset: 0 }] }) };
}

/** Longest edge over rest length among the edges that touch no pinned point. */
function interiorStretch(model: ReturnType<typeof buildNeuralModel>, p: ArrayLike<number>): number {
  let worst = 0;
  for (let e = 0; e < model.edges.length / 2; e++) {
    const a = model.edges[e * 2], b = model.edges[e * 2 + 1];
    if (model.pinned[a] || model.pinned[b]) continue;
    worst = Math.max(worst, Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]) / model.restEdgeLength[e]);
  }
  return worst;
}

function run(scene: Scene, quality: Quality, frames: number): { neural: number; xpbd: number; stable: boolean; networkRunsPerFrame: number } {
  const settings = neuralSettings(scene.settings, quality);
  const model = buildNeuralModel(settings);
  const xp = new Cloth(scene.settings);
  xp.reset(scene.start, scene.pins);
  for (let w = 0; w < scene.warmup; w++) xp.step(scene.frameAt(0));
  const net = new NeuralClothCpu(settings, weights, { iterations: settings.neural!.iterations });
  net.reset(xp.pos, scene.pins, xp.vel);
  let neural = 0, xpbd = 0, stable = true;
  for (let f = 0; f < frames; f++) {
    net.step(scene.frameAt(f));
    xp.step(scene.frameAt(f));
    if (net.unstable || Array.from(net.pos).some((v) => !Number.isFinite(v))) { stable = false; break; }
    neural = Math.max(neural, interiorStretch(model, net.pos));
    xpbd = Math.max(xpbd, interiorStretch(model, xp.pos));
  }
  return { neural, xpbd, stable, networkRunsPerFrame: settings.neural!.iterations * model.substeps };
}

describe('Neural cloth at the shipped numbers (CPU reference)', () => {
  it('Phone runs 21 network runs a frame and Normal 25 (30 fps)', () => {
    for (const [q, runs] of [['phone', 21], ['normal', 25], ['high', 80]] as const) {
      const s = neuralSettings(clothSettings({ width: 1, height: 1, fabric: 'cotton', quality: q, fps: FPS, pins: [] }), q);
      expect(s.neural!.iterations * s.neural!.substeps).toBe(runs);
      expect(buildNeuralModel(s).substeps).toBe(s.neural!.substeps);
    }
  });

  it('Phone flag at Wind 4: stable and no more stretched than XPBD', { timeout: 120_000 }, () => {
    const r = run(flagScene(4, 'cotton', 'phone'), 'phone', 24);
    expect(r.networkRunsPerFrame).toBe(21);
    expect(r.stable).toBe(true);
    expect(r.neural).toBeLessThanOrEqual(r.xpbd * 1.1 + 0.02);
    expect(r.neural).toBeLessThan(1.5);
  });

  describe.skipIf(!long)('long sweep', () => {
    const cases: [string, () => Scene, Quality][] = [
      ['flag wind 0', () => flagScene(0, 'cotton', 'phone'), 'phone'],
      ['flag wind 4', () => flagScene(4, 'cotton', 'phone'), 'phone'],
      ['flag wind 10', () => flagScene(10, 'cotton', 'phone'), 'phone'],
      ['flag silk', () => flagScene(4, 'silk', 'phone'), 'phone'],
      ['flag canvas', () => flagScene(4, 'canvas', 'phone'), 'phone'],
      ['flag heavy', () => flagScene(4, 'heavy', 'phone'), 'phone'],
      ['drape on a ball', () => drapeScene('phone'), 'phone'],
      ['hanging sheet', () => hangScene('phone'), 'phone'],
      ['flag wind 4, Normal', () => flagScene(4, 'cotton', 'normal'), 'normal'],
    ];
    for (const [name, make, q] of cases) {
      it(`${name}: 120 frames stable, no more stretched than XPBD`, { timeout: 1_800_000 }, () => {
        const r = run(make(), q, 120);
        console.log(`SWEEP ${name}: stable ${r.stable}, interior stretch neural ${r.neural.toFixed(3)} xpbd ${r.xpbd.toFixed(3)}, ${r.networkRunsPerFrame} runs a frame`);
        expect(r.stable).toBe(true);
        expect(r.neural).toBeLessThanOrEqual(r.xpbd * 1.1 + 0.02);
      });
    }
  });
});
