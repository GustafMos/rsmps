/**
 * The one-step setups of Paint Out, with REAL wires: "Paint out this area" (on a mask) and "Paint a person out" (on a Planar Track).
 * Pure functions on one graph level (the editor runs each as one undo step).
 */
import type { Registry } from '../define';
import { addNode, connect, connectError } from '../graph';
import { shiftDownstream, SHIFT } from './boolean-setup';
import { trackFootage } from './planar-setup';
import type { GraphDoc, NodeInstance } from '../types';

const ROW = 260;
type Source = { node: string; port: string };

const MASKS = new Set(['shape-mask', 'paint-mask', 'ai-mask', 'person-mask']);
/** The input a drawn mask takes its size from. */
const SIZE_INPUT: Record<string, string> = { 'shape-mask': 'reference', 'paint-mask': 'image' };

export const canPaintOutArea = (registry: Registry, node: NodeInstance | undefined): boolean => !!node && MASKS.has(node.type) && !!registry.get('paint-out');

export function canPaintPersonOut(registry: Registry, g: GraphDoc, node: NodeInstance | undefined): boolean {
  return node?.type === 'planar-track' && ['person-mask', 'paint-out'].every((t) => !!registry.get(t)) && !!trackFootage(g, node.id);
}

/** What `footage` (or one of `also`) fed the Outputs now comes from Paint Out, and the Outputs make room for it. */
function toOutputs(g: GraphDoc, registry: Registry, from: readonly Source[], paintId: string): GraphDoc {
  const outputs = new Set(g.nodes.filter((n) => n.type === 'image-out').map((n) => n.id));
  const fed = g.edges.filter((e) => outputs.has(e.to.node) && from.some((s) => s.node === e.from.node && s.port === e.from.port));
  let next = g;
  for (const e of fed) next = connect(next, registry, { node: paintId, port: 'image' }, e.to);
  const at = next.nodes.find((n) => n.id === paintId)!.x + SHIFT;
  return { ...next, nodes: next.nodes.map((n) => (fed.some((e) => e.to.node === n.id) && n.x < at ? { ...n, x: at } : n)) };
}

/** A Paint Out on the video with this mask as the area to remove. */
export function paintOutArea(g: GraphDoc, registry: Registry, maskId: string, footage: Source): { graph: GraphDoc; paintId: string } {
  const mask = g.nodes.find((n) => n.id === maskId);
  if (!mask || !canPaintOutArea(registry, mask)) throw new Error('Select a mask first.');
  let next = shiftDownstream(g, maskId, new Set([footage.node]));
  const paint = addNode(next, registry, 'paint-out', { x: mask.x + SHIFT, y: mask.y });
  next = paint.graph;
  const id = paint.node.id;
  const sized = SIZE_INPUT[mask.type];
  // not when the video itself is made from this mask: that would be a loop
  if (sized && !next.edges.some((e) => e.to.node === maskId && e.to.port === sized) && !connectError(next, registry, footage, { node: maskId, port: sized })) next = connect(next, registry, footage, { node: maskId, port: sized });
  next = connect(next, registry, footage, { node: id, port: 'image' });
  next = connect(next, registry, { node: maskId, port: 'mask' }, { node: id, port: 'mask' });
  return { graph: toOutputs(next, registry, [footage], id), paintId: id };
}

/** A Person Mask on the tracked video and a Paint Out that looks behind the person through the tracked surface. */
export function paintPersonOut(g: GraphDoc, registry: Registry, trackId: string): { graph: GraphDoc; maskId: string; paintId: string } {
  const track = g.nodes.find((n) => n.id === trackId);
  const footage = track && trackFootage(g, trackId);
  if (!track || !footage || !canPaintPersonOut(registry, g, track)) throw new Error('Wire a video into Planar Track first.');
  let next: GraphDoc = g;
  const mask = addNode(next, registry, 'person-mask', { x: track.x, y: track.y + ROW });
  next = mask.graph;
  const paint = addNode(next, registry, 'paint-out', { x: track.x + SHIFT, y: track.y });
  next = paint.graph;
  next = connect(next, registry, footage, { node: mask.node.id, port: 'image' });
  next = connect(next, registry, footage, { node: paint.node.id, port: 'image' });
  next = connect(next, registry, { node: mask.node.id, port: 'mask' }, { node: paint.node.id, port: 'mask' });
  next = connect(next, registry, { node: trackId, port: 'plane' }, { node: paint.node.id, port: 'plane' });
  return { graph: toOutputs(next, registry, [footage, { node: trackId, port: 'image' }], paint.node.id), maskId: mask.node.id, paintId: paint.node.id };
}
