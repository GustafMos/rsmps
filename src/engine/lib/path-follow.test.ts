import { describe, expect, it } from 'vitest';
import { buildPath } from './path';
import { poseOnPath, pathProgress, pathDirection, headingOf } from './path-follow';
import { matFromQuat, quatFromLook } from './motion-math';
import { rotationZYX } from './gen-common';
import type { Vec3 } from '../types';

const circle = (r = 2) => buildPath(Array.from({ length: 64 }, (_, i) => [r * Math.cos((i / 64) * 2 * Math.PI), 0, r * Math.sin((i / 64) * 2 * Math.PI)] as Vec3), true, 'sharp');
const line = buildPath([[0, 0, 0], [0, 0, 4]], false, 'sharp');

describe('pathProgress', () => {
  it('a closed path comes back to the start exactly after the loop, for any whole laps', () => {
    for (const laps of [1, 2, 3, 7]) {
      expect(pathProgress(1, { closed: true, laps, start: 0.3, mode: 'bounce' }) % 1).toBeCloseTo(0.3, 9);
      expect(pathProgress(0, { closed: true, laps, start: 0.3, mode: 'bounce' })).toBeCloseTo(0.3, 9);
    }
    expect(pathProgress(0.25, { closed: true, laps: 2, start: 0, mode: 'bounce' })).toBeCloseTo(0.5);
  });
  it('an open path goes there and back and ends where it began', () => {
    const o = { closed: false, laps: 1, start: 0, mode: 'bounce' as const };
    expect(pathProgress(0, o)).toBe(0);
    expect(pathProgress(0.5, o)).toBeCloseTo(1);
    expect(pathProgress(1, o)).toBeCloseTo(0);
    expect(pathProgress(0.25, o)).toBeCloseTo(0.5);
  });
  it('once runs from start to end', () => {
    const o = { closed: false, laps: 1, start: 0.4, mode: 'once' as const };
    expect(pathProgress(0, o)).toBeCloseTo(0.4);
    expect(pathProgress(1, o)).toBeCloseTo(1);
  });
});

describe('direction on the way back', () => {
  it('a there-and-back trip faces the other way on the return leg', () => {
    const o = { closed: false, laps: 1, start: 0, mode: 'bounce' as const };
    expect(pathDirection(0.25, o)).toBe(1);
    expect(pathDirection(0.75, o)).toBe(-1);
    expect(pathDirection(0.75, { ...o, closed: true })).toBe(1);
    expect(poseOnPath(line, 0.5, true, 0, 1).rot[1]).toBeCloseTo(0);
    expect(Math.abs(poseOnPath(line, 0.5, true, 0, -1).rot[1])).toBeCloseTo(180);
  });
});

describe('poseOnPath', () => {
  it('faces where it goes: yaw from the tangent (0 = +z, positive turns to +x)', () => {
    expect(headingOf([0, 0, 1]).yaw).toBeCloseTo(0);
    expect(headingOf([1, 0, 0]).yaw).toBeCloseTo(90);
    expect(headingOf([0, 1, 1]).pitch).toBeCloseTo(45);
    const p = poseOnPath(line, 0.5, true);
    expect(p.pos[2]).toBeCloseTo(2);
    expect(p.rot[1]).toBeCloseTo(0);
  });
  it('on a circle the object turns a full 360 degrees per lap, and its front matches the tangent', () => {
    const c = circle();
    expect(poseOnPath(c, 0, true).rot[1]).toBeCloseTo(0, 0); // at the start the circle heads along +z
    expect(poseOnPath(c, 0.25, true).rot[1]).toBeCloseTo(-90, 0); // a quarter lap on it heads along -x (turning left)
    expect(Math.abs(poseOnPath(c, 0.5, true).rot[1])).toBeCloseTo(180, 0);
  });
  it('the rotation Follow Path hands to a 3D Object points its +z along the path (any pitch / bank)', () => {
    const up = buildPath([[0, 0, 0], [1, 2, 2]], false, 'sharp');
    const p = poseOnPath(up, 0.5, true);
    const m = rotationZYX(p.rot[0], p.rot[1], p.rot[2]);
    const f = [m[2], m[5], m[8]]; // image of +z
    const d = [1, 2, 2].map((v) => v / 3);
    f.forEach((v, i) => expect(v).toBeCloseTo(d[i], 3));
    const want = matFromQuat(quatFromLook(0, 0, 0));
    expect(want[0]).toBeCloseTo(1);
  });
  it('banking leans into the turn (and not on a straight)', () => {
    const c = circle();
    const flat = poseOnPath(c, 0.1, true, 0);
    const banked = poseOnPath(c, 0.1, true, 1);
    expect(banked.rot).not.toEqual(flat.rot);
    const m = rotationZYX(...banked.rot);
    // the object's up (image of +y) leans toward the inside of the circle (the centre is at the origin)
    const pos = banked.pos;
    const up = [m[1], m[4], m[7]];
    const inward = -(up[0] * pos[0] + up[2] * pos[2]);
    expect(inward).toBeGreaterThan(0.1);
    expect(poseOnPath(line, 0.5, true, 1).rot[2]).toBeCloseTo(0);
  });
  it('face off keeps the object upright', () => {
    expect(poseOnPath(circle(), 0.3, false).rot).toEqual([0, 0, 0]);
  });
});
