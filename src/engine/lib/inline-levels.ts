/**
 * Walking a graph with groups for the inlinings (project-list-inline.ts, part-inline.ts): what reads a graph without running it
 * writes a wire's settings onto the node it feeds, through any group in between.
 */
import { GROUP_IN, GROUP_MAX_DEPTH, GROUP_OUT, GROUP_TYPE, groupData } from '../group';
import type { Edge, NodeInstance } from '../types';

export interface Level { nodes: readonly NodeInstance[]; edges: readonly Edge[]; parent?: { level: Level; group: NodeInstance } }

export interface LevelResult {
  nodes: NodeInstance[];
  edges: Edge[];
  changed: boolean;
  /** node id -> settings written here, so a group above drops its own stored values for them */
  set: Map<string, string[]>;
}

/** The node behind an output that `is` accepts, following group boundaries, and the level it lives in; null when there is none. */
export function sourceNode(level: Level, from: Edge['from'], is: (n: NodeInstance) => boolean, depth = 0): { node: NodeInstance; level: Level } | null {
  if (depth > GROUP_MAX_DEPTH * 2) return null;
  if (from.node === GROUP_IN) {
    const e = level.parent && level.parent.level.edges.find((x) => x.to.node === level.parent!.group.id && x.to.port === from.port);
    return e ? sourceNode(level.parent!.level, e.from, is, depth + 1) : null;
  }
  const n = level.nodes.find((x) => x.id === from.node);
  if (n && is(n)) return { node: n, level };
  if (n?.type !== GROUP_TYPE) return null;
  const data = groupData(n);
  const e = data.edges.find((x) => x.to.node === GROUP_OUT && x.to.port === from.port);
  return e ? sourceNode({ nodes: data.nodes, edges: data.edges, parent: { level, group: n } }, e.from, is, depth + 1) : null;
}

/** A node's stored settings with what the groups around it hold for its exposed ones. */
export function storedParams(level: Level, node: NodeInstance): Record<string, unknown> {
  if (!level.parent) return node.params;
  const held = storedParams(level.parent.level, level.parent.group);
  const out = { ...node.params };
  for (const x of groupData(level.parent.group).exposed) if (x.node === node.id && held[x.id] !== undefined) out[x.param] = held[x.id];
  return out;
}

/** Whether the wire `e` into a node of this level is really there (one through a group input only when the group is wired outside). */
export const isWired = (level: Level, e: Edge): boolean => e.from.node !== GROUP_IN || !!level.parent?.level.edges.some((o) => o.to.node === level.parent!.group.id && o.to.port === e.from.port);

/** Runs `inline` on the inside of each group of a level; gives the level's nodes and edges with what changed there. */
export function inlineGroups(level: Level, depth: number, inline: (inner: Level, depth: number) => LevelResult): { nodes: NodeInstance[]; edges: Edge[]; changed: boolean } {
  let changed = false;
  let edges = [...level.edges];
  const nodes = level.nodes.map((g) => {
    if (g.type !== GROUP_TYPE || depth >= GROUP_MAX_DEPTH) return g;
    const data = groupData(g);
    const exposedWired = data.exposed.filter((x) => level.edges.some((e) => e.to.node === g.id && e.to.port === x.id));
    const inner: Level = {
      nodes: data.nodes,
      edges: [...data.edges, ...exposedWired.map((x) => ({ id: `@x:${x.id}`, from: { node: GROUP_IN, port: x.id }, to: { node: x.node, port: x.param } }))],
      parent: { level, group: g },
    };
    const r = inline(inner, depth + 1);
    if (!r.changed) return g;
    changed = true;
    const params: Record<string, unknown> = { ...g.params, nodes: r.nodes, edges: r.edges.filter((e) => !e.id.startsWith('@x:')) };
    for (const x of data.exposed) if (r.set.get(x.node)?.includes(x.param)) delete params[x.id];
    // a group input that only fed what was written in has nothing left to feed
    for (const p of data.inputs) {
      const fedInside = (list: readonly Edge[]) => list.some((e) => e.from.node === GROUP_IN && e.from.port === p.id);
      if (fedInside(data.edges) && !fedInside(r.edges)) edges = edges.filter((e) => !(e.to.node === g.id && e.to.port === p.id));
    }
    return { ...g, params };
  });
  return { nodes, edges, changed };
}
