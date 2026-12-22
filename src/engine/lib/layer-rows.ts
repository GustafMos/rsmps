/**
 * Stack Layers and its wires as one flat list of rows, bottom first. Nothing is stored: the list is read from the wires.
 *
 * An effect layer changes everything below it, so the rows below live in a second Stack ("the below stack", B) that feeds the upper stack S:
 *
 *   rows below ─► B ─► wire 0 of S
 *                 B ─► effect(s) ─► wire 1 of S (blend Replace); rows above ─► wires 2..
 *
 * Recognised by shape only (see `effectShape`); anything else is ordinary rows. Every change is a pure function on one graph level (the
 * editor runs it as ONE undo step) that writes the wires and the layer settings together.
 */
import { canConnect, type Registry } from '../define';
import { addNode, connect, uid, wiresInto } from '../graph';
import { defOf } from '../group';
import type { Edge, GraphDoc, InputDef, NodeInstance, OutputDef } from '../types';
import { freeSpot } from './light-setup';
import { readLayers, setLayer, STACK_ID, type LayerSettings } from './stack-layers';

export interface Row {
  /** Source node and port ('#2'.. when the same source is used twice): stays the same when the row moves. */
  key: string;
  kind: 'layer' | 'effect';
  /** The Stack node that holds its wire, the wire's place in it, and the wire. */
  stack: string;
  wire: number;
  edge: string;
  /** The node wired in; for an effect the LAST of the chain. */
  node: string;
  port: string;
  /** Effect: its nodes, first to last, and its below stack. */
  chain?: string[];
  below?: string;
  /** Opacity is always the resolved one. */
  settings: LayerSettings;
}

/** A row while it is being moved about. `stack` / `wire` are where it came from (absent = new). */
interface Item {
  key: string;
  edge: Edge;
  set: LayerSettings;
  stack?: string;
  wire?: number;
  /** Effect only: the chain, the below stack and the wire from it to the upper stack's wire 0. */
  fx?: { chain: string[]; below: string; under: Edge };
}

const inputsOf = (registry: Registry, node: NodeInstance | undefined): [string, InputDef][] => Object.entries<InputDef>(defOf(registry, node)?.inputs ?? {});
const outputsOf = (registry: Registry, node: NodeInstance): [string, OutputDef][] => Object.entries<OutputDef>(defOf(registry, node)?.outputs ?? {});
const nodeOf = (g: GraphDoc, id: string): NodeInstance | undefined => g.nodes.find((n) => n.id === id);
const upperOpacity = (g: GraphDoc, stackId: string): number => {
  const v = nodeOf(g, stackId)?.params.opacity;
  return typeof v === 'number' ? v : 1;
};
const resolved = (g: GraphDoc, it: Item): number => it.set.opacity ?? (it.wire === 0 ? 1 : upperOpacity(g, it.stack!));

/** The first output of a node that can feed a layer, a picture one if it has one. */
function picturePort(registry: Registry, node: NodeInstance): string | undefined {
  const outs = outputsOf(registry, node);
  return (outs.find(([, o]) => o.type === 'image') ?? outs.find(([, o]) => canConnect(o.type, 'image')))?.[0];
}

/**
 * Is this Stack an upper stack? Wire 0 comes from a Stack B (no settings on that wire, no Top mask on B) and wire 1 from a chain that starts
 * at B, following each node's first wired picture input. B feeds only wire 0 and the first chain node; each chain node feeds only the next.
 */
function effectShape(g: GraphDoc, registry: Registry, wires: Edge[], first: LayerSettings | null | undefined): Item['fx'] {
  const [under, over] = wires;
  if (!under || !over || first) return undefined;
  const b = nodeOf(g, under.from.node);
  if (!b || b.type !== STACK_ID || b.bypass || under.from.port !== 'image' || wiresInto(g, b.id, 'topMask').length) return undefined;
  const chain: string[] = [];
  for (let id = over.from.node; id !== b.id; ) {
    const main = inputsOf(registry, nodeOf(g, id))
      .filter(([, i]) => i.type === 'image')
      .map(([port]) => wiresInto(g, id, port)[0])
      .find(Boolean);
    if (!main || chain.includes(id)) return undefined;
    chain.unshift(id);
    id = main.from.node;
  }
  if (!chain.length) return undefined;
  const feeds = (id: string) => g.edges.filter((e) => e.from.node === id);
  if (feeds(b.id).some((e) => e.id !== under.id && e.to.node !== chain[0])) return undefined;
  const straight = chain.every((id, i) => (i < chain.length - 1 ? feeds(id).every((e) => e.to.node === chain[i + 1]) : feeds(id).length === 1));
  return straight ? { chain, below: b.id, under } : undefined;
}

