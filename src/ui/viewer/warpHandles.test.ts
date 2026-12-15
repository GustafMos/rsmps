import { describe, expect, it } from 'vitest';
import { regularMesh } from '../../engine/lib/warp';
import { clampPt, meshHitSize, nudgeOf, nudgePt, toFrame } from './warpHandles';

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
