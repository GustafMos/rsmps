/**
 * The pure part of the Layers panel: which stack it shows, what a row is called, where a dragged row lands, and the new nodes
 * "Start layers" and "+ Layer" make. The list itself is engine/lib/layer-rows.ts; nothing here keeps a copy of it.
 */
import type { Registry } from '../../engine/define';
import { addNode, connect, wiresInto } from '../../engine/graph';
import { defOf } from '../../engine/group';
import { readRows, type Row } from '../../engine/lib/layer-rows';
import { STACK_ID } from '../../engine/lib/stack-layers';
import type { AnyNodeDef, GraphDoc, NodeInstance } from '../../engine/types';
import { menuSection } from '../lib/family';

export const rowHolds = (row: Row, node: string): boolean => row.node === node || row.mask?.node === node || !!row.chain?.includes(node);

/** Every stack that is a list of its own (not the below stack of an effect), with its rows. */
function lists(g: GraphDoc, registry: Registry): Map<string, Row[]> {
  const all = new Map(g.nodes.filter((n) => n.type === STACK_ID).map((n) => [n.id, readRows(g, registry, n.id)]));
  for (const rows of [...all.values()]) for (const r of rows) if (r.below) all.delete(r.below);
  return all;
}

/** The stack to show: the one of the selected node, else the one shown last, else the only one. */
export function stackToShow(g: GraphDoc, registry: Registry, selection: readonly string[], last: string | null): string | null {
  const all = lists(g, registry);
  const sel = selection.length === 1 ? g.nodes.find((n) => n.id === selection[0]) : undefined;
  if (sel) {
    // a row of the list on screen stays there, also when it is a stack of its own ("Open these layers" opens that one)
    if (last && all.get(last)?.some((r) => rowHolds(r, sel.id))) return last;
    if (sel.type === STACK_ID) {
      if (all.has(sel.id)) return sel.id;
      for (const [id, rows] of all) if (rows.some((r) => r.below === sel.id)) return id;
    }
    for (const [id, rows] of all) if (rows.some((r) => rowHolds(r, sel.id))) return id;
  }
  if (last && all.has(last)) return last;
  // the only one: stacks that are a row of another do not count
  const top = [...all.keys()].filter((id) => ![...all.values()].some((rows) => rows.some((r) => r.node === id)));
  return top.length === 1 ? top[0] : null;
}

/** The stack this one is a row of. */
export function outerStack(g: GraphDoc, registry: Registry, id: string): string | null {
  for (const [outer, rows] of lists(g, registry)) if (rows.some((r) => r.node === id)) return outer;
  return null;
}

export function nodeName(g: GraphDoc, registry: Registry, id: string): string {
  const node = g.nodes.find((n) => n.id === id);
  return node?.label || defOf(registry, node)?.title || 'Node';
}

/** A layer is named after its node, an effect after its first node ("Blur + 1" for a longer chain). */
export function rowName(g: GraphDoc, registry: Registry, row: Row): string {
  const name = nodeName(g, registry, row.chain?.[0] ?? row.node);
  const more = (row.chain?.length ?? 1) - 1;
  return more ? `${name} + ${more}` : name;
}

/** An effect needs something below it: the same rule as layer-rows. Bottom first. */
function raised(rows: Row[]): Row[] {
  const i = rows.findIndex((r) => r.kind === 'layer');
  return i > 0 ? [rows[i], ...rows.slice(0, i), ...rows.slice(i + 1)] : rows;
}

/**
 * Row `key` dropped into gap `slot` of the list as it is shown (top first: 0 = above the top row). `rows` are bottom first, and so
 * are the returned keys; null = nothing would change. `slot` in the result is where the line belongs.
 */
export function dropAt(rows: Row[], key: string, slot: number): { keys: string[] | null; slot: number } {
  const shown = [...rows].reverse();
  const from = shown.findIndex((r) => r.key === key);
  if (from < 0) return { keys: null, slot };
  let at = Math.max(0, Math.min(shown.length, slot));
  if (shown[from].kind === 'effect') {
    const lowest = shown.map((r) => r.kind).lastIndexOf('layer');
    at = Math.min(at, lowest);
  }
  const next = shown.filter((_, i) => i !== from);
  next.splice(at > from ? at - 1 : at, 0, shown[from]);
  const keys = raised(next.reverse()).map((r) => r.key);
  return { keys: keys.every((k, i) => k === rows[i].key) ? null : keys, slot: at };
}

