/**
 * "Put in liquid": one-step set-up that makes REAL wires, from a 3D Object's settings (see ui/inspector/ObjectLiquid.tsx).
 *   - Floats / Sinks: the Liquid 3D gets a floating thing shaped like the object (its `floaters` setting), and the Liquid's `Thing N`
 *     Motion output is wired into the object's Motion input, the same socket Physics uses. The liquid carries the object up and down.
 *   - Liquid flows around it: the object's 3D Model output is wired into the Liquid's Things in the liquid, so the liquid goes around it.
 * With one Liquid 3D in the project it is used, with several the caller picks one, with none one is added next to the object.
 * The object's picture is layered under the liquid's (a Stack Layers node, made when there is none) and both look through one camera.
 * All pure functions on one graph level; the editor runs one as one undo step.
 */
import { MOTION_PORT, type Registry } from '../define';
import { addNode, connect, reconnect, disconnect, setParam } from '../graph';
import { defOf } from '../group';
import type { Edge, GraphDoc, NodeInstance } from '../types';
import { MAX_FLOATERS, normalizeFloaters, type FloaterSpec } from './liquid/colliders';
import { canBePhysical, colliderFor, halfHeight, physicsOf, removeBodyOf, startPoseOf } from './physics/objects';

export const LIQUID_TYPE = 'liquid-3d';
export type LiquidMode = 'floats' | 'sinks' | 'around';
const STACK = 'stack';
const MOTION_OUT = /^motion(\d+)$/;
const LIQUID_CAMERA = { projection: 'perspective', fov: 40, elevation: 22, distance: 7 };

const wireTo = (g: GraphDoc, id: string, port: string): Edge | undefined => g.edges.find((e) => e.to.node === id && e.to.port === port);
const num = (p: Record<string, unknown>, k: string, d: number): number => (typeof p[k] === 'number' ? (p[k] as number) : d);

/** The Liquid 3D nodes of a level. */
export const liquidNodes = (g: GraphDoc): NodeInstance[] => g.nodes.filter((n) => n.type === LIQUID_TYPE && !n.bypass);

/** Nodes that can be put in a liquid: the ones Physics could move (they have a Motion socket). */
export const canBePutInLiquid = (node: NodeInstance, registry: Registry): boolean => canBePhysical(node, registry);

/** Whether the node has a 3D Model output (so the liquid can flow around it). */
export const hasModelOutput = (node: NodeInstance, registry: Registry): boolean => !!defOf(registry, node)?.outputs.model;

export interface InLiquid {
  liquid: NodeInstance;
  mode: LiquidMode;
  /** 0-based floating thing (floats / sinks) */
  index: number;
}

/** Is this object in a liquid, and how? */
export function liquidOf(g: GraphDoc, objId: string): InLiquid | null {
  for (const e of g.edges) {
    if (e.to.node === objId && e.to.port === MOTION_PORT) {
      const from = g.nodes.find((n) => n.id === e.from.node && n.type === LIQUID_TYPE);
      const m = from ? MOTION_OUT.exec(e.from.port) : null;
      if (from && m) {
        const index = Number(m[1]) - 1;
        const f = normalizeFloaters(from.params.floaters)[index];
        if (f) return { liquid: from, mode: f.heavy === 'sinks' ? 'sinks' : 'floats', index };
      }
    }
    if (e.from.node === objId && e.from.port === 'model') {
      const to = g.nodes.find((n) => n.id === e.to.node && n.type === LIQUID_TYPE && e.to.port === 'things');
      if (to) return { liquid: to, mode: 'around', index: -1 };
    }
  }
  return null;
}

/** Take floating thing `index` out of a Liquid 3D, with its wire; the later things move down one place (their wires too). */
function removeFloater(g: GraphDoc, liquidId: string, index: number): GraphDoc {
  const liquid = g.nodes.find((n) => n.id === liquidId);
  if (!liquid) return g;
  const list = normalizeFloaters(liquid.params.floaters);
  if (index < 0 || index >= list.length) return g;
  const no = index + 1;
  const edges: Edge[] = [];
  for (const e of g.edges) {
    const m = e.from.node === liquidId ? MOTION_OUT.exec(e.from.port) : null;
    if (m) {
      const k = Number(m[1]);
      if (k === no) continue;
      if (k > no) {
        edges.push({ ...e, from: { ...e.from, port: `motion${k - 1}` } });
        continue;
      }
    }
    edges.push(e);
  }
  return setParam({ ...g, edges }, liquidId, 'floaters', list.filter((_, i) => i !== index));
}

/** "Not in liquid": the object leaves whatever liquid it is in (its floating thing and Motion wire, or its Things in the liquid wire). */
export function takeOutOfLiquid(g: GraphDoc, objId: string): GraphDoc {
  const have = liquidOf(g, objId);
  if (!have) return g;
  if (have.mode === 'around') {
    const e = g.edges.find((x) => x.from.node === objId && x.from.port === 'model' && x.to.node === have.liquid.id && x.to.port === 'things');
    return e ? disconnect(g, e.id) : g;
  }
  return removeFloater(g, have.liquid.id, have.index);
}

