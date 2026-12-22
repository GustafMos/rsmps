/**
 * "Relight this": a one-step setup on a picture source. It adds Live Depth (fed by the source), Relight (Image and Depth wired) and a Light
 * wired into it. Real wires only; the editor runs it as one undo step, shows the Relight and selects the Light. A Relight already on this
 * picture is shown instead (nothing added), and a Live Depth or AI Depth already fed by it is reused.
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';
import { imageOutOf } from './facing-setup';
import { VIDEO_LAMP } from './relight';

const SHIFT = 320;

export const canRelight = (node: NodeInstance | undefined, registry: Registry): boolean =>
  !!node && registry.get(node.type)?.category === 'input' && !!imageOutOf(registry.get(node.type)) && ['depth-live', 'relight', 'light-3d'].every((t) => !!registry.get(t));

/** The node of `type` whose `port` is fed by this picture, if there is one. */
const fedBy = (g: GraphDoc, id: string, type: string, port: string) =>
  g.nodes.find((n) => n.type === type && g.edges.some((e) => e.from.node === id && e.to.node === n.id && e.to.port === port));

export function relightThis(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; relightId: string; lightId: string | null; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canRelight(node, registry)) throw new Error('Select a camera, video or picture source to relight it.');
  const have = fedBy(g, id, 'relight', 'image');
  if (have) {
    const light = g.edges.find((e) => e.to.node === have.id && e.to.port === 'lights');
    return { graph: g, relightId: have.id, lightId: light?.from.node ?? null, created: false };
  }
  const out = imageOutOf(registry.get(node.type))!;
  let next = g;
  let depthId = fedBy(g, id, 'depth-live', 'image')?.id ?? fedBy(g, id, 'depth-ai', 'image')?.id;
  if (!depthId) {
    const d = addNode(next, registry, 'depth-live', { x: node.x + SHIFT, y: node.y + 220 });
    depthId = d.node.id;
    next = connect(d.graph, registry, { node: id, port: out }, { node: depthId, port: 'image' });
  }
  const light = addNode(next, registry, 'light-3d', { x: node.x + SHIFT, y: node.y + 520 }, { ...VIDEO_LAMP, color: [...VIDEO_LAMP.color] });
  const relight = addNode(light.graph, registry, 'relight', { x: node.x + 2 * SHIFT, y: node.y });
  next = connect(relight.graph, registry, { node: id, port: out }, { node: relight.node.id, port: 'image' });
  next = connect(next, registry, { node: depthId, port: 'depth' }, { node: relight.node.id, port: 'depth' });
  next = connect(next, registry, { node: light.node.id, port: 'model' }, { node: relight.node.id, port: 'lights' });
  return { graph: next, relightId: relight.node.id, lightId: light.node.id, created: true };
}
