/**
 * Pop a part out of a 3D Model, and merge it back: pure graph edits (the editor runs each inside ONE undo step with `editLevel`).
 *
 * Pop out: `source.port -> scene.models` becomes `source.port -> Model Part`, `Model Part.part -> scene.models` and
 * `Model Part.rest -> scene.models`, so the picture is unchanged. Merge back undoes it: the Model Part is removed and whatever
 * was wired into it is wired to everything its outputs fed. Only real, visible wires are made.
 */
import type { Registry } from '../../engine/define';
import { addNode, connect, disconnect, moveWire, removeNodes, wiresInto } from '../../engine/graph';
import type { Edge, GraphDoc, NodeInstance } from '../../engine/types';

export const MODEL_PART_TYPE = 'model-part';

/** Pops part number `part` (1-based) of the model wired from `edgeId` (an edge into a scene's models) out. Returns the new node's id. */
export function popOutPart(g: GraphDoc, registry: Pick<Registry, 'get'>, edgeId: string, part: number): { graph: GraphDoc; nodeId: string } {
  const e = g.edges.find((x) => x.id === edgeId);
  if (!e) throw new Error('That model is not wired into the scene any more.');
  const from = g.nodes.find((n) => n.id === e.from.node);
  const at = from ? { x: from.x + 260, y: from.y + 120 } : { x: 0, y: 0 };
  const slot = wiresInto(g, e.to.node, e.to.port).findIndex((x) => x.id === edgeId);
  const made = addNode(g, registry as Registry, MODEL_PART_TYPE, at, { part });
  let next = disconnect(made.graph, edgeId);
  next = connect(next, registry as Registry, e.from, { node: made.node.id, port: 'model' });
  next = connect(next, registry as Registry, { node: made.node.id, port: 'part' }, e.to);
  next = connect(next, registry as Registry, { node: made.node.id, port: 'rest' }, e.to);
  // keep the layer position the model had in the scene
  const group = wiresInto(next, e.to.node, e.to.port);
  const [pw, rw] = [group[group.length - 2], group[group.length - 1]];
  next = moveWire(next, pw.id, slot - (group.length - 2));
  next = moveWire(next, rw.id, slot + 1 - (group.length - 1));
  return { graph: next, nodeId: made.node.id };
}

/** The wire that feeds a Model Part, or null. */
export const sourceOf = (g: GraphDoc, nodeId: string): Edge | null => g.edges.find((e) => e.to.node === nodeId && e.to.port === 'model') ?? null;

/** True when `node` is a Model Part that has a wire to merge back into. */
export const canMergeBack = (g: GraphDoc, node: Pick<NodeInstance, 'id' | 'type'> | undefined | null): boolean => !!node && node.type === MODEL_PART_TYPE && !!sourceOf(g, node.id);

/** Merge a Model Part back: removed, and what fed it now feeds what its Part and Rest outputs fed. Returns the node that feeds it (to select). */
export function mergeBack(g: GraphDoc, registry: Pick<Registry, 'get'>, nodeId: string): { graph: GraphDoc; sourceId: string } {
  const src = sourceOf(g, nodeId);
  if (!src) throw new Error('Nothing is wired into this part, so there is nothing to merge back into.');
  const targets: Edge['to'][] = [];
  for (const e of g.edges) {
    if (e.from.node !== nodeId) continue;
    if (!targets.some((t) => t.node === e.to.node && t.port === e.to.port)) targets.push(e.to);
  }
  // remove the node and its wires without healing (healing would guess; the wires below are exact)
  let next = removeNodes(g, registry as Registry, [nodeId], false);
  for (const t of targets) {
    if (next.edges.some((e) => e.from.node === src.from.node && e.from.port === src.from.port && e.to.node === t.node && e.to.port === t.port)) continue;
    // put the wire where the part's own wire was in that input's layer order
    const slot = wiresInto(g, t.node, t.port).findIndex((x) => x.from.node === nodeId);
    next = connect(next, registry as Registry, src.from, t);
    const group = wiresInto(next, t.node, t.port);
    const mine = group[group.length - 1];
    const before = wiresInto(g, t.node, t.port).filter((x) => x.from.node !== nodeId).length;
    if (slot >= 0 && mine) next = moveWire(next, mine.id, Math.min(slot, before) - (group.length - 1));
  }
  return { graph: next, sourceId: src.from.node };
}
