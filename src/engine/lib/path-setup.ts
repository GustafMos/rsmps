/**
 * "Move along a path": a one-step setup for a 3D Object (a 3D Character has no Motion input yet, so it is not offered there). It adds a 3D Path (a circle) and a Follow Path to the left of the
 * object and wires 3D Path -> Follow Path -> the object's Motion input, so the object rides the circle at once. Real wires only; the
 * editor runs it as one undo step.
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';

const SHIFT = 320;
export const MOTION_PORT = 'xform@motion';

export const canMoveAlongPath = (node: NodeInstance | undefined): boolean => !!node && node.type === 'object-3d';

/** The Follow Path that already feeds this node's Motion input (null when none). */
export function followOf(g: GraphDoc, id: string): string | null {
  const e = g.edges.find((x) => x.to.node === id && x.to.port === MOTION_PORT && g.nodes.find((n) => n.id === x.from.node)?.type === 'follow-path');
  return e ? e.from.node : null;
}

export function moveAlongPath(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; followId: string; pathId: string | null; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canMoveAlongPath(node)) throw new Error('Select a 3D Object to move along a path.');
  const already = followOf(g, id);
  if (already) return { graph: g, followId: already, pathId: g.edges.find((e) => e.to.node === already && e.to.port === 'path')?.from.node ?? null, created: false };
  if (g.edges.some((e) => e.to.node === id && e.to.port === MOTION_PORT)) throw new Error('Something already moves this object through its Motion input. Remove that wire first.');
  let next = g;
  const path = addNode(next, registry, 'path-3d', { x: node.x - 2 * SHIFT, y: node.y });
  next = path.graph;
  const follow = addNode(next, registry, 'follow-path', { x: node.x - SHIFT, y: node.y });
  next = follow.graph;
  next = connect(next, registry, { node: path.node.id, port: 'path' }, { node: follow.node.id, port: 'path' });
  next = connect(next, registry, { node: follow.node.id, port: 'motion' }, { node: id, port: MOTION_PORT });
  return { graph: next, followId: follow.node.id, pathId: path.node.id, created: true };
}
