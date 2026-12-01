/**
 * One pixel size for several pixel effects, made with REAL wires.
 *
 * Convention: "Pixel size" is the size in px of ONE art pixel of a node's output picture, on a grid anchored at the top-left corner (cell k
 * covers [k*size, (k+1)*size)). A node that GIVES it has a number output called `pixelSize` (Pixelate, Mosaic). A node that TAKES it has a
 * number param flagged `artPixel` (`ParamBase.artPixel`). Wiring the first to the second makes them line up. Nothing here is implicit:
 * every function returns an ordinary graph with ordinary wires (the editor runs each as one undo step).
 */
import { connect, connectError, disconnect, addNode, setParam } from '../graph';
import { defOf } from '../group';
import type { Registry } from '../define';
import type { AnyNodeDef, GraphDoc, NodeInstance, ParamDef } from '../types';

/** The name of the number output that gives a pixel size. */
export const PIXEL_SIZE_OUT = 'pixelSize';

/** Params of a node that take a pixel size (flagged `artPixel`), in definition order. */
export function artPixelParams(def: AnyNodeDef | undefined): string[] {
  if (!def) return [];
  return Object.entries(def.params as Record<string, ParamDef>)
    .filter(([, p]) => p.type === 'number' && !!(p as { artPixel?: unknown }).artPixel)
    .map(([k]) => k);
}

/** Settings the node needs for its pixel size param to apply (a mode, a switch). */
export function artPixelSettings(def: AnyNodeDef, key: string): Record<string, unknown> {
  const f = (def.params[key] as { artPixel?: boolean | { set: Record<string, unknown> } } | undefined)?.artPixel;
  return f && typeof f === 'object' ? f.set : {};
}

/** Does this node give a pixel size? */
export function givesPixelSize(node: NodeInstance, registry: Registry): boolean {
  const def = defOf(registry, node);
  return def?.outputs[PIXEL_SIZE_OUT]?.type === 'number';
}

/** The node that drives `key` of `nodeId` through a pixel size wire, if any (any wire onto the param counts as `other`). */
export function pixelSizeWire(g: GraphDoc, nodeId: string, key: string): { source: string | null; other: boolean; edgeId: string } | null {
  const e = g.edges.find((x) => x.to.node === nodeId && x.to.port === key);
  if (!e) return null;
  return { source: e.from.port === PIXEL_SIZE_OUT ? e.from.node : null, other: e.from.port !== PIXEL_SIZE_OUT, edgeId: e.id };
}

/** Nodes that could give `nodeId` its pixel size: those with a Pixel size output, not itself and not downstream of it (a wire there would loop). */
export function pixelSizeSources(g: GraphDoc, registry: Registry, nodeId: string, key: string): NodeInstance[] {
  return g.nodes.filter((n) => n.id !== nodeId && givesPixelSize(n, registry) && !connectError(g, registry, { node: n.id, port: PIXEL_SIZE_OUT }, { node: nodeId, port: key }));
}

/**
 * The number a giver shows for itself, used as the starting value of a wired setting so "Own value" keeps what the user was looking at.
 * Null when the giver has no fixed number of its own (Pixelate with a size in art pixels across).
 */
export function nominalPixelSize(node: NodeInstance): number | null {
  if (node.type === 'pixelate') return node.params.mode === 'block-size' && typeof node.params.blockSize === 'number' ? node.params.blockSize : null;
  if (node.type === 'mosaic') return typeof node.params.block === 'number' ? node.params.block : null;
  return null;
}

/**
 * Make `key` of `nodeId` take its value from `sourceId`'s Pixel size (a real wire; a wire already on it is replaced), and set whatever else
 * the node needs for that number to apply. `sourceId` null: cut the wire and keep the number the setting holds.
 */
