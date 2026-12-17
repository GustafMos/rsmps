/**
 * "Crop" on a Transform: a one-step setup that puts a REAL Crop node on the wire that feeds the Transform's Image, between the picture and
 * the Transform. Nothing hidden: the user sees the new node and its two wires. The editor runs it as one undo step, then selects and views
 * the Crop node so its frame is on the picture straight away.
 */
import type { Registry } from '../define';
import { addNode, connect, disconnect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';

const IN_PORT = 'image';

export const canCropBefore = (node: NodeInstance, registry: Registry): boolean => node.type === 'transform' && !!registry.get('crop');

/** The wire that feeds this node's Image, or null. */
const feedOf = (g: GraphDoc, id: string) => g.edges.find((e) => e.to.node === id && e.to.port === IN_PORT) ?? null;

/** Plain-words reason the setup is not possible now, or null when it is. */
export function cropBeforeBlocked(g: GraphDoc, id: string): string | null {
  return feedOf(g, id) ? null : 'Wire a picture into Image first: the Crop goes between that picture and this node.';
}

/** The Crop that already feeds this node's Image, or null. */
export function cropFeeding(g: GraphDoc, id: string): string | null {
  const e = feedOf(g, id);
  return e && g.nodes.find((n) => n.id === e.from.node)?.type === 'crop' ? e.from.node : null;
}

export function cropBeforeNode(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; cropId: string; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canCropBefore(node, registry)) throw new Error('Select a Transform node to put a Crop before it.');
  const feed = feedOf(g, id);
  if (!feed) throw new Error(cropBeforeBlocked(g, id) ?? '');
  const already = cropFeeding(g, id);
  if (already) return { graph: g, cropId: already, created: false };
  const src = g.nodes.find((n) => n.id === feed.from.node);
  const at = { x: src ? Math.round((src.x + node.x) / 2) : node.x - 280, y: src ? Math.round((src.y + node.y) / 2) : node.y };
  const made = addNode(disconnect(g, feed.id), registry, 'crop', at);
  let next = connect(made.graph, registry, feed.from, { node: made.node.id, port: IN_PORT });
  next = connect(next, registry, { node: made.node.id, port: 'image' }, feed.to);
  return { graph: next, cropId: made.node.id, created: true };
}
