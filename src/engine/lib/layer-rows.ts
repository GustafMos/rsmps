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
  /** The layer's mask: the node wired into `masks` for it. */
  mask?: { edge: string; node: string; port: string; invert: boolean };
}

/** A row while it is being moved about. `stack` / `wire` are where it came from (absent = new). */
interface Item {
  key: string;
  edge: Edge;
  /** Without the mask's place: that follows from `mask` when the wires are written. */
  set: LayerSettings;
  mask?: Edge;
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
  // (a mask made from a picture of the chain does not count: its node feeds nothing but `masks`)
  const masksOnly = (id: string) => {
    const out = g.edges.filter((e) => e.from.node === id);
    return out.length > 0 && out.every((e) => e.to.port === 'masks' && nodeOf(g, e.to.node)?.type === STACK_ID);
  };
  const feeds = (id: string) => g.edges.filter((e) => e.from.node === id && !(e.to.port !== 'masks' && masksOnly(e.to.node)));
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
    const masks = wiresInto(g, stack, 'masks');
    const taken = new Set<Edge>();
    const items: Item[] = wires.map((edge, wire) => {
      const { mask: at, ...rest } = set[wire] ?? {};
      let mask = at === undefined ? undefined : masks[at];
      if (mask && taken.has(mask)) mask = undefined;
      if (mask) taken.add(mask);
      else {
        delete rest.maskInvert;
        delete rest.maskFit;
      }
      return { key: `${edge.from.node}:${edge.from.port}`, edge, set: rest, mask, stack, wire };
    });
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
    ...(it.mask ? { mask: { edge: it.mask.id, node: it.mask.from.node, port: it.mask.from.port, invert: !!it.set.maskInvert } } : {}),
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

interface Wire {
  edge: Edge;
  set: LayerSettings;
  mask?: Edge;
}

/** Which stack gets which wires, bottom first, so that the rows of `rootId` are `items`. */
function layout(g: GraphDoc, rootId: string, items: Item[]): Map<string, Wire[]> {
  const stacks = new Map<string, Wire[]>();
  let wires: Wire[] = [];
  let below: Item['fx'];
  const put = (it: Item, stack: string) => {
    const moved = it.stack !== undefined && it.stack !== stack && upperOpacity(g, it.stack) !== upperOpacity(g, stack);
    wires.push({ edge: it.edge, set: moved ? { ...it.set, opacity: resolved(g, it) } : it.set, mask: it.mask });
  };
  // a stack is known only when the effect above it (or the root) is reached, so rows wait in `waiting`
  let waiting: Item[] = [];
  const fill = (id: string) => {
    if (below) wires.push({ edge: below.under, set: {} });
    for (const it of waiting) put(it, id);
    stacks.set(id, wires);
    wires = [];
    waiting = [];
  };
  for (const it of raised(items)) {
    if (!it.fx) waiting.push(it);
    else {
      fill(it.fx.below);
      below = it.fx;
      waiting = [it];
    }
  }
  fill(rootId);
  return stacks;
}

/** Every stack these rows are wired into. */
const stacksOf = (items: Item[]): string[] => items.flatMap((it) => [...(it.stack ? [it.stack] : []), ...(it.fx ? [it.fx.below] : [])]);

/** Put the picture and mask wires of `layout` in place of all those of the `involved` stacks, the settings with them. `old` are the rows as they were. */
function write(g: GraphDoc, involved: Set<string>, old: Item[], stacks: Map<string, Wire[]>): GraphDoc {
  const all = new Set([...involved, ...stacks.keys()]);
  const owned = new Set(old.flatMap((it) => (it.mask ? [it.mask.id] : [])));
  const ours = (e: Edge) => (e.to.port === 'images' || e.to.port === 'masks') && all.has(e.to.node);
  const edges = g.edges.filter((e) => !ours(e));
  const written = new Map<string, { images: string; masks: string; layers: (LayerSettings | null)[] }>();
  for (const [id, list] of stacks) {
    let layers: (LayerSettings | null)[] = [];
    const masks: Edge[] = [];
    list.forEach((w, k) => {
      edges.push({ ...w.edge, to: { node: id, port: 'images' } });
      layers = setLayer(layers, k, w.mask ? { ...w.set, mask: masks.length } : w.set);
      if (w.mask) masks.push({ ...w.mask, to: { node: id, port: 'masks' } });
    });
    // (mask wires no layer owns stay where they are)
    masks.push(...wiresInto(g, id, 'masks').filter((e) => !owned.has(e.id)));
    edges.push(...masks);
    written.set(id, { images: list.map((w) => w.edge.id).join(), masks: masks.map((e) => e.id).join(), layers });
  }
  const nodes = g.nodes.map((n) => {
    const now = written.get(n.id);
    if (!now) return n;
    const was = readLayers(n.params.layers);
    const sameWires = (['images', 'masks'] as const).every((port) => wiresInto(g, n.id, port).map((e) => e.id).join() === now[port]);
    if (sameWires && JSON.stringify(setLayer(was, 0, {})) === JSON.stringify(setLayer(now.layers, 0, {}))) return n;
    if (!now.layers.length && !was.some(Boolean)) return n;
    // (a new array, so reconcileStackLayers leaves what was written here alone)
    return { ...n, params: { ...n.params, layers: now.layers.length ? now.layers : null } };
  });
  return { ...g, nodes, edges };
}

/** Wire the stacks involved so that the rows are `items`. `old` are the rows as they were. */
function rebuild(g: GraphDoc, rootId: string, old: Item[], items: Item[]): GraphDoc {
  return write(g, new Set([rootId, ...stacksOf(old)]), old, layout(g, rootId, items));
}

/** The stack `rootId` and every group in it, however deep. */
function listTree(g: GraphDoc, registry: Registry, rootId: string, seen = new Set<string>()): Set<string> {
  if (seen.has(rootId)) return seen;
  seen.add(rootId);
  for (const it of readItems(g, registry, rootId)) if (nodeOf(g, it.edge.from.node)?.type === STACK_ID) listTree(g, registry, it.edge.from.node, seen);
  return seen;
}

/**
 * Groups take their frame size from the bottom source of the list they are in (`sizeFrom`). When an edit gives the list another bottom
 * source, those wires move to it. A group that became the bottom itself keeps its wire, unless the old source left the list.
 */
function followBottom(before: GraphDoc, after: GraphDoc, registry: Registry, rootId: string): GraphDoc {
  const was = readItems(before, registry, rootId)[0]?.edge.from;
  const items = readItems(after, registry, rootId);
  const now = items[0]?.edge.from;
  if (!was || (now && now.node === was.node && now.port === was.port)) return after;
  const stacks = listTree(after, registry, rootId);
  const left = !items.some((it) => it.edge.from.node === was.node);
  const edges = after.edges.flatMap((e) => {
    if (e.to.port !== 'sizeFrom' || !stacks.has(e.to.node) || e.from.node !== was.node || e.from.port !== was.port) return [e];
    if (!now) return [];
    if (e.to.node === now.node) return left ? [] : [e];
    return [{ ...e, from: now }];
  });
  return { ...after, edges };
}

/** The same rows in the order `keys` (bottom first). */
export function arrangeRows(g: GraphDoc, registry: Registry, rootId: string, keys: string[]): GraphDoc {
  const items = readItems(g, registry, rootId);
  if (keys.length !== items.length || new Set(keys).size !== keys.length) throw new Error('The new order must hold every layer once.');
  const next = raised(keys.map((k) => items[indexOfKey(items, k)]));
  return next.every((it, i) => it === items[i]) ? g : followBottom(g, rebuild(g, rootId, items, next), registry, rootId);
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

/** `ids` deleted, each only if nothing is wired from it any more. */
const unused = (g: GraphDoc, ids: (string | undefined)[]): GraphDoc => without(g, new Set(ids.filter((id): id is string => !!id && !g.edges.some((e) => e.from.node === id))));

/**
 * Take a row out. A layer's source node and its mask node go too with `deleteNodes`, if they feed nothing else (what feeds them stays).
 * An effect's chain and below stack are always deleted; the rows below it join the stack above.
 */
export function removeRow(g: GraphDoc, registry: Registry, rootId: string, key: string, opts: { deleteNodes: boolean }): GraphDoc {
  const items = readItems(g, registry, rootId);
  const i = indexOfKey(items, key);
  const it = items[i];
  let next = followBottom(g, rebuild(g, rootId, items, items.filter((_, k) => k !== i)), registry, rootId);
  if (it.fx) next = without(next, new Set([...it.fx.chain, it.fx.below]));
  if (!opts.deleteNodes) return next;
  next = unused(next, [it.mask?.from.node]);
  return it.fx ? next : unused(next, [it.edge.from.node]);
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
  const own = old ? [old.below, ...old.chain] : [it.edge.from.node];
  const maskNode = it.mask?.from.node;
  const made = copyNodes(g, maskNode && !own.includes(maskNode) ? [...own, maskNode] : own, (e) => !(e.to.node === old?.below && (e.to.port === 'images' || e.to.port === 'masks')));
  const id = made.copy.get(it.edge.from.node)!;
  const fx = old && { chain: old.chain.map((c) => made.copy.get(c)!), below: made.copy.get(old.below)!, under: wireTo(made.copy.get(old.below)!, 'image', rootId) };
  const g1 = fx ? { ...made.graph, nodes: made.graph.nodes.map((n) => (n.id === fx.below ? { ...n, params: { ...n.params, layers: null } } : n)) } : made.graph;
  const edge: Edge = { ...it.edge, id: uid('e'), from: { node: id, port: it.edge.from.port } };
  const mask: Edge | undefined = it.mask && { ...it.mask, id: uid('e'), from: { node: made.copy.get(maskNode!)!, port: it.mask.from.port } };
  const item: Item = { key: `${id}:${edge.from.port}`, edge, set: { ...it.set }, mask, stack: it.stack, wire: it.wire! + 1, fx };
  let next = rebuild(g1, rootId, items, [...items.slice(0, i + 1), item, ...items.slice(i + 1)]);
  let host = next.edges.find((e) => e.id === edge.id)!.to.node;
  for (const nodeId of fx ? [...[...fx.chain].reverse(), fx.below] : [id]) {
    next = place(next, nodeId, host);
    host = nodeId;
  }
  if (mask) next = place(next, mask.from.node, next.edges.find((e) => e.id === edge.id)!.to.node);
  return { graph: next, key: item.key, nodeId: id };
}

/* ------------------------------------------- masks ------------------------------------------- */

/** Row `key` with `mask` (wire and flags) in place of what it had; the old mask node is deleted if it feeds nothing else. */
function withMask(g: GraphDoc, registry: Registry, rootId: string, key: string, mask: Edge | undefined, flags: Pick<LayerSettings, 'maskInvert' | 'maskFit'> = {}): GraphDoc {
  const items = readItems(g, registry, rootId);
  const i = indexOfKey(items, key);
  const old = items[i].mask;
  const { maskInvert: _invert, maskFit: _fit, ...set } = items[i].set;
  const next = rebuild(g, rootId, items, items.map((it, k) => (k === i ? { ...it, mask, set: { ...set, ...flags } } : it)));
  return old && old.from.node !== mask?.from.node ? unused(next, [old.from.node]) : next;
}

/**
 * A new mask node on row `key`. A node that cannot work without a picture gets the layer's own one (an effect layer: the picture it
 * changes), and its mask then sits where the layer sits. The others (paint, shapes) are made over the whole frame.
 */
export function setRowMask(g: GraphDoc, registry: Registry, rootId: string, key: string, type: string, params?: Record<string, unknown>): Added {
  const items = readItems(g, registry, rootId);
  const it = items[indexOfKey(items, key)];
  const added = addNode(g, registry, type, { x: 0, y: 0 }, params);
  const id = added.node.id;
  const out = outputsOf(registry, added.node).find(([, o]) => o.type === 'mask')?.[0];
  if (!out) throw new Error(`${registry.get(type)!.title} has no mask output.`);
  let next = added.graph;
  const into = inputsOf(registry, added.node).find(([, i]) => i.type === 'image' && i.required)?.[0];
  const edge: Edge = { id: uid('e'), from: { node: id, port: out }, to: { node: it.stack!, port: 'masks' } };
  next = withMask(next, registry, rootId, key, edge, into && !it.fx ? { maskFit: true } : {});
  // (after the mask's own wire: until then the node would count as part of the effect)
  if (into) next = connect(next, registry, it.fx ? { node: it.fx.below, port: 'image' } : it.edge.from, { node: id, port: into });
  return { graph: place(next, id, next.edges.find((e) => e.id === edge.id)!.to.node), key, nodeId: id };
}

/** An existing mask (or picture) output as the mask of row `key`. */
export function wireRowMask(g: GraphDoc, registry: Registry, rootId: string, key: string, from: Edge['from']): GraphDoc {
  return withMask(g, registry, rootId, key, { id: uid('e'), from, to: { node: rootId, port: 'masks' } });
}

export function removeRowMask(g: GraphDoc, registry: Registry, rootId: string, key: string): GraphDoc {
  return withMask(g, registry, rootId, key, undefined);
}

/* ------------------------------------------- groups ------------------------------------------- */

const contiguous = (items: Item[], keys: string[]): number[] => {
  const at = keys.map((k) => indexOfKey(items, k)).sort((a, b) => a - b);
  if (!at.length || at.some((v, i) => i && v !== at[i - 1] + 1)) throw new Error('A group needs layers that are next to each other.');
  return at;
};

/** The row with its opacity written out, so that another place in another list does not change it. */
const pinned = (g: GraphDoc, it: Item, pin: boolean): Item => (pin ? { ...it, set: { ...it.set, opacity: resolved(g, it) } } : it);

/** The top mask of one Stack, moved to another (it limits the top layer, which moved there). */
const moveTopMask = (g: GraphDoc, from: string, to: string): GraphDoc => ({
  ...g,
  edges: g.edges.map((e) => (e.to.node === from && e.to.port === 'topMask' ? { ...e, to: { node: to, port: 'topMask' } } : e)),
});

/**
 * Rows next to each other become one row, a new Stack called "Group", at the place of the lowest. Unless the group holds the bottom of the
 * list, it takes the list's frame size through `sizeFrom`, so its layers keep their place.
 */
export function groupRows(g: GraphDoc, registry: Registry, rootId: string, keys: string[]): Added {
  const items = readItems(g, registry, rootId);
  const at = contiguous(items, keys);
  const inner = items.slice(at[0], at[at.length - 1] + 1);
  if (inner[0].fx) throw new Error('The lowest row of a group has to be a layer, not an effect.');
  const root = nodeOf(g, rootId)!;
  const upper = upperOpacity(g, rootId);
  const made = addNode(g, registry, STACK_ID, { x: 0, y: 0 }, { fit: root.params.fit ?? 'contain', opacity: upper });
  const id = made.node.id;
  let g1: GraphDoc = { ...made.graph, nodes: made.graph.nodes.map((n) => (n.id === id ? { ...n, label: 'Group' } : n)) };

  const edge = wireTo(id, 'image', rootId);
  const item: Item = { key: `${id}:image`, edge, set: at[0] && upper !== 1 ? { opacity: 1 } : {} };
  const rest = [...items.slice(0, at[0]), item, ...items.slice(at[at.length - 1] + 1)];
  // (opacity not set on a row means the node's own: written out where that differs between the two places)
  const moved = inner.map((it) => pinned(g, { ...it }, upper !== 1)).map((it) => ({ ...it, stack: undefined }));
  const stacks = new Map([...layout(g1, id, moved), ...layout(g1, rootId, rest)]);
  g1 = write(g1, new Set([rootId, ...stacksOf(items)]), items, stacks);
  if (at[at.length - 1] === items.length - 1) g1 = moveTopMask(g1, rootId, id);
  const size = wiresInto(g, rootId, 'sizeFrom')[0]?.from ?? (at[0] ? items[0].edge.from : undefined);
  if (size) g1 = { ...g1, edges: [...g1.edges, { id: uid('e'), from: size, to: { node: id, port: 'sizeFrom' } }] };
  return { graph: place(g1, id, g1.edges.find((e) => e.id === edge.id)!.to.node), key: item.key, nodeId: id };
}

/** Row `key` moved into the group of the row `groupKey` right below it, on top of the group's layers. */
export function addToGroup(g: GraphDoc, registry: Registry, rootId: string, groupKey: string, key: string): Added {
  const items = readItems(g, registry, rootId);
  const [low, high] = contiguous(items, [groupKey, key]);
  const group = items[low];
  const it = items[high];
  const id = group.edge.from.node;
  if (group.key !== groupKey || group.fx || nodeOf(g, id)?.type !== STACK_ID) throw new Error('The row below is not a group.');
  const inner = readItems(g, registry, id);
  const moved = { ...pinned(g, { ...it }, upperOpacity(g, it.stack!) !== 1 || upperOpacity(g, id) !== 1), stack: undefined };
  const rest = items.filter((_, i) => i !== high);
  const stacks = new Map([...layout(g, id, [...inner, moved]), ...layout(g, rootId, rest)]);
  let next = write(g, new Set([rootId, id, ...stacksOf(items), ...stacksOf(inner)]), [...items, ...inner], stacks);
  if (high === items.length - 1) next = moveTopMask(next, rootId, id);
  const added = readItems(next, registry, id);
  return { graph: next, key: added[added.length - 1].key, nodeId: it.edge.from.node };
}

/** Why the group of row `key` cannot be taken apart without changing the picture (null = it can). */
export function ungroupError(g: GraphDoc, registry: Registry, rootId: string, key: string): string | null {
  const items = readItems(g, registry, rootId);
  const i = indexOfKey(items, key);
  const it = items[i];
  const node = nodeOf(g, it.edge.from.node);
  if (it.fx || node?.type !== STACK_ID) return 'This row is not a group.';
  if (it.set.blend) return 'Set the group to Normal first: its blend mode cannot be passed to the layers.';
  if (it.mask) return 'Remove the group mask first: it cannot be passed to the layers.';
  if (node.bypass) return 'Turn the group on first: it is bypassed.';
  if (g.edges.some((e) => e.from.node === node.id && e.id !== it.edge.id && e.to.port !== 'sizeFrom')) return 'This group is also used elsewhere.';
  const top = readItems(g, registry, node.id).length && i === items.length - 1 && !wiresInto(g, rootId, 'topMask').length;
  if (wiresInto(g, node.id, 'topMask').length && !top) return 'Unwire the group’s Top mask first.';
  return null;
}

/** The layers of a group go back in its place; the group's opacity and eye are passed on to each of them. */
export function ungroup(g: GraphDoc, registry: Registry, rootId: string, key: string): GraphDoc {
  const why = ungroupError(g, registry, rootId, key);
  if (why) throw new Error(why);
  const items = readItems(g, registry, rootId);
  const i = indexOfKey(items, key);
  const group = items[i];
  const id = group.edge.from.node;
  const inner = readItems(g, registry, id);
  const opacity = resolved(g, group);
  const pin = opacity !== 1 || upperOpacity(g, id) !== 1 || upperOpacity(g, rootId) !== 1;
  const moved = inner.map((it) => {
    const set = { ...it.set, ...(pin ? { opacity: resolved(g, it) * opacity } : {}), ...(group.set.hidden ? { hidden: true } : {}) };
    return { ...it, set, stack: undefined };
  });
  const next = [...items.slice(0, i), ...moved, ...items.slice(i + 1)];
  let out = write(g, new Set([rootId, id, ...stacksOf(items), ...stacksOf(inner)]), [...items, ...inner], layout(g, rootId, next));
  out = followBottom(g, moveTopMask(out, id, rootId), registry, rootId);
  return without(out, new Set([id]));
}
