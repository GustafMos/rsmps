/** Simulate Points, "Born from" (and Slow down / Pull into shape) with a source that changes: the simulation keeps running and uses the current data. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineNode } from '../../define';
import { addNode, connect, createGraph } from '../../graph';
import { makePoints } from '../../lib/points';
import { gpuPointsTextures, pointsOnCpu, pointsToGpu } from '../../lib/points-gpu';
import { runPointsCache } from '../../lib/points-sim/cache';
import { clearPointsRuns } from '../../lib/points-sim/run';
import { PackedPlayer, PointsSolver } from '../../lib/points-sim/solver';
import { harness, type Harness } from '../../testing';
import type { GraphDoc, PointsValue } from '../../types';
import { specOf } from './simulate-points.node';

/** Where the "camera" sees the source now (it changes without any setting changing). */
let liveX = 0;
let liveEmpty = false;
let liveN = 4;

const dots = (x: number, n = 4) => {
  const P = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) P[i * 3] = x + i * 0.001;
  return makePoints(P, { size: { size: 1, data: new Float32Array(n).fill(0.1) }, Cd: { size: 4, data: new Float32Array(n * 4).fill(1) } });
};
/** Points that stand at x = `at` and move `move` units a second. `card`: they live on the graphics card only. */
const moving = defineNode({
  id: 'test-dots',
  title: 'dots',
  category: 'input',
  description: 'points that may move',
  inputs: {},
  outputs: { points: { type: 'points' } },
  params: {
    at: { type: 'number', default: 0, label: 'At' },
    move: { type: 'number', default: 0, label: 'Move' },
    card: { type: 'bool', default: false, label: 'Card' },
    n: { type: 'number', default: 4, label: 'Count' },
  },
  render: (ctx) => {
    const v = dots(ctx.params.at + (ctx.params.move ? ctx.params.move * ctx.time.seconds : 0), ctx.params.n);
    if (!ctx.params.card) return { points: v };
    const g = pointsToGpu(ctx.gpu, v);
    return { points: { kind: 'points', count: g.count, P: new Float32Array(0), attrs: {}, gpu: g.gpu } as PointsValue };
  },
});
const liveDots = defineNode({
  id: 'test-live-dots',
  title: 'live dots',
  category: 'input',
  description: 'points from a live source',
  inputs: {},
  outputs: { points: { type: 'points' } },
  params: { liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false } },
  render: () => ({ points: liveEmpty ? makePoints(new Float32Array(0)) : dots(liveX, liveN) }),
});
/** A picture, white on the left or right half, from a live source or moving with time. */
const half = (id: string, live: boolean) =>
  defineNode({
    id,
    title: id,
    category: 'input',
    description: 'a bright half',
    inputs: {},
    outputs: { image: { type: 'image' } },
    params: live ? { liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false } } : ({} as never),
    render: (ctx) => ({ image: ctx.gpu.pass({ label: id, size: ctx.canvas, uniforms: { on: live ? (liveX > 0 ? 1 : 0) : ctx.time.seconds > 0.5 ? 1 : 0 }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(vec3f(u.on), 1.0); }' }) }),
  });

// born at 30 a second on the emitter, at rest, never dying: a point stays where it was born
const PARAMS = { born: 'rate', rate: 300, life: 100, lifeSpread: 0, maxPoints: 2000, speed: 0, randomSpeed: 0, gravity: 0, drag: 0, swirl: 0, floorOn: false, flowing: false };

function graph(h: Harness, source: string, sp: Record<string, unknown> = {}, simParams: Record<string, unknown> = {}, port = 'points') {
  let g = createGraph();
  g.project = { ...g.project, width: 64, height: 64, fps: 30, duration: 10, loop: false };
  const a = addNode(g, h.registry, source, { x: 0, y: 0 }, sp);
  const b = addNode(a.graph, h.registry, 'simulate-points', { x: 300, y: 0 }, { ...PARAMS, ...simParams });
  const out = port === 'points' || port === 'shape' ? 'points' : 'image';
  g = connect(b.graph, h.registry, { node: a.node.id, port: out }, { node: b.node.id, port });
  return { g, sim: b.node.id, src: a.node.id };
}
let tick = 0;
const ticked = (g: GraphDoc, src: string): GraphDoc => ({ ...g, nodes: g.nodes.map((n) => (n.id === src ? { ...n, params: { ...n.params, liveTick: String(++tick) } } : n)) });
const set = (g: GraphDoc, id: string, params: Record<string, unknown>): GraphDoc => ({ ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, ...params } } : n)) });

