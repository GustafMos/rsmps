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
const { createGraph, validateGraph } = await import('../../engine/graph');
import type { Io } from '../../io/api';
import type { GraphDoc, NodeInstance } from '../../engine/types';

const registry = new Registry();
registerBuiltins(registry);

function setup(nodes: NodeInstance[], wires: [string, string, string, string][]) {
  const io = {
    registry,
    library: { list: () => [], assetInfo: (id: string) => (id === 'vid' ? { kind: 'video' } : null) },
    player: { getState: () => ({ seconds: 0.5, frame: 12 }) },
  } as unknown as Io;
  const ed = new Editor(io);
  ed.loadGraph({ ...createGraph('t'), nodes, edges: wires.map(([a, ap, b, bp], i) => ({ id: `e${i}`, from: { node: a, port: ap }, to: { node: b, port: bp } })) } as GraphDoc);
  return ed;
}
const node = (id: string, type: string, x = 0, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x, y: 0, params });
const wired = (ed: InstanceType<typeof Editor>) => ed.level.edges.map((e) => `${ed.level.nodes.find((n) => n.id === e.from.node)!.type}.${e.from.port}>${ed.level.nodes.find((n) => n.id === e.to.node)!.type}.${e.to.port}`).sort();

describe('Planar Track one-step setups', () => {
  it('Track a surface adds a Planar Track on this frame, one undo step', () => {
    const ed = setup([node('v', 'media-in', 0, { assets: ['vid'] }), node('out', 'image-out', 600)], [['v', 'image', 'out', 'image']]);
    const before = JSON.stringify(ed.level);
    const id = ed.trackSurface('v')!;
    expect(ed.level.nodes.find((n) => n.id === id)!.params.refFrame).toBe(12);
    expect(wired(ed)).toEqual(['media-in.image>image-out.image', 'media-in.image>planar-track.image']);
    expect(ed.state.selection).toEqual([id]);
    ed.undo();
    expect(JSON.stringify(ed.level)).toBe(before);
  });

  it('Put a picture on it wires Test Pattern, Match Move and a Merge over the video, one undo step', () => {
    const ed = setup([node('v', 'media-in'), node('t', 'planar-track', 300), node('out', 'image-out', 600)], [['v', 'image', 't', 'image'], ['v', 'image', 'out', 'image']]);
    const before = JSON.stringify(ed.level);
    expect(ed.putPictureOnSurface('t')).toBeTruthy();
    expect(wired(ed)).toEqual([
      'match-move.image>merge.foreground',
      'media-in.image>match-move.reference',
      'media-in.image>merge.background',
      'media-in.image>planar-track.image',
      'merge.image>image-out.image',
      'planar-track.plane>match-move.plane',
      'test-pattern.image>match-move.image',
    ]);
    expect(validateGraph(ed.level as GraphDoc, registry)).toEqual([]);
    ed.undo();
    expect(JSON.stringify(ed.level)).toBe(before);
  });

  it('Follow a surface tracks the video and puts a Match Move after the mask, one undo step', () => {
    const ed = setup(
      [node('v', 'media-in', 0, { assets: ['vid'] }), node('m', 'shape-mask', 300), node('over', 'merge', 600)],
      [['v', 'image', 'over', 'background'], ['m', 'mask', 'over', 'mask']],
    );
    const before = JSON.stringify(ed.level);
    expect(ed.followSurface('m')).toBeTruthy();
    expect(wired(ed)).toEqual([
      'match-move.mask>merge.mask',
      'media-in.image>match-move.reference',
      'media-in.image>merge.background',
      'media-in.image>planar-track.image',
      'planar-track.plane>match-move.plane',
      'shape-mask.mask>match-move.mask',
    ]);
    ed.undo();
    expect(JSON.stringify(ed.level)).toBe(before);
  });

  it('Paint out this area puts Paint Out on the video and hands it the Outputs, one undo step', () => {
    const ed = setup([node('v', 'media-in', 0, { assets: ['vid'] }), node('m', 'shape-mask', 300), node('out', 'image-out', 600)], [['v', 'image', 'out', 'image']]);
    const before = JSON.stringify(ed.level);
    expect(ed.paintOutArea('m')).toBeTruthy();
    expect(wired(ed)).toEqual(['media-in.image>paint-out.image', 'media-in.image>shape-mask.reference', 'paint-out.image>image-out.image', 'shape-mask.mask>paint-out.mask']);
    expect(validateGraph(ed.level as GraphDoc, registry)).toEqual([]);
    ed.undo();
    expect(JSON.stringify(ed.level)).toBe(before);
  });

  it('Paint out this area leaves the size input alone when the video is made from the mask', () => {
    const ed = setup([node('m', 'shape-mask'), node('mix', 'merge', 300), node('b', 'solid')], [['b', 'image', 'mix', 'background'], ['m', 'mask', 'mix', 'mask']]);
    ed.select(['m', 'mix']);
    expect(ed.paintOutArea('m')).toBeTruthy();
    expect(wired(ed)).toEqual(['merge.image>paint-out.image', 'shape-mask.mask>merge.mask', 'shape-mask.mask>paint-out.mask', 'solid.image>merge.background']);
  });

  it('Paint something out wires Shape Mask, Match Move and Paint Out to the surface, one undo step', () => {
    const ed = setup([node('v', 'media-in'), node('t', 'planar-track', 300), node('out', 'image-out', 600)], [['v', 'image', 't', 'image'], ['v', 'image', 'out', 'image']]);
    const before = JSON.stringify(ed.level);
    expect(ed.paintOutOfSurface('t')).toBeTruthy();
    expect(wired(ed)).toEqual([
      'match-move.mask>paint-out.mask',
      'media-in.image>match-move.reference',
      'media-in.image>paint-out.image',
      'media-in.image>planar-track.image',
      'media-in.image>shape-mask.reference',
      'paint-out.image>image-out.image',
      'planar-track.plane>match-move.plane',
      'planar-track.plane>paint-out.plane',
      'shape-mask.mask>match-move.mask',
    ]);
    expect(validateGraph(ed.level as GraphDoc, registry)).toEqual([]);
    ed.undo();
    expect(JSON.stringify(ed.level)).toBe(before);
  });

  it('Follow a surface says what to do when there is no video to follow', () => {
    const ed = setup([node('m', 'paint-mask')], []);
    expect(ed.followSurface('m')).toBeNull();
    expect(ed.level.nodes).toHaveLength(1);
  });
});
