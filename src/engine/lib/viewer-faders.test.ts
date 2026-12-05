import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, connect, createGraph, validateGraph } from '../graph';
import { registerBuiltins } from '../nodes';
import { addFader, fadeBetweenSources, faderRange, faderViews, hasFader, parseFaders, pruneFaders, removeFader, removeFaderOf } from './viewer-faders';

const registry = new Registry();
registerBuiltins(registry);

function twoIntoSwitch() {
  let g = createGraph('t');
  const a = addNode(g, registry, 'solid', { x: 0, y: 0 });
  g = a.graph;
  const b = addNode(g, registry, 'solid', { x: 0, y: 200 });
  g = b.graph;
  const sw = addNode(g, registry, 'switch', { x: 300, y: 0 });
  g = sw.graph;
  const out = addNode(g, registry, 'image-out', { x: 600, y: 0 });
  g = out.graph;
  g = connect(g, registry, { node: a.node.id, port: 'image' }, { node: sw.node.id, port: 'images' });
  g = connect(g, registry, { node: b.node.id, port: 'image' }, { node: sw.node.id, port: 'images' });
  g = connect(g, registry, { node: sw.node.id, port: 'image' }, { node: out.node.id, port: 'image' });
  return { g, a: a.node.id, b: b.node.id, sw: sw.node.id, out: out.node.id };
}

describe('viewer faders storage', () => {
  it('adds once, removes, and leaves no empty list behind', () => {
    let g = createGraph('t');
    g = addFader(g, 'n1', 'progress');
    expect(addFader(g, 'n1', 'progress')).toBe(g);
    expect(hasFader(g, 'n1', 'progress')).toBe(true);
    expect(removeFader(g, g.faders![0].id).faders).toBeUndefined();
    expect(removeFaderOf(g, 'n1', 'progress').faders).toBeUndefined();
    expect(removeFaderOf(g, 'n1', 'other')).toBe(g);
  });
  it('parses stored data defensively', () => {
    const ok = { id: 'f1', node: 'n', param: 'p' };
    expect(parseFaders([ok, ok, { id: 'f2', node: 'n', param: 'p' }, { id: 3 }, null, { id: 'f3', node: 'n', param: 'q' }])).toEqual([ok, { id: 'f3', node: 'n', param: 'q' }]);
    expect(parseFaders('x')).toEqual([]);
  });
  it('prunes faders of deleted nodes', () => {
    const g = addFader(addFader(createGraph('t'), 'a', 'x'), 'b', 'x');
    expect(pruneFaders(g, (id) => id === 'a').faders!.map((f) => f.node)).toEqual(['a']);
    expect(pruneFaders(g, () => true)).toBe(g);
  });
  it('uses the soft range for a slider', () => {
    expect(faderRange({ min: 0, max: 400, softMax: 160 })).toEqual([0, 160]);
    expect(faderRange({ min: 2, max: 2 })).toEqual([2, 3]);
  });
  it('views a fader with its label, value and wired state', () => {
    const s = twoIntoSwitch();
    const made = fadeBetweenSources(s.g, registry, s.sw)!;
    const v = faderViews(made.root, made.level, registry);
    expect(v).toHaveLength(1);
    expect(v[0].label).toBe('Morph / Transition · Progress');
    expect(v[0].value).toBe(0);
    expect(v[0].wired).toBe(false);
  });
});

describe('Fade between sources with a fader', () => {
  it('puts a crossfade Transition where the Switch was, with the first two pictures as A and B', () => {
    const s = twoIntoSwitch();
    const made = fadeBetweenSources(s.g, registry, s.sw)!;
    const g = made.level;
    const t = g.nodes.find((n) => n.id === made.node)!;
    expect(t.type).toBe('transition');
    expect(t.params.mode).toBe('crossfade');
    expect(t.params.progress).toBe(0);
    const into = (port: string) => g.edges.find((e) => e.to.node === t.id && e.to.port === port)!.from.node;
    expect(into('a')).toBe(s.a);
    expect(into('b')).toBe(s.b);
    expect(g.edges.find((e) => e.to.node === s.out)!.from.node).toBe(t.id);
    expect(g.edges.some((e) => e.from.node === s.sw)).toBe(false);
    expect(g.nodes.some((n) => n.id === s.sw)).toBe(true);
    expect(hasFader(made.root, t.id, 'progress')).toBe(true);
    expect(validateGraph(g, registry)).toEqual([]);
  });
  it('does nothing without two pictures, or on another node', () => {
    const s = twoIntoSwitch();
    expect(fadeBetweenSources(s.g, registry, s.out)).toBeNull();
    const one = { ...s.g, edges: s.g.edges.filter((e) => e.from.node !== s.b) };
    expect(fadeBetweenSources(one, registry, s.sw)).toBeNull();
  });
});
