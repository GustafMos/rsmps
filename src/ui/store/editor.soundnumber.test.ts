import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor } = await import('./editor');
const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { addNode, connect, createGraph } = await import('../../engine/graph');
const { dropError } = await import('../lib/wireConvert');
const { kindStates } = await import('../graph/wireStates');
import type { AnyNodeDef } from '../../engine/types';
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);

/** The keys of a node's inputs, outputs or settings that are of `type`. */
const ofType = (def: AnyNodeDef, side: 'inputs' | 'outputs' | 'params', type: string) =>
  Object.entries(def[side] as Record<string, { type: string }>).filter(([, x]) => x.type === type).map(([k]) => k);

/** A microphone and a Noise picture node, whose Scale is a number setting. */
function setup() {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) }, capabilities: () => new Set() } as unknown as Io;
  const ed = new Editor(io);
  const mic = addNode(createGraph('t'), registry, 'microphone', { x: 0, y: 0 });
  const noise = addNode(mic.graph, registry, 'noise', { x: 600, y: 0 });
  ed.loadGraph(noise.graph);
  const numbers = ofType(registry.get('noise')!, 'params', 'number');
  const out = ofType(registry.get('microphone')!, 'outputs', 'audio')[0];
  return { ed, from: { node: mic.node.id, port: out }, to: (i: number) => ({ node: noise.node.id, port: numbers[i] }) };
}
const followers = (ed: InstanceType<typeof Editor>) => ed.state.graph.nodes.filter((n) => n.type === 'audio-level');
const said = (ed: InstanceType<typeof Editor>) => ed.state.toasts.map((t) => t.text);

describe('a sound dropped on a number', () => {
  it('adds an Envelope Follower with real wires, says so, and one undo takes it all back', () => {
    const { ed, from, to } = setup();
    expect(ed.connect(from, to(0))).toBe(true);
    const [f] = followers(ed);
    expect(ed.state.graph.edges.map((e) => [e.from.node, e.from.port, e.to.node, e.to.port])).toEqual([
      [from.node, from.port, f.id, 'audio'],
      [f.id, 'level', to(0).node, to(0).port],
    ]);
    expect(said(ed)).toEqual(['Envelope Follower added: the loudness drives this setting.']);
    ed.undo();
    expect(ed.state.graph.nodes).toHaveLength(2);
    expect(ed.state.graph.edges).toHaveLength(0);
  });

  it('reuses the follower this sound already feeds, unless it was changed', () => {
    const { ed, from, to } = setup();
    ed.connect(from, to(0));
    ed.connect(from, to(1));
    expect(followers(ed)).toHaveLength(1);
    expect(ed.state.graph.edges).toHaveLength(3);
    ed.undo();
    expect(ed.state.graph.edges).toHaveLength(2);
    ed.setParam(followers(ed)[0].id, 'gain', 12);
    ed.connect(from, to(1));
    expect(followers(ed)).toHaveLength(2);
  });

  it('moves a sound wire onto a number in one undo step', () => {
    const { ed, from, to } = setup();
    ed.addNodeAt('audio-level', { x: 300, y: 300 }, { side: 'out', node: from.node, port: from.port, type: 'audio' }, { gain: 6 });
    const old = ed.state.graph.edges[0];
    expect(ed.driveFromSound(from, to(0), old.id)).toBe(true);
    expect(ed.state.graph.edges.some((e) => e.id === old.id)).toBe(false);
    ed.undo();
    expect(ed.state.graph.edges.map((e) => e.id)).toEqual([old.id]);
  });

  it('never makes a loop', () => {
    const { ed, from } = setup();
    // the sound goes through an effect, whose output is then dropped back on a number that feeds it
    const fx = registry.list().find((d) => ofType(d, 'inputs', 'audio').length && ofType(d, 'outputs', 'audio')[0] === Object.keys(d.outputs)[0] && ofType(d, 'params', 'number').length)!;
    const added = addNode(ed.state.graph, registry, fx.id, { x: 300, y: 0 });
    const g = connect(added.graph, registry, from, { node: added.node.id, port: ofType(fx, 'inputs', 'audio')[0] });
    ed.loadGraph(g);
    const own = { node: added.node.id, port: ofType(fx, 'params', 'number')[0] };
    const sound = { node: added.node.id, port: Object.keys(fx.outputs)[0] };
    expect(dropError(g, registry, sound, own)).toBe('That would create a loop');
    expect(ed.connect(sound, own)).toBe(false);
    expect(ed.badWireInfo(sound, own)).toEqual({ text: 'That would create a loop' });
    expect(ed.state.graph.nodes).toEqual(g.nodes);
    expect(ed.state.graph.edges).toEqual(g.edges);
  });

  it('shows number sockets as fitting while a sound wire is held, and the other way round', () => {
    expect(kindStates('out', 'audio').change).toContain('number');
    expect(kindStates('in', 'number').change).toContain('audio');
    expect(kindStates('out', 'audio').change).not.toContain('image');
  });
});
