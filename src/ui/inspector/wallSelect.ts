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
