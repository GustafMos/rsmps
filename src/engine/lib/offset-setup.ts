/**
 * "Add an offset on top of the wire": what an on-picture handle does when it drags a setting that another node drives. The offset lives in
 * a node the user can see and remove, wired in with real wires (wires are the only connections; nothing is stored behind the scenes):
 *
 *   - a number wire: source -> Math (Add) A, the offset in Math's unwired B, Math -> setting;
 *   - a vector wire into a bundle socket (Move, Rotate): source -> Vector Math (Add) A, a Vector node (the offset) -> B.
 *
 * An Add node that is already there and feeds only this wire is used again instead of stacking another. Pure.
 */
import type { Registry } from '../define';
import { paramBundles } from '../define';
import { addNode, connect, outputType, reconnect } from '../graph';
import { defOf } from '../group';
import type { Edge, GraphDoc, NodeInstance } from '../types';

export interface OffsetSource {
  /** 'number' = the setting's own wire; 'vector' = a wire into the bundle socket that holds the setting. */
  kind: 'number' | 'vector';
  edge: Edge;
  /** Which of x, y, z the setting takes from a vector wire (0 for a number). */
  index: number;
}

/** The wire that drives this setting, when an offset can be added to it. Null for no wire or a Motion wire (only number and vector wires can be added to). */
export function offsetSourceOf(graph: GraphDoc, registry: Registry, nodeId: string, key: string): OffsetSource | null {
  const node = graph.nodes.find((n) => n.id === nodeId);
  const def = defOf(registry, node);
  if (!def || (def.params as Record<string, { type: string }>)[key]?.type !== 'number') return null;
  // a wire on the setting itself wins over a bundle wire (as the engine does), so it is the one that decides
  const own = graph.edges.find((e) => e.to.node === nodeId && e.to.port === key);
  if (own) return outputType(graph, registry, own.from.node, own.from.port) === 'number' && registry.get('math') ? { kind: 'number', edge: own, index: 0 } : null;
  for (const b of paramBundles(def)) {
    const index = b.members.indexOf(key);
    const edge = index < 0 ? undefined : graph.edges.find((e) => e.to.node === nodeId && e.to.port === b.port);
    if (!edge) continue;
    const usable = outputType(graph, registry, edge.from.node, edge.from.port) === 'vector' && registry.get('vector-math') && registry.get('vector');
    return usable ? { kind: 'vector', edge, index } : null;
  }
  return null;
}

/** The number setting an offset is written to, and what it holds now. */
export interface OffsetTarget {
  node: string;
  param: string;
  base: number;
}

export interface OffsetResult {
  graph: GraphDoc;
  target: OffsetTarget;
  /** The title of the node that was added, or null when one that was there is used. */
  added: string | null;
}

const wiresInto = (g: GraphDoc, id: string, port: string) => g.edges.filter((e) => e.to.node === id && e.to.port === port);
const onlyFeeds = (g: GraphDoc, edge: Edge) => g.edges.filter((e) => e.from.node === edge.from.node).length === 1;
const numberOf = (n: NodeInstance, key: string, dflt: number): number => (typeof n.params[key] === 'number' ? (n.params[key] as number) : dflt);

/** The offset setting of an Add node that is already between the source and this wire's end, or null. */
function existing(g: GraphDoc, source: OffsetSource): OffsetTarget | null {
  const n = g.nodes.find((x) => x.id === source.edge.from.node);
  if (!n || n.bypass || n.params.op !== undefined && n.params.op !== 'add' || !onlyFeeds(g, source.edge)) return null;
  if (source.kind === 'number') {
    if (n.type !== 'math' || n.params.clamp === true || wiresInto(g, n.id, 'b').length) return null;
    return { node: n.id, param: 'b', base: numberOf(n, 'b', 1) };
  }
  if (n.type !== 'vector-math' || source.edge.from.port !== 'vector') return null;
  const b = wiresInto(g, n.id, 'b');
  const v = b.length === 1 ? g.nodes.find((x) => x.id === b[0].from.node) : undefined;
  // the offset Vector: feeds only B, has no wires of its own and no multiplier
  if (!v || v.type !== 'vector' || v.bypass || numberOf(v, 'amount', 1) !== 1 || !onlyFeeds(g, b[0]) || g.edges.some((e) => e.to.node === v.id)) return null;
  const param = 'xyz'[source.index];
  return { node: v.id, param, base: numberOf(v, param, 0) };
}

/** Make sure there is an offset to write for the setting `key` of `nodeId`. Null when this wire cannot take one. */
export function ensureOffset(graph: GraphDoc, registry: Registry, nodeId: string, key: string): OffsetResult | null {
  const source = offsetSourceOf(graph, registry, nodeId, key);
  if (!source) return null;
  const have = existing(graph, source);
  if (have) return { graph, target: have, added: null };
  const to = graph.nodes.find((n) => n.id === nodeId)!;
  const at = { x: to.x - 260, y: to.y + 40 };
  const { edge } = source;
  if (source.kind === 'number') {
    const made = addNode(graph, registry, 'math', at, { op: 'add', b: 0 });
    const id = made.node.id;
    const fed = reconnect(made.graph, registry, edge.from, { ...edge, to: { node: id, port: 'a' } });
    return { graph: connect(fed, registry, { node: id, port: 'value' }, edge.to), target: { node: id, param: 'b', base: 0 }, added: registry.get('math')!.title };
  }
  let g = graph;
  // an unwired B of an Add node only needs the Vector
  const src = g.nodes.find((n) => n.id === edge.from.node);
  let adder = src?.type === 'vector-math' && !src.bypass && (src.params.op ?? 'add') === 'add' && edge.from.port === 'vector' && onlyFeeds(g, edge) && !wiresInto(g, src.id, 'b').length ? src.id : null;
  let added = registry.get('vector')!.title;
  if (!adder) {
    const made = addNode(g, registry, 'vector-math', at, { op: 'add' });
    adder = made.node.id;
    added = registry.get('vector-math')!.title;
    g = connect(made.graph, registry, edge.from, { node: adder, port: 'a' });
    g = connect(g, registry, { node: adder, port: 'vector' }, edge.to);
  }
  const v = addNode(g, registry, 'vector', { x: at.x - 260, y: at.y + 90 });
  g = connect(v.graph, registry, { node: v.node.id, port: 'vector' }, { node: adder, port: 'b' });
  return { graph: g, target: { node: v.node.id, param: 'xyz'[source.index], base: 0 }, added };
}
