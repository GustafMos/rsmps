import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clothSettings } from '../presets';
import { buildNeuralModel } from './model';
import { INITIAL_LOG_SCALE, MIN_LOG_SCALE, NeuralNetwork, WIDTH, erfPoly, initialHistory, nodeFeatures, type NeuralGraph } from './network';
import { readNedoCheckpoint } from './pt';

const weights = readNedoCheckpoint(new Uint8Array(readFileSync('test-assets/nedo/2026-12-05.pt')));
const net = new NeuralNetwork(weights);

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function setup(nx = 4, ny = 3, pins: number[] = [0, 1, 2, 3]) {
  const model = buildNeuralModel({ ...clothSettings({ width: 0.4, height: 0.3, fabric: 'cotton', quality: 'phone', fps: 30, pins }), nx, ny });
  const graph: NeuralGraph = { count: model.count, nbrStart: model.nbrStart, nbrIdx: model.nbrIdx, pinned: model.pinned };
  const r = rng(7);
  const grad = new Float64Array(model.count * 3);
  for (let v = 0; v < model.count; v++) if (!model.pinned[v]) for (let c = 0; c < 3; c++) grad[v * 3 + c] = (r() - 0.5) * 0.02;
  return { model, graph, grad };
}

describe('NeDO network (CPU)', () => {
  it('erf polynomial matches erf to 2e-7', () => {
    expect(erfPoly(0)).toBeCloseTo(0, 7);
    expect(Math.abs(erfPoly(0.5) - 0.5204998778)).toBeLessThan(2e-7);
    expect(Math.abs(erfPoly(-1.2) + 0.9103139782)).toBeLessThan(2e-7);
    expect(Math.abs(erfPoly(3) - 0.9999779095)).toBeLessThan(2e-7);
  });

  it('has the right shapes and finite numbers', () => {
    const { model, graph, grad } = setup();
    const h = initialHistory(model.count);
    expect(Array.from(h.logScale)).toEqual([0, 1, 2].map(() => Math.fround(INITIAL_LOG_SCALE)));
    const { features } = nodeFeatures(grad, h, model.pinned);
    expect(features.length).toBe(model.count * 9);
    const hidden = net.encode(features, graph);
    expect(hidden.length).toBe(model.count * WIDTH);
    expect(net.direction(hidden, model.count).length).toBe(model.count * 3);
    expect(net.controller(hidden, model.count).length).toBe(3);
    const r = net.step(grad, h, graph);
    expect(r.update.length).toBe(model.count * 3);
    expect(r.history.logScale.length).toBe(3);
    expect(r.update.every(Number.isFinite)).toBe(true);
    // the scale controller moves log_scale by -3..1 per iteration
    for (let a = 0; a < 3; a++) expect(Math.abs(r.history.logScale[a] - h.logScale[a])).toBeLessThanOrEqual(3.0001);
  });

  it('gives pinned vertices zero history features (4..9) and zero gradient features', () => {
    const { model, grad } = setup();
    const h = initialHistory(model.count);
    for (let k = 0; k < h.lastGradient.length; k++) { h.lastGradient[k] = 0.01 * (k % 5 + 1); h.lastUpdate[k] = 1e-4 * (k % 3 + 1); }
    for (let v = 0; v < 4; v++) for (let c = 0; c < 3; c++) grad[v * 3 + c] = 5; // a pinned row must be ignored whatever it holds
    const { features, raw } = nodeFeatures(grad, h, model.pinned);
    for (let v = 0; v < model.count; v++) {
      const f = Array.from(features.slice(v * 9, v * 9 + 9));
      if (model.pinned[v]) {
        expect(f.every((x) => x === 0)).toBe(true);
        expect(Array.from(raw.slice(v * 3, v * 3 + 3))).toEqual([0, 0, 0]);
      } else {
        expect(f.slice(3).some((x) => x !== 0)).toBe(true);
        expect(f.every((x) => Math.abs(x) <= 10)).toBe(true); // soft clip
      }
    }
  });

  it('never lets log_scale fall below -20', () => {
    const { model, graph, grad } = setup();
    const h = initialHistory(model.count);
    h.logScale.fill(MIN_LOG_SCALE);
    let cur = h;
    for (let i = 0; i < 6; i++) {
      const r = net.step(grad, cur, graph);
      for (let a = 0; a < 3; a++) expect(r.history.logScale[a]).toBeGreaterThanOrEqual(MIN_LOG_SCALE);
      cur = r.history;
      cur.logScale.fill(MIN_LOG_SCALE); // force the clamp every time even when the controller says "smaller"
    }
    h.logScale.fill(-19.9);
    const r = net.step(grad, h, graph);
    expect(Math.min(...r.history.logScale)).toBeGreaterThanOrEqual(MIN_LOG_SCALE);
  });

  it('permuting the vertices (with the graph) permutes the output', () => {
    const { model, graph, grad } = setup(4, 3, [0, 1]);
    const n = model.count;
    const r = rng(3);
    const perm = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [perm[i], perm[j]] = [perm[j], perm[i]];
    } // new vertex k is old vertex perm[k]
    const inv = new Array<number>(n);
    perm.forEach((o, k) => (inv[o] = k));
    const nbrStart = [0], nbrIdx: number[] = [];
    for (let k = 0; k < n; k++) {
      const o = perm[k];
      for (let a = model.nbrStart[o]; a < model.nbrStart[o + 1]; a++) nbrIdx.push(inv[model.nbrIdx[a]]);
      nbrStart.push(nbrIdx.length);
    }
    const g2: NeuralGraph = { count: n, nbrStart, nbrIdx, pinned: perm.map((o) => model.pinned[o]) };
    const grad2 = new Float64Array(n * 3);
    perm.forEach((o, k) => { for (let c = 0; c < 3; c++) grad2[k * 3 + c] = grad[o * 3 + c]; });
    const h = initialHistory(n), h2 = initialHistory(n);
    for (let k = 0; k < n * 3; k++) h.lastUpdate[k] = 1e-4 * Math.sin(k);
    perm.forEach((o, k) => { for (let c = 0; c < 3; c++) h2.lastUpdate[k * 3 + c] = h.lastUpdate[o * 3 + c]; });
    const a = net.step(grad, h, graph), b = net.step(grad2, h2, g2);
    let worst = 0, mag = 0;
    perm.forEach((o, k) => { for (let c = 0; c < 3; c++) { worst = Math.max(worst, Math.abs(a.update[o * 3 + c] - b.update[k * 3 + c])); mag = Math.max(mag, Math.abs(a.update[o * 3 + c])); } });
    expect(mag).toBeGreaterThan(0);
    expect(worst / mag).toBeLessThan(1e-4);
    for (let c = 0; c < 3; c++) expect(Math.abs(a.history.logScale[c] - b.history.logScale[c])).toBeLessThan(1e-4);
  });
});
