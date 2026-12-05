/**
 * "Add an animation": a one-step setup for a 3D Character. It adds an Animation node to the left of the character and wires its Body pose
 * output into the character's Body pose input. Real wires only; the editor runs it as one undo step.
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc } from '../types';

/** The Animation node already wired into this character's Body pose (null when none). */
export function animationOf(g: GraphDoc, id: string): string | null {
  const e = g.edges.find((x) => x.to.node === id && x.to.port === 'pose' && g.nodes.find((n) => n.id === x.from.node)?.type === 'animation');
  return e ? e.from.node : null;
}

export function addAnimation(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; animationId: string; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || node.type !== 'character-3d') throw new Error('Select a 3D Character to add an animation to it.');
  const already = animationOf(g, id);
  if (already) return { graph: g, animationId: already, created: false };
  // left of the character, below any other node already wired into it so they do not overlap (the new wire replaces one already on Body pose)
  const feeders = g.edges.filter((e) => e.to.node === id && e.to.port !== 'pose').map((e) => g.nodes.find((n) => n.id === e.from.node)).filter((n): n is NonNullable<typeof n> => !!n);
  const y = feeders.length ? Math.max(...feeders.map((n) => n.y)) + 190 : node.y;
  const added = addNode(g, registry, 'animation', { x: node.x - 300, y });
  const graph = connect(added.graph, registry, { node: added.node.id, port: 'body' }, { node: id, port: 'pose' });
  return { graph, animationId: added.node.id, created: true };
}
