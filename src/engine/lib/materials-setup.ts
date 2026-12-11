/**
 * "Turn into sand / liquid / snow / jelly / crumbles / melts": a one-step setup on a 3D Object. Every node and wire is real and visible:
 *
 *   3D Object ─► To Points (Fill the inside) ─► Set Material ─► Simulate Materials ─► Draw Points
 *
 * Whatever took the object's picture now takes the Draw Points picture (and the object's camera, when it has one, also goes into Draw
 * Points), so the object visibly falls apart where it stood. Pure function on one graph level (the editor runs it as ONE undo step).
 * If the object already has this chain, nothing is added: only the material is changed.
 */
import type { Registry } from '../define';
import { defOf } from '../group';
import { addNode, connect, setParam } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';
import { downstreamOf } from './boolean-setup';

export const TURN_INTO = ['sand', 'liquid', 'snow', 'jelly', 'crumbles', 'melts'] as const;
export type TurnInto = (typeof TURN_INTO)[number];
/** Plain labels for the buttons. */
export const TURN_INTO_LABEL: Record<TurnInto, string> = { sand: 'Sand', liquid: 'Liquid', snow: 'Snow', jelly: 'Jelly', crumbles: 'Crumbles', melts: 'Melts' };

const NO_CHANGE = { changeTo: 'none' };
/**
 * What each button sets on Set Material. The plain ones also switch "Changes into" off, so pressing Sand after Melts gives plain sand.
 * Crumbles: firm jelly that keeps its shape until it lands, then turns into sand when hit hard. Melts: snow that turns into liquid after 1.5 s.
 */
export const TURN_INTO_PARAMS: Record<TurnInto, Record<string, unknown>> = {
  sand: { material: 'sand', ...NO_CHANGE },
  liquid: { material: 'liquid', ...NO_CHANGE },
  snow: { material: 'snow', ...NO_CHANGE },
  jelly: { material: 'jelly', ...NO_CHANGE },
  crumbles: { material: 'jelly', stiff: 0.8, changeTo: 'sand', changeWhen: 'hit', changeHard: 0.12, changeSpread: 0.3 },
  melts: { material: 'snow', changeTo: 'liquid', changeWhen: 'age', changeAt: 1.5, changeSpread: 0.3 },
};

/**
 * Points the object is cut into. About 10 000: enough for a heap or a splash, and a phone's graphics card keeps up (40 000 points with
 * a fine grid froze one). Raise it on To Points for more detail.
 */
export const TURN_INTO_POINTS = 10000;
const STEP = 340;

/** Objects that offer it: anything with a 3D Model output, when the four nodes exist. */
export const canTurnInto = (node: NodeInstance | undefined, registry: Registry): boolean =>
  !!node && !!defOf(registry, node)?.outputs.model && ['to-points', 'set-material', 'simulate-materials', 'draw-points'].every((t) => !!registry.get(t));

export interface TurnedInto {
  toPoints: NodeInstance;
  material: NodeInstance;
  simulate: NodeInstance;
  draw: NodeInstance;
}

const nodeOf = (g: GraphDoc, id: string) => g.nodes.find((n) => n.id === id);
const fed = (g: GraphDoc, from: string, fromPort: string, type: string) => {
  for (const e of g.edges) {
    if (e.from.node !== from || e.from.port !== fromPort) continue;
    const n = nodeOf(g, e.to.node);
    if (n?.type === type) return n;
  }
  return null;
};

/** The chain this object already has (its model into To Points into Set Material into Simulate Materials into Draw Points), or null. */
export function turnedIntoOf(g: GraphDoc, objId: string): TurnedInto | null {
  const toPoints = fed(g, objId, 'model', 'to-points');
  const material = toPoints && fed(g, toPoints.id, 'points', 'set-material');
  const simulate = material && fed(g, material.id, 'points', 'simulate-materials');
  const draw = simulate && (fed(g, simulate.id, 'points', 'draw-points') ?? fed(g, simulate.id, 'points', 'liquid-surface'));
  return toPoints && material && simulate && draw ? { toPoints, material, simulate, draw } : null;
}

