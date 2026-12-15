/**
 * "Cut with another shape": one-step setups that make the second shape and the node that combines the two, with REAL wires. A Shape gets a
 * second Shape and a Combine Shapes node; a 3D Object gets a second 3D Object and a 3D Boolean. Whatever the first node fed is moved over
 * to the new node, so the picture downstream is the cut one. Pure functions on one graph level (the editor runs each as one undo step).
 */
import type { Registry } from '../define';
import { defOf } from '../group';
import { addNode, connect, setParam } from '../graph';
import { clipMap, type ClipParams } from './media-time';
import type { Edge, GraphDoc, NodeInstance } from '../types';

export const SHIFT = 300;
const ROW = 260;

/** Can this node be cut with another shape? Shapes and 3D Objects that are primitives (imported models can't be cut yet). */
export function canCutWithShape(node: NodeInstance | undefined): boolean {
  if (!node) return false;
  if (node.type === 'shape') return true;
  return node.type === 'object-3d' && node.params.shape !== 'custom';
}

/** Ids of the nodes that take what `id` makes, directly or further down. */
export function downstreamOf(g: GraphDoc, id: string): Set<string> {
  const seen = new Set<string>();
  const todo = [id];
  while (todo.length) {
    const cur = todo.pop()!;
    for (const e of g.edges) if (e.from.node === cur && !seen.has(e.to.node)) (seen.add(e.to.node), todo.push(e.to.node));
  }
  seen.delete(id);
  return seen;
}

/** Move every wire that left `fromNode`'s `fromPort` so it leaves `toNode`'s `toPort` instead (same target sockets). */
export function moveOutgoing(g: GraphDoc, fromNode: string, fromPort: string, toNode: string, toPort: string, skip: ReadonlySet<string>): GraphDoc {
  return {
    ...g,
    edges: g.edges.map((e): Edge => (e.from.node === fromNode && e.from.port === fromPort && !skip.has(e.to.node) ? { ...e, from: { node: toNode, port: toPort } } : e)),
  };
}

export function shiftDownstream(g: GraphDoc, id: string, keep: ReadonlySet<string>, by = SHIFT): GraphDoc {
  const down = downstreamOf(g, id);
  return { ...g, nodes: g.nodes.map((n) => (down.has(n.id) && !keep.has(n.id) ? { ...n, x: n.x + by } : n)) };
}

export function cutShape2d(g: GraphDoc, registry: Registry, shapeId: string): { graph: GraphDoc; secondId: string; combineId: string } {
  const first = g.nodes.find((n) => n.id === shapeId);
  if (!first || first.type !== 'shape') throw new Error('Select a Shape to cut.');
  let next = shiftDownstream(g, shapeId, new Set());
  const second = addNode(next, registry, 'shape', { x: first.x, y: first.y + ROW }, { kind: 'ellipse', x: 0.68, y: 0.38, width: 0.32, height: 0.32, fill: [0.3, 0.6, 0.95, 1] });
  next = second.graph;
  const comb = addNode(next, registry, 'combine-shapes', { x: first.x + SHIFT, y: first.y }, { op: 'cut' });
  next = comb.graph;
  // the picture size comes from the first Shape's own "Size from", if it has one
  const sizeWire = next.edges.find((e) => e.to.node === shapeId && e.to.port === 'size');
  next = moveOutgoing(next, shapeId, 'image', comb.node.id, 'image', new Set([comb.node.id]));
  next = connect(next, registry, { node: shapeId, port: 'image' }, { node: comb.node.id, port: 'a' });
  next = connect(next, registry, { node: second.node.id, port: 'image' }, { node: comb.node.id, port: 'b' });
  if (sizeWire) next = connect(next, registry, sizeWire.from, { node: second.node.id, port: 'size' });
  return { graph: next, secondId: second.node.id, combineId: comb.node.id };
}

/** Settings of a 3D Object that the 3D Boolean has under the same name: the Boolean draws the result, so it must look the same. */
const LOOK_KEYS = ['x', 'y', 'scale', 'cameraType', 'fov', 'lightAzimuth', 'lightElevation', 'ambient', 'specular', 'gloss', 'cel', 'celSteps', 'lightFromCamera', 'groundShadow'];

