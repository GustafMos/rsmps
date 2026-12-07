import { createStore } from './createStore';
import type { Editor } from './editor';

/** Per-node body view state: which params are pinned on the node and whether the full list is expanded. */
const KEY = 'rsmps.ui.pins';

interface NodeViewState {
  /** Explicit pinned params per node id; absent = the default heuristic (first rows). */
  pins: Record<string, string[]>;
  expanded: Record<string, boolean>;
  /** Show every bundle socket (the vector socket of an X / Y / Z group) on the nodes: on while a vector wire is being placed by tapping. */
  bundles: boolean;
  /** While a wire is being dragged: hidden inputs that opened because the wire came close (node id -> ports). Never saved. */
  near: Record<string, string[]>;
  /** While a wire is being dragged: nodes that can take it (outlined). Never saved. */
  accepts: string[];
}

function load(): Record<string, string[]> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}

export const nodeViewStore = createStore<NodeViewState>({ pins: load(), expanded: {}, bundles: false, near: {}, accepts: [] });

/** Turn one setting's row and dot on (or off) for a node. Saved in the project, one undo step. */
export function setPin(ed: Editor, nodeId: string, key: string, on: boolean, current: string[]): void {
  const set = new Set(current);
  on ? set.add(key) : set.delete(key);
  ed.setNode(nodeId, { pins: [...set] });
}

export function showBundleSockets(on: boolean): void {
  if (nodeViewStore.get().bundles !== on) nodeViewStore.set((s) => ({ ...s, bundles: on }));
}

/** "Show all inputs" on or off for a node. Saved in the project, one undo step. */
export function setShowAll(ed: Editor, nodeId: string, on: boolean): void {
  ed.setNode(nodeId, { showAll: on });
}

/** A wire is being dragged: which nodes can take it, and which hidden inputs opened because it came close. Cheap: only writes when something changed. */
export function setWireHints(accepts: string[], near: Record<string, string[]>): void {
  const s = nodeViewStore.get();
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  const ka = Object.keys(near);
  const kb = Object.keys(s.near);
  if (same(accepts, s.accepts) && same(ka, kb) && ka.every((k) => same(near[k], s.near[k]))) return;
  nodeViewStore.set((v) => ({ ...v, accepts, near }));
}
export function clearWireHints(): void {
  const s = nodeViewStore.get();
  if (s.accepts.length || Object.keys(s.near).length) nodeViewStore.set((v) => ({ ...v, accepts: [], near: {} }));
}
