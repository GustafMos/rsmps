/**
 * Illegal loops in a graph: the ONE place that knows which wires may close a loop (graph.ts `connectError` asks the same unit rules).
 *
 * The rules: a wire into a feedback node (NodeDef.feedback) or out of a delayed output (OutputDef.delayed) is read one frame later, so it
 * is not a dependency of this frame. A node with slot outputs (OutputDef.slot) is two units, its early part (`id|slot`) and its main part
 * (`id`): a wire out of a slot output leaves the early part, a wire into an `afterSlot` input enters only the main part, any other input
 * feeds both. Every other way round is an illegal loop.
 *
 * The editor refuses such wires, but a hand-made project file can contain one; the engine then reports "Cycle in graph" for the nodes on it
 * and the file loaders remove the wires that close it.
 */
import type { Registry } from './define';
import { defOf, flattenGraph, groupData, GROUP_MAX_DEPTH, GROUP_TYPE, PATH_SEP } from './group';
import type { Edge, GraphDoc } from './types';

const SLOT = '|slot';

/** Unit graph: unit -> [target unit, the wire]. Wires that are no dependency of this frame are left out. */
function unitGraph(graph: GraphDoc, registry: Pick<Registry, 'get'>): Map<string, [string, Edge][]> {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const out = new Map<string, [string, Edge][]>();
  const add = (from: string, to: string, e: Edge) => {
    const list = out.get(from);
    if (list) list.push([to, e]);
    else out.set(from, [[to, e]]);
  };
  for (const e of graph.edges) {
    const fromNode = nodes.get(e.from.node);
    const toNode = nodes.get(e.to.node);
    if (!fromNode || !toNode) continue;
    const fromDef = defOf(registry, fromNode);
    const toDef = defOf(registry, toNode);
    if (toDef?.feedback) continue;
    const fromOut = fromDef?.outputs[e.from.port] as { delayed?: true; slot?: true } | undefined;
    if (fromOut?.delayed) continue;
    const src = fromOut?.slot ? `${e.from.node}${SLOT}` : e.from.node;
    const after = !!(toDef?.inputs[e.to.port] as { afterSlot?: true } | undefined)?.afterSlot;
    add(src, e.to.node, e); // the main part is fed by every input
    if (!after && toDef && Object.values(toDef.outputs).some((o) => (o as { slot?: true }).slot)) add(src, `${e.to.node}${SLOT}`, e); // the early part by the others
  }
  return out;
}

const baseId = (unit: string): string => (unit.endsWith(SLOT) ? unit.slice(0, -SLOT.length) : unit);

/** Would the wire `from` -> `to` (not in the graph yet) close an illegal loop? Same unit rules as everything here. */
export function wouldCloseLoop(graph: GraphDoc, registry: Pick<Registry, 'get'>, from: Edge['from'], to: Edge['to']): boolean {
  const wire: Edge = { id: '', from, to };
  const out = unitGraph({ ...graph, edges: [...graph.edges, wire] }, registry);
  for (const [src, list] of out) {
    for (const [target, e] of list) {
      if (e !== wire) continue;
      // the wire closes a loop when its target unit leads back to its source unit
      const seen = new Set<string>();
      const stack = [target];
      while (stack.length) {
        const u = stack.pop()!;
        if (u === src) return true;
        if (seen.has(u)) continue;
        seen.add(u);
        for (const [t] of out.get(u) ?? []) stack.push(t);
      }
    }
  }
  return false;
}

/** The units on a loop (strongly connected, or with a wire to themselves), by an iterative Tarjan walk (a hostile file may be deep). */
function loopUnits(out: Map<string, [string, Edge][]>): Set<string> {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const result = new Set<string>();
  let counter = 0;
  const units = new Set<string>(out.keys());
  for (const list of out.values()) for (const [t] of list) units.add(t);
  for (const root of units) {
    if (index.has(root)) continue;
    const work: { unit: string; next: number }[] = [{ unit: root, next: 0 }];
    index.set(root, counter);
    low.set(root, counter++);
    stack.push(root);
    onStack.add(root);
    while (work.length) {
      const frame = work[work.length - 1];
      const edges = out.get(frame.unit) ?? [];
      if (frame.next < edges.length) {
        const [to] = edges[frame.next++];
        if (to === frame.unit) result.add(to);
        if (!index.has(to)) {
          index.set(to, counter);
          low.set(to, counter++);
          stack.push(to);
          onStack.add(to);
          work.push({ unit: to, next: 0 });
        } else if (onStack.has(to)) low.set(frame.unit, Math.min(low.get(frame.unit)!, index.get(to)!));
      } else {
        work.pop();
        if (work.length) {
          const parent = work[work.length - 1].unit;
          low.set(parent, Math.min(low.get(parent)!, low.get(frame.unit)!));
        }
        if (low.get(frame.unit) === index.get(frame.unit)) {
          const members: string[] = [];
          let m: string;
          do {
            m = stack.pop()!;
            onStack.delete(m);
            members.push(m);
          } while (m !== frame.unit);
          if (members.length > 1) for (const x of members) result.add(x);
        }
      }
    }
  }
  return result;
}

