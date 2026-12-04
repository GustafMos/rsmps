import { describe, expect, it } from 'vitest';
import { startMesh } from '../../engine/lib/mesh-edit';
import { modelerWorldMatrix, type ModelerParams } from '../../engine/nodes/generate/modeler-3d.node';
import type { CameraValue } from '../../engine/types';
import { lensOf, projectPoint } from './gizmoMath';
import { allIds, ccwSign, dragAlongDir, frontFaces, insidePolygon, invertAffine, mulPoint, pickElement, projectMesh, pruneIds, toggleId, visibleParts, worldDeltaToMesh } from './modelerPick';

const cam = (projection: CameraValue['projection'] = 'perspective'): CameraValue => ({ kind: 'camera', projection, fov: 30, orthoSize: 4, position: [0, 0, -6], target: [0, 0, 0], roll: 0, shift: [0, 0] });
const W = 800;
const H = 600;
const params = (o: Partial<ModelerParams> = {}) => ({ posX: 0, posY: 0, posZ: 0, rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0, objectScale: 1, pivotX: 0, pivotY: 0, pivotZ: 0, ...o }) as unknown as ModelerParams;
const setup = (p: Partial<ModelerParams> = {}, projection: CameraValue['projection'] = 'perspective') => {
  const mesh = startMesh('cube');
  const M = modelerWorldMatrix(params(p), 0);
  const lens = lensOf(cam(projection), W, H);
  const scr = projectMesh(mesh, M, lens, W, H);
  const front = frontFaces(mesh, scr, M, lens);
  return { mesh, M, lens, scr, front };
};

describe('projection', () => {
  it('puts the dots exactly where the camera maths puts the corners', () => {
    const { mesh, M, lens, scr } = setup({ rotY: 35, rotX: 25, objectScale: 1.1 });
    for (let i = 0; i < mesh.v.length / 3; i++) {
      const p = projectPoint(lens, mulPoint(M, [mesh.v[i * 3], mesh.v[i * 3 + 1], mesh.v[i * 3 + 2]]));
      expect(scr.x[i]).toBeCloseTo(p.x * W, 6);
      expect(scr.y[i]).toBeCloseTo(p.y * H, 6);
    }
  });
  it('inverts a turned and scaled matrix', () => {
    const M = modelerWorldMatrix(params({ rotX: 20, rotY: 70, rotZ: -10, objectScale: 2.5, posX: 1, posY: -2 }), 0);
    const inv = invertAffine(M)!;
    const p: [number, number, number] = [0.3, -0.7, 1.2];
    const back = mulPoint(inv, mulPoint(M, p));
    back.forEach((v, i) => expect(v).toBeCloseTo(p[i], 9));
  });
});

describe('front faces', () => {
  it('a cube seen straight on shows one face', () => {
    const { front } = setup();
    expect(front.filter(Boolean).length).toBe(1);
  });
  it('a turned cube shows three faces, in perspective and orthographic', () => {
    for (const proj of ['perspective', 'orthographic'] as const) {
      const { front } = setup({ rotX: 25, rotY: 35 }, proj);
      expect(front.filter(Boolean).length).toBe(3);
    }
  });
  it('the visible faces are the ones nearest the camera', () => {
    const { front, scr, mesh } = setup({ rotX: 25, rotY: 35 });
    const mean = (fi: number) => mesh.f[fi].reduce((s, i) => s + scr.depth[i], 0) / mesh.f[fi].length;
    const fronts = mesh.f.map((_, i) => i).filter((i) => front[i]);
    const backs = mesh.f.map((_, i) => i).filter((i) => !front[i]);
    expect(Math.max(...fronts.map(mean))).toBeLessThan(Math.min(...backs.map(mean)) + 1e-9);
  });
  it('points of back faces only are not visible', () => {
    const { mesh, front } = setup({ rotX: 25, rotY: 35 });
    const vis = visibleParts(mesh, front);
    expect(vis.verts.filter(Boolean).length).toBe(7);
    expect(vis.edges.length).toBe(9);
  });
});

