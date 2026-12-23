/** Which parts "save as 3D" takes from a project, and what they are called. Shared by the app and the command line. */
import type { Registry } from '../define';
import { defaultParams } from '../engine';
import { defOf, flattenGraph, groupData, GROUP_TYPE, nodeAtPath, PATH_SEP } from '../group';
import { modelMotion, partKeys, type ModelMotion, type MotionOptions } from './model-motion';
import { mul4 } from './path-copies';
import { IDENTITY4, invert4, scaling } from './place-parts';
import type { GraphDoc, ImageValue, ModelPart, NodeInstance, ParamDef, Value } from '../types';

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

/** A name from an id a person or an assistant wrote ("left_door" gives "Left door"); null for one the app made (`uid` in engine/graph.ts). */
function nameFromId(id: string): string | null {
  if (/_(?=[a-z]*\d)[a-z0-9]{10,}$/.test(id) || !/[a-z]{2}/i.test(id)) return null;
  const words = id.replace(/[_-]+/g, ' ').trim();
  return words[0].toUpperCase() + words.slice(1);
}

/**
 * A part without a name (or with a stand-in one) takes its node's label, else the node's id where someone wrote it, else the node's title.
 * Copies keep their number ("Wheels 2"). New part objects; the others are the same ones.
 */
export function namedParts(graph: GraphDoc, registry: Pick<Registry, 'get'>, parts: readonly ModelPart[]): ModelPart[] {
  return parts.map((q) => {
    if (!q.from) return q;
    const node = nodeAtPath(graph, q.from);
    // 3D Array numbers the copies of a part after the part's own name
    const [, own, copy] = /^(.*?)((?: \d+)*)$/s.exec(q.name?.trim() ?? '')!;
    if (own && !standIn(node, own)) return q;
    const name = node?.label?.trim() || (node && (nameFromId(node.id) ?? defOf(registry as Registry, node)?.title));
    return name ? { ...q, name: name + copy } : q;
  });
}

/** The id path of the node that made a part, without Repeat passes (`~2`), which are not nodes. */
const nodeOf = (from: string): string => from.split(PATH_SEP).filter((p) => !p.startsWith('~')).join(PATH_SEP);

