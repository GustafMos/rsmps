/**
 * "Put in a 3D Scene": a one-step setup for a 3D Object, 3D Character, 3D Modeler or Liquid 3D. It adds a 3D Scene (or uses the one that is
 * already there), wires the node's 3D Model output into the scene's 3D Models, and moves what the node's picture fed (an Output, say)
 * over to the scene's picture, so the picture you see is now the whole scene. Real wires only; the editor runs it as one undo step.
 */
import type { Registry } from '../define';
import { addNode, connect, setParam } from '../graph';
import { defOf } from '../group';
import { moveOutgoing, shiftDownstream } from './boolean-setup';
import type { GraphDoc, NodeInstance } from '../types';

const SHIFT = 320;
/** Node types that have a 3D Model output. */
const MODEL_TYPES: readonly string[] = ['object-3d', 'image-to-3d', 'character-3d', 'modeler-3d', 'flag', 'cape', 'cloth', 'liquid-3d', 'smoke-fire-3d', 'explosion-3d', 'fog-3d', 'fog-from-points'];
/** Light and camera look settings the scene takes from the first node that is put in it (the scene lights every model the same). */
export const LOOK_KEYS = ['cameraType', 'fov', 'lightAzimuth', 'lightElevation', 'ambient', 'specular', 'gloss', 'cel', 'celSteps', 'lightFromCamera', 'groundShadow', 'groundStrength', 'groundSoftness', 'groundHeight'];

export const canPutInScene = (node: NodeInstance | undefined): boolean => !!node && MODEL_TYPES.includes(node.type);

/** The 3D Scene this node's 3D Model already feeds (null when none). */
export function sceneOf(g: GraphDoc, id: string): string | null {
  const e = g.edges.find((x) => x.from.node === id && x.from.port === 'model' && g.nodes.find((n) => n.id === x.to.node)?.type === 'scene-3d');
  return e ? e.to.node : null;
}

export function putInScene(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; sceneId: string; created: boolean } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canPutInScene(node)) throw new Error('Select a 3D Object, Image to 3D, 3D Character, 3D Modeler, Flag, Cape, Cloth, Liquid 3D, Smoke & Fire 3D, Explosion 3D, Fog 3D or Volume from Points to put in a scene.');
  const already = sceneOf(g, id);
  if (already) return { graph: g, sceneId: already, created: false };
  // another 3D Scene on this level takes the model (the last one added); otherwise a new one is made
  const existing = [...g.nodes].reverse().find((n) => n.type === 'scene-3d' && n.id !== id);
  let next = g;
  let sceneId: string;
  let created = false;
  if (existing) {
    sceneId = existing.id;
  } else {
    created = true;
    next = shiftDownstream(next, id, new Set());
    const added = addNode(next, registry, 'scene-3d', { x: node.x + SHIFT, y: node.y });
    next = added.graph;
    sceneId = added.node.id;
    // a Fog keeps its own light (its shafts look toward it); it must not turn the scene's sun
    if (node.type !== 'fog-3d') for (const k of LOOK_KEYS) if (k in node.params) next = setParam(next, sceneId, k, node.params[k]);
    // what the node was wired to (its camera and the picture it takes its size from) goes to the scene by real wires too
    for (const [from, to] of [['camera', 'camera'], ['size', 'size'], ['sizeFrom', 'size']]) {
      const w = g.edges.find((e) => e.to.node === id && e.to.port === from);
      if (w) next = connect(next, registry, w.from, { node: sceneId, port: to });
    }
  }
  next = connect(next, registry, { node: id, port: 'model' }, { node: sceneId, port: 'models' });
  // the picture of the node now comes from the scene: only wires that go to an Output (or, for a new scene, anywhere) move over
  const keep = new Set([sceneId]);
  if (created) {
    next = moveOutgoing(next, id, 'image', sceneId, 'image', keep);
  } else {
    const outs = new Set(next.nodes.filter((n) => defOf(registry, n)?.category === 'output').map((n) => n.id));
    next = {
      ...next,
      edges: next.edges.map((e) => (e.from.node === id && e.from.port === 'image' && outs.has(e.to.node) ? { ...e, from: { node: sceneId, port: 'image' } } : e)),
    };
  }
  return { graph: next, sceneId, created };
}
