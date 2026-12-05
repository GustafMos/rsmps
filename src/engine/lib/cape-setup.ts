/**
 * "Add a cape": a one-step setup for a 3D Character. It adds a Cape next to the character, turns on the character's 3D Model output by
 * wiring it into the Cape, and moves what the character's picture fed (an Output, effects...) over to the Cape's picture, which is the
 * same character with its cape on. If the character's 3D Model already feeds a 3D Scene, that wire now goes through the Cape instead, so
 * the scene gets the caped character. Real wires only; the editor runs it as one undo step.
 */
import type { Registry } from '../define';
import { addNode, connect, setParam } from '../graph';
import { moveOutgoing, shiftDownstream } from './boolean-setup';
import { LOOK_KEYS } from './scene-setup';
import type { GraphDoc, NodeInstance } from '../types';

const SHIFT = 320;

export const canAddCape = (node: NodeInstance | undefined): boolean => !!node && node.type === 'character-3d';

/** The Cape this character's 3D Model already feeds (null when none). */
export function capeOf(g: GraphDoc, id: string): string | null {
  const e = g.edges.find((x) => x.from.node === id && x.from.port === 'model' && g.nodes.find((n) => n.id === x.to.node)?.type === 'cape');
  return e ? e.to.node : null;
}

export function addCape(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; capeId: string; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canAddCape(node)) throw new Error('Select a 3D Character to add a cape to.');
  const already = capeOf(g, id);
  if (already) return { graph: g, capeId: already, created: false };
  let next = shiftDownstream(g, id, new Set());
  const added = addNode(next, registry, 'cape', { x: node.x + SHIFT, y: node.y });
  next = added.graph;
  const capeId = added.node.id;
  // it looks the same as the character did: light, built-in camera, and a wired Camera and "Size from"
  for (const k of LOOK_KEYS) if (k in node.params && k in added.node.params) next = setParam(next, capeId, k, node.params[k]);
  for (const port of ['camera', 'size']) {
    const w = g.edges.find((e) => e.to.node === id && e.to.port === port);
    if (w) next = connect(next, registry, w.from, { node: capeId, port });
  }
  // a 3D Scene that the character's model feeds gets the caped character instead (same wire, now through the Cape)
  const scenes = new Set(next.nodes.filter((n) => n.type === 'scene-3d').map((n) => n.id));
  next = { ...next, edges: next.edges.map((e) => (e.from.node === id && e.from.port === 'model' && scenes.has(e.to.node) ? { ...e, from: { node: capeId, port: 'model' } } : e)) };
  // the character's 3D Model goes into the Cape (this is what turns the 3D Model output on)
  next = connect(next, registry, { node: id, port: 'model' }, { node: capeId, port: 'character' });
  // what the character's picture fed now comes from the Cape (not the scenes, which draw their own picture)
  next = moveOutgoing(next, id, 'image', capeId, 'image', new Set([capeId, ...scenes]));
  return { graph: next, capeId, created: true };
}
