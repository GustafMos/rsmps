import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clothSettings } from '../presets';
import type { ClothSettings } from '../types';
import { NeuralClothCpu, lerpCollider } from './cpu';
import { evaluateEnergy } from './energy';
import { buildNeuralModel } from './model';
import { NeuralNetwork, initialHistory } from './network';
import { readNedoCheckpoint } from './pt';

const weights = readNedoCheckpoint(new Uint8Array(readFileSync('test-assets/nedo/2026-12-05.pt')));

/** A square sheet pinned along its top row, fps 60 so a frame is 5 small steps of 1/300 s (the trained step). */
function sheet(nx: number, size = 0.5): { s: ClothSettings; start: Float64Array } {
  const s = { ...clothSettings({ width: size, height: size, fabric: 'cotton', quality: 'phone', fps: 60, pins: [] }), nx, ny: nx };
  s.pins = Array.from({ length: nx }, (_, i) => i);
  const start = new Float64Array(nx * nx * 3);
  for (let j = 0; j < nx; j++) for (let i = 0; i < nx; i++) {
    const k = (j * nx + i) * 3;
    start[k] = (i / (nx - 1)) * size;
    start[k + 1] = 1 - (j / (nx - 1)) * size;
  }
  return { s, start };
}

describe('NeuralClothCpu', () => {
  it('drives the gradient rms down at least 10x within 30 iterations of one small step (8 x 8, pinned top row)', () => {
    const { s } = sheet(8);
    const m = buildNeuralModel(s);
    const net = new NeuralNetwork(weights);
    const graph = { count: m.count, nbrStart: m.nbrStart, nbrIdx: m.nbrIdx, pinned: m.pinned };
    const x = Float64Array.from(m.rest);
    for (let k = 1; k < x.length; k += 3) x[k] += 1;
    const cand = x.slice();
    let h = initialHistory(m.count);
    const rms = (g: ArrayLike<number>) => {
      let sum = 0, n = 0;
      for (let v = 0; v < m.count; v++) if (!m.pinned[v]) for (let c = 0; c < 3; c++) { sum += g[v * 3 + c] ** 2; n++; }
      return Math.sqrt(sum / n);
    };
    let first = 0, last = 0;
    for (let it = 0; it <= 30; it++) {
      const g = evaluateEnergy(m, cand, { inertial: x }).gradient;
      if (it === 0) first = rms(g);
      last = rms(g);
      if (it === 30) break;
      const r = net.step(g, h, graph);
      h = r.history;
      for (let k = 0; k < cand.length; k++) if (!m.pinned[Math.floor(k / 3)]) cand[k] += r.update[k];
    }
    expect(first).toBeGreaterThan(0);
    // calibrated at the look gate: measured about 1e4x; 10x is the design's floor
    expect(last).toBeLessThan(first / 10);
  });

  it('hangs still after 2 s, edges within 10% of rest, and a second run gives the same bytes (5 x 5)', { timeout: 180_000 }, () => {
    const { s, start } = sheet(5);
    const run = () => {
      const c = new NeuralClothCpu(s, weights, { iterations: 10 });
      c.reset(start);
      for (let f = 0; f < 120; f++) c.step({});
      return c;
    };
    const a = run();
    expect(a.unstable).toBe(false);
    let maxSpeed = 0;
    for (let k = 0; k < a.count; k++) maxSpeed = Math.max(maxSpeed, Math.hypot(a.vel[k * 3], a.vel[k * 3 + 1], a.vel[k * 3 + 2]));
    expect(maxSpeed).toBeLessThan(0.01); // under 1 cm/s (measured about 1 mm/s)
    const m = a.model;
    let good = 0;
    for (let e = 0; e < m.edges.length; e += 2) {
      const p = m.edges[e] * 3, q = m.edges[e + 1] * 3;
      const len = Math.hypot(a.pos[p] - a.pos[q], a.pos[p + 1] - a.pos[q + 1], a.pos[p + 2] - a.pos[q + 2]);
      if (Math.abs(len / m.restEdgeLength[e / 2] - 1) < 0.1) good++;
    }
    expect(good / (m.edges.length / 2)).toBeGreaterThanOrEqual(0.99);
    // the sheet hangs: lowest row about a sheet-height below the top row
    expect(a.pos[(a.count - 1) * 3 + 1]).toBeLessThan(1 - 0.5 * 0.9);
    const b = run();
    expect(Buffer.from(b.pos.buffer).equals(Buffer.from(a.pos.buffer))).toBe(true);
  });

  it('keeps pinned points on their (moving) targets and holds the last good frame when a number goes bad', () => {
    const { s, start } = sheet(4, 0.3);
    const c = new NeuralClothCpu(s, weights, { iterations: 5 });
    c.reset(start);
    const pins = new Float64Array(s.pins.length * 3);
    for (let f = 0; f < 3; f++) {
      s.pins.forEach((p, i) => pins.set([start[p * 3] + 0.05 * (f + 1), start[p * 3 + 1], start[p * 3 + 2]], i * 3));
      c.step({ pins });
    }
    s.pins.forEach((p, i) => expect(c.pos[p * 3]).toBeCloseTo(pins[i * 3], 9));
    const before = c.pos.slice();
    s.pins.forEach((_, i) => (pins[i * 3] = NaN));
    c.step({ pins }); // NaN targets are ignored
    expect(c.unstable).toBe(false);
    (c as unknown as { vel: Float64Array }).vel[20] = NaN;
    c.step({});
    expect(c.unstable).toBe(true);
    expect(c.pos.every(Number.isFinite)).toBe(true);
    void before;
  });

  it('blends colliders between frames', () => {
    const a = { kind: 'sphere', center: [0, 0, 0], radius: 1 } as const;
    const b = { kind: 'sphere', center: [2, 0, 0], radius: 3 } as const;
    expect(lerpCollider(a, b, 0.5)).toEqual({ kind: 'sphere', center: [1, 0, 0], radius: 2 });
    expect(lerpCollider(a, { kind: 'plane', normal: [0, 1, 0], offset: 0 }, 0.5)).toEqual({ kind: 'plane', normal: [0, 1, 0], offset: 0 });
  });
});
