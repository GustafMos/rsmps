/**
 * "Freeze into 3D": the one-step setups of Person Mask, Camera Tracker and World AR Camera. Each makes a Freeze into Points node with its
 * wires visible (nothing implicit), reusing a Person Mask or AI Depth that already reads the same picture:
 *
 *   Person Mask        video ─► Freeze into Points (Picture), mask ─► What to freeze. When the video comes from a World AR Camera or a
 *                      Camera Tracker, that camera is wired in too, and a Depth (World AR's own when it has one, otherwise AI Depth).
 *   Camera Tracker       clean clip ─► Person Mask + AI Depth ─► Freeze into Points, with the Camera Tracker's Camera.
 *   World AR Camera    Picture ─► Person Mask (+ AI Depth when the camera has no Depth output) ─► Freeze into Points, with its Camera.
 *
 * Pure functions on one graph level; the editor runs them as ONE undo step. The first moment is the playhead (`seconds`).
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';
import { clipSource } from './track-setup';

type Out = { node: string; port: string };
export interface FreezeSetup {
  graph: GraphDoc;
  freezeId: string;
  /** false when the node was already set up (nothing was added) */
  created: boolean;
}

export const FREEZE_SOURCES = ['person-mask', 'track-camera', 'world-ar'] as const;

/** Nodes that offer the setup. */
export const canFreezeInto3d = (node: NodeInstance | undefined, registry: Registry): boolean =>
  !!node && (FREEZE_SOURCES as readonly string[]).includes(node.type) && !!registry.get('freeze-to-points');

export const nodeOf = (g: GraphDoc, id: string) => g.nodes.find((n) => n.id === id);
export const into = (g: GraphDoc, id: string, port: string): Out | null => {
  const e = g.edges.find((x) => x.to.node === id && x.to.port === port);
  return e ? { node: e.from.node, port: e.from.port } : null;
};
/** A node of `type` whose input `port` is fed by exactly `from`. */
export function fedBy(g: GraphDoc, type: string, port: string, from: Out): NodeInstance | null {
  for (const n of g.nodes) {
    if (n.type !== type) continue;
    const e = into(g, n.id, port);
    if (e && e.node === from.node && e.port === from.port) return n;
  }
  return null;
}
export const same = (a: Out | null, b: Out) => !!a && a.node === b.node && a.port === b.port;

/** The Freeze into Points that already uses this mask (and, when given, this camera), if any. */
export function freezeUsing(g: GraphDoc, mask: Out | null, image: Out, camera: Out | null): NodeInstance | null {
  for (const n of g.nodes) {
    if (n.type !== 'freeze-to-points') continue;
    if (!same(into(g, n.id, 'image'), image)) continue;
    if (mask && !same(into(g, n.id, 'mask'), mask)) continue;
    if (camera && !same(into(g, n.id, 'camera'), camera)) continue;
    return n;
  }
  return null;
}

/** What a picture wired into a masker means for Freeze into Points: the clean picture, the camera it comes from (World AR / Camera Tracker), and a real depth or the picture AI Depth should read. */
export function freezeSourceOf(g: GraphDoc, registry: Registry, video: Out): { image: Out; camera: Out | null; depth: Out | null; needDepthOn: Out | null } {
  const src = nodeOf(g, video.node);
  if (src?.type === 'world-ar') {
    const hasDepth = !!registry.get('world-ar')?.outputs.depth;
    return { image: video, camera: { node: src.id, port: 'camera' }, depth: hasDepth ? { node: src.id, port: 'depth' } : null, needDepthOn: hasDepth ? null : video };
  }
  if (src?.type === 'track-camera') {
    // the clean footage, never the picture with the track dots drawn on it
    const image = clipSource(g, src.id) ?? video;
    return { image, camera: { node: src.id, port: 'camera' }, depth: null, needDepthOn: image };
  }
  return { image: video, camera: null, depth: null, needDepthOn: null };
}

export const NEEDS_VIDEO = 'Wire a video or camera into this node first: there is nothing to freeze yet.';

export function freezeIntoSpace(g: GraphDoc, registry: Registry, nodeId: string, seconds = 0): FreezeSetup {
  const node = nodeOf(g, nodeId);
  if (!node || !canFreezeInto3d(node, registry)) throw new Error('Select a Person Mask, a Camera Tracker or a World AR Camera to freeze things from.');
  let next = g;
  const x = node.x + 340;
  const y = node.y;
  const moment = Math.max(0, Math.round(seconds * 100) / 100);
  const wire = (from: Out, to: Out) => { next = connect(next, registry, from, to); };
  const make = (type: string, at: { x: number; y: number }, params: Record<string, unknown> = {}): NodeInstance => {
    const r = addNode(next, registry, type, at, params);
    next = r.graph;
    return r.node;
  };

  // what the picture, the camera and the depth are
  let image: Out | null = null;
  let camera: Out | null = null;
  let depth: Out | null = null;
  let mask: Out | null = null;
  let personAt = { x, y };
  let needDepthOn: Out | null = null; // a picture AI Depth should read, when no real depth is wired

  if (node.type === 'person-mask') {
    const video = into(g, node.id, 'image');
    if (!video) throw new Error(NEEDS_VIDEO);
    mask = { node: node.id, port: 'mask' };
    const c = freezeSourceOf(g, registry, video);
    image = c.image;
    camera = c.camera;
    depth = c.depth;
    needDepthOn = c.needDepthOn;
  } else if (node.type === 'track-camera') {
    const clip = clipSource(g, node.id);
    if (!clip) throw new Error('Wire a clip into Camera Tracker first: the shot to freeze things from comes from it.');
    image = clip;
    camera = { node: node.id, port: 'camera' };
    needDepthOn = clip;
  } else {
    image = { node: node.id, port: 'picture' };
    camera = { node: node.id, port: 'camera' };
    needDepthOn = image;
    if (registry.get('world-ar')?.outputs.depth) { depth = { node: node.id, port: 'depth' }; needDepthOn = null; }
  }

  if (node.type !== 'person-mask') {
    const have = fedBy(next, 'person-mask', 'image', image);
    if (have) mask = { node: have.id, port: 'mask' };
    else {
      const p = make('person-mask', { x, y: y - 20 });
      personAt = { x: p.x, y: p.y };
      wire(image, { node: p.id, port: 'image' });
      mask = { node: p.id, port: 'mask' };
    }
  }
  if (needDepthOn) {
    const have = fedBy(next, 'depth-ai', 'image', needDepthOn);
    if (have) depth = { node: have.id, port: 'depth' };
    else {
      const d = make('depth-ai', { x, y: y + 200 });
      wire(needDepthOn, { node: d.id, port: 'image' });
      depth = { node: d.id, port: 'depth' };
    }
  }

  const old = freezeUsing(next, mask, image, camera);
  if (old) return { graph: g, freezeId: old.id, created: false };

  const fz = make('freeze-to-points', { x: (node.type === 'person-mask' ? x : personAt.x + 340), y }, { moments: [moment] });
  wire(image, { node: fz.id, port: 'image' });
  if (mask) wire(mask, { node: fz.id, port: 'mask' });
  if (camera) wire(camera, { node: fz.id, port: 'camera' });
  if (depth) wire(depth, { node: fz.id, port: 'depth' });
  return { graph: next, freezeId: fz.id, created: true };
}
