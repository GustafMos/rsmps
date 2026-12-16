import { describe, expect, it } from 'vitest';
import { restSheet } from '../../engine/lib/warp3d';
import { sheetCamera } from '../../engine/lib/warp3d-gpu';
import { cagePairs, displaceCage, handleSize, lensFor, liveCamera, moveInDepth, moveInPlane, nudgeInPlane, placeCage, pointOf, unitsPerPixel } from './meshWarp3dMath';
import { projectPoint } from './gizmoMath';
import type { CameraValue } from '../../engine/types';

const cam = sheetCamera(4, 4 * 0.5625, 35) as CameraValue;
const lens = lensFor(cam, 1280, 720);
const cage = restSheet(4, 4, 0.5625);

describe('Mesh Warp 3D handle maths', () => {
  it('the rest sheet fills the frame under the built-in camera: corners land on the frame corners', () => {
    const q = placeCage(lens, cage);
    expect(q[0].x).toBeCloseTo(0, 2);
    expect(q[0].y).toBeCloseTo(0, 2);
    expect(q[15].x).toBeCloseTo(1, 2);
    expect(q[15].y).toBeCloseTo(1, 2);
    expect(q.every((p) => p.visible)).toBe(true);
  });
  it('joins row, column and layer neighbours', () => {
    expect(cagePairs({ cols: 3, rows: 2, layers: 1 })).toHaveLength(2 * 2 + 3);
    expect(cagePairs({ cols: 2, rows: 2, layers: 2 })).toHaveLength(8 + 4);
  });
  it('a drag in the plane keeps the depth and lands under the pointer', () => {
    const p0 = pointOf(cage, 5);
    const c = projectPoint(lens, p0);
    const to = moveInPlane(lens, p0, { x: c.x, y: c.y }, { x: c.x + 0.1, y: c.y - 0.05 })!;
    const back = projectPoint(lens, to);
    expect(back.x).toBeCloseTo(c.x + 0.1, 4);
    expect(back.y).toBeCloseTo(c.y - 0.05, 4);
    expect(back.depth).toBeCloseTo(c.depth, 4);
  });
  it('a depth drag up pushes away along the forward axis, down pulls towards the camera, sideways does nothing', () => {
    const p0 = pointOf(cage, 5);
    const d0 = projectPoint(lens, p0).depth;
    expect(projectPoint(lens, moveInDepth(lens, p0, 0.5, 0.4)).depth).toBeGreaterThan(d0);
    expect(projectPoint(lens, moveInDepth(lens, p0, 0.5, 0.6)).depth).toBeLessThan(d0);
    expect(moveInDepth(lens, p0, 0.5, 0.5)).toEqual(p0);
    expect(unitsPerPixel(lens, p0)).toBeGreaterThan(0);
  });
  it('an arrow nudge moves one frame pixel on screen', () => {
    const p0 = pointOf(cage, 5);
    const c = projectPoint(lens, p0);
    const b = projectPoint(lens, nudgeInPlane(lens, p0, 10, 0)!);
    expect((b.x - c.x) * 1280).toBeCloseTo(10, 3);
  });
  it('works for an orthographic camera too', () => {
    const o = lensFor({ ...cam, projection: 'orthographic', orthoSize: 4 }, 1280, 720);
    const p0: [number, number, number] = [0.5, 0.2, 0];
    const c = projectPoint(o, p0);
    const to = moveInPlane(o, p0, { x: c.x, y: c.y }, { x: c.x + 0.1, y: c.y })!;
    expect(projectPoint(o, to).x).toBeCloseTo(c.x + 0.1, 4);
  });
  it('Proportional Edit pulls near points by their 3D distance, none beyond the radius, and does not limit folding', () => {
    const to: [number, number, number] = [pointOf(cage, 5)[0], pointOf(cage, 5)[1], -2];
    const one = displaceCage(cage, 5, to, 0);
    expect(one.p[5 * 3 + 2]).toBe(-2);
    expect(one.p[6 * 3 + 2]).toBe(0);
    const soft = displaceCage(cage, 5, to, 1.5);
    expect(soft.p[5 * 3 + 2]).toBe(-2);
    expect(soft.p[6 * 3 + 2]).toBeLessThan(0);
    expect(soft.p[6 * 3 + 2]).toBeGreaterThan(-2);
    expect(soft.p[15 * 3 + 2]).toBe(0);
    expect(cage.p[5 * 3 + 2]).toBe(0); // the start cage is not changed
  });
  it('handle size shrinks on a dense cage, within 20..40', () => {
    const q = placeCage(lens, cage);
    expect(handleSize(q, cagePairs(cage), 1280, 720)).toBe(40);
    expect(handleSize(q, cagePairs(cage), 60, 30)).toBe(20);
  });
  it('handles follow the work camera as it is now, only when the picture was drawn through it', () => {
    const fields = (c: CameraValue) => ({ position: c.position, target: c.target } as Partial<CameraValue>);
    const work = { ...cam, position: [1, 2, -5] as [number, number, number] };
    const moved = { ...work, position: [3, 2, -5] as [number, number, number] };
    expect(liveCamera(work, work, moved, fields).position).toEqual([3, 2, -5]);
    expect(liveCamera(cam, work, moved, fields).position).toEqual(cam.position);
    expect(liveCamera(cam, null, moved, fields)).toBe(cam);
  });
});
