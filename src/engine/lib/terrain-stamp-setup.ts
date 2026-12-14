/**
 * "Stamp into a landscape" on a 3D Object or a Rock: a one-step setup that makes REAL wires, in one undo step (the editor runs it as one edit):
 *   Hills -> Stamp into Terrain (3D Model = this node) -> Terrain 3D.
 * Pure function on one graph level.
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';

export const STAMP_TYPE = 'terrain-stamp';
const MODEL_SOURCES = new Set(['object-3d', 'rock']);

/** Can this node's 3D Model be stamped into a landscape? */
export const canStampIntoLand = (node: NodeInstance | undefined, registry: Registry): boolean =>
  !!node && MODEL_SOURCES.has(node.type) && !!registry.get(STAMP_TYPE) && !!registry.get('terrain-hills') && !!registry.get('terrain-3d');

/** The Stamp into Terrain that already takes this node's 3D Model (null when none). */
export function stampOf(g: GraphDoc, id: string): string | null {
  const e = g.edges.find((x) => x.from.node === id && x.from.port === 'model' && g.nodes.find((n) => n.id === x.to.node)?.type === STAMP_TYPE);
  return e ? e.to.node : null;
}

export function stampIntoLandscape(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; stampId: string; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canStampIntoLand(node, registry)) throw new Error('Select a 3D Object or a Rock to stamp it into a landscape.');
  const already = stampOf(g, id);
  if (already) return { graph: g, stampId: already, created: false };
  const hills = addNode(g, registry, 'terrain-hills', { x: node.x, y: node.y + 300 });
  const stamp = addNode(hills.graph, registry, STAMP_TYPE, { x: node.x + 320, y: node.y + 300 });
  const view = addNode(stamp.graph, registry, 'terrain-3d', { x: node.x + 640, y: node.y + 300 });
  let next = connect(view.graph, registry, { node: hills.node.id, port: 'terrain' }, { node: stamp.node.id, port: 'terrain' });
  next = connect(next, registry, { node: id, port: 'model' }, { node: stamp.node.id, port: 'model' });
  next = connect(next, registry, { node: stamp.node.id, port: 'terrain' }, { node: view.node.id, port: 'terrain' });
  return { graph: next, stampId: stamp.node.id, created: true };
}
