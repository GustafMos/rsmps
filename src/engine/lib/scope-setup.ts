/**
 * "Draw on oscilloscope": set up everything that turns a picture into an oscilloscope drawing, with REAL wires, in one go.
 *
 *   picture node (3D Object, Shape, Text) ─ Image ─► Outlines to Sound ─ Sound ─┬─► Oscilloscope   (see it)
 *                                           Depth ─►  (3D Object only)         └─► Audio Out       (hear it)
 *
 * Pure function on one graph level (the editor runs it as ONE undo step). Nothing is hidden: every connection is an ordinary wire the
 * user can see, select and cut. If the picture node already feeds an Outlines to Sound node, that one is reused and nothing is added twice.
 */
import type { Registry } from '../define';
import { defOf } from '../group';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';

export const OUTLINES_ID = 'outlines-to-sound';
const SCOPE_ID = 'oscilloscope';
const AUDIO_OUT_ID = 'audio-out';
/** Pictures that offer the one-step set-up (their outlines make a good drawing). */
const DRAWABLE = new Set(['object-3d', 'shape', 'text']);

/** Can this node's picture be drawn on an oscilloscope in one step? */
export const canDrawOnScope = (node: NodeInstance | undefined, registry: Registry): boolean => !!node && DRAWABLE.has(node.type) && !!defOf(registry, node)?.outputs.image;

/** The Outlines to Sound node already wired from this node's Image, if there is one. */
export function outlinesOf(g: GraphDoc, objId: string): NodeInstance | null {
  const wire = g.edges.find((e) => e.from.node === objId && e.from.port === 'image' && g.nodes.find((n) => n.id === e.to.node)?.type === OUTLINES_ID && e.to.port === 'image');
  return (wire && g.nodes.find((n) => n.id === wire.to.node)) || null;
}

/** The result: the graph, the new (or reused) Outlines to Sound node and the Oscilloscope to show. */
export function drawOnScope(g: GraphDoc, registry: Registry, objId: string): { graph: GraphDoc; outlinesId: string; scopeId: string | null; created: boolean } {
  const obj = g.nodes.find((n) => n.id === objId);
  if (!obj || !canDrawOnScope(obj, registry)) throw new Error('Select a 3D Object, Shape or Text to draw on an oscilloscope.');
  const have = outlinesOf(g, objId);
  if (have) {
    const scope = g.edges.find((e) => e.from.node === have.id && g.nodes.find((n) => n.id === e.to.node)?.type === SCOPE_ID);
    return { graph: g, outlinesId: have.id, scopeId: scope?.to.node ?? null, created: false };
  }
  const withDepth = !!defOf(registry, obj)?.outputs.depth;
  const at = { x: obj.x + 340, y: obj.y };
  const o = addNode(g, registry, OUTLINES_ID, at, withDepth ? { inner: true } : {});
  // 'xy' (Stereo XY) draws X from the left sound and Y from the right. Where the Oscilloscope does not know it yet, the node falls back to
  // its default style when it runs, and the stored value is kept (params are only checked when a node runs, not when it is added).
  const s = addNode(o.graph, registry, SCOPE_ID, { x: at.x + 340, y: at.y }, { style: 'xy' });
  // quiet the first time: the buzz of a drawing is loud (Master volume is in dB)
  const a = addNode(s.graph, registry, AUDIO_OUT_ID, { x: at.x + 340, y: at.y + 420 }, { gain: -12 });
  let next = a.graph;
  next = connect(next, registry, { node: objId, port: 'image' }, { node: o.node.id, port: 'image' });
  if (withDepth) next = connect(next, registry, { node: objId, port: 'depth' }, { node: o.node.id, port: 'depth' });
  next = connect(next, registry, { node: o.node.id, port: 'audio' }, { node: s.node.id, port: 'audio' });
  next = connect(next, registry, { node: o.node.id, port: 'audio' }, { node: a.node.id, port: 'audio' });
  return { graph: next, outlinesId: o.node.id, scopeId: s.node.id, created: true };
}

