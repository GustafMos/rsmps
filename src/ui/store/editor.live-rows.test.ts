import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor, resolveProgramOutput } = await import('./editor');
const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { addNode, connect, createGraph } = await import('../../engine/graph');
const { readDestinations } = await import('../../engine/lib/output-destinations');
import type { GraphDoc } from '../../engine/types';
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);

/** Two Outputs: `a` fed by the noise node, `b` fed by the shape node. */
function setup() {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  let g: GraphDoc = createGraph('t');
  const noise = addNode(g, registry, 'noise', { x: 0, y: 0 });
  const shape = addNode(noise.graph, registry, 'shape', { x: 0, y: 200 });
  const a = addNode(shape.graph, registry, 'image-out', { x: 400, y: 0 });
  const b = addNode(a.graph, registry, 'image-out', { x: 400, y: 200 });
  g = connect(b.graph, registry, { node: noise.node.id, port: 'image' }, { node: a.node.id, port: 'image' });
  g = connect(g, registry, { node: shape.node.id, port: 'image' }, { node: b.node.id, port: 'image' });
  ed.loadGraph(g);
  return { ed, noise: noise.node.id, shape: shape.node.id, a: a.node.id, b: b.node.id };
}
const rows = (ed: InstanceType<typeof Editor>, id: string) => readDestinations(ed.state.graph.nodes.find((n) => n.id === id)!.params);

describe('live rows on the Output', () => {
  it('opening a project never starts anything and adds no row', () => {
    const { ed, a, b } = setup();
    expect(rows(ed, a)).toEqual([]);
    expect(rows(ed, b)).toEqual([]);
  });

  it('starting adds the row switched on to the program Output in ONE undo step', () => {
    const { ed, a, b } = setup();
    ed.setActiveOutput(b);
    const r = ed.ensureLiveRow('stream');
    expect(r).toEqual({ id: b, several: false });
    expect(rows(ed, b)).toEqual([{ id: 'd1', kind: 'stream', on: true }]);
    expect(rows(ed, a)).toEqual([]);
    ed.undo();
    expect(rows(ed, b)).toEqual([]);
    // a second start with the row already on changes nothing (no extra undo step)
    ed.ensureLiveRow('stream');
    ed.ensureLiveRow('stream');
    ed.undo();
    expect(rows(ed, b)).toEqual([]);
  });

  it('one Output with a row is the program Output, whatever is active; none means today', () => {
    const { ed, a, b } = setup();
    ed.setActiveOutput(a);
    expect(resolveProgramOutput(ed.state, registry).id).toBe(a);
    ed.setParam(b, 'sendTo', [{ id: 'd1', kind: 'camera', on: true }]);
    expect(resolveProgramOutput(ed.state, registry).id).toBe(b);
    expect(resolveProgramOutput(ed.state, registry, 'stream').id).toBe(a);
    ed.setParam(a, 'sendTo', [{ id: 'd1', kind: 'camera', on: true }]);
    expect(resolveProgramOutput(ed.state, registry, 'camera')).toEqual({ id: a, several: true });
  });

  it('"Add Go live to the Output" uses the Output the node feeds, in one undo step', () => {
    const { ed, a, b, shape } = setup();
    ed.setActiveOutput(a);
    expect(ed.addLiveRowFor(shape)).toBe(b);
    expect(rows(ed, b)).toEqual([{ id: 'd1', kind: 'stream', on: true }]);
    expect(rows(ed, a)).toEqual([]);
    ed.undo();
    expect(rows(ed, b)).toEqual([]);
  });

  it('a node that feeds no Output gets the program Output', () => {
    const { ed, a, b } = setup();
    ed.setActiveOutput(b);
    expect(ed.addLiveRowFor('nothing')).toBe(b);
    expect(rows(ed, a)).toEqual([]);
  });
});
