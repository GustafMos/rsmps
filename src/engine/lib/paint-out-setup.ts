/**
 * The one-step setups of Paint Out, with REAL wires: "Paint out this area" (on a mask) and "Paint something out" (on a Planar Track).
 * Pure functions on one graph level (the editor runs each as one undo step).
 */
import type { Registry } from '../define';
import { addNode, connect, connectError } from '../graph';
import { shiftDownstream, SHIFT } from './boolean-setup';
import { trackFootage } from './planar-setup';
import { planeQuad } from './planar-plane';
import type { GraphDoc, NodeInstance } from '../types';

const ROW = 260;
type Source = { node: string; port: string };

const MASKS = new Set(['shape-mask', 'paint-mask', 'ai-mask', 'person-mask']);
/** The input a drawn mask takes its size from. */
const SIZE_INPUT: Record<string, string> = { 'shape-mask': 'reference', 'paint-mask': 'image' };

export const canPaintOutArea = (registry: Registry, node: NodeInstance | undefined): boolean => !!node && MASKS.has(node.type) && !!registry.get('paint-out');

export function canPaintSomethingOut(registry: Registry, g: GraphDoc, node: NodeInstance | undefined): boolean {
  return node?.type === 'planar-track' && ['shape-mask', 'match-move', 'paint-out'].every((t) => !!registry.get(t)) && !!trackFootage(g, node.id);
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

/** A Shape Mask that moves with the tracked surface (Match Move) and a Paint Out that follows the same surface. */
export function paintSomethingOut(g: GraphDoc, registry: Registry, trackId: string): { graph: GraphDoc; maskId: string; paintId: string } {
  const track = g.nodes.find((n) => n.id === trackId);
  const footage = track && trackFootage(g, trackId);
  if (!track || !footage || !canPaintSomethingOut(registry, g, track)) throw new Error('Wire a video into Planar Track first.');
  // the shape starts in the middle of the surface, a third of its size: it is on the right thing to begin with
  const quad = planeQuad(track.params.corners);
  const mean = (i: 0 | 1) => quad.reduce((s, p) => s + p[i], 0) / 4;
  const span = (i: 0 | 1) => Math.max(...quad.map((p) => p[i])) - Math.min(...quad.map((p) => p[i]));
  let next: GraphDoc = g;
  const shape = addNode(next, registry, 'shape-mask', { x: track.x, y: track.y + ROW }, { center: [mean(0), mean(1)], size: [span(0) / 3, span(1) / 3] });
  next = shape.graph;
  const match = addNode(next, registry, 'match-move', { x: track.x + SHIFT, y: track.y + ROW }, { mode: 'drawn' });
  next = match.graph;
  const paint = addNode(next, registry, 'paint-out', { x: track.x + 2 * SHIFT, y: track.y });
  next = paint.graph;
  next = connect(next, registry, footage, { node: shape.node.id, port: 'reference' });
  next = connect(next, registry, { node: shape.node.id, port: 'mask' }, { node: match.node.id, port: 'mask' });
  next = connect(next, registry, { node: trackId, port: 'plane' }, { node: match.node.id, port: 'plane' });
  next = connect(next, registry, footage, { node: match.node.id, port: 'reference' });
  next = connect(next, registry, footage, { node: paint.node.id, port: 'image' });
  next = connect(next, registry, { node: match.node.id, port: 'mask' }, { node: paint.node.id, port: 'mask' });
  next = connect(next, registry, { node: trackId, port: 'plane' }, { node: paint.node.id, port: 'plane' });
  return { graph: toOutputs(next, registry, [footage, { node: trackId, port: 'image' }], paint.node.id), maskId: shape.node.id, paintId: paint.node.id };
}