/** Ids of the nodes that sit on an illegal loop. Empty for a sound graph. */
export function illegalCycleNodes(graph: GraphDoc, registry: Pick<Registry, 'get'>): Set<string> {
  return new Set([...loopUnits(unitGraph(graph, registry))].map(baseId));
}

/**
 * The wires that close illegal loops: the back edges of a depth-first walk, so removing them breaks every loop with as few wires as the
 * walk finds (one per loop in the usual case). Empty for a sound graph.
 */
export function illegalCycleEdges(graph: GraphDoc, registry: Pick<Registry, 'get'>): Edge[] {
  const out = unitGraph(graph, registry);
  const loops = loopUnits(out);
  if (!loops.size) return [];
  const back = new Set<Edge>();
  const state = new Map<string, 1 | 2>(); // 1 = on the walk, 2 = done
  for (const root of loops) {
    if (state.has(root)) continue;
    const work: { unit: string; next: number }[] = [{ unit: root, next: 0 }];
    state.set(root, 1);
    while (work.length) {
      const frame = work[work.length - 1];
      const edges = out.get(frame.unit) ?? [];
      if (frame.next < edges.length) {
        const [to, e] = edges[frame.next++];
        if (!loops.has(to)) continue;
        const s = state.get(to);
        if (s === 1) back.add(e);
        else if (s === undefined) {
          state.set(to, 1);
          work.push({ unit: to, next: 0 });
        }
      } else {
        state.set(frame.unit, 2);
        work.pop();
      }
    }
  }
  return [...back];
}

/** Remove, at every group level, the wires whose flat id (`prefix` + wire id, see `flattenGraph`) is in `ids`. */
function dropWires(nodes: GraphDoc['nodes'], edges: Edge[], prefix: string, ids: Set<string>, depth: number): { nodes: GraphDoc['nodes']; edges: Edge[]; removed: number } {
  let removed = 0;
  const keptEdges = edges.filter((e) => {
    if (!ids.has(prefix + e.id)) return true;
    removed++;
    return false;
  });
  let changed = removed > 0;
  const keptNodes = nodes.map((n) => {
    if (n.type !== GROUP_TYPE || depth >= GROUP_MAX_DEPTH) return n;
    let data: ReturnType<typeof groupData>;
    try {
      data = groupData(n);
    } catch {
      return n; // a damaged group is reported by the loader
    }
    const inner = dropWires(data.nodes, data.edges, `${prefix}${n.id}${PATH_SEP}`, ids, depth + 1);
    if (!inner.removed) return n;
    removed += inner.removed;
    changed = true;
    return { ...n, params: { ...n.params, nodes: inner.nodes, edges: inner.edges } };
  });
  return changed ? { nodes: keptNodes, edges: keptEdges, removed } : { nodes, edges, removed: 0 };
}

/**
 * The document without the wires that close illegal loops, and how many wires that was. The same object when there are none. The loops are
 * looked for the way the engine sees the document (groups opened up): a loop inside a group, or through one, is found, and the wire that
 * closes it is removed at the level where it is stored.
 */
export function withoutIllegalCycles(graph: GraphDoc, registry: Pick<Registry, 'get'>): { graph: GraphDoc; removed: number } {
  let g = graph;
  let removed = 0;
  for (let pass = 0; pass < 4; pass++) {
    let bad: Edge[];
    try {
      bad = illegalCycleEdges(flattenGraph(g).graph, registry);
    } catch {
      break; // a damaged group: the loader reports it
    }
    if (!bad.length) break;
    // a Repeat's passes are `~i` levels of the flat view: the wire is stored once, so the pass marker is dropped
    const ids = new Set(bad.map((e) => e.id.replace(new RegExp(`~\\d+${PATH_SEP}`, 'g'), '')));
    const next = dropWires(g.nodes, g.edges, '', ids, 0);
    if (!next.removed) break; // a wire that is not stored (made while opening a group): the engine reports it instead
    removed += next.removed;
    g = { ...g, nodes: next.nodes, edges: next.edges };
  }
  return { graph: g, removed };
}
