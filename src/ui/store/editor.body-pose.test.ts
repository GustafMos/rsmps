import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor } = await import('./editor');
const { Registry, defineNode } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { addNode, createGraph } = await import('../../engine/graph');
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);
const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;

describe('Body Pose "Move a 3D character with this"', () => {
  it('adds a 3D Character and wires Body pose into its Pose socket, in one undo step', () => {
    // Stand-in with the same socket as the real 3D Character, so this test does not depend on that node.
    if (!registry.get('character-3d')) {
      registry.register(defineNode({ id: 'character-3d', title: 'Test character', category: 'generate', description: 'test', inputs: { pose: { type: 'body' } }, outputs: { image: { type: 'image' } }, params: {}, render: () => ({ image: null }) }) as never);
    }
    const ed = new Editor(io);
    const b = addNode(createGraph('t'), registry, 'body-pose', { x: 100, y: 100 });
    ed.loadGraph(b.graph);
    const id = ed.addBodyCharacterSetup(b.node.id)!;
    expect(id).toBeTruthy();
    expect(ed.state.graph.nodes.find((n) => n.id === id)!.type).toBe('character-3d');
    expect(ed.state.graph.edges).toHaveLength(1);
    expect(ed.state.graph.edges[0]).toMatchObject({ from: { node: b.node.id, port: 'body' }, to: { node: id, port: 'pose' } });
    ed.undo();
    expect(ed.state.graph.nodes.map((n) => n.type)).toEqual(['body-pose']);
    expect(ed.state.graph.edges).toHaveLength(0);
  });

  it('is not offered when the character node does not exist', () => {
    const reg2 = new Registry();
    registerBuiltins(reg2);
    const ed = new Editor({ ...io, registry: reg2 } as unknown as Io);
    if (reg2.get('character-3d')) return;
    const b = addNode(createGraph('t'), reg2, 'body-pose', { x: 0, y: 0 });
    ed.loadGraph(b.graph);
    expect(ed.addBodyCharacterSetup(b.node.id)).toBeNull();
  });
});

describe('Animal Pose "Make a 3D animal"', () => {
  it('adds a 3D Animal and wires Animal pose into it, in one undo step', () => {
    const ed = new Editor(io);
    const a = addNode(createGraph('t'), registry, 'animal-pose', { x: 100, y: 100 });
    ed.loadGraph(a.graph);
    const id = ed.addAnimalSetup(a.node.id)!;
    expect(id).toBeTruthy();
    expect(ed.state.graph.nodes.find((n) => n.id === id)!.type).toBe('animal-3d');
    expect(ed.state.graph.edges).toHaveLength(1);
    expect(ed.state.graph.edges[0]).toMatchObject({ from: { node: a.node.id, port: 'animal' }, to: { node: id, port: 'animal' } });
    ed.undo();
    expect(ed.state.graph.nodes.map((n) => n.type)).toEqual(['animal-pose']);
    expect(ed.state.graph.edges).toHaveLength(0);
  });
});
