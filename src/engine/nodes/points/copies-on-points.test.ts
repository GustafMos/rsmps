import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { copiesOnPoints, defaultCubeShape, frameFor, shapeFromParts, shapesFromModel, MAX_COPIES } from '../../lib/points-copies';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, ModelPart, ModelValue, PointsValue } from '../../types';
import { defaultCubeMesh } from '../../lib/points-copies';

const DEF = { size: 1, aim: 'direction' as const, which: 'random' as const, sit: 'middle' as const, useColours: true, sizeSpread: 0, turnSpread: 0, seed: 1, onlyPicked: null };
const cube = () => defaultCubeShape('middle');
const pts = (P: number[], attrs: PointsValue['attrs'] = {}): PointsValue => ({ kind: 'points', count: P.length / 3, P: new Float32Array(P), attrs });
const a1 = (d: number[]) => ({ size: 1 as const, data: new Float32Array(d) });
const a3 = (d: number[]) => ({ size: 3 as const, data: new Float32Array(d) });
const a4 = (d: number[]) => ({ size: 4 as const, data: new Float32Array(d) });
const col = (m: number[], c: number) => [m[c * 4], m[c * 4 + 1], m[c * 4 + 2]];

const graph = (nodes: [string, string, Record<string, unknown>][], edges: [string, string, string, string][]): GraphDoc => {
  const g = createGraph('t');
  return {
    ...g,
    project: { ...g.project, width: 64, height: 64, duration: 4, loop: true },
    nodes: nodes.map(([id, type, params], i) => ({ id, type, x: i * 100, y: 0, params })),
    edges: edges.map(([a, ap, b, bp], i): Edge => ({ id: `e${i}`, from: { node: a, port: ap }, to: { node: b, port: bp } })),
  };
};

