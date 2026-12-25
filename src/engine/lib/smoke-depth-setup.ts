/**
 * The one-step setups of the two depth smoke nodes. Real wires only; the editor runs each as one undo step and shows the result.
 *  - "Turn into smoke" / "Turn into fire and smoke" on a picture source: adds Live Depth (fed by the source) and Depth Smoke or Depth Fire &
 *    Smoke (Depth and Picture wired). One already on this picture is shown instead (nothing added), and a Live Depth it feeds is reused.
 *  - "Set it on fire" on a Depth Smoke: a Depth Fire & Smoke beside it fed by the same wires. The Depth Smoke and its wires stay.
 */
import type { Registry } from '../define';
import { addNode, connect, setParam } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';
import { imageOutOf } from './facing-setup';

const SHIFT = 320;
const DROP = 220;
const SMOKE = 'smoke-from-depth';
const FIRE = 'depth-fire-smoke';

const canTurn = (node: NodeInstance | undefined, registry: Registry, type: string): boolean =>
  !!node && registry.get(node.type)?.category === 'input' && !!imageOutOf(registry.get(node.type)) && !!registry.get('depth-live') && !!registry.get(type);

export const canTurnIntoSmoke = (node: NodeInstance | undefined, registry: Registry): boolean => canTurn(node, registry, SMOKE);
export const canTurnIntoFireSmoke = (node: NodeInstance | undefined, registry: Registry): boolean => canTurn(node, registry, FIRE);

/** The node of `type` whose `port` is fed by this picture, if there is one. */
const fedBy = (g: GraphDoc, id: string, type: string, port: string) =>
  g.nodes.find((n) => n.type === type && g.edges.some((e) => e.from.node === id && e.to.node === n.id && e.to.port === port));

/** `at`, or the first place below it with no node on it. */
function freeBelow(g: GraphDoc, at: { x: number; y: number }): { x: number; y: number } {
  let y = at.y;
  while (g.nodes.some((n) => Math.abs(n.x - at.x) < 240 && Math.abs(n.y - y) < 160)) y += DROP;
  return { x: at.x, y };
}

function turnInto(g: GraphDoc, registry: Registry, id: string, type: string, refusal: string): { graph: GraphDoc; nodeId: string; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canTurn(node, registry, type)) throw new Error(refusal);
  const have = fedBy(g, id, type, 'image');
  if (have) return { graph: g, nodeId: have.id, created: false };
  const out = imageOutOf(registry.get(node.type))!;
  let next = g;
  let depthId = fedBy(g, id, 'depth-live', 'image')?.id;
  if (!depthId) {
    const d = addNode(next, registry, 'depth-live', { x: node.x + SHIFT, y: node.y + DROP });
    depthId = d.node.id;
    next = connect(d.graph, registry, { node: id, port: out }, { node: depthId, port: 'image' });
  }
  const made = addNode(next, registry, type, freeBelow(next, { x: node.x + 2 * SHIFT, y: node.y }));
  next = connect(made.graph, registry, { node: id, port: out }, { node: made.node.id, port: 'image' });
  next = connect(next, registry, { node: depthId, port: 'depth' }, { node: made.node.id, port: 'depth' });
  return { graph: next, nodeId: made.node.id, created: true };
}

export function turnIntoSmoke(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; smokeId: string; created: boolean } {
  const r = turnInto(g, registry, id, SMOKE, 'Select a camera, video or picture source to turn it into smoke.');
  return { graph: r.graph, smokeId: r.nodeId, created: r.created };
}

export function turnIntoFireSmoke(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; fireId: string; created: boolean } {
  const r = turnInto(g, registry, id, FIRE, 'Select a camera, video or picture source to turn it into fire and smoke.');
  return { graph: r.graph, fireId: r.nodeId, created: r.created };
}

/* ------------------------------------ Set it on fire ----------------------------------- */

/** The inputs both nodes take. */
const SHARED_INPUTS = ['depth', 'image', 'mask', 'lights', 'camera'];
/** Settings that say what is in it and how it is seen: the new node starts with the Depth Smoke's, so the two line up. */
const SHARED_PARAMS = ['near', 'far', 'relief', 'thickness', 'turn', 'tilt', 'zoom'];

export const canSetSmokeOnFire = (node: NodeInstance | undefined, registry: Registry): boolean => node?.type === SMOKE && !!registry.get(FIRE);

const feeds = (g: GraphDoc, id: string) => g.edges.filter((e) => e.to.node === id && SHARED_INPUTS.includes(e.to.port));
const feedKey = (g: GraphDoc, id: string) => feeds(g, id).map((e) => `${e.from.node}.${e.from.port}>${e.to.port}`).sort().join('|');

/** The Depth Fire & Smoke already fed like this Depth Smoke, or null. */
export function fireBeside(g: GraphDoc, id: string): string | null {
  const key = feedKey(g, id);
  return g.nodes.find((n) => n.type === FIRE && feedKey(g, n.id) === key)?.id ?? null;
}

export function setSmokeOnFire(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; fireId: string; created: boolean } {
  const smoke = g.nodes.find((n) => n.id === id);
  if (!smoke || !canSetSmokeOnFire(smoke, registry)) throw new Error('Select a Depth Smoke to set it on fire.');
  const already = fireBeside(g, id);
  if (already) return { graph: g, fireId: already, created: false };
  const made = addNode(g, registry, FIRE, freeBelow(g, { x: smoke.x, y: smoke.y + DROP }));
  let next = made.graph;
  for (const k of SHARED_PARAMS) if (smoke.params[k] !== undefined) next = setParam(next, made.node.id, k, smoke.params[k]);
  // in wire order, so several Lights keep their order
  for (const e of feeds(g, id)) next = connect(next, registry, e.from, { node: made.node.id, port: e.to.port });
  return { graph: next, fireId: made.node.id, created: true };
}
