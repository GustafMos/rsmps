/**
 * "Loop through an effect": a one-step setup for Feedback. It adds a Blur below the node and wires Last result -> Blur -> Loop back, so the
 * trail passes through the Blur every frame the moment it is clicked. The user can swap the Blur for any chain of effects. Real wires only;
 * the editor runs it as one undo step. Only the Feedback node's own Last result and Loop back are used (a delayed output closes the loop).
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';

export const canLoopThroughEffect = (node: NodeInstance, registry: Registry): boolean =>
  node.type === 'feedback' && !!registry.get('blur') && !!registry.get('feedback')?.outputs.lastResult;

/** The effect already wired from Last result, or null. */
export function loopEffectOf(g: GraphDoc, id: string): string | null {
  return g.edges.find((e) => e.from.node === id && e.from.port === 'lastResult')?.to.node ?? null;
}

export function loopThroughEffect(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; effectId: string; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canLoopThroughEffect(node, registry)) throw new Error('Select a Feedback node to loop it through an effect.');
  const already = loopEffectOf(g, id);
  if (already) return { graph: g, effectId: already, created: false };
  const blur = addNode(g, registry, 'blur', { x: node.x, y: node.y + 330 }, { radius: 3 });
  let next = connect(blur.graph, registry, { node: id, port: 'lastResult' }, { node: blur.node.id, port: 'image' });
  next = connect(next, registry, { node: blur.node.id, port: 'image' }, { node: id, port: 'loopBack' });
  return { graph: next, effectId: blur.node.id, created: true };
}
