/** Which parts "save as 3D" takes from a project, and what they are called. Shared by the app and the command line. */
import type { Registry } from '../define';
import { defOf, flattenGraph, groupData, GROUP_TYPE, nodeAtPath } from '../group';
import type { GraphDoc, ImageValue, ModelPart, NodeInstance, Value } from '../types';

/** One node's value on a port, as `Engine.evaluate` gives it (the caller sets time and quality). `node` is an id path. */
export type ModelEvaluate = (node: string, port: string) => Promise<{ value: Value | null; errors: ReadonlyMap<string, string> }>;

/** The node types that draw other nodes' models together. */
export const SCENE_TYPE = 'scene-3d';

/** The output ports of the node at `id` that carry a 3D model. */
export function modelPorts(graph: GraphDoc, registry: Pick<Registry, 'get'>, id: string): string[] {
  const node = nodeAtPath(graph, id);
  if (!node) return [];
  if (node.type === GROUP_TYPE) return groupData(node).outputs.filter((o) => o.type === 'model').map((o) => o.id);
  const outputs = defOf(registry as Registry, node)?.outputs ?? {};
  return Object.keys(outputs).filter((k) => outputs[k].type === 'model');
}

/** Names a node gives a part by itself, which say less than what the user called the node. */
function standIn(node: NodeInstance | null, name: string): boolean {
  if (node?.type === 'modeler-3d') return name === 'Model' && !String(node.params.partName ?? '').trim();
  // a 3D Object's shape ("Cube"): only a node the user named says more
  return node?.type === 'object-3d' && !!node.label?.trim() && node.params.shape !== 'custom' && name.toLowerCase() === String(node.params.shape ?? '').toLowerCase();
}

/** A part without a name (or with a stand-in one) takes its node's label, else the node's title. New part objects; the others are the same ones. */
export function namedParts(graph: GraphDoc, registry: Pick<Registry, 'get'>, parts: readonly ModelPart[]): ModelPart[] {
  return parts.map((q) => {
    if (!q.from) return q;
    const node = nodeAtPath(graph, q.from);
    if (q.name?.trim() && !standIn(node, q.name)) return q;
    const name = node?.label?.trim() || (node ? defOf(registry as Registry, node)?.title : undefined);
    return name ? { ...q, name } : q;
  });
}

/** Every picture the parts carry: they must stay alive until the file is written. */
export function partImages(parts: readonly ModelPart[]): ImageValue[] {
  const out = new Set<ImageValue>();
  for (const q of parts) {
    for (const m of Object.values(q.material?.maps ?? {})) if (m) out.add(m);
    for (const m of q.mesh.materials) if (m.texture?.image) out.add(m.texture.image);
  }
  return [...out];
}

/**
 * The parts of the node at `nodeId` (`group/node` inside groups), named: its `model` output, or for a 3D Scene everything wired into its
 * 3D Models, in order. `keep` is called with each value's parts as it arrives, before the next one is worked out.
 */
export async function modelPartsOf(evaluate: ModelEvaluate, graph: GraphDoc, registry: Pick<Registry, 'get'>, nodeId: string, keep?: (parts: ModelPart[]) => void): Promise<ModelPart[]> {
  const node = nodeAtPath(graph, nodeId);
  if (!node) throw new Error(`There is no node "${nodeId}".`);
  let sources: { node: string; port: string }[];
  if (node.type === SCENE_TYPE) {
    sources = flattenGraph(graph).graph.edges.filter((e) => e.to.node === nodeId && e.to.port === 'models').map((e) => e.from);
    if (!sources.length) throw new Error('Nothing is wired into this 3D Scene.');
  } else {
    sources = modelPorts(graph, registry, nodeId).map((port) => ({ node: nodeId, port }));
    if (!sources.length) throw new Error(`"${node.label ?? nodeId}" has no 3D Model output.`);
  }
  const parts: ModelPart[] = [];
  for (const s of sources) {
    const res = await evaluate(s.node, s.port);
    const value = res.value;
    if (value && typeof value === 'object' && !Array.isArray(value) && (value as { kind?: string }).kind === 'model') {
      const found = (value as { kind: 'model'; parts: ModelPart[] }).parts;
      keep?.(found);
      parts.push(...found);
    } else if (res.errors.size) {
      const [id, message] = [...res.errors][0];
      throw new Error(`${nodeAtPath(graph, id)?.label ?? id}: ${message}`);
    }
  }
  return namedParts(graph, registry, parts);
}
