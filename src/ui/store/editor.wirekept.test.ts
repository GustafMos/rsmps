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
const { addNode, connect, createGraph, removeNodes, setWireConversion } = await import('../../engine/graph');
import type { Io } from '../../io/api';
import type { GraphDoc } from '../../engine/types';

const registry = new Registry();
registerBuiltins(registry);

/** noise (picture) -> mask-levels (mask), the wire set to `way`. */
function setup(way: string | undefined) {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) }, capabilities: () => new Set() } as unknown as Io;
  const ed = new Editor(io);
  const a = addNode(createGraph('t'), registry, 'noise', { x: 0, y: 0 });
  const b = addNode(a.graph, registry, 'mask-levels', { x: 900, y: 0 });
  const maskIn = Object.entries(registry.get('mask-levels')!.inputs as Record<string, { type: string }>).find(([, i]) => i.type === 'mask')![0];
  let g = connect(b.graph, registry, { node: a.node.id, port: 'image' }, { node: b.node.id, port: maskIn });
  g = setWireConversion(g, g.edges[0].id, way);
  ed.loadGraph(g);
  return { ed, noise: a.node.id, mask: b.node.id, edge: g.edges[0].id };
}
const into = (g: GraphDoc, id: string) => g.edges.find((e) => e.to.node === id)!;

describe('a wire keeps its conversion when the editor re-routes it', () => {
  it('a picture effect inserted on the wire: the leg into the mask keeps it, the first leg has none', () => {
    const { ed, mask, edge } = setup('picture-alpha');
    ed.insertNodeOnWire(edge, 'blur', { x: 400, y: 0 });
    const blur = ed.level.nodes.find((n) => n.type === 'blur')!.id;
    expect(into(ed.level, mask).from.node).toBe(blur);
    expect(into(ed.level, mask).convert).toBe('picture-alpha');
    expect(into(ed.level, blur).convert).toBeUndefined();
  });

  it('a node spliced after the selected picture keeps it too', () => {
    const { ed, noise, mask } = setup('picture-auto');
    ed.select([noise]);
    ed.addNodeAt('blur', { x: 0, y: 0 });
    expect(ed.level.nodes.find((n) => n.id === into(ed.level, mask).from.node)!.type).toBe('blur');
    expect(into(ed.level, mask).convert).toBe('picture-auto');
  });

  it('delete with heal puts it back on the healed wire', () => {
    const { ed, noise, mask, edge } = setup('picture-alpha');
    ed.insertNodeOnWire(edge, 'blur', { x: 400, y: 0 });
    ed.select([ed.level.nodes.find((n) => n.type === 'blur')!.id]);
    ed.deleteSelection();
    expect(into(ed.level, mask).from.node).toBe(noise);
    expect(into(ed.level, mask).convert).toBe('picture-alpha');
  });

  it('delete with heal leaves the default when the change happened earlier in the removed chain', () => {
    const { ed, noise, mask, edge } = setup('picture-alpha');
    // noise -(picture-alpha)-> mask-levels (mask out) -> a second mask-levels; removing the first one heals noise -> second
    const second = addNode(ed.level, registry, 'mask-levels', { x: 1500, y: 0 });
    const maskIn = into(ed.level, mask).to.port;
    const g = connect(second.graph, registry, { node: mask, port: 'mask' }, { node: second.node.id, port: maskIn });
    const healed = removeNodes(g, registry, [mask], true);
    expect(into(healed, second.node.id).from.node).not.toBe(mask);
    expect(into(healed, second.node.id).convert).toBeUndefined();
    void noise;
    void edge;
  });
});
