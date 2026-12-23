/**
 * "Grow ivy on it": a one-step setup with REAL nodes and wires, one undo step (the editor runs it as one edit). On a node whose 3D Model
 * goes into a 3D Scene: adds a Climbing Plant, wires the model into Climbs on and the plant into the same 3D Scene. Pure functions on
 * one graph level.
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';

const scenesOf = (g: GraphDoc, id: string): string[] =>
  g.edges.filter((e) => e.from.node === id && e.from.port === 'model' && e.to.port === 'models' && g.nodes.find((n) => n.id === e.to.node)?.type === 'scene-3d').map((e) => e.to.node);

/** Offered for a model that stands in a 3D Scene and has no ivy yet. */
export const canGrowIvy = (g: GraphDoc, registry: Registry, node: NodeInstance | undefined): boolean =>
  !!node && node.type !== 'climbing-plant' && !!registry.get('climbing-plant') && scenesOf(g, node.id).length > 0 &&
  !g.edges.some((e) => e.from.node === node.id && g.nodes.find((n) => n.id === e.to.node)?.type === 'climbing-plant' && e.to.port === 'surface');

export function growIvy(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; plantId: string } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canGrowIvy(g, registry, node)) throw new Error('Select a 3D model that goes into a 3D Scene, to grow ivy on it.');
  const plant = addNode(g, registry, 'climbing-plant', { x: node.x, y: node.y + 380 });
  let next = connect(plant.graph, registry, { node: id, port: 'model' }, { node: plant.node.id, port: 'surface' });
  next = connect(next, registry, { node: plant.node.id, port: 'model' }, { node: scenesOf(g, id)[0], port: 'models' });
  return { graph: next, plantId: plant.node.id };
}
