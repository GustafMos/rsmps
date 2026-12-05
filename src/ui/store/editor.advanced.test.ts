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
const { addNode, createGraph } = await import('../../engine/graph');
const { layoutNode } = await import('../lib/layout');
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);

describe('Advanced settings box', () => {
  const setup = () => {
    const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
    const ed = new Editor(io);
    const d = addNode(createGraph('t'), registry, 'object-3d', { x: 0, y: 0 });
    ed.loadGraph(d.graph);
    return { ed, id: d.node.id };
  };
  const node = (ed: InstanceType<typeof Editor>, id: string) => ed.state.graph.nodes.find((n) => n.id === id)!;

  it('is off by default, saves with the project and undoes like any node edit', () => {
    const { ed, id } = setup();
    expect(node(ed, id).showAdvanced).toBeUndefined();
    ed.setNode(id, { showAdvanced: true });
    expect(node(ed, id).showAdvanced).toBe(true);
    expect(JSON.parse(JSON.stringify(ed.state.graph)).nodes[0].showAdvanced).toBe(true);
    ed.undo();
    expect(node(ed, id).showAdvanced).toBeUndefined();
    ed.redo();
    expect(node(ed, id).showAdvanced).toBe(true);
  });

  it('keeps the hidden settings and their values when the box is off', () => {
    const { ed, id } = setup();
    ed.setParam(id, 'dTwist', 90);
    ed.setNode(id, { showAdvanced: true });
    ed.setNode(id, { showAdvanced: undefined });
    expect(node(ed, id).params.dTwist).toBe(90);
  });

  it('keeps advanced settings off the node face, unless pinned or wired', () => {
    const { ed, id } = setup();
    const def = registry.get('object-3d')!;
    const keys = (view?: object) => layoutNode(node(ed, id), def, undefined, false, {}, { expanded: true, wired: [], ...view }).rows.flatMap((r) => (r.kind === 'param' ? [r.key] : []));
    expect(keys()).toContain('posX');
    expect(keys()).not.toContain('dTwist');
    expect(keys({ wired: ['dTwist'] })).toContain('dTwist');
    expect(keys({ pinned: ['dTwist'] })).toContain('dTwist');
    ed.setNode(id, { showAdvanced: true });
    expect(keys()).toContain('dTwist');
  });
});
