/**
 * "Cache this shot": a Cache / Bake node right after the picture a shot ends in, made of REAL wires (nothing implicit). Every wire that
 * left the picture output now leaves the Cache node's Image output and one new wire goes picture -> Cache, so the visible graph shows what
 * happened and deleting the Cache node undoes it. Also the pure decisions the editor action needs: which nodes end a shot, and which
 * unfinished process jobs (simulation caches...) must run before the bake, deepest first. Pure functions on one graph level.
 */
import type { Registry } from '../define';
import { defOf } from '../group';
import { addNode, connect } from '../graph';
import { processOrder, type ProcessStatus } from '../process';
import type { GraphDoc, NodeInstance } from '../types';
import { stackOf, TRACK_CAMERA_ID } from './track-setup';

export const CACHE_NODE_ID = 'cache';

/** Node types a shot usually ends in, and the picture output "Cache this shot" takes. */
const SHOT_ENDS: Record<string, string> = { stack: 'image', 'scene-3d': 'image' };

export interface CachedShot {
  graph: GraphDoc;
  cacheId: string;
  /** false when a Cache / Bake already sat right after the picture (nothing was changed) */
  created: boolean;
}

/** Rough node width and the space left around the new node (graph units); the real width is a UI matter, this only decides "is there room". */
const NODE_W = 216;
const PLACE_GAP = 40;

/**
 * Where the new Cache node goes: centred in the gap between the shot's node and its first node downstream (the nearest one to the right)
 * when the gap is wide enough for it with some air on both sides; otherwise 340 to the right, as before (it may then sit over a node:
 * tidy it with Auto-layout). Pure: positions in, a position out.
 */
export function cachePlacement(shot: { x: number; y: number }, downstream: readonly { x: number; y: number }[]): { x: number; y: number } {
  const fallback = { x: shot.x + 340, y: shot.y };
  const right = downstream.filter((d) => d.x > shot.x);
  if (!right.length) return fallback;
  const first = right.reduce((a, b) => (b.x < a.x ? b : a));
  const free = first.x - (shot.x + NODE_W);
  if (free < NODE_W + 2 * PLACE_GAP) return fallback;
  return { x: Math.round(shot.x + NODE_W + (free - NODE_W) / 2), y: shot.y };
}

/** The Cache / Bake node that sits directly after `port` of `nodeId` (fed by it), if any. */
export function cacheAfter(g: GraphDoc, nodeId: string, port: string): NodeInstance | null {
  for (const e of g.edges) {
    if (e.from.node !== nodeId || e.from.port !== port || e.to.port !== 'image') continue;
    const n = g.nodes.find((x) => x.id === e.to.node);
    if (n && n.type === CACHE_NODE_ID) return n;
  }
  return null;
}

/**
 * Put a Cache / Bake right after `nodeId`'s picture output `port`. Every wire that left that output is moved (in place, so layer order of
 * multi-input sockets is kept) to the Cache's Image output, and one new wire goes node -> Cache. Reuses a Cache that is already there.
 */
export function insertCacheAfter(g: GraphDoc, registry: Registry, nodeId: string, port = 'image'): CachedShot {
  const node = g.nodes.find((n) => n.id === nodeId);
  const def = node && defOf(registry, node);
  if (!node || !def) throw new Error('That node is not here any more.');
  if ((def.outputs as Record<string, { type: string }>)[port]?.type !== 'image') throw new Error('This node has no picture to cache.');
  if (node.type === CACHE_NODE_ID) throw new Error('This is already a Cache / Bake node.');
  const existing = cacheAfter(g, nodeId, port);
  if (existing) return { graph: g, cacheId: existing.id, created: false };
  const consumers = new Set(g.edges.filter((e) => e.from.node === nodeId && e.from.port === port).map((e) => e.id));
  const downstream = g.edges.filter((e) => consumers.has(e.id)).map((e) => g.nodes.find((n) => n.id === e.to.node)).filter((n): n is NodeInstance => !!n);
  const added = addNode(g, registry, CACHE_NODE_ID, cachePlacement(node, downstream));
  let next = connect(added.graph, registry, { node: nodeId, port }, { node: added.node.id, port: 'image' });
  next = { ...next, edges: next.edges.map((e) => (consumers.has(e.id) ? { ...e, from: { node: added.node.id, port: 'image' } } : e)) };
  return { graph: next, cacheId: added.node.id, created: true };
}

/** Where "Cache this shot" would act for `node`: the node and picture output to cache after, or null when it is not offered. */
export function shotEnd(g: GraphDoc, registry: Registry, node: NodeInstance): { node: string; port: string } | null {
  if (node.bypass) return null;
  const port = SHOT_ENDS[node.type];
  if (port) return { node: node.id, port };
  if (node.type === TRACK_CAMERA_ID) {
    const stack = stackOf(g, registry, node.id);
    return stack ? { node: stack.id, port: 'image' } : null;
  }
  return null;
}

/**
 * The unfinished process jobs that must run BEFORE the bake of `cacheId`, deepest first. `graph` is the document as the engine evaluates it
 * (ids are path ids). A node counts when it has a process, is not bypassed and is not done: simulation caches (their stand-in is a live
 * calculation, which is what makes the shot heavy) and anything an export needs; a Track that was never run is left alone (its stand-in
 * is the clip, so the picture is right without it). Cache / Bake nodes upstream are not run (baking them again would only copy pictures).
 * A finished job that serves a stored result and reads only lazy inputs hides everything before it.
 */
export function shotJobs(graph: GraphDoc, registry: Registry, statusOf: (nodeId: string) => ProcessStatus | null, cacheId: string): string[] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const inbound = new Map<string, string[]>();
  for (const e of graph.edges) {
    const l = inbound.get(e.to.node);
    if (l) l.push(e.from.node);
    else inbound.set(e.to.node, [e.from.node]);
  }
  const reach = new Set<string>();
  const stack = [cacheId];
  while (stack.length) {
    const id = stack.pop()!;
    if (reach.has(id)) continue;
    reach.add(id);
    const node = byId.get(id);
    const def = node && defOf(registry, node);
    if (node && id !== cacheId && def?.process && !node.bypass && node.type !== CACHE_NODE_ID && statusOf(id)?.state === 'done') {
      const lazyOnly = Object.values(def.inputs as Record<string, { lazy?: boolean }>).every((i) => i.lazy === true);
      if (lazyOnly) continue;
    }
    for (const from of inbound.get(id) ?? []) stack.push(from);
  }
  const wanted = (id: string): boolean => {
    const node = byId.get(id);
    const def = node && defOf(registry, node);
    if (id === cacheId || !node || !def?.process || node.bypass || node.type === CACHE_NODE_ID) return false;
    const st = statusOf(id);
    if (!st || st.state === 'done') return false;
    if (def.process.required === 'once-run' && !st.referenced) return false;
    return true;
  };
  const sub: GraphDoc = { ...graph, nodes: graph.nodes.filter((n) => reach.has(n.id)), edges: graph.edges.filter((e) => reach.has(e.from.node) && reach.has(e.to.node)) };
  return processOrder(sub, registry, [cacheId]).filter(wanted);
}
