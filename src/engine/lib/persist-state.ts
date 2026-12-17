/**
 * Saved state for live nodes (`NodeDef.persistState`): which params patches to write into a graph before it is saved.
 * Pure: the editor hands in the graph, the registry and a reader for the engine's last state of a node.
 */
import type { Registry } from '../define';
import { defOf } from '../group';
import type { AnyNodeDef, GraphDoc } from '../types';

const same = (a: unknown, b: unknown): boolean => {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
};

/** Per node id, the params that differ from what `persistState(lastState)` says. Nodes without the hook, without a state, or already equal are left out. */
export function persistPatches(
  graph: Pick<GraphDoc, 'nodes' | 'project'>,
  registry: Registry,
  stateOf: (nodeId: string) => unknown,
  stateful: (def: AnyNodeDef, project: GraphDoc['project']) => boolean,
): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>();
  for (const n of graph.nodes) {
    const def = defOf(registry, n);
    if (!def?.persistState || !stateful(def, graph.project)) continue;
    const state = stateOf(n.id);
    if (state === null || state === undefined) continue;
    let patch: Record<string, unknown>;
    try {
      patch = def.persistState(state);
    } catch {
      continue; // a broken plugin never blocks saving
    }
    if (!patch || typeof patch !== 'object') continue;
    const diff: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) if (v !== undefined && !same(v, n.params[k])) diff[k] = v;
    if (Object.keys(diff).length) out.set(n.id, diff);
  }
  return out;
}

/** The graph with those patches written into the params (the same object when there is nothing to write). */
export function withPersisted(graph: GraphDoc, patches: ReadonlyMap<string, Record<string, unknown>>): GraphDoc {
  if (!patches.size) return graph;
  return { ...graph, nodes: graph.nodes.map((n) => (patches.has(n.id) ? { ...n, params: { ...n.params, ...patches.get(n.id)! } } : n)) };
}
