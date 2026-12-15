import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { registerBuiltins } from '../nodes';
import { addNode, connect, createGraph } from '../graph';
import type { ProcessStatus } from '../process';
import { cacheAfter, cachePlacement, insertCacheAfter, shotEnd, shotJobs } from './cache-shot';

const registry = new Registry();
registerBuiltins(registry);

function shot() {
  let g = createGraph('t');
  const a = addNode(g, registry, 'solid', { x: 0, y: 0 });
  const b = addNode(a.graph, registry, 'solid', { x: 0, y: 100 });
  const stack = addNode(b.graph, registry, 'stack', { x: 300, y: 0 });
  g = connect(stack.graph, registry, { node: a.node.id, port: 'image' }, { node: stack.node.id, port: 'images' });
  g = connect(g, registry, { node: b.node.id, port: 'image' }, { node: stack.node.id, port: 'images' });
  const blur = addNode(g, registry, 'blur', { x: 600, y: 0 });
  const mix = addNode(blur.graph, registry, 'stack', { x: 600, y: 200 });
  g = connect(mix.graph, registry, { node: stack.node.id, port: 'image' }, { node: blur.node.id, port: 'image' });
  g = connect(g, registry, { node: stack.node.id, port: 'image' }, { node: mix.node.id, port: 'images' });
  return { g, a: a.node.id, b: b.node.id, stack: stack.node.id, blur: blur.node.id, mix: mix.node.id };
}

describe('insertCacheAfter', () => {
  it('moves every wire that left the picture onto the Cache, adds one node and one wire', () => {
    const { g, stack, blur, mix } = shot();
    const r = insertCacheAfter(g, registry, stack);
    expect(r.created).toBe(true);
    expect(r.graph.nodes.length).toBe(g.nodes.length + 1);
    expect(r.graph.edges.length).toBe(g.edges.length + 1);
    const cache = r.graph.nodes.find((n) => n.id === r.cacheId)!;
    expect(cache.type).toBe('cache');
    const into = r.graph.edges.filter((e) => e.to.node === r.cacheId);
    expect(into.map((e) => `${e.from.node}.${e.from.port}`)).toEqual([`${stack}.image`]);
    expect(r.graph.edges.filter((e) => e.from.node === stack).map((e) => e.to.node)).toEqual([r.cacheId]);
    expect(r.graph.edges.filter((e) => e.from.node === r.cacheId).map((e) => e.to.node).sort()).toEqual([blur, mix].sort());
  });

  it('keeps the layer order of a multi-input socket', () => {
    const { g, a, stack, mix } = shot();
    const top = addNode(g, registry, 'solid', { x: 0, y: 300 });
    let g2 = connect(top.graph, registry, { node: top.node.id, port: 'image' }, { node: mix, port: 'images' });
    const before = g2.edges.filter((e) => e.to.node === mix).map((e) => e.id);
    const r = insertCacheAfter(g2, registry, stack);
    expect(r.graph.edges.filter((e) => e.to.node === mix).map((e) => e.id)).toEqual(before);
    expect(r.graph.edges.find((e) => e.to.node === mix && e.id === before[0])!.from.node).toBe(r.cacheId);
    void a;
  });

  it('reuses a Cache that already sits right after it and changes nothing', () => {
    const { g, stack } = shot();
    const first = insertCacheAfter(g, registry, stack);
    const again = insertCacheAfter(first.graph, registry, stack);
    expect(again.created).toBe(false);
    expect(again.cacheId).toBe(first.cacheId);
    expect(again.graph).toBe(first.graph);
    expect(cacheAfter(first.graph, stack, 'image')?.id).toBe(first.cacheId);
  });

  it('works when nothing is wired out of the picture yet, and works on a group level graph', () => {
    let g = createGraph('level');
    const s = addNode(g, registry, 'stack', { x: 0, y: 0 });
    const r = insertCacheAfter(s.graph, registry, s.node.id);
    expect(r.graph.edges.map((e) => `${e.from.node}>${e.to.node}`)).toEqual([`${s.node.id}>${r.cacheId}`]);
    g = r.graph;
    expect(g.nodes).toHaveLength(2);
  });

  it('refuses a node without a picture output', () => {
    let g = createGraph('t');
    const n = addNode(g, registry, 'animate', { x: 0, y: 0 });
    expect(() => insertCacheAfter(n.graph, registry, n.node.id)).toThrow(/no picture/);
  });
});

