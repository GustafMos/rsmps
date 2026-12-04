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

/**
 * The transform keys (G / M, R, S: see shortcuts.ts and keyOp.ts): "start this operation on the selected object". Whoever owns an
 * object with handles (the 3D handles, the 2D Transform node) listens; the first listener that takes it returns true. A higher
 * `priority` is asked first. No listener at all means nothing placeable is selected.
 */
export type KeyOpKind = 'move' | 'turn' | 'size';
type KeyHandler = (kind: KeyOpKind) => boolean;
const keyHandlers = new Set<{ fn: KeyHandler; priority: number }>();

export function requestKeyOp(kind: KeyOpKind): boolean {
  for (const h of [...keyHandlers].sort((a, b) => b.priority - a.priority)) if (h.fn(kind)) return true;
  return false;
}

export function onKeyOpRequest(fn: KeyHandler, priority = 0): () => void {
  const h = { fn, priority };
  keyHandlers.add(h);
  return () => keyHandlers.delete(h);
}
