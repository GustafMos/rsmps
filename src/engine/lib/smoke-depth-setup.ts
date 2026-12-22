/**
 * "Turn into smoke": a one-step setup on a picture source. It adds Live Depth (fed by the source) and Depth Smoke (Depth and Picture wired).
 * Real wires only; the editor runs it as one undo step and shows the smoke. A Depth Smoke already on this picture is shown instead (nothing
 * added), and a Live Depth already fed by it is reused.
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';
import { imageOutOf } from './facing-setup';

const SHIFT = 320;

export const canTurnIntoSmoke = (node: NodeInstance | undefined, registry: Registry): boolean =>
  !!node && registry.get(node.type)?.category === 'input' && !!imageOutOf(registry.get(node.type)) && !!registry.get('depth-live') && !!registry.get('smoke-from-depth');

/** The node of `type` whose `port` is fed by this picture, if there is one. */
const fedBy = (g: GraphDoc, id: string, type: string, port: string) =>
  g.nodes.find((n) => n.type === type && g.edges.some((e) => e.from.node === id && e.to.node === n.id && e.to.port === port));

export function turnIntoSmoke(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; smokeId: string; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canTurnIntoSmoke(node, registry)) throw new Error('Select a camera, video or picture source to turn it into smoke.');
  const have = fedBy(g, id, 'smoke-from-depth', 'image');
  if (have) return { graph: g, smokeId: have.id, created: false };
  const out = imageOutOf(registry.get(node.type))!;
  let next = g;
  let depthId = fedBy(g, id, 'depth-live', 'image')?.id;
  if (!depthId) {
    const d = addNode(next, registry, 'depth-live', { x: node.x + SHIFT, y: node.y + 220 });
    depthId = d.node.id;
    next = connect(d.graph, registry, { node: id, port: out }, { node: depthId, port: 'image' });
  }
  const smoke = addNode(next, registry, 'smoke-from-depth', { x: node.x + 2 * SHIFT, y: node.y });
  next = connect(smoke.graph, registry, { node: id, port: out }, { node: smoke.node.id, port: 'image' });
  next = connect(next, registry, { node: depthId, port: 'depth' }, { node: smoke.node.id, port: 'depth' });
  return { graph: next, smokeId: smoke.node.id, created: true };
}
