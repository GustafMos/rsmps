import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, connect, connectError, createGraph } from '../graph';
import { registerBuiltins } from '../nodes';
import { canSetUpFindObjects, freezeOneObject, giveEachThingItsOwnLook, nameTagsOnThings, NEEDS_PICTURE } from './find-objects-setup';

const registry = new Registry();
registerBuiltins(registry);

const wires = (g: ReturnType<typeof createGraph>) => g.edges.map((e) => `${g.nodes.find((n) => n.id === e.from.node)!.type}.${e.from.port}>${g.nodes.find((n) => n.id === e.to.node)!.type}.${e.to.port}`).sort();
const valid = (g: ReturnType<typeof createGraph>) => {
  for (const e of g.edges) expect(connectError({ ...g, edges: g.edges.filter((x) => x.id !== e.id) }, registry, e.from, e.to)).toBeNull();
};
function start(src: 'solid' | 'world-ar' = 'solid', wired = true) {
  let g = createGraph('t');
  const s = addNode(g, registry, src, { x: 0, y: 0 });
  const f = addNode(s.graph, registry, 'find-objects', { x: 300, y: 0 });
  g = f.graph;
  if (wired) g = connect(g, registry, { node: s.node.id, port: src === 'world-ar' ? 'picture' : 'image' }, { node: f.node.id, port: 'image' });
  return { g, s: s.node.id, f: f.node.id };
}

describe('Object Detection one-step setups', () => {
  it('is offered on Object Detection only', () => {
    const { g, f, s } = start();
    expect(canSetUpFindObjects(g.nodes.find((n) => n.id === f), registry)).toBe(true);
    expect(canSetUpFindObjects(g.nodes.find((n) => n.id === s), registry)).toBe(false);
  });

  it('Give each thing its own look: Track, Effects On Regions (random, automatic cut) and names, all wired; twice adds nothing', () => {
    const { g, f, s } = start();
    const r = giveEachThingItsOwnLook(g, registry, f);
    expect(r.created).toBe(true);
    expect(wires(r.graph)).toEqual([
      'find-objects.regions>track.regions',
      'region-fx.image>region-overlay.image',
      'solid.image>find-objects.image',
      'solid.image>region-fx.image',
      'track.regions>region-fx.regions',
      'track.regions>region-overlay.regions',
    ]);
    const fx = r.graph.nodes.find((n) => n.type === 'region-fx')!;
    expect(fx.params).toMatchObject({ give: 'random', cut: 'auto' });
    expect(r.graph.nodes.find((n) => n.id === r.showId)!.type).toBe('region-overlay');
    valid(r.graph);
    const again = giveEachThingItsOwnLook(r.graph, registry, f);
    expect(again.created).toBe(false);
    expect(again.graph).toBe(r.graph);
    expect(s).toBeTruthy();
  });

  it('keeps a Tracker that is already wired and only adds the rest', () => {
    const { g, f } = start();
    const t = addNode(g, registry, 'track', { x: 0, y: 300 });
    const g2 = connect(t.graph, registry, { node: f, port: 'regions' }, { node: t.node.id, port: 'regions' });
    const r = giveEachThingItsOwnLook(g2, registry, f);
    expect(r.graph.nodes.filter((n) => n.type === 'track')).toHaveLength(1);
    expect(r.graph.nodes.filter((n) => n.type === 'region-fx')).toHaveLength(1);
  });

  it('Name tags on things: one Region Overlay with the names; twice adds nothing', () => {
    const { g, f } = start();
    const r = nameTagsOnThings(g, registry, f);
    expect(r.created).toBe(true);
    expect(wires(r.graph).filter((w) => w.includes('region-overlay'))).toEqual(['find-objects.regions>region-overlay.regions', 'solid.image>region-overlay.image']);
    expect(r.graph.nodes.find((n) => n.id === r.showId)!.params.labelTemplate).toBe('{label}');
    expect(nameTagsOnThings(r.graph, registry, f).created).toBe(false);
  });

  it('Freeze one object into 3D: Filter Regions (the name) > Regions To Mask (Object shape) > Freeze into Points; twice adds nothing', () => {
    const { g, f } = start();
    const r = freezeOneObject(g, registry, f, ' Bowl ', 1.234);
    expect(r.created).toBe(true);
    expect(wires(r.graph)).toEqual([
      'find-objects.regions>region-filter.regions',
      'region-filter.regions>regions-to-mask.regions',
      'regions-to-mask.mask>freeze-to-points.mask',
      'solid.image>find-objects.image',
      'solid.image>freeze-to-points.image',
      'solid.image>regions-to-mask.image',
    ]);
    expect(r.graph.nodes.find((n) => n.type === 'region-filter')!.params.label).toBe('bowl');
    expect(r.graph.nodes.find((n) => n.type === 'regions-to-mask')!.params.shape).toBe('object');
    expect(r.graph.nodes.find((n) => n.id === r.showId)!.params.moments).toEqual([1.23]);
    valid(r.graph);
    const again = freezeOneObject(r.graph, registry, f, 'bowl', 2);
    expect(again.created).toBe(false);
    expect(again.graph).toBe(r.graph);
    // another name is another filter and another freeze
    const other = freezeOneObject(r.graph, registry, f, 'cup');
    expect(other.created).toBe(true);
    expect(other.graph.nodes.filter((n) => n.type === 'freeze-to-points')).toHaveLength(2);
  });

  it('Freeze from a World AR Camera picture also wires its camera and depth', () => {
    const { g, f, s } = start('world-ar');
    const r = freezeOneObject(g, registry, f, 'person');
    const fz = r.graph.nodes.find((n) => n.type === 'freeze-to-points')!;
    const ports = r.graph.edges.filter((e) => e.to.node === fz.id).map((e) => e.to.port).sort();
    expect(ports).toContain('camera');
    expect(ports).toContain('mask');
    expect(r.graph.edges.some((e) => e.from.node === s && e.from.port === 'camera' && e.to.node === fz.id)).toBe(true);
  });

  it('asks for a picture first, in plain words, and changes nothing', () => {
    const { g, f } = start('solid', false);
    for (const run of [() => giveEachThingItsOwnLook(g, registry, f), () => nameTagsOnThings(g, registry, f), () => freezeOneObject(g, registry, f, 'person')]) {
      expect(run).toThrow(NEEDS_PICTURE);
    }
  });
});
