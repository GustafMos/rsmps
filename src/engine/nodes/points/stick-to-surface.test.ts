import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { mulberry32 } from '../../lib/prng';
import { primitiveMesh } from '../../lib/primitive-mesh';
import { stickToSurface, surfaceOfModel, DEFAULT_STICK } from '../../lib/points-stick';
import type { ModelValue, PointsValue } from '../../types';

const ball = (color?: [number, number, number, number]): ModelValue => {
  const mesh = { ...primitiveMesh('sphere')! };
  if (color) mesh.materials = mesh.materials.map((m) => ({ ...m, baseColor: color }));
  return { kind: 'model', parts: [{ mesh, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] } }] };
};
const cloud = (n: number, spread = 3, seed = 1): PointsValue => {
  const r = mulberry32(seed);
  const P = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) P[i] = (r() - 0.5) * spread;
  return { kind: 'points', count: n, P, attrs: {} };
};
const rad = (v: PointsValue, i: number) => Math.hypot(v.P[i * 3], v.P[i * 3 + 1], v.P[i * 3 + 2]);

describe('stick to surface maths', () => {
  const model = ball();
  const surf = surfaceOfModel(model);

  it('closest spot: every point ends on the ball (distance to the surface about 0) and faces away from it', () => {
    const r = stickToSurface(cloud(2000), surf, DEFAULT_STICK);
    expect(r.stuck).toBe(2000);
    for (let i = 0; i < 2000; i++) expect(Math.abs(rad(r.points, i) - 0.95)).toBeLessThan(0.01);
    const N = r.points.attrs.N.data;
    for (let i = 0; i < 2000; i++) {
      const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]);
      expect(l).toBeCloseTo(1, 4);
      // outward: the same way as the position
      const dot = (N[i * 3] * r.points.P[i * 3] + N[i * 3 + 1] * r.points.P[i * 3 + 1] + N[i * 3 + 2] * r.points.P[i * 3 + 2]) / rad(r.points, i);
      expect(dot).toBeGreaterThan(0.99);
    }
  });

  it('points already on the surface stay; the input is not touched', () => {
    const on = { kind: 'points' as const, count: 1, P: new Float32Array([0, 0.95, 0]), attrs: {} };
    const r = stickToSurface(on, surf, DEFAULT_STICK);
    expect(Array.from(r.points.P)).toEqual([0, expect.closeTo(0.95, 5), 0]);
    const before = Float32Array.from(cloud(10).P);
    const c = cloud(10);
    stickToSurface(c, surf, DEFAULT_STICK);
    expect(Array.from(c.P)).toEqual(Array.from(before));
  });

  it('amount blends from where the point was; 0 changes nothing', () => {
    const p = { kind: 'points' as const, count: 1, P: new Float32Array([0, 2.95, 0]), attrs: {} };
    expect(stickToSurface(p, surf, { ...DEFAULT_STICK, amount: 0.5 }).points.P[1]).toBeCloseTo(1.95, 1);
    expect(stickToSurface(p, surf, { ...DEFAULT_STICK, amount: 0 }).points).toBe(p);
  });

  it('lift off keeps points above the surface along its direction', () => {
    const r = stickToSurface(cloud(200), surf, { ...DEFAULT_STICK, lift: 0.1 });
    for (let i = 0; i < 200; i++) expect(Math.abs(rad(r.points, i) - 1.05)).toBeLessThan(0.012);
  });

  it('straight down: x and z stay, the point lands on the top; points with nothing below stay put', () => {
    const p = { kind: 'points' as const, count: 2, P: new Float32Array([0.3, 2, 0.2, 5, 2, 0]), attrs: {} };
    const r = stickToSurface(p, surf, { ...DEFAULT_STICK, how: 'down' });
    expect(r.stuck).toBe(1);
    expect(r.points.P[0]).toBeCloseTo(0.3, 5);
    expect(r.points.P[2]).toBeCloseTo(0.2, 5);
    expect(Math.hypot(r.points.P[0], r.points.P[1], r.points.P[2])).toBeCloseTo(0.95, 1);
    expect(Array.from(r.points.P.slice(3))).toEqual([5, 2, 0]);
  });

  it('along its facing: a point facing sideways lands on the side, one facing nowhere goes down', () => {
    const p: PointsValue = { kind: 'points', count: 2, P: new Float32Array([3, 0.1, 0, 0.2, 3, 0]), attrs: { N: { size: 3, data: new Float32Array([-1, 0, 0, 0, 0, 0]) } } };
    const r = stickToSurface(p, surf, { ...DEFAULT_STICK, how: 'facing' });
    expect(r.stuck).toBe(2);
    expect(r.points.P[0]).toBeCloseTo(0.95, 1);
    expect(r.points.P[4]).toBeGreaterThan(0.85);
  });

  it('takes the surface colour and texture spot only when asked, and the reach limit leaves far points', () => {
    const red = surfaceOfModel(ball([1, 0, 0, 1]));
    const p = cloud(50);
    expect(stickToSurface(p, red, DEFAULT_STICK).points.attrs.Cd).toBeUndefined();
    const c = stickToSurface(p, red, { ...DEFAULT_STICK, color: true }).points.attrs.Cd.data;
    expect(Array.from(c.slice(0, 4))).toEqual([1, 0, 0, 1]);
    const far = stickToSurface({ kind: 'points', count: 1, P: new Float32Array([9, 0, 0]), attrs: {} }, surf, { ...DEFAULT_STICK, reach: 1 });
    expect(far.stuck).toBe(0);
    expect(far.points.P[0]).toBe(9);
  });

  it('100,000 points on a 20,000 triangle model: fast enough', () => {
    const n = 100;
    const P = new Float32Array((n + 1) * (n + 1) * 3);
    const T: number[] = [];
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const o = (j * (n + 1) + i) * 3; P[o] = i / n * 4 - 2; P[o + 1] = Math.sin(i * 0.3) * Math.cos(j * 0.2) * 0.3; P[o + 2] = j / n * 4 - 2; }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; T.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
    const mesh = { ...primitiveMesh('cube')!, positions: P, normals: new Float32Array(P.length), indices: Uint32Array.from(T), vertexCount: P.length / 3, triangleCount: 20000, groups: [{ start: 0, count: T.length, material: 0 }], uvs: new Float32Array(P.length / 3 * 2), colors: new Uint8Array(0), hasColors: false };
    const big: ModelValue = { kind: 'model', parts: [{ mesh, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] } }] };
    const t0 = performance.now();
    const s = surfaceOfModel(big);
    const r = stickToSurface(cloud(100000, 4, 3), s, DEFAULT_STICK);
    const ms = performance.now() - t0;
    console.log(`stick: 100k points on 20k triangles ${ms.toFixed(0)} ms`);
    expect(r.stuck).toBe(100000);
    expect(ms).toBeLessThan(4000);
  });
});

