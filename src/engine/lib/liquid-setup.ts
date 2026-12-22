/**
 * "Put in liquid": one-step set-up that makes REAL wires, from a 3D Object's settings (see ui/inspector/ObjectLiquid.tsx).
 *   - Floats / Sinks: the Liquid 3D gets a floating thing shaped like the object (its `floaters` setting), and the Liquid's `Thing N`
 *     Motion output is wired into the object's Motion input, the same socket Physics uses. The liquid carries the object up and down.
 *   - Liquid flows around it: the object's 3D Model output is wired into the Liquid's Things in the liquid, so the liquid goes around it.
 * With one Liquid 3D in the project it is used, with several the caller picks one, with none one is added next to the object.
 * The object's picture is layered under the liquid's (a Stack Layers node, made when there is none) and both look through one camera.
 *   - Rain on it (3D Object, 3D Modeler, 3D Scene; `rainOn`): a Liquid 3D that rains over the models, which are wired into its Things in the
 *     liquid, and into a 3D Scene together with it.
 * All pure functions on one graph level; the editor runs one as one undo step.
 */
import { MOTION_PORT, type Registry } from '../define';
import { addNode, connect, reconnect, disconnect, setParam } from '../graph';
import { defOf } from '../group';
import type { Edge, GraphDoc, ModelValue, NodeInstance } from '../types';
import { putInScene, sceneOf } from './scene-setup';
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

/* ---- Rain on it ------------------------------------------------------------------------------------------------------------ */

const RAIN_NODES: readonly string[] = ['object-3d', 'modeler-3d', 'scene-3d'];
/** What feeds a 3D Scene without being a thing rain can land on. */
const NOT_THINGS: readonly string[] = [LIQUID_TYPE, 'smoke-fire-3d', 'explosion-3d', 'fog-3d', 'fog-from-points'];

export const canRainOn = (node: NodeInstance | undefined): boolean => !!node && RAIN_NODES.includes(node.type);

type Source = { node: string; port: string };

/** The model wires rain would land on: a scene's models, those of the scene this object is already in, else the object's own. */
export function rainTargets(g: GraphDoc, id: string): { sources: Source[]; sceneId: string | null } {
  const node = g.nodes.find((n) => n.id === id);
  if (!node || !canRainOn(node)) return { sources: [], sceneId: null };
  const sceneId = node.type === 'scene-3d' ? id : sceneOf(g, id);
  if (!sceneId) return { sources: [{ node: id, port: 'model' }], sceneId: null };
  const sources = g.edges.filter((e) => e.to.node === sceneId && e.to.port === 'models' && !NOT_THINGS.includes(g.nodes.find((n) => n.id === e.from.node)?.type ?? '')).map((e) => ({ node: e.from.node, port: e.from.port }));
  return { sources, sceneId };
}

export interface Bounds {
  min: [number, number, number];
  max: [number, number, number];
}

/** The box around every part of these models, in scene units (null: nothing to measure). */
export function boundsOfModels(models: readonly (ModelValue | null | undefined)[]): Bounds | null {
  const min: Bounds['min'] = [Infinity, Infinity, Infinity];
  const max: Bounds['max'] = [-Infinity, -Infinity, -Infinity];
  for (const model of models) {
    for (const part of model?.parts ?? []) {
      const m = part.matrix;
      if (!part.mesh.triangleCount || m.length < 16) continue;
      const bb = part.mesh.bounds;
      for (let c = 0; c < 8; c++) {
        const p = [c & 1 ? bb.max[0] : bb.min[0], c & 2 ? bb.max[1] : bb.min[1], c & 4 ? bb.max[2] : bb.min[2]];
        for (let a = 0; a < 3; a++) {
          const v = m[a] * p[0] + m[4 + a] * p[1] + m[8 + a] * p[2] + m[12 + a];
          min[a] = Math.min(min[a], v);
          max[a] = Math.max(max[a], v);
        }
      }
    }
  }
  return min.every(Number.isFinite) && max.every(Number.isFinite) ? { min, max } : null;
}

/** When the models could not be measured: guessed from the objects' settings. */
function guessBounds(g: GraphDoc, sources: readonly Source[]): Bounds {
  const min: Bounds['min'] = [Infinity, Infinity, Infinity];
  const max: Bounds['max'] = [-Infinity, -Infinity, -Infinity];
  for (const s of sources) {
    const n = g.nodes.find((x) => x.id === s.node)!;
    const pos = startPoseOf(n).pos;
    const half = n.type === 'object-3d' ? Math.max(...colliderFor(n).spec.size.slice(0, colliderFor(n).spec.shape === 'box' ? 3 : 1)) / (colliderFor(n).spec.shape === 'box' ? 2 : 1) : 1;
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a], pos[a] - half);
      max[a] = Math.max(max[a], pos[a] + half);
    }
  }
  return { min, max };
}