function readItems(g: GraphDoc, registry: Registry, rootId: string): Item[] {
  const seen = new Set<string>();
  const walk = (stack: string): Item[] => {
    if (seen.has(stack)) return [];
    seen.add(stack);
    const wires = wiresInto(g, stack, 'images');
    const set = readLayers(nodeOf(g, stack)?.params.layers);
    const items: Item[] = wires.map((edge, wire) => ({ key: `${edge.from.node}:${edge.from.port}`, edge, set: set[wire] ?? {}, stack, wire }));
    const fx = effectShape(g, registry, wires, set[0]);
    return fx ? [...walk(fx.below), { ...items[1], fx }, ...items.slice(2)] : items;
  };
  const items = walk(rootId);
  // the same source twice: numbered by wire id, which a move keeps
  const uses = new Map<string, Item[]>();
  for (const it of items) uses.set(it.key, [...(uses.get(it.key) ?? []), it]);
  for (const list of uses.values()) {
    list.sort((a, b) => a.edge.id.localeCompare(b.edge.id)).forEach((it, i) => {
      if (i) it.key += `#${i + 1}`;
    });
  }
  return items;
}

export function readRows(g: GraphDoc, registry: Registry, rootId: string): Row[] {
  return readItems(g, registry, rootId).map((it) => ({
    key: it.key,
    kind: it.fx ? 'effect' : 'layer',
    stack: it.stack!,
    wire: it.wire!,
    edge: it.edge.id,
    node: it.edge.from.node,
    port: it.edge.from.port,
    ...(it.fx ? { chain: it.fx.chain, below: it.fx.below } : {}),
    settings: { ...it.set, opacity: resolved(g, it) },
  }));
}

const indexOfKey = (items: Item[], key: string): number => {
  const i = items.findIndex((it) => it.key === key);
  if (i < 0) throw new Error('That layer does not exist.');
  return i;
};

/** An effect needs something below it: effects at the bottom go just above the lowest layer. */
function raised(items: Item[]): Item[] {
  const i = items.findIndex((it) => !it.fx);
  return i > 0 ? [items[i], ...items.slice(0, i), ...items.slice(i + 1)] : items;
}

/** Wire every picture wire of the stacks involved so that the rows are `items`, the settings with them. `old` are the rows as they were. */
function rebuild(g: GraphDoc, rootId: string, old: Item[], items: Item[]): GraphDoc {
  const rows = raised(items);
  const stacks = new Map<string, { edge: Edge; set: LayerSettings }[]>();
  let wires: { edge: Edge; set: LayerSettings }[] = [];
  let below: Item['fx'];
  const close = (id: string) => {
    stacks.set(id, wires);
    wires = [];
  };
  const put = (it: Item, stack: string) => {
    const moved = it.stack !== undefined && it.stack !== stack && upperOpacity(g, it.stack) !== upperOpacity(g, stack);
    wires.push({ edge: it.edge, set: moved ? { ...it.set, opacity: resolved(g, it) } : it.set });
  };
  // a stack is known only when the effect above it (or the root) is reached, so rows wait in `waiting`
  let waiting: Item[] = [];
  const fill = (id: string) => {
    if (below) wires.push({ edge: below.under, set: {} });
    for (const it of waiting) put(it, id);
    close(id);
    waiting = [];
  };
  for (const it of rows) {
    if (!it.fx) waiting.push(it);
    else {
      fill(it.fx.below);
      below = it.fx;
      waiting = [it];
    }
  }
  fill(rootId);

  const involved = new Set([rootId, ...old.flatMap((it) => (it.fx ? [it.fx.below] : [])), ...stacks.keys()]);
  const edges = g.edges.filter((e) => !(e.to.port === 'images' && involved.has(e.to.node)));
  for (const [id, list] of stacks) for (const w of list) edges.push({ ...w.edge, to: { node: id, port: 'images' } });
  const nodes = g.nodes.map((n) => {
    const list = stacks.get(n.id);
    if (!list) return n;
    let layers: (LayerSettings | null)[] = [];
    list.forEach((w, k) => {
      layers = setLayer(layers, k, w.set);
    });
    const was = readLayers(n.params.layers);
    const sameWires = wiresInto(g, n.id, 'images').map((e) => e.id).join() === list.map((w) => w.edge.id).join();
    if (sameWires && JSON.stringify(setLayer(was, 0, {})) === JSON.stringify(setLayer(layers, 0, {}))) return n;
    if (!layers.length && !was.some(Boolean)) return n;
    // (a new array, so reconcileStackLayers leaves what was written here alone)
    return { ...n, params: { ...n.params, layers: layers.length ? layers : null } };
  });
  return { ...g, nodes, edges };
}

