import { describe, expect, it } from 'vitest';
import { primitiveMesh } from './primitive-mesh';
import { scatterOnSurface, scatterPoints, SCATTER_DEFAULTS, sprinkleThing, surfaceTriangles, thingFromModel, thingsFromModel } from './scatter-surface';
import type { ModelValue } from '../types';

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
  const checksum = (m: { positions: Float32Array; normals: Float32Array; colors: Uint8Array; indices: Uint32Array }) => {
    let h = 0;
    for (const a of [m.positions, m.normals, m.colors, m.indices]) for (let i = 0; i < a.length; i++) h = (h * 31 + Math.round(a[i] * 1000)) | 0;
    return h;
  };
  it('one thing gives exactly the output it gave before multi wires (sprinkles, seed 5, spacing 0.3)', () => {
    const expected = { flat: -392087392, stand: 6018536, any: -542663872 };
    for (const lie of ['flat', 'stand', 'any'] as const) {
      const r = scatterOnSurface(torus(), sprinkleThing(), null, { ...SCATTER_DEFAULTS, count: 150, seed: 5, lie, spacing: 0.3 });
      expect(r.placed).toBe(150);
      expect(checksum(r.model!)).toBe(expected[lie]);
      // the same thing as a list of one wire gives the same result
      const r2 = scatterOnSurface(torus(), [[sprinkleThing()]], null, { ...SCATTER_DEFAULTS, count: 150, seed: 5, lie, spacing: 0.3 });
      expect(checksum(r2.model!)).toBe(expected[lie]);
    }
  });
  const part = (shape: 'cube' | 'sphere', y: number, variant?: number) => ({ mesh: primitiveMesh(shape)!, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, y, 0, 1], ...(variant === undefined ? {} : { variant }) });
  const model = (...parts: ReturnType<typeof part>[]) => ({ kind: 'model', parts }) as unknown as ModelValue;
  it('several wires: each copy picks one, deterministically', () => {
    const a = thingFromModel(model(part('cube', 0)))!;
    const b = thingFromModel(model(part('sphere', 0)))!;
    const run = (seed: number) => scatterOnSurface(torus(), [[a], [b]], null, { ...SCATTER_DEFAULTS, count: 200, seed });
    const r = run(2);
    expect(r.placed).toBe(200);
    const only = (t: typeof a) => t.indices.length / 3;
    const total = r.model!.triangleCount;
    // a mix of both: more than all-smaller and fewer than all-bigger
    const lo = 200 * Math.min(only(a), only(b)), hi = 200 * Math.max(only(a), only(b));
    expect(only(a)).not.toBe(only(b));
    expect(total).toBeGreaterThan(lo);
    expect(total).toBeLessThan(hi);
    expect(checksum(run(2).model!)).toBe(checksum(r.model!));
    expect(checksum(run(3).model!)).not.toBe(checksum(r.model!));
  });
  it('variants: each copy uses the parts of one variant; unnumbered parts are always included; base uses the variant bounds', () => {
    const m = model(part('cube', 0, 1), part('sphere', 5, 2), part('cube', 0));
    const things = thingsFromModel(m);
    expect(things).toHaveLength(2);
    const tri = (t: (typeof things)[0]) => t.indices.length / 3;
    const cubeTris = tri(thingFromModel(model(part('cube', 0)))!);
    const sphereTris = tri(thingFromModel(model(part('sphere', 0)))!);
    expect(tri(things[0])).toBe(2 * cubeTris);
    expect(tri(things[1])).toBe(sphereTris + cubeTris);
    // variant 2 is lifted 5 up: its own centre is used, so the copy is not shifted away from the surface
    const r = scatterOnSurface(torus(), [things], null, { ...SCATTER_DEFAULTS, count: 100, seed: 4 });
    expect(r.placed).toBe(100);
    const counts = new Set<number>();
    // every copy has exactly one variant's triangle count
    expect(r.model!.triangleCount).toBeGreaterThan(100 * Math.min(tri(things[0]), tri(things[1])) - 1);
    expect(r.model!.triangleCount).toBeLessThan(100 * Math.max(tri(things[0]), tri(things[1])) + 1);
    counts.add(r.model!.triangleCount);
    expect(r.model!.triangleCount).not.toBe(100 * tri(things[0]));
    expect(r.model!.triangleCount).not.toBe(100 * tri(things[1]));
    // all copies stay near the torus (nothing flung 5 units away)
    const surf = torus();
    for (let v = 0; v < r.model!.vertexCount; v++) expect(Math.abs(r.model!.positions[v * 3 + 1])).toBeLessThan(surf.max[1] + 1);
  });
});

describe('scatterPoints with a mask', () => {
  const tri = (): ReturnType<typeof surfaceTriangles> => ({
    pos: new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]), nrm: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), cum: new Float64Array([0.5]), total: 0.5, count: 1, min: [0, 0, 0], max: [1, 0, 1],
  });
  const o = { seed: 3, onlyOnTop: 0.5, minDist: 0.02 };
  it('a mask that is white everywhere places exactly the same points', () => {
    expect(scatterPoints(tri(), 100, { ...o, mask: () => 1 })).toEqual(scatterPoints(tri(), 100, o));
  });
  it('keeps to the white places, throwing more, and gives up when there are none', () => {
    const half = scatterPoints(tri(), 100, { seed: 1, onlyOnTop: 0, minDist: 0, mask: (_t, u) => (u < 0.1 ? 1 : 0) });
    expect(half).toHaveLength(100);
    expect(half.every((p) => p.p[0] < 0.1)).toBe(true);
    expect(scatterPoints(tri(), 100, { ...o, mask: () => 0 })).toEqual([]);
  });
});
