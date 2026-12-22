/**
 * The settings Stack Layers keeps for each layer: `params.layers[i]` belongs to wire i of Layers (0 = the bottom). Only what the user
 * changed is stored. When wires are reordered or removed the editor moves the settings with their wire (`reconcileStackLayers`, on every edit).
 */
import { wiresInto } from '../graph';
import type { GraphDoc } from '../types';
import { STACK_BLEND_MODES, type StackBlendMode } from './blend-modes';

export const STACK_ID = 'stack';

export interface LayerSettings {
  blend?: StackBlendMode;
  /** Absent = the node's Upper opacity (the bottom layer: full). */
  opacity?: number;
  hidden?: boolean;
}

/** Whatever a file holds, as a list of clean entries (null = nothing set for that wire). */
export function readLayers(raw: unknown): (LayerSettings | null)[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((x) => {
    if (!x || typeof x !== 'object') return null;
    const { blend, opacity, hidden } = x as Record<string, unknown>;
    const out: LayerSettings = {};
    if (blend !== 'normal' && STACK_BLEND_MODES.some((m) => m.value === blend)) out.blend = blend as StackBlendMode;
    if (typeof opacity === 'number' && Number.isFinite(opacity)) out.opacity = Math.min(1, Math.max(0, opacity));
    if (hidden === true) out.hidden = true;
    return Object.keys(out).length ? out : null;
  });
}

const trimmed = (list: (LayerSettings | null)[]): (LayerSettings | null)[] => {
  let n = list.length;
  while (n && !list[n - 1]) n--;
  return list.slice(0, n);
};

/** The list with `patch` applied to wire `k`. */
export function setLayer(raw: unknown, k: number, patch: LayerSettings): (LayerSettings | null)[] {
  const list = readLayers(raw);
  while (list.length <= k) list.push(null);
  list[k] = { ...list[k], ...patch };
  return trimmed(readLayers(list));
}

/**
 * The settings after the wires changed from `before` to `after` (wire ids in order). A wire that was swapped for another in the same edit
 * (an effect put into a layer's wire) hands its settings to the new one.
 */
export function remapLayers(raw: unknown, before: string[], after: string[]): (LayerSettings | null)[] {
  const list = readLayers(raw);
  const gone = before.map((id, i) => (after.includes(id) ? -1 : i)).filter((i) => i >= 0);
  const swapped = gone.length === after.filter((id) => !before.includes(id)).length;
  return trimmed(
    after.map((id, i) => {
      let from = before.indexOf(id);
      if (from < 0 && swapped) from = gone.includes(i) ? gone.splice(gone.indexOf(i), 1)[0] : (gone.shift() ?? -1);
      return list[from] ?? null;
    }),
  );
}

/** Called by the editor on every edit (with the Media Timeline bookkeeping): layer settings follow their wires. */
export function reconcileStackLayers(prev: GraphDoc, next: GraphDoc): GraphDoc {
  let out = next;
  for (const node of next.nodes) {
    if (node.type !== STACK_ID) continue;
    const old = prev.nodes.find((n) => n.id === node.id);
    // (a change that wrote the settings itself is left alone)
    if (!old || old.params.layers !== node.params.layers || !readLayers(node.params.layers).some(Boolean)) continue;
    const before = wiresInto(prev, node.id, 'images').map((e) => e.id);
    const after = wiresInto(next, node.id, 'images').map((e) => e.id);
    if (before.length === after.length && before.every((id, i) => id === after[i])) continue;
    const layers = remapLayers(node.params.layers, before, after);
    out = { ...out, nodes: out.nodes.map((n) => (n.id === node.id ? { ...n, params: { ...n.params, layers } } : n)) };
  }
  return out;
}
