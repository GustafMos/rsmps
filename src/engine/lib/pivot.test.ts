import { describe, expect, it } from 'vitest';
import { rotationZYX } from './gen-common';
import { pivotChangePatch, pivotedPos, pivotOffset, pivotToWorldPoint, withPivotedPos, type PivotP } from './gen-3d';

/** Where the object's local point x lands in the world: the object's middle (`pivotedPos`) plus R s x. */
function worldOf(p: PivotP & { rotX: number; rotY: number; rotZ: number }, x: number[]): number[] {
  const R = rotationZYX(p.rotX, p.rotY, p.rotZ);
  const m = pivotedPos(p, R);
  const s = p.objectScale;
  return [0, 1, 2].map((r) => m[r] + s * (R[r * 3] * x[0] + R[r * 3 + 1] * x[1] + R[r * 3 + 2] * x[2]));
}
const base = { posX: 0.5, posY: -0.25, posZ: 1, objectScale: 1, rotX: 0, rotY: 0, rotZ: 0 };
const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 9));

describe('pivot maths', () => {
  it('pivot 0 changes nothing: the same position exactly, and the very same params object', () => {
    const R = rotationZYX(25, 35, 10);
    expect(pivotedPos(base, R)).toEqual([0.5, -0.25, 1]);
    expect(withPivotedPos(base, R)).toBe(base);
    expect(pivotOffset({ objectScale: 2 }, R)).toEqual([0, 0, 0]);
  });

  it('the pivot point lands at Move, whatever the turn and scale', () => {
    const p = { ...base, rotX: 20, rotY: 70, rotZ: -15, objectScale: 1.7, pivotX: 0.6, pivotY: -0.9, pivotZ: 0.2 };
    close(worldOf(p, [0.6, -0.9, 0.2]), [0.5, -0.25, 1]);
  });

  it('turning 90 degrees about an offset pivot swings the middle round it', () => {
    const flat = { ...base, posX: 0, posY: 0, posZ: 0, pivotX: 1 };
    // not turned: the middle is 1 to the left of the pivot (the pivot sits at Move = 0)
    close(worldOf(flat, [0, 0, 0]), [-1, 0, 0]);
    const c = worldOf({ ...flat, rotY: 90 }, [0, 0, 0]);
    expect(Math.hypot(c[0], c[2])).toBeCloseTo(1, 9); // still 1 from the pivot
    expect(c[0]).toBeCloseTo(0, 9); // swung off the X axis, round onto the Z axis
    expect(Math.abs(c[2])).toBeCloseTo(1, 9);
  });

  it('changing the pivot with the UI patch leaves the whole object where it is', () => {
    const before: PivotP & { rotX: number; rotY: number; rotZ: number } = { ...base, rotX: 30, rotY: -50, rotZ: 12, objectScale: 2.3, pivotX: 0.1, pivotY: 0.2, pivotZ: -0.3 };
    for (const next of [[0, 0, 0], [0, -0.95, 0], [1.2, 0.4, -0.7]]) {
      const after = { ...before, ...pivotChangePatch(before as never, next) };
      expect([after.pivotX, after.pivotY, after.pivotZ]).toEqual(next);
      for (const x of [[0, 0, 0], [1, 0, 0], [0.3, -0.7, 0.9]]) close(worldOf(after, x), worldOf(before, x));
    }
  });

  it('moving the pivot to a world point (the viewer drag) keeps the object put and puts the pivot there', () => {
    const before = { ...base, rotY: 40, objectScale: 1.5 };
    const w = [1.4, 0.3, -0.6];
    const after = { ...before, ...pivotToWorldPoint(before, w) };
    close([after.posX, after.posY, after.posZ], w);
    for (const x of [[0, 0, 0], [0.5, 0.5, 0.5]]) close(worldOf(after, x), worldOf(before, x));
  });

  it('a pivot dragged past the limit is clamped and the object still does not move', () => {
    const before: PivotP & { rotX: number; rotY: number; rotZ: number } = { ...base, objectScale: 0.5 };
    const after = { ...before, ...pivotToWorldPoint(before as never, [30, 0, 0], 20) };
    expect(after.pivotX).toBe(20);
    close(worldOf(after, [0, 0, 0]), worldOf(before, [0, 0, 0]));
  });
});
