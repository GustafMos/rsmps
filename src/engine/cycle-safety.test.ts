/**
 * A project file from a stranger may hold a loop the editor would refuse. The engine reports "Cycle in graph" for the nodes on it instead
 * of waiting for itself, and the file loaders cut the wire that closes it. Legal loops (feedback input, delayed output, slot) stay.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { illegalCycleEdges, illegalCycleNodes, withoutIllegalCycles } from './cycles';
import { addNode, connect, createGraph } from './graph';
import { harness, type Harness } from './testing';
import { parseProjectText } from '../io/projects';
import { parseShared } from '../io/share';
import type { AnyNodeDef, Edge, GraphDoc, ImageValue } from './types';

let t: Harness;

const srcDef = (): AnyNodeDef =>
  ({ id: 'test-cs-src', title: 'src', category: 'input', description: 'test', inputs: {}, outputs: { image: { type: 'image' } }, params: {}, render: () => ({ image: t.solid(4, 4, [10, 20, 30, 255]) }) }) as unknown as AnyNodeDef;
const fxDef = (extra: Record<string, unknown> = {}, id = 'test-cs-fx'): AnyNodeDef =>
  ({
    id,
    title: id,
    category: 'color',
    description: 'test: passes its picture on',
    inputs: { image: { type: 'image' } },
    outputs: { image: { type: 'image' } },
    params: {},
    render: (ctx: any) => ({ image: ctx.in.image ?? t.solid(4, 4, [1, 2, 3, 255]) }),
    ...extra,
  }) as unknown as AnyNodeDef;
/** Pulls both of its lazy inputs at once (an honest diamond has the same node in flight twice). */
const joinDef = (): AnyNodeDef =>
  ({
    id: 'test-cs-join',
    title: 'join',
    category: 'color',
    description: 'test',
    inputs: { a: { type: 'image', lazy: true }, b: { type: 'image', lazy: true } },
    outputs: { image: { type: 'image' } },
    params: {},
    render: async (ctx: any) => {
      const [a, b] = await Promise.all([ctx.pull('a'), ctx.pull('b')]);
      return { image: a ?? b };
    },
  }) as unknown as AnyNodeDef;

beforeAll(async () => {
  t = await harness([srcDef(), fxDef(), fxDef({ feedback: true }, 'test-cs-fb'), fxDef({}, 'test-cs-delay'), joinDef()]);
});

let sizes = 0;
const fresh = (): GraphDoc => {
  const g = createGraph('cs');
  return { ...g, project: { ...g.project, width: 4 + ++sizes, height: 4, referenceSide: 4 } };
};
const add = (g: GraphDoc, type: string) => addNode(g, t.registry, type);
/** A wire made by hand, bypassing the editor's refusal (this is what a stranger's file does). */
const raw = (g: GraphDoc, from: string, to: string, toPort = 'image', fromPort = 'image'): GraphDoc => ({
  ...g,
  edges: [...g.edges, { id: `e${g.edges.length}`, from: { node: from, port: fromPort }, to: { node: to, port: toPort } } as Edge],
});

/** src -> f1 -> f2 -> f1 (illegal), plus an unrelated src2 -> g1 */
function cyclic() {
  let g = fresh();
  const s = add(g, 'test-cs-src');
  const f1 = add(s.graph, 'test-cs-fx');
  const f2 = add(f1.graph, 'test-cs-fx');
  const s2 = add(f2.graph, 'test-cs-src');
  const after = add(s2.graph, 'test-cs-fx');
  g = s2.graph === after.graph ? g : after.graph;
  g = raw(g, s.node.id, f1.node.id);
  g = raw(g, f1.node.id, f2.node.id);
  g = raw(g, f2.node.id, f1.node.id);
  g = raw(g, f1.node.id, after.node.id); // downstream of the loop
  const free = add(g, 'test-cs-fx');
  g = raw(free.graph, s2.node.id, free.node.id);
  return { g, f1: f1.node.id, f2: f2.node.id, after: after.node.id, free: free.node.id };
}

