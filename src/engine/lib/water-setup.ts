/**
 * "Things in the water": one-step set-up that makes REAL wires, from either side (the Water Surface's tick list and a 3D Object's
 * "Drop into water" choice). A water only affects what it is wired to, so ticking an object does what you would do by hand, in one undo step:
 *   - the object falls under Physics (the Physics node of the level, made when there is none),
 *   - the Water is wired into that Physics node (Physics hands it to every object it moves through their Motion wires),
 *   - the object is lifted above the surface when it starts too low, so that it drops in with a splash,
 *   - the object's picture is stacked over the water's (a Stack Layers node, made when there is none), and both use one camera.
 * Unticking takes the object out of Physics again (and the Water wire goes when the Physics node has no object left).
 * Pure functions on one graph level.
 */
import type { Registry } from '../define';
import { defOf } from '../group';
import { addNode, connect, reconnect, disconnect, setParam } from '../graph';
import type { Edge, GraphDoc, NodeInstance } from '../types';
import { canBePhysical, halfHeight, makePhysical, physicsOf, removeBodyOf, updateBody } from './physics/objects';
import { normalizeBodies } from './physics/sim';

export const WATER_TYPE = 'water-surface';
const STACK = 'stack';
/** The lowest point of a falling object starts at least this far above the highest wave, so there is a fall to see. */
const DROP_GAP = 1.0;
const WATER_CAMERA = { projection: 'perspective', fov: 40, elevation: 10, distance: 8 };

const wireTo = (g: GraphDoc, id: string, port: string): Edge | undefined => g.edges.find((e) => e.to.node === id && e.to.port === port);

/** The Water Surface nodes of a level. */
export const waterNodes = (g: GraphDoc): NodeInstance[] => g.nodes.filter((n) => n.type === WATER_TYPE && !n.bypass);

/** Objects that can be dropped into water: 3D Objects (the ones physics can move and that draw themselves in the water). */
export const waterObjects = (g: GraphDoc, registry: Registry): NodeInstance[] => g.nodes.filter((n) => n.type === 'object-3d' && canBePhysical(n, registry));

/** The Water Surface wired into the Physics node that moves this object, or null. */
export function waterOf(g: GraphDoc, objId: string): NodeInstance | null {
  const have = physicsOf(g, objId);
  const e = have ? wireTo(g, have.phys.id, 'water') : undefined;
  return (e && g.nodes.find((n) => n.id === e.from.node && n.type === WATER_TYPE)) || null;
}

export interface WaterRow {
  id: string;
  /** 'yes': in this water; 'other': in another water (named in `other`); 'no'. */
  state: 'yes' | 'other' | 'no';
  other: string | null;
}

export function waterRows(g: GraphDoc, registry: Registry, waterId: string, nameOf: (n: NodeInstance) => string): WaterRow[] {
  return waterObjects(g, registry).map((n) => {
    const w = waterOf(g, n.id);
    return { id: n.id, state: !w ? 'no' : w.id === waterId ? 'yes' : 'other', other: w && w.id !== waterId ? nameOf(w) : null };
  });
}

/** Put the object's picture over the water's: into the Stack that already holds the water, else into a new one that takes the water's place. */
function layerOver(g: GraphDoc, registry: Registry, water: NodeInstance, obj: NodeInstance): GraphDoc {
  const waterOut = { node: water.id, port: 'image' };
  const objOut = { node: obj.id, port: 'image' };
  let stack = g.edges.filter((e) => e.from.node === water.id && e.from.port === 'image').map((e) => g.nodes.find((n) => n.id === e.to.node)).find((n) => n?.type === STACK);
  if (stack) {
    if (g.edges.some((e) => e.to.node === stack!.id && e.from.node === obj.id && e.from.port === 'image')) return g;
    return connect(g, registry, objOut, { node: stack.id, port: 'images' });
  }
  const others = g.edges.filter((e) => e.from.node === water.id && e.from.port === 'image');
  let next = g;
  const made = addNode(next, registry, STACK, { x: Math.max(water.x, obj.x) + 280, y: (water.y + obj.y) / 2 }, {});
  next = made.graph;
  stack = made.node;
  next = connect(next, registry, waterOut, { node: stack.id, port: 'images' });
  next = connect(next, registry, objOut, { node: stack.id, port: 'images' });
  // whatever showed the water now shows the water with the object on it
  for (const e of others) {
    if (e.to.node === obj.id) continue; // (the object sized from the water stays as it is)
    try {
      const moved = reconnect(disconnect(next, e.id), registry, { node: stack.id, port: 'image' }, e, 'image');
      next = moved;
    } catch {
      /* that consumer feeds the object: it keeps looking at the water itself */
    }
  }
  return next;
}

/**
 * The water and the object look through one camera: the one either already has (the water's wins). When neither has one, a 3D Camera is
 * made and wired to both, looking at the water from a little above, so that the fall and the splash are in view (the built-in cameras
 * of the water and of an object frame them differently).
 */