async function state(h: Harness, g: GraphDoc, sim: string, frame: number) {
  const v = (await h.evalGraph(g, sim, { seconds: frame / 30 })) as PointsValue;
  const c = await pointsOnCpu(h.gpu.facade(), v);
  const size = c.attrs.size.data as Float32Array;
  const xs: number[] = [];
  for (let i = 0; i < size.length; i++) if (size[i] > 0) xs.push(c.P[i * 3]);
  return { P: c.P, size, xs };
}
const near = (xs: number[], x: number) => xs.filter((v) => Math.abs(v - x) < 0.1).length;
const bytes = (a: Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const fresh = async () => {
  const h = await harness([moving, liveDots, half('test-half-live', true), half('test-half-moving', false)]);
  clearPointsRuns(h.gpu.device);
  liveX = 0;
  liveEmpty = false;
  liveN = 4;
  return h;
};
let steps = 0;
function countSteps() {
  steps = 0;
  const real = PointsSolver.prototype.advance;
  vi.spyOn(PointsSolver.prototype, 'advance').mockImplementation(function (this: PointsSolver, n: number) {
    steps += Math.max(0, n);
    return real.call(this, n);
  });
}
afterEach(() => vi.restoreAllMocks());

describe('simulate-points: a source that changes', () => {
  it('live: one step per frame, old points stay, new ones are born where the source is now', { timeout: 180_000 }, async () => {
    const h = await fresh();
    const { g, sim, src } = graph(h, 'test-live-dots', {}, { speed: 0, gravity: 0, flowing: true, life: 2 });
    countSteps();
    liveX = -1;
    for (let f = 0; f <= 30; f++) await state(h, ticked(g, src), sim, f);
    expect(steps).toBe(60 + 30); // the warm-up once, then a step a frame
    liveX = 1;
    let s = await state(h, ticked(g, src), sim, 31);
    for (let f = 32; f <= 45; f++) s = await state(h, ticked(g, src), sim, f);
    expect(steps).toBe(60 + 45);
    expect(near(s.xs, -1)).toBeGreaterThan(400);
    expect(near(s.xs, 1)).toBeGreaterThan(130);
    expect(near(s.xs, 1)).toBeLessThan(160);
  });

  it('live: an empty picture makes no new points (no fountain) and keeps the old ones', { timeout: 180_000 }, async () => {
    const h = await fresh();
    const { g, sim, src } = graph(h, 'test-live-dots');
    liveX = -1;
    for (let f = 0; f <= 15; f++) await state(h, ticked(g, src), sim, f);
    liveEmpty = true;
    let s = await state(h, ticked(g, src), sim, 16);
    for (let f = 17; f <= 30; f++) s = await state(h, ticked(g, src), sim, f);
    expect(near(s.xs, -1)).toBe(s.xs.length);
    expect(s.xs.length).toBe(150);
  });

  it('live: a source with more points than before gets bigger buffers only when it has to', { timeout: 180_000 }, async () => {
    const h = await fresh();
    const { g, sim, src } = graph(h, 'test-live-dots');
    const grow = vi.spyOn(h.gpu, 'createBuffer');
    const made = () => grow.mock.calls.filter((c) => String(c[0].label).startsWith('points-sim emitter')).length;
    liveX = -1;
    for (let f = 0; f <= 10; f++) await state(h, ticked(g, src), sim, f);
    expect(made()).toBe(6); // made empty, then once for the first points
    liveX = 1;
    liveN = 3000;
    for (let f = 11; f <= 20; f++) await state(h, ticked(g, src), sim, f);
    liveN = 2500;
    const s = await state(h, ticked(g, src), sim, 30);
    expect(made()).toBe(9);
    // born on the 3000 new points, which are spread from x = 1 to x = 4
    expect(s.xs.filter((x) => x > 1.5).length).toBeGreaterThan(100);
  });

  it('a changed setting of the node or upstream still starts over', { timeout: 180_000 }, async () => {
    const h = await fresh();
    const { g, sim, src } = graph(h, 'test-dots', { at: -1 });
    countSteps();
    for (let f = 0; f <= 20; f++) await state(h, g, sim, f);
    expect(steps).toBe(20);
    const s = await state(h, set(g, src, { at: 1 }), sim, 20);
    expect(steps).toBe(40);
    expect(near(s.xs, 1)).toBe(s.xs.length);
    await state(h, set(set(g, src, { at: 1 }), sim, { rate: 600 }), sim, 20);
    expect(steps).toBe(60);
  });

  it('a moving source: scrub equals play, and points are born along its path', { timeout: 240_000 }, async () => {
    const h = await fresh();
    const { g, sim } = graph(h, 'test-dots', { move: 1 });
    const at: Record<number, Float32Array> = {};
    let s = await state(h, g, sim, 0);
    for (let f = 1; f <= 100; f++) {
      s = await state(h, g, sim, f);
      if (f === 30 || f === 100) at[f] = s.P;
    }
    expect(near(s.xs, 0.5)).toBeGreaterThan(20);
    expect(near(s.xs, 3)).toBeGreaterThan(20);
    expect(bytes((await state(h, g, sim, 30)).P).equals(bytes(at[30]))).toBe(true);
    clearPointsRuns(h.gpu.device);
    h.engine.clear();
    let r = await h.engine.evaluate({ graph: g, node: sim, seconds: 100 / 30 });
    expect(r.provisional?.get(sim)).toMatch(/Catching up/);
    for (let i = 0; i < 5 && r.provisional; i++) r = await h.engine.evaluate({ graph: g, node: sim, seconds: 100 / 30 });
    const jumped = await pointsOnCpu(h.gpu.facade(), r.value as PointsValue);
    expect(bytes(jumped.P).equals(bytes(at[100]))).toBe(true);
  });

  it('All at the start with a moving source: a rebuild takes the source of the start', { timeout: 180_000 }, async () => {
    const h = await fresh();
    const { g, sim } = graph(h, 'test-dots', { move: 1 }, { born: 'start', amount: 50 });
    const first = await state(h, g, sim, 0);
    const later = await state(h, g, sim, 60);
    expect(near(later.xs, 0)).toBe(50);
    expect(bytes((await state(h, g, sim, 0)).P).equals(bytes(first.P))).toBe(true);
  });

  it('a still source: same bytes on the card as from the processor, read once', { timeout: 180_000 }, async () => {
    const h = await fresh();
    const a = graph(h, 'test-dots', { at: 0.5, n: 5000 }, { speed: 1, randomSpeed: 1 });
    const cpu = await state(h, a.g, a.sim, 30);
    clearPointsRuns(h.gpu.device);
    h.engine.clear();
    const b = graph(h, 'test-dots', { at: 0.5, n: 5000, card: true }, { speed: 1, randomSpeed: 1 });
    const card = await state(h, b.g, b.sim, 30);
    expect(card.xs.length).toBe(300);
    expect(bytes(card.P).equals(bytes(cpu.P))).toBe(true);
    expect(bytes(card.size).equals(bytes(cpu.size))).toBe(true);
  });

  it('Cache simulation with a moving source stores what live play shows', { timeout: 240_000 }, async () => {
    const h = await fresh();
    const { g, sim, src } = graph(h, 'test-dots', { move: 1 });
    const chunks: Uint32Array[] = [];
    const job = {
      frames: 40,
      fps: 30,
      gpu: { device: h.gpu.device, read: (img: never, straight?: boolean) => h.gpu.read(img, straight) },
      yield: async () => undefined,
      progress: () => undefined,
      store: { array: (_n: string, a: Uint32Array) => void chunks.push(a) },
      pull: async (name: string, at: { frame: number }) => ({ value: name === 'points' ? await h.evalGraph(g, src, { seconds: at.frame / 30, quality: 'final' }) : null, release: () => undefined }),
    } as never;
    await runPointsCache(job, specOf(PARAMS, 30), 'sig');
    let live = await state(h, g, sim, 0);
    for (let f = 1; f <= 39; f++) live = await state(h, g, sim, f);
    const player = new PackedPlayer(h.gpu.device, PARAMS.maxPoints);
    const tex = h.gpu.scoped(() => gpuPointsTextures(h.gpu.facade(), PARAMS.maxPoints, false));
    player.show(chunks[0], 39 * PARAMS.maxPoints * 3, tex);
    const back = await pointsOnCpu(h.gpu.facade(), { kind: 'points', count: PARAMS.maxPoints, P: new Float32Array(0), attrs: {}, gpu: tex });
    let worst = 0;
    for (let i = 0; i < PARAMS.maxPoints; i++) if (live.size[i] > 0) worst = Math.max(worst, Math.abs(back.P[i * 3] - live.P[i * 3]));
    expect(worst).toBeLessThan(0.005);
    player.dispose();
  });

  it.each([
    ['slow', 'test-half-live'],
    ['slow', 'test-half-moving'],
    ['shape', 'test-live-dots'],
    ['shape', 'test-dots'],
  ])('%s from %s: no restart, and the current data is used', { timeout: 240_000 }, async (port, source) => {
    const h = await fresh();
    const live = source.includes('live');
    const { g, sim, src } = graph(h, source, port === 'shape' && !live ? { move: 1 } : {}, { born: 'start', amount: 50, speed: 1, leaveEdge: false, slowHold: 1, shapePull: 1 }, port);
    countSteps();
    liveX = 0;
    let s = await state(h, live ? ticked(g, src) : g, sim, 0);
    for (let f = 1; f <= 14; f++) s = await state(h, live ? ticked(g, src) : g, sim, f);
    const before = s;
    liveX = 2;
    for (let f = 15; f <= 60; f++) s = await state(h, live ? ticked(g, src) : g, sim, f);
    expect(steps).toBe(60);
    const meanX = (v: typeof s) => v.xs.reduce((a, b) => a + b, 0) / v.xs.length;
    const moved = (a: typeof s, b: typeof s) => a.P.reduce((m, v, i) => m + Math.abs(v - b.P[i]), 0);
    if (port === 'shape') expect(meanX(s)).toBeGreaterThan(1.5);
    else {
      // points fly free while the picture is black and are held once it turns bright
      const last = await state(h, live ? ticked(g, src) : g, sim, 75);
      expect(moved(last, s)).toBeLessThan(moved(s, before) / 10);
    }
  });
});
