/**
 * One-step setups for picture layers (Attach Layer / Pick Layer). Real wires only; the editor runs each as one undo step.
 * - "Attach as Depth layer" on Depth from Image and AI Depth: an Attach Layer to the right, wired from the node's own input picture
 *   (when one is wired) and from its Depth output. Nothing else is rewired.
 * - "Pick layer" on a wire (or the viewer line) whose picture carries layers: a Pick Layer below the node that made it, wired from that output.
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc, LayerName, NodeInstance } from '../types';

const SHIFT = 320;
const DEPTH_NODES = new Set(['depth-estimate', 'depth-ai', 'depth-live']);
const has = (registry: Registry, t: string) => !!registry.get(t);

export const canAttachAsDepth = (node: NodeInstance, registry: Registry): boolean => DEPTH_NODES.has(node.type) && has(registry, 'attach-layer');

/** The Attach Layer that already takes this node's Depth, or null. */
export function attachedDepthOf(g: GraphDoc, id: string): string | null {
  const e = g.edges.find((x) => x.from.node === id && x.from.port === 'depth' && x.to.port === 'layerPicture' && g.nodes.find((n) => n.id === x.to.node)?.type === 'attach-layer');
  return e ? e.to.node : null;
}

export function attachAsDepthLayer(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; attachId: string; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canAttachAsDepth(node, registry)) throw new Error('Select a Depth from Image or AI Depth node to attach its depth.');
  const already = attachedDepthOf(g, id);
  if (already) return { graph: g, attachId: already, created: false };
  const source = g.edges.find((e) => e.to.node === id && e.to.port === 'image');
  const made = addNode(g, registry, 'attach-layer', { x: node.x + SHIFT, y: node.y }, { layer: 'depth' });
  let next = made.graph;
  if (source) next = connect(next, registry, source.from, { node: made.node.id, port: 'image' });
  next = connect(next, registry, { node: id, port: 'depth' }, { node: made.node.id, port: 'layerPicture' });
  return { graph: next, attachId: made.node.id, created: true };
}

/** A Pick Layer below `from`, wired from the picture output `port`, set to `layer`. */
export function addPickLayer(g: GraphDoc, registry: Registry, from: string, port: string, layer: LayerName): { graph: GraphDoc; pickId: string } {
  const node = g.nodes.find((n) => n.id === from);
  if (!node || !has(registry, 'pick-layer')) throw new Error('Pick Layer is not available.');
  const made = addNode(g, registry, 'pick-layer', { x: node.x, y: node.y + 220 }, { layer });
  return { graph: connect(made.graph, registry, { node: from, port }, { node: made.node.id, port: 'image' }), pickId: made.node.id };
}
