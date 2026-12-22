import { expect, it } from 'vitest';
import type { CameraValue } from '../types';
import { shadowRegion, snapToTexel } from './shadow-region';

const cam = (dist: number): CameraValue => ({ kind: 'camera', projection: 'perspective', fov: 30, orthoSize: 1, position: [0, 0, -dist], target: [0, 0, 0], roll: 0, shift: [0, 0] });
const lo = [-5, -5, -5];
const hi = [5, 5, 5];

it('sizes the region from the view, in steps, and keeps its centre inside the scene', () => {
  const a = shadowRegion(cam(2), lo, hi, 1280, 720)!;
  expect(a.half).toBeGreaterThanOrEqual(2 * Math.tan(Math.PI / 12) * (1280 / 720) * 1.1);
  expect(shadowRegion(cam(2.01), lo, hi, 1280, 720)!.half).toBe(a.half);
  expect(shadowRegion({ ...cam(2), target: [9, 0, 0] }, lo, hi, 1280, 720)!.center).toEqual([5, 0, 0]);
  expect(shadowRegion({ ...cam(2), projection: 'fisheye' }, lo, hi, 1280, 720)).toBeNull();
});

it('moves a whole texel at a time', () => {
  expect(snapToTexel([1.234, 0, 0], [1, 0, 0], 0.1)).toBeCloseTo(1.2);
});