describe('shotEnd', () => {
  it('offers Stack Layers and 3D Scene, not other nodes; Camera Tracker only with a shot set-up', () => {
    const { g, stack, blur } = shot();
    expect(shotEnd(g, registry, g.nodes.find((n) => n.id === stack)!)).toEqual({ node: stack, port: 'image' });
    expect(shotEnd(g, registry, g.nodes.find((n) => n.id === blur)!)).toBeNull();
    const sc = addNode(g, registry, 'scene-3d', { x: 0, y: 0 });
    expect(shotEnd(sc.graph, registry, sc.node)?.node).toBe(sc.node.id);
    const t = addNode(g, registry, 'track-camera', { x: 0, y: 0 });
    expect(shotEnd(t.graph, registry, t.node)).toBeNull();
  });
});

describe('shotJobs', () => {
  const st = (state: ProcessStatus['state'], referenced = true): ProcessStatus => ({ state, result: null, referenced, current: '', live: null, key: '' });
  function chain() {
    let g = createGraph('t');
    const fire = addNode(g, registry, 'smoke-fire-3d', { x: 0, y: 0 });
    const boom = addNode(fire.graph, registry, 'explosion-3d', { x: 0, y: 100 });
    const scene = addNode(boom.graph, registry, 'scene-3d', { x: 300, y: 0 });
    g = connect(scene.graph, registry, { node: fire.node.id, port: 'model' }, { node: scene.node.id, port: 'models' });
    g = connect(g, registry, { node: boom.node.id, port: 'model' }, { node: scene.node.id, port: 'models' });
    const made = insertCacheAfter(g, registry, scene.node.id);
    return { g: made.graph, cache: made.cacheId, fire: fire.node.id, boom: boom.node.id };
  }

  it('lists unfinished simulation caches, not the finished ones', () => {
    const { g, cache, fire, boom } = chain();
    const status = (s: Record<string, ProcessStatus['state']>) => (id: string) => (s[id] ? st(s[id]) : null);
    expect(shotJobs(g, registry, status({ [fire]: 'none', [boom]: 'stale' }), cache).sort()).toEqual([fire, boom].sort());
    expect(shotJobs(g, registry, status({ [fire]: 'done', [boom]: 'stale' }), cache)).toEqual([boom]);
    expect(shotJobs(g, registry, status({ [fire]: 'done', [boom]: 'done' }), cache)).toEqual([]);
  });

  it('never lists the Cache itself, other Cache nodes, or a depth guess that was never run', () => {
    const { g, cache, fire } = chain();
    const t = addNode(g, registry, 'depth-ai', { x: 0, y: 400 });
    const g2 = connect(t.graph, registry, { node: t.node.id, port: 'depth' }, { node: g.nodes.find((n) => n.type === 'scene-3d')!.id, port: 'size' });
    const all = shotJobs(g2, registry, (id) => (id === t.node.id ? st('none', false) : id === cache ? st('none') : id === fire ? st('none') : null), cache);
    expect(all).toEqual([fire]);
  });
});

describe('cachePlacement', () => {
  const shotAt = { x: 100, y: 50 };
  it('puts the node in the middle of the gap when there is room', () => {
    const p = cachePlacement(shotAt, [{ x: 900, y: 0 }]);
    expect(p.y).toBe(50);
    expect(p.x).toBeGreaterThan(100 + 216);
    expect(p.x + 216).toBeLessThan(900);
  });
  it('uses the nearest node on the right', () => {
    const near = cachePlacement(shotAt, [{ x: 1400, y: 0 }, { x: 900, y: 0 }]);
    expect(near).toEqual(cachePlacement(shotAt, [{ x: 900, y: 0 }]));
  });
  it('keeps 340 to the right when the gap is too small, when nothing is downstream, or the node is to the left', () => {
    expect(cachePlacement(shotAt, [{ x: 400, y: 0 }])).toEqual({ x: 440, y: 50 });
    expect(cachePlacement(shotAt, [])).toEqual({ x: 440, y: 50 });
    expect(cachePlacement(shotAt, [{ x: -500, y: 0 }])).toEqual({ x: 440, y: 50 });
  });
  it('insertCacheAfter uses it: a roomy gap puts the Cache between the shot and its first node', () => {
    let g = createGraph('t');
    const a = addNode(g, registry, 'stack', { x: 0, y: 0 });
    const out = addNode(a.graph, registry, 'blur', { x: 1000, y: 0 });
    g = connect(out.graph, registry, { node: a.node.id, port: 'image' }, { node: out.node.id, port: 'image' });
    const r = insertCacheAfter(g, registry, a.node.id);
    const c = r.graph.nodes.find((n) => n.id === r.cacheId)!;
    expect(c.x).toBeGreaterThan(216);
    expect(c.x + 216).toBeLessThan(1000);
  });
});