/** Where the liquid's surface settles, roughly (scene y): the floor plus the liquid spread over the box. */
export function surfaceGuess(liquid: NodeInstance): number {
  const p = liquid.params as Record<string, unknown>;
  const floor = num(p, 'floorHeight', -1);
  const area = p.container === 'box' || p.container === undefined ? Math.max(0.25, num(p, 'boxWidth', 2) * num(p, 'boxDepth', 2)) : 16;
  return floor + (2.4 * num(p, 'amount', 1)) / area;
}

const LIQUID_FIT = 1.35;

/** The floating thing that matches what the object draws (a capsule or cylinder is a box of the same size). */
function floaterFor(obj: NodeInstance, mode: 'floats' | 'sinks'): FloaterSpec {
  const c = colliderFor(obj).spec;
  const pose = startPoseOf(obj);
  const r = c.shape === 'sphere' ? c.size[0] : c.shape === 'box' ? 0 : c.size[0];
  const size: [number, number, number] = c.shape === 'sphere' ? [c.size[0], 1, 1] : c.shape === 'box' ? [c.size[0], c.size[1], c.size[2]] : [2 * r, c.size[1] + (c.shape === 'capsule' ? 2 * r : 0), 2 * r];
  return { shape: c.shape === 'sphere' ? 'sphere' : 'box', size, pos: pose.pos, rot: pose.rot, heavy: mode === 'sinks' ? 'sinks' : 'floats' };
}

/** Put the object's picture under the liquid's (liquid on top, so the part below the surface is seen through it). */
function layerUnder(g: GraphDoc, registry: Registry, liquid: NodeInstance, obj: NodeInstance): GraphDoc {
  const liquidOut = { node: liquid.id, port: 'image' };
  const objOut = { node: obj.id, port: 'image' };
  if (!defOf(registry, obj)?.outputs.image) return g;
  const stack = g.edges.filter((e) => e.from.node === liquid.id && e.from.port === 'image').map((e) => g.nodes.find((n) => n.id === e.to.node)).find((n) => n?.type === STACK);
  if (stack) {
    if (g.edges.some((e) => e.to.node === stack.id && e.from.node === obj.id && e.from.port === 'image')) return g;
    const next = connect(g, registry, objOut, { node: stack.id, port: 'images' });
    // the new wire goes just before the liquid's, so the liquid stays on top
    const added = next.edges[next.edges.length - 1];
    const rest = next.edges.slice(0, -1);
    const at = rest.findIndex((e) => e.to.node === stack.id && e.from.node === liquid.id);
    if (at < 0) return next;
    return { ...next, edges: [...rest.slice(0, at), added, ...rest.slice(at)] };
  }
  const others = g.edges.filter((e) => e.from.node === liquid.id && e.from.port === 'image');
  const made = addNode(g, registry, STACK, { x: Math.max(liquid.x, obj.x) + 280, y: (liquid.y + obj.y) / 2 }, {});
  let next = connect(made.graph, registry, objOut, { node: made.node.id, port: 'images' });
  next = connect(next, registry, liquidOut, { node: made.node.id, port: 'images' });
  for (const e of others) {
    if (e.to.node === obj.id) continue;
    try {
      next = reconnect(disconnect(next, e.id), registry, { node: made.node.id, port: 'image' }, e, 'image');
    } catch {
      /* that consumer feeds the object: it keeps looking at the liquid itself */
    }
  }
  return next;
}

/** The liquid and the object look through one camera: the one either has (the liquid's wins); when neither has one a 3D Camera is made for both. */
function shareCamera(g: GraphDoc, registry: Registry, liquid: NodeInstance, obj: NodeInstance): GraphDoc {
  const wc = wireTo(g, liquid.id, 'camera');
  const oc = wireTo(g, obj.id, 'camera');
  const objHasCamera = 'camera' in (defOf(registry, obj)?.inputs ?? {});
  try {
    if (!wc && !oc && objHasCamera && registry.get('camera')) {
      const made = addNode(g, registry, 'camera', { x: Math.min(liquid.x, obj.x) - 300, y: (liquid.y + obj.y) / 2 }, LIQUID_CAMERA);
      const floor = num(liquid.params as Record<string, unknown>, 'floorHeight', -1);
      let next = setParam(setParam(made.graph, made.node.id, 'targetY', floor + 1), made.node.id, 'rig', 'orbit');
      next = connect(next, registry, { node: made.node.id, port: 'camera' }, { node: liquid.id, port: 'camera' });
      return connect(next, registry, { node: made.node.id, port: 'camera' }, { node: obj.id, port: 'camera' });
    }
    if (wc && !oc && objHasCamera) return connect(g, registry, wc.from, { node: obj.id, port: 'camera' });
    if (oc && !wc) return connect(g, registry, oc.from, { node: liquid.id, port: 'camera' });
  } catch {
    /* a camera that cannot be shared (a loop): leave both as they are */
  }
  return g;
}

