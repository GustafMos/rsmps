import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { testGpu } from '../../../testing';
import { clothSettings } from '../presets';
import type { ClothCollider, ClothFrame, ClothSettings } from '../types';
import type { Pacer } from '../../mpm/pace';
import { NeuralClothCpu } from './cpu';
import { neuralSetup } from './choose';
import { colliderPlanes, evaluateEnergy, type ColliderPlanes } from './energy';
import { ITERATION, NeuralClothGpu, neuralCompileMs, neuralPipeline } from './gpu';
import { buildNeuralModel, type NeuralModel } from './model';
import { NeuralNetwork, initialHistory } from './network';
import { PACKED_LAYOUT, PACKED_LENGTH, readNedoCheckpoint } from './pt';
import { setNedoWeightsService } from './weights-bridge';
import { KERNEL_SOURCES, weightConstants, type KernelName } from './wgsl';

const weights = readNedoCheckpoint(new Uint8Array(readFileSync('test-assets/nedo/2026-12-05.pt')));

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function settingsFor(over: Partial<ClothSettings> = {}): ClothSettings {
  const nx = 7, ny = 6;
  return { ...clothSettings({ width: 0.6, height: 0.5, fabric: 'cotton', quality: 'phone', fps: 60, pins: [0, nx - 1] }), nx, ny, airDrag: 0, airLift: 0, ...over };
}

/** A crumpled pose (folds, so bend and stretch are far from zero), rounded to float32 so the CPU and the card see the same numbers. */
function pose(m: NeuralModel, seed: number, amount: number): Float32Array {
  const r = rng(seed);
  const x = new Float32Array(m.count * 3);
  for (let v = 0; v < m.count; v++) {
    const i = v % m.nx, j = Math.floor(v / m.nx);
    x[v * 3] = Math.fround(m.rest[v * 3] + (r() - 0.5) * amount);
    x[v * 3 + 1] = Math.fround(m.rest[v * 3 + 1] + 0.7 + (r() - 0.5) * amount);
    x[v * 3 + 2] = Math.fround(0.05 * Math.sin(1.7 * i + 0.9 * j) + (r() - 0.5) * amount);
  }
  return x;
}

const COLLIDERS_PREV: ClothCollider[] = [
  { kind: 'sphere', center: [0.28, 1.0, 0.0], radius: 0.12 },
  { kind: 'capsule', a: [0.1, 0.9, -0.05], b: [0.45, 1.1, 0.05], radius: 0.04 },
  { kind: 'box', center: [0.2, 0.95, 0.02], half: [0.08, 0.1, 0.06], rot: [0.1, 0.2, 0.05, Math.sqrt(1 - 0.0525)] },
  { kind: 'plane', normal: [0, 1, 0], offset: 0.62 },
  { kind: 'sphere', center: [0.5, 1.1, 0.1], radius: 0.05 },
];
const COLLIDERS_NEXT: ClothCollider[] = [
  { kind: 'sphere', center: [0.285, 1.004, 0.001], radius: 0.121 },
  { kind: 'capsule', a: [0.1, 0.9, -0.05], b: [0.452, 1.1, 0.052], radius: 0.04 },
  { kind: 'box', center: [0.203, 0.953, 0.02], half: [0.08, 0.1, 0.06], rot: [0.1, 0.21, 0.05, Math.sqrt(1 - 0.0566)] },
  { kind: 'plane', normal: [0, 1, 0], offset: 0.625 },
  { kind: 'capsule', a: [0.5, 1.1, 0.1], b: [0.5, 1.2, 0.1], radius: 0.05 }, // kind changed: counts as not moving
];

const strip = (v4: Float32Array, n: number) => {
  const o = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) o[i * 3 + c] = v4[i * 4 + c];
  return o;
};
const peak = (a: ArrayLike<number>) => { let p = 0; for (let k = 0; k < a.length; k++) p = Math.max(p, Math.abs(a[k])); return p; };
const maxDiff = (a: ArrayLike<number>, b: ArrayLike<number>) => { let d = 0; for (let k = 0; k < a.length; k++) d = Math.max(d, Math.abs(a[k] - b[k])); return d; };
const same = (a: Float32Array, b: Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));

