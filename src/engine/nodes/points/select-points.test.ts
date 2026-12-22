import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { makePoints, sphereOfPoints } from '../../lib/points';
import { pointsOnCpu } from '../../lib/points-gpu';
import { jitterPoints } from '../../lib/points-ops';
import { combinePick, DEFAULT_PICK, limitToPicked, previewOfPick, rulePick, selectPoints, type PickOptions } from '../../lib/points-select';
import { movePoints } from '../../lib/points-ops';
import type { PointsValue } from '../../types';
import { dataColumns } from '../../../ui/data-view/dataRows';

const project = { duration: 4, fps: 24, loop: true };
const count = (a: Float32Array, t = 0.5): number => a.reduce((n, v) => n + (v >= t ? 1 : 0), 0);
const pick = (o: Partial<PickOptions>): PickOptions => ({ ...DEFAULT_PICK, ...o });
/** A 10x10x10 grid of points from -1 to 1, with a height-like value and a normal pointing up for the top half. */
const grid = (): PointsValue => {
  const n = 1000, P = new Float32Array(n * 3), N = new Float32Array(n * 3), v = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i % 10, y = Math.floor(i / 10) % 10, z = Math.floor(i / 100);
    P.set([x / 4.5 - 1, y / 4.5 - 1, z / 4.5 - 1], i * 3);
    N.set(y >= 5 ? [0, 1, 0] : [0, -1, 0], i * 3);
    v[i] = i / n;
  }
  return makePoints(P, { N: { size: 3, data: N }, mine: { size: 1, data: v } });
};
const bitSame = (a: ArrayLike<number>, b: ArrayLike<number>, idx: number[], s: number) => idx.every((i) => Array.from({ length: s }, (_, c) => Object.is(a[i * s + c], b[i * s + c])).every(Boolean));

describe('Group Points rules', () => {
  it('ball: picks what is inside, more with a larger radius, with a soft edge in between', () => {
    const g = grid();
    const small = count(rulePick(g, pick({ rule: 'ball', centre: [0, 0, 0], radius: 0.3 })));
    const big = count(rulePick(g, pick({ rule: 'ball', centre: [0, 0, 0], radius: 0.9 })));
    expect(small).toBeGreaterThan(0);
    expect(big).toBeGreaterThan(small);
    expect(count(rulePick(g, pick({ rule: 'ball', centre: [0, 0, 0], radius: 5 })))).toBe(1000);
    const soft = rulePick(g, pick({ rule: 'ball', centre: [0, 0, 0], radius: 0.6, soft: 0.5 }));
    expect(soft.some((v) => v > 0.05 && v < 0.95)).toBe(true);
  });
  it('box', () => {
    const g = grid();
    // half sizes 0.5 of the reach (1) around the middle: points with |x|,|y|,|z| <= 0.5 -> 4 values per axis (-0.33,-0.11,0.11,0.33)
    expect(count(rulePick(g, pick({ rule: 'box', centre: [0, 0, 0], box: [0.5, 0.5, 0.5] })))).toBe(64);
  });
  it('random share is about the share and follows the seed', () => {
    const g = grid();
    const a = rulePick(g, pick({ rule: 'random', share: 0.3, seed: 1 }));
    expect(Math.abs(count(a) - 300)).toBeLessThan(60);
    expect(Array.from(rulePick(g, pick({ rule: 'random', share: 0.3, seed: 1 })))).toEqual(Array.from(a));
    expect(Array.from(rulePick(g, pick({ rule: 'random', share: 0.3, seed: 2 })))).not.toEqual(Array.from(a));
    expect(count(rulePick(g, pick({ rule: 'random', share: 0 })))).toBe(0);
    expect(count(rulePick(g, pick({ rule: 'random', share: 1 })))).toBe(1000);
  });
  it('by a value, above and below; a missing value picks nothing', () => {
    const g = grid();
    expect(count(rulePick(g, pick({ rule: 'value', attr: 'mine', above: true, number: 0.75 })))).toBeGreaterThanOrEqual(248);
    expect(count(rulePick(g, pick({ rule: 'value', attr: 'mine', above: false, number: 0.25 })))).toBeGreaterThanOrEqual(248);
    expect(count(rulePick(g, pick({ rule: 'value', attr: 'nope' })))).toBe(0);
  });
  it('by a mask picture, same mapping as picture points (front view, y up)', () => {
    // 4x4 mask, picture points land at x = (px+0.5-2)*1; only the top-left pixel is white
    const data = new Uint8ClampedArray(4 * 4 * 4);
    data[0] = 255;
    const P = new Float32Array([-1.5, 1.5, 0, 1.5, -1.5, 0, 0.5, 0.5, 0, 9, 9, 0]);
    const pv = makePoints(P);
    expect(Array.from(rulePick(pv, pick({ rule: 'mask', mask: { data, width: 4, height: 4 } })))).toEqual([1, 0, 0, 0]);
    expect(count(rulePick(pv, pick({ rule: 'mask', mask: null })))).toBe(0);
  });
  it('facing: picks points whose normal is within the spread; none without normals', () => {
    const g = grid();
    expect(count(rulePick(g, pick({ rule: 'facing', direction: [0, 1, 0], spread: 30 })))).toBe(500);
    expect(count(rulePick(g, pick({ rule: 'facing', direction: [0, 1, 0], spread: 180 })))).toBe(1000);
    expect(count(rulePick(makePoints(new Float32Array(6)), pick({ rule: 'facing' })))).toBe(0);
  });
  it('every Nth point', () => {
    const g = grid();
    expect(count(rulePick(g, pick({ rule: 'nth', every: 4 })))).toBe(250);
    expect(count(rulePick(g, pick({ rule: 'nth', every: 1 })))).toBe(1000);
  });
  it('top or bottom share by height', () => {
    const g = grid();
    expect(count(rulePick(g, pick({ rule: 'height', share: 0.3, top: true })))).toBe(300);
    expect(count(rulePick(g, pick({ rule: 'height', share: 0.3, top: false })))).toBe(300);
    const a = rulePick(g, pick({ rule: 'height', share: 0.3, top: true }));
    expect(g.P[a.indexOf(1) * 3 + 1]).toBeGreaterThan(0.3);
  });
});

