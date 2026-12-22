/**
 * "Soft model": a one-step setup on a 3D Object, 3D Modeler or Sculpt 3D. A Jelly 3D is added right after it and takes over its 3D Model
 * wires (a 3D Scene then draws the soft model); when only the object's picture was in use, the Jelly's picture takes its place. Real
 * nodes and wires, pure, one graph level (the editor runs it as ONE undo step). Pressed again it only finds the Jelly it made.
 */
import type { Registry } from '../define';
import { defOf } from '../group';
import { addNode, connect } from '../graph';
import type { Edge, GraphDoc, NodeInstance } from '../types';
import { shiftDownstream } from './boolean-setup';

export const JELLY_TYPE = 'jelly-3d';
const SOFT_NODES = ['object-3d', 'modeler-3d', 'sculpt-3d'];
const STEP = 340;

export const canSoften = (node: NodeInstance | undefined, registry: Registry): boolean =>
  !!node && SOFT_NODES.includes(node.type) && !!defOf(registry, node)?.outputs.model && !!registry.get(JELLY_TYPE);

/** The Jelly 3D this object's model is wired into, or null. */
export function softOf(g: GraphDoc, objId: string): NodeInstance | null {
  for (const e of g.edges) {
    if (e.from.node !== objId || e.from.port !== 'model' || e.to.port !== 'model') continue;
    const n = g.nodes.find((q) => q.id === e.to.node);
    if (n?.type === JELLY_TYPE) return n;
  }
  return null;
}

export function softModel(g: GraphDoc, registry: Registry, objId: string): { graph: GraphDoc; jellyId: string; created: boolean; shown: boolean } {
  const obj = g.nodes.find((n) => n.id === objId);
  if (!obj || !canSoften(obj, registry)) throw new Error('Select a 3D Object, 3D Modeler or Sculpt 3D to make soft.');
  const have = softOf(g, objId);
  if (have) return { graph: g, jellyId: have.id, created: false, shown: false };
  const made = addNode(shiftDownstream(g, objId, new Set(), STEP), registry, JELLY_TYPE, { x: obj.x + STEP, y: obj.y }, {});
  const id = made.node.id;
  // what took the object's 3D Model takes the Jelly's; with no such wire, what took its picture takes the Jelly's picture
  const port = g.edges.some((e) => e.from.node === objId && e.from.port === 'model') ? 'model' : 'image';
  const moved = made.graph.edges.map((e): Edge => (e.from.node === objId && e.from.port === port ? { ...e, from: { node: id, port } } : e));
  let next = connect({ ...made.graph, edges: moved }, registry, { node: objId, port: 'model' }, { node: id, port: 'model' });
  // the same camera and picture size as the object
  for (const e of g.edges) if (e.to.node === objId && (e.to.port === 'camera' || e.to.port === 'size')) next = connect(next, registry, e.from, { node: id, port: e.to.port });
  return { graph: next, jellyId: id, created: true, shown: port === 'image' || !g.edges.some((e) => e.from.node === objId) };
}
