import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { pointsFromModel, pointsToModel } from '../../lib/points';
import { primitiveMesh } from '../../lib/primitive-mesh';
import { makeSurface, MAX_SURFACE_POINTS } from '../../lib/points-surface';
import type { ModelValue, PointsValue } from '../../types';

const pts = (P: number[], attrs: PointsValue['attrs'] = {}): PointsValue => ({ kind: 'points', count: P.length / 3, P: new Float32Array(P), attrs });
const CUBE = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1];
const grid = (w: number, h: number, z = (_x: number, _y: number) => 0): PointsValue => {
  const P: number[] = [];
  const Cd: number[] = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { P.push(i * 0.1, j * 0.1, z(i, j)); Cd.push(i / (w - 1), j / (h - 1), 0.5, 1); }
  return pts(P, { Cd: { size: 4, data: new Float32Array(Cd) } });
};
const ball: ModelValue = { kind: 'model', parts: [{ mesh: primitiveMesh('sphere')!, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] } }] };

describe('Surface from Points maths', () => {
  it('Wrap around: the corners of a cube make 12 triangles', () => {
    const r = makeSurface(pts(CUBE), { how: 'wrap', view: 'auto' });
    expect(r.triangles).toBe(12);
    expect(r.model.parts[0].mesh.triangleCount).toBe(12);
    expect(r.plane).toBeNull();
  });

  it('Flat sheet: the points of a picture-shaped grid become a sheet covering exactly the grid, seen from the front', () => {
    const r = makeSurface(grid(12, 8), { how: 'sheet', view: 'auto' });
    expect(r.plane).toBe('front');
    expect(r.triangles).toBe(2 * 11 * 7);
    const m = r.model.parts[0].mesh;
    // the normals face the camera (it sits at -z)
    for (let i = 0; i < m.vertexCount; i++) expect(m.normals[i * 3 + 2]).toBeLessThan(-0.99);
  });

  it('picks the flattest side by itself: points lying flat (small height) are seen from above', () => {
    const P: number[] = [];
    for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) P.push(i * 0.2, Math.sin(i + j) * 0.02, j * 0.2);
    const r = makeSurface(pts(P), { how: 'sheet', view: 'auto' });
    expect(r.plane).toBe('above');
    expect(r.triangles).toBe(2 * 25);
    expect(makeSurface(pts(P), { how: 'sheet', view: 'front' }).plane).toBe('front');
  });

  it('keeps the point colours as vertex colours, the point directions as normals, and the corner order', () => {
    const g = grid(5, 5);
    const r = makeSurface(g, { how: 'sheet', view: 'front' });
    const m = r.model.parts[0].mesh;
    expect(m.hasColors).toBe(true);
    expect(Array.from(m.colors.slice(4 * 4, 4 * 4 + 4))).toEqual([Math.round(255 * 4 / 4), 0, 128, 255]);
    expect(m.vertexCount).toBe(25);
    expect(Array.from(m.positions.slice(0, 6))).toEqual(Array.from(g.P.slice(0, 6)));
    const withN = pts(CUBE, { N: { size: 3, data: new Float32Array(24).map((_, i) => (i % 3 === 1 ? 1 : 0)) } });
    const n = makeSurface(withN, { how: 'wrap', view: 'auto' }).model.parts[0].mesh.normals;
    expect(Array.from(n.slice(0, 3))).toEqual([0, 1, 0]);
  });

  it('round trip: To Points corners of the surface gives the same points back, and points with faces turn back into the surface', () => {
    const back = pointsFromModel(makeSurface(pts(CUBE), { how: 'wrap', view: 'auto' }).model);
    expect(back.count).toBe(8);
    expect(Array.from(back.P)).toEqual(CUBE);
    const r = makeSurface(grid(4, 4), { how: 'sheet', view: 'front' });
    expect(r.points.tris!.length / 3).toBe(r.triangles);
    expect(r.points.from).toBeUndefined();
    const model = pointsToModel(r.points);
    expect(model.parts).toHaveLength(1);
    expect(model.parts[0].mesh.triangleCount).toBe(r.triangles);
    // a wrapped model's own corners (To Points corners of a ball) keep their count
    const corners = pointsFromModel(ball);
    expect(makeSurface(corners, { how: 'wrap', view: 'auto' }).model.parts[0].mesh.vertexCount).toBe(corners.count);
  });

  it('too few or flat points give an empty model; a huge cloud is thinned', () => {
    expect(makeSurface(pts([0, 0, 0, 1, 0, 0]), { how: 'sheet', view: 'auto' }).model.parts).toHaveLength(0);
    expect(makeSurface(grid(4, 4), { how: 'wrap', view: 'auto' }).model.parts).toHaveLength(0);
    const n = MAX_SURFACE_POINTS + 5000;
    const P: number[] = [];
    for (let i = 0; i < n; i++) P.push((i % 400) * 0.01, Math.floor(i / 400) * 0.01, 0);
    const r = makeSurface(pts(P), { how: 'sheet', view: 'auto' });
    expect(r.used).toBe(MAX_SURFACE_POINTS);
    expect(r.model.parts[0].mesh.vertexCount).toBe(MAX_SURFACE_POINTS);
    expect(r.points.tris!.reduce((m, v) => Math.max(m, v), 0)).toBeLessThan(n);
  });
});

describe('surface-from-points node', () => {
  it('gives a picture, the 3D model and the points with faces', async () => {
    const t = await harness();
    const out = (await t.run('surface-from-points', { how: 'sheet' }, { points: grid(10, 10) as never })) as Record<string, unknown>;
    expect(out.image).toBeTruthy();
    expect((out.model as ModelValue).parts[0].mesh.triangleCount).toBe(2 * 81);
    expect((out.points as PointsValue).tris!.length).toBe(2 * 81 * 3);
    const px = await t.pixels(out.image as never);
    let lit = 0;
    for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 0) lit++;
    expect(lit).toBeGreaterThan(200);
  });
});