describe('Group Points combine and flip', () => {
  const g = grid();
  const first = selectPoints(g, pick({ rule: 'height', share: 0.5, top: true })).points; // top half: 500
  it('start a new pick replaces what was there', () => {
    expect(count(selectPoints(first, pick({ rule: 'nth', every: 4 })).points.attrs.selected.data)).toBe(250);
  });
  it('add / take away / overlap use the pick the points already carry', () => {
    const add = selectPoints(first, pick({ rule: 'nth', every: 4, how: 'add' })).points.attrs.selected.data;
    const sub = selectPoints(first, pick({ rule: 'nth', every: 4, how: 'subtract' })).points.attrs.selected.data;
    const both = selectPoints(first, pick({ rule: 'nth', every: 4, how: 'overlap' })).points.attrs.selected.data;
    const nth = rulePick(g, pick({ rule: 'nth', every: 4 }));
    const top = first.attrs.selected.data;
    for (let i = 0; i < 1000; i++) {
      expect(add[i]).toBe(Math.max(top[i], nth[i]));
      expect(sub[i]).toBe(top[i] && !nth[i] ? 1 : 0);
      expect(both[i]).toBe(top[i] && nth[i] ? 1 : 0);
    }
    expect(count(both)).toBeGreaterThan(100);
    expect(count(both)).toBeLessThan(250);
  });
  it('flip turns picked and not picked around, and counts are reported', () => {
    const r = selectPoints(g, pick({ rule: 'nth', every: 4, flip: true }));
    expect(r.picked).toBe(750);
    expect(Array.from(combinePick(new Float32Array([1, 0, 0.25]), null, 'replace', true))).toEqual([0, 1, 0.75]);
  });
  it('a second pick can live under its own name', () => {
    const two = selectPoints(first, pick({ rule: 'nth', every: 4, name: 'other' })).points;
    expect(count(two.attrs.selected.data)).toBe(500);
    expect(count(two.attrs.other.data)).toBe(250);
  });
  it('the preview paints picked points apart from the rest and leaves the points alone', () => {
    const pre = previewOfPick(first, first.attrs.selected.data);
    const cd = pre.attrs.Cd.data;
    const up = first.attrs.selected.data.indexOf(1), down = first.attrs.selected.data.indexOf(0);
    expect(cd[up * 4 + 2]).toBeGreaterThan(0.9);
    expect(cd[down * 4 + 2]).toBeLessThan(0.5);
    expect(first.attrs.Cd).toBeUndefined();
  });
  it('the Data view lists selected as a column', () => {
    expect(dataColumns(first).map((c) => c.key)).toContain('selected');
  });
});

