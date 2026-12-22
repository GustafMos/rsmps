/**
 * "Things in the fire" / "Things in the blast": the tick list of a Smoke & Fire 3D or an Explosion 3D. Every 3D object that is wired into the same 3D Scene as the fire is a row;
 * ticking it makes a REAL wire from its 3D Model to the fire's "Things in the fire" input (so the smoke flows round it), unticking removes
 * that wire. Pure functions on one graph level; the editor runs each as one undo step.
 */
import type { Registry } from '../define';
import { connect, disconnect } from '../graph';
import type { Edge, GraphDoc } from '../types';
import { sceneOf } from './scene-setup';

/** The gas nodes that have a "things" input. */
export const GAS_THING_TYPES: readonly string[] = ['smoke-fire-3d', 'explosion-3d'];
const isGas = (n: { type: string }): boolean => GAS_THING_TYPES.includes(n.type);
export const THINGS_PORT = 'things';
/** Models that are gas or light, not solid things: never listed. */
const NOT_THINGS: readonly string[] = ['smoke-fire-3d', 'explosion-3d', 'fog-3d', 'fog-from-points', 'liquid-3d', 'scene-3d'];

export interface FireThingRow {
  id: string;
  /** 'yes': wired into the fire's things; 'no'. */
  state: 'yes' | 'no';
}

const thingEdges = (g: GraphDoc, fireId: string, objId: string): Edge[] => g.edges.filter((e) => e.to.node === fireId && e.to.port === THINGS_PORT && e.from.node === objId);

/** The 3D Scene the fire is in (null when it is not in one). */
export const fireSceneOf = (g: GraphDoc, fireId: string): string | null => (g.nodes.find((n) => n.id === fireId && isGas(n)) ? sceneOf(g, fireId) : null);

/** The nodes wired into the same 3D Scene `models` as the fire, with whether each is a thing in the fire. Empty when the fire is not in a scene. */
export function fireThingRows(g: GraphDoc, _registry: Registry, fireId: string): FireThingRow[] {
  const scene = fireSceneOf(g, fireId);
  if (!scene) return [];
  const seen = new Set<string>();
  const rows: FireThingRow[] = [];
  for (const e of g.edges) {
    if (e.to.node !== scene || e.to.port !== 'models' || e.from.node === fireId || seen.has(e.from.node)) continue;
    const n = g.nodes.find((x) => x.id === e.from.node);
    if (!n || NOT_THINGS.includes(n.type)) continue;
    seen.add(n.id);
    rows.push({ id: n.id, state: thingEdges(g, fireId, n.id).length ? 'yes' : 'no' });
  }
  return rows;
}

/** Tick / untick: wire (or unwire) the object's 3D Model into the fire's "Things in the fire". Other graphs levels and unknown ids are left as they are. */
export function setFireThing(g: GraphDoc, registry: Registry, fireId: string, objId: string, on: boolean): GraphDoc {
  const fire = g.nodes.find((n) => n.id === fireId && isGas(n));
  const obj = g.nodes.find((n) => n.id === objId);
  if (!fire || !obj) return g;
  const have = thingEdges(g, fireId, objId);
  if (!on) return have.reduce((acc, e) => disconnect(acc, e.id), g);
  if (have.length) return g;
  const scene = sceneOf(g, fireId);
  const via = scene ? g.edges.find((e) => e.from.node === objId && e.to.node === scene && e.to.port === 'models') : undefined;
  return connect(g, registry, via ? via.from : { node: objId, port: 'model' }, { node: fireId, port: THINGS_PORT });
}
