import { describe, expect, it } from 'vitest';
import { Registry } from '../../engine/define';
import { addNode, connect, createGraph } from '../../engine/graph';
import { registerBuiltins } from '../../engine/nodes';
import { fedByLiveDepth } from './depthGuess';

const registry = new Registry();
registerBuiltins(registry);

/** solid -> Live Depth -> Depth Smoke / Rain, and a picture that has nothing to do with them. */
function scene(wireImage = true) {
  const src = addNode(createGraph('t'), registry, 'solid', { x: 0, y: 0 }, {});
  const d = addNode(src.graph, registry, 'depth-live', { x: 0, y: 0 }, {});
  const smoke = addNode(d.graph, registry, 'smoke-from-depth', { x: 0, y: 0 }, {});
  const rain = addNode(smoke.graph, registry, 'rain-on-depth', { x: 0, y: 0 }, {});
  const other = addNode(rain.graph, registry, 'noise', { x: 0, y: 0 }, {});
  let g = other.graph;
  const ids = { src: src.node.id, depth: d.node.id, smoke: smoke.node.id, rain: rain.node.id, other: other.node.id };
  if (wireImage) g = connect(g, registry, { node: ids.src, port: 'image' }, { node: ids.depth, port: 'image' });
  g = connect(g, registry, { node: ids.depth, port: 'depth' }, { node: ids.smoke, port: 'depth' });
  g = connect(g, registry, { node: ids.smoke, port: 'image' }, { node: ids.rain, port: 'image' });
  return { g, ...ids };
}

describe('fedByLiveDepth', () => {
  it('is Live Depth or anything made from it, and nothing else', () => {
    const s = scene();
    for (const id of [s.depth, s.smoke, s.rain]) expect(fedByLiveDepth(s.g, id)).toBe(true);
    for (const id of [s.src, s.other]) expect(fedByLiveDepth(s.g, id)).toBe(false);
  });

  it('asks about one input only when told to', () => {
    const s = scene();
    expect(fedByLiveDepth(s.g, s.smoke, 'depth')).toBe(true);
    expect(fedByLiveDepth(s.g, s.rain, 'depth')).toBe(false); // Rain's Depth is not wired here
    expect(fedByLiveDepth(s.g, s.rain, 'image')).toBe(true);
  });

  it('a Live Depth with no picture or bypassed guesses nothing', () => {
    const empty = scene(false);
    expect(fedByLiveDepth(empty.g, empty.smoke)).toBe(false);
    const s = scene();
    const off = { ...s.g, nodes: s.g.nodes.map((n) => (n.id === s.depth ? { ...n, bypass: true } : n)) };
    expect(fedByLiveDepth(off, s.smoke)).toBe(false);
  });
});

describe('fedByLiveDepth through a Depth Stabilizer', () => {
  it('still says so for Depth Fire & Smoke', () => {
    const src = addNode(createGraph('t'), registry, 'solid', { x: 0, y: 0 }, {});
    const d = addNode(src.graph, registry, 'depth-live', { x: 0, y: 0 }, {});
    const s = addNode(d.graph, registry, 'depth-stabilizer', { x: 0, y: 0 }, {});
    const f = addNode(s.graph, registry, 'depth-fire-smoke', { x: 0, y: 0 }, {});
    let g = connect(f.graph, registry, { node: src.node.id, port: 'image' }, { node: d.node.id, port: 'image' });
    g = connect(g, registry, { node: d.node.id, port: 'depth' }, { node: s.node.id, port: 'depth' });
    g = connect(g, registry, { node: s.node.id, port: 'depth' }, { node: f.node.id, port: 'depth' });
    expect(fedByLiveDepth(g, f.node.id, 'depth')).toBe(true);
  });
});