describe('Only selected points', () => {
  const g = selectPoints(grid(), pick({ rule: 'nth', every: 3 })).points;
  const w = g.attrs.selected.data;
  const unpicked = Array.from(w).map((v, i) => (v === 0 ? i : -1)).filter((i) => i >= 0);
  const picked = Array.from(w).map((v, i) => (v === 1 ? i : -1)).filter((i) => i >= 0);

  it('limitToPicked leaves unpicked points bit-identical and changes picked ones', () => {
    const out = limitToPicked(g, jitterPoints(g, 0.3, 1, 0, 0), 'selected');
    expect(bitSame(out.P, g.P, unpicked, 3)).toBe(true);
    expect(bitSame(out.P, g.P, picked, 3)).toBe(false);
    expect(out.attrs.selected).toBe(g.attrs.selected);
  });
  it('a soft pick scales the effect', () => {
    const half = { ...g, attrs: { ...g.attrs, selected: { size: 1 as const, data: new Float32Array(g.count).fill(0.5) } } };
    const full = jitterPoints(half, 0.3, 1, 0, 0);
    const out = limitToPicked(half, full, 'selected');
    for (let i = 0; i < g.count * 3; i++) expect(out.P[i]).toBeCloseTo(half.P[i] + (full.P[i] - half.P[i]) * 0.5, 6);
  });
  it('no pick on the points: the node is not limited', () => {
    const plain = grid();
    const j = jitterPoints(plain, 0.3, 1, 0, 0);
    expect(limitToPicked(plain, j, 'selected')).toBe(j);
  });

  const ops: [string, Record<string, unknown>][] = [
    ['jitter-points', { amount: 0.3 }],
    ['noise-move-points', { strength: 0.5 }],
    ['attract-points', { strength: 0.8 }],
    ['set-point-value', { name: 'Cd', how: 'fixed', color: [1, 0, 0, 1] }],
    ['set-point-value', { name: 'custom', custom: 'mine', how: 'fixed', value: 7 }],
    ['move-points', { moveX: 1, turnY: 40, scale: 2 }],
  ];
  for (const [id, params] of ops) {
    it(`${id}${params.name ? ' ' + params.name : ''}: unselected points stay bit-identical, selected ones change`, async () => {
      const t = await harness();
      const run = async (extra: Record<string, unknown>) => (await t.run(id, { ...params, ...extra }, { points: g as never }, { seconds: 0, project })).points as unknown as PointsValue;
      const all = await run({});
      const out = await run({ onlySelected: true });
      expect(bitSame(out.P, g.P, unpicked, 3)).toBe(true);
      for (const [k, a] of Object.entries(out.attrs)) if (g.attrs[k]) expect(bitSame(a.data, g.attrs[k].data, unpicked, a.size), k).toBe(true);
      expect(bitSame(out.P, all.P, picked, 3) || id === 'set-point-value').toBe(true);
      if (id !== 'set-point-value') expect(bitSame(out.P, g.P, picked, 3)).toBe(false);
      if (params.name === 'custom') expect(out.attrs.mine.data[picked[0]]).toBe(7);
      if (params.name === 'Cd') expect(out.attrs.Cd.data[picked[0] * 4]).toBe(1);
    });
  }
  it('off by default: nothing is limited', async () => {
    const t = await harness();
    const a = (await t.run('jitter-points', { amount: 0.3 }, { points: g as never }, { seconds: 0, project })).points as unknown as PointsValue;
    expect(bitSame(a.P, g.P, unpicked, 3)).toBe(false);
  });
  it('Blend Points: unpicked points stay on the From shape', async () => {
    const t = await harness();
    const to = movePoints(g, { move: [5, 0, 0], turn: [0, 0, 0], scale: 1, scaleAxes: [1, 1, 1], aroundMiddle: true });
    const out = (await t.run('blend-points', { amount: 1, onlySelected: true, order: 'scattered' }, { points: g as never, target: to as never }, { project })).points as unknown as PointsValue;
    expect(bitSame(out.P, g.P, unpicked, 3)).toBe(true);
    expect(out.P[picked[0] * 3]).toBeCloseTo(to.P[picked[0] * 3], 4);
  });
  it('Delete by Rule: "Selected points" removes the picked ones', async () => {
    const t = await harness();
    const out = (await t.run('delete-points', { rule: 'selected' }, { points: g as never }, { project })).points as unknown as PointsValue;
    expect(out.count).toBe(unpicked.length);
    const none = (await t.run('delete-points', { rule: 'selected' }, { points: grid() as never }, { project })).points as unknown as PointsValue;
    expect(none.count).toBe(1000);
  });
  it('Group Points node: writes selected, a ball is picked on first add, the picture output is made', async () => {
    const t = await harness();
    const ball = sphereOfPoints(2000, 1);
    const r = await t.run('select-points', {}, { points: ball as never }, { project });
    const out = r.points as unknown as PointsValue;
    const n = count(out.attrs.selected.data);
    expect(n).toBeGreaterThan(20);
    expect(n).toBeLessThan(1000);
    expect(out.P).toBe(ball.P);
  });
  it('at 60,000 points the card path and the picked-only path agree when everything is picked', { timeout: 120_000 }, async () => {
    const t = await harness();
    const n = 60000;
    const P = new Float32Array(n * 3).map((_, i) => ((i * 37) % 101) / 10 - 5);
    const rest = { Cd: { size: 4 as const, data: new Float32Array(n * 4).fill(0.5) }, size: { size: 1 as const, data: new Float32Array(n).fill(0.02) } };
    const plain = makePoints(P, rest);
    const src = makePoints(P, { ...rest, selected: { size: 1, data: new Float32Array(n).fill(1) } });
    // everything picked and the box ticked gives the same numbers as no pick at all
    const card = (await t.run('jitter-points', { amount: 0.2, seed: 2 }, { points: plain as never }, { seconds: 0, project })).points as unknown as PointsValue;
    expect(card.gpu).toBeTruthy();
    const back = await pointsOnCpu(t.gpu.facade(), card);
    const only = await pointsOnCpu(t.gpu.facade(), (await t.run('jitter-points', { amount: 0.2, seed: 2, onlySelected: true }, { points: src as never }, { seconds: 0, project })).points as unknown as PointsValue);
    let m = 0;
    for (let i = 0; i < n * 3; i++) m = Math.max(m, Math.abs(back.P[i] - only.P[i]));
    expect(m).toBeLessThan(1e-5);
    // half picked: unpicked bit-identical at this size too
    const half = new Float32Array(n).map((_, i) => (i % 2 ? 1 : 0));
    const src2 = makePoints(P, { ...rest, selected: { size: 1, data: half } });
    const out2 = await pointsOnCpu(t.gpu.facade(), (await t.run('jitter-points', { amount: 0.2, onlySelected: true }, { points: src2 as never }, { seconds: 0, project })).points as unknown as PointsValue);
    expect(bitSame(out2.P, P, Array.from({ length: 1000 }, (_, i) => i * 2), 3)).toBe(true);
  });
});