export function setPixelSizeSource(g: GraphDoc, registry: Registry, nodeId: string, key: string, sourceId: string | null): GraphDoc {
  const node = g.nodes.find((n) => n.id === nodeId);
  const def = defOf(registry, node);
  if (!node || !def || !def.params[key]) return g;
  const old = g.edges.find((e) => e.to.node === nodeId && e.to.port === key);
  if (!sourceId) return old ? disconnect(g, old.id) : g;
  if (old && old.from.node === sourceId && old.from.port === PIXEL_SIZE_OUT) return g;
  const src = g.nodes.find((n) => n.id === sourceId);
  if (!src || !givesPixelSize(src, registry)) throw new Error('That node does not give a pixel size.');
  let next = old ? disconnect(g, old.id) : g;
  next = connect(next, registry, { node: sourceId, port: PIXEL_SIZE_OUT }, { node: nodeId, port: key });
  for (const [k, v] of Object.entries(artPixelSettings(def, key))) if (node.params[k] !== v) next = setParam(next, nodeId, k, v);
  const nominal = nominalPixelSize(src);
  if (nominal !== null) next = setParam(next, nodeId, key, nominal);
  return next;
}

/** Every flagged pixel size setting among these nodes, as { node, key }. */
function takers(g: GraphDoc, registry: Registry, ids: readonly string[]): { id: string; key: string }[] {
  const out: { id: string; key: string }[] = [];
  for (const id of ids) {
    const n = g.nodes.find((x) => x.id === id);
    for (const key of artPixelParams(defOf(registry, n))) out.push({ id, key });
  }
  return out;
}

/** Can "Use one pixel size" do anything for these nodes (at least two nodes that take or give one)? */
export function canUseOnePixelSize(g: GraphDoc, registry: Registry, ids: readonly string[]): boolean {
  const involved = ids.filter((id) => {
    const n = g.nodes.find((x) => x.id === id);
    return n && (artPixelParams(defOf(registry, n)).length > 0 || givesPixelSize(n, registry));
  });
  return involved.length >= 2;
}

/**
 * "Use one pixel size" on a selection: every selected node that takes a pixel size is wired to the FIRST selected node that gives one
 * (Pixelate, Mosaic). With none selected, a Number node named "Pixel size" is added, holding the first node's size, and they are all
 * wired to it. A giver that is also a taker keeps its own value when it IS the source. Returns the graph and the source's id.
 */
export function onePixelSizeFor(g: GraphDoc, registry: Registry, ids: readonly string[]): { graph: GraphDoc; sourceId: string } {
  const sel = ids.filter((id) => g.nodes.some((n) => n.id === id));
  const giver = sel.map((id) => g.nodes.find((n) => n.id === id)!).find((n) => givesPixelSize(n, registry));
  const list = takers(g, registry, sel).filter((t) => t.id !== giver?.id);
  if (!list.length || (!giver && list.length < 2)) throw new Error('Select two or more pixel effects.');
  let next = g;
  let sourceId: string;
  if (giver) {
    sourceId = giver.id;
    // one that sits upstream of the giver would make a loop: it is left as it is
    for (const t of list) if (!connectError(next, registry, { node: sourceId, port: PIXEL_SIZE_OUT }, { node: t.id, port: t.key })) next = setPixelSizeSource(next, registry, t.id, t.key, sourceId);
    if (next === g) throw new Error('None of these can take that pixel size without a loop.');
  } else {
    const first = g.nodes.find((n) => n.id === list[0].id)!;
    const firstDef = defOf(registry, first)!;
    const own = first.params[list[0].key];
    const value = typeof own === 'number' && own > 0 ? own : (firstDef.params[list[0].key] as { default: number }).default || 8;
    const made = addNode(next, registry, 'value', { x: Math.min(...list.map((t) => g.nodes.find((n) => n.id === t.id)!.x)) - 260, y: first.y }, { value });
    sourceId = made.node.id;
    next = { ...made.graph, nodes: made.graph.nodes.map((n) => (n.id === sourceId ? { ...n, label: 'Pixel size' } : n)) };
    for (const t of list) {
      const def = defOf(registry, g.nodes.find((n) => n.id === t.id))!;
      const old = next.edges.find((e) => e.to.node === t.id && e.to.port === t.key);
      if (old) next = disconnect(next, old.id);
      next = connect(next, registry, { node: sourceId, port: 'value' }, { node: t.id, port: t.key });
      for (const [k, v] of Object.entries(artPixelSettings(def, t.key))) next = setParam(next, t.id, k, v);
    }
  }
  return { graph: next, sourceId };
}
