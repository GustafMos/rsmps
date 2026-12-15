import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, connect, connectError, createGraph } from '../graph';
import { registerBuiltins } from '../nodes';
import { canFreezeInto3d, freezeIntoSpace, NEEDS_VIDEO } from './freeze-setup';

const registry = new Registry();
registerBuiltins(registry);

const wires = (g: ReturnType<typeof createGraph>) => g.edges.map((e) => `${g.nodes.find((n) => n.id === e.from.node)!.type}.${e.from.port}>${g.nodes.find((n) => n.id === e.to.node)!.type}.${e.to.port}`);
const valid = (g: ReturnType<typeof createGraph>) => {
  for (const e of g.edges) expect(connectError({ ...g, edges: g.edges.filter((x) => x.id !== e.id) }, registry, e.from, e.to)).toBeNull();
};

function chain(type: 'person-mask' | 'track-camera', src: 'solid' | 'world-ar' | 'track-camera') {
  let g = createGraph('t');
  const s = addNode(g, registry, src, { x: 0, y: 0 });
  const n = addNode(s.graph, registry, type === 'track-camera' && src === 'track-camera' ? 'solid' : type, { x: 300, y: 0 });
  g = n.graph;
  return { g, s: s.node.id, n: n.node.id };
}

describe('Freeze into 3D one-step setups', () => {
  it('Person Mask on a plain video: Freeze into Points gets the video and the person, nothing else', () => {
    let { g, s, n } = chain('person-mask', 'solid');
    g = connect(g, registry, { node: s, port: 'image' }, { node: n, port: 'image' });
    expect(canFreezeInto3d(g.nodes.find((x) => x.id === n), registry)).toBe(true);
    const r = freezeIntoSpace(g, registry, n, 1.234);
    expect(r.created).toBe(true);
    expect(wires(r.graph).slice(1).sort()).toEqual(['person-mask.mask>freeze-to-points.mask', 'solid.image>freeze-to-points.image']);
    expect(r.graph.nodes.find((x) => x.id === r.freezeId)!.params.moments).toEqual([1.23]);
    valid(r.graph);
    // pressing again adds nothing
    const again = freezeIntoSpace(r.graph, registry, n, 2);
    expect(again.created).toBe(false);
    expect(again.graph.nodes).toHaveLength(r.graph.nodes.length);
    expect(again.freezeId).toBe(r.freezeId);
  });

  it('Person Mask on a Camera Tracker picture freezes the clean clip, with the camera and an AI Depth', () => {
    let g = createGraph('t');
    const clip = addNode(g, registry, 'solid', { x: 0, y: 0 });
    const tr = addNode(clip.graph, registry, 'track-camera', { x: 300, y: 0 });
    const pm = addNode(tr.graph, registry, 'person-mask', { x: 600, y: 0 });
    g = connect(pm.graph, registry, { node: clip.node.id, port: 'image' }, { node: tr.node.id, port: 'image' });
    g = connect(g, registry, { node: tr.node.id, port: 'image' }, { node: pm.node.id, port: 'image' });
    const r = freezeIntoSpace(g, registry, pm.node.id, 0);
    const w = wires(r.graph);
    expect(w).toContain('solid.image>freeze-to-points.image');
    expect(w).not.toContain('track-camera.image>freeze-to-points.image');
    expect(w).toContain('track-camera.camera>freeze-to-points.camera');
    expect(w).toContain('depth-ai.depth>freeze-to-points.depth');
    expect(w).toContain('person-mask.mask>freeze-to-points.mask');
    valid(r.graph);
  });

  it('Camera Tracker: Person Mask + AI Depth + Freeze into Points, camera included; refuses with no clip', () => {
    let g = createGraph('t');
    const clip = addNode(g, registry, 'solid', { x: 0, y: 0 });
    const tr = addNode(clip.graph, registry, 'track-camera', { x: 300, y: 0 });
    expect(() => freezeIntoSpace(tr.graph, registry, tr.node.id)).toThrow(/Wire a clip/);
    g = connect(tr.graph, registry, { node: clip.node.id, port: 'image' }, { node: tr.node.id, port: 'image' });
    const before = g.nodes.length;
    const r = freezeIntoSpace(g, registry, tr.node.id, 2);
    expect(r.graph.nodes.length - before).toBe(3);
    expect(wires(r.graph).slice(1).sort()).toEqual([
      'depth-ai.depth>freeze-to-points.depth',
      'person-mask.mask>freeze-to-points.mask',
      'solid.image>depth-ai.image',
      'solid.image>freeze-to-points.image',
      'solid.image>person-mask.image',
      'track-camera.camera>freeze-to-points.camera',
    ].sort());
    valid(r.graph);
    expect(freezeIntoSpace(r.graph, registry, tr.node.id, 3).created).toBe(false);
  });

  it('World AR Camera: Person Mask and Freeze into Points wired to its Picture, Camera and its own Depth (no AI Depth)', () => {
    const g = addNode(createGraph('t'), registry, 'world-ar', { x: 0, y: 0 });
    const r = freezeIntoSpace(g.graph, registry, g.node.id, 0);
    const w = wires(r.graph);
    expect(w).toContain('world-ar.picture>freeze-to-points.image');
    expect(w).toContain('world-ar.camera>freeze-to-points.camera');
    expect(w).toContain('person-mask.mask>freeze-to-points.mask');
    expect(w).toContain('world-ar.depth>freeze-to-points.depth');
    expect(r.graph.nodes.some((n) => n.type === 'depth-ai')).toBe(false);
    valid(r.graph);
  });

  it('says what is missing on a Person Mask with no video', () => {
    const { g, n } = chain('person-mask', 'solid');
    expect(() => freezeIntoSpace(g, registry, n)).toThrow(NEEDS_VIDEO);
  });
});
