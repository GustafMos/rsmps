import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { connect, createGraph } from '../graph';
import { registerBuiltins } from '../nodes';
import { fallThroughGraph } from '../../io/templates-web';
import { depthMapsSetup, depthMapsState, isDepthSwitcher } from './depth-maps-setup';
import type { GraphDoc, NodeInstance } from '../types';

const registry = new Registry();
registerBuiltins(registry);
const all = () => true;

const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (g: GraphDoc, ...wires: string[]): GraphDoc =>
  wires.reduce((acc, w) => {
    const [a, b] = w.split('>').map((s) => s.split('.'));
    return connect(acc, registry, { node: a[0], port: a[1] }, { node: b[0], port: b[1] });
  }, g);
const graph = (nodes: NodeInstance[], ...wires: string[]) => wire({ ...createGraph('t'), nodes }, ...wires);
const from = (g: GraphDoc, id: string, port: string) => {
  const e = g.edges.find((x) => x.to.node === id && x.to.port === port);
  return e ? `${e.from.node}.${e.from.port}` : null;
};
const mapsFor = (g: GraphDoc, id = 'pics') => new Map(depthMapsState(g, registry, id, all)!.sources.map((s) => [s, `m-${s}`]));
const run = (g: GraphDoc) => depthMapsSetup(g, registry, 'pics', mapsFor(g));
const added = (g: GraphDoc) => g.nodes.find((n) => n.label === 'Depth maps')!;
const setAssets = (g: GraphDoc, assets: string[]): GraphDoc => ({ ...g, nodes: g.nodes.map((n) => (n.id === 'pics' ? { ...n, params: { ...n.params, assets } } : n)) });

const flight = () => graph([node('pics', 'media-pick', { assets: ['a', 'b'], index: 1 }), node('fly', 'depth-flight')], 'pics.image>fly.image', 'pics.next>fly.second');

describe('make depth maps: wiring', () => {
  it('adds a Depth maps switcher and wires Picture and Next into the depth inputs', () => {
    const before = flight();
    const g = run(before);
    const d = added(g);
    expect(d.params).toMatchObject({ assets: ['m-a', 'm-b'], mapsOf: ['a', 'b'], index: 1, blank: 'depth' });
    expect(from(g, 'fly', 'depth')).toBe(`${d.id}.image`);
    expect(from(g, 'fly', 'secondDepth')).toBe(`${d.id}.next`);
    expect(g.edges).toEqual(expect.arrayContaining(before.edges));
    expect(isDepthSwitcher(g, d)).toBe(true);
    expect(depthMapsState(g, registry, d.id, all)).toBeNull();
    expect(depthMapsState(g, registry, 'pics', all)!.upToDate).toBe(true);
    expect(run(g)).toBe(g);
  });

  it('steps with the same Index wire', () => {
    const g = run(wire({ ...flight(), nodes: [...flight().nodes, node('page', 'page-input')] }, 'page.section>pics.index'));
    expect(from(g, added(g).id, 'index')).toBe('page.section');
  });

  it('keeps a depth input that something else feeds', () => {
    const before = graph([...flight().nodes, node('other', 'media-pick', { blank: 'pictures' }), node('ai', 'depth-ai')], 'pics.image>fly.image', 'other.image>ai.image', 'ai.depth>fly.depth');
    const g = run(before);
    expect(from(g, 'fly', 'depth')).toBe('ai.depth');
    expect(added(g)).toBeTruthy();
  });

  it("reuses a template's depth switcher", () => {
    const t = fallThroughGraph();
    const nodes = [...t.nodes.map((n) => (n.id === 'pics' ? { ...n, params: { ...n.params, assets: ['a', 'b', 'c'] } } : n)), node('deps', 'media-pick', { blank: 'depth' })];
    const before = wire({ ...t, nodes }, 'page.section>deps.index', 'deps.image>flight.depth', 'deps.next>coming.depth');
    for (const files of [[], ['old1', 'old2']]) {
      const g = depthMapsSetup({ ...before, nodes: before.nodes.map((n) => (n.id === 'deps' ? { ...n, params: { ...n.params, assets: files } } : n)) }, registry, 'pics', mapsFor(before));
      expect(g.nodes).toHaveLength(before.nodes.length);
      expect(g.edges).toEqual(before.edges);
      expect(g.nodes.find((n) => n.id === 'deps')!.params).toMatchObject({ assets: ['m-a', 'm-b', 'm-c'], mapsOf: ['a', 'b', 'c'] });
    }
  });

  it('keeps depth maps the user made: they belong to the pictures in order', () => {
    const own = (assets: string[]) => graph([...flight().nodes, node('deps', 'media-pick', { assets, index: 1 })], 'pics.image>fly.image', 'deps.image>fly.depth');
    const complete = own(['x', 'y']);
    expect(depthMapsState(complete, registry, 'pics', all)).toMatchObject({ upToDate: true, missing: [] });
    const some = own(['x']);
    const state = depthMapsState(some, registry, 'pics', all)!;
    expect(state).toMatchObject({ upToDate: false, missing: ['b'] });
    const done = depthMapsSetup(some, registry, 'pics', new Map([...state.have, ['b', 'm-b']]));
    expect(done.nodes.find((n) => n.id === 'deps')!.params).toMatchObject({ assets: ['x', 'm-b'], mapsOf: ['a', 'b'] });
  });

  it('uses the pictures a Project List gives', () => {
    const items = [{ title: 'One', count: 2 }, { title: 'Two', count: 1 }];
    const g = graph([node('list', 'project-list', { items, pictures: ['p', 'q', 'r'] }), ...flight().nodes], 'list.projects>pics.list', 'pics.image>fly.image');
    expect(depthMapsState(g, registry, 'pics', all)!.sources).toEqual(['p', 'r']);
    const done = run(g);
    expect(added(done).params.assets).toEqual(['m-p', 'm-r']);
    expect(from(done, added(done).id, 'list')).toBeNull();
  });

  it('follows pictures added, removed and reordered', () => {
    const first = run(flight());
    for (const [assets, missing] of [[['a', 'b', 'c'], ['c']], [['a'], []], [['b', 'a'], []]] as const) {
      const g = setAssets(first, [...assets]);
      const state = depthMapsState(g, registry, 'pics', all)!;
      expect(state.missing).toEqual(missing);
      expect(state.upToDate).toBe(false);
      const done = depthMapsSetup(g, registry, 'pics', new Map([...state.have, ['c', 'm-c']]));
      expect(done.nodes).toHaveLength(first.nodes.length);
      expect(added(done).params).toMatchObject({ mapsOf: assets, assets: assets.map((a) => `m-${a}`) });
    }
  });

  it('misses a map whose file is gone', () => {
    expect(depthMapsState(run(flight()), registry, 'pics', (id) => id !== 'm-b')!.missing).toEqual(['b']);
  });

  it('adds it beside the pictures when nothing takes a depth map', () => {
    const g = run(graph([node('pics', 'media-pick', { assets: ['a'] })]));
    expect(added(g).params.assets).toEqual(['m-a']);
    expect(g.edges).toEqual([]);
    expect(depthMapsState(g, registry, 'pics', all)).toMatchObject({ consumer: false, upToDate: true });
  });

  it('is not offered without pictures', () => {
    expect(depthMapsState(graph([node('pics', 'media-pick')]), registry, 'pics', all)).toBeNull();
  });
});