describe('picking', () => {
  it('taps pick the front face under the finger and nothing on empty picture', () => {
    const { mesh, scr, front } = setup({ rotX: 25, rotY: 35 });
    const fi = mesh.f.findIndex((_, i) => front[i]);
    const f = mesh.f[fi];
    const cx = f.reduce((s, i) => s + scr.x[i], 0) / f.length;
    const cy = f.reduce((s, i) => s + scr.y[i], 0) / f.length;
    expect(pickElement(mesh, scr, front, 'face', cx, cy, 20)).toBe(fi);
    expect(pickElement(mesh, scr, front, 'face', 5, 5, 20)).toBeNull();
  });
  it('picks the nearest visible point within the tolerance and ignores hidden ones', () => {
    const { mesh, scr, front } = setup({ rotX: 25, rotY: 35 });
    const vis = visibleParts(mesh, front);
    const i = vis.verts.findIndex(Boolean);
    expect(pickElement(mesh, scr, front, 'point', scr.x[i] + 10, scr.y[i] - 8, 22)).toBe(i);
    expect(pickElement(mesh, scr, front, 'point', scr.x[i] + 60, scr.y[i], 22)).not.toBe(i);
    const hidden = vis.verts.findIndex((v) => !v);
    expect(pickElement(mesh, scr, front, 'point', scr.x[hidden], scr.y[hidden], 1)).not.toBe(hidden);
  });
  it('picks an edge near its middle', () => {
    const { mesh, scr, front } = setup({ rotX: 25, rotY: 35 });
    const e = visibleParts(mesh, front).edges[0];
    const mx = (scr.x[e.a] + scr.x[e.b]) / 2;
    const my = (scr.y[e.a] + scr.y[e.b]) / 2;
    expect(pickElement(mesh, scr, front, 'edge', mx + 4, my + 3, 22)).toBe(e.key);
  });
});

describe('selection helpers', () => {
  it('toggles, lists and prunes ids', () => {
    expect(toggleId([1, 2], 2)).toEqual([1]);
    expect(toggleId([1], 3)).toEqual([1, 3]);
    const m = startMesh('cube');
    expect(allIds(m, 'face').length).toBe(6);
    expect(allIds(m, 'point').length).toBe(8);
    expect(allIds(m, 'edge').length).toBe(12);
    expect(pruneIds(m, 'face', [0, 5, 9])).toEqual([0, 5]);
  });
  it('point in polygon', () => {
    expect(insidePolygon([0, 10, 10, 0], [0, 0, 10, 10], 5, 5)).toBe(true);
    expect(insidePolygon([0, 10, 10, 0], [0, 0, 10, 10], 15, 5)).toBe(false);
  });
});

describe('drag maths', () => {
  it('dragging along the world X axis measures the drag along its screen direction', () => {
    const { lens } = setup();
    const o: [number, number, number] = [0, 0, 0];
    // X is flipped or not depending on the camera, but equal and opposite drags give equal and opposite distances
    const a = dragAlongDir(lens, o, [1, 0, 0], 40, 0, W, H);
    const b = dragAlongDir(lens, o, [1, 0, 0], -40, 0, W, H);
    expect(a).toBeCloseTo(-b, 9);
    expect(Math.abs(a)).toBeGreaterThan(0.01);
    // a drag across the axis does nothing
    expect(dragAlongDir(lens, o, [1, 0, 0], 0, 40, W, H)).toBeCloseTo(0, 9);
  });
  it('moving the handle by the measured distance moves the point under the finger', () => {
    const { lens } = setup();
    const o: [number, number, number] = [0, 0, 0];
    const d = dragAlongDir(lens, o, [0, 1, 0], 0, -50, W, H);
    const p0 = projectPoint(lens, o);
    const p1 = projectPoint(lens, [0, d, 0]);
    expect((p0.y - p1.y) * H).toBeCloseTo(50, 0);
    expect(d).toBeGreaterThan(0); // up on screen is +Y
  });
  it('a normal pointing at the camera still gives a distance (drag up pushes)', () => {
    const { lens } = setup();
    const d = dragAlongDir(lens, [0, 0, 0], [0, 0, -1], 0, -60, W, H);
    expect(d).toBeGreaterThan(0);
  });
  it('turns a world movement into a mesh movement through the object scale', () => {
    const M = modelerWorldMatrix(params({ objectScale: 2, rotY: 90 }), 0);
    const inv = invertAffine(M)!;
    const d = worldDeltaToMesh(inv, [0, 0, 2]);
    expect(Math.hypot(...d)).toBeCloseTo(1, 9);
  });
  it('a counter-clockwise turn sign: positive angle goes counter-clockwise on screen', () => {
    const { lens } = setup();
    const s = ccwSign(lens, [0, 0, 0], [0, 0, -1]);
    expect(Math.abs(s)).toBe(1);
  });
});
