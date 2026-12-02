/**
 * "Put a 3D object in this shot": the one-step set-up of Track Camera, made of REAL wires (nothing implicit): a 3D Object standing on the tracked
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

/** The Stack Layers node the track's picture already feeds, if any. */
function stackOf(g: GraphDoc, registry: Registry, trackId: string): NodeInstance | null {
  for (const e of g.edges) {
    if (e.from.node !== trackId || e.from.port !== 'image' || e.to.port !== 'images') continue;
    const n = g.nodes.find((x) => x.id === e.to.node);
    if (n && defOf(registry, n)?.id === 'stack') return n;
  }
  return null;
}

/**
 * `spot`: where on the floor (x, z in the tracked scene, y is 0) the object stands. Throws a readable Error when `trackId` is not a Track Camera.
 */
export function putObjectInShot(g: GraphDoc, registry: Registry, trackId: string, spot: { x: number; z: number }): ShotSetup {
  const track = g.nodes.find((n) => n.id === trackId);
  if (!track || track.type !== TRACK_CAMERA_ID) throw new Error('Select a Track Camera node first.');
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
  next = connect(next, registry, { node: track.id, port: 'image' }, { node: obj.node.id, port: 'size' });
  let stack = stackOf(next, registry, trackId);
  if (!stack) {
    const made = addNode(next, registry, 'stack', { x: track.x + 700, y: track.y });
    next = made.graph;
    stack = made.node;
    // wire order is layer order: the footage first (the bottom layer and the size), then the object on top
    next = connect(next, registry, { node: track.id, port: 'image' }, { node: stack.id, port: 'images' });
  }
  next = connect(next, registry, { node: obj.node.id, port: 'image' }, { node: stack.id, port: 'images' });
  return { graph: next, objectId: obj.node.id, stackId: stack.id };
}

/** Why the one-step set-up cannot run now, in plain words (null = it can). */
export function shotSetupBlocker(tracked: boolean): string | null {
  return tracked ? null : 'Press Track first: there is no solved camera to put an object in yet.';
}

