import type { Registry } from '../engine/define';
import { GROUP_MAX_DEPTH, GROUP_TYPE, groupData } from '../engine/group';
import type { GraphDoc, NodeInstance } from '../engine/types';

function collect(nodes: readonly NodeInstance[], registry: Registry, ids: Set<string>, depth: number): void {
  for (const n of nodes) {
    if (n.type === GROUP_TYPE) {
      if (depth < GROUP_MAX_DEPTH) collect(groupData(n).nodes, registry, ids, depth + 1);
      continue;
    }
    const def = registry.get(n.type);
    if (!def) continue;
    for (const [key, p] of Object.entries(def.params)) {
      const v = n.params[key];
      if ((p as { type: string }).type === 'assets' && Array.isArray(v)) for (const x of v) if (typeof x === 'string') ids.add(x);
    }
  }
}

/** Every asset id referenced by an `assets` param anywhere in the graph (inside groups too). */
export function assetIdsOf(graph: GraphDoc, registry: Registry): Set<string> {
  const ids = new Set<string>();
  collect(graph.nodes, registry, ids, 0);
  return ids;
}
