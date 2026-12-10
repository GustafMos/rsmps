import { describe, expect, it } from 'vitest';
import { primitiveMesh } from './primitive-mesh';
import { fillModelWithPoints } from './points-fill';
import { pointsFromModel } from './points';
import type { ParsedModel } from './gen-model';
import type { ModelValue } from '../types';

const model = (shape: string): ModelValue => ({ kind: 'model', parts: [{ mesh: primitiveMesh(shape) as ParsedModel, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }] });
const bounds = (P: Float32Array) => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], P[i]);
    hi[i % 3] = Math.max(hi[i % 3], P[i]);
  }
  return { lo, hi };
};

describe('fillModelWithPoints', () => {
  it('a cube is filled only inside, with about the count asked, the same every time for a seed', () => {
    const m = model('cube');
    const { lo, hi } = bounds(pointsFromModel(m).P);
    const a = fillModelWithPoints(m, 5000, 3);
    expect(a.count).toBeGreaterThan(5000 * 0.85);
    expect(a.count).toBeLessThan(5000 * 1.15);
    expect(a.tris).toBeUndefined();
    expect(a.attrs.Cd.size).toBe(4);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < 3; k++) {
      expect(a.P[i * 3 + k]).toBeGreaterThan(lo[k]);
      expect(a.P[i * 3 + k]).toBeLessThan(hi[k]);
    }
    const b = fillModelWithPoints(m, 5000, 3);
    expect(Array.from(b.P)).toEqual(Array.from(a.P));
    expect(Array.from(fillModelWithPoints(m, 5000, 4).P)).not.toEqual(Array.from(a.P));
  });

  it('a torus has no points in its hole, and 100k points from a many-triangle model are quick', () => {
    const m = model('torus');
    const { lo, hi } = bounds(pointsFromModel(m).P);
    const ext = [0, 1, 2].map((k) => hi[k] - lo[k]);
    const axis = ext.indexOf(Math.min(...ext));
    const [u, v] = [0, 1, 2].filter((k) => k !== axis);
    const t0 = performance.now();
    const f = fillModelWithPoints(m, 100_000, 1);
    const ms = performance.now() - t0;
    expect(f.count).toBeGreaterThan(85_000);
    expect(f.count).toBeLessThan(115_000);
    let minR = Infinity;
    for (let i = 0; i < f.count; i++) minR = Math.min(minR, Math.hypot(f.P[i * 3 + u] - (lo[u] + hi[u]) / 2, f.P[i * 3 + v] - (lo[v] + hi[v]) / 2));
    expect(minR).toBeGreaterThan((ext[u] / 2) * 0.3);
    expect(ms).toBeLessThan(1500);
  });
});