async function make(s: ClothSettings) {
  const gpu = await testGpu();
  const model = buildNeuralModel(s);
  const solver = await NeuralClothGpu.create(gpu, model, weights, s);
  return { gpu, model, solver };
}

/** The pin targets of the test: a little way from where the pose has them. */
function pinTargets(s: ClothSettings, x: Float32Array): Float32Array {
  const t = new Float32Array(s.pins.length * 3);
  s.pins.forEach((p, q) => { for (let c = 0; c < 3; c++) t[q * 3 + c] = Math.fround(x[p * 3 + c] + 0.003 * (c + 1)); });
  return t;
}

describe('NeuralClothGpu part 1 (lavapipe)', () => {
  it('B3: the vec4 kernels read tensors that start on a vec4, and the weight buffer holds whole vec4s', async () => {
    const need = ['input_encoder.0.weight', 'input_encoder.0.bias', 'input_encoder.2.weight', 'input_encoder.2.bias', 'blocks.0.norm1.weight', 'blocks.0.norm1.bias', 'blocks.0.projection.weight', 'blocks.0.projection.bias', 'blocks.0.norm2.weight', 'blocks.0.norm2.bias', 'blocks.0.mlp.0.weight', 'blocks.0.mlp.0.bias', 'blocks.0.mlp.2.weight', 'blocks.0.mlp.2.bias', 'output_norm.weight', 'output_norm.bias', 'direction_head.0.weight', 'direction_head.0.bias'];
    for (const name of need) expect(PACKED_LAYOUT.find((t) => t.name === name)!.offset % 4, name).toBe(0);
    for (const k of ['encode', 'block'] as const) expect(KERNEL_SOURCES[k]).toContain('array<vec4<f32>>');
    const gpu = await testGpu();
    const { s, start } = tiny();
    const solver = new NeuralClothGpu(gpu, s, weights, { iterations: 1, pace: false });
    await solver.reset(start);
    const w = await solver.readWeights();
    expect(w.length).toBe(PACKED_LENGTH);
    expect(w[PACKED_LENGTH - 1]).toBe(weights[PACKED_LENGTH - 1]); // the last numbers survive the padding
    solver.dispose();
  });

  it('compiles every kernel (cached per device), each within the storage buffer limit', async () => {
    const gpu = await testGpu();
    for (const k of Object.keys(KERNEL_SOURCES) as KernelName[]) {
      const a = neuralPipeline(gpu.device, k);
      expect(neuralPipeline(gpu.device, k)).toBe(a);
      await a;
      expect(NeuralClothGpu.storageBuffersOf(k)).toBeLessThanOrEqual(6);
      expect(KERNEL_SOURCES[k].length).toBeLessThan(12000);
    }
    console.log('kernel compile ms on lavapipe:', JSON.stringify(Object.fromEntries(Object.entries(neuralCompileMs).map(([k, v]) => [k, Math.round(v)]))));
  });

  it('uploads the packed weights and exports their offsets as WGSL constants', async () => {
    const { solver } = await make(settingsFor());
    const back = await solver.readWeights();
    expect(back.length).toBe(weights.length);
    expect(same(back, weights)).toBe(true);
    const c = weightConstants();
    for (const t of PACKED_LAYOUT) expect(c).toContain(`${t.offset}u;`);
    expect(c).toContain('const OFF_INPUT_ENCODER_0_WEIGHT: u32 = 0u;');
    solver.dispose();
  });

  it('collider planes (4 nearest, all four kinds, moving, a kind that changes) match energy.ts', async () => {
    const s = settingsFor();
    const { model, solver } = await make(s);
    const x = pose(model, 3, 0.05);
    solver.setState(x);
    solver.setPins(pinTargets(s, x));
    solver.setColliders(COLLIDERS_PREV, COLLIDERS_NEXT);
    await solver.prepare();
    const gpuPl = await solver.read('planes');
    const cpu = colliderPlanes(x, COLLIDERS_PREV, COLLIDERS_NEXT, 4);
    let worst = 0;
    for (let s4 = 0; s4 < model.count * 4; s4++) {
      for (let c = 0; c < 3; c++) {
        const o = s4 * 3 * 4;
        const pairs: [number, number][] = [[gpuPl[o + c], cpu.points[s4 * 3 + c]], [gpuPl[o + 4 + c], cpu.normals[s4 * 3 + c]], [gpuPl[o + 8 + c], cpu.motion[s4 * 3 + c]]];
        for (const [g, r] of pairs) worst = Math.max(worst, Math.abs(g - r) / Math.max(1, Math.abs(r)));
      }
    }
    expect(worst).toBeLessThan(1e-5);
    // the planes are not all empty: something is in reach of the cloth
    let live = 0;
    for (let s4 = 0; s4 < model.count * 4; s4++) if (cpu.points[s4 * 3 + 1] > -1e7) live++;
    expect(live).toBeGreaterThan(model.count);
    solver.dispose();
  });

  it('prepare: y, the adaptive start and the pins', async () => {
    const s = settingsFor();
    const { model, solver } = await make(s);
    const x = pose(model, 5, 0.04);
    const r = rng(9);
    const v = Float32Array.from({ length: model.count * 3 }, () => Math.fround((r() - 0.5) * 2));
    const pv = Float32Array.from({ length: model.count * 3 }, () => Math.fround((r() - 0.5) * 2));
    const targets = pinTargets(s, x);
    solver.setState(x, v, pv);
    solver.setPins(targets);
    solver.setColliders(null, null);
    await solver.prepare();
    const y = strip(await solver.read('y'), model.count), cand = strip(await solver.read('cand'), model.count);
    const dt = model.dt, damp = Math.exp(-model.damping * dt), gStep = Math.max(0, -model.gravity[1]) * dt * dt;
    const yRef = new Float64Array(model.count * 3), cRef = new Float64Array(model.count * 3);
    for (let i = 0; i < model.count; i++) {
      for (let c = 0; c < 3; c++) yRef[i * 3 + c] = x[i * 3 + c] + dt * damp * v[i * 3 + c];
      const dy = gStep > 0 ? Math.min(gStep, Math.max(0, (pv[i * 3 + 1] - v[i * 3 + 1]) * dt)) : 0;
      cRef[i * 3] = yRef[i * 3]; cRef[i * 3 + 1] = yRef[i * 3 + 1] - dy; cRef[i * 3 + 2] = yRef[i * 3 + 2];
    }
    s.pins.forEach((p, q) => { for (let c = 0; c < 3; c++) yRef[p * 3 + c] = cRef[p * 3 + c] = targets[q * 3 + c]; });
    expect(maxDiff(y, yRef)).toBeLessThan(1e-6);
    expect(maxDiff(cand, cRef)).toBeLessThan(1e-6);
    // velocity is untouched without air
    expect(maxDiff(strip(await solver.read('v'), model.count), v)).toBe(0);
    solver.dispose();
  });

  for (const [label, amount, seed, colliders] of [
    ['crumpled sheet, no colliders', 0.08, 11, false],
    ['nearly flat sheet, no colliders', 0.002, 12, false],
    ['crumpled sheet on four collider kinds (contact and friction)', 0.05, 13, true],
  ] as const) {
    it(`gradient: ${label} matches energy.ts (float32 mode) within 1e-5 of its peak`, async () => {
      const s = settingsFor();
      const { model, solver } = await make(s);
      const x = pose(model, seed, amount);
      const r = rng(seed + 100);
      const v = Float32Array.from({ length: model.count * 3 }, () => Math.fround((r() - 0.5) * 0.5));
      solver.setState(x, v, v);
      solver.setPins(pinTargets(s, x));
      if (colliders) solver.setColliders(COLLIDERS_PREV, COLLIDERS_NEXT); else solver.setColliders(null, null);
      await solver.prepare();
      await solver.grad();
      const n = model.count;
      const cand = strip(await solver.read('cand'), n), y = strip(await solver.read('y'), n);
      const pl = await solver.read('planes');
      const planes: ColliderPlanes = { k: 4, count: n, points: new Float64Array(n * 12), normals: new Float64Array(n * 12), motion: new Float64Array(n * 12) };
      for (let s4 = 0; s4 < n * 4; s4++) for (let c = 0; c < 3; c++) {
        planes.points[s4 * 3 + c] = pl[s4 * 12 + c];
        planes.normals[s4 * 3 + c] = pl[s4 * 12 + 4 + c];
        planes.motion[s4 * 3 + c] = pl[s4 * 12 + 8 + c];
      }
      const ref = evaluateEnergy(model, cand, { inertial: y, current: x, planes, f32: true });
      const g = strip(await solver.read('grad'), n);
      expect(peak(ref.gradient)).toBeGreaterThan(0);
      expect(maxDiff(g, ref.gradient) / peak(ref.gradient)).toBeLessThan(1e-5);
      // pinned rows are exactly zero
      for (const p of s.pins) for (let c = 0; c < 3; c++) expect(g[p * 3 + c]).toBe(0);
      if (colliders) expect(peak(ref.terms.bodyContact)).toBeGreaterThan(0);
      solver.dispose();
    });
  }

  it('finish: x = cand, v = (cand - x) / dt, v_prev = v', async () => {
    const s = settingsFor();
    const { model, solver } = await make(s);
    const n = model.count;
    const x = pose(model, 21, 0.03);
    const v = Float32Array.from({ length: n * 3 }, (_, k) => Math.fround(0.01 * (k % 7)));
    solver.setState(x, v);
    solver.setPins(pinTargets(s, x));
    solver.setColliders(null, null);
    await solver.prepare();
    const cand = strip(await solver.read('cand'), n);
    const vBefore = strip(await solver.read('v'), n);
    await solver.finish();
    expect(maxDiff(strip(await solver.read('x'), n), cand)).toBe(0);
    expect(maxDiff(strip(await solver.read('vPrev'), n), vBefore)).toBe(0);
    const vNew = strip(await solver.read('v'), n);
    let worst = 0;
    for (let k = 0; k < n * 3; k++) worst = Math.max(worst, Math.abs(vNew[k] - (cand[k] - x[k]) / model.dt));
    expect(worst).toBeLessThan(1e-3);
    solver.dispose();
  });

  it('wind: the air force on every triangle changes the velocity as the CPU law does (all triangles read the start-of-pass velocities)', async () => {
    const s = settingsFor({ airDrag: 1, airLift: 0.3 });
    const { model, solver } = await make(s);
    const n = model.count;
    const x = pose(model, 31, 0.06);
    const r = rng(77);
    const v = Float32Array.from({ length: n * 3 }, () => Math.fround((r() - 0.5) * 0.4));
    const wind = Float32Array.from({ length: n * 3 }, (_, k) => Math.fround(k % 3 === 0 ? 3 + 0.5 * r() : 0.3 * (r() - 0.5)));
    solver.setState(x, v, v);
    solver.setWind(wind);
    solver.setPins(pinTargets(s, x));
    solver.setColliders(null, null);
    await solver.prepare();
    const got = strip(await solver.read('v'), n);
    // reference: Jacobi version of NeuralClothCpu.aero in float64
    const ref = Float64Array.from(v);
    const dt = model.dt, cd = 0.5 * 1.2 * s.airDrag, cl = 0.5 * 1.2 * s.airLift;
    const w = (i: number) => 1 / Math.max(1e-9, model.mass[i]);
    for (let t = 0; t < model.faces.length; t += 3) {
      const [ia, ib, ic] = [model.faces[t], model.faces[t + 1], model.faces[t + 2]];
      const P = (i: number, c: number) => x[i * 3 + c];
      const e1 = [0, 1, 2].map((c) => P(ib, c) - P(ia, c)), e2 = [0, 1, 2].map((c) => P(ic, c) - P(ia, c));
      let nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const l2 = Math.hypot(nn[0], nn[1], nn[2]);
      if (l2 < 1e-14) continue;
      nn = nn.map((q) => q / l2);
      const area = l2 / 2;
      const rel = [0, 1, 2].map((c) => (v[ia * 3 + c] + v[ib * 3 + c] + v[ic * 3 + c] - wind[ia * 3 + c] - wind[ib * 3 + c] - wind[ic * 3 + c]) / 3);
      const vn = rel[0] * nn[0] + rel[1] * nn[1] + rel[2] * nn[2];
      const vt = Math.sqrt(Math.max(0, rel[0] ** 2 + rel[1] ** 2 + rel[2] ** 2 - vn * vn));
      let f = (-area * (cd * Math.abs(vn) + cl * vt) * vn) / 3;
      const dvn = (Math.abs(f) * dt * (w(ia) + w(ib) + w(ic))) / 3;
      if (dvn > 0.5 * Math.abs(vn)) f *= (0.5 * Math.abs(vn)) / dvn;
      for (const i of [ia, ib, ic]) for (let c = 0; c < 3; c++) ref[i * 3 + c] += f * nn[c] * dt * w(i);
    }
    const change = Float64Array.from(ref, (q, k) => q - v[k]);
    expect(peak(change)).toBeGreaterThan(1e-4);
    expect(maxDiff(got, ref) / peak(change)).toBeLessThan(1e-3);
    solver.dispose();
  });

  it('is repeatable: the same state gives the same bytes, and buffers go back to the pool on dispose', async () => {
    const s = settingsFor({ airDrag: 1, airLift: 0.3 });
    const { gpu, model, solver } = await make(s);
    const x = pose(model, 41, 0.05);
    const runs: Float32Array[][] = [];
    for (let k = 0; k < 2; k++) {
      solver.setState(x);
      solver.setWind(Float32Array.from({ length: model.count * 3 }, (_, i) => (i % 3 === 0 ? 2 : 0)));
      solver.setPins(pinTargets(s, x));
      solver.setColliders(COLLIDERS_PREV, COLLIDERS_NEXT);
      await solver.prepare();
      await solver.grad();
      await solver.finish();
      runs.push([await solver.read('grad'), await solver.read('x'), await solver.read('v'), await solver.read('planes')]);
    }
    for (let q = 0; q < 4; q++) expect(same(runs[0][q], runs[1][q])).toBe(true);
    const before = gpu.stats().scratchIdleBytes;
    solver.dispose();
    expect(gpu.stats().scratchIdleBytes).toBeGreaterThan(before);
    await expect(solver.read('x')).rejects.toThrow(/disposed/);
  });
});


