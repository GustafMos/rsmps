import { useSyncExternalStore } from 'react';

/** Which screen of a Screen Wall is being edited (panel list and handles on the picture agree). Where you look, not work: no undo step. */
const chosen = new Map<string, string>();
const listeners = new Set<() => void>();

export function selectWallScreen(nodeId: string, screenId: string): void {
  if ((chosen.get(nodeId) ?? '') === screenId) return;
  if (screenId) chosen.set(nodeId, screenId);
  else chosen.delete(nodeId);
  for (const l of listeners) l();
}
export function useWallScreen(nodeId: string): string {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => chosen.get(nodeId) ?? '',
  );
}

/** "Free corners" in the Screen Wall tool row: each corner moves on its own (the screen may bend). Off: corners size the screen and keep its shape. Where you look, not work. */
const free = new Map<string, boolean>();
const freeListeners = new Set<() => void>();
export function setWallFreeCorners(nodeId: string, on: boolean | undefined): void {
  if (free.get(nodeId) === on) return;
  if (on === undefined) free.delete(nodeId);
  else free.set(nodeId, on);
  for (const l of freeListeners) l();
}
/** The person's choice for this node, or undefined (then a hand-placed screen keeps its shape, a screen found in a photo has free corners). */
export function useWallFreeCorners(nodeId: string): boolean | undefined {
  return useSyncExternalStore(
    (fn) => {
      freeListeners.add(fn);
      return () => freeListeners.delete(fn);
    },
    () => free.get(nodeId),
  );
}
