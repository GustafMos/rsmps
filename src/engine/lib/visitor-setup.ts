/**
 * "Follow the visitor": the one-step setup of a node with a Visitor input on a web page. One ordinary wire:
 *
 *   Page Input  Visitor ──► Visitor of the node
 *
 * The Page Input already on this graph level is used; else one is added to the left. Pure function on one graph level.
 */
import { paramVisitor, type Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';

/** A node with a Visitor input that has no wire yet. */
export function canFollowVisitor(g: GraphDoc, node: NodeInstance | undefined, registry: Registry): boolean {
  const def = node && registry.get(node.type);
  return !!def && !!paramVisitor(def) && !g.edges.some((e) => e.to.node === node!.id && e.to.port === 'visitor') && !!registry.get('page-input');
}

export function followVisitor(g: GraphDoc, registry: Registry, nodeId: string): { graph: GraphDoc; nodeId: string } {
  const node = g.nodes.find((n) => n.id === nodeId);
  if (!canFollowVisitor(g, node, registry)) throw new Error('Select a page world whose Visitor input is not wired yet.');
  let graph = g;
  let page = g.nodes.find((n) => n.type === 'page-input')?.id;
  if (!page) {
    const made = addNode(graph, registry, 'page-input', { x: node!.x - 300, y: node!.y });
    graph = made.graph;
    page = made.node.id;
  }
  graph = connect(graph, registry, { node: page, port: 'visitor' }, { node: nodeId, port: 'visitor' });
  return { graph, nodeId };
}
