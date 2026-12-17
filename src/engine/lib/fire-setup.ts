/**
 * "Set on fire": a one-step setup for any node that makes Points (Simulate Points, To Points, Noise Move...). It adds a Smoke & Fire 3D
 * next to it, wires the points into its "Burn from these points", and, when the points already go on to a 3D Scene, puts the fire in that
 * same scene (its 3D Model into the scene's 3D Models). Real wires only; the editor runs it as one undo step.
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import { defOf } from '../group';
import { downstreamOf } from './boolean-setup';
import type { GraphDoc, NodeInstance } from '../types';

const SHIFT = 320;
const DROP = 180;

/** The port of this node that makes Points (null when it has none). */
export function pointsPortOf(registry: Registry, node: NodeInstance | undefined): string | null {
  const def = node ? defOf(registry, node) : undefined;
  if (!def) return null;
  // an output the node keeps hidden until asked for (Screen Touch's Touches, behind Advanced outputs) is not something to set on fire yet
  for (const [name, o] of Object.entries(def.outputs ?? {})) {
    const out = o as { type: string; visibleIf?: (p: Record<string, unknown>) => boolean };
    if (out.type === 'points' && (!out.visibleIf || out.visibleIf(node?.params ?? {}))) return name;
  }
  return null;
}

export const canSetOnFire = (registry: Registry, node: NodeInstance | undefined): boolean => pointsPortOf(registry, node) !== null;

/** The Smoke & Fire 3D that already burns from this node's points (null when none). */
export function fireOf(g: GraphDoc, id: string): string | null {
  const e = g.edges.find((x) => x.from.node === id && x.to.port === 'points' && g.nodes.find((n) => n.id === x.to.node)?.type === 'smoke-fire-3d');
  return e ? e.to.node : null;
}

export function setOnFire(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; fireId: string; sceneId: string | null; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  const port = node ? pointsPortOf(registry, node) : null;
  if (!node || !port) throw new Error('Select a node that makes points (Simulate Points, To Points...) to set on fire.');
  const already = fireOf(g, id);
  if (already) return { graph: g, fireId: already, sceneId: null, created: false };
  const added = addNode(g, registry, 'smoke-fire-3d', { x: node.x + SHIFT, y: node.y + DROP });
  let next = connect(added.graph, registry, { node: id, port }, { node: added.node.id, port: 'points' });
  // a 3D Scene downstream of the points (the cloud is drawn in it): the fire goes into the same scene
  const scene = [...downstreamOf(g, id)].map((n) => g.nodes.find((x) => x.id === n)).find((n) => n?.type === 'scene-3d');
  if (scene) next = connect(next, registry, { node: added.node.id, port: 'model' }, { node: scene.id, port: 'models' });
  return { graph: next, fireId: added.node.id, sceneId: scene?.id ?? null, created: true };
}
