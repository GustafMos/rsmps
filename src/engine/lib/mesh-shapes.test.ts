import { describe, expect, it } from 'vitest';
import { edgeKey, faceNormal, startMesh, transformVerts, type EditMesh, type Sel } from './mesh-edit';
import { meshOp, type MeshOpArgs } from './mesh-tools';
import { checkMesh, isClosed, points, volume } from './mesh-tools.testing';

const none: Sel = { mode: 'face', ids: [] };
const run = (id: string, m: EditMesh, sel: Sel = none, args: MeshOpArgs = {}) => {
  const r = meshOp(id)!.run(m, sel, args);
  checkMesh(r.mesh);
  return r;
};
const cube = startMesh('cube');
const moved = (m: EditMesh, x: number, y = 0, z = 0) => transformVerts(m, [...Array(m.v.length / 3).keys()], (p) => [p[0] + x, p[1] + y, p[2] + z]);
const both = (a: EditMesh, b: EditMesh): EditMesh => ({ v: [...a.v, ...b.v], f: [...a.f, ...b.f.map((f) => f.map((i) => i + a.v.length / 3))] });
const facing = (m: EditMesh, axis: number, sign: number) => m.f.findIndex((_, i) => faceNormal(m, i)[axis] * sign > 0.99);

describe('bridge', () => {
  it('joins two cubes through a tube', () => {
    const m = both(cube, moved(cube, 0, 2));
    const top = facing(cube, 1, 1);
    const bottom = facing(cube, 1, -1) + 6;
    const r = run('bridge', m, { mode: 'face', ids: [top, bottom] });
    expect(isClosed(r.mesh)).toBe(true);
    expect([r.mesh.v.length / 3, r.mesh.f.length, r.sel.ids.length]).toEqual([16, 14, 4]);
    expect(volume(r.mesh)).toBeCloseTo(3);
  });
  it('joins two open rings of edges', () => {
    const plane = startMesh('plane');
    const m = both(plane, moved(plane, 0, 1));
    const outline = (from: number) => [[0, 1], [1, 2], [2, 5], [5, 8], [7, 8], [6, 7], [3, 6], [0, 3]].map(([a, b]) => edgeKey(a + from, b + from));
    // the upper sheet faces the other way, so the two make a box
    const flipped = { v: m.v, f: m.f.map((f, i) => (i < 4 ? f.slice().reverse() : f)) };
    const r = run('bridge', flipped, { mode: 'edge', ids: [...outline(0), ...outline(9)] });
    expect(isClosed(r.mesh)).toBe(true);
    expect(volume(r.mesh)).toBeCloseTo(1);
  });
  it('says what is wrong', () => {
    expect(() => run('bridge', cube, { mode: 'face', ids: [0] })).toThrow(/two faces/);
    expect(() => run('bridge', cube, { mode: 'face', ids: [facing(cube, 1, 1), facing(cube, 1, -1)] })).toThrow(/already have walls/);
    expect(() => run('bridge', cube, { mode: 'face', ids: [0, 2] })).toThrow(/touch/);
  });
});

describe('mirror', () => {
  it('a centred cube is cut in half and copied back, with a seam in the middle', () => {
    const r = run('mirror', cube);
    expect(isClosed(r.mesh)).toBe(true);
    expect([r.mesh.v.length / 3, r.mesh.f.length]).toEqual([12, 10]);
    expect(volume(r.mesh)).toBeCloseTo(1);
  });
  it('a shape to one side gets a twin; one that touches the middle is welded', () => {
    const apart = run('mirror', moved(cube, 1), none, { cut: false });
    expect([apart.mesh.v.length / 3, apart.mesh.f.length]).toEqual([16, 12]);
    expect(volume(apart.mesh)).toBeCloseTo(2);
    const touching = run('mirror', moved(cube, 0, 0.5), none, { axis: 'y', cut: false });
    expect(isClosed(touching.mesh)).toBe(true);
    expect([touching.mesh.v.length / 3, touching.mesh.f.length]).toEqual([12, 10]);
    expect(volume(touching.mesh)).toBeCloseTo(2);
    expect(run('mirror', moved(cube, 0.25), none, {}).mesh.v.filter((_, i) => i % 3 === 0).sort()).toContain(-0.75);
  });
  it('says so when there is nothing to copy, or the copy would overlap', () => {
    expect(() => run('mirror', moved(cube, -2))).toThrow(/plus side/);
    expect(() => run('mirror', cube, none, { cut: false })).toThrow(/overlap/);
  });
});