describe('stick-to-surface node', () => {
  it('sticks the wired points to the wired model, makes nothing without a model, and draws a picture', async () => {
    const t = await harness();
    const out = (await t.run('stick-to-surface', { how: 'closest' }, { points: cloud(100) as never, model: ball() as never })) as Record<string, unknown>;
    const pts = out.points as PointsValue;
    expect(Math.abs(rad(pts, 3) - 0.95)).toBeLessThan(0.01);
    expect(out.image).toBeTruthy();
    // the model is required: without it the node makes nothing (its summary says what is missing)
    const none = (await t.run('stick-to-surface', {}, { points: cloud(5) as never })) as Record<string, unknown>;
    expect(none.points ?? null).toBeNull();
  });

  it('Only selected moves only the picked points', async () => {
    const t = await harness();
    const c = cloud(40);
    const pick = new Float32Array(40).map((_, i) => (i < 10 ? 1 : 0));
    const withPick: PointsValue = { ...c, attrs: { selected: { size: 1, data: pick } } };
    const out = (await t.run('stick-to-surface', { onlySelected: true }, { points: withPick as never, model: ball() as never })) as Record<string, unknown>;
    const pts = out.points as PointsValue;
    expect(Math.abs(rad(pts, 2) - 0.95)).toBeLessThan(0.01);
    expect(Array.from(pts.P.slice(30 * 3, 31 * 3))).toEqual(Array.from(c.P.slice(30 * 3, 31 * 3)));
  });
});