export function cutObject3d(g: GraphDoc, registry: Registry, objId: string): { graph: GraphDoc; secondId: string; combineId: string } {
  const first = g.nodes.find((n) => n.id === objId);
  if (!first || first.type !== 'object-3d') throw new Error('Select a 3D Object to cut.');
  if (first.params.shape === 'custom') throw new Error("Imported models can't be cut yet.");
  const num = (v: unknown, d: number) => (typeof v === 'number' ? v : d);
  const s = Math.max(0.01, num(first.params.objectScale, 1));
  // a sphere at the top-right-front corner (toward the camera is negative Z) so the bite shows from the default view
  const pos = {
    posX: num(first.params.posX, 0) + 0.6 * s,
    posY: num(first.params.posY, 0) + 0.5 * s,
    posZ: num(first.params.posZ, 0) - 0.6 * s,
    objectScale: 0.6 * s,
  };
  let next = shiftDownstream(g, objId, new Set());
  const second = addNode(next, registry, 'object-3d', { x: first.x, y: first.y + ROW }, { shape: 'sphere', baseColor: [0.95, 0.55, 0.3, 1], rotX: 0, rotY: 0, ...pos });
  next = second.graph;
  const comb = addNode(next, registry, 'boolean-3d', { x: first.x + SHIFT, y: first.y }, { op: 'cut' });
  next = comb.graph;
  const bool = defOf(registry, comb.node);
  for (const k of LOOK_KEYS) if (bool?.params && k in bool.params && k in first.params) next = setParam(next, comb.node.id, k, first.params[k]);
  const id = comb.node.id;
  // what the object fed (picture and depth) now comes from the Boolean
  next = moveOutgoing(next, objId, 'image', id, 'image', new Set([id]));
  next = moveOutgoing(next, objId, 'depth', id, 'depth', new Set([id]));
  next = connect(next, registry, { node: objId, port: 'solid' }, { node: id, port: 'a' });
  next = connect(next, registry, { node: second.node.id, port: 'solid' }, { node: id, port: 'b' });
  // the Boolean draws the result, so it takes the object's camera, material and size by real wires
  for (const port of ['camera', 'material', 'size']) {
    const w = g.edges.find((e) => e.to.node === objId && e.to.port === port);
    if (w) next = connect(next, registry, w.from, { node: id, port });
  }
  return { graph: next, secondId: second.node.id, combineId: id };
}

/** The editor's "Cut with another shape": dispatches on the node type. */
export function cutWithShape(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; secondId: string; combineId: string; kind: '2d' | '3d' } {
  const n = g.nodes.find((x) => x.id === id);
  if (n?.type === 'shape') return { ...cutShape2d(g, registry, id), kind: '2d' };
  if (n?.type === 'object-3d') return { ...cutObject3d(g, registry, id), kind: '3d' };
  throw new Error('Select a Shape or a 3D Object to cut.');
}

/** Can this node's Solid be moved as one piece? A 3D Boolean (its cut / joined result). */
export const canMoveResult = (node: NodeInstance | undefined): boolean => node?.type === 'boolean-3d';

/**
 * "Move / spin the result as one": a Transform 3D takes the 3D Boolean's Solid by a real wire, and whatever the Solid fed before now
 * comes from the Transform 3D. It gets the Boolean's camera, material and size by real wires, so the picture looks the same.
 */
export function moveResult3d(g: GraphDoc, registry: Registry, boolId: string): { graph: GraphDoc; transformId: string } {
  const first = g.nodes.find((n) => n.id === boolId);
  if (!first || !canMoveResult(first)) throw new Error('Select a 3D Boolean first.');
  let next = shiftDownstream(g, boolId, new Set());
  const t = addNode(next, registry, 'transform-3d', { x: first.x + SHIFT, y: first.y }, {});
  next = t.graph;
  const id = t.node.id;
  next = moveOutgoing(next, boolId, 'sdf', id, 'solid', new Set([id]));
  next = connect(next, registry, { node: boolId, port: 'sdf' }, { node: id, port: 'solid' });
  for (const port of ['camera', 'material', 'size']) {
    const w = g.edges.find((e) => e.to.node === boolId && e.to.port === port);
    if (w) next = connect(next, registry, w.from, { node: id, port });
  }
  return { graph: next, transformId: id };
}