describe('solidify', () => {
  it('a sheet becomes a slab of exactly that thickness', () => {
    const r = run('solidify', startMesh('plane'), none, { thickness: 0.1 });
    expect(isClosed(r.mesh)).toBe(true);
    expect(volume(r.mesh)).toBeCloseTo(0.1);
    expect(r.mesh.f.length).toBe(16);
    const up = run('solidify', startMesh('plane'), none, { thickness: -0.1 });
    expect(volume(up.mesh)).toBeCloseTo(0.1);
    expect(Math.max(...up.mesh.v.filter((_, i) => i % 3 === 1))).toBeCloseTo(0.1);
  });
  it('a closed cube gets an inner skin with even walls', () => {
    const r = run('solidify', cube, none, { thickness: 0.1 });
    expect(r.mesh.f.length).toBe(12);
    expect(points(r.mesh)).toContain('0.4,0.4,0.4');
    expect(volume(r.mesh)).toBeCloseTo(1 - 0.512);
    expect(() => run('solidify', cube, none, { thickness: 0.5 })).toThrow(/more than the shape/);
    expect(() => run('solidify', cube, none, { thickness: 0 })).toThrow(/zero/);
  });
});

describe('spin', () => {
  // a small flat square in the XY plane, one unit from the Y axis: x 0.75..1.25, y -0.25..0.25
  const square: EditMesh = { v: [0.75, -0.25, 0, 1.25, -0.25, 0, 1.25, 0.25, 0, 0.75, 0.25, 0], f: [[0, 1, 2, 3]] };
  it('a loose face spun all the way is a closed ring, facing out', () => {
    for (const f of [square.f, [square.f[0].slice().reverse()]]) {
      const r = run('spin', { v: square.v, f }, { mode: 'face', ids: [0] }, { steps: 4 });
      expect(isClosed(r.mesh)).toBe(true);
      expect([r.mesh.v.length / 3, r.mesh.f.length]).toEqual([16, 16]);
      // four straight stretches: the ring between two squares of "radius" 1.25 and 0.75, half a unit high
      expect(volume(r.mesh)).toBeCloseTo(2 * (1.25 ** 2 - 0.75 ** 2) * 0.5);
    }
  });
  it('part of the way it is capped at both ends', () => {
    const faces = run('spin', square, { mode: 'face', ids: [0] }, { angle: 90, steps: 3 });
    expect(isClosed(faces.mesh)).toBe(true);
    expect(faces.mesh.f.length).toBe(14);
    expect(volume(faces.mesh)).toBeGreaterThan(0);
  });
  it('outline edges turn a sheet into a vase; points on the axis stay single', () => {
    // a profile sheet: foot on the axis, a belly and a neck
    const v = [0, -0.5, 0, 0.3, -0.5, 0, 0.45, -0.1, 0, 0.15, 0.3, 0, 0.25, 0.5, 0, 0, 0.5, 0];
    const sheet: EditMesh = { v, f: [[0, 1, 2, 3, 4, 5]] };
    const profile = [edgeKey(0, 1), edgeKey(1, 2), edgeKey(2, 3), edgeKey(3, 4)];
    const r = run('spin', sheet, { mode: 'edge', ids: profile }, { steps: 12 });
    expect(r.mesh.v.length / 3).toBe(1 + 4 * 12);
    expect(r.mesh.f.length).toBe(48);
    expect(r.mesh.f.filter((f) => f.length === 3).length).toBe(12);
    // the belly faces out
    const belly = r.mesh.f.findIndex((f) => f.every((i) => r.mesh.v[i * 3 + 1] <= -0.09 && Math.hypot(r.mesh.v[i * 3], r.mesh.v[i * 3 + 2]) > 0.29));
    const n = faceNormal(r.mesh, belly);
    const c = r.mesh.f[belly].reduce((s, i) => [s[0] + r.mesh.v[i * 3], 0, s[2] + r.mesh.v[i * 3 + 2]], [0, 0, 0]);
    expect(n[0] * c[0] + n[2] * c[2]).toBeGreaterThan(0);
  });
  it('spins the outline of the start plane, moved off the axis', () => {
    const plane = moved(startMesh('plane'), 1);
    const r = run('spin', plane, { mode: 'point', ids: [0, 1, 2] }, { axis: 'x', angle: 180, steps: 4 });
    expect(r.mesh.f.length).toBeGreaterThan(0);
    expect(() => run('spin', plane, { mode: 'edge', ids: [edgeKey(1, 4)] })).toThrow(/one side only/);
    expect(() => run('spin', cube, { mode: 'edge', ids: [edgeKey(0, 1)] })).toThrow(/one side only/);
  });
});
