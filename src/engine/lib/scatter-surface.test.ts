import { describe, expect, it } from 'vitest';
import { primitiveMesh } from './primitive-mesh';
import { scatterOnSurface, scatterPoints, SCATTER_DEFAULTS, sprinkleThing, surfaceTriangles } from './scatter-surface';

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const torus = () => surfaceTriangles([{ mesh: primitiveMesh('torus')!, matrix: I }]);

describe('scatter on surface', () => {
  it('places the asked number of points, deterministically', () => {
    const s = torus();
    const a = scatterPoints(s, 300, { seed: 3, onlyOnTop: 0, minDist: 0 });
    const b = scatterPoints(s, 300, { seed: 3, onlyOnTop: 0, minDist: 0 });
    const c = scatterPoints(s, 300, { seed: 4, onlyOnTop: 0, minDist: 0 });
    expect(a.length).toBe(300);
    expect(b).toEqual(a);
    expect(c[0].p).not.toEqual(a[0].p);
  });
  it('Only on top = 1 keeps only upward normals', () => {
    const pts = scatterPoints(torus(), 200, { seed: 1, onlyOnTop: 1, minDist: 0 });
    expect(pts.length).toBeGreaterThan(50);
    for (const q of pts) expect(q.n[1]).toBeGreaterThan(0.96);
  });
  it('respects spacing', () => {
    const pts = scatterPoints(torus(), 200, { seed: 1, onlyOnTop: 0, minDist: 0.15 });
    expect(pts.length).toBeGreaterThan(20);
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      expect(Math.hypot(pts[i].p[0] - pts[j].p[0], pts[i].p[1] - pts[j].p[1], pts[i].p[2] - pts[j].p[2])).toBeGreaterThanOrEqual(0.15 - 1e-6);
    }
  });
  it('gives up gracefully when there is no room', () => {
    expect(scatterPoints(torus(), 500, { seed: 1, onlyOnTop: 0, minDist: 5 }).length).toBeLessThan(5);
  });
  it('builds one coloured model of sprinkles', () => {
    const r = scatterOnSurface(torus(), sprinkleThing(), null, { ...SCATTER_DEFAULTS, count: 100 });
    expect(r.placed).toBe(100);
    const m = r.model!;
    expect(m.triangleCount).toBe(100 * sprinkleThing().indices.length / 3);
    expect(m.hasColors).toBe(true);
    const distinct = new Set<string>();
    for (let v = 0; v < m.vertexCount; v += 20) distinct.add(`${m.colors[v * 4]},${m.colors[v * 4 + 1]},${m.colors[v * 4 + 2]}`);
    expect(distinct.size).toBeGreaterThan(2);
    expect(m.positions.every(Number.isFinite)).toBe(true);
  });
});