/** A saved file's name for the Material made by the node `from`: the node's own, or the group's when the group is what gives the Material (a preset). */
export function materialNamer(graph: GraphDoc, registry: Pick<Registry, 'get'>): (from: string) => string | undefined {
  return (from) => {
    const path = nodeOf(from).split(PATH_SEP);
    let node = nodeAtPath(graph, path.join(PATH_SEP));
    while (node && path.length > 1) {
      path.pop();
      const group = nodeAtPath(graph, path.join(PATH_SEP));
      if (!group || !groupData(group).outputs.some((o) => o.type === 'material')) break;
      node = group;
    }
    if (!node) return undefined;
    // (a preset's title says more than its id, which can carry a number)
    const byId = node.type === GROUP_TYPE ? null : nameFromId(node.id);
    return node.label?.trim() || byId || defOf(registry as Registry, node)?.title?.trim() || undefined;
  };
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

type Evaluated = Awaited<ReturnType<ModelEvaluate>>;

/** `evaluate`, asked once for each port: for one save, at one time. Ask for the parts first (their pictures are kept), then the size. */
export function remembered(evaluate: ModelEvaluate): ModelEvaluate {
  const known = new Map<string, Evaluated>();
  return async (node, port) => {
    const key = `${node}|${port}`;
    let res = known.get(key);
    if (!res) known.set(key, (res = await evaluate(node, port)));
    return res;
  };
}

/** The parts in one evaluation; throws the node's own message when it failed. */
function partsIn(graph: GraphDoc, res: Evaluated): ModelPart[] {
  const value = res.value;
  if (value && typeof value === 'object' && !Array.isArray(value) && (value as { kind?: string }).kind === 'model') return (value as { kind: 'model'; parts: ModelPart[] }).parts;
  if (res.errors.size) {
    const [id, message] = [...res.errors][0];
    throw new Error(`${nodeAtPath(graph, id)?.label ?? id}: ${message}`);
  }
  return [];
}

/** The outputs whose parts "save the node at `nodeId`" takes: for a 3D Scene what is wired into its 3D Models, else its model outputs. */
function modelSources(graph: GraphDoc, registry: Pick<Registry, 'get'>, nodeId: string): { node: string; port: string }[] {
  const node = nodeAtPath(graph, nodeId);
  if (!node) throw new Error(`There is no node "${nodeId}".`);
  if (node.type === SCENE_TYPE) {
    const sources = flattenGraph(graph).graph.edges.filter((e) => e.to.node === nodeId && e.to.port === 'models').map((e) => e.from);
    if (!sources.length) throw new Error('Nothing is wired into this 3D Scene.');
    return sources;
  }
  const sources = modelPorts(graph, registry, nodeId).map((port) => ({ node: nodeId, port }));
  if (!sources.length) throw new Error(`"${node.label ?? nodeId}" has no 3D Model output.`);
  return sources;
}

/**
 * The parts of the node at `nodeId` (`group/node` inside groups), named: its `model` output, or for a 3D Scene everything wired into its
 * 3D Models, in order. `keep` is called with each value's parts as it arrives, before the next one is worked out.
 */
export async function modelPartsOf(evaluate: ModelEvaluate, graph: GraphDoc, registry: Pick<Registry, 'get'>, nodeId: string, keep?: (parts: ModelPart[]) => void): Promise<ModelPart[]> {
  const parts: ModelPart[] = [];
  for (const s of modelSources(graph, registry, nodeId)) {
    const found = partsIn(graph, await evaluate(s.node, s.port));
    keep?.(found);
    parts.push(...found);
  }
  return namedParts(graph, registry, parts);
}

/**
 * The parts of the node at `nodeId` over the project's time, for a file that moves (lib/model-motion.ts). `evaluateAt` = evaluation at a
 * time; `first` = the parts at 0 seconds. `keep` is given parts that come later, as they arrive (like `modelPartsOf`'s).
 */
export function movingPartsOf(
  evaluateAt: (seconds: number) => ModelEvaluate,
  graph: GraphDoc,
  registry: Pick<Registry, 'get'>,
  nodeId: string,
  first: ModelPart[],
  opts: MotionOptions & { keep?: (parts: ModelPart[]) => void } = {},
): Promise<{ motion: ModelMotion | null; parts: ModelPart[]; notes: string[] }> {
  const known = new Set(partKeys(first));
  return modelMotion(
    async (seconds) => {
      const parts = await modelPartsOf(remembered(evaluateAt(seconds)), graph, registry, nodeId);
      const keys = partKeys(parts);
      const late = parts.filter((_, i) => !known.has(keys[i]));
      for (const k of keys) known.add(k);
      if (late.length) opts.keep?.(late);
      return parts;
    },
    first,
    graph.project,
    opts,
  );
}

/** The model wires round the node at `nodeId`. `walk` = every node met from it (a group's insides, a 3D Scene's sources), nearest first. */
function modelWalk(graph: GraphDoc, registry: Pick<Registry, 'get'>, nodeId: string) {
  const flat = flattenGraph(graph).graph;
  const byId = new Map(flat.nodes.map((n) => [n.id, n]));
  const wires = flat.edges.filter((e) => modelPorts(graph, registry, e.from.node).includes(e.from.port));
  const isScene = nodeAtPath(graph, nodeId)?.type === SCENE_TYPE;
  const start = isScene ? modelSources(graph, registry, nodeId).map((s) => s.node) : flat.nodes.filter((n) => n.id === nodeId || n.id.startsWith(nodeId + PATH_SEP)).map((n) => n.id);
  /** `up` = against the wires, else along them. */
  const walk = (up: boolean): string[] => {
    const seen = new Set(start);
    const queue = [...seen];
    for (let i = 0; i < queue.length; i++) {
      for (const e of wires) {
        const [here, next] = up ? [e.to.node, e.from.node] : [e.from.node, e.to.node];
        if (here === queue[i] && !seen.has(next)) queue.push((seen.add(next), next));
      }
    }
    return queue;
  };
  return { flat, byId, isScene, walk };
}

/** True when this node reads a model file: a file setting that shows and holds one. A bypassed node reads none. */
function loadsFile(registry: Pick<Registry, 'get'>, node: NodeInstance | undefined): boolean {
  const def = node && !node.bypass ? defOf(registry as Registry, node) : null;
  if (!node || !def) return false;
  const values: Record<string, unknown> = { ...defaultParams(def), ...node.params };
  return Object.entries(def.params as Record<string, ParamDef>).some(([key, p]) => p.type === 'assets' && p.accept === 'model' && (p.visibleIf?.(values) ?? true) && !!(values[key] as string[] | undefined)?.length);
}

/**
 * The flat ids of the nodes that load a model file into what "save the node at `nodeId`" takes: itself (a group's insides) and everything
 * upstream along the model wires. Reads only the document.
 */
export function loadedFileNodes(graph: GraphDoc, registry: Pick<Registry, 'get'>, nodeId: string): string[] {
  // (nothing wired into a 3D Scene)
  if (nodeAtPath(graph, nodeId)?.type === SCENE_TYPE && !flattenGraph(graph).graph.edges.some((e) => e.to.node === nodeId && e.to.port === 'models')) return [];
  const { byId, walk } = modelWalk(graph, registry, nodeId);
  return walk(true).filter((id) => loadsFile(registry, byId.get(id)));
}

/** What to say about each 3D Character among the parts' makers that has no file of its own. */
export function builtInFigureNotes(graph: GraphDoc, parts: readonly ModelPart[]): string[] {
  const byId = new Map(flattenGraph(graph).graph.nodes.map((n) => [n.id, n]));
  const notes: string[] = [];
  for (const id of new Set(parts.flatMap((q) => (q.from ? [nodeOf(q.from)] : [])))) {
    const node = byId.get(id);
    if (node?.type !== 'character-3d' || (node.params.character as string[] | undefined)?.length) continue;
    notes.push(`"${nodeAtPath(graph, id)?.label ?? id}" has no character file: the built-in figure was saved.`);
  }
  return notes;
}

export interface ModelSize {
  /** From the scene's numbers to the file's (engine space, column-major), for `partsToGlb`'s `root`. */
  root: number[];
  /** False = no Group 3D says how many metres a unit is: the file is in scene units. */
  metres: boolean;
  notes: string[];
}

/**
 * The real size of what "save the node at `nodeId`" writes, from a Group 3D with "Unit in metres" set. Parts that pass through such a group
 * are taken back out of its transform (measured on a part before and after it), so the file has the numbers that went INTO the group, in
 * metres. A node upstream of one is not in it yet: its numbers are only scaled.
 */
export async function modelSizeOf(evaluate: ModelEvaluate, graph: GraphDoc, registry: Pick<Registry, 'get'>, nodeId: string): Promise<ModelSize> {
  const { flat, byId, isScene, walk } = modelWalk(graph, registry, nodeId);
  const unitOf = (id: string): number => {
    const n = byId.get(id);
    return n?.type === 'group-3d' && !n.bypass && Number(n.params.unitMetres) > 0 ? Number(n.params.unitMetres) : 0;
  };
  /** The unit groups met along the model wires, nearest first. */
  const units = (up: boolean): string[] => walk(up).filter((id) => unitOf(id));
  const through = units(true);
  const found = through.length || isScene ? through : units(false);
  if (!found.length) return { root: [...IDENTITY4], metres: false, notes: [] };
  const id = found[0];
  const unit = unitOf(id);
  const notes = found.length > 1 ? [`Several Group 3D nodes have "Unit in metres" set; the size follows "${nodeAtPath(graph, id)?.label ?? id}".`] : [];
  let root = scaling(unit);
  if (through.length) {
    // the group's own matrix, whatever made it (move, spin, motion, water): its first part before and after
    const after = partsIn(graph, await evaluate(id, 'model'));
    // (the group's parts are its inputs' in order; the inputs are asked one by one only until one part can be measured)
    let at = 0;
    search: for (const e of flat.edges) {
      if (e.to.node !== id || e.to.port !== 'models') continue;
      for (const before of partsIn(graph, await evaluate(e.from.node, e.from.port))) {
        const moved = after[at++];
        const back = moved && !before.volume && !before.liquid ? invert4(moved.matrix) : null;
        if (!back) continue;
        // unit x (group matrix)^-1, and (group matrix)^-1 = before x after^-1
        root = mul4(root, mul4(before.matrix, back)).map((v) => (Math.abs(v) < 1e-9 ? 0 : v));
        break search;
      }
    }
  }
  return { root, metres: true, notes };
}

/**
 * The size and origin of the one loaded file among `parts`, for "keep the file's own size": the root undoes where that model stands, so the
 * file has its numbers and everything else keeps its place beside it. Move, Turn, Size and groups on the way drop out on purpose.
 */
export async function ownSizeOf(evaluate: ModelEvaluate, graph: GraphDoc, registry: Pick<Registry, 'get'>, nodeId: string, parts: readonly ModelPart[]): Promise<ModelSize> {
  const byId = new Map(flattenGraph(graph).graph.nodes.map((n) => [n.id, n]));
  const nameOf = (id: string) => nodeAtPath(graph, id)?.label ?? id;
  const loaders = [...new Set(parts.flatMap((q) => (q.from ? [nodeOf(q.from)] : [])))].filter((id) => loadsFile(registry, byId.get(id)));
  if (!loaders.length) throw new Error("Keeping the file's own size needs a loaded model, and there is none here.");
  if (loaders.length > 1) throw new Error(`Several loaded models are saved here (${loaders.map((id) => `"${nameOf(id)}"`).join(', ')}), each with its own size. Save one of them on its own.`);
  const [id] = loaders;
  let matrix = parts.find((q) => q.from && nodeOf(q.from) === id)!.matrix;
  // exactly the identity: a node on the way may have put the placement into the mesh (3D Mesh Warp, Jelly), so ask the loading node itself
  if (matrix.every((v, i) => v === IDENTITY4[i])) matrix = partsIn(graph, await evaluate(id, modelPorts(graph, registry, id)[0]))[0]?.matrix ?? matrix;
  const back = invert4(matrix);
  if (!back) throw new Error(`"${nameOf(id)}" is squashed flat here, so its file's own size cannot be worked out.`);
  // stretched, then turned: undoing that gives a slanted placement, which a .glb node cannot hold
  const col = (c: number) => back.slice(c * 4, c * 4 + 3);
  const slant = (a: number[], b: number[]) => Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) > 1e-4 * Math.hypot(...a) * Math.hypot(...b);
  if (slant(col(0), col(1)) || slant(col(0), col(2)) || slant(col(1), col(2))) throw new Error(`"${nameOf(id)}" is stretched and turned, so its file's own size cannot be kept. Give it the same scale in X, Y and Z.`);
  return { root: back.map((v) => (Math.abs(v) < 1e-9 ? 0 : v)), metres: true, notes: [] };
}
