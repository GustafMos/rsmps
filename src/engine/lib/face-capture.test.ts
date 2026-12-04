import { describe, expect, it } from 'vitest';
import { FACE_DOTS, FACE_EXPRESSIONS, FACE_LINES, FACE_MESH_POINTS, convertFace, createFaceSmoother, expressionsFromCategories, headFromMatrix, scaleExpressions } from './face-capture';
import type { FacePerson } from '../types';

/** 4x4 column-major matrix: rotation about z by `deg` (counter-clockwise seen from +z), times `scale`, translated. */
function rotZ(deg: number, scale = 1): number[] {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a) * scale;
  const s = Math.sin(a) * scale;
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, scale, 0, 1, 2, -30, 1];
}
function rotY(deg: number): number[] {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
}

describe('face capture helpers', () => {
  it('has the 52 standard expression names, unique', () => {
    expect(FACE_EXPRESSIONS).toHaveLength(52);
    expect(new Set(FACE_EXPRESSIONS).size).toBe(52);
    for (const n of ['eyeBlinkLeft', 'eyeBlinkRight', 'jawOpen', 'mouthSmileLeft', 'browInnerUp', 'tongueOut']) expect(FACE_EXPRESSIONS).toContain(n);
  });

  it('maps the tracker category list to the 52 names (ignores _neutral and unknown, clamps, fills the rest with 0)', () => {
    const e = expressionsFromCategories([
      { categoryName: '_neutral', score: 0.9 },
      { categoryName: 'jawOpen', score: 0.6 },
      { categoryName: 'eyeBlinkLeft', score: 1.4 },
      { categoryName: 'mouthSmileRight', score: -0.2 },
      { categoryName: 'somethingNew', score: 1 },
    ]);
    expect(Object.keys(e)).toHaveLength(52);
    expect(e.jawOpen).toBe(0.6);
    expect(e.eyeBlinkLeft).toBe(1);
    expect(e.mouthSmileRight).toBe(0);
    expect(e.tongueOut).toBe(0);
    expect('_neutral' in e).toBe(false);
    expect(Object.keys(expressionsFromCategories(undefined))).toHaveLength(52);
  });

  it('Expression strength scales and keeps weights in 0..1', () => {
    const e = scaleExpressions({ a: 0.4, b: 0.8, c: 0 }, 2);
    expect(e).toEqual({ a: 0.8, b: 1, c: 0 });
    expect(scaleExpressions({ a: 0.4 }, 0)).toEqual({ a: 0 });
  });

  it('the head from the tracker matrix: identity when facing the camera, scale and shift ignored', () => {
    const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -40, 1];
    expect(headFromMatrix(id)).toEqual([0, 0, 0, 1]);
    const q = headFromMatrix(rotZ(0, 14.5));
    expect(q[3]).toBeCloseTo(1, 6);
    expect(Math.hypot(...q)).toBeCloseTo(1, 9);
  });

  it('turns in the contract axes: a clockwise tilt in the picture is a negative turn about +z, a turn toward picture right is positive about +y', () => {
    const cw = headFromMatrix(rotZ(-90, 12)); // head top points to the picture's right
    expect(cw[2]).toBeCloseTo(-Math.SQRT1_2, 5);
    expect(cw[3]).toBeCloseTo(Math.SQRT1_2, 5);
    const yaw = headFromMatrix(rotY(30)); // nose (+z) swings toward +x
    expect(yaw[1]).toBeCloseTo(Math.sin((15 * Math.PI) / 180), 6);
    expect(yaw[3]).toBeCloseTo(Math.cos((15 * Math.PI) / 180), 6);
    // a rotated forward vector really points that way
    const [x, y, z, w] = yaw;
    const fx = 2 * (x * z + w * y);
    expect(fx).toBeGreaterThan(0.45);
  });

  it('survives a missing or broken matrix (faces the camera)', () => {
    expect(headFromMatrix(undefined)).toEqual([0, 0, 0, 1]);
    expect(headFromMatrix([1, 2, 3])).toEqual([0, 0, 0, 1]);
    expect(headFromMatrix(Array(16).fill(NaN))).toEqual([0, 0, 0, 1]);
    expect(headFromMatrix(Array(16).fill(0))).toEqual([0, 0, 0, 1]);
  });

  it('convertFace builds the contract face with a box around the points', () => {
    const pts = Array.from({ length: FACE_MESH_POINTS }, (_, i) => ({ x: 0.3 + (i % 10) * 0.01, y: 0.2 + (i % 7) * 0.02 }));
    const f = convertFace(pts, [{ categoryName: 'jawOpen', score: 0.5 }], rotZ(0));
    expect(f.points).toHaveLength(478);
    expect(f.box.x).toBeCloseTo(0.3);
    expect(f.box.w).toBeCloseTo(0.09);
    expect(f.box.h).toBeCloseTo(0.12);
    expect(f.expressions.jawOpen).toBe(0.5);
    expect(f.score).toBe(1);
  });

  it('every drawing line and dot points at a real mesh point', () => {
    for (const [a, b] of FACE_LINES) {
      expect(a).toBeLessThan(FACE_MESH_POINTS);
      expect(b).toBeLessThan(FACE_MESH_POINTS);
    }
    for (const d of FACE_DOTS) expect(d).toBeLessThan(FACE_MESH_POINTS);
  });
});

