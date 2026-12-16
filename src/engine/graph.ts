/**
 * Pure helpers for editing a GraphDoc. Every function returns a new document
 * (never mutates), so the UI can keep undo history by reference.
 */
import { destinationCount, hasExtraOn } from './lib/output-destinations';
import { Registry, canConnect, paramSocketType } from './define';
import { defaultParams } from './engine';
import { resolveParams } from './audio/params';
import { defOf, groupData, GROUP_MAX_DEPTH, GROUP_TYPE } from './group';
import { DEFAULT_PROJECT, type Edge, type GraphDoc, type NodeInstance, type SocketType } from './types';

let counter = 0;
export function uid(prefix: string): string {
  counter++;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

export function createGraph(name = 'Untitled'): GraphDoc {
  return { schema: 'rsmps/graph', version: 2, name, project: { ...DEFAULT_PROJECT }, nodes: [], edges: [], frames: [] };
}

export function addNode(
  graph: GraphDoc,
  registry: Registry,
  type: string,
  at: { x: number; y: number } = { x: 0, y: 0 },
  params: Record<string, unknown> = {},
): { graph: GraphDoc; node: NodeInstance } {
  const def = registry.get(type);
  if (!def) throw new Error(`Unknown node type "${type}"`);
  const node: NodeInstance = { id: uid('n'), type, x: at.x, y: at.y, params: { ...defaultParams(def), ...params } };
  return { graph: { ...graph, nodes: [...graph.nodes, node] }, node };
}

/** Socket type of an output port, or null. */
export function outputType(graph: GraphDoc, registry: Registry, nodeId: string, port: string): SocketType | null {
  const node = graph.nodes.find((n) => n.id === nodeId);
  const def = defOf(registry, node);
  return def?.outputs[port]?.type ?? null;
}

/** Socket type an input port (or param socket) accepts, and whether it takes several wires. */
export function inputType(
  graph: GraphDoc,
  registry: Registry,
  nodeId: string,
  port: string,
): { type: SocketType; multi: boolean } | null {
  const node = graph.nodes.find((n) => n.id === nodeId);
  const def = defOf(registry, node);
  if (!def) return null;
  const input = def.inputs[port];
  if (input) return { type: input.type, multi: !!input.multi };
  const pt = paramSocketType(def, port);
  return pt ? { type: pt, multi: false } : null;
}

/**
 * Does a chain of wires lead from the node `from` to the node `target`? A wire into a feedback node (Previous Value), or out of a delayed output,
 * does not count: it is read one frame later. A node with slot outputs (OutputDef.slot) is two units, its early part (`id|slot`) and its main
 * part (`id`): a wire out of a slot output leaves the early part, a wire into an `afterSlot` input enters only the main part, any other input
 * feeds both. So a loop that leaves a slot output and re-enters the same node through an `afterSlot` input is no loop; every other way back is.
 * `from` is a node id or an early-part unit (`id|slot`); `targetUnit` is the unit looked for.
 */
function reaches(graph: GraphDoc, registry: Registry, from: string, target: string, targetUnit = target): boolean {
  const seen = new Set<string>();
  const stack = [from];
  const feedback = new Set(graph.nodes.filter((n) => defOf(registry, n)?.feedback).map((n) => n.id));
  const unitOf = (node: string, port: string) => (defOf(registry, graph.nodes.find((n) => n.id === node))?.outputs[port]?.slot ? `${node}|slot` : node);
  while (stack.length) {
    const unit = stack.pop()!;
    if (unit === targetUnit) return true;
    if (seen.has(unit)) continue;
    seen.add(unit);
    for (const e of graph.edges) {
      if (unitOf(e.from.node, e.from.port) !== unit || feedback.has(e.to.node)) continue;
      // a wire leaving a delayed output carries last frame's value: not a dependency of this frame
      if (defOf(registry, graph.nodes.find((n) => n.id === e.from.node))?.outputs[e.from.port]?.delayed) continue;
      const toDef = defOf(registry, graph.nodes.find((n) => n.id === e.to.node));
      const after = !!(toDef?.inputs[e.to.port] as { afterSlot?: true } | undefined)?.afterSlot;
      stack.push(e.to.node); // the main part is fed by every input
      if (!after && toDef && Object.values(toDef.outputs).some((o) => (o as { slot?: true }).slot)) stack.push(`${e.to.node}|slot`); // the early part by the others
    }
  }
  return false;
}

/** Would the wire `from` -> `to` close a loop that is not a legal slot loop (see `reaches`)? */
function loopsBack(graph: GraphDoc, registry: Registry, from: Edge['from'], to: Edge['to']): boolean {
  const fromSlot = !!defOf(registry, graph.nodes.find((n) => n.id === from.node))?.outputs[from.port]?.slot;
  const toDef = defOf(registry, graph.nodes.find((n) => n.id === to.node));
  const after = !!(toDef?.inputs[to.port] as { afterSlot?: true } | undefined)?.afterSlot;
  const sourceUnit = fromSlot ? `${from.node}|slot` : from.node;
  // the wire feeds the main part of its target, and the early part too unless the input is `afterSlot`
  if (reaches(graph, registry, to.node, from.node, sourceUnit)) return true;
  if (!after && toDef && Object.values(toDef.outputs).some((o) => (o as { slot?: true }).slot) && reaches(graph, registry, `${to.node}|slot`, from.node, sourceUnit)) return true;
  return false;
}

/** Why a wire cannot be made, or null if it can. */
export function connectError(graph: GraphDoc, registry: Registry, from: Edge['from'], to: Edge['to']): string | null {
  const ft = outputType(graph, registry, from.node, from.port);
  const tt = inputType(graph, registry, to.node, to.port);
  if (!ft) return 'No such output';
  if (!tt) return 'No such input';
  if (!canConnect(ft, tt.type)) return `Cannot connect ${ft} to ${tt.type}`;
  const toFeedback = !!defOf(registry, graph.nodes.find((n) => n.id === to.node))?.feedback;
  const fromDelayed = !!defOf(registry, graph.nodes.find((n) => n.id === from.node))?.outputs[from.port]?.delayed;
  if (!toFeedback && !fromDelayed && loopsBack(graph, registry, from, to)) return 'That would create a loop';
  return null;
}

/** Add a wire. A single-wire input drops its previous wire. Throws with a readable reason when invalid. */
export function connect(graph: GraphDoc, registry: Registry, from: Edge['from'], to: Edge['to']): GraphDoc {
  const err = connectError(graph, registry, from, to);
  if (err) throw new Error(err);
  const tt = inputType(graph, registry, to.node, to.port)!;
  const edges = graph.edges.filter((e) => {
    if (e.to.node !== to.node || e.to.port !== to.port) return true;
    if (!tt.multi) return false;
    return !(e.from.node === from.node && e.from.port === from.port);
  });
  return { ...graph, edges: [...edges, { id: uid('e'), from, to }] };
}

/**
 * Choose which conversion a wire uses (a way id from the wiring rulebook, conversions.ts), or `undefined` for the pair's default.
 * Returns a new document; an unknown edge leaves it unchanged. The id is not checked against the pair here: the kernel falls back to
 * the default way when the pair does not offer it.
 */
export function setWireConversion(graph: GraphDoc, edgeId: string, wayId: string | undefined): GraphDoc {
  if (!graph.edges.some((e) => e.id === edgeId)) return graph;
  return {
    ...graph,
    edges: graph.edges.map((e) => {
      if (e.id !== edgeId) return e;
      const { convert: _old, ...rest } = e;
      return wayId ? { ...rest, convert: wayId } : rest;
    }),
  };
}

export function disconnect(graph: GraphDoc, edgeId: string): GraphDoc {
  return { ...graph, edges: graph.edges.filter((e) => e.id !== edgeId) };
}

/**
 * Remove nodes. With `heal`, each removed node's main input is reconnected to whatever its
 * first output fed, when the types allow, so deleting a node in a chain keeps the chain intact.
 */
export function removeNodes(graph: GraphDoc, registry: Registry, ids: string[], heal = true): GraphDoc {
  let g = graph;
  for (const id of ids) {
    const node = g.nodes.find((n) => n.id === id);
    if (!node) continue;
    const def = defOf(registry, node);
    const incoming = g.edges.filter((e) => e.to.node === id);
    const outgoing = g.edges.filter((e) => e.from.node === id);
    let next: GraphDoc = {
      ...g,
      nodes: g.nodes.filter((n) => n.id !== id),
      edges: g.edges.filter((e) => e.from.node !== id && e.to.node !== id),
    };
    if (heal && def) {
      const firstIn = Object.keys(def.inputs)[0];
      const firstOut = Object.keys(def.outputs)[0];
      const feed = incoming.find((e) => e.to.port === firstIn);
      if (feed && firstOut) {
        for (const out of outgoing.filter((e) => e.from.port === firstOut)) {
          if (!connectError(next, registry, feed.from, out.to)) next = connect(next, registry, feed.from, out.to);
        }
      }
    }
    g = next;
  }
  return g;
}

export function setParam(graph: GraphDoc, nodeId: string, key: string, value: unknown): GraphDoc {
  return {
    ...graph,
    nodes: graph.nodes.map((n) => (n.id === nodeId ? { ...n, params: { ...n.params, [key]: value } } : n)),
  };
}

export function updateNode(graph: GraphDoc, nodeId: string, patch: Partial<NodeInstance>): GraphDoc {
  return { ...graph, nodes: graph.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)) };
}