// ---- brief 6: the network passes and the stepper ----

const graphOf = (m: NeuralModel) => ({ count: m.count, nbrStart: m.nbrStart, nbrIdx: m.nbrIdx, pinned: m.pinned });
const f64 = (a: Float32Array) => Float64Array.from(a);

/** A 8 x 8 sheet hung from its top corners (fps 60: 5 small steps of 1/300 s), the cheap size every GPU run test uses. */
function tiny(over: Partial<ClothSettings> = {}): { s: ClothSettings; start: Float32Array } {
  const nx = 8, ny = 8, size = 0.5;
  const s: ClothSettings = { ...clothSettings({ width: size, height: size, fabric: 'cotton', quality: 'phone', fps: 60, pins: [0, nx - 1] }), nx, ny, ...over };
  const start = new Float32Array(nx * ny * 3);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = (j * nx + i) * 3;
    start[k] = Math.fround((i / (nx - 1)) * size);
    start[k + 1] = Math.fround(1 - (j / (ny - 1)) * size);
  }
  return { s, start };
}

describe('NeuralClothGpu network passes (lavapipe)', () => {
  it('T5: three iterations (encode, block, pool, scale, apply) match the CPU network fed the same gradient, within 1e-5 m', async () => {
    const s = settingsFor();
    const { model, solver } = await make(s);
    const n = model.count;
    const x = pose(model, 51, 0.05);
    solver.setState(x);
    const targets = pinTargets(s, x);
    solver.setPins(targets);
    solver.setColliders(COLLIDERS_PREV, COLLIDERS_NEXT);
    await solver.prepare();
    const net = new NeuralNetwork(weights);
    let history = initialHistory(n);
    let worstCand = 0, worstLog = 0, worstDir = 0;
    for (let it = 0; it < 3; it++) {
      await solver.grad();
      const g = strip(await solver.read('grad'), n);
      const cand0 = strip(await solver.read('cand'), n);
      await solver.kernels(['reduce', 'encode', 'block', 'pool', 'scale', 'apply']);
      const r = net.step(g, history, graphOf(model));
      const prop = new Float64Array(n * 3);
      for (let k = 0; k < prop.length; k++) prop[k] = cand0[k] + r.update[k];
      s.pins.forEach((p, q) => { for (let c = 0; c < 3; c++) prop[p * 3 + c] = targets[q * 3 + c]; });
      r.history.lastUpdate = Float32Array.from(prop, (v, k) => v - cand0[k]);
      history = r.history;
      worstCand = Math.max(worstCand, maxDiff(strip(await solver.read('cand'), n), prop));
      const glob = await solver.read('globals');
      worstLog = Math.max(worstLog, maxDiff([glob[3], glob[4], glob[5]], r.history.logScale));
      // the direction before the scale: update / exp(logScale)
      const dir = strip(await solver.read('dir'), n);
      for (let v = 0; v < n; v++) for (let c = 0; c < 3; c++) worstDir = Math.max(worstDir, Math.abs(dir[v * 3 + c] * Math.exp(r.history.logScale[c]) - r.update[v * 3 + c]));
      // last_update / last_grad are what the CPU keeps
      expect(maxDiff(strip(await solver.read('lastGrad'), n), g)).toBe(0);
    }
    console.log(`T5 iterations: worst cand diff ${worstCand.toExponential(2)} m, log_scale ${worstLog.toExponential(2)}, update ${worstDir.toExponential(2)}`);
    expect(worstCand).toBeLessThan(1e-5);
    expect(worstLog).toBeLessThan(1e-4);
    solver.dispose();
  });

  it('every iteration kernel stays within the default WebGPU limits (<= 6 storage buffers, small modules)', () => {
    for (const k of ITERATION) {
      expect(NeuralClothGpu.storageBuffersOf(k)).toBeLessThanOrEqual(6);
      expect(KERNEL_SOURCES[k].length).toBeLessThan(12000);
    }
  });

  it('T5: one small step (prepare, 5 iterations, finish) matches the CPU reference within 1e-4 m', async () => {
    const { s, start } = tiny();
    const iterations = 5;
    const model = buildNeuralModel(s);
    const gpu = await testGpu();
    const solver = await NeuralClothGpu.create(gpu, model, weights, s, { iterations, pace: false });
    const pins = pinTargets(s, start);
    await solver.reset(start, pins);
    solver.setColliders(null, null);
    solver.setPins(pins);
    await solver.prepare();
    for (let it = 0; it < iterations; it++) await solver.iterate();
    await solver.finish();
    const cpu = new NeuralClothCpu(s, weights, { iterations });
    cpu.reset(start, pins);
    (cpu as unknown as { substep(a: number, b: number): void }).substep(1, 0);
    const d = maxDiff(strip(await solver.read('x'), model.count), cpu.pos);
    console.log(`T5 small step: worst position diff ${d.toExponential(2)} m (cloth moved ${maxDiff(cpu.pos, start).toExponential(2)} m)`);
    expect(maxDiff(cpu.pos, start)).toBeGreaterThan(1e-6);
    expect(d).toBeLessThan(1e-4);
    solver.dispose();
  });

  it('one frame of wind and a sphere: the GPU stepper agrees with the CPU stepper', async () => {
    const { s, start } = tiny({ airDrag: 1, airLift: 0.5 });
    const frame: ClothFrame = {
      wind: { velocity: [2, 0, 1], gust: 0.3, turbulence: 0.3 },
      colliders: [{ kind: 'sphere', center: [0.25, 0.6, 0.05], radius: 0.12 }],
    };
    const gpu = await testGpu();
    const solver = new NeuralClothGpu(gpu, s, weights, { iterations: 5, pace: false });
    await solver.reset(start);
    await solver.step(frame);
    const cpu = new NeuralClothCpu(s, weights, { iterations: 5 });
    cpu.reset(start);
    cpu.step(frame);
    const d = maxDiff(solver.pos, cpu.pos);
    console.log(`GPU vs CPU after one frame with wind and a sphere: ${d.toExponential(2)} m (moved ${maxDiff(cpu.pos, start).toExponential(2)} m)`);
    expect(maxDiff(cpu.pos, start)).toBeGreaterThan(1e-5);
    expect(d).toBeLessThan(5e-3); // five small steps of a stiffer cloth amplify f32 rounding (a small step alone agrees to 1e-4, T5)
    solver.dispose();
  });

  it('T6: 20 frames twice give identical bytes (wind, a moving sphere, moving pins), small steps counted', async () => {
    const { s, start } = tiny({ airDrag: 1, airLift: 0.5 });
    const gpu = await testGpu();
    const solver = new NeuralClothGpu(gpu, s, weights, { iterations: 5, pace: false });
    const frameAt = (f: number): ClothFrame => ({
      wind: { velocity: [1.5, 0, 0.5], gust: 0.4, turbulence: 0.4 },
      pins: [0.002 * f, 1, 0, 0.5 + 0.002 * f, 1, 0],
      colliders: [{ kind: 'sphere', center: [0.25, 0.55 + 0.003 * f, 0.06], radius: 0.1 }],
    });
    const runs: Float32Array[] = [];
    for (let rep = 0; rep < 2; rep++) {
      await solver.reset(start);
      const before = solver.smallSteps;
      for (let f = 0; f < 20; f++) await solver.step(frameAt(f));
      expect(solver.smallSteps - before).toBe(20 * solver.model.substeps);
      runs.push(solver.pos.slice());
    }
    expect(same(runs[0], runs[1])).toBe(true);
    for (const v of runs[0]) expect(Number.isFinite(v)).toBe(true);
    expect(maxDiff(runs[0], start)).toBeGreaterThan(1e-3);
    console.log(`T6: 20 frames x ${solver.model.substeps} small steps x 5 iterations on ${s.nx * s.ny} points, last frame ${Math.round(solver.lastFrameMs)} ms`);
    // a second instance on the same device gives the same bytes too
    const other = new NeuralClothGpu(gpu, s, weights, { iterations: 5, pace: false });
    await other.reset(start);
    for (let f = 0; f < 20; f++) await other.step(frameAt(f));
    expect(same(other.pos, runs[0])).toBe(true);
    other.dispose();
    solver.dispose();
  }, 240_000);

  it('paces between slices: the pacer is told each step and may make the next one wait', async () => {
    const { s, start } = tiny();
    const gpu = await testGpu();
    let spent = 0, slept = 0;
    const pacer: Pacer = { wait: () => 3, spent: () => { spent++; }, now: () => 0, sleep: async () => { slept++; } };
    const solver = new NeuralClothGpu(gpu, s, weights, { iterations: 2, pacer });
    await solver.reset(start);
    await solver.step({});
    expect(spent).toBe(solver.submits);
    expect(slept).toBe(solver.submits);
    expect(solver.submits).toBeGreaterThanOrEqual(solver.model.substeps);
    solver.dispose();
  });

  it('holds its last good frame and stops when the cloth blows up (not a number)', async () => {
    const { s, start } = tiny();
    const gpu = await testGpu();
    const solver = new NeuralClothGpu(gpu, s, weights, { iterations: 2, pace: false });
    await solver.reset(start);
    await solver.step({});
    const good = solver.pos.slice();
    // poison the state on the card: the next frame must be refused, not shown
    const priv = solver as unknown as { device: GPUDevice; buf: Map<string, GPUBuffer> };
    priv.device.queue.writeBuffer(priv.buf.get('x')!, 0, new Float32Array([Number.NaN, 0, 0, 0]));
    await solver.step({});
    expect(solver.unstable).toBe(true);
    expect(same(solver.pos, good)).toBe(true);
    solver.dispose();
  });

  it('neuralSetup picks the GPU stepper when there is a graphics device (and the CPU one without)', async () => {
    const { s, start } = tiny();
    const gpu = await testGpu();
    setNedoWeightsService({ ready: async () => true, load: async () => weights });
    try {
      const withGpu = await neuralSetup({ gpu }, s, 'phone');
      expect(withGpu.state).toBe('detailed');
      const stepper = withGpu.stepper!();
      expect(stepper).toBeInstanceOf(NeuralClothGpu);
      await stepper.reset(start);
      await stepper.step({});
      expect(maxDiff(stepper.pos, start)).toBeGreaterThan(1e-7);
      stepper.dispose?.();
      expect((await neuralSetup({}, s, 'phone')).state).toBe('no-gpu');
    } finally {
      setNedoWeightsService(null);
    }
  });

  it('dispose gives every buffer back, including the frame readback', async () => {
    const { s, start } = tiny();
    const gpu = await testGpu();
    const solver = new NeuralClothGpu(gpu, s, weights, { iterations: 1, pace: false });
    await solver.reset(start);
    await solver.step({});
    const before = gpu.stats().scratchIdleBytes;
    solver.dispose();
    expect(gpu.stats().scratchIdleBytes).toBeGreaterThan(before);
    await expect(solver.step({})).rejects.toThrow(/disposed/);
  });

  it('A2: any slicing gives the same bytes (1 kernel, 1 iteration, the whole step), and every slice is waited for', async () => {
    const { s, start } = tiny({ airDrag: 1, airLift: 0.5 });
    const gpu = await testGpu();
    const frame: ClothFrame = { wind: { velocity: [1.5, 0, 0.5], gust: 0.4, turbulence: 0.4 }, colliders: [{ kind: 'sphere', center: [0.25, 0.55, 0.06], radius: 0.1 }] };
    const out: Float32Array[] = [];
    const counts: number[] = [];
    for (const sliceKernels of [1, ITERATION.length, 100000]) {
      const solver = new NeuralClothGpu(gpu, s, weights, { iterations: 3, pace: false, sliceKernels });
      await solver.reset(start);
      for (let f = 0; f < 2; f++) await solver.step(frame);
      out.push(solver.pos.slice());
      counts.push(solver.submits);
      solver.dispose();
    }
    expect(same(out[0], out[1])).toBe(true);
    expect(same(out[0], out[2])).toBe(true);
    expect(counts[0]).toBeGreaterThan(counts[1]);
    expect(counts[1]).toBeGreaterThan(counts[2]);
    expect(maxDiff(out[0], start)).toBeGreaterThan(1e-5);
  }, 240_000);

  it('A2: the slice size adapts to the target (fake clock: no slice above the target after the first two) and stats are exposed', async () => {
    const { s, start } = tiny();
    const gpu = await testGpu();
    let solver!: NeuralClothGpu;
    const times: number[] = [];
    // every kernel pass costs 2 "ms"; the target is 12, so slices settle at 6 passes
    const clock = () => (solver ? solver.passes * 2 : 0);
    solver = new NeuralClothGpu(gpu, s, weights, { iterations: 5, pace: false, sliceMs: 12, clock });
    await solver.reset(start);
    let last = 0;
    const orig = (solver as unknown as { noteSlice(n: number, ms: number, p: number): void }).noteSlice.bind(solver);
    (solver as unknown as { noteSlice(n: number, ms: number, p: number): void }).noteSlice = (n, ms, p) => { times.push(ms); last = ms; orig(n, ms, p); };
    await solver.step({});
    await solver.step({});
    expect(times.length).toBeGreaterThan(4);
    for (const t of times.slice(2, -1)) expect(t).toBeLessThanOrEqual(12);
    expect(last).toBeGreaterThan(0);
    const st = solver.stats;
    expect(st.slices).toBe(solver.submits);
    expect(st.longestSliceMs).toBe(Math.max(...times));
    expect(st.msPerNetworkRun).toBeGreaterThan(0);
    solver.dispose();
  }, 240_000);

  it('A2: over() is honoured after every slice, mid small step, and the frame still finishes with the same bytes', async () => {
    const { s, start } = tiny();
    const gpu = await testGpu();
    const whole = new NeuralClothGpu(gpu, s, weights, { iterations: 3, pace: false });
    await whole.reset(start);
    await whole.step({});
    const split = new NeuralClothGpu(gpu, s, weights, { iterations: 3, pace: false, sliceKernels: 3 });
    await split.reset(start);
    let calls = 0, done = false;
    while (!done) {
      const before = split.submits;
      done = await split.stepSome({}, () => true);
      calls++;
      if (!done) expect(split.submits - before).toBe(1); // one slice per call, even mid small step
    }
    expect(calls).toBeGreaterThan(split.model.substeps);
    expect(same(split.pos, whole.pos)).toBe(true);
    whole.dispose();
    split.dispose();
  }, 240_000);
});
