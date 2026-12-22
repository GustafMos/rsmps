/**
 * The one-step setups of Planar Track and Match Move, with REAL wires: "Put a picture on it" (on a Planar Track), "Follow a surface" (on a
 * mask) and "Track a surface" (on a picture). Pure functions on one graph level (the editor runs each as one undo step).
 */
import type { Registry } from '../define';
import { defOf } from '../group';
import { addNode, connect } from '../graph';
import { moveOutgoing, shiftDownstream, SHIFT } from './boolean-setup';
import type { GraphDoc, NodeInstance } from '../types';

const ROW = 260;
type Source = { node: string; port: string };

/** The picture wired into the Planar Track, or null. */
export const trackFootage = (g: GraphDoc, trackId: string): Source | null => g.edges.find((e) => e.to.node === trackId && e.to.port === 'image')?.from ?? null;

export function canPutPictureOn(registry: Registry, g: GraphDoc, node: NodeInstance | undefined): boolean {
  return node?.type === 'planar-track' && ['test-pattern', 'match-move', 'merge'].every((t) => !!registry.get(t)) && !!trackFootage(g, node.id);
}

/** A Test Pattern pinned onto the surface by a Match Move and merged over the video; what the video fed the Outputs now comes from the Merge. */
export function putPictureOn(g: GraphDoc, registry: Registry, trackId: string): { graph: GraphDoc; mergeId: string; pictureId: string; matchId: string } {
  const track = g.nodes.find((n) => n.id === trackId);
  const footage = track && trackFootage(g, trackId);
  if (!track || !footage || !canPutPictureOn(registry, g, track)) throw new Error('Wire a video into Planar Track first.');
  const outputs = new Set(g.nodes.filter((n) => n.type === 'image-out').map((n) => n.id));
  const fed = g.edges.filter((e) => outputs.has(e.to.node) && ((e.from.node === footage.node && e.from.port === footage.port) || (e.from.node === trackId && e.from.port === 'image')));
  let next: GraphDoc = g;
  const pattern = addNode(next, registry, 'test-pattern', { x: track.x, y: track.y + ROW }, { pattern: 'bars' });
  next = pattern.graph;
  const match = addNode(next, registry, 'match-move', { x: track.x + SHIFT, y: track.y + ROW });
  next = match.graph;
  const merge = addNode(next, registry, 'merge', { x: track.x + 2 * SHIFT, y: track.y });
  next = merge.graph;
  next = connect(next, registry, { node: pattern.node.id, port: 'image' }, { node: match.node.id, port: 'image' });
  next = connect(next, registry, { node: trackId, port: 'plane' }, { node: match.node.id, port: 'plane' });
  next = connect(next, registry, footage, { node: match.node.id, port: 'reference' });
  next = connect(next, registry, footage, { node: merge.node.id, port: 'background' });
  next = connect(next, registry, { node: match.node.id, port: 'image' }, { node: merge.node.id, port: 'foreground' });
  for (const e of fed) next = connect(next, registry, { node: merge.node.id, port: 'image' }, e.to);
  const at = merge.node.x + SHIFT;
  next = { ...next, nodes: next.nodes.map((n) => (fed.some((e) => e.to.node === n.id) && n.x < at ? { ...n, x: at } : n)) };
  return { graph: next, mergeId: merge.node.id, pictureId: pattern.node.id, matchId: match.node.id };
}

const MASKS = new Set(['shape-mask', 'paint-mask']);

type IsVideo = (n: NodeInstance) => boolean;

/** The node is a video, or one is wired in somewhere before it. */
function hasVideo(g: GraphDoc, id: string, isVideo: IsVideo, seen = new Set<string>()): boolean {
  const n = g.nodes.find((x) => x.id === id);
  if (!n || seen.has(id)) return false;
  seen.add(id);
  return isVideo(n) || g.edges.some((e) => e.to.node === id && hasVideo(g, e.from.node, isVideo, seen));
}

/** "Track a surface" is offered on a picture with a video in it (a still has nothing to follow). */
export const offerTrackSurface = (registry: Registry, g: GraphDoc, node: NodeInstance | undefined, isVideo: IsVideo): boolean => canTrackSurface(registry, node) && hasVideo(g, node!.id, isVideo);

