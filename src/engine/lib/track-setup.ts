/**
 * "Put a 3D object in this shot": the one-step set-up of Camera Tracker, made of REAL wires (nothing implicit): a 3D Object standing on the tracked
 * floor in view of the first frame, the tracked Camera wired into its Camera input, the footage wired into its "Size from" (so it is drawn at the
 * footage's size and the camera's lens fits), and both layered over each other in a Stack Layers node (footage underneath, object on top). A
 * second call adds another object to the same Stack. Pure functions on one graph level; the editor runs it as ONE undo step.
 */
import type { Registry } from '../define';
import { defOf } from '../group';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';

export const TRACK_CAMERA_ID = 'track-camera';
export const SHOT_OBJECT_SCALE = 0.3;

export interface ShotSetup {
  graph: GraphDoc;
  objectId: string;
  stackId: string;
}

/** The output that feeds the track's Clip input (the clean footage, without the track dots), or null when nothing is wired. */
export function clipSource(g: GraphDoc, trackId: string): { node: string; port: string } | null {
  const e = g.edges.find((x) => x.to.node === trackId && x.to.port === 'image');
  return e ? { node: e.from.node, port: e.from.port } : null;
}

export const NO_CLIP = 'Wire a clip into Camera Tracker first: the footage under the object comes from it.';

/** The Stack Layers node this track's clean footage already feeds (and that holds one of its objects), if any. */
export function stackOf(g: GraphDoc, registry: Registry, trackId: string): NodeInstance | null {
  const clip = clipSource(g, trackId);
  if (!clip) return null;
  const objs = new Set(g.edges.filter((e) => e.from.node === trackId && e.from.port === 'camera').map((e) => e.to.node));
  for (const e of g.edges) {
    if (e.from.node !== clip.node || e.from.port !== clip.port || e.to.port !== 'images') continue;
    const n = g.nodes.find((x) => x.id === e.to.node);
    if (n && defOf(registry, n)?.id === 'stack' && g.edges.some((x) => x.to.node === n.id && objs.has(x.from.node))) return n;
  }
  return null;
}

/**
 * `spot`: where on the floor (x, z in the tracked scene, y is 0) the object stands. Throws a readable Error when `trackId` is not a Camera Tracker.
 */
export function putObjectInShot(g: GraphDoc, registry: Registry, trackId: string, spot: { x: number; z: number }): ShotSetup {
  const track = g.nodes.find((n) => n.id === trackId);
  if (!track || track.type !== TRACK_CAMERA_ID) throw new Error('Select a Camera Tracker node first.');
  const clip = clipSource(g, trackId);
  if (!clip) throw new Error(NO_CLIP);
  let next = g;
  const s = SHOT_OBJECT_SCALE;
  // the object sits to the right of the track; a stack, if new, further right
  const obj = addNode(next, registry, 'object-3d', { x: track.x + 340, y: track.y + 170 }, {
    shape: 'cube',
    objectScale: s,
    posX: Math.round(spot.x * 1000) / 1000,
    posY: s, // a cube reaches objectScale below its middle: this puts its base on the floor (y = 0)
    posZ: Math.round(spot.z * 1000) / 1000,
    rotX: 0,
    rotY: 20,
    rotZ: 0,
    groundShadow: true,
  });
  next = obj.graph;
  next = connect(next, registry, { node: track.id, port: 'camera' }, { node: obj.node.id, port: 'camera' });
  next = connect(next, registry, clip, { node: obj.node.id, port: 'size' });
  let stack = stackOf(next, registry, trackId);
  if (!stack) {
    const made = addNode(next, registry, 'stack', { x: track.x + 700, y: track.y });
    next = made.graph;
    stack = made.node;
    // wire order is layer order: the footage first (the bottom layer and the size), then the object on top
    next = connect(next, registry, clip, { node: stack.id, port: 'images' });
  }
  next = connect(next, registry, { node: obj.node.id, port: 'image' }, { node: stack.id, port: 'images' });
  return { graph: next, objectId: obj.node.id, stackId: stack.id };
}

/** Why the one-step set-up cannot run now, in plain words (null = it can). */
export function shotSetupBlocker(tracked: boolean, clipWired = true): string | null {
  if (!clipWired) return NO_CLIP;
  return tracked ? null : 'Press Track first: there is no solved camera to put an object in yet.';
}


/**
 * "Add 3D to this shot": the whole chain in real wires, one undo step. A 3D Scene that looks through this Camera Tracker and is the footage's size,
 * a Plane on the floor with Catch light and shadows on (so shadows and fire light land in the footage), and a Light Wrap that lays the scene over
 * the clean footage. Everything is wired; the user then adds things (an Explosion 3D, a 3D Object) into the 3D Scene. Returns the Light Wrap's id.
 */
export function add3dToShot(g: GraphDoc, registry: Registry, trackId: string, spot: { x: number; z: number }): { graph: GraphDoc; sceneId: string; wrapId: string; floorId: string } {
  const track = g.nodes.find((n) => n.id === trackId);
  if (!track || track.type !== TRACK_CAMERA_ID) throw new Error('Select a Camera Tracker node first.');
  const clip = clipSource(g, trackId);
  if (!clip) throw new Error(NO_CLIP);
  let next = g;
  const floor = addNode(next, registry, 'object-3d', { x: track.x + 340, y: track.y + 340 }, {
    shape: 'plane',
    objectScale: 6,
    posX: Math.round(spot.x * 1000) / 1000,
    posY: 0,
    posZ: Math.round(spot.z * 1000) / 1000,
    rotX: 0,
    rotY: 0,
    rotZ: 0,
    catcher: true,
  });
  next = floor.graph;
  const made = addNode(next, registry, 'scene-3d', { x: track.x + 700, y: track.y + 170 }, { groundShadow: false, lightElevation: 55, ambient: 0.25 });
  next = made.graph;
  next = connect(next, registry, { node: track.id, port: 'camera' }, { node: made.node.id, port: 'camera' });
  next = connect(next, registry, clip, { node: made.node.id, port: 'size' });
  next = connect(next, registry, { node: floor.node.id, port: 'model' }, { node: made.node.id, port: 'models' });
  const wrap = addNode(next, registry, 'light-wrap', { x: track.x + 1000, y: track.y + 170 });
  next = wrap.graph;
  next = connect(next, registry, { node: made.node.id, port: 'image' }, { node: wrap.node.id, port: 'foreground' });
  next = connect(next, registry, clip, { node: wrap.node.id, port: 'background' });
  return { graph: next, sceneId: made.node.id, wrapId: wrap.node.id, floorId: floor.node.id };
}