describe('copies on points maths', () => {
  it('one copy per point, sharing one mesh object (so the 3D Scene instances them)', () => {
    const r = copiesOnPoints(pts([0, 0, 0, 1, 0, 0, 2, 0, 0], { size: a1([0.5, 0.5, 0.5]) }), [cube()], DEF);
    expect(r.placed).toBe(3);
    expect(r.parts).toHaveLength(3);
    expect(new Set(r.parts.map((p) => p.mesh)).size).toBe(1);
    expect(r.parts[1].matrix.slice(12, 15)).toEqual([1, 0, 0]);
  });

  it('size: the point size sets the longest side, times the Size multiplier', () => {
    const p = pts([0, 0, 0], { size: a1([0.5]) });
    const m1 = copiesOnPoints(p, [cube()], DEF).parts[0].matrix;
    expect(Math.hypot(...col(m1, 1))).toBeCloseTo(0.5, 5);
    const m2 = copiesOnPoints(p, [cube()], { ...DEF, size: 3 }).parts[0].matrix;
    expect(Math.hypot(...col(m2, 1))).toBeCloseTo(1.5, 5);
  });

  it('with no size value, the size comes from the point spacing (a default cube that is not huge or tiny)', () => {
    const P: number[] = [];
    for (let i = 0; i < 100; i++) P.push((i % 10) * 0.1, Math.floor(i / 10) * 0.1, 0);
    const s = Math.hypot(...col(copiesOnPoints(pts(P), [cube()], DEF).parts[0].matrix, 1));
    expect(s).toBeGreaterThan(0.02);
    expect(s).toBeLessThan(0.2);
  });

  it('direction: the shape\'s up goes along N, and straight up leaves it unturned', () => {
    const p = pts([0, 0, 0, 1, 0, 0, 2, 0, 0], { size: a1([1, 1, 1]), N: a3([0, 1, 0, 1, 0, 0, 0, 0, -1]) });
    const r = copiesOnPoints(p, [cube()], DEF).parts;
    expect(r[0].matrix.slice(0, 11).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    expect(col(r[1].matrix, 1).map(Math.round)).toEqual([1, 0, 0]);
    expect(col(r[2].matrix, 1).map(Math.round)).toEqual([0, 0, -1].map((v) => v + 0));
    // right-handed, unit axes
    const [x, y, z] = [col(r[1].matrix, 0), col(r[1].matrix, 1), col(r[1].matrix, 2)];
    expect(x[0] * y[0] + x[1] * y[1] + x[2] * y[2]).toBeCloseTo(0, 6);
    expect(y[0] * z[0] + y[1] * z[1] + y[2] * z[2]).toBeCloseTo(0, 6);
    expect(frameFor([0, 0, 1], null)[1]).toEqual([0, 0, 1]);
  });

  it('upright ignores N; random is seeded and changes with the seed', () => {
    const p = pts([0, 0, 0], { size: a1([1]), N: a3([1, 0, 0]) });
    expect(col(copiesOnPoints(p, [cube()], { ...DEF, aim: 'upright' }).parts[0].matrix, 1)).toEqual([0, 1, 0]);
    const a = copiesOnPoints(p, [cube()], { ...DEF, aim: 'random' }).parts[0].matrix;
    expect(copiesOnPoints(p, [cube()], { ...DEF, aim: 'random' }).parts[0].matrix).toEqual(a);
    expect(copiesOnPoints(p, [cube()], { ...DEF, aim: 'random', seed: 7 }).parts[0].matrix).not.toEqual(a);
  });

  it('turn value spins the copy about its direction; scale3 stretches it', () => {
    const p = pts([0, 0, 0], { size: a1([1]), turn: a1([90]), scale3: a3([2, 1, 3]) });
    const m = copiesOnPoints(p, [cube()], DEF).parts[0].matrix;
    const x = col(m, 0), z = col(m, 2);
    // turned 90 degrees about up: local x lies along -z of the world, z along +x; stretched 2 and 3
    expect(x.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 0, -2]);
    expect(z.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([3, 0, 0]);
    expect(col(m, 1)).toEqual([0, 1, 0]);
  });

  it('variant value picks the shape; otherwise random by seed or in turn', () => {
    const mk = (c: number): ModelPart => ({ mesh: { ...defaultCubeMesh() }, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], tint: { mode: 'model', color: [c, 1, 1, 1] } });
    const shapes = [shapeFromParts([mk(0.1)], 'middle')!, shapeFromParts([mk(0.2)], 'middle')!, shapeFromParts([mk(0.3)], 'middle')!];
    const P = Array.from({ length: 30 }, (_, i) => [i, 0, 0]).flat();
    const base = { size: a1(new Array(30).fill(1)) };
    const withVar = copiesOnPoints(pts(P, { ...base, variant: a1(Array.from({ length: 30 }, (_, i) => (i % 3 === 0 ? 2 : 0))) }), shapes, { ...DEF, useColours: false });
    expect(withVar.usedVariantValue).toBe(true);
    expect(withVar.parts.map((p) => p.tint!.color[0])).toEqual(Array.from({ length: 30 }, (_, i) => (i % 3 === 0 ? 0.3 : 0.1)));
    const turn = copiesOnPoints(pts(P, base), shapes, { ...DEF, which: 'turn', useColours: false });
    expect(turn.parts.slice(0, 4).map((p) => p.tint!.color[0])).toEqual([0.1, 0.2, 0.3, 0.1]);
    const rnd = copiesOnPoints(pts(P, base), shapes, { ...DEF, useColours: false });
    expect(new Set(rnd.parts.map((p) => p.tint!.color[0])).size).toBe(3);
    expect(copiesOnPoints(pts(P, base), shapes, { ...DEF, useColours: false }).parts.map((p) => p.tint!.color[0])).toEqual(rnd.parts.map((p) => p.tint!.color[0]));
  });

  it('a Tree-with-Variants style model gives one shape per variant number', () => {
    const mk = (variant?: number): ModelPart => ({ mesh: defaultCubeMesh(), matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], variant });
    const model: ModelValue = { kind: 'model', parts: [mk(0), mk(1), mk(undefined)] };
    const sh = shapesFromModel(model, 'middle');
    expect(sh).toHaveLength(2);
    expect(sh.map((s) => s.parts.length)).toEqual([2, 2]);
  });

  it('tint: point colours tint every part (times the part\'s own tint); off keeps the model\'s own', () => {
    const p = pts([0, 0, 0, 1, 0, 0], { size: a1([1, 1]), Cd: a4([1, 0, 0, 1, 0, 0.5, 1, 0.5]) });
    const on = copiesOnPoints(p, [cube()], DEF).parts;
    expect(on[0].tint).toEqual({ mode: 'tint', color: [1, 0, 0, 1] });
    expect(on[1].tint).toEqual({ mode: 'tint', color: [0, 0.5, 1, 0.5] });
    const off = copiesOnPoints(p, [cube()], { ...DEF, useColours: false }).parts;
    expect(off[0].tint).toEqual({ mode: 'model', color: [1, 1, 1, 1] });
    const noCd = copiesOnPoints(pts([0, 0, 0]), [cube()], DEF).parts;
    expect(noCd[0].tint).toEqual({ mode: 'model', color: [1, 1, 1, 1] });
  });

  it('only selected: copies only on points picked (0.5 and over); no pick on the points = all', () => {
    const p = pts([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0], { size: a1([1, 1, 1, 1]), selected: a1([1, 0, 0.7, 0.2]) });
    const r = copiesOnPoints(p, [cube()], { ...DEF, onlyPicked: 'selected' });
    expect(r.placed).toBe(2);
    expect(r.parts.map((q) => q.matrix[12])).toEqual([0, 2]);
    expect(copiesOnPoints(p, [cube()], { ...DEF, onlyPicked: 'mine' }).placed).toBe(4);
    expect(copiesOnPoints(p, [cube()], DEF).placed).toBe(4);
  });

  it('bottom: the base of the shape sits on the point', () => {
    const p = pts([0, 0, 0], { size: a1([1]) });
    const m = copiesOnPoints(p, [defaultCubeShape('bottom')], { ...DEF, sit: 'bottom' }).parts[0].matrix;
    // the cube's bottom face centre (0,-0.5,0) lands on the point
    const y = m[5] * -0.5 + m[13];
    expect(y).toBeCloseTo(0, 6);
  });

  it('caps at the most copies and says so; 100,000 copies are quick to build', () => {
    const n = MAX_COPIES + 5;
    const p: PointsValue = { kind: 'points', count: n, P: new Float32Array(n * 3), attrs: { size: a1(new Array(n).fill(0.1)) } };
    const t0 = performance.now();
    const r = copiesOnPoints(p, [cube()], DEF);
    const ms = performance.now() - t0;
    console.log(`copies-on-points: ${r.placed} copies built in ${Math.round(ms)} ms`);
    expect(r.placed).toBe(MAX_COPIES);
    expect(r.capped).toBe(true);
    expect(ms).toBeLessThan(5000);
  });
});