/** The node that draws the end of the chain: plain liquid becomes a smooth surface (Liquid Surface), everything else dots (Draw Points). */
const drawTypeFor = (what: TurnInto, registry: Registry): string => (what === 'liquid' && registry.get('liquid-surface') ? 'liquid-surface' : 'draw-points');

/** Which button matches Set Material now (what it is turned into), or null (another material, or settings changed by hand to something else). */
export const materialOf = (g: GraphDoc, objId: string): TurnInto | null => {
  const p = turnedIntoOf(g, objId)?.material.params;
  if (!p) return null;
  const changes = p.changeTo !== undefined && p.changeTo !== 'none';
  if (changes) return p.material === 'jelly' && p.changeTo === 'sand' && p.changeWhen === 'hit' ? 'crumbles' : p.material === 'snow' && p.changeTo === 'liquid' && p.changeWhen === 'age' ? 'melts' : null;
  return p.material === 'sand' || p.material === 'liquid' || p.material === 'snow' || p.material === 'jelly' ? p.material : null;
};

export function turnInto(g: GraphDoc, registry: Registry, objId: string, what: TurnInto): { graph: GraphDoc; drawId: string; created: boolean } {
  const obj = nodeOf(g, objId);
  if (!obj || !canTurnInto(obj, registry)) throw new Error('Select a 3D Object to turn into sand, liquid, snow, jelly, crumbles or melts.');
  const have = turnedIntoOf(g, objId);
  const set = TURN_INTO_PARAMS[what];
  if (have) {
    const next = Object.entries(set).reduce((acc, [k, v]) => setParam(acc, have.material.id, k, v), g);
    // the same node, same wires: only what draws changes (Liquid Surface for liquid, Draw Points for the rest)
    const want = drawTypeFor(what, registry);
    const swap = have.draw.type !== want ;
    return { graph: swap ? { ...next, nodes: next.nodes.map((n) => (n.id === have.draw.id ? { ...n, type: want, params: {} } : n)) } : next, drawId: have.draw.id, created: false };
  }
  // make room: what takes the object's picture moves right, past the four new nodes
  const down = downstreamOf(g, objId);
  const room = 4 * STEP;
  const spaced: GraphDoc = { ...g, nodes: g.nodes.map((n) => (down.has(n.id) && n.x >= obj.x ? { ...n, x: n.x + room } : n)) };
  const x = obj.x + STEP;
  const y = obj.y;
  const pts = addNode(spaced, registry, 'to-points', { x, y }, { from: 'model', where: 'inside', count: TURN_INTO_POINTS });
  const mat = addNode(pts.graph, registry, 'set-material', { x: x + STEP, y }, set);
  const sim = addNode(mat.graph, registry, 'simulate-materials', { x: x + 2 * STEP, y }, { detail: 'draft' });
  const draw = addNode(sim.graph, registry, drawTypeFor(what, registry), { x: x + 3 * STEP, y }, {});
  const ids = new Set([pts.node.id, mat.node.id, sim.node.id, draw.node.id]);
  let next = draw.graph;
  const c = (a: string, ap: string, b: string, bp: string) => (next = connect(next, registry, { node: a, port: ap }, { node: b, port: bp }));
  c(objId, 'model', pts.node.id, 'model');
  c(pts.node.id, 'points', mat.node.id, 'points');
  c(mat.node.id, 'points', sim.node.id, 'points');
  c(sim.node.id, 'points', draw.node.id, 'points');
  // the camera the object is seen through also sees the points (one camera, so the points stay where the object was)
  const cam = g.edges.find((e) => e.to.node === objId && e.to.port === 'camera');
  if (cam) c(cam.from.node, cam.from.port, draw.node.id, 'camera');
  // whatever took the object's picture takes the points' picture
  next = { ...next, edges: next.edges.map((e) => (e.from.node === objId && e.from.port === 'image' && !ids.has(e.to.node) ? { ...e, from: { node: draw.node.id, port: 'image' } } : e)) };
  return { graph: next, drawId: draw.node.id, created: true };
}
