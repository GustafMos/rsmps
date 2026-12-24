/**
 * "Form from particles": a one-step setup on any picture. It adds Particle Reveal after it and Keyframes wired into Amount, so the picture
 * gathers, rests whole, and comes apart again once per loop. Real wires only; the editor runs it as one undo step and shows the result.
 * A Particle Reveal already fed by this picture is shown instead (nothing added).
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { CurveValue, GraphDoc, NodeInstance } from '../types';
import { imageOutOf } from './facing-setup';

const SHIFT = 320;

/** 0 at the start of the loop, 1 by a third, resting there, back to 0 at the end. */
export const gatherAndRest = (): CurveValue => ({
  keys: [
    { t: 0, v: 0, interp: 'bezier', out: [0.15, 0] },
    { t: 0.35, v: 1, interp: 'linear', in: [-0.17, 0] },
    { t: 0.65, v: 1, interp: 'bezier', out: [0.17, 0] },
    { t: 1, v: 0, interp: 'linear', in: [-0.15, 0] },
  ],
});

export const canFormFromParticles = (node: NodeInstance | undefined, registry: Registry): boolean => {
  const def = node && registry.get(node.type);
  return !!def && node!.type !== 'particle-reveal' && !!imageOutOf(def) && !!registry.get('particle-reveal') && !!registry.get('keyframes');
};

export function formFromParticles(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; revealId: string; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canFormFromParticles(node, registry)) throw new Error('Select a picture to make it form from particles.');
  const have = g.nodes.find((n) => n.type === 'particle-reveal' && g.edges.some((e) => e.from.node === id && e.to.node === n.id && e.to.port === 'image'));
  if (have) return { graph: g, revealId: have.id, created: false };
  const reveal = addNode(g, registry, 'particle-reveal', { x: node.x + SHIFT, y: node.y });
  let next = connect(reveal.graph, registry, { node: id, port: imageOutOf(registry.get(node.type))! }, { node: reveal.node.id, port: 'image' });
  const keys = addNode(next, registry, 'keyframes', { x: node.x, y: node.y + 260 }, { curve: gatherAndRest() });
  next = connect(keys.graph, registry, { node: keys.node.id, port: 'value' }, { node: reveal.node.id, port: 'amount' });
  return { graph: next, revealId: reveal.node.id, created: true };
}