export interface PutResult {
  graph: GraphDoc;
  liquidId: string;
  /** Said to the user: what was replaced or added on the way. */
  notes: string[];
}

/**
 * Put `objId` in a liquid. `liquidId` picks the Liquid 3D (null: the only one, or a new one next to the object when there is none).
 * Floats / Sinks replace the Physics wire of the object, when it has one (said in `notes`).
 */
export function putInLiquid(g: GraphDoc, registry: Registry, objId: string, mode: LiquidMode, liquidId: string | null = null): PutResult {
  const obj0 = g.nodes.find((n) => n.id === objId);
  if (!obj0 || !canBePutInLiquid(obj0, registry)) throw new Error('That object cannot be put in a liquid.');
  if (mode === 'around' && !hasModelOutput(obj0, registry)) throw new Error('This object has no 3D Model output, so the liquid cannot flow around it. Choose Floats or Sinks.');
  const notes: string[] = [];
  let next = takeOutOfLiquid(g, objId);
  let liquid = liquidId ? next.nodes.find((n) => n.id === liquidId && n.type === LIQUID_TYPE) : undefined;
  if (liquidId && !liquid) throw new Error('That liquid is not there any more.');
  if (!liquid) {
    const all = liquidNodes(next);
    if (all.length === 1) liquid = all[0];
    else if (all.length > 1) liquid = all[0];
  }
  if (!liquid) {
    const c = colliderFor(obj0).spec;
    const widest = Math.max(c.size[0] * (c.shape === 'sphere' ? 2 : 1), c.shape === 'box' ? c.size[2] : 0, 0.3);
    const box = Math.min(8, Math.max(2, widest * LIQUID_FIT));
    const made = addNode(next, registry, LIQUID_TYPE, { x: obj0.x - 360, y: obj0.y + 20 }, mode === 'around' ? { start: 'pour' } : { start: 'dam', amount: 3, boxWidth: box, boxDepth: box });
    next = made.graph;
    liquid = made.node;
    notes.push('Added a Liquid 3D.');
  }
  const L = liquid.id;
  if (mode === 'around') {
    // an object sized from the liquid's picture would make a loop (the liquid would depend on the object that depends on it): it takes its size from the canvas instead
    for (const e of next.edges.filter((x) => x.from.node === L && x.to.node === objId && x.to.port === 'size')) {
      next = disconnect(next, e.id);
      notes.push('The object no longer takes its size from the liquid.');
    }
    next = connect(next, registry, { node: objId, port: 'model' }, { node: L, port: 'things' });
  } else {
    const have = physicsOf(next, objId);
    if (have) {
      next = removeBodyOf(next, objId);
      notes.push('It was moved by Physics: the liquid moves it now.');
    }
    if (wireTo(next, objId, MOTION_PORT)) throw new Error("Another node already drives this object's Motion. Disconnect that wire first.");
    const lp = next.nodes.find((n) => n.id === L)!;
    const list = normalizeFloaters(lp.params.floaters);
    if (list.length >= MAX_FLOATERS) throw new Error(`A Liquid 3D holds at most ${MAX_FLOATERS} floating things.`);
    const f = floaterFor(obj0, mode);
    // start above the surface, inside the box, so that it drops in
    const p = lp.params as Record<string, unknown>;
    // the liquid simulates in its own space: an object in the scene is seen from where the liquid is placed
    f.pos = [f.pos[0] - num(p, 'posX', 0), f.pos[1] - num(p, 'posY', 0), f.pos[2] - num(p, 'posZ', 0)];
    const half = Math.max(0, halfHeight({ shape: f.shape, size: f.size }));
    const want = surfaceGuess(lp) + half + 0.35;
    const reach = (n: number, size: number) => Math.max(0, n / 2 - size);
    const bx = p.container === 'box' || p.container === undefined ? reach(num(p, 'boxWidth', 2), (f.shape === 'sphere' ? f.size[0] : f.size[0] / 2) + 0.05) : 1e3;
    const bz = p.container === 'box' || p.container === undefined ? reach(num(p, 'boxDepth', 2), (f.shape === 'sphere' ? f.size[0] : f.size[2] / 2) + 0.05) : 1e3;
    f.pos = [Math.max(-bx, Math.min(bx, f.pos[0])), Math.max(f.pos[1], want), Math.max(-bz, Math.min(bz, f.pos[2]))];
    next = setParam(next, L, 'floaters', [...list, f]);
    next = connect(next, registry, { node: L, port: `motion${list.length + 1}` }, { node: objId, port: MOTION_PORT });
  }
  const liq = next.nodes.find((n) => n.id === L)!;
  const obj = next.nodes.find((n) => n.id === objId)!;
  next = shareCamera(next, registry, liq, obj);
  next = layerUnder(next, registry, next.nodes.find((n) => n.id === L)!, next.nodes.find((n) => n.id === objId)!);
  return { graph: next, liquidId: L, notes };
}
