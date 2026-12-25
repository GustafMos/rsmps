import { describe, expect, it } from 'vitest';
import { defineNode, Registry } from '../define';
import { createGraph } from '../graph';
import { flattenGraph } from '../group';
import { registerBuiltins } from '../nodes';
import { bestQualityChoices, bestQualityGraph, bestNote, liveWarnings } from './work-mode';
import type { GraphDoc, NodeInstance } from '../types';
import type { ProcessStatus } from '../process';

const heavyDef = defineNode({
  id: 'heavy-test',
  title: 'Heavy Test',
  category: 'elements',
  description: 'Test node.',
  inputs: {},
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    quality: {
      type: 'enum',
      default: 'phone',
      label: 'Quality',
      options: [
        { value: 'phone', label: 'Phone-friendly' },
        { value: 'ultra', label: 'Ultra' },
      ],
    },
    look: { type: 'number', default: 1, min: 0, max: 2, label: 'Look' },
  },
  render: () => ({ image: null as never }),
  heavy: {
    best: () => ({ quality: 'ultra' }),
    liveWarning: (p) => (p.quality === 'ultra' ? 'Too slow live.' : null),
  },
});

const procDef = defineNode({
  id: 'proc-test',
  title: 'Proc Test',
  category: 'time',
  description: 'Test process node.',
  inputs: {},
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {},
  render: () => ({ image: null as never }),
  process: { title: 'Bake', standIn: 'placeholder', signature: () => 's', run: async () => undefined },
});

const registry = new Registry();
registry.register(heavyDef);
registry.register(procDef);

const node = (id: string, type: string, params: Record<string, unknown> = {}, extra: Partial<NodeInstance> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params, ...extra });
const graphOf = (nodes: NodeInstance[]): GraphDoc => ({ ...createGraph('t'), nodes });

describe('bestQualityGraph', () => {
  it('raises detail on a copy and lists it in plain words', () => {
    const g = graphOf([node('a', 'heavy-test', { quality: 'phone' })]);
    const r = bestQualityGraph(g, registry);
    expect(r.graph.nodes[0].params.quality).toBe('ultra');
    expect(g.nodes[0].params.quality).toBe('phone');
    expect(r.changes).toHaveLength(1);
    expect(r.changes[0].text).toBe('Quality: Phone-friendly → Ultra');
    expect(r.changes[0].title).toBe('Heavy Test');
  });
  it('uses the default when the param is missing, and reports nothing when already best', () => {
    expect(bestQualityGraph(graphOf([node('a', 'heavy-test')]), registry).changes[0].text).toContain('Phone-friendly → Ultra');
    expect(bestQualityGraph(graphOf([node('a', 'heavy-test', { quality: 'ultra' })]), registry).changes).toEqual([]);
  });
  it('skips bypassed nodes and nodes without heavy', () => {
    const g = graphOf([node('a', 'heavy-test', {}, { bypass: true }), node('b', 'proc-test')]);
    const r = bestQualityGraph(g, registry);
    expect(r.changes).toEqual([]);
    expect(r.graph.nodes[0].params.quality).toBeUndefined();
  });
  it('goes inside groups', () => {
    const inner = node('in1', 'heavy-test', { quality: 'phone' });
    const grp = node('g1', 'group', { kind: 'group', nodes: [inner], edges: [], inputs: [], outputs: [], exposed: [] });
    const r = bestQualityGraph(graphOf([grp]), registry);
    expect(r.changes.map((c) => c.nodeId)).toEqual(['g1/in1']);
    expect((r.graph.nodes[0].params.nodes as NodeInstance[])[0].params.quality).toBe('ultra');
    expect((grp.params.nodes as NodeInstance[])[0].params.quality).toBe('phone');
  });
});

describe('a node kept as it is', () => {
  const kept = () => node('a', 'heavy-test', { quality: 'phone' }, { keepQuality: true });
  it('is not raised and has no note, but stays in the list of choices', () => {
    const g = graphOf([kept(), node('b', 'heavy-test')]);
    const r = bestQualityGraph(g, registry);
    expect(r.graph.nodes[0].params.quality).toBe('phone');
    expect(r.changes.map((c) => c.nodeId)).toEqual(['b']);
    expect(bestNote(kept(), heavyDef)).toBeNull();
    expect(bestQualityChoices(g, registry).map((c) => [c.nodeId, c.keep])).toEqual([['a', true], ['b', false]]);
    expect(bestQualityChoices(g, registry, new Set(['b'])).map((c) => c.nodeId)).toEqual(['b']);
  });
  it('is kept inside a group and inside a Repeat too', () => {
    const grp = (id: string, kind: string) => node(id, 'group', { kind, count: 2, nodes: [kept()], edges: [], inputs: [], outputs: [], exposed: [] });
    const g = graphOf([grp('g', 'group'), grp('r', 'repeat')]);
    expect(bestQualityGraph(g, registry).changes).toEqual([]);
    const flat = flattenGraph(g).graph.nodes;
    expect(flat.length).toBeGreaterThan(2);
    expect(flat.every((n) => n.keepQuality)).toBe(true);
  });
});

describe('speed settings that a High quality render raises', () => {
  const builtins = new Registry();
  registerBuiltins(builtins);
  it('Live Depth, Depth Smoke, Person Mask and Depth Fire & Smoke', () => {
    const g = graphOf([node('d', 'depth-live'), node('s', 'smoke-from-depth', { detail: 'phone' }), node('p', 'person-mask'), node('f', 'depth-fire-smoke', { detail: 'phone' })]);
    const out = bestQualityGraph(g, builtins).graph.nodes;
    expect(out.map((n) => n.params)).toEqual([{ size: '518' }, { detail: 'high' }, { quality: 'better' }, { detail: 'high' }]);
  });
});

describe('liveWarnings', () => {
  const status = (state: ProcessStatus['state']) => ({ state, result: null, referenced: false, current: '', live: null, key: '' }) as ProcessStatus;
  it('uses the node own sentence', () => {
    const w = liveWarnings(graphOf([node('a', 'heavy-test', { quality: 'ultra' }), node('b', 'heavy-test', { quality: 'phone' })]), registry);
    expect(w).toEqual([{ nodeId: 'a', title: 'Heavy Test', text: 'Too slow live.' }]);
  });
  it('warns generically for a process that is not done, and not once it is', () => {
    const g = graphOf([node('p', 'proc-test')]);
    expect(liveWarnings(g, registry, () => status('none'))[0].text).toBe('Needs “Bake” finished first to run live.');
    expect(liveWarnings(g, registry, () => status('stale'))).toHaveLength(1);
    expect(liveWarnings(g, registry, () => status('done'))).toEqual([]);
  });
  it('without a status callback an empty handle counts as not done', () => {
    expect(liveWarnings(graphOf([node('p', 'proc-test')]), registry)).toHaveLength(1);
  });
  it('skips bypassed nodes', () => {
    expect(liveWarnings(graphOf([node('p', 'proc-test', {}, { bypass: true })]), registry)).toEqual([]);
  });
});

describe('bestNote', () => {
  it('says what the final render uses', () => {
    expect(bestNote(node('a', 'heavy-test'), heavyDef)).toBe('Final High quality render uses: Quality Ultra.');
    expect(bestNote(node('a', 'heavy-test', { quality: 'ultra' }), heavyDef)).toBeNull();
  });
});
