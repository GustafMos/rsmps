/**
 * `inlineParts`: the graph with the settings of each part node written onto the node it feeds, for what reads a graph without running
 * it (site builder, live export, bake, page previews); `inlineGraph` does the Project List first, as the engine does. A part with
 * nothing wired into it goes; one with wires stays and runs live, except into a Page, whose settings are fixed at export. Pure; the
 * same object comes back when there is no part; groups included.
 */
import type { Registry } from '../define';
import { GROUP_OUT, GROUP_TYPE, defOf, groupData } from '../group';
import type { AnyNodeDef, Edge, GraphDoc, NodeInstance, ParamDef, PartValue } from '../types';
import { inlineGroups, sourceNode, storedParams, type Level, type LevelResult } from './inline-levels';
import { PAGE_TYPE } from './page-blocks';
import { mergeParts } from './part-merge';
import { PARTS_PORT } from './part-port';
import { inlineProjects } from './project-list-inline';

/** What a part node gives, from its stored settings. */
function valueOf(def: AnyNodeDef, level: Level, node: NodeInstance): PartValue {
  const stored = storedParams(level, node);
  const values = Object.fromEntries(Object.entries(def.params as Record<string, ParamDef>).map(([k, p]) => [def.partSlots?.[0]?.[k] ?? k, structuredClone(stored[k] ?? p.absent ?? (p as { default?: unknown }).default)]));
  return { kind: 'part', of: def.partOf!, part: def.id, values };
}

function inlineLevel(level: Level, registry: Registry, depth: number, only?: string): LevelResult {
  let { nodes, edges, changed } = inlineGroups(level, depth, (inner, d) => inlineLevel(inner, registry, d, only));
  const set = new Map<string, string[]>();
  const isPart = (n: NodeInstance) => !!registry.get(n.type)?.partOf;

  for (const node of level.nodes) {
    const def = defOf(registry, node);
    if ((only && def?.id !== only) || (def?.inputs as Record<string, { type: string }> | undefined)?.[PARTS_PORT]?.type !== 'part') continue;
    const wires = level.edges.filter((e) => e.to.node === node.id && e.to.port === PARTS_PORT);
    if (!wires.length) continue;
    const parts = wires.map((wire) => {
      const src = sourceNode(level, wire.from, isPart);
      const part = src && !src.node.bypass ? registry.get(src.node.type)! : undefined;
      // (into a Page nothing stays live)
      const live = !!src && def!.id !== PAGE_TYPE && src.level.edges.some((e) => e.to.node === src.node.id);
      return { wire, live, value: part && part.partOf === def!.id ? valueOf(part, src!.level, src!.node) : null };
    });
    // A part stays when it runs live, or when it must still come after a live one that holds the same setting (later wire wins).
    // Parts that add up (`partValues`) are numbered together: all stay or all go.
    const all = !!def!.partValues && parts.some((p) => p.value && p.live);
    const kept = new Set<string>();
    const gone = new Set<(typeof wires)[number]>();
    const written: PartValue[] = [];
    for (const p of parts) {
      if (p.value && (all || p.live || Object.keys(p.value.values).some((k) => kept.has(k)))) Object.keys(p.value.values).forEach((k) => kept.add(k));
      else {
        // (a bypassed part, or one for another node, gives nothing: its wire just goes)
        gone.add(p.wire);
        if (p.value) written.push(p.value);
      }
    }
    if (!gone.size) continue;
    changed = true;
    edges = edges.filter((e) => !gone.has(e));
    const params = mergeParts(def!, written).params;
    set.set(node.id, Object.keys(params));
    nodes = nodes.map((n) => (n.id === node.id ? { ...n, params: { ...n.params, ...params } } : n));
  }

  // a part inside a group whose output no longer goes anywhere goes too
  nodes = nodes.map((g) => {
    const cut = g.type === GROUP_TYPE ? groupData(g).outputs.filter((o) => level.edges.some((e) => e.from.node === g.id && e.from.port === o.id) && !edges.some((e) => e.from.node === g.id && e.from.port === o.id)) : [];
    return cut.length ? { ...g, params: { ...g.params, ...withoutIdleParts(groupData(g), new Set(cut.map((o) => o.id)), isPart) } } : g;
  });

  // parts that fed something and feed nothing now go, with the wires into them
  const idle = new Set(nodes.filter((n) => isPart(n) && level.edges.some((e) => e.from.node === n.id) && !edges.some((e) => e.from.node === n.id)).map((n) => n.id));
  if (idle.size) {
    changed = true;
    nodes = nodes.filter((n) => !idle.has(n.id));
    edges = edges.filter((e) => !idle.has(e.to.node));
  }
  return { nodes, edges, changed, set };
}

/** The inside of a group without the wires into these outputs and without the parts that only fed them. */
function withoutIdleParts(data: { nodes: NodeInstance[]; edges: Edge[] }, outputs: ReadonlySet<string>, isPart: (n: NodeInstance) => boolean): { nodes: NodeInstance[]; edges: Edge[] } {
  const edges = data.edges.filter((e) => !(e.to.node === GROUP_OUT && outputs.has(e.to.port)));
  const idle = new Set(data.nodes.filter((n) => isPart(n) && data.edges.some((e) => e.from.node === n.id) && !edges.some((e) => e.from.node === n.id)).map((n) => n.id));
  return { nodes: data.nodes.filter((n) => !idle.has(n.id)), edges: edges.filter((e) => !idle.has(e.to.node)) };
}

/** `only`: just the parts of this node type. */
export function inlineParts(graph: GraphDoc, registry: Registry, only?: string): GraphDoc {
  const r = inlineLevel({ nodes: graph.nodes, edges: graph.edges }, registry, 0, only);
  return r.changed ? { ...graph, nodes: r.nodes, edges: r.edges } : graph;
}

/**
 * A graph as its wires leave it for something that does not run it: project lists, then parts (which win over a list). A Page's parts
 * go in first: the list reads one of their settings (Tile stills) and writes none that they hold.
 */
export const inlineGraph = (graph: GraphDoc, registry: Registry): GraphDoc => inlineParts(inlineProjects(inlineParts(graph, registry, PAGE_TYPE), registry), registry);
