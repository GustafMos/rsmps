/**
 * Adding parts to a node with a Parts input (engine/lib/part.ts): the part node appears to the left, is wired in, and takes the
 * target's changed values with it (the target goes back to usual). The picture stays as it was. Pure functions on one graph level.
 */
import type { Registry } from '../../engine/define';
import { addNode, connect } from '../../engine/graph';
import { isDefaultSetting, partsOf } from '../../engine/lib/part';
import { PARTS_PORT } from '../../engine/lib/part-port';
import type { AnyNodeDef, GraphDoc, NodeInstance, ParamDef } from '../../engine/types';
import { layoutFor } from './layout';

const takesParts = (def: AnyNodeDef | undefined): boolean => (def?.inputs as Record<string, { type: string }> | undefined)?.[PARTS_PORT]?.type === 'part';

/** The part nodes of this type wired into the target, in wire order. */
export const wiredParts = (g: GraphDoc, targetId: string, type: string): NodeInstance[] =>
  g.edges.filter((e) => e.to.node === targetId && e.to.port === PARTS_PORT).flatMap((e) => g.nodes.find((n) => n.id === e.from.node && n.type === type) ?? []);

export const wiredPart = (g: GraphDoc, targetId: string, type: string): NodeInstance | undefined => wiredParts(g, targetId, type)[0];

/** How many of this part one node takes. */
const most = (def: AnyNodeDef): number => def.partSlots?.length ?? 1;

/** The settings of `def` that the target has changed from usual. */
const changed = (def: AnyNodeDef, target: NodeInstance, targetDef: AnyNodeDef): string[] =>
  (def.partSlots?.flatMap((s) => Object.values(s)) ?? Object.keys(def.params)).filter((k) => !isDefaultSetting((targetDef.params as Record<string, ParamDef>)[k], target.params[k]));

const usualOf = (targetDef: AnyNodeDef, keys: readonly string[]): Record<string, unknown> =>
  Object.fromEntries(keys.map((k) => [k, structuredClone((targetDef.params as Record<string, { default?: unknown }>)[k].default)]));

const setParams = (g: GraphDoc, patches: Record<string, Record<string, unknown>>): GraphDoc => ({ ...g, nodes: g.nodes.map((n) => (patches[n.id] ? { ...n, params: { ...n.params, ...patches[n.id] } } : n)) });

/**
 * The first numbered part of a node takes over ALL its used slots (the parts decide every slot from now on), one part each, the
 * further ones added here, so the picture stays. A slot is used when its first setting is not the part's own start ("Nothing").
 */
function takeSlots(g: GraphDoc, registry: Registry, target: NodeInstance, part: NodeInstance, def: AnyNodeDef): GraphDoc {
  const targetDef = registry.get(target.type)!;
  const slots = def.partSlots!;
  const value = (k: string) => target.params[k] ?? (targetDef.params as Record<string, { default?: unknown }>)[k].default;
  const [first] = Object.keys(slots[0]);
  const used = slots.filter((s) => value(s[first]) !== (def.params as Record<string, { default?: unknown }>)[first].default);
  const items = used.map((s) => Object.fromEntries(Object.entries(s).map(([own, k]) => [own, structuredClone(value(k))])));
  let next = setParams(g, { [target.id]: usualOf(targetDef, slots.flatMap((s) => Object.values(s))), ...(items[0] ? { [part.id]: items[0] } : {}) });
  for (const item of items.slice(1)) {
    const made = addNode(next, registry, def.id, freeSpot(next, registry, target, def.id), item);
    next = connect(made.graph, registry, { node: made.node.id, port: 'part' }, { node: target.id, port: PARTS_PORT });
  }
  return next;
}

/** The part's own usual value is another than the target's (Message Form has the form on). */
const otherDefault = (def: AnyNodeDef, targetDef: AnyNodeDef): string[] =>
  Object.keys(def.params).filter((k) => !isDefaultSetting((targetDef.params as Record<string, ParamDef>)[k], (def.params as Record<string, { default?: unknown }>)[k].default));

/** What the part needs on the target to count (Disc Menu: projects open as a disc menu). */
const setOnTarget = (g: GraphDoc, targetId: string, def: AnyNodeDef): GraphDoc =>
  def.partSets ? { ...g, nodes: g.nodes.map((n) => (n.id === targetId ? { ...n, params: { ...n.params, ...def.partSets } } : n)) } : g;

