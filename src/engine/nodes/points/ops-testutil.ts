import type { PointsValue } from '../../types';

/** A 4-point square (y up to 2) with a colour per point and two triangles. */
export const square = (): PointsValue => ({
  kind: 'points',
  count: 4,
  P: new Float32Array([0, 0, 0, 1, 0, 0, 1, 2, 0, 0, 2, 0]),
  attrs: { Cd: { size: 4, data: new Float32Array([1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 1, 0, 1]) } },
  tris: new Uint32Array([0, 1, 2, 0, 2, 3]),
});
