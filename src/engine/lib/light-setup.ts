/**
 * "Add a light" on a 3D Scene: a 3D Light left of the scene, its 3D Model wired into the scene's 3D Models. Real wires only; the editor runs
 * it as one undo step.
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc } from '../types';

export function addLight(g: GraphDoc, registry: Registry, sceneId: string): { graph: GraphDoc; lightId: string } {
  const scene = g.nodes.find((n) => n.id === sceneId);
  if (!scene || scene.type !== 'scene-3d') throw new Error('Select a 3D Scene to add a light to.');
  const x = scene.x - 320;
  let y = scene.y;
  while (g.nodes.some((n) => Math.abs(n.x - x) < 240 && Math.abs(n.y - y) < 160)) y += 180;
  const added = addNode(g, registry, 'light-3d', { x, y });
  return { graph: connect(added.graph, registry, { node: added.node.id, port: 'model' }, { node: sceneId, port: 'models' }), lightId: added.node.id };
}