const clip = (v: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, v)) * 100) / 100;

/** The Liquid 3D settings that rain over a box of models: wider than them all round, so it is not a column, starting above their top. */
export function rainParams(b: Bounds): Record<string, unknown> {
  const floor = clip(b.min[1] - 0.3, -50, 50);
  return {
    start: 'rain',
    // a little wind, away from the viewer: the drops also hit what stands upright
    slant: 15,
    slantDir: 0,
    // clear water: the plain Water look is too blue and solid for small drops
    look: 'custom',
    color: [0.76, 0.86, 0.96, 1],
    clarity: 1,
    glossiness: 1,
    thickness: 0,
    container: 'none',
    floorHeight: floor,
    pourHeight: clip(b.max[1] - floor + 0.7, 0.3, 10),
    pourX: clip((b.min[0] + b.max[0]) / 2, -10, 10),
    pourZ: clip((b.min[2] + b.max[2]) / 2, -10, 10),
    boxWidth: clip((b.max[0] - b.min[0]) * 1.3 + 0.3, 0.5, 8),
    boxDepth: clip((b.max[2] - b.min[2]) * 1.3 + 0.3, 0.5, 8),
  };
}

/**
 * "Rain on it": rain over the model(s), wired into the liquid and, with the liquid, into their 3D Scene (made, with a Sky, when there is none).
 * What is wired already is left alone, so pressing it again adds nothing. `bounds` is what the models measure (null: guessed).
 */
export function rainOn(g: GraphDoc, registry: Registry, id: string, bounds: Bounds | null = null): { graph: GraphDoc; liquidId: string; notes: string[] } {
  const found = rainTargets(g, id);
  if (!found.sources.length) throw new Error('Wire a 3D model into this 3D Scene first.');
  let next = g;
  let sceneId = found.sceneId;
  let sources = found.sources;
  const notes: string[] = [];
  if (!sceneId) {
    // an object sized from a scene's picture would make a loop once it is in that scene: it takes its size from the canvas instead
    for (const e of next.edges.filter((x) => x.to.node === id && x.to.port === 'size' && next.nodes.find((n) => n.id === x.from.node)?.type === 'scene-3d')) next = disconnect(next, e.id);
    const r = putInScene(next, registry, id);
    next = r.graph;
    sceneId = r.sceneId;
    sources = rainTargets(next, sceneId).sources;
    // clear water is seen by what it mirrors: a new scene gets a Sky (a scene the person made keeps its own light)
    const scene = next.nodes.find((n) => n.id === sceneId)!;
    if (registry.get('sky') && !next.edges.some((e) => e.to.node === sceneId && e.to.port === 'sky')) {
      const sky = addNode(next, registry, 'sky', { x: scene.x - 320, y: scene.y - 260 }, { sky: 'studio' });
      next = connect(sky.graph, registry, { node: sky.node.id, port: 'sky' }, { node: sceneId, port: 'sky' });
      notes.push('Added a Sky, so the drops have something to mirror.');
    }
  }
  const into = (src: Source, to: string) => next.edges.some((e) => e.from.node === src.node && e.from.port === src.port && e.to.node === to && e.to.port === 'things');
  let liquid = liquidNodes(next).find((l) => l.params.start === 'rain' && (sources.some((s) => into(s, l.id)) || next.edges.some((e) => e.from.node === l.id && e.from.port === 'model' && e.to.node === sceneId)));
  if (!liquid) {
    const at = next.nodes.find((n) => n.id === sources[0].node)!;
    const made = addNode(next, registry, LIQUID_TYPE, { x: at.x, y: at.y + 260 }, rainParams(bounds ?? guessBounds(next, sources)));
    next = made.graph;
    liquid = made.node;
    notes.push('Added rain over your model. Press play.');
  }
  const L = liquid.id;
  for (const s of sources) if (!into(s, L)) next = connect(next, registry, s, { node: L, port: 'things' });
  if (!next.edges.some((e) => e.from.node === L && e.from.port === 'model' && e.to.node === sceneId)) next = connect(next, registry, { node: L, port: 'model' }, { node: sceneId, port: 'models' });
  return { graph: next, liquidId: L, notes };
}
