import { describe, expect, it } from 'vitest';
import { BODY_BONES, BODY_POINTS, BODY_POINT_COUNT, OneEuro, convertPerson, createPoseSmoother, smoothingParams, type RawLandmark } from './body-pose';
import type { BodyPerson } from '../types';

const lm = (f: (i: number) => Partial<RawLandmark>): RawLandmark[] => Array.from({ length: BODY_POINT_COUNT }, (_, i) => ({ x: 0, y: 0, z: 0, visibility: 1, ...f(i) }));

const person = (cx: number, cy: number): BodyPerson => ({
  world: Array.from({ length: BODY_POINT_COUNT }, () => [0, 0, 0] as [number, number, number]),
  image: Array.from({ length: BODY_POINT_COUNT }, () => [cx, cy] as [number, number]),
  visibility: Array(BODY_POINT_COUNT).fill(1),
  score: 1,
});

describe('body pose points', () => {
  it('has 33 named points and bones that point at real points', () => {
    expect(BODY_POINTS).toHaveLength(33);
    expect(BODY_POINTS[0]).toBe('nose');
    expect(BODY_POINTS[15]).toBe('left wrist');
    expect(BODY_POINTS[32]).toBe('right foot index');
    for (const [a, b] of BODY_BONES) {
      expect(a).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThan(33);
      expect(a).not.toBe(b);
    }
  });
});

describe('convertPerson', () => {
  it('flips y (model: down) to up and z (model: smaller = nearer) to toward-the-camera, keeps x', () => {
    const world = lm((i) => (i === 0 ? { x: 0.1, y: -0.6, z: -0.2 } : i === 27 ? { x: -0.1, y: 0.8, z: 0.05 } : {}));
    const image = lm((i) => ({ x: 0.5, y: i === 0 ? 0.2 : 0.9, visibility: i === 0 ? 0.9 : 0.5 }));
    const p = convertPerson(image, world);
    expect(p.world[0]).toEqual([0.1, 0.6, 0.2]); // the head is above the hips (+y), toward the camera (+z)
    expect(p.world[27][0]).toBeCloseTo(-0.1);
    expect(p.world[27][1]).toBeCloseTo(-0.8); // the ankle is below
    expect(p.world[27][2]).toBeCloseTo(-0.05); // and behind
    expect(p.image[0]).toEqual([0.5, 0.2]); // picture points are as they come (y down)
    expect(p.visibility[0]).toBe(0.9);
    expect(p.world).toHaveLength(33);
    expect(p.image).toHaveLength(33);
    expect(p.score).toBeCloseTo((0.9 + 32 * 0.5) / 33);
  });

  it('clamps picture points that leave the frame and fills missing points', () => {
    const p = convertPerson(lm(() => ({ x: 1.3, y: -0.2 })), []);
    expect(p.image[3]).toEqual([1, 0]);
    expect(p.world[5]).toEqual([0, 0, 0]);
  });
});

describe('smoothing', () => {
  it('off at 0, stronger toward 1', () => {
    expect(smoothingParams(0)).toBeNull();
    expect(smoothingParams(1)!.minCutoff).toBeLessThan(smoothingParams(0.5)!.minCutoff);
    expect(smoothingParams(0.5)!.minCutoff).toBeLessThan(smoothingParams(0.1)!.minCutoff);
  });

  it('One Euro takes out shaking on a still point but follows a fast move', () => {
    const p = { minCutoff: 1, beta: 1.5 };
    const f = new OneEuro();
    let last = 0;
    for (let i = 0; i < 60; i++) last = f.filter(0.5 + (i % 2 ? 0.01 : -0.01), 1 / 30, p);
    expect(Math.abs(last - 0.5)).toBeLessThan(0.006);
    let v = 0;
    const g = new OneEuro();
    for (let i = 0; i < 12; i++) v = g.filter(i * 0.1, 1 / 30, p); // 3 units per second
    expect(v).toBeGreaterThan(0.8 * 1.1);
  });

  it('keeps people apart, in order, and starts fresh when time goes back', () => {
    const s = createPoseSmoother();
    const a = person(0.3, 0.5);
    const b = person(0.7, 0.5);
    let out = s.apply([a, b], 0, 0.8);
    expect(out[0].image[23][0]).toBeCloseTo(0.3);
    // frame 2: the two come back in the other order, still matched to their own history
    const a2 = person(0.31, 0.5);
    const b2 = person(0.71, 0.5);
    out = s.apply([b2, a2], 0.033, 0.8);
    expect(out[0].image[23][0]).toBeLessThan(0.4); // person A is still first
    expect(out[1].image[23][0]).toBeGreaterThan(0.6);
    // smoothing lags: A moved to 0.31 but the output is between
    expect(out[0].image[23][0]).toBeLessThan(0.31);
    // time goes back: no history, the new value comes straight through
    out = s.apply([person(0.9, 0.5)], 0, 0.8);
    expect(out[0].image[23][0]).toBeCloseTo(0.9);
  });

  it('passes people through untouched with Smoothing at 0', () => {
    const s = createPoseSmoother();
    const a = person(0.3, 0.5);
    expect(s.apply([a], 0, 0)).toEqual([a]);
  });
});
