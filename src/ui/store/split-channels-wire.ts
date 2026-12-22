/**
 * "Split into channels" on a picture wire (wire menu): the wire source -> target becomes source -> Split Channels -> (Red, Green, Blue,
 * Alpha, four real wires) -> Join Channels -> target. The picture is unchanged. Pure function on a graph; the editor runs it as ONE undo step.
 */
import type { Registry } from '../../engine/define';
import { addNode, connect, reconnect, disconnect, outputType } from '../../engine/graph';
import type { GraphDoc } from '../../engine/types';
import { layoutFor, NODE_W } from '../lib/layout';

const GAP = 70;
const CHANNELS = ['red', 'green', 'blue', 'alpha'] as const;

/** Can this wire be split: a picture wire into a picture input, and both channel nodes exist. */
export function canSplitIntoChannels(g: GraphDoc, registry: Registry, edgeId: string): boolean {
  const e = g.edges.find((x) => x.id === edgeId);
  if (!e || !registry.get('split-channels') || !registry.get('join-channels')) return false;
  if (outputType(g, registry, e.from.node, e.from.port) !== 'image') return false;
  const to = g.nodes.find((n) => n.id === e.to.node);
  const input = to && (registry.get(to.type)?.inputs as Record<string, { type: string }> | undefined)?.[e.to.port];
  return !!input && input.type === 'image';
}

/** The graph after the split; the same graph when the wire cannot be split. */
export function splitIntoChannels(g: GraphDoc, registry: Registry, edgeId: string): GraphDoc {
  if (!canSplitIntoChannels(g, registry, edgeId)) return g;
  const e = g.edges.find((x) => x.id === edgeId)!;
  const from = g.nodes.find((n) => n.id === e.from.node)!;
  const to = g.nodes.find((n) => n.id === e.to.node)!;
  const fromH = layoutFor(g, from, registry.get(from.type)).height;
  const toH = layoutFor(g, to, registry.get(to.type)).height;
  // Split right of the source, Join left of the target, with room for four visible wires between them; when the two are too close, a row below both
  const free = to.x - (from.x + NODE_W);
  const roomy = free >= 2 * NODE_W + 3 * GAP;
  const splitAt = roomy ? { x: from.x + NODE_W + GAP, y: from.y } : { x: Math.min(from.x, to.x) + GAP, y: Math.max(from.y + fromH, to.y + toH) + GAP };
  const joinAt = roomy ? { x: to.x - GAP - NODE_W, y: to.y } : { x: splitAt.x + NODE_W + 2 * GAP, y: splitAt.y };
  let next = disconnect(g, e.id);
  const split = addNode(next, registry, 'split-channels', splitAt);
  const join = addNode(split.graph, registry, 'join-channels', joinAt);
  next = connect(join.graph, registry, e.from, { node: split.node.id, port: 'image' });
  for (const ch of CHANNELS) next = connect(next, registry, { node: split.node.id, port: ch }, { node: join.node.id, port: ch });
  return reconnect(next, registry, { node: join.node.id, port: 'image' }, e);
}
