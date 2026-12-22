import { describe, expect, it } from 'vitest';
import { edgeKey, faceNormal, startMesh, subdivideFaces, type EditMesh, type Sel } from './mesh-edit';
import { meshOp, type MeshOpArgs } from './mesh-tools';
import { checkMesh, isClosed, points, volume } from './mesh-tools.testing';

const none: Sel = { mode: 'face', ids: [] };
const run = (id: string, m: EditMesh, sel: Sel = none, args: MeshOpArgs = {}) => {
  const r = meshOp(id)!.run(m, sel, args);
  checkMesh(r.mesh);
  return r;
};
const cube = startMesh('cube');
const top = cube.f.findIndex((_, i) => faceNormal(cube, i)[1] > 0.99);
const openBox: EditMesh = { v: cube.v, f: cube.f.filter((_, i) => i !== top) };

describe('merge and weld', () => {
  it('two neighbouring corners become one in their middle', () => {
    const r = run('merge', cube, { mode: 'point', ids: [0, 1] });
    expect(isClosed(r.mesh)).toBe(true);
    expect([r.mesh.v.length / 3, r.mesh.f.length]).toEqual([7, 6]);
    expect(points(r.mesh)).toContain('0,-0.5,-0.5');
    expect(r.sel.ids.length).toBe(1);
    expect(points(run('merge', cube, { mode: 'point', ids: [0, 1] }, { at: 'last' }).mesh)).toContain('0.5,-0.5,-0.5');
    expect(points(run('merge', cube, { mode: 'point', ids: [1, 0] }, { at: 'first' }).mesh)).toContain('0.5,-0.5,-0.5');
  });
  it('a whole face merged to its middle makes a pyramid', () => {
    const r = run('merge', cube, { mode: 'face', ids: [top] });
    expect([r.mesh.v.length / 3, r.mesh.f.length]).toEqual([5, 5]);
    expect(volume(r.mesh)).toBeCloseTo(1 / 3);
    expect(() => run('merge', cube, { mode: 'point', ids: [0] })).toThrow(/two or more/);
  });
  it('weld joins two cubes that share a side and removes the wall between them', () => {
    const two: EditMesh = { v: [...cube.v, ...cube.v.map((x, i) => (i % 3 === 0 ? x + 1.001 : x))], f: [...cube.f, ...cube.f.map((f) => f.map((i) => i + 8))] };
    const r = run('weld', two, none, { distance: 0.01 });
    expect(isClosed(r.mesh)).toBe(true);
    expect([r.mesh.v.length / 3, r.mesh.f.length]).toEqual([12, 10]);
    expect(r.note).toBe('4 points joined');
    expect(run('weld', cube).note).toBe('No points were that close');
  });
});

describe('fill, flip, triangulate, dissolve', () => {
  const rim = cube.f[top].map((a, i) => edgeKey(a, cube.f[top][(i + 1) % 4]));
  it('fill closes the open box again', () => {
    const r = run('fill', openBox, { mode: 'edge', ids: rim });
    expect(isClosed(r.mesh)).toBe(true);
    expect(volume(r.mesh)).toBeCloseTo(1);
    expect(r.sel.ids).toEqual([5]);
    expect(() => run('fill', openBox, { mode: 'edge', ids: rim.slice(0, 2) })).toThrow(/whole open border/);
    expect(() => run('fill', cube, { mode: 'edge', ids: rim })).toThrow(/whole open border/);
  });
  it('flip turns the shape inside out', () => {
    expect(volume(run('flip', cube).mesh)).toBeCloseTo(-1);
  });
  it('triangulate makes twelve triangles of a cube', () => {
    const r = run('triangulate', cube);
    expect(r.mesh.f.length).toBe(12);
    expect(volume(r.mesh)).toBeCloseTo(1);
  });
  it('dissolve joins the four pieces of a cut face back', () => {
    const cut = subdivideFaces(cube, [top]);
    const inner = cut.mesh.f[top][2];
    const spokes = [...new Set(cut.faces.flatMap((fi) => cut.mesh.f[fi].map((a, i) => [a, cut.mesh.f[fi][(i + 1) % 4]]).filter((e) => e.includes(inner)).map(([a, b]) => edgeKey(a, b))))];
    const r = run('dissolve', cut.mesh, { mode: 'edge', ids: spokes.slice(0, 3) });
    expect(r.mesh.f.length).toBe(6);
    expect(isClosed(r.mesh)).toBe(true);
    expect(() => run('dissolve', cube, { mode: 'edge', ids: [edgeKey(0, 1)] })).toThrow(/flat together/);
  });
});
