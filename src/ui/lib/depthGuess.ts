/**
 * Is a picture made from a Live Depth that is only guessing? Read from the wires (docs/ENGINE.md): walk upstream from the node in question to a
 * Live Depth node. Whether that node guesses depends on this computer only (the model, the runtime), which `useDepthModel` answers.
 */
import { flattenGraph, PATH_SEP } from '../../engine/group';
import type { GraphDoc, NodeInstance } from '../../engine/types';

/**
 * The nodes that make what node `id` shows: it and everything wired into it, as the flat graph has them (the inside of groups). With `port`,
 * only what is wired into that input. `wired(node, port)`: does a wire arrive there.
 */
export function upstreamNodes(graph: GraphDoc, id: string, port?: string): { nodes: NodeInstance[]; wired: (node: string, port: string) => boolean } {
  const flat = flattenGraph(graph);
  const at = flat.alias.get(id) ?? id;
  const inbound = new Map<string, { from: string; to: string }[]>();
  for (const e of flat.graph.edges) {
    const l = inbound.get(e.to.node);
    const wire = { from: e.from.node, to: e.to.port };
    if (l) l.push(wire);
    else inbound.set(e.to.node, [wire]);
  }
  const stack: string[] = [];
  if (port !== undefined) stack.push(...(inbound.get(at) ?? []).filter((w) => w.to === port).map((w) => w.from));
  else if (flat.graph.nodes.some((n) => n.id === at)) stack.push(at);
  // an opened group is not a node of the flat graph: start from what feeds its outputs
  else for (const [key, ref] of flat.outputs) if (ref && key.startsWith(`${at}:`) && !key.slice(at.length + 1).includes(PATH_SEP)) stack.push(ref.node);
  const byId = new Map(flat.graph.nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const nodes: NodeInstance[] = [];
  while (stack.length) {
    const next = stack.pop()!;
    if (seen.has(next)) continue;
    seen.add(next);
    const n = byId.get(next);
    if (n) nodes.push(n);
    for (const w of inbound.get(next) ?? []) stack.push(w.from);
  }
  return { nodes, wired: (node, p) => !!inbound.get(node)?.some((w) => w.to === p) };
}

/**
 * True when a Live Depth with a picture wired in feeds node `id` (a path inside groups), or is it. With `port`, only what is wired into that
 * input counts. A bypassed Live Depth passes the picture on and guesses nothing.
 */
export function fedByLiveDepth(graph: GraphDoc, id: string, port?: string): boolean {
  const up = upstreamNodes(graph, id, port);
  return up.nodes.some((n) => n.type === 'depth-live' && !n.bypass && up.wired(n.id, 'image'));
}