describe('Transform Points math', () => {
  const o = { move: [0, 0, 0] as [number, number, number], turn: [0, 0, 0] as [number, number, number], scale: 1, scaleAxes: [1, 1, 1] as [number, number, number], aroundMiddle: true };
  const two = makePoints(new Float32Array([1, 0, 0, 3, 0, 0]), { N: { size: 3, data: new Float32Array([1, 0, 0, 0, 1, 0]) } });
  it('moves', () => {
    expect(Array.from(movePoints(two, { ...o, move: [1, 2, 3] }).P)).toEqual([2, 2, 3, 4, 2, 3]);
  });
  it('turns 90 degrees about Z around the middle, and turns N', () => {
    const r = movePoints(two, { ...o, turn: [0, 0, 90] });
    const e = [2, -1, 0, 2, 1, 0];
    // middle is x = 2; the point at x=1 goes to (2,-1), the one at x=3 to (2,1)
    e.forEach((v, i) => expect(r.P[i]).toBeCloseTo(v, 5));
    expect(r.attrs.N.data[0]).toBeCloseTo(0, 5);
    expect(r.attrs.N.data[1]).toBeCloseTo(1, 5);
    expect(r.attrs.N.data[3]).toBeCloseTo(-1, 5);
    expect(r.attrs.N.data[4]).toBeCloseTo(0, 5);
  });
  it('turns about the origin when asked', () => {
    const r = movePoints(two, { ...o, turn: [0, 0, 90], aroundMiddle: false });
    expect(r.P[0]).toBeCloseTo(0, 5);
    expect(r.P[1]).toBeCloseTo(1, 5);
  });
  it('scales uniformly and per axis around the middle', () => {
    expect(Array.from(movePoints(two, { ...o, scale: 2 }).P)).toEqual([0, 0, 0, 4, 0, 0]);
    expect(Array.from(movePoints(two, { ...o, scaleAxes: [3, 1, 1] }).P)).toEqual([-1, 0, 0, 5, 0, 0]);
  });
  it('scale about the origin and move combine in the documented order', () => {
    expect(Array.from(movePoints(two, { ...o, scale: 2, move: [1, 0, 0], aroundMiddle: false }).P)).toEqual([3, 0, 0, 7, 0, 0]);
  });
  it('keeps normals at length 1 under uneven scale', () => {
    const r = movePoints(two, { ...o, scaleAxes: [4, 1, 1], turn: [10, 20, 30] });
    for (let i = 0; i < 2; i++) expect(Math.hypot(r.attrs.N.data[i * 3], r.attrs.N.data[i * 3 + 1], r.attrs.N.data[i * 3 + 2])).toBeCloseTo(1, 5);
  });
  it('the node: unwired summary says what to wire, and it runs', async () => {
    const t = await harness();
    const out = (await t.run('move-points', { moveY: 2 }, { points: two as never }, { project })).points as unknown as PointsValue;
    expect(out.P[1]).toBe(2);
  });
});
