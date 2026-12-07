import type { GraphDoc } from '../engine/types';

/** Ids of `from` and every node that is fed (directly or not) by them: what an edit of those nodes can change. */
export function downstream(graph: GraphDoc, from: readonly string[]): Set<string> {
  const seen = new Set<string>(from);
  const stack = [...from];
  while (stack.length) {
    const id = stack.pop()!;
    for (const e of graph.edges) if (e.from.node === id && !seen.has(e.to.node)) (seen.add(e.to.node), stack.push(e.to.node));
  }
  return seen;
}
