/**
 * Which of the 3D Modeler's two ways of working a node is in on the viewer: "edit" (dots, edges and the shape tools) or "object"
 * (the usual move / turn / size handles for the whole object). Not saved in the project: it is how the user is looking right now.
 * The viewer reads it to decide which of the two overlays to show, so they never show together.
 */
import { useSyncExternalStore } from 'react';

export type ModelerMode = 'edit' | 'object';

const modes = new Map<string, ModelerMode>();
const listeners = new Set<() => void>();

export const getModelerMode = (nodeId: string): ModelerMode => modes.get(nodeId) ?? 'edit';

export function setModelerMode(nodeId: string, mode: ModelerMode): void {
  if (getModelerMode(nodeId) === mode) return;
  modes.set(nodeId, mode);
  for (const l of listeners) l();
}

const subscribe = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function useModelerMode(nodeId: string | null | undefined): ModelerMode {
  return useSyncExternalStore(subscribe, () => (nodeId ? getModelerMode(nodeId) : 'edit'));
}
