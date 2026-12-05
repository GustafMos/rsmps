import { describe, expect, it } from 'vitest';
import { numberEngine } from './no-gpu';
import { addNode, createGraph } from '../graph';
import { defineNode } from '../define';
import type { GraphDoc } from '../types';

const FPS = 10;

/** A counter: adds `rate` per second to what it kept. Reports the dt it saw. */
const counter = defineNode({
  id: 'test-counter',
  title: 'Counter',
  category: 'math',
  keepsState: true,
  description: 'test',
  inputs: {},
  outputs: { value: { type: 'number' }, dt: { type: 'number' }, fresh: { type: 'number' } },
  params: { rate: { type: 'number', default: 10, min: -100, max: 100 } },
  render(ctx) {
    const last = ctx.lastState<{ v: number }>();
    const dt = last ? (ctx.time.frame - last.frame) / ctx.time.fps : 0;
    const v = (last?.state.v ?? 0) + ctx.params.rate * dt;
    return { value: v, dt, fresh: last ? 0 : 1, state: { v } };
  },
});

async function setup() {
  const t = numberEngine([counter]);
  let graph: GraphDoc = createGraph('state');
  graph.project = { ...graph.project, fps: FPS };
  const added = addNode(graph, t.registry, 'test-counter', { x: 0, y: 0 });
  graph = added.graph;
  const id = added.node.id;
  const at = async (frame: number, port = 'value', rate?: number) => {
    const g = rate === undefined ? graph : { ...graph, nodes: graph.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, rate } } : n)) };
    const r = await t.engine.evaluate({ graph: g, node: id, port, seconds: frame / FPS });
    if (r.errors.size) throw new Error([...r.errors.values()].join());
    return r.value as number;
  };
  return { t, at };
}

describe('keepsState + ctx.lastState', () => {
  it('integrates across frames', async () => {
    const { at } = await setup();
    expect(await at(0)).toBe(0);
    expect(await at(1)).toBeCloseTo(1);
    expect(await at(2)).toBeCloseTo(2);
    expect(await at(3)).toBeCloseTo(3);
  });

  it('skipped frames still give the right dt', async () => {
    const { at } = await setup();
    await at(0);
    await at(1);
    expect(await at(5)).toBeCloseTo(5); // 4 frames at 10 fps = 0.4 s x 10 = 4 more
    expect(await at(5, 'dt', 11)).toBeCloseTo(0.4); // frames 1 -> 5 at 10 fps (the same frame again sees the state from before it)
  });

  it('evaluating the same frame again does not step twice', async () => {
    const { at } = await setup();
    await at(0);
    expect(await at(1, 'value', 10)).toBeCloseTo(1);
    // a changed param re-renders the same frame: the snapshot from before it is used
    expect(await at(1, 'value', 20)).toBeCloseTo(2);
    expect(await at(1, 'value', 10)).toBeCloseTo(1);
    expect(await at(2, 'value', 10)).toBeCloseTo(2);
  });

  it('going back in time starts again from the initial values', async () => {
    const { at } = await setup();
    await at(0);
    await at(4);
    expect(await at(2, 'fresh')).toBe(1);
    expect(await at(2)).toBe(0);
    expect(await at(3)).toBeCloseTo(1);
  });

  it('resetState clears what was kept', async () => {
    const { t, at } = await setup();
    await at(0);
    await at(3);
    t.engine.resetState();
    expect(await at(4, 'fresh')).toBe(1);
    expect(await at(4)).toBe(0);
  });

  it('a node without keepsState may not return state', async () => {
    const bad = defineNode({ id: 'test-bad-state', title: 'Bad', category: 'math', description: 'test', inputs: {}, outputs: { v: { type: 'number' } }, params: {}, render: () => ({ v: 1, state: { a: 1 } }) });
    const t = numberEngine([bad]);
    const g = addNode(createGraph('bad'), t.registry, 'test-bad-state', { x: 0, y: 0 });
    const r = await t.engine.evaluate({ graph: g.graph, node: g.node.id, port: 'v', seconds: 0 });
    expect([...r.errors.values()].join()).toMatch(/state/);
  });
});

describe('keepsState and the result cache', () => {
  it('a replay with identical inputs starts from the initial values, not from a cached result', async () => {
    const { t, at } = await setup();
    const first: number[] = [];
    for (let f = 1; f <= 4; f++) first.push(await at(f));
    t.engine.resetState();
    expect(await at(1, 'fresh')).toBe(1);
    expect(await at(1)).toBe(0);
    expect(await at(2)).toBeCloseTo(1); // not the 2 of the first run
  });

  it('clear() and forgetAll() forget what was kept', async () => {
    const { t, at } = await setup();
    await at(0);
    await at(3);
    t.engine.clear();
    expect(await at(4, 'fresh')).toBe(1);
    await at(5);
    t.engine.forgetAll();
    expect(await at(6, 'fresh')).toBe(1);
  });
});
