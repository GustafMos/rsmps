import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { registerBuiltins } from '../nodes';
import { addNode, connect, createGraph } from '../graph';
import { cameraRows, cameraSource } from './ar-setup';
import { putObjectInShot, shotSetupBlocker } from './track-setup';

const registry = new Registry();
registerBuiltins(registry);

function base() {
  let g = createGraph('t');
  const clip = addNode(g, registry, 'solid', { x: 0, y: 0 });
  const track = addNode(clip.graph, registry, 'track-camera', { x: 300, y: 0 });
  g = connect(track.graph, registry, { node: clip.node.id, port: 'image' }, { node: track.node.id, port: 'image' });
  return { g, track: track.node.id, clip: clip.node.id };
}

describe('Put a 3D object in this shot', () => {
  it('adds an object on the floor, a stack, and only real wires: camera, size, footage under the object', () => {
    const { g, track, clip } = base();
    const r = putObjectInShot(g, registry, track, { x: 0.4, z: 2.5 });
    const obj = r.graph.nodes.find((n) => n.id === r.objectId)!;
    expect(obj.type).toBe('object-3d');
    expect(obj.params).toMatchObject({ posX: 0.4, posZ: 2.5, groundShadow: true, objectScale: 0.3 });
    expect(obj.params.posY).toBe(obj.params.objectScale); // the base touches y = 0
    const wires = r.graph.edges.map((e) => `${e.from.node === track ? 'track' : e.from.node === r.objectId ? 'obj' : e.from.node === clip ? 'clip' : e.from.node}.${e.from.port}>${e.to.node === r.objectId ? 'obj' : e.to.node === r.stackId ? 'stack' : e.to.node === track ? 'track' : e.to.node}.${e.to.port}`);
    expect(wires).toEqual(['clip.image>track.image', 'track.camera>obj.camera', 'clip.image>obj.size', 'clip.image>stack.images', 'obj.image>stack.images']);
    // the footage is the FIRST wire of the stack (the bottom layer), the object the second
    const into = r.graph.edges.filter((e) => e.to.node === r.stackId).map((e) => e.from.node);
    expect(into).toEqual([clip, r.objectId]); // clean footage, never the picture with the track dots
    expect(r.graph.edges.some((e) => e.from.node === track && e.from.port === 'image')).toBe(false);
    // the object really looks through this camera, and the camera knows it
    expect(cameraSource(r.graph, registry, r.objectId).camera?.id).toBe(track);
    expect(cameraRows(r.graph, registry, track, (n) => n.id).find((x) => x.id === r.objectId)?.state).toBe('yes');
  });

  it('a second object joins the same stack; nothing else is touched', () => {
    const { g, track, clip } = base();
    const a = putObjectInShot(g, registry, track, { x: 0, z: 2 });
    const b = putObjectInShot(a.graph, registry, track, { x: 1, z: 3 });
    expect(b.stackId).toBe(a.stackId);
    expect(b.graph.nodes.filter((n) => n.type === 'stack')).toHaveLength(1);
    expect(b.graph.nodes.filter((n) => n.type === 'object-3d')).toHaveLength(2);
    expect(b.graph.edges.filter((e) => e.to.node === a.stackId).map((e) => e.from.node)).toEqual([clip, a.objectId, b.objectId]);
    // the first object is unchanged
    expect(b.graph.nodes.find((n) => n.id === a.objectId)).toEqual(a.graph.nodes.find((n) => n.id === a.objectId));
  });

  it('needs a wired clip', () => {
    let g = createGraph('t');
    const t = addNode(g, registry, 'track-camera', { x: 0, y: 0 });
    expect(() => putObjectInShot(t.graph, registry, t.node.id, { x: 0, z: 0 })).toThrow(/Wire a clip/);
    expect(shotSetupBlocker(true, false)).toMatch(/Wire a clip/);
  });

  it('refuses a node that is not a Camera Tracker, and says why the button is off until tracked', () => {
    const { g, clip } = base();
    expect(() => putObjectInShot(g, registry, clip, { x: 0, z: 0 })).toThrow(/Camera Tracker/);
    expect(shotSetupBlocker(false)).toMatch(/Press Track first/);
    expect(shotSetupBlocker(true)).toBeNull();
  });
});
