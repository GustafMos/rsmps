import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, connect, createGraph, setParam } from '../graph';
import { exposeParam, makeGroup } from '../group';
import { fitLoops } from '../lib/fit-loops';
import type { AnyNodeDef, GraphDoc } from '../types';
import repeat from '../nodes/time/repeat.node';

/** "Loops inside line up every ...": the shortest outer Loop length at which every loop inside fits. */

const node = (id: string, category: string, inputs: string[] = []): AnyNodeDef => ({
  id,
  title: id,
  category: category as never,
  description: id,
  inputs: Object.fromEntries(inputs.map((p) => [p, { type: 'image' }])),
  outputs: category === 'output' ? {} : { image: { type: 'image' } },
  params: {},
  render: () => ({}),
});
const registry = new Registry();
for (const d of [node('src', 'generate'), node('fx', 'filter', ['image']), node('two', 'filter', ['image', 'b']), node('out', 'output', ['image']), node('math', 'math'), repeat as unknown as AnyNodeDef]) registry.register(d);

let g: GraphDoc;
const fresh = (loop = 4) => (g = { ...createGraph('f'), project: { ...createGraph('f').project, duration: loop, loop: true } });
function add(type: string, params: Record<string, unknown> = {}) {
  const r = addNode(g, registry, type, { x: g.nodes.length * 200, y: 0 }, params);
  g = r.graph;
  return r.node.id;
}
const wire = (from: string, to: string, port = 'image', out = 'image') => (g = connect(g, registry, { node: from, port: out }, { node: to, port }));
/** src -> Repeat(params), returns the Repeat. */
function loopOf(params: Record<string, unknown>, after?: string) {
  const from = after ?? add('src');
  const r = add('repeat', params);
  wire(from, r);
  return r;
}
/** Two loops side by side into `two`. */
function pair(a: Record<string, unknown>, b: Record<string, unknown>) {
  const t = add('two');
  wire(loopOf(a), t);
  wire(loopOf(b), t, 'b');
  return t;
}
const project = () => fitLoops(g, registry, null);

describe('fit loops: the whole project', () => {
  it('3 s and 4 s line up every 12 s; a length they divide fits', () => {
    fresh(4);
    const t = pair({ length: 3 }, { length: 4 });
    const o = add('out');
    wire(t, o);
    expect(project()).toEqual({ state: 'suggest', seconds: 12, unknown: 0 });
    g = { ...g, project: { ...g.project, duration: 24 } };
    expect(project()).toEqual({ state: 'fits', unknown: 0 });
  });

  it('1.5 s and 1 s give 3 s; speed with a held length changes nothing, the old timing does', () => {
    fresh(4);
    pair({ length: 1.5 }, { length: 1 });
    expect(project()?.seconds).toBe(3);
    fresh(5);
    pair({ length: 3, speed: 2 }, { length: 4, speed: 1.5 });
    expect(project()?.seconds).toBe(12);
    fresh(5);
    pair({ length: 3, speed: 2, holdLength: false }, { length: 4, holdLength: false }); // 1.5 s and 4 s
    expect(project()?.seconds).toBe(12);
    fresh(5);
    pair({ length: 4, speed: 3, holdLength: false }, { length: 4 }); // 4/3 s and 4 s
    expect(project()?.seconds).toBe(4);
  });

  it('no loop says nothing; keep running and bypassed are ignored; a wired length is counted apart', () => {
    fresh();
    wire(add('src'), add('out'));
    expect(project()).toBeNull();
    fresh();
    pair({ length: 3, keepRunning: true }, { length: 5 });
    expect(project()?.seconds).toBe(5);
    g = { ...g, nodes: g.nodes.map((n) => (n.params.length === 5 ? { ...n, bypass: true } : n)) };
    expect(project()).toBeNull();
    fresh();
    pair({ length: 3 }, { length: 7 });
    const seven = g.nodes.find((n) => n.params.length === 7)!.id;
    const m = add('math');
    g = { ...g, edges: [...g.edges, { id: 'w', from: { node: m, port: 'image' }, to: { node: seven, port: 'length' } }] };
    expect(project()).toEqual({ state: 'suggest', seconds: 3, unknown: 1 });
  });

  it('counts what feeds an output, not a loose branch', () => {
    fresh();
    wire(loopOf({ length: 3 }), add('out'));
    loopOf({ length: 7 });
    expect(project()?.seconds).toBe(3);
  });

  it('past the field range they do not line up', () => {
    fresh();
    pair({ length: 37 }, { length: 41 }); // 1517 s
    expect(project()).toEqual({ state: 'never', unknown: 0 });
  });
});

describe('fit loops: a Repeat and a Loop Group', () => {
  it('stops at the nearest loop; the old timing and speed are converted to the outer Loop length', () => {
    fresh();
    const inner = loopOf({ length: 7 });
    const near = loopOf({ length: 3 }, inner);
    const t = add('two');
    wire(near, t);
    wire(loopOf({ length: 4 }), t, 'b');
    const outer = loopOf({ length: 10 }, t);
    expect(fitLoops(g, registry, outer)?.seconds).toBe(12);
    expect(fitLoops(g, registry, near)?.seconds).toBe(7);
    expect(fitLoops(g, registry, inner)).toBeNull();
    const at = (p: Record<string, unknown>) => Object.entries(p).reduce((acc, [k, v]) => setParam(acc, outer, k, v), g);
    expect(fitLoops(at({ speed: 2 }), registry, outer)?.seconds).toBe(6); // held: covers 6 * 2 = 12 s
    expect(fitLoops(at({ speed: 2, length: 6 }), registry, outer)?.state).toBe('fits');
    expect(fitLoops(at({ speed: 2, holdLength: false }), registry, outer)?.seconds).toBe(12);
    expect(fitLoops(at({ speed: 1.5, length: 5 }), registry, outer)?.seconds).toBe(8);
    expect(fitLoops(at({ speed: 16, length: 5 }), registry, outer)?.seconds).toBe(0.75);
    expect(fitLoops(at({ keepRunning: true }), registry, outer)).toBeNull();
  });

  it('looks inside plain groups, shown settings included', () => {
    fresh();
    const a = loopOf({ length: 3 });
    const made = makeGroup(g, registry, [a]);
    g = exposeParam(made.graph, made.group.id, a, 'length', registry);
    g = setParam(g, made.group.id, 'x1', 5);
    const t = add('two');
    wire(made.group.id, t, 'image', 'out1');
    wire(loopOf({ length: 4 }), t, 'b');
    wire(t, add('out'));
    expect(project()?.seconds).toBe(20);
  });

  it('a Loop Group takes the loops inside it and those wired into it', () => {
    fresh();
    const wired = loopOf({ length: 3 });
    const t = add('two');
    wire(wired, t);
    const inside = loopOf({ length: 4 });
    wire(inside, t, 'b');
    const src = g.edges.find((e) => e.to.node === inside)!.from.node;
    const made = makeGroup(g, registry, [t, inside, src], { kind: 'loop' });
    g = setParam(made.graph, made.group.id, 'loopSeconds', 5);
    expect(fitLoops(g, registry, made.group.id)?.seconds).toBe(12);
    // and from outside the group answers for itself
    wire(made.group.id, add('out'), 'image', 'out1');
    expect(project()?.seconds).toBe(5);
  });
});
