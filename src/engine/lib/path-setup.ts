/**
 * "Move along a path": a one-step setup for a 3D Object (a 3D Character has no Motion input yet, so it is not offered there). It adds a 3D Path (a circle) and a Follow Path to the left of the
 * object and wires 3D Path -> Follow Path -> the object's Motion input, so the object rides the circle at once. Real wires only; the
 * editor runs it as one undo step.
 */
import type { Registry } from '../define';
import { addNode, connect, disconnect, upstream } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';

const SHIFT = 320;
export const MOTION_PORT = 'xform@motion';

export const canMoveAlongPath = (node: NodeInstance | undefined): boolean => !!node && node.type === 'object-3d';

/** The Follow Path that already feeds this node's Motion input (null when none). */
export function followOf(g: GraphDoc, id: string): string | null {
  const e = g.edges.find((x) => x.to.node === id && x.to.port === MOTION_PORT && g.nodes.find((n) => n.id === x.from.node)?.type === 'follow-path');
  return e ? e.from.node : null;
}

export function moveAlongPath(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; followId: string; pathId: string | null; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canMoveAlongPath(node)) throw new Error('Select a 3D Object to move along a path.');
  const already = followOf(g, id);
  if (already) return { graph: g, followId: already, pathId: g.edges.find((e) => e.to.node === already && e.to.port === 'path')?.from.node ?? null, created: false };
  if (g.edges.some((e) => e.to.node === id && e.to.port === MOTION_PORT)) throw new Error('Something already moves this object through its Motion input. Remove that wire first.');
  let next = g;
  const path = addNode(next, registry, 'path-3d', { x: node.x - 2 * SHIFT, y: node.y });
  next = path.graph;
  const follow = addNode(next, registry, 'follow-path', { x: node.x - SHIFT, y: node.y });
  next = follow.graph;
  next = connect(next, registry, { node: path.node.id, port: 'path' }, { node: follow.node.id, port: 'path' });
  next = connect(next, registry, { node: follow.node.id, port: 'motion' }, { node: id, port: MOTION_PORT });
  return { graph: next, followId: follow.node.id, pathId: path.node.id, created: true };
}

/* ------------------------------------------------------------------ "Point the camera at this" on a 3D Object */

/** The camera node wired into this object's Camera input (null when none). */
export function cameraOf(g: GraphDoc, id: string): string | null {
  return g.edges.find((x) => x.to.node === id && x.to.port === 'camera')?.from.node ?? null;
}

/** The Motion wire into this object's Motion input (the one that moves it), or null. */
const motionEdge = (g: GraphDoc, id: string) => g.edges.find((x) => x.to.node === id && x.to.port === MOTION_PORT) ?? null;

/** Is this object's camera already looking at its Motion (so a second press has nothing to add)? */
export function cameraLooksAt(g: GraphDoc, id: string): boolean {
  const cam = cameraOf(g, id);
  const m = motionEdge(g, id);
  if (!cam || !m) return false;
  return g.edges.some((e) => e.to.node === cam && e.to.port === 'lookAt' && e.from.node === m.from.node && e.from.port === m.from.port);
}

/**
 * "Point the camera at this" on a 3D Object. The object's Motion source (Physics, Follow Path, Walker...) is wired into the Look at input
 * of the camera wired into the object (a 3D Camera is added and wired in when there is none). With nothing moving the object, the camera's
 * look-at numbers are set to the object's Move X/Y/Z once. Real wires only; one undo step in the editor. A second press adds nothing.
 */
