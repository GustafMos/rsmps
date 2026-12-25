/**
 * "Steady this depth": a one-step setup on Live Depth and AI Depth. It adds a Depth Stabilizer to the right, wires Depth into it and moves the
 * wires that left Depth onto the stabilizer's Depth. Real wires only; the editor runs it as one undo step.
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';

const SHIFT = 320;
const SOURCES = new Set(['depth-live', 'depth-ai']);
const NODE = 'depth-stabilizer';

export const canSteadyDepth = (node: NodeInstance, registry: Registry): boolean => SOURCES.has(node.type) && !!registry.get(NODE);

/** The Depth Stabilizer already fed by this node's depth, or null. */
export function steadierOf(g: GraphDoc, id: string): string | null {
  const e = g.edges.find((x) => x.from.node === id && x.from.port === 'depth' && x.to.port === 'depth' && g.nodes.find((n) => n.id === x.to.node)?.type === NODE);
  return e ? e.to.node : null;
}

export function steadyThisDepth(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; steadyId: string; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canSteadyDepth(node, registry)) throw new Error('Select a Live Depth or AI Depth node to steady its depth.');
  const already = steadierOf(g, id);
  if (already) return { graph: g, steadyId: already, created: false };
  const made = addNode(g, registry, NODE, { x: node.x + SHIFT, y: node.y });
  const moved: GraphDoc = {
    ...made.graph,
    edges: made.graph.edges.map((e) => (e.from.node === id && e.from.port === 'depth' ? { ...e, from: { ...e.from, node: made.node.id } } : e)),
  };
  return { graph: connect(moved, registry, { node: id, port: 'depth' }, { node: made.node.id, port: 'depth' }), steadyId: made.node.id, created: true };
}