/** A node that gives a picture of its own: something a surface can be tracked on. */
export function canTrackSurface(registry: Registry, node: NodeInstance | undefined): boolean {
  if (!node || !registry.get('planar-track') || node.type === 'planar-track' || node.type === 'match-move') return false;
  const def = defOf(registry, node);
  return !!def && def.category !== 'output' && def.outputs?.image?.type === 'image';
}

/**
 * The video a mask should follow: the other selected picture, else what the mask takes its size from, else the picture under it where the mask
 * is used, else the only video in the graph. `isVideo` says whether a node is a video by itself.
 */
export function footageFor(g: GraphDoc, registry: Registry, maskId: string, selection: readonly string[], isVideo: IsVideo): Source | null {
  const byId = (id: string) => g.nodes.find((n) => n.id === id);
  const into = (id: string) => g.edges.filter((e) => e.to.node === id);
  for (const id of selection) if (id !== maskId && canTrackSurface(registry, byId(id))) return { node: id, port: 'image' };
  const own = into(maskId).find((e) => (e.to.port === 'reference' || e.to.port === 'image') && hasVideo(g, e.from.node, isVideo));
  if (own) return own.from;
  for (const use of g.edges.filter((e) => e.from.node === maskId)) {
    const under = into(use.to.node).find((e) => e.from.node !== maskId && (e.to.port === 'image' || e.to.port === 'background') && hasVideo(g, e.from.node, isVideo));
    if (under) return under.from;
  }
  const videos = g.nodes.filter((n) => isVideo(n) && canTrackSurface(registry, n));
  return videos.length === 1 ? { node: videos[0].id, port: 'image' } : null;
}

export const canFollowSurface = (registry: Registry, node: NodeInstance | undefined): boolean =>
  !!node && MASKS.has(node.type) && !!registry.get('planar-track') && !!registry.get('match-move');

/** A Planar Track on the video and a Match Move after the mask: what the mask fed now gets the mask that follows the surface. */
export function followSurface(g: GraphDoc, registry: Registry, maskId: string, footage: Source, refFrame: number): { graph: GraphDoc; trackId: string; matchId: string } {
  const mask = g.nodes.find((n) => n.id === maskId);
  if (!mask || !canFollowSurface(registry, mask)) throw new Error('Select a Shape Mask or a Paint Mask first.');
  let next = shiftDownstream(g, maskId, new Set([footage.node]));
  const track = addNode(next, registry, 'planar-track', { x: mask.x, y: mask.y + ROW }, { refFrame });
  next = track.graph;
  const match = addNode(next, registry, 'match-move', { x: mask.x + SHIFT, y: mask.y }, { mode: 'drawn' });
  next = match.graph;
  const id = match.node.id;
  next = moveOutgoing(next, maskId, 'mask', id, 'mask', new Set([id]));
  next = connect(next, registry, footage, { node: track.node.id, port: 'image' });
  next = connect(next, registry, { node: maskId, port: 'mask' }, { node: id, port: 'mask' });
  next = connect(next, registry, { node: track.node.id, port: 'plane' }, { node: id, port: 'plane' });
  next = connect(next, registry, footage, { node: id, port: 'reference' });
  return { graph: next, trackId: track.node.id, matchId: id };
}

/** A Planar Track after this picture, with its corners on the frame shown now. */
export function trackSurface(g: GraphDoc, registry: Registry, nodeId: string, refFrame: number): { graph: GraphDoc; trackId: string } {
  const first = g.nodes.find((n) => n.id === nodeId);
  if (!first || !canTrackSurface(registry, first)) throw new Error('Select something that makes a picture first.');
  const used = g.edges.some((e) => e.from.node === nodeId);
  const track = addNode(g, registry, 'planar-track', { x: first.x + SHIFT, y: first.y + (used ? ROW : 0) }, { refFrame });
  return { graph: connect(track.graph, registry, { node: nodeId, port: 'image' }, { node: track.node.id, port: 'image' }), trackId: track.node.id };
}