/** Problems that would stop the graph from loading or running. Empty = fine. */
export function validateGraph(graph: GraphDoc, registry: Registry): { nodeId?: string; message: string }[] {
  const problems: { nodeId?: string; message: string }[] = [];
  if (graph.schema !== 'rsmps/graph' || graph.version !== 2) problems.push({ message: 'Not an RSMPS v2 graph' });
  const ids = new Set<string>();
  for (const n of graph.nodes) {
    if (ids.has(n.id)) problems.push({ nodeId: n.id, message: 'Duplicate node id' });
    ids.add(n.id);
    if (!registry.get(n.type)) problems.push({ nodeId: n.id, message: `Unknown node type "${n.type}" (missing plugin?)` });
  }
  for (const e of graph.edges) {
    if (!ids.has(e.from.node) || !ids.has(e.to.node)) {
      problems.push({ message: `Wire ${e.id} points at a missing node` });
      continue;
    }
    const ft = outputType(graph, registry, e.from.node, e.from.port);
    const tt = inputType(graph, registry, e.to.node, e.to.port);
    if (ft && tt && !canConnect(ft, tt.type)) problems.push({ nodeId: e.to.node, message: `Wire type mismatch: ${ft} → ${tt.type}` });
  }
  return problems;
}

/** Nodes of the 'output' category, in document order. */
export function outputNodes(graph: GraphDoc, registry: Registry): NodeInstance[] {
  return graph.nodes.filter((n) => registry.get(n.type)?.category === 'output');
}

