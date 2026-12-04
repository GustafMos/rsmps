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
const { addNode, connect, createGraph } = await import('../../engine/graph');
import type { Io } from '../../io/api';

const mk = (withFace: boolean) => {
  const registry = new Registry();
  registerBuiltins(registry);
  if (registry.get('character-3d')) registry.unregister?.('character-3d');
  // Stand-in with the same sockets as the real 3D Character, so this test does not depend on that node.
  const inputs = { pose: { type: 'body' }, ...(withFace ? { face: { type: 'face' } } : {}) } as never;
  registry.register(defineNode({ id: 'character-3d', title: 'Test character', category: 'generate', description: 'test', inputs, outputs: { image: { type: 'image' } }, params: {}, render: () => ({ image: null }) }) as never);
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  return { registry, ed: new Editor(io) };
};

describe('Face Capture "Move a 3D character\'s face with this"', () => {
  it('adds a 3D Character and wires Face into its Face socket, in one undo step', () => {
    const { registry, ed } = mk(true);
    const f = addNode(createGraph('t'), registry, 'face-capture', { x: 100, y: 100 });
    ed.loadGraph(f.graph);
    const id = ed.addFaceCharacterSetup(f.node.id)!;
    expect(id).toBeTruthy();
    expect(ed.state.graph.nodes.find((n) => n.id === id)!.type).toBe('character-3d');
    expect(ed.state.graph.edges).toHaveLength(1);
    expect(ed.state.graph.edges[0]).toMatchObject({ from: { node: f.node.id, port: 'face' }, to: { node: id, port: 'face' } });
    ed.undo();
    expect(ed.state.graph.nodes.map((n) => n.type)).toEqual(['face-capture']);
    expect(ed.state.graph.edges).toHaveLength(0);
  });

  it('wires into the character that already copies a Body Pose looking at the same picture', () => {
    const { registry, ed } = mk(true);
    let g = createGraph('t');
    const cam = addNode(g, registry, 'camera-in'); g = cam.graph;
    const body = addNode(g, registry, 'body-pose'); g = body.graph;
    const who = addNode(g, registry, 'character-3d'); g = who.graph;
    const face = addNode(g, registry, 'face-capture'); g = face.graph;
    g = connect(g, registry, { node: cam.node.id, port: 'image' }, { node: body.node.id, port: 'image' });
    g = connect(g, registry, { node: body.node.id, port: 'body' }, { node: who.node.id, port: 'pose' });
    g = connect(g, registry, { node: cam.node.id, port: 'image' }, { node: face.node.id, port: 'image' });
    ed.loadGraph(g);
    const before = ed.state.graph.nodes.length;
    const id = ed.addFaceCharacterSetup(face.node.id)!;
    expect(id).toBe(who.node.id);
    expect(ed.state.graph.nodes).toHaveLength(before); // nothing added
    expect(ed.state.graph.edges.find((e) => e.to.port === 'face')).toMatchObject({ from: { node: face.node.id, port: 'face' }, to: { node: who.node.id } });
    ed.undo();
    expect(ed.state.graph.edges.some((e) => e.to.port === 'face')).toBe(false);
  });

  it('adds a new character when the existing one looks at another picture', () => {
    const { registry, ed } = mk(true);
    let g = createGraph('t');
    const camA = addNode(g, registry, 'camera-in'); g = camA.graph;
    const camB = addNode(g, registry, 'camera-in'); g = camB.graph;
    const body = addNode(g, registry, 'body-pose'); g = body.graph;
    const who = addNode(g, registry, 'character-3d'); g = who.graph;
    const face = addNode(g, registry, 'face-capture'); g = face.graph;
    g = connect(g, registry, { node: camA.node.id, port: 'image' }, { node: body.node.id, port: 'image' });
    g = connect(g, registry, { node: body.node.id, port: 'body' }, { node: who.node.id, port: 'pose' });
    g = connect(g, registry, { node: camB.node.id, port: 'image' }, { node: face.node.id, port: 'image' });
    ed.loadGraph(g);
    const id = ed.addFaceCharacterSetup(face.node.id)!;
    expect(id).not.toBe(who.node.id);
  });

  it('is not offered (and does not fail) when the character node has no Face socket yet', () => {
    const { registry, ed } = mk(false);
    const f = addNode(createGraph('t'), registry, 'face-capture', { x: 0, y: 0 });
    ed.loadGraph(f.graph);
    expect(ed.addFaceCharacterSetup(f.node.id)).toBeNull();
    expect(ed.state.graph.nodes).toHaveLength(1);
  });
});
