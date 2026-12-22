import { describe, expect, it } from 'vitest';
import { edgeKey, startMesh, subdivideFaces, type EditMesh, type Sel } from './mesh-edit';
import { meshOp } from './mesh-tools';
import { checkMesh, isClosed, points, volume } from './mesh-tools.testing';

const cube = startMesh('cube');
const cut = (m: EditMesh, key: string, cuts = 1, slide = 0) => meshOp('loop-cut')!.run(m, { mode: 'edge', ids: [key] }, { cuts, slide });
const run = (id: string, m: EditMesh, sel: Sel) => meshOp(id)!.run(m, sel, {}).sel;
// an edge along x (points 0 and 1 differ in x only)
const X = edgeKey(0, 1);

describe('loop cut', () => {
  it('goes once round a cube, through the middle', () => {
    const r = cut(cube, X);
    checkMesh(r.mesh);
    expect(isClosed(r.mesh)).toBe(true);
    expect([r.mesh.v.length / 3, r.mesh.f.length, r.sel.ids.length]).toEqual([12, 10, 4]);
    expect(points(r.mesh).filter((p) => p.startsWith('0,')).length).toBe(4);
    expect(volume(r.mesh)).toBeCloseTo(1);
  });
  it('several cuts, and slide moves them', () => {
    const three = cut(cube, X, 3);
    expect([three.mesh.f.length, three.sel.ids.length]).toEqual([18, 12]);
    for (const x of ['-0.25', '0', '0.25']) expect(points(three.mesh).filter((p) => p.startsWith(`${x},`)).length).toBe(4);
    const slid = cut(cube, X, 1, 0.5);
    checkMesh(slid.mesh);
    expect(points(slid.mesh).filter((p) => p.startsWith('0.25,')).length).toBe(4);
  });
  it('stops at faces that are not quads and leaves no cracks', () => {
    const cyl = startMesh('cylinder');
    const up = cut(cyl, edgeKey(0, 12)); // a side edge: once round the barrel
    checkMesh(up.mesh);
    expect([up.sel.ids.length, up.mesh.f.length]).toEqual([12, 26]);
    const across = cut(cyl, edgeKey(0, 1)); // a rim edge: ends at both caps
    checkMesh(across.mesh);
    expect(isClosed(across.mesh)).toBe(true);
    expect(across.mesh.f.filter((f) => f.length === 13).length).toBe(2);
    const sphere = startMesh('sphere');
    expect(() => cut(sphere, edgeKey(0, 1))).toThrow(/four-sided/); // between two triangles at the pole
    expect(() => cut({ v: [0, 0, 0, 1, 0, 0, 0, 1, 0], f: [[0, 1, 2]] }, '0-1')).toThrow(/four-sided/);
  });
});

describe('selecting', () => {
  const fine = subdivideFaces(cube, [0, 1, 2, 3, 4, 5]).mesh;
  it('a loop runs straight on where four edges meet; a ring is the rungs', () => {
    const cutOnce = cut(cube, X);
    const loop = run('select-loop', cutOnce.mesh, { mode: 'edge', ids: [cutOnce.sel.ids[0]] });
    expect(loop.ids.length).toBe(4); // the new points have four edges, so the loop goes round
    expect(run('select-loop', cube, { mode: 'edge', ids: [X] }).ids.length).toBe(1); // only three edges meet at a cube corner
    const ring = run('select-ring', cube, { mode: 'edge', ids: [X] });
    expect(ring.ids.length).toBe(4);
    const mid = fine.v.length / 3;
    expect(mid).toBe(26);
    const inner = cut(fine, edgeKey(fine.f[0][0], fine.f[0][1])); // a cut through a finer cube gives points with four edges
    expect(run('select-loop', inner.mesh, { mode: 'edge', ids: [inner.sel.ids[0]] }).ids.length).toBe(8);
  });
  it('a cylinder rim and an open border', () => {
    const cyl = startMesh('cylinder');
    expect(run('select-loop', cyl, { mode: 'edge', ids: [edgeKey(0, 1)] }).ids.length).toBe(12);
    const plane = startMesh('plane');
    expect(run('select-loop', plane, { mode: 'edge', ids: [edgeKey(0, 1)] }).ids.length).toBe(8);
  });
  it('grow and shrink', () => {
    expect(run('grow', cube, { mode: 'point', ids: [0] }).ids).toEqual([0, 1, 2, 4]);
    expect(run('grow', cube, { mode: 'face', ids: [0] }).ids.length).toBe(5);
    expect(run('shrink', cube, { mode: 'face', ids: [0, 1, 2, 3, 4] }).ids.length).toBe(1);
    expect(run('shrink', cube, { mode: 'point', ids: [0, 1, 2, 4] }).ids).toEqual([0]);
    expect(run('shrink', cube, { mode: 'edge', ids: [X] }).ids).toEqual([]);
  });
});