function shareCamera(g: GraphDoc, registry: Registry, water: NodeInstance, obj: NodeInstance): GraphDoc {
  let wc = wireTo(g, water.id, 'camera');
  const oc = wireTo(g, obj.id, 'camera');
  try {
    if (!wc && !oc && registry.get('camera')) {
      const made = addNode(g, registry, 'camera', { x: Math.min(water.x, obj.x) - 300, y: (water.y + obj.y) / 2 }, WATER_CAMERA);
      const level = (water.params as Record<string, number>).level ?? -1;
      let next = setParam(setParam(made.graph, made.node.id, 'targetY', level + 0.9), made.node.id, 'rig', 'orbit');
      next = connect(next, registry, { node: made.node.id, port: 'camera' }, { node: water.id, port: 'camera' });
      return connect(next, registry, { node: made.node.id, port: 'camera' }, { node: obj.id, port: 'camera' });
    }
    wc = wireTo(g, water.id, 'camera');
    if (wc && !oc && 'camera' in (defOf(registry, obj)?.inputs ?? {})) return connect(g, registry, wc.from, { node: obj.id, port: 'camera' });
    if (oc && !wc) return connect(g, registry, oc.from, { node: water.id, port: 'camera' });
  } catch {
    /* a camera that cannot be shared (a loop): leave both as they are */
  }
  return g;
}

/** Tick: drop `objId` into the water `waterId`. */
export function dropIntoWater(g: GraphDoc, registry: Registry, objId: string, waterId: string): GraphDoc {
  const water = g.nodes.find((n) => n.id === waterId && n.type === WATER_TYPE);
  const obj0 = g.nodes.find((n) => n.id === objId);
  if (!water || !obj0 || !canBePhysical(obj0, registry)) throw new Error('That object cannot be dropped into water.');
  let next = g;
  let phys = physicsOf(next, objId)?.phys;
  if (!phys) {
    const made = makePhysical(next, registry, objId, 'falls');
    next = made.graph;
    phys = next.nodes.find((n) => n.id === made.physId)!;
  }
  const index = physicsOf(next, objId)!.index;
  next = connect(next, registry, { node: water.id, port: 'water' }, { node: phys.id, port: 'water' });
  // lift a body that starts too low (a default object stands at the water's level), so it falls in
  const bodies = normalizeBodies(next.nodes.find((n) => n.id === phys!.id)!.params.bodies);
  const b = bodies[index];
  if (b && b.kind === 'dynamic') {
    const wp = water.params as Record<string, number>;
    const top = (wp.level ?? -1) + 0.5 * Math.max(0, (wp.waveHeight ?? 1)) * 0.8;
    const want = top + DROP_GAP + halfHeight(b);
    if (b.pos[1] < want) {
      bodies[index] = { ...b, pos: [b.pos[0], want, b.pos[2]] };
      next = setParam(next, phys.id, 'bodies', bodies);
    }
  }
  const obj = next.nodes.find((n) => n.id === objId)!;
  next = shareCamera(next, registry, water, obj);
  return layerOver(next, registry, next.nodes.find((n) => n.id === waterId)!, obj);
}

/** "Not in water" (from the object's Physics settings): cut the Water wire of the Physics node that moves it; it keeps falling, now onto the normal floor. */
export function cutWater(g: GraphDoc, objId: string): GraphDoc {
  const have = physicsOf(g, objId);
  const e = have ? wireTo(g, have.phys.id, 'water') : undefined;
  return e ? disconnect(g, e.id) : g;
}

/** Untick: the object leaves physics (and so the water). The Water wire goes too when no object is left in that Physics node. */
export function takeOutOfWater(g: GraphDoc, registry: Registry, objId: string): GraphDoc {
  const have = physicsOf(g, objId);
  if (!have) return g;
  let next = removeBodyOf(g, objId);
  if (!normalizeBodies(next.nodes.find((n) => n.id === have.phys.id)?.params.bodies).length) {
    const e = wireTo(next, have.phys.id, 'water');
    if (e) next = disconnect(next, e.id);
  }
  return next;
}


/** Does this object sink (true) or float (false) in water? Read from its body's `sinks` field. */
export function sinksOf(g: GraphDoc, objId: string): boolean {
  const have = physicsOf(g, objId);
  return !!have && normalizeBodies(have.phys.params.bodies)[have.index]?.sinks === true;
}

/** "Floats / Sinks" for one object: writes the `sinks` field of its body (one graph change, so one undo step). */
export function setSinks(g: GraphDoc, objId: string, sinks: boolean): GraphDoc {
  const have = physicsOf(g, objId);
  return have ? updateBody(g, have.phys.id, have.index, { sinks }) : g;
}

/** The water an object would be put in by "Put in water": the one it is in, else the first Water Surface of the level, else none yet. */
export function waterToUse(g: GraphDoc, objId: string): NodeInstance | null {
  return waterOf(g, objId) ?? waterNodes(g)[0] ?? null;
}

/**
 * "Put in water": the same wiring as the tick list, plus a Water Surface when the level has none (made beside the object, so it is
 * visible and can be deleted or moved like any node). Returns the new graph. One graph change, so one undo step.
 */
export function putInWater(g: GraphDoc, registry: Registry, objId: string): GraphDoc {
  const obj = g.nodes.find((n) => n.id === objId);
  if (!obj || !canBePhysical(obj, registry)) throw new Error('That object cannot be put in water.');
  let next = g;
  let water = waterToUse(next, objId);
  if (!water) {
    const made = addNode(next, registry, WATER_TYPE, { x: obj.x - 300, y: obj.y + 200 }, {});
    next = made.graph;
    water = made.node;
  }
  return dropIntoWater(next, registry, objId, water.id);
}
