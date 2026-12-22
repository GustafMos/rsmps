import { describe, expect, it } from 'vitest';
import { edgeKey, edgesOf, startMesh, subdivideFaces, type EditMesh } from './mesh-edit';
import { meshOp } from './mesh-tools';
import { checkMesh, isClosed, points, volume } from './mesh-tools.testing';

const bevel = (m: EditMesh, ids: string[], width: number, segments = 1) => meshOp('bevel')!.run(m, { mode: 'edge', ids }, { width, segments });
const allEdges = (m: EditMesh) => edgesOf(m).map(([a, b]) => edgeKey(a, b));
const sizes = (m: EditMesh) => m.f.map((f) => f.length).sort();
const sound = (m: EditMesh) => {
  checkMesh(m);
  expect(isClosed(m)).toBe(true);
  expect(volume(m)).toBeGreaterThan(0);
};

describe('bevel', () => {
  const cube = startMesh('cube');
  // the edge along x at the top front: y = 0.5, z = 0.5
  const one = allEdges(cube).find((k) => k.split('-').every((i) => cube.v[+i * 3 + 1] > 0 && cube.v[+i * 3 + 2] > 0))!;

  it('one cube edge: a flat cut taking exactly a right triangle prism off', () => {
    const r = bevel(cube, [one], 0.2);
    sound(r.mesh);
    expect([r.mesh.v.length / 3, r.mesh.f.length]).toEqual([10, 7]);
    expect(sizes(r.mesh)).toEqual([4, 4, 4, 4, 4, 5, 5]);
    expect(volume(r.mesh)).toBeCloseTo(1 - 0.02);
    for (const p of ['0.5,0.3,0.5', '0.5,0.5,0.3', '-0.5,0.3,0.5', '-0.5,0.5,0.3']) expect(points(r.mesh)).toContain(p);
    expect(r.sel.ids.length).toBe(1);
  });
  it('one cube edge with 4 segments: points on a circle of the width', () => {
    const r = bevel(cube, [one], 0.2, 4);
    sound(r.mesh);
    expect(r.mesh.f.length).toBe(10);
    const curve = r.mesh.v.length / 3;
    expect(curve).toBe(16);
    for (let i = 0; i < curve; i++) {
      const [x, y, z] = [r.mesh.v[i * 3], r.mesh.v[i * 3 + 1], r.mesh.v[i * 3 + 2]];
      if (Math.abs(x) > 0.49 && y > 0.29 && z > 0.29) expect(Math.hypot(y - 0.3, z - 0.3)).toBeCloseTo(0.2);
    }
    expect(volume(r.mesh)).toBeCloseTo(1 - 0.04 * (1 - 4 * 0.5 * Math.sin(Math.PI / 8)), 4);
  });
  it('all 12 cube edges: 6 faces, 12 strips and 8 triangle corners', () => {
    const r = bevel(cube, allEdges(cube), 0.1);
    sound(r.mesh);
    expect([r.mesh.v.length / 3, r.mesh.f.length]).toEqual([24, 26]);
    expect(r.mesh.f.filter((f) => f.length === 3).length).toBe(8);
    expect(points(r.mesh)).toContain('0.5,0.4,0.4');
  });
  it('all edges rounded: the corners are parts of a ball', () => {
    const r = bevel(cube, allEdges(cube), 0.1, 3);
    sound(r.mesh);
    for (let i = 0; i < r.mesh.v.length / 3; i++) {
      // every point is exactly 0.1 from the inner cube of side 0.8
      const d = [0, 1, 2].map((k) => Math.max(0, Math.abs(r.mesh.v[i * 3 + k]) - 0.4));
      expect(Math.hypot(...d)).toBeCloseTo(0.1, 6);
    }
  });
  it('the edges of one face, and two edges that turn a corner', () => {
    const top = cube.f.findIndex((f) => f.every((i) => cube.v[i * 3 + 1] > 0));
    for (const segments of [1, 2, 5]) sound(meshOp('bevel')!.run(cube, { mode: 'face', ids: [top] }, { width: 0.15, segments }).mesh);
    const two = cube.f[top].slice(0, 2).map((a, i) => edgeKey(a, cube.f[top][i + 1]));
    for (const segments of [1, 3]) sound(bevel(cube, two, 0.15, segments).mesh);
  });
  it('works round points with four edges, cylinders and spheres', () => {
    const cut = subdivideFaces(cube, [0, 1, 2, 3, 4, 5]).faces;
    const fine = subdivideFaces(cube, cut.slice(0, 0).concat([0, 1, 2, 3, 4, 5])).mesh;
    for (const k of allEdges(fine).slice(0, 8)) sound(bevel(fine, [k], 0.05, 2).mesh);
    sound(bevel(fine, allEdges(fine), 0.05, 2).mesh);
    const cyl = startMesh('cylinder');
    sound(bevel(cyl, cyl.f[12].map((a, i) => edgeKey(a, cyl.f[12][(i + 1) % 12])), 0.08, 3).mesh);
    const sphere = startMesh('sphere');
    sound(bevel(sphere, [allEdges(sphere)[0]], 0.03).mesh);
    sound(bevel(sphere, allEdges(sphere), 0.01).mesh);
  });
  it('says so when it is too wide or the edge is open', () => {
    expect(() => bevel(cube, allEdges(cube), 0.5)).toThrow(/smaller Width/);
    const plane = startMesh('plane');
    expect(() => bevel(plane, ['0-1'], 0.1)).toThrow(/both sides/);
  });
  it('an inner edge of an open sheet is bevelled', () => {
    const plane = startMesh('plane');
    const r = bevel(plane, ['1-4'], 0.1);
    checkMesh(r.mesh);
    expect(r.mesh.f.length).toBe(6); // 4 faces, the strip and a small triangle where it stops in the middle
  });
});