describe('an illegal loop in the document', () => {
  it('the engine reports "Cycle in graph" on both nodes and does not hang; an unrelated node still renders', async () => {
    const { g, f1, f2, after, free } = cyclic();
    for (const id of [f1, f2]) {
      const r = await t.engine.evaluate({ graph: g, node: id, port: 'image', seconds: 0 });
      expect(r.errors.get(id)).toBe('Cycle in graph');
    }
    const down = await t.engine.evaluate({ graph: g, node: after, port: 'image', seconds: 0 });
    expect(down.errors.get(f1)).toBe('Cycle in graph');
    // the consumer ran with nothing on its input (the normal "input failed" behaviour: this test node then draws its fallback)
    expect([...(await t.pixels(down.value as ImageValue)).at(0, 0)]).toEqual([1, 2, 3, 255]);
    const ok = await t.engine.evaluate({ graph: g, node: free, port: 'image', seconds: 0 });
    expect(ok.errors.size).toBe(0);
    expect([...(await t.pixels(ok.value as ImageValue)).at(0, 0)]).toEqual([10, 20, 30, 255]);
  }, 20000);

  it('an honest diamond pulled in parallel reports nothing', async () => {
    let g = fresh();
    const d = add(g, 'test-cs-src');
    const l = add(d.graph, 'test-cs-fx');
    const r = add(l.graph, 'test-cs-fx');
    const top = add(r.graph, 'test-cs-join');
    g = top.graph;
    g = connect(g, t.registry, { node: d.node.id, port: 'image' }, { node: l.node.id, port: 'image' });
    g = connect(g, t.registry, { node: d.node.id, port: 'image' }, { node: r.node.id, port: 'image' });
    g = connect(g, t.registry, { node: l.node.id, port: 'image' }, { node: top.node.id, port: 'a' });
    g = connect(g, t.registry, { node: r.node.id, port: 'image' }, { node: top.node.id, port: 'b' });
    expect(illegalCycleNodes(g, t.registry).size).toBe(0);
    const res = await t.engine.evaluate({ graph: g, node: top.node.id, port: 'image', seconds: 0 });
    expect(res.errors.size).toBe(0);
    expect(res.value).toBeTruthy();
  }, 20000);

  it('finds the nodes and the one back wire', () => {
    const { g, f1, f2 } = cyclic();
    expect([...illegalCycleNodes(g, t.registry)].sort()).toEqual([f1, f2].sort());
    expect(illegalCycleEdges(g, t.registry).length).toBe(1);
  });

  it('a self-wire is a loop too', () => {
    let g = fresh();
    const f = add(g, 'test-cs-fx');
    g = raw(f.graph, f.node.id, f.node.id);
    expect([...illegalCycleNodes(g, t.registry)]).toEqual([f.node.id]);
  });

  it('opening a project file: the loop wire is gone, the note is there, the rest is kept', () => {
    const { g } = cyclic();
    const notes: string[] = [];
    const opened = parseProjectText(JSON.stringify(g), 'x.json', { registry: t.registry, notes });
    expect(opened.edges.length).toBe(g.edges.length - 1);
    expect(illegalCycleNodes(opened, t.registry).size).toBe(0);
    expect(notes).toEqual(['1 wire that formed a loop was removed']);
    expect(opened.nodes.length).toBe(g.nodes.length);
  });

  it('opening a share file or link does the same', () => {
    const { g } = cyclic();
    const { graph, report } = parseShared(JSON.parse(JSON.stringify(g)), t.registry);
    expect(graph.edges.length).toBe(g.edges.length - 1);
    expect(report.dropped).toContain('1 wire that formed a loop was removed');
  });

  it('a loop inside a group is found and cut where it is stored', async () => {
    const { makeGroup } = await import('./group');
    const { g, f1, f2 } = cyclic();
    const made = makeGroup(g, t.registry, [f1, f2]);
    expect(illegalCycleNodes(g, t.registry).size).toBe(2);
    const fixed = withoutIllegalCycles(made.graph, t.registry);
    expect(fixed.removed).toBe(1);
    const again = withoutIllegalCycles(fixed.graph, t.registry);
    expect(again.removed).toBe(0);
  });

  it('legal loops are left untouched: a feedback input and a delayed output', () => {
    let g = fresh();
    const s = add(g, 'test-cs-src');
    const fx = add(s.graph, 'test-cs-fx');
    const fb = add(fx.graph, 'test-cs-fb');
    g = raw(fb.graph, s.node.id, fx.node.id);
    g = raw(g, fx.node.id, fb.node.id); // into a feedback input
    g = raw(g, fb.node.id, fx.node.id); // and back out: read one frame later
    expect(illegalCycleNodes(g, t.registry).size).toBe(0);
    const notes: string[] = [];
    const opened = parseProjectText(JSON.stringify(g), 'x.json', { registry: t.registry, notes });
    expect(opened.edges.length).toBe(g.edges.length);
    expect(notes).toEqual([]);
  });

  it('a delayed output (Feedback "Last result") loop is left untouched', () => {
    let g = fresh();
    const s = add(g, 'test-cs-src');
    const fbk = add(s.graph, 'feedback');
    const fx = add(fbk.graph, 'test-cs-fx');
    g = raw(fx.graph, s.node.id, fbk.node.id, 'image');
    g = raw(g, fbk.node.id, fx.node.id, 'image', 'lastResult');
    g = raw(g, fx.node.id, fbk.node.id, 'loopBack');
    expect(illegalCycleNodes(g, t.registry).size).toBe(0);
    const opened = parseProjectText(JSON.stringify(g), 'x.json', { registry: t.registry, notes: [] });
    expect(opened.edges.length).toBe(g.edges.length);
  });
});
