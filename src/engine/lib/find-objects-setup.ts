/**
 * One-step setups on Object Detection (Do more page). Each makes REAL wires, nothing implicit; pressing again adds nothing.
 *
 *   Give each thing its own look   Objects ─► Track ─► Effects On Regions (random per thing, cut to Automatic) ─► Region Overlay (names)
 *   Name tags on things            Objects ─► Region Overlay ("{label}")
 *   Freeze one object into 3D      Objects ─► Filter Regions (one name) ─► Regions To Mask (Object shape) ─► Freeze into Points
 *
 * The picture under the looks, tags and freeze is the one wired into Object Detection. Pure functions on one graph level; the editor runs
 * each as ONE undo step. Lean on purpose: no mask detour through Regions From Mask, and Track keeps its cheap live path.
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';
import { fedBy, freezeSourceOf, freezeUsing, into, nodeOf, same } from './freeze-setup';

type Out = { node: string; port: string };
export interface FindObjectsSetup {
  graph: GraphDoc;
  /** the node to show in the viewer */
  showId: string;
  /** false when it was already set up (nothing was added) */
  created: boolean;
}

export const FIND_OBJECTS_ID = 'find-objects';
export const NEEDS_PICTURE = 'Wire a video or camera into Object Detection first: the looks go on that picture.';

export const canSetUpFindObjects = (node: NodeInstance | undefined, registry: Registry): boolean => !!node && node.type === FIND_OBJECTS_ID && !!registry.get(FIND_OBJECTS_ID);

const NAME_TAGS = '{label}';
const OVERLAY_NAMES = '{label} {id}';

function pictureOf(g: GraphDoc, registry: Registry, nodeId: string, types: string[]): { node: NodeInstance; picture: Out } {
  const node = nodeOf(g, nodeId);
  if (!node || !canSetUpFindObjects(node, registry)) throw new Error('Select a Object Detection node first.');
  for (const t of types) if (!registry.get(t)) throw new Error('This version does not have every node this setup needs.');
  const picture = into(g, nodeId, 'image');
  if (!picture) throw new Error(NEEDS_PICTURE);
  return { node, picture };
}

function builder(g: GraphDoc, registry: Registry) {
  let next = g;
  let added = 0;
  return {
    get graph() { return next; },
    get added() { return added; },
    wire(from: Out, to: Out) { next = connect(next, registry, from, to); },
    make(type: string, at: { x: number; y: number }, params: Record<string, unknown> = {}): NodeInstance {
      const r = addNode(next, registry, type, at, params);
      next = r.graph;
      added++;
      return r.node;
    },
  };
}

/** A Track fed by these Objects, if any. */
const trackOf = (g: GraphDoc, objects: Out) => fedBy(g, 'track', 'regions', objects);

/** The Region Overlay that already draws these regions over this picture, if any. */
function overlayOf(g: GraphDoc, regions: Out, picture: Out | null): NodeInstance | null {
  for (const n of g.nodes) {
    if (n.type !== 'region-overlay') continue;
    if (!same(into(g, n.id, 'regions'), regions)) continue;
    if (picture && !same(into(g, n.id, 'image'), picture)) continue;
    return n;
  }
  return null;
}

export function giveEachThingItsOwnLook(g: GraphDoc, registry: Registry, nodeId: string): FindObjectsSetup {
  const { node, picture } = pictureOf(g, registry, nodeId, ['track', 'region-fx', 'region-overlay']);
  const b = builder(g, registry);
  const objects: Out = { node: node.id, port: 'regions' };
  let track = trackOf(g, objects);
  if (!track) {
    track = b.make('track', { x: node.x + 340, y: node.y });
    b.wire(objects, { node: track.id, port: 'regions' });
  }
  const tracked: Out = { node: track.id, port: 'regions' };
  // the looks go on the plain picture, not on the tinted preview
  let fx = fedBy(b.graph, 'region-fx', 'regions', tracked);
  if (!fx) {
    fx = b.make('region-fx', { x: node.x + 680, y: node.y }, { fxA: 'pixelate', fxB: 'invert', fxC: 'tint', fxD: 'blur', give: 'random', cut: 'auto' });
    b.wire(picture, { node: fx.id, port: 'image' });
    b.wire(tracked, { node: fx.id, port: 'regions' });
  }
  const looked: Out = { node: fx.id, port: 'image' };
  let overlay = fedBy(b.graph, 'region-overlay', 'image', looked);
  if (!overlay || !same(into(b.graph, overlay.id, 'regions'), tracked)) {
    overlay = b.make('region-overlay', { x: node.x + 1020, y: node.y }, { style: 'brackets', showLabel: true, perId: true, labelTemplate: OVERLAY_NAMES });
    b.wire(looked, { node: overlay.id, port: 'image' });
    b.wire(tracked, { node: overlay.id, port: 'regions' });
  }
  return b.added ? { graph: b.graph, showId: overlay.id, created: true } : { graph: g, showId: overlay.id, created: false };
}

