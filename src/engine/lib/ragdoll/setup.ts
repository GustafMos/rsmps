/**
 * "Make it a ragdoll": a one-step setup for a 3D Character. It adds a Ragdoll node to the left of the character and wires its Ragdoll
 * output into the character's Ragdoll input. Real wires only; the editor runs it as one undo step.
 */
import type { Registry } from '../../define';
import { addNode, connect } from '../../graph';
import type { GraphDoc } from '../../types';

/** The Ragdoll node already wired into this character (null when none). */
export function ragdollOf(g: GraphDoc, id: string): string | null {
  const e = g.edges.find((x) => x.to.node === id && x.to.port === 'ragdoll' && g.nodes.find((n) => n.id === x.from.node)?.type === 'ragdoll');
  return e ? e.from.node : null;
}

export const canMakeRagdoll = (g: GraphDoc, id: string): boolean => g.nodes.find((n) => n.id === id)?.type === 'character-3d';

export function makeRagdoll(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; ragdollId: string; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || node.type !== 'character-3d') throw new Error('Select a 3D Character to make it a ragdoll.');
  const already = ragdollOf(g, id);
  if (already) return { graph: g, ragdollId: already, created: false };
  // left of the character, below any other node already wired into it so they do not overlap
  const feeders = g.edges.filter((e) => e.to.node === id).map((e) => g.nodes.find((n) => n.id === e.from.node)).filter((n): n is NonNullable<typeof n> => !!n);
  const y = feeders.length ? Math.max(...feeders.map((n) => n.y)) + 190 : node.y;
  const added = addNode(g, registry, 'ragdoll', { x: node.x - 300, y });
  const graph = connect(added.graph, registry, { node: added.node.id, port: 'ragdoll' }, { node: id, port: 'ragdoll' });
  return { graph, ragdollId: added.node.id, created: true };
}
