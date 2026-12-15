import { describe, expect, it } from 'vitest';
import { defaultSurface, withKind } from '../../engine/lib/projection-map';
import { cornersOf, movedSurface, snapPoint } from './projectionHandles';

describe('snapPoint', () => {
  it('snaps to another corner within 8 px, else to the frame edge, else stays', () => {
    expect(snapPoint([0.301, 0.5], [[0.3, 0.5]], 1000, 500)).toEqual([0.3, 0.5]);
    expect(snapPoint([0.32, 0.5], [[0.3, 0.5]], 1000, 500)).toEqual([0.32, 0.5]);
    expect(snapPoint([0.004, 0.5], [], 1000, 500)).toEqual([0, 0.5]);
    expect(snapPoint([0.5, 0.997], [], 1000, 500)).toEqual([0.5, 1]);
  });
});
describe('surface helpers', () => {
  it('moves a quad and a mesh as a whole', () => {
    const s = defaultSurface('a');
    expect(movedSurface(s, 0.1, 0).corners[0]).toEqual([0.1, 0]);
    const m = withKind(s, 'mesh');
    const mv = movedSurface(m, 0, 0.2);
    expect((mv.mesh as number[][][])[0][0]).toEqual([0, 0.2]);
    expect(cornersOf(m)).toEqual(s.corners);
  });
});
