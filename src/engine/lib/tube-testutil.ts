import { addNode, connect, createGraph } from '../graph';
import type { Harness } from '../testing';
import type { ImageValue } from '../types';

/** Bytes of a node's picture, as a node saved before Movement existed (`motion` not stored) or with the given value. */
export async function tubeFrame(t: Harness, type: string, src: ImageValue, params: Record<string, unknown>, motion?: number): Promise<number[]> {
  const s = addNode(createGraph('tube'), t.registry, t.source(src));
  const n = addNode(s.graph, t.registry, type, { x: 0, y: 0 }, params);
  const graph = connect(n.graph, t.registry, { node: s.node.id, port: 'out' }, { node: n.node.id, port: 'image' });
  const stored = graph.nodes.find((x) => x.id === n.node.id)!.params;
  if (motion === undefined) delete stored.motion;
  else stored.motion = motion;
  return Array.from((await t.pixels((await t.evalGraph(graph, n.node.id, { seconds: 0.3 })) as ImageValue)).data);
}
