import { describe, expect, it } from 'vitest';
import { numberEngine } from './no-gpu';
import { addNode, createGraph } from '../graph';
import { defineNode, validateDef } from '../define';
import { statefulNow } from '../engine';
import { persistPatches, withPersisted } from '../lib/persist-state';
import type { GraphDoc } from '../types';

/** A live walker: starts at params.start, moves 1 per second, and says where it is so the project can save it. */
const walker = defineNode({
  id: 'test-persist/walker',
  title: 'Walker',
  category: 'math',
  description: 'test',
  keepsState: true,
  keepsStateIf: (project) => project.workMode === 'live',
  persistState: (state) => ({ start: (state as { x: number }).x }),
  inputs: {},
  outputs: { value: { type: 'number' } },
  params: { start: { type: 'number', default: 0, min: -1000, max: 1000 } },
  render(ctx) {
    const last = ctx.lastState<{ x: number; from: number }>();
    const from = ctx.params.start;
    // the state restarts when the params are no longer the ones it started from, or the patch it made itself
    const mine = last && (last.state.from === from || last.state.x === from);
    const x = mine ? last.state.x + (ctx.time.frame - last.frame) / ctx.time.fps : from;
    return { value: x, state: { x, from: mine ? last.state.from : from } };
  },
});

async function setup(workMode: 'live' | 'render' = 'live') {
  const t = numberEngine([walker]);
  let graph: GraphDoc = createGraph('persist');
  graph.project = { ...graph.project, fps: 10, workMode } as GraphDoc['project'];
  const added = addNode(graph, t.registry, 'test-persist/walker', { x: 0, y: 0 });
  graph = added.graph;
  const id = added.node.id;
  const at = async (g: GraphDoc, frame: number) => {
    const r = await t.engine.evaluate({ graph: g, node: id, port: 'value', seconds: frame / 10 });
    if (r.errors.size) throw new Error([...r.errors.values()].join());
    return r.value as number;
  };
  return { t, graph, id, at };
}

describe('persistState', () => {
  it('validates: a function, and keepsState is needed', () => {
    expect(validateDef(walker)).toEqual([]);
    expect(validateDef({ ...walker, keepsState: false })).toContain('persistState needs keepsState');
    expect(validateDef({ ...walker, persistState: 3 as never })).toContain('persistState must be a function');
  });

  it('lastStateOf is null before the node ran, then a copy of what it kept', async () => {
    const { t, graph, id, at } = await setup();
    expect(t.engine.lastStateOf(id)).toBeNull();
    await at(graph, 0);
    await at(graph, 20);
    const state = t.engine.lastStateOf(id) as { x: number };
    expect(state.x).toBeCloseTo(2);
    state.x = 99; // a copy: the engine's own state is untouched
    expect((t.engine.lastStateOf(id) as { x: number }).x).toBeCloseTo(2);
  });

  it('writes the patch only where it differs, only for stateful nodes', async () => {
    const { t, graph, id, at } = await setup();
    await at(graph, 0);
    await at(graph, 30);
    const patches = persistPatches(graph, t.registry, (n) => t.engine.lastStateOf(n), statefulNow);
    expect([...patches.keys()]).toEqual([id]);
    expect(patches.get(id)!.start).toBeCloseTo(3);
    const saved = withPersisted(graph, patches);
    expect(saved.nodes[0].params.start).toBeCloseTo(3);
    expect(graph.nodes[0].params.start).toBe(0); // the old graph is not touched
    // already saved: nothing more to write, and the very same graph object comes back
    expect(persistPatches(saved, t.registry, (n) => t.engine.lastStateOf(n), statefulNow).size).toBe(0);
    expect(withPersisted(saved, new Map())).toBe(saved);
  });

  it('a node that is not stateful in this work mode writes nothing', async () => {
    const { t, graph, at } = await setup('render');
    await at(graph, 0);
    await at(graph, 30);
    expect(persistPatches(graph, t.registry, (n) => t.engine.lastStateOf(n), statefulNow).size).toBe(0);
  });

  it('a broken persistState never blocks saving', async () => {
    const { t, graph, at } = await setup();
    await at(graph, 0);
    await at(graph, 10);
    t.registry.register({ ...walker, persistState: () => { throw new Error('boom'); } });
    expect(persistPatches(graph, t.registry, (n) => t.engine.lastStateOf(n), statefulNow).size).toBe(0);
  });

  it('keeps going after its own patch is written, restarts when the user changes the params', async () => {
    const { t, graph, id, at } = await setup();
    await at(graph, 0);
    expect(await at(graph, 20)).toBeCloseTo(2);
    const saved = withPersisted(graph, persistPatches(graph, t.registry, (n) => t.engine.lastStateOf(n), statefulNow));
    expect(await at(saved, 30)).toBeCloseTo(3); // its own patch: no restart
    const edited = { ...saved, nodes: saved.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, start: 50 } } : n)) };
    expect(await at(edited, 40)).toBeCloseTo(50); // the user's value: it restarts from there
  });
});
