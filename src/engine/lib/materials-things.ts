/**
 * Simulate Materials, "Things in the way": the tick list makes REAL wires, from each ticked object's 3D Model output into the Things in the
 * way socket of the simulation (the socket takes any number of wires), in one undo step. A node is only affected by what is wired into it:
 * nothing here is global. Unticking takes the wire away. Pure functions on one graph level.
 */
import type { Registry } from '../define';
import { defOf } from '../group';
import { connect, connectError, disconnect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';

export const SIM_TYPE = 'simulate-materials';
export const THINGS_PORT = 'things';
/** Node types that make a 3D shape the material can meet. */
const SOLIDS = new Set(['object-3d', 'model-3d', 'modeler-3d', 'sculpt-3d', 'terrain-model']);

/** The nodes of a level that can be put in the way: the 3D Objects and 3D Models. */
export const thingNodes = (g: GraphDoc, registry: Registry): NodeInstance[] => g.nodes.filter((n) => SOLIDS.has(n.type) && !!defOf(registry, n)?.outputs.model);

const wireOf = (g: GraphDoc, objId: string, simId: string) => g.edges.find((e) => e.from.node === objId && e.from.port === 'model' && e.to.node === simId && e.to.port === THINGS_PORT);

export interface ThingRow {
  id: string;
  /** true: wired into this simulation. */
  on: boolean;
  /** false: wiring it would make a loop (the object depends on this simulation). */
  can: boolean;
}

/** An object that takes its size from this simulation's picture (Size from) would make a loop: that one wire is cut first. */
function withoutSizeLoop(g: GraphDoc, objId: string, simId: string): GraphDoc {
  const loops = g.edges.filter((e) => e.from.node === simId && e.to.node === objId && e.to.port === 'size');
  return loops.length ? { ...g, edges: g.edges.filter((e) => !loops.includes(e)) } : g;
}

const wireable = (g: GraphDoc, registry: Registry, objId: string, simId: string): boolean => !connectError(withoutSizeLoop(g, objId, simId), registry, { node: objId, port: 'model' }, { node: simId, port: THINGS_PORT });

export function thingRows(g: GraphDoc, registry: Registry, simId: string): ThingRow[] {
  return thingNodes(g, registry).map((n) => ({ id: n.id, on: !!wireOf(g, n.id, simId), can: !!wireOf(g, n.id, simId) || wireable(g, registry, n.id, simId) }));
}

/** Tick / untick: wire (or unwire) these objects. Objects that cannot be wired (a loop) are skipped. */
export function setThings(g: GraphDoc, registry: Registry, simId: string, objIds: readonly string[], on: boolean): GraphDoc {
  let next = g;
  for (const id of objIds) {
    const have = wireOf(next, id, simId);
    if (on && !have) {
      if (!wireable(next, registry, id, simId)) continue;
      next = connect(withoutSizeLoop(next, id, simId), registry, { node: id, port: 'model' }, { node: simId, port: THINGS_PORT });
    } else if (!on && have) next = disconnect(next, have.id);
  }
  return next;
}