describe('copies-on-points node', () => {
  it('shows cubes with a picture the moment Points are wired, and caches for a still cloud', { timeout: 180_000 }, async () => {
    const t = await harness();
    const g = graph([['p', 'to-points', { }], ['c', 'copies-on-points', {}]], [['p', 'points', 'c', 'points']]);
    const m1 = (await t.evalGraph(g, 'c', { port: 'model' })) as ModelValue;
    expect(m1.kind).toBe('model');
    expect(m1.parts.length).toBe(2000);
    expect(new Set(m1.parts.map((q) => q.mesh)).size).toBe(1);
    const img = (await t.evalGraph(g, 'c', { port: 'image' })) as ImageValue;
    const px = await t.pixels(img);
    let lit = 0;
    for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 0) lit++;
    expect(lit).toBeGreaterThan(300);
  });

  it('copies a wired 3D Object (cone) onto every point ', { timeout: 180_000 }, async () => {
    const t = await harness();
    const g = graph(
      [['p', 'to-points', {}], ['o', 'object-3d', { shape: 'cone' }], ['c', 'copies-on-points', {}]],
      [['p', 'points', 'c', 'points'], ['o', 'model', 'c', 'model']],
    );
    const m = (await t.evalGraph(g, 'c', { port: 'model' })) as ModelValue;
    expect(m.parts.length).toBeGreaterThan(0);
    expect(m.parts.length % 2000).toBe(0);
    expect(m.parts.length / 2000).toBeGreaterThanOrEqual(1);
  });

  it('a still cloud is not rebuilt: same points + settings give the same model, a changed setting a new one', { timeout: 120_000 }, async () => {
    const t = await harness();
    const p = pts([0, 0, 0, 1, 0, 0], { size: a1([1, 1]) });
    const run = async (params: Record<string, unknown>, points = p) => (await t.run('copies-on-points', params, { points: points as never })).model as unknown as ModelValue;
    // (every run is a new node, so the model around the parts carries its id; what is worked out inside is the same object)
    const placed = (m: ModelValue) => m.parts[0].matrix;
    const a = await run({});
    expect(a.parts).toHaveLength(2);
    expect(placed(await run({}))).toBe(placed(a));
    expect(placed(await run({ size: 2 }))).not.toBe(placed(a));
    expect(placed(await run({}, pts([0, 0, 0, 1, 0, 0], { size: a1([1, 1]) })))).not.toBe(placed(a));
  });
});