/** Output nodes that "export everything" should render: not bypassed and not switched off with their `enabled` param. */
export function enabledOutputs(graph: GraphDoc, registry: Registry): NodeInstance[] {
  return outputNodes(graph, registry).filter((n) => !n.bypass && (n.params.enabled !== false || hasExtraOn(n)));
}

/** What "Export" will make: one per switched-on "Send to" row of the enabled outputs (an Output without a list counts as 1). */
export function exportCount(graph: GraphDoc, registry: Registry): number {
  return enabledOutputs(graph, registry).reduce((s, n) => s + (n.type === 'image-out' ? destinationCount(n) : 1), 0);
}

/** Biggest batch a node may ask for with `NodeDef.batchSize` (a runaway value would make every export and viewer scrub absurd). */
export const BATCH_SIZE_MAX = 100000;

/** Batch size: the largest of every `assets` list and every node's own `NodeDef.batchSize` (minimum 1). */
export function batchCount(graph: GraphDoc, registry: Registry): number {
  return batchOf(graph.nodes, registry, 0);
}

/** Largest asset list among nodes; assets inside groups count too (a Media In bundled into a group still drives the batch). */
function batchOf(nodes: readonly NodeInstance[], registry: Registry, depth: number): number {
  let count = 1;
  for (const n of nodes) {
    if (n.type === GROUP_TYPE) {
      if (depth < GROUP_MAX_DEPTH) count = Math.max(count, batchOf(groupData(n).nodes, registry, depth + 1));
      continue;
    }
    const def = registry.get(n.type);
    if (!def) continue;
    if (def.batchSize) {
      let size: number | null = null;
      try {
        size = def.batchSize(resolveParams(def, n.params) as never);
      } catch {
        size = null;
      }
      if (typeof size === 'number' && Number.isFinite(size)) count = Math.max(count, Math.min(BATCH_SIZE_MAX, Math.floor(size)));
    }
    for (const [key, p] of Object.entries(def.params)) {
      if ((p as { type: string; batch?: boolean }).type === 'assets' && (p as { batch?: boolean }).batch !== false && Array.isArray(n.params[key])) {
        count = Math.max(count, (n.params[key] as unknown[]).length);
      }
    }
  }
  return count;
}

