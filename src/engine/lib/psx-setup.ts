/**
 * "Retro 3D look" on a 3D Scene: the one-step setup for an early 3D console picture. It switches the scene's Retro 3D settings on (a small
 * picture, wobbling corners, swimming textures, light at the corners, hard pixels) and puts Dither (Bits per color) and a Sharp Resize
 * back to full size at the end of the chain that starts at the scene: in front of the Output when there is one. Real nodes and wires
 * only; the editor runs it as one undo step. Pressing it again only sets the scene.
 */
import type { Registry } from '../define';
import { addNode, connect, setParam } from '../graph';
import { defOf } from '../group';
import type { Edge, GraphDoc } from '../types';

export const PSX_SCENE = { pictureLines: 240, vertexSnap: 240, textureWarp: 0.4, vertexLight: true, hardPixels: true } as const;
const SHIFT = 260;

export function psxSetup(g: GraphDoc, registry: Registry, sceneId: string): { graph: GraphDoc; added: boolean } {
  const scene = g.nodes.find((n) => n.id === sceneId);
  if (scene?.type !== 'scene-3d') throw new Error('Select a 3D Scene.');
  let next = g;
  for (const [k, v] of Object.entries(PSX_SCENE)) next = setParam(next, sceneId, k, v);
  // everything the scene's picture flows into, nearest first
  const carries = (e: Edge) => {
    const from = next.nodes.find((n) => n.id === e.from.node);
    return !!from && defOf(registry, from)?.outputs[e.from.port]?.type === 'image';
  };
  const reached = [sceneId];
  for (const id of reached) for (const e of next.edges) if (e.from.node === id && e.from.port !== 'depth' && carries(e) && !reached.includes(e.to.node)) reached.push(e.to.node);
  const typeOf = (id: string) => next.nodes.find((n) => n.id === id)!.type;
  if (reached.some((id) => typeOf(id) === 'dither' && next.nodes.find((n) => n.id === id)!.params.mode === 'bits')) return { graph: next, added: false };
  const isOutput = (id: string) => defOf(registry, next.nodes.find((n) => n.id === id))?.category === 'output';
  const out = next.edges.find((e) => reached.includes(e.from.node) && carries(e) && isOutput(e.to.node));
  // without an Output: after the last step that still makes a picture
  const last = [...reached].reverse().find((id) => !isOutput(id) && defOf(registry, next.nodes.find((n) => n.id === id))?.outputs.image?.type === 'image') ?? sceneId;
  const from = out ? out.from : { node: last, port: 'image' };
  const at = next.nodes.find((n) => n.id === from.node)!;
  const dither = addNode(next, registry, 'dither', { x: at.x + SHIFT, y: at.y + 160 });
  next = dither.graph;
  for (const [k, v] of [['mode', 'bits'], ['bits', 5]] as const) next = setParam(next, dither.node.id, k, v);
  const up = addNode(next, registry, 'resize', { x: at.x + 2 * SHIFT, y: at.y + 160 });
  next = up.graph;
  for (const [k, v] of [['mode', 'exact'], ['width', g.project.width], ['height', g.project.height], ['filter', 'nearest']] as const) next = setParam(next, up.node.id, k, v);
  next = connect(next, registry, from, { node: dither.node.id, port: 'image' });
  next = connect(next, registry, { node: dither.node.id, port: 'image' }, { node: up.node.id, port: 'image' });
  if (out) next = connect(next, registry, { node: up.node.id, port: 'image' }, out.to);
  return { graph: next, added: true };
}
