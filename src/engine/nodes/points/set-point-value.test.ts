import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { PointsValue } from '../../types';
import { square } from './ops-testutil';

const run = async (params: Record<string, unknown>) => {
  const t = await harness();
  return (await t.run('set-point-value', params, { points: square() as never })).points as unknown as PointsValue;
};

describe('set-point-value', () => {
  it('sets one fixed colour on every point, leaving positions and tris alone', async () => {
    const r = await run({ name: 'Cd', how: 'fixed', color: [0.2, 0.4, 0.6, 1] });
    expect(r.attrs.Cd.size).toBe(4);
    for (let i = 0; i < 4; i++) expect(Array.from(r.attrs.Cd.data.slice(i * 4, i * 4 + 4)).map((v) => +v.toFixed(3))).toEqual([0.2, 0.4, 0.6, 1]);
    expect(Array.from(r.tris!)).toEqual([0, 1, 2, 0, 2, 3]);
  });

  it('colours by height through the gradient: lowest first stop, highest last stop', async () => {
    const r = await run({ name: 'Cd', how: 'height', palette: [[1, 0, 0], [0, 0, 1]] });
    expect(Array.from(r.attrs.Cd.data.slice(0, 4))).toEqual([1, 0, 0, 1]); // y = 0
    expect(Array.from(r.attrs.Cd.data.slice(8, 12))).toEqual([0, 0, 1, 1]); // y = 2
  });

  it('sizes by height From..To, sets custom names, random is seeded', async () => {
    const s = await run({ name: 'size', how: 'height', from: 1, to: 3 });
    expect(Array.from(s.attrs.size.data)).toEqual([1, 1, 3, 3]);
    const c = await run({ name: 'custom', custom: 'heat', how: 'fixed', value: 7 });
    expect(Array.from(c.attrs.heat.data)).toEqual([7, 7, 7, 7]);
    const r1 = await run({ name: 'size', how: 'random', from: 0, to: 1, seed: 5 });
    const r2 = await run({ name: 'size', how: 'random', from: 0, to: 1, seed: 5 });
    const r3 = await run({ name: 'size', how: 'random', from: 0, to: 1, seed: 6 });
    expect(Array.from(r1.attrs.size.data)).toEqual(Array.from(r2.attrs.size.data));
    expect(Array.from(r1.attrs.size.data)).not.toEqual(Array.from(r3.attrs.size.data));
    const d = await run({ name: 'size', how: 'distance', from: 0, to: 1 });
    expect(Math.max(...d.attrs.size.data)).toBeCloseTo(1, 5);
  });
});

describe('set-point-value by age and speed', () => {
  const moving = (): PointsValue => ({
    kind: 'points', count: 3, P: new Float32Array(9),
    attrs: { v: { size: 3, data: new Float32Array([0, 0, 0, 3, 0, 0, 0, 4, 0]) }, age: { size: 1, data: new Float32Array([0, 1, 2]) } },
  });
  const go = async (params: Record<string, unknown>, pv: PointsValue) => {
    const t = await harness();
    return (await t.run('set-point-value', params, { points: pv as never })).points as unknown as PointsValue;
  };
  it('by age: 0 at birth, 1 at the oldest', async () => {
    const r = await go({ name: 'size', how: 'age', from: 10, to: 20 }, moving());
    expect(Array.from(r.attrs.size.data)).toEqual([10, 15, 20]);
    const c = await go({ name: 'Cd', how: 'age', palette: [[1, 0, 0], [0, 0, 1]] }, moving());
    expect(Array.from(c.attrs.Cd.data.slice(0, 4))).toEqual([1, 0, 0, 1]);
    expect(Array.from(c.attrs.Cd.data.slice(8, 12))).toEqual([0, 0, 1, 1]);
  });
  it('by speed: length of velocity, fastest = 1', async () => {
    const r = await go({ name: 'size', how: 'speed', from: 0, to: 4 }, moving());
    expect(Array.from(r.attrs.size.data).map((v) => +v.toFixed(3))).toEqual([0, 3, 4]);
  });
  it('points without velocity/age are left unchanged', async () => {
    const sq = square();
    const r = await go({ name: 'Cd', how: 'age' }, sq);
    expect(r.attrs.Cd.data).toBe(sq.attrs.Cd.data);
  });
});

describe('set-point-value Colors from', () => {
  const moving = (): PointsValue => ({
    kind: 'points', count: 3, P: new Float32Array(9),
    attrs: { age: { size: 1, data: new Float32Array([0, 1, 2]) }, v: { size: 3, data: new Float32Array(9) } },
  });
  it('uses the wired gradient instead of the built-in colours; unwired is unchanged', async () => {
    const t = await harness();
    // left half red, right half blue (a picture of a two-colour gradient)
    const img = t.fromFn(16, 4, (x) => (x < 8 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const params = { name: 'Cd', how: 'age', palette: [[0, 1, 0], [1, 1, 0]] };
    const wired = (await t.run('set-point-value', params, { points: moving() as never, colors: img as never })).points as unknown as PointsValue;
    const d = Array.from(wired.attrs.Cd.data).map((v) => Math.round(v));
    expect(d.slice(0, 4)).toEqual([1, 0, 0, 1]);
    expect(d.slice(8, 12)).toEqual([0, 0, 1, 1]);
    const plain = (await t.run('set-point-value', params, { points: moving() as never })).points as unknown as PointsValue;
    expect(Array.from(plain.attrs.Cd.data.slice(0, 4))).toEqual([0, 1, 0, 1]);
  });
  it('reads a top-to-bottom gradient too', async () => {
    const t = await harness();
    const img = t.fromFn(4, 16, (_x, y) => (y < 8 ? [255, 0, 0, 255] : [0, 255, 0, 255]));
    const r = (await t.run('set-point-value', { name: 'Cd', how: 'age' }, { points: moving() as never, colors: img as never })).points as unknown as PointsValue;
    expect(Array.from(r.attrs.Cd.data.slice(8, 12)).map(Math.round)).toEqual([0, 1, 0, 1]);
  });
});
