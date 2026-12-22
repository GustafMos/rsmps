/**
 * While something else (Forget relay) rewrites a node's room, the room installers (crowdRooms.ts, wallRooms.ts) must not make one too.
 * `holdRooms` marks nodes as taken and bumps their generation, so a room that was already being made for them is thrown away on arrival.
 */
import { useSyncExternalStore } from 'react';

const held = new Map<string, number>();
const gens = new Map<string, number>();
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of [...listeners]) l();
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** Take the nodes; call the result to give them back. */
export function holdRooms(ids: readonly string[]): () => void {
  for (const id of ids) {
    held.set(id, (held.get(id) ?? 0) + 1);
    gens.set(id, (gens.get(id) ?? 0) + 1);
  }
  emit();
  return () => {
    for (const id of ids) {
      const n = (held.get(id) ?? 1) - 1;
      if (n > 0) held.set(id, n);
      else held.delete(id);
    }
    emit();
  };
}

export const roomHeld = (nodeId: string): boolean => held.has(nodeId);
/** Changes every time a node is taken: a room asked for before that is stale. */
export const roomGen = (nodeId: string): number => gens.get(nodeId) ?? 0;
export const useRoomHeld = (nodeId: string): boolean => useSyncExternalStore(subscribe, () => roomHeld(nodeId));
