import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { testGpu } from '../../../testing';
import { clothSettings } from '../presets';
import type { ClothCollider, ClothSettings } from '../types';
import { colliderPlanes, evaluateEnergy, type ColliderPlanes } from './energy';
import { NeuralClothGpu, neuralCompileMs, neuralPipeline } from './gpu';
import { buildNeuralModel, type NeuralModel } from './model';
import { PACKED_LAYOUT, readNedoCheckpoint } from './pt';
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
  it('compiles the four kernels (cached per device), each within the 8 storage buffer limit', async () => {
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
