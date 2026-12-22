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
const { addNode, createGraph, connect } = await import('../../engine/graph');
const { fitLoops } = await import('../../engine/lib/fit-loops');
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);

/** "Set to 12 s": the Loop length of the project or of an outer loop, in one undo step. */
describe('set the outer loop to fit', () => {
  const setup = () => {
    const io = { registry, library: { list: () => [], assetInfo: () => null }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
    const ed = new Editor(io);
    let g = createGraph('t');
    const add = (type: string, params: Record<string, unknown> = {}) => {
      const r = addNode(g, registry, type, { x: g.nodes.length * 300, y: 0 }, params);
      g = r.graph;
      return r.node.id;
    };
    const wire = (a: string, b: string, port = 'image') => (g = connect(g, registry, { node: a, port: 'image' }, { node: b, port }));
    const src = add('noise');
    const three = add('repeat', { length: 3 });
    const outer = add('repeat', { length: 4 });
    wire(src, three);
    wire(three, outer);
    wire(outer, add('image-out'));
    ed.loadGraph(g);
    return { ed, outer };
  };

  it('project: the Loop field rules, one undo', () => {
    const { ed } = setup();
    const before = ed.state.graph.project;
    ed.setProject({ duration: 12, loopLength: 6 });
    const fit = fitLoops(ed.state.graph, registry, null)!;
    expect(fit).toEqual({ state: 'suggest', seconds: 4, unknown: 0 }); // the outer Repeat answers for itself
    ed.setOuterLoop(null, 4);
    expect(ed.state.graph.project).toMatchObject({ loopLength: 4, duration: 8 }); // two loops stay two loops
    ed.undo();
    expect(ed.state.graph.project).toMatchObject({ loopLength: 6, duration: 12 });
    ed.undo();
    expect(ed.state.graph.project).toEqual(before);
  });

  it('a Repeat: one undo', () => {
    const { ed, outer } = setup();
    const length = () => ed.state.graph.nodes.find((n) => n.id === outer)!.params.length;
    ed.setParam(outer, 'length', 5);
    const fit = fitLoops(ed.level, registry, outer)!;
    expect(fit.seconds).toBe(3);
    ed.setOuterLoop(outer, fit.seconds!);
    expect(length()).toBe(3);
    expect(fitLoops(ed.level, registry, outer)?.state).toBe('fits');
    ed.undo();
    expect(length()).toBe(5);
  });
});
