import { describe, expect, it } from 'vitest';
import { computeBounds, computeNormals, DEFAULT_MATERIAL, type ParsedModel } from './gen-model';
import { buildPath } from './path';
import { attr, makePoints, MAX_SHAPE_POINTS, pictureStep, pointsBounds, pointsFromHeights, pointsFromModel, pointsFromPath, pointsFromPixels, pointsToModel, pointsToModelNote, pointsToPath, scatterOnModel, sphereOfPoints, withAttr } from './points';
import type { ModelValue } from '../types';

/** A unit tetrahedron-ish mesh with a known matrix. */
function tri(): ModelValue {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const indices = new Uint32Array([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]);
  const mesh: ParsedModel = {
    positions, normals: computeNormals(positions, indices), uvs: new Float32Array(8), colors: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]),
    indices, groups: [{ start: 0, count: 12, material: 0 }], materials: [{ ...DEFAULT_MATERIAL, baseColor: [1, 1, 1, 1] }],
    bounds: computeBounds(positions), vertexCount: 4, triangleCount: 4, hasUVs: false, hasColors: true, notes: [],
  };
  // scale 2, move (1, 2, 3)
  return { kind: 'model', parts: [{ mesh, matrix: [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 1, 2, 3, 1] }] };
}

describe('points helpers', () => {
  it('makePoints, attr, withAttr and bounds', () => {
    const p = makePoints(new Float32Array([0, 0, 0, 2, 4, 6]));
    expect(p.count).toBe(2);
    expect(attr(p, 'Cd')).toBeUndefined();
    const q = withAttr(p, 'age', 1, new Float32Array([1, 2]));
    expect(attr(q, 'age')!.data[1]).toBe(2);
    expect(p.attrs.age).toBeUndefined();
    expect(() => withAttr(p, 'age', 1, new Float32Array(3))).toThrow();
    expect(pointsBounds(p).center).toEqual([1, 2, 3]);
  });

  it('model -> points -> model keeps the positions (in scene space) and the colours', () => {
    const m = tri();
    const pts = pointsFromModel(m);
    expect(pts.count).toBe(4);
    expect(Array.from(pts.P.slice(3, 6))).toEqual([3, 2, 3]);
    expect(Array.from(pts.attrs.Cd.data.slice(0, 4))).toEqual([1, 0, 0, 1]);
    expect(pts.from).toMatchObject({ kind: 'model', ranges: [[0, 4]] });
    const moved = { ...pts, P: pts.P.map((v, i) => (i % 3 === 1 ? v + 10 : v)) };
    const back = pointsToModel(moved);
    expect(back.parts).toHaveLength(1);
    const part = back.parts[0];
    expect(part.matrix[12]).toBe(0);
    expect(Array.from(part.mesh.positions.slice(0, 3))).toEqual([1, 12, 3]);
    expect(part.mesh.indices).toBe(m.parts[0].mesh.indices);
    const unmoved = pointsToModel(pts).parts[0].mesh.positions;
    expect(Array.from(unmoved)).toEqual(Array.from(pts.P));
  });

  it('other points become small shapes, capped with a note', () => {
    const p = sphereOfPoints(50);
    const r = pointsToModelNote(p);
    expect(r.model.parts[0].mesh.vertexCount).toBe(300);
    expect(r.note).toBe('');
    const big = pointsToModelNote(makePoints(new Float32Array((MAX_SHAPE_POINTS + 5) * 3)));
    expect(big.model.parts[0].mesh.triangleCount).toBe(MAX_SHAPE_POINTS * 8);
    expect(big.note).toMatch(/20,000/);
  });

  it('path round trip keeps the samples', () => {
    const path = buildPath([[0, 0, 0], [2, 0, 0], [2, 0, 2], [0, 0, 2]], true, 'sharp', 64);
    const pts = pointsFromPath(path);
    expect(pts.count).toBe(64);
    const back = pointsToPath(pts);
    expect(back.closed).toBe(true);
    expect(back.pts).toHaveLength(64);
    for (let i = 0; i < 64; i++) for (let k = 0; k < 3; k++) expect(back.pts[i][k]).toBeCloseTo(path.pts[i][k], 4);
    expect(back.length).toBeCloseTo(path.length, 3);
    // uneven points are spaced evenly again
    const uneven = pointsToPath(makePoints(new Float32Array([0, 0, 0, 0.1, 0, 0, 3, 0, 0])));
    const d = uneven.pts.map((p, i) => (i ? Math.abs(p[0] - uneven.pts[i - 1][0]) : 0)).slice(1);
    expect(Math.max(...d) - Math.min(...d)).toBeLessThan(1e-4);
  });

  it('picture pixels become upright points with straight colours, skipping clear pixels', () => {
    const w = 8, h = 4;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) data.set([200, 100, 50, 255], i * 4);
    data.set([0, 0, 0, 0], 0); // one clear pixel
    const all = pointsFromPixels(data, w, h, 1);
    expect(all.count).toBe(31);
    expect(Array.from(all.attrs.Cd.data.slice(0, 4)).map((v) => Math.round(v * 255))).toEqual([200, 100, 50, 255]);
    const b = pointsBounds(all);
    expect(b.max[0] - b.min[0]).toBeCloseTo(4 - 4 / w, 5);
    expect(b.center[2]).toBe(0);
    expect(pointsFromPixels(data, w, h, 2).count).toBe(8);
    expect(pictureStep(4000, 3000)).toBe(7);
    expect(pictureStep(100, 100)).toBe(1);
  });

  it('a height map becomes a grid with faces facing up', () => {
    const size = 16;
    const heights = new Float32Array(size * size).fill(0.5);
    const g = pointsFromHeights({ heights, size });
    expect(g.count).toBe(256);
    expect(g.tris!.length).toBe(15 * 15 * 6);
    expect(g.attrs.N.data[1]).toBeCloseTo(1, 4);
    expect(g.P[1]).toBeCloseTo(-1.5 + 0.75, 5);
    const m = pointsToModel(g);
    expect(m.parts[0].mesh.triangleCount).toBe(450);
  });

  it('spreads points over the surface by area, seeded', () => {
    const m = tri();
    const a = scatterOnModel(m, 500, 3);
    const b = scatterOnModel(m, 500, 3);
    const c = scatterOnModel(m, 500, 4);
    expect(a.count).toBe(500);
    expect(Array.from(a.P)).toEqual(Array.from(b.P));
    expect(Array.from(a.P)).not.toEqual(Array.from(c.P));
    const bb = pointsBounds(a);
    for (let k = 0; k < 3; k++) {
      expect(bb.min[k]).toBeGreaterThanOrEqual([1, 2, 3][k] - 1e-4);
      expect(bb.max[k]).toBeLessThanOrEqual([3, 4, 5][k] + 1e-4);
    }
  });
});