/** The same rows in the order `keys` (bottom first). */
export function arrangeRows(g: GraphDoc, registry: Registry, rootId: string, keys: string[]): GraphDoc {
  const items = readItems(g, registry, rootId);
  if (keys.length !== items.length || new Set(keys).size !== keys.length) throw new Error('The new order must hold every layer once.');
  const next = raised(keys.map((k) => items[indexOfKey(items, k)]));
  return next.every((it, i) => it === items[i]) ? g : rebuild(g, rootId, items, next);
}

export function setRow(g: GraphDoc, registry: Registry, rootId: string, key: string, patch: LayerSettings): GraphDoc {
  const items = readItems(g, registry, rootId);
  const it = items[indexOfKey(items, key)];
  return {
    ...g,
    nodes: g.nodes.map((n) => (n.id === it.stack ? { ...n, params: { ...n.params, layers: setLayer(n.params.layers, it.wire!, patch) } } : n)),
  };
}

/** Move a new node to a free spot left of `hostId`. */
function place(g: GraphDoc, id: string, hostId: string): GraphDoc {
  const at = freeSpot({ ...g, nodes: g.nodes.filter((n) => n.id !== id) }, nodeOf(g, hostId)!);
  return { ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, ...at } : n)) };
}

const wireTo = (node: string, port: string, to: string): Edge => ({ id: uid('e'), from: { node, port }, to: { node: to, port: 'images' } });

export interface Added {
  graph: GraphDoc;
  key: string;
  nodeId: string;
}

/** A new source node as a layer just above row `above` (default: on top). */
export function addLayer(g: GraphDoc, registry: Registry, rootId: string, type: string, opts: { above?: string; params?: Record<string, unknown>; label?: string } = {}): Added {
  const items = readItems(g, registry, rootId);
  const at = opts.above === undefined ? items.length : indexOfKey(items, opts.above) + 1;
  const added = addNode(g, registry, type, { x: 0, y: 0 }, opts.params);
  const port = picturePort(registry, added.node);
  if (!port) throw new Error(`${registry.get(type)!.title} has no picture output, so it cannot be a layer.`);
  const id = added.node.id;
  const g1 = opts.label ? { ...added.graph, nodes: added.graph.nodes.map((n) => (n.id === id ? { ...n, label: opts.label } : n)) } : added.graph;
  const edge = wireTo(id, port, rootId);
  const next = rebuild(g1, rootId, items, [...items.slice(0, at), { key: `${id}:${port}`, edge, set: {} }, ...items.slice(at)]);
  return { graph: place(next, id, next.edges.find((e) => e.id === edge.id)!.to.node), key: `${id}:${port}`, nodeId: id };
}

/** An effect over everything up to and including row `above` (default: all of it). */
export function addEffect(g: GraphDoc, registry: Registry, rootId: string, type: string, opts: { above?: string; params?: Record<string, unknown> } = {}): Added {
  const items = readItems(g, registry, rootId);
  const at = opts.above === undefined ? items.length : indexOfKey(items, opts.above) + 1;
  const made = addNode(g, registry, type, { x: 0, y: 0 }, opts.params);
  const def = defOf(registry, made.node)!;
  const into = inputsOf(registry, made.node).find(([, i]) => i.type === 'image')?.[0];
  const out = outputsOf(registry, made.node).find(([, o]) => o.type === 'image')?.[0];
  if (!into || !out) throw new Error(`${def.title} cannot be an effect layer: it needs a picture input and a picture output.`);
  if (!items.some((it) => !it.fx)) throw new Error('Add a layer first: an effect changes what is below it.');
  const root = nodeOf(g, rootId)!;
  const b = addNode(made.graph, registry, STACK_ID, { x: 0, y: 0 }, { fit: root.params.fit ?? 'contain', opacity: upperOpacity(g, rootId) });
  const id = made.node.id;
  const below = b.node.id;
  let g1: GraphDoc = { ...b.graph, nodes: b.graph.nodes.map((n) => (n.id === below ? { ...n, label: `Below ${def.title}` } : n)) };
  g1 = connect(g1, registry, { node: below, port: 'image' }, { node: id, port: into });
  const edge = wireTo(id, out, rootId);
  const item: Item = { key: `${id}:${out}`, edge, set: { blend: 'replace' }, fx: { chain: [id], below, under: wireTo(below, 'image', rootId) } };
  let next = rebuild(g1, rootId, items, [...items.slice(0, at), item, ...items.slice(at)]);
  const upper = next.edges.find((e) => e.id === edge.id)!.to.node;
  // the effect applies fully, whatever Upper opacity says
  if (upperOpacity(next, upper) !== 1) next = setRow(next, registry, rootId, item.key, { opacity: 1 });
  return { graph: place(place(next, id, upper), below, id), key: item.key, nodeId: id };
}

