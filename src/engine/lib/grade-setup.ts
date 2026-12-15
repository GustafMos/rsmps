/**
 * "Grade this": one-step setup that adds White Balance -> Exposure -> Color Wheels -> Curves after a picture node, with REAL wires, in one
 * frame named "Grade". Whatever the node fed before now comes from the end of the chain. All four nodes start neutral, so the picture does not
 * change until the user moves something. Pure function on one graph level (the editor runs it as one undo step).
 */
import type { Registry } from '../define';
import { defOf } from '../group';
import { addNode, connect, uid } from '../graph';
import { moveOutgoing, shiftDownstream, SHIFT } from './boolean-setup';
import type { FrameBox, GraphDoc, NodeInstance } from '../types';

/** The chain, in order. Each takes and gives an "image". */
export const GRADE_CHAIN = ['white-balance', 'exposure', 'color-wheels', 'curves'] as const;
/** The node of the chain the user is sent to: its wheels are what they see. */
export const GRADE_FOCUS = 'color-wheels';
export const GRADE_FRAME_LABEL = 'Grade';
const FRAME_COLORS = ['#5b8def', '#c77dff', '#4dd6a8', '#f2c14e', '#ef6f9c', '#58c4dd'];

/** Is this node already inside a frame called "Grade"? (Needs the graph to read the frame's name.) */
export function inGradeFrame(g: GraphDoc | undefined, node: NodeInstance): boolean {
  if (!g || !node.frame) return false;
  return (g.frames ?? []).some((f) => f.id === node.frame && f.label === GRADE_FRAME_LABEL);
}

/** Can this node be graded? It makes a picture, is not an output, and is not already inside a "Grade" frame. */
export function canGrade(registry: Registry, node: NodeInstance | undefined, g?: GraphDoc): boolean {
  if (!node || !GRADE_CHAIN.every((t) => registry.get(t))) return false;
  const def = defOf(registry, node);
  if (!def || def.category === 'output') return false;
  if (def.outputs?.image?.type !== 'image') return false;
  return !inGradeFrame(g, node);
}

export function gradeThis(g: GraphDoc, registry: Registry, nodeId: string): { graph: GraphDoc; ids: string[]; focusId: string; frameId: string } {
  const first = g.nodes.find((n) => n.id === nodeId);
  if (!first || !canGrade(registry, first, g)) throw new Error('Select something that makes a picture first.');
  const count = GRADE_CHAIN.length;
  let next = shiftDownstream(g, nodeId, new Set(), SHIFT * count);
  const ids: string[] = [];
  GRADE_CHAIN.forEach((type, i) => {
    const r = addNode(next, registry, type, { x: first.x + SHIFT * (i + 1), y: first.y });
    next = r.graph;
    ids.push(r.node.id);
  });
  const last = ids[count - 1];
  // what the node fed before now comes from the end of the chain
  next = moveOutgoing(next, nodeId, 'image', last, 'image', new Set(ids));
  let from: { node: string; port: string } = { node: nodeId, port: 'image' };
  for (const id of ids) {
    next = connect(next, registry, from, { node: id, port: 'image' });
    from = { node: id, port: 'image' };
  }
  const frames = next.frames ?? [];
  const frame: FrameBox = { id: uid('f'), label: GRADE_FRAME_LABEL, color: FRAME_COLORS[frames.length % FRAME_COLORS.length] };
  next = { ...next, frames: [...frames, frame], nodes: next.nodes.map((n) => (ids.includes(n.id) ? { ...n, frame: frame.id } : n)) };
  return { graph: next, ids, focusId: ids[GRADE_CHAIN.indexOf(GRADE_FOCUS)], frameId: frame.id };
}