export function nameTagsOnThings(g: GraphDoc, registry: Registry, nodeId: string): FindObjectsSetup {
  const { node, picture } = pictureOf(g, registry, nodeId, ['region-overlay']);
  const objects: Out = { node: node.id, port: 'regions' };
  const old = overlayOf(g, objects, picture);
  if (old) return { graph: g, showId: old.id, created: false };
  const b = builder(g, registry);
  const tags = b.make('region-overlay', { x: node.x + 340, y: node.y + 200 }, { style: 'rounded', showLabel: true, labelTemplate: NAME_TAGS });
  b.wire(picture, { node: tags.id, port: 'image' });
  b.wire(objects, { node: tags.id, port: 'regions' });
  return { graph: b.graph, showId: tags.id, created: true };
}

export function freezeOneObject(g: GraphDoc, registry: Registry, nodeId: string, name: string, seconds = 0): FindObjectsSetup {
  const { node, picture } = pictureOf(g, registry, nodeId, ['region-filter', 'regions-to-mask', 'freeze-to-points']);
  const word = name.trim().toLowerCase() || 'person';
  const ctx = freezeSourceOf(g, registry, picture);
  const objects: Out = { node: node.id, port: 'regions' };
  const b = builder(g, registry);
  const x = node.x + 340;
  const y = node.y;
  let filter = [...g.nodes].find((n) => n.type === 'region-filter' && same(into(g, n.id, 'regions'), objects) && String(n.params.label ?? '').trim().toLowerCase() === word) ?? null;
  if (!filter) {
    filter = b.make('region-filter', { x, y }, { label: word });
    b.wire(objects, { node: filter.id, port: 'regions' });
  }
  const only: Out = { node: filter.id, port: 'regions' };
  let toMask = fedBy(b.graph, 'regions-to-mask', 'regions', only);
  if (!toMask) {
    toMask = b.make('regions-to-mask', { x: x + 340, y }, { shape: 'object' });
    b.wire(picture, { node: toMask.id, port: 'image' });
    b.wire(only, { node: toMask.id, port: 'regions' });
  }
  const mask: Out = { node: toMask.id, port: 'mask' };
  const old = freezeUsing(b.graph, mask, ctx.image, ctx.camera);
  if (old) return b.added ? { graph: b.graph, showId: old.id, created: true } : { graph: g, showId: old.id, created: false };

  let depth = ctx.depth;
  if (!depth && ctx.needDepthOn) {
    const have = fedBy(b.graph, 'depth-ai', 'image', ctx.needDepthOn);
    if (have) depth = { node: have.id, port: 'depth' };
    else {
      const d = b.make('depth-ai', { x: x + 340, y: y + 200 });
      b.wire(ctx.needDepthOn, { node: d.id, port: 'image' });
      depth = { node: d.id, port: 'depth' };
    }
  }
  const fz = b.make('freeze-to-points', { x: x + 680, y }, { moments: [Math.max(0, Math.round(seconds * 100) / 100)] });
  b.wire(ctx.image, { node: fz.id, port: 'image' });
  b.wire(mask, { node: fz.id, port: 'mask' });
  if (ctx.camera) b.wire(ctx.camera, { node: fz.id, port: 'camera' });
  if (depth) b.wire(depth, { node: fz.id, port: 'depth' });
  return { graph: b.graph, showId: fz.id, created: true };
}