const without = (g: GraphDoc, ids: Set<string>): GraphDoc => ({
  ...g,
  nodes: g.nodes.filter((n) => !ids.has(n.id)),
  edges: g.edges.filter((e) => !ids.has(e.from.node) && !ids.has(e.to.node)),
});

/**
 * Take a row out. A layer's source node goes too with `deleteNodes`, if it feeds nothing else (what feeds it stays). An effect's chain and
 * below stack are always deleted; the rows below it join the stack above.
 */
export function removeRow(g: GraphDoc, registry: Registry, rootId: string, key: string, opts: { deleteNodes: boolean }): GraphDoc {
  const items = readItems(g, registry, rootId);
  const i = indexOfKey(items, key);
  const it = items[i];
  const next = rebuild(g, rootId, items, items.filter((_, k) => k !== i));
  if (it.fx) return without(next, new Set([...it.fx.chain, it.fx.below]));
  const source = it.edge.from.node;
  return opts.deleteNodes && !next.edges.some((e) => e.from.node === source) ? without(next, new Set([source])) : next;
}

/** Copies of `ids` with their params and the incoming wires `keep` lets through; wires among them go to the copies. */
function copyNodes(g: GraphDoc, ids: string[], keep: (e: Edge) => boolean): { graph: GraphDoc; copy: Map<string, string> } {
  const copy = new Map(ids.map((id) => [id, uid('n')]));
  const nodes = ids.map((id) => ({ ...structuredClone(nodeOf(g, id)!), id: copy.get(id)! }));
  const edges = g.edges
    .filter((e) => copy.has(e.to.node) && keep(e))
    .map((e) => ({ ...e, id: uid('e'), from: { ...e.from, node: copy.get(e.from.node) ?? e.from.node }, to: { ...e.to, node: copy.get(e.to.node)! } }));
  return { graph: { ...g, nodes: [...g.nodes, ...nodes], edges: [...g.edges, ...edges] }, copy };
}

/** A copy of a layer's source node (or of an effect's chain, with its own below stack) just above it. */
export function duplicateRow(g: GraphDoc, registry: Registry, rootId: string, key: string): Added {
  const items = readItems(g, registry, rootId);
  const i = indexOfKey(items, key);
  const it = items[i];
  const old = it.fx;
  // the below stack is copied without its layers: they are not the effect's
  const made = copyNodes(g, old ? [old.below, ...old.chain] : [it.edge.from.node], (e) => !(e.to.node === old?.below && e.to.port === 'images'));
  const id = made.copy.get(it.edge.from.node)!;
  const fx = old && { chain: old.chain.map((c) => made.copy.get(c)!), below: made.copy.get(old.below)!, under: wireTo(made.copy.get(old.below)!, 'image', rootId) };
  const g1 = fx ? { ...made.graph, nodes: made.graph.nodes.map((n) => (n.id === fx.below ? { ...n, params: { ...n.params, layers: null } } : n)) } : made.graph;
  const edge: Edge = { ...it.edge, id: uid('e'), from: { node: id, port: it.edge.from.port } };
  const item: Item = { key: `${id}:${edge.from.port}`, edge, set: { ...it.set }, stack: it.stack, wire: it.wire! + 1, fx };
  let next = rebuild(g1, rootId, items, [...items.slice(0, i + 1), item, ...items.slice(i + 1)]);
  let host = next.edges.find((e) => e.id === edge.id)!.to.node;
  for (const nodeId of fx ? [...[...fx.chain].reverse(), fx.below] : [id]) {
    next = place(next, nodeId, host);
    host = nodeId;
  }
  return { graph: next, key: item.key, nodeId: id };
}
