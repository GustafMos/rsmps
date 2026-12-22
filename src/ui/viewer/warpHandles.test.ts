import { describe, expect, it } from 'vitest';
import { regularMesh } from '../../engine/lib/warp';
import { clampPt, displaceMesh, meshHitSize, nudgeOf, nudgePt, toFrame } from './warpHandles';

describe('warp handles maths', () => {
  it('clamps to -0.5..1.5', () => {
    expect(clampPt([-3, 9])).toEqual([-0.5, 1.5]);
    expect(clampPt([0.2, 1.4])).toEqual([0.2, 1.4]);
  });
  it('turns a pointer position into a picture position', () => {
    expect(toFrame(150, 60, { left: 50, top: 10, width: 200, height: 100 })).toEqual([0.5, 0.5]);
    expect(toFrame(0, 0, { left: 50, top: 10, width: 200, height: 100 })[0]).toBeCloseTo(-0.25);
  });
  it('arrow keys step one picture pixel, Shift ten', () => {
    expect(nudgeOf('ArrowRight', false, 1000, 500)).toEqual([0.001, 0]);
    expect(nudgeOf('ArrowUp', true, 1000, 500)).toEqual([0, -0.02]);
    expect(nudgeOf('a', false, 1000, 500)).toBeNull();
    expect(nudgePt([1.4999, 0], [0.01, 0])).toEqual([1.5, 0]);
  });
  it('mesh handles get big targets when there is room, small when crowded', () => {
    expect(meshHitSize(regularMesh(3, 3), 1000, 1000)).toBe(44);
    expect(meshHitSize(regularMesh(12, 12), 300, 300)).toBeGreaterThanOrEqual(20);
    expect(meshHitSize(regularMesh(12, 12), 300, 300)).toBeLessThan(44);
  });
});

describe('proportional edit maths', () => {
  it('moves the dragged point fully and near points by their weight, far ones not at all', () => {
    const m = regularMesh(5, 5);
    const out = displaceMesh(m, 12, [0.1, 0], 0.35 * 1000, 1000, 1000); // centre point
    expect(out[2][2][0]).toBeCloseTo(0.6);
    expect(out[2][3][0]).toBeGreaterThan(0.75); // neighbour pulled along (smooth weight 0.5 at 250 of 350 px: about 0.78)
    expect(out[2][3][0]).toBeLessThan(0.85);
    expect(out[0][0]).toEqual([0, 0]); // far away
    expect(out[2][0]).toEqual([0, 0.5]);
  });
  it('is round on a wide picture (distance in pixels)', () => {
    const m = regularMesh(5, 5);
    // 2000 x 500: a neighbour one column away is 500 px, one row away 125 px
    const out = displaceMesh(m, 12, [0.1, 0], 400, 2000, 500);
    expect(out[3][2][0]).toBeGreaterThan(0.5); // below: inside the radius
    expect(out[2][3][0]).toBe(0.75); // right: outside
  });
  it('no radius moves one point only', () => {
    const out = displaceMesh(regularMesh(3, 3), 4, [0.1, 0.1], 0, 100, 100);
    expect(out[1][1]).toEqual([0.6, 0.6]);
    expect(out[1][2]).toEqual([1, 0.5]);
  });
  it('takes the falloff shape: constant pulls every point inside the radius by the full amount', () => {
    const out = displaceMesh(regularMesh(5, 5), 12, [0.1, 0], 400, 1000, 1000, 'constant');
    expect(out[2][3][0]).toBeCloseTo(0.85); // 250 px away, inside 400
    expect(out[2][4][0]).toBe(1); // 500 px away, outside
  });
});