/** Longest `projectLength` among nodes (groups included, bypassed nodes skipped), in seconds, unrounded. */
function longestLength(nodes: readonly NodeInstance[], registry: Registry, depth: number): number | null {
  let best: number | null = null;
  for (const n of nodes) {
    if (n.bypass) continue;
    let len: number | null = null;
    if (n.type === GROUP_TYPE) len = depth < GROUP_MAX_DEPTH ? longestLength(groupData(n).nodes, registry, depth + 1) : null;
    else {
      const def = registry.get(n.type);
      if (!def?.projectLength) continue;
      len = def.projectLength(resolveParams(def, n.params) as never);
    }
    if (typeof len === 'number' && Number.isFinite(len) && len > 0 && (best === null || len > best)) best = len;
  }
  return best;
}

/** Ids of every node upstream of `nodeId` (inclusive). */
export function upstream(graph: GraphDoc, nodeId: string): Set<string> {
  const seen = new Set<string>();
  const stack = [nodeId];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of graph.edges) if (e.to.node === id) stack.push(e.from.node);
  }
  return seen;
}

/** Wires into one input socket, in evaluation order (for `multi` inputs this is the layer order, first = bottom). */
export function wiresInto(graph: GraphDoc, nodeId: string, port: string): Edge[] {
  return graph.edges.filter((e) => e.to.node === nodeId && e.to.port === port);
}

/** Move a wire up or down among the wires of the same `multi` input (delta +1 = later = further on top). */
export function moveWire(graph: GraphDoc, edgeId: string, delta: number): GraphDoc {
  const edge = graph.edges.find((e) => e.id === edgeId);
  if (!edge) return graph;
  const group = wiresInto(graph, edge.to.node, edge.to.port);
  const from = group.indexOf(edge);
  const to = Math.min(group.length - 1, Math.max(0, from + delta));
  if (to === from) return graph;
  const reordered = [...group];
  reordered.splice(from, 1);
  reordered.splice(to, 0, edge);
  let i = 0;
  return { ...graph, edges: graph.edges.map((e) => (e.to.node === edge.to.node && e.to.port === edge.to.port ? reordered[i++] : e)) };
}

/**
 * Wires that leave a set of nodes: from a node inside `nodeIds` to a node outside it. This is where a Cache / Bake node goes to
 * bake the whole set ("bake this group"): one cache node per distinct (node, port) leaving the set, rewired in front of every
 * consumer outside. Wires are returned in graph order; `port` is the output socket on the inside node.
 * Only the output ports whose type can feed a Cache / Bake node (images) matter to the caller; the type is included to filter.
 */
export function groupOutputWires(graph: GraphDoc, nodeIds: Iterable<string>, registry?: Registry): { edge: Edge; from: { node: string; port: string }; type: SocketType | null }[] {
  const inside = new Set(nodeIds);
  const out: { edge: Edge; from: { node: string; port: string }; type: SocketType | null }[] = [];
  for (const edge of graph.edges) {
    if (inside.has(edge.from.node) && !inside.has(edge.to.node)) {
      out.push({ edge, from: edge.from, type: registry ? outputType(graph, registry, edge.from.node, edge.from.port) : null });
    }
  }
  return out;
}

/** The distinct (node, port) outputs that leave a set of nodes: one Cache / Bake node is needed per entry. */
export function groupOutputs(graph: GraphDoc, nodeIds: Iterable<string>, registry?: Registry): { node: string; port: string; type: SocketType | null; consumers: Edge[] }[] {
  const byKey = new Map<string, { node: string; port: string; type: SocketType | null; consumers: Edge[] }>();
  for (const w of groupOutputWires(graph, nodeIds, registry)) {
    const key = `${w.from.node}:${w.from.port}`;
    const e = byKey.get(key) ?? { node: w.from.node, port: w.from.port, type: w.type, consumers: [] };
    e.consumers.push(w.edge);
    byKey.set(key, e);
  }
  return [...byKey.values()];
}

/**
 * Project length demanded by the graph, or null when no node sets one (see `NodeDef.projectLength`). The ONE place that computes it:
 * the editor store applies it to `project.duration` on every edit and load, the CLI before its overrides. With several nodes the longest
 * wins; bypassed nodes do not count. Whole frames, at least one.
 */
export function effectiveDuration(graph: GraphDoc, registry: Registry): number | null {
  const best = longestLength(graph.nodes, registry, 0);
  if (best === null) return null;
  const fps = graph.project.fps > 0 ? graph.project.fps : 1;
  return Math.max(1, Math.round(best * fps)) / fps;
}

/** The graph with `project.duration` following `effectiveDuration`. The same object when nothing changes (cheap to call on every edit). */
export function withEffectiveDuration(graph: GraphDoc, registry: Registry): GraphDoc {
  const d = effectiveDuration(graph, registry);
  if (d === null || d === graph.project.duration) return graph;
  return { ...graph, project: { ...graph.project, duration: d } };
}