export function pointCameraAt(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; cameraId: string; created: boolean; moving: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || node.type !== 'object-3d') throw new Error('Select a 3D Object to point the camera at.');
  const m = motionEdge(g, id);
  let next = g;
  let camId = cameraOf(g, id);
  let created = false;
  if (camId) {
    const t = g.nodes.find((n) => n.id === camId)?.type;
    if (t !== 'camera' && t !== 'path-camera') throw new Error('The camera wired into this object is not a 3D Camera or Path Camera, so it cannot look at an object. Wire a 3D Camera in instead.');
  } else {
    const cam = addNode(next, registry, 'camera', { x: node.x - SHIFT, y: node.y + 260 }, { distance: 6 });
    next = connect(cam.graph, registry, { node: cam.node.id, port: 'camera' }, { node: id, port: 'camera' });
    camId = cam.node.id;
    created = true;
  }
  const camNode = next.nodes.find((n) => n.id === camId)!;
  if (m) {
    if (cameraLooksAt(next, id)) return { graph: next, cameraId: camId, created: false, moving: true };
    if (next.edges.some((e) => e.to.node === camId && e.to.port === 'lookAt')) return { graph: next, cameraId: camId, created, moving: true };
    // A Water Surface that draws through this camera and also hands its water to the Physics that moves the object would make a loop
    // (camera -> water -> physics -> camera). Give Physics its own copy of the water (same settings, no camera): the original keeps drawing.
    if (upstream(next, m.from.node).has(camId)) {
      const wire = next.edges.find((e) => e.to.node === m.from.node && e.to.port === 'water');
      const water = wire && next.nodes.find((n) => n.id === wire.from.node && n.type === 'water-surface');
      if (wire && water && upstream(next, water.id).has(camId)) {
        const copy = addNode(next, registry, 'water-surface', { x: water.x, y: water.y + 420 }, water.params);
        next = disconnect(copy.graph, wire.id);
        next = { ...next, nodes: next.nodes.map((n) => (n.id === copy.node.id ? { ...n, label: 'Water for the physics' } : n)) };
        next = connect(next, registry, { node: copy.node.id, port: 'water' }, { node: m.from.node, port: 'water' });
      }
    }
    next = connect(next, registry, m.from, { node: camId, port: 'lookAt' });
    return { graph: next, cameraId: camId, created: true, moving: true };
  }
  const at = { x: Number(node.params.posX ?? 0), y: Number(node.params.posY ?? 0), z: Number(node.params.posZ ?? 0) };
  const params = camNode.type === 'camera' ? { targetX: at.x, targetY: at.y, targetZ: at.z } : { look: 'point', lookX: at.x, lookY: at.y, lookZ: at.z };
  const same = Object.entries(params).every(([k, v]) => camNode.params[k] === v);
  if (same && !created) return { graph: next, cameraId: camId, created: false, moving: false };
  next = { ...next, nodes: next.nodes.map((n) => (n.id === camId ? { ...n, params: { ...n.params, ...params } } : n)) };
  return { graph: next, cameraId: camId, created: true, moving: false };
}

/* ------------------------------------------------------------------ "Use this path" on a Draw Path */

export type PathUse = 'mask' | 'text' | 'tube';

export const canAddFromPath = (node: NodeInstance | undefined): boolean => !!node && node.type === 'draw-path';

const USES: Record<PathUse, { type: string; port: string }> = {
  mask: { type: 'polygon-mask', port: 'path' },
  text: { type: 'text-path', port: 'path' },
  tube: { type: 'tube-path', port: 'path' },
};

/** The node of this kind that already takes this path (through the 3D Path for a tube), or null. */
export function madeFromPath(g: GraphDoc, id: string, use: PathUse): string | null {
  const types = new Map(g.nodes.map((n) => [n.id, n.type]));
  const fromHere = (from: string) => g.edges.filter((e) => e.from.node === from && e.from.port === 'path').map((e) => e.to.node);
  if (use === 'tube') {
    for (const lift of fromHere(id)) if (types.get(lift) === 'path-3d') for (const t of fromHere(lift)) if (types.get(t) === 'tube-path') return t;
    return null;
  }
  return fromHere(id).find((n) => types.get(n) === USES[use].type) ?? null;
}

/**
 * "Make a mask from it" / "Put text on it" / "Make a tube" on a Draw Path: adds the follow-up node to its right and wires the path in.
 * A tube goes through a 3D Path (which lifts the drawn path into 3D, as drawn) first. Real wires only; one undo step in the editor.
 * Pressing it again selects what was made before instead of adding another.
 */
export function addFromPath(g: GraphDoc, registry: Registry, id: string, use: PathUse): { graph: GraphDoc; nodeId: string; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canAddFromPath(node)) throw new Error('Select a Draw Path first.');
  const already = madeFromPath(g, id, use);
  if (already) return { graph: g, nodeId: already, created: false };
  const taken = g.edges.filter((e) => e.from.node === id && e.from.port === 'path').length;
  const y = node.y + taken * 300;
  let next = g;
  let source = id;
  let x = node.x + SHIFT;
  if (use === 'tube') {
    // the drawn path is 4 units across on the ground: Size 4 keeps it as drawn
    const lift = addNode(next, registry, 'path-3d', { x, y }, { size: 4 });
    next = connect(lift.graph, registry, { node: id, port: 'path' }, { node: lift.node.id, port: 'path' });
    source = lift.node.id;
    x += SHIFT;
  }
  const made = addNode(next, registry, USES[use].type, { x, y });
  next = connect(made.graph, registry, { node: source, port: 'path' }, { node: made.node.id, port: USES[use].port });
  return { graph: next, nodeId: made.node.id, created: true };
}