/** Can this node be given a loop of its own? It makes a picture, and is not a Repeat itself. */
export function canGiveOwnLoop(registry: Registry, node: NodeInstance | undefined): boolean {
  if (!node || node.type === 'repeat' || node.type === 'loop-sync' || !registry.get('repeat')) return false;
  const def = defOf(registry, node);
  return def?.outputs?.image?.type === 'image';
}

/**
 * "Give it its own loop": a Repeat takes the node's picture by a real wire, and whatever the picture fed before now comes from the Repeat.
 */
export function giveOwnLoop(g: GraphDoc, registry: Registry, nodeId: string): { graph: GraphDoc; repeatId: string } {
  const first = g.nodes.find((n) => n.id === nodeId);
  if (!first || !canGiveOwnLoop(registry, first)) throw new Error('Select something that makes a picture first.');
  let next = shiftDownstream(g, nodeId, new Set());
  const r = addNode(next, registry, 'repeat', { x: first.x + SHIFT, y: first.y }, { length: Math.max(0.1, g.project.duration) });
  next = r.graph;
  const id = r.node.id;
  next = moveOutgoing(next, nodeId, 'image', id, 'image', new Set([id]));
  next = connect(next, registry, { node: nodeId, port: 'image' }, { node: id, port: 'image' });
  return { graph: next, repeatId: id };
}

/** How long a Media In's video plays on its own, seconds: the part between In and Out, at its frame rate. Null for a still, nothing chosen or an unknown length. */
export function mediaClipSeconds(node: NodeInstance | undefined, assetInfo: (id: string) => { kind: string; duration: number; fps: number } | null | undefined): number | null {
  if (node?.type !== 'media-in' || !Array.isArray(node.params.assets)) return null;
  const id = node.params.assets[0];
  const a = typeof id === 'string' ? assetInfo(id) : null;
  if (!a || a.kind !== 'video' || !(a.duration > 0)) return null;
  const m = clipMap({ duration: a.duration, fps: a.fps }, { trim: [0, 1], fps: 0, offset: 0, loopVideo: true, ...(node.params as object) } as ClipParams);
  const seconds = m.span / (m.rate > 0 ? m.rate : 1);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

/** Can "Fit to the loop" be offered? A Media In with a video chosen (a still picture has no length to fit). */
export function canFitToLoop(registry: Registry, node: NodeInstance | undefined, assetInfo: (id: string) => { kind: string; duration: number; fps: number } | null | undefined): boolean {
  return !!registry.get('loop-sync') && mediaClipSeconds(node, assetInfo) !== null;
}

/**
 * "Fit to the loop": a Loop Sync takes the video by a real wire, with Clip length filled in from the video's real length, and whatever the
 * picture fed before now comes from the Loop Sync.
 */
export function fitToLoop(
  g: GraphDoc,
  registry: Registry,
  nodeId: string,
  assetInfo: (id: string) => { kind: string; duration: number; fps: number } | null | undefined,
): { graph: GraphDoc; syncId: string } {
  const first = g.nodes.find((n) => n.id === nodeId);
  const clip = mediaClipSeconds(first, assetInfo);
  if (!first || clip === null || !registry.get('loop-sync')) throw new Error('Choose a video in Media In first.');
  let next = shiftDownstream(g, nodeId, new Set());
  const r = addNode(next, registry, 'loop-sync', { x: first.x + SHIFT, y: first.y }, { clip: Math.max(0.1, Math.round(clip * 1000) / 1000) });
  next = r.graph;
  const id = r.node.id;
  next = moveOutgoing(next, nodeId, 'image', id, 'image', new Set([id]));
  next = connect(next, registry, { node: nodeId, port: 'image' }, { node: id, port: 'image' });
  return { graph: next, syncId: id };
}