/** Moves the target's changed values that `partId` holds into it. `same`: the target must end up exactly as it was. */
export function movePartValues(g: GraphDoc, registry: Registry, targetId: string, partId: string, same = false): GraphDoc {
  const target = g.nodes.find((n) => n.id === targetId);
  const part = g.nodes.find((n) => n.id === partId);
  const def = part && registry.get(part.type);
  const targetDef = target && registry.get(target.type);
  if (!target || !part || !def || !targetDef || def.partOf !== target.type) return g;
  if (def.partSlots) return wiredParts(g, targetId, def.id).length === 1 ? takeSlots(g, registry, target, part, def) : g;
  const keys = [...new Set([...changed(def, target, targetDef), ...(same ? otherDefault(def, targetDef) : [])])];
  if (!keys.length) return g;
  const usual = usualOf(targetDef, keys);
  return setParams(g, { [partId]: Object.fromEntries(keys.map((k) => [k, structuredClone(target.params[k] ?? usual[k])])), [targetId]: usual });
}

/** A spot left of the target that no node covers. */
function freeSpot(g: GraphDoc, registry: Registry, target: NodeInstance, type: string): { x: number; y: number } {
  const size = (n: NodeInstance) => layoutFor(g, n, registry.get(n.type));
  const mine = size({ id: '~new', type, x: 0, y: 0, params: {} });
  const x = target.x - mine.width - 60;
  let y = target.y;
  for (;;) {
    const over = g.nodes.find((n) => n.x < x + mine.width && x < n.x + size(n).width && n.y < y + mine.height && y < n.y + size(n).height);
    if (!over) return { x, y };
    y = over.y + size(over).height + 24;
  }
}

export function addPart(g: GraphDoc, registry: Registry, targetId: string, type: string, split = false): { graph: GraphDoc; nodeId: string } {
  const target = g.nodes.find((n) => n.id === targetId);
  const def = registry.get(type);
  if (!target || def?.partOf !== target.type) throw new Error('That part does not go into this node.');
  if (def.partSlots && wiredParts(g, targetId, type).length >= most(def)) throw new Error(`No more than ${most(def)} of ${def.title}.`);
  const made = addNode(g, registry, type, freeSpot(g, registry, target, type));
  const wired = connect(made.graph, registry, { node: made.node.id, port: 'part' }, { node: targetId, port: PARTS_PORT });
  const moved = movePartValues(wired, registry, targetId, made.node.id, split);
  return { graph: split ? moved : setOnTarget(moved, targetId, registry.get(type)!), nodeId: made.node.id };
}

/** The part types that would take changed values off this node ("Split into parts"). */
export function partsToSplit(g: GraphDoc, node: NodeInstance | undefined, registry: Registry): string[] {
  const targetDef = node && registry.get(node.type);
  if (!node || !takesParts(targetDef)) return [];
  return partsOf(registry, node.type).filter((p) => !wiredPart(g, node.id, p.id) && changed(p, node, targetDef!).length).map((p) => p.id);
}

export function splitIntoParts(g: GraphDoc, registry: Registry, targetId: string): GraphDoc {
  return partsToSplit(g, g.nodes.find((n) => n.id === targetId), registry).reduce((graph, type) => addPart(graph, registry, targetId, type, true).graph, g);
}

/**
 * A part just added on its own: wired into the one node of this level that takes it and has none yet (several: the one set up as the
 * part expects, if that is one; else left alone).
 * One that is already wired (pulled out of a Parts socket) only takes that node's changed values.
 */
export function adoptPart(g: GraphDoc, registry: Registry, partId: string): GraphDoc {
  const part = g.nodes.find((n) => n.id === partId);
  const def = part && registry.get(part.type);
  if (!part || !def?.partOf) return g;
  const out = g.edges.find((e) => e.from.node === partId && e.to.port === PARTS_PORT);
  if (out) return setOnTarget(movePartValues(g, registry, out.to.node, partId), out.to.node, def);
  let free = g.nodes.filter((n) => n.type === def.partOf && wiredParts(g, n.id, def.id).length < most(def));
  if (free.length > 1) free = free.filter((n) => Object.entries(def.partContext ?? {}).every(([k, v]) => def.partSets?.[k] === v || n.params[k] === v));
  if (free.length !== 1) return g;
  const wired = connect(g, registry, { node: partId, port: 'part' }, { node: free[0].id, port: PARTS_PORT });
  return setOnTarget(movePartValues(wired, registry, free[0].id, partId), free[0].id, def);
}