function face(blink: number, headZ = 0, cx = 0.5): FacePerson {
  const e: Record<string, number> = Object.fromEntries(FACE_EXPRESSIONS.map((n) => [n, 0]));
  e.eyeBlinkLeft = blink;
  const a = (headZ * Math.PI) / 360;
  return {
    expressions: e,
    head: [0, 0, Math.sin(a), Math.cos(a)],
    box: { x: cx - 0.1, y: 0.2, w: 0.2, h: 0.3 },
    points: Array.from({ length: 478 }, () => [cx, 0.3] as [number, number]),
    score: 1,
  };
}

describe('face smoother (reuses the One Euro filter of Body Pose)', () => {
  it('smoothing 0 passes faces through untouched', () => {
    const s = createFaceSmoother();
    const f = face(1);
    expect(s.apply([f], 0, 0)).toEqual([f]);
  });

  it('calms a jittery blink value and keeps the head a unit quaternion', () => {
    const s = createFaceSmoother();
    const raw: number[] = [];
    const out: number[] = [];
    for (let i = 0; i < 40; i++) {
      const v = 0.5 + (i % 2 ? 0.2 : -0.2);
      raw.push(v);
      const f = s.apply([face(v, i % 2 ? 6 : -6)], i / 30, 0.7)[0];
      out.push(f.expressions.eyeBlinkLeft);
      expect(Math.hypot(...f.head)).toBeCloseTo(1, 6);
    }
    const swing = (a: number[]) => Math.max(...a.slice(10)) - Math.min(...a.slice(10));
    expect(swing(out)).toBeLessThan(swing(raw) * 0.5);
  });

  it('follows a real move (a lasting change arrives) and starts fresh when time goes back', () => {
    const s = createFaceSmoother();
    let last = 0;
    for (let i = 0; i < 60; i++) last = s.apply([face(0.9)], i / 30, 0.5)[0].expressions.eyeBlinkLeft;
    expect(last).toBeGreaterThan(0.85);
    const again = s.apply([face(0.1)], 0, 0.5)[0]; // time went back: no memory of 0.9
    expect(again.expressions.eyeBlinkLeft).toBeCloseTo(0.1, 6);
  });

  it('keeps two faces apart and in order', () => {
    const s = createFaceSmoother();
    for (let i = 0; i < 5; i++) {
      const r = s.apply([face(0.2, 0, 0.25), face(0.8, 0, 0.75)], i / 30, 0.5);
      expect(r.map((f) => Math.round(f.expressions.eyeBlinkLeft * 10))).toEqual([2, 8]);
    }
  });
});