/** "Move up" / "Move down": the nearest place in that direction that changes the list. */
export function moveKeys(rows: Row[], key: string, dir: 'up' | 'down'): string[] | null {
  const from = rows.length - 1 - rows.findIndex((r) => r.key === key);
  for (let slot = dir === 'up' ? from - 1 : from + 2; slot >= 0 && slot <= rows.length; slot += dir === 'up' ? -1 : 1) {
    const { keys } = dropAt(rows, key, slot);
    if (keys) return keys;
  }
  return null;
}

/** The first picture output, when a node can be the bottom layer of a new stack. */
export function pictureOutput(registry: Registry, node: NodeInstance | undefined): string | undefined {
  if (!node || node.type === STACK_ID) return undefined;
  return Object.entries(defOf(registry, node)?.outputs ?? {}).find(([, o]) => (o as { type: string }).type === 'image')?.[0];
}

/** A new Stack, with `source` wired in as its bottom layer when it gives a picture. The level's only Output, when still empty, gets the Stack. */
export function startLayers(g: GraphDoc, registry: Registry, source: string | null): { graph: GraphDoc; stack: string } {
  const node = g.nodes.find((n) => n.id === source);
  const port = pictureOutput(registry, node);
  const outs = g.nodes.filter((n) => n.type === 'image-out');
  const out = outs.length === 1 && !wiresInto(g, outs[0].id, 'image').length ? outs[0] : undefined;
  const right = g.nodes.length ? Math.max(...g.nodes.map((n) => n.x)) + 300 : 0;
  const at = port ? { x: node!.x + 300, y: node!.y } : out ? { x: out.x - 340, y: out.y } : { x: right, y: g.nodes[0]?.y ?? 0 };
  const added = addNode(g, registry, STACK_ID, at);
  const stack = added.node.id;
  let graph = added.graph;
  if (port) graph = connect(graph, registry, { node: node!.id, port }, { node: stack, port: 'images' });
  if (out) graph = connect(graph, registry, { node: stack, port: 'image' }, { node: out.id, port: 'image' });
  return { graph, stack };
}

/** Is `from` wired (through any nodes) into `to`, or the same node? */
export function feeds(g: GraphDoc, from: string, to: string): boolean {
  const seen = new Set<string>();
  const walk = (id: string): boolean => id === from || (!seen.has(id) && !!seen.add(id) && g.edges.some((e) => e.to.node === id && walk(e.from.node)));
  return walk(to);
}

export const hasLayers = (g: GraphDoc, stack: string): boolean => wiresInto(g, stack, 'images').length > 0;

/** The sources of "+ Layer"; the params make each one look right at once. */
export const SOURCES: { type: string; label: string; params?: (w: number, h: number) => Record<string, unknown> }[] = [
  { type: 'text', label: 'Text', params: (_w, h) => ({ fontSize: Math.round(h * 0.18) }) },
  { type: 'shape', label: 'Shape' },
  { type: 'solid', label: 'Solid color' },
  { type: 'gradient', label: 'Gradient' },
  { type: 'draw', label: 'Drawing', params: () => ({ items: [] }) },
];

/** The kinds of "Mask"; paint and color start inverted: painting hides, and so does picking a color. */
export const MASKS: { type: string; label: string; params?: Record<string, unknown> }[] = [
  { type: 'paint-mask', label: 'Paint it', params: { invert: true } },
  { type: 'shape-mask', label: 'Shape' },
  { type: 'gradient-mask', label: 'Gradient' },
  { type: 'person-mask', label: 'Person' },
  { type: 'subject-mask', label: 'Subject' },
  { type: 'key-luma', label: 'By brightness' },
  { type: 'color-range', label: 'By color', params: { invert: true } },
];

/** The usual effects of "+ Layer"; Blur and Color Wheels hardly show at their defaults. */
export const EFFECTS: { type: string; label: string; params?: (w: number, h: number) => Record<string, unknown> }[] = [
  { type: 'blur', label: 'Blur', params: (_w, h) => ({ radius: Math.max(4, Math.round(h * 0.02)) }) },
  { type: 'glow', label: 'Glow' },
  { type: 'color-wheels', label: 'Color Wheels', params: () => ({ contrast: 1.25, saturation: 1.5 }) },
  { type: 'glass', label: 'Glass' },
  { type: 'grain', label: 'Film Grain' },
];

/** For "All effects…": takes a picture and gives a picture (a "Size from" socket does not count, nor do sources or the project tools: cache, recorder, loops). */
export function isEffectDef(def: AnyNodeDef): boolean {
  const into = Object.entries(def.inputs as Record<string, { type: string }>).find(([, i]) => i.type === 'image');
  const out = Object.values(def.outputs as Record<string, { type: string }>).some((o) => o.type === 'image');
  return !!into && into[0] !== 'size' && out && def.id !== STACK_ID && def.category !== 'input' && def.category !== 'generate' && menuSection(def).key !== 'project';
}
