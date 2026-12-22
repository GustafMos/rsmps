/** Builds the graph of one Scene (color-pixel-nodes.ts) and renders its picture. */
import { addNode, connect, createGraph, setWireConversion } from '../graph';
import type { harness } from '../testing';
import { LINE, type Scene } from './color-pixel-nodes';

export type H = Awaited<ReturnType<typeof harness>>;

export interface RenderOpts {
  /** Stored colors of the node. */
  params?: Record<string, unknown>;
  /** Color settings to wire a half red, half blue picture into, and the way the wire says (undefined = no `convert`, a saved project). */
  wired?: string[];
  way?: string;
}

export async function renderScene(t: H, scene: Scene, ids: { redBlue: string; still: string; path: string }, opts: RenderOpts = {}) {
  let g = createGraph('t');
  g.project = { ...g.project, width: 96, height: 64 };
  const n = addNode(g, t.registry, scene.node, { x: 0, y: 0 }, { ...scene.params, ...opts.params });
  g = n.graph;
  const feed = (src: string, out: string, port: string, params?: Record<string, unknown>) => {
    const s = addNode(g, t.registry, src, { x: 0, y: 0 }, params);
    g = connect(s.graph, t.registry, { node: s.node.id, port: out }, { node: n.node.id, port });
    return g.edges[g.edges.length - 1].id;
  };
  if (scene.still) feed(ids.still, 'out', 'image');
  if (scene.path) feed(ids.path, 'out', 'path');
  for (const [port, [type, out, params]] of Object.entries(scene.feed ?? {})) feed(type, out, port, params);
  for (const key of opts.wired ?? []) {
    const edge = feed(ids.redBlue, 'out', key);
    if (opts.way) g = setWireConversion(g, edge, opts.way);
  }
  const value = await t.evalGraph(g, n.node.id, { seconds: scene.seconds, port: 'image' });
  return t.pixels(value as never);
}

export function sources(t: H): { redBlue: string; still: string; path: string } {
  const redBlue = t.source(t.fromFn(32, 32, (x) => (x < 16 ? [255, 0, 0, 255] : [0, 0, 255, 255])));
  const still = t.source(t.solid(96, 64, [20, 20, 20, 255]));
  const path = `test-path-${redBlue}`;
  t.registry.register({ id: path, title: path, category: 'input', description: 'test path', inputs: {}, outputs: { out: { type: 'path' } }, params: {}, render: () => ({ out: LINE as never }) });
  return { redBlue, still, path };
}
