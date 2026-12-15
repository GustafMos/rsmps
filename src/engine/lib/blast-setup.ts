/**
 * "Blows these away": one-step set-up that makes REAL wires for an Explosion 3D's tick list. Ticking an object does what you would do by hand,
 * in one undo step: the object falls under Physics (the Physics node of the level, made when there is none) and the explosion's Blast output is
 * wired into that Physics node's Explosion input. Unticking takes the object out of Physics again (and the Blast wire goes when the Physics
 * node has no object left). One blast per Physics node. Pure functions on one graph level.
 */
import type { Registry } from '../define';
import { connect, disconnect } from '../graph';
import type { Edge, GraphDoc, NodeInstance } from '../types';
import { canBePhysical, makePhysical, physicsOf, removeBodyOf } from './physics/objects';
import { normalizeBodies } from './physics/sim';

export const BLAST_TYPE = 'explosion-3d';

const wireTo = (g: GraphDoc, id: string, port: string): Edge | undefined => g.edges.find((e) => e.to.node === id && e.to.port === port);

/** The objects an explosion can blow away: 3D Objects (and the other things physics can move). */
export const blastObjects = (g: GraphDoc, registry: Registry): NodeInstance[] => g.nodes.filter((n) => n.type === 'object-3d' && canBePhysical(n, registry));

/** The Explosion 3D wired into the Physics node that moves this object, or null. */
export function explosionOf(g: GraphDoc, objId: string): NodeInstance | null {
  const have = physicsOf(g, objId);
  const e = have ? wireTo(g, have.phys.id, 'blast') : undefined;
  return (e && g.nodes.find((n) => n.id === e.from.node && n.type === BLAST_TYPE)) || null;
}

export interface BlastRow {
  id: string;
  /** 'yes': blown by this explosion; 'other': by another one (named in `other`); 'no'. */
  state: 'yes' | 'other' | 'no';
  other: string | null;
}

export function blastRows(g: GraphDoc, registry: Registry, explosionId: string, nameOf: (n: NodeInstance) => string): BlastRow[] {
  return blastObjects(g, registry).map((n) => {
    const b = explosionOf(g, n.id);
    return { id: n.id, state: !b ? 'no' : b.id === explosionId ? 'yes' : 'other', other: b && b.id !== explosionId ? nameOf(b) : null };
  });
}

/** Tick (or, switching from another explosion, move): `objId` falls under Physics and is blown away by explosion `explosionId`. */
export function setBlastObject(g: GraphDoc, registry: Registry, explosionId: string, objId: string, on: boolean): GraphDoc {
  const boom = g.nodes.find((n) => n.id === explosionId && n.type === BLAST_TYPE);
  const obj = g.nodes.find((n) => n.id === objId);
  if (!on) {
    const have = physicsOf(g, objId);
    if (!have) return g;
    let next = removeBodyOf(g, objId);
    if (!normalizeBodies(next.nodes.find((n) => n.id === have.phys.id)?.params.bodies).length) {
      const e = wireTo(next, have.phys.id, 'blast');
      if (e) next = disconnect(next, e.id);
    }
    return next;
  }
  if (!boom || !obj || !canBePhysical(obj, registry)) throw new Error('That object cannot be blown away.');
  let next = g;
  let physId = physicsOf(next, objId)?.phys.id;
  if (!physId) {
    // a new object joins the Physics node of an explosion that is already wired, so one blast moves them all
    const made = makePhysical(next, registry, objId, 'falls');
    next = made.graph;
    physId = made.physId;
  }
  const old = wireTo(next, physId, 'blast');
  if (old && old.from.node === explosionId) return next;
  if (old) next = disconnect(next, old.id);
  return connect(next, registry, { node: explosionId, port: 'blast' }, { node: physId, port: 'blast' });
}

/** Every unticked object at once. */
export function setAllBlastObjects(g: GraphDoc, registry: Registry, explosionId: string, objIds: readonly string[], on: boolean): GraphDoc {
  let next = g;
  for (const id of objIds) next = setBlastObject(next, registry, explosionId, id, on);
  return next;
}

