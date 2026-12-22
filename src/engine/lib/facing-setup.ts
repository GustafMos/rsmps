/**
 * "Mask by facing direction": a one-step setup for any node with a picture output. It adds Depth from Image -> Normal Map (Height from:
 * Depth map) -> Facing Mask to the right of the node and wires them, so the mask shows the parts that face a direction (undersides, tops,
 * one side). Real wires only; the editor runs it as one undo step. "Make a normal map" does the middle step for a depth node.
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { AnyNodeDef, GraphDoc, NodeInstance } from '../types';

const SHIFT = 320;
export type Facing = 'down' | 'up' | 'left' | 'right';
export const FACING_CHOICES: { value: Facing; label: string }[] = [
  { value: 'down', label: 'Down' },
  { value: 'up', label: 'Up' },
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
];
const SKIP = new Set(['normal-map', 'facing-mask', 'depth-estimate', 'depth-ai', 'depth-live']);
const DEPTH = new Set(['depth-estimate', 'depth-ai', 'depth-live']);

/** The output that carries this node's picture (null when it has none). */
export function imageOutOf(def: AnyNodeDef | undefined): string | null {
  const outs = Object.entries(def?.outputs ?? {}) as [string, { type: string }][];
  return outs.find(([k, o]) => k === 'image' && o.type === 'image')?.[0] ?? outs.find(([, o]) => o.type === 'image')?.[0] ?? null;
}

const has = (registry: Registry, t: string) => !!registry.get(t);

/** Only picture sources (Media In, Camera, URL, Screen…): offering it on every effect would put a "Do more" tab on every node. */
export const canMaskByFacing = (node: NodeInstance, registry: Registry): boolean =>
  !SKIP.has(node.type) && registry.get(node.type)?.category === 'input' && !!imageOutOf(registry.get(node.type)) && has(registry, 'depth-estimate') && has(registry, 'normal-map') && has(registry, 'facing-mask');

export const canMakeNormalMap = (node: NodeInstance, registry: Registry): boolean => DEPTH.has(node.type) && has(registry, 'normal-map');

export function maskByFacing(g: GraphDoc, registry: Registry, id: string, facing: Facing): { graph: GraphDoc; maskId: string } {
  const node = g.nodes.find((n) => n.id === id);
  const out = node && imageOutOf(registry.get(node.type));
  if (!node || !out || !canMaskByFacing(node, registry)) throw new Error('Select a node with a picture output to mask by facing direction.');
  const depth = addNode(g, registry, 'depth-estimate', { x: node.x + SHIFT, y: node.y });
  const normals = addNode(depth.graph, registry, 'normal-map', { x: node.x + 2 * SHIFT, y: node.y }, { source: 'depth' });
  const mask = addNode(normals.graph, registry, 'facing-mask', { x: node.x + 3 * SHIFT, y: node.y }, { facing });
  let next = mask.graph;
  next = connect(next, registry, { node: id, port: out }, { node: depth.node.id, port: 'image' });
  next = connect(next, registry, { node: depth.node.id, port: 'depth' }, { node: normals.node.id, port: 'image' });
  next = connect(next, registry, { node: normals.node.id, port: 'image' }, { node: mask.node.id, port: 'normals' });
  return { graph: next, maskId: mask.node.id };
}

/** The Normal Map already fed by this depth node, or null. */
export function normalMapOf(g: GraphDoc, id: string): string | null {
  const e = g.edges.find((x) => x.from.node === id && x.to.port === 'image' && g.nodes.find((n) => n.id === x.to.node)?.type === 'normal-map');
  return e ? e.to.node : null;
}

export function makeNormalMap(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; normalId: string; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canMakeNormalMap(node, registry)) throw new Error('Select a Depth from Image, AI Depth or Live Depth node to make a normal map.');
  const already = normalMapOf(g, id);
  if (already) return { graph: g, normalId: already, created: false };
  const nm = addNode(g, registry, 'normal-map', { x: node.x + SHIFT, y: node.y }, { source: 'depth' });
  return { graph: connect(nm.graph, registry, { node: id, port: 'depth' }, { node: nm.node.id, port: 'image' }), normalId: nm.node.id, created: true };
}
