/** A tiny channel from the inspector to the on-picture handles: "switch the handles to Pivot" (the Move pivot button of the Pivot section). */
type Listener = (mode: 'pivot') => void;
const listeners = new Set<Listener>();

export function requestGizmoMode(mode: 'pivot'): void {
  for (const l of listeners) l(mode);
}

export function onGizmoModeRequest(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
