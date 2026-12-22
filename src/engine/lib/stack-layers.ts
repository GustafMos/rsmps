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
  /** The layer's mask: the place of its wire among the wires of `masks`. */
  mask?: number;
  maskInvert?: true;
  /** The mask was made from the layer's own picture, so it sits where the layer sits (absent = over the whole frame). */
  maskFit?: true;
}

/** Whatever a file holds, as a list of clean entries (null = nothing set for that wire). */
export function readLayers(raw: unknown): (LayerSettings | null)[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((x) => {
    if (!x || typeof x !== 'object') return null;
    const { blend, opacity, hidden, mask, maskInvert, maskFit } = x as Record<string, unknown>;
    const out: LayerSettings = {};
    if (blend !== 'normal' && STACK_BLEND_MODES.some((m) => m.value === blend)) out.blend = blend as StackBlendMode;
    if (typeof opacity === 'number' && Number.isFinite(opacity)) out.opacity = Math.min(1, Math.max(0, opacity));
    if (hidden === true) out.hidden = true;
    if (typeof mask === 'number' && Number.isInteger(mask) && mask >= 0) {
      out.mask = mask;
      if (maskInvert === true) out.maskInvert = true;
      if (maskFit === true) out.maskFit = true;
    }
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
 * For every wire of `after`, the place in `before` it takes over (-1 = none). A wire that was swapped for another in the same edit
 * (an effect put into a layer's wire) hands over its place.
 */
function cameFrom(before: string[], after: string[]): number[] {
  const gone = before.map((id, i) => (after.includes(id) ? -1 : i)).filter((i) => i >= 0);
  const swapped = gone.length === after.filter((id) => !before.includes(id)).length;
  return after.map((id, i) => {
    const from = before.indexOf(id);
    if (from >= 0 || !swapped) return from;
    return gone.includes(i) ? gone.splice(gone.indexOf(i), 1)[0] : (gone.shift() ?? -1);
  });
}

/** The settings after the wires changed from `before` to `after` (wire ids in order). */
export function remapLayers(raw: unknown, before: string[], after: string[]): (LayerSettings | null)[] {
  const list = readLayers(raw);
  return trimmed(cameFrom(before, after).map((from) => list[from] ?? null));
}

const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * Called by the editor on every edit (with the Media Timeline bookkeeping): layer settings follow their wires, and every wire of `masks`
 * belongs to one layer. A layer's wire gone takes its mask wire with it; a mask wired in by hand goes to the top-most layer without one.
 */
export function reconcileStackLayers(prev: GraphDoc, next: GraphDoc): GraphDoc {
  let out = next;
  for (const node of next.nodes) {
    if (node.type !== STACK_ID) continue;
    const old = prev.nodes.find((n) => n.id === node.id);
    // (a change that wrote the settings itself is left alone)
    if (!old || old.params.layers !== node.params.layers) continue;
    const before = wiresInto(prev, node.id, 'images').map((e) => e.id);
    const after = wiresInto(next, node.id, 'images').map((e) => e.id);
    const maskBefore = wiresInto(prev, node.id, 'masks').map((e) => e.id);
    const maskAfter = wiresInto(next, node.id, 'masks').map((e) => e.id);
    if (same(before, after) && same(maskBefore, maskAfter)) continue;
    const list = readLayers(node.params.layers);
    if (!list.some(Boolean) && same(maskBefore, maskAfter)) continue;
    const from = cameFrom(before, after);
    const maskFrom = cameFrom(maskBefore, maskAfter);
    // the mask wire of the layers that are gone
    const dropped = new Set<string>();
    before.forEach((_, i) => {
      const m = list[i]?.mask;
      if (m === undefined || from.includes(i)) return;
      const at = maskFrom.indexOf(m);
      if (at >= 0) dropped.add(maskAfter[at]);
    });
    const masks = maskAfter.filter((id) => !dropped.has(id));
    const owned = new Set<string>();
    const layers: (LayerSettings | null)[] = from.map((i) => {
      const s = list[i];
      if (!s) return null;
      const { mask, maskInvert, maskFit, ...rest } = s;
      const id = mask === undefined ? undefined : maskAfter[maskFrom.indexOf(mask)];
      if (id === undefined || owned.has(id) || !masks.includes(id)) return rest;
      owned.add(id);
      return { ...rest, mask: masks.indexOf(id), ...(maskInvert ? { maskInvert } : {}), ...(maskFit ? { maskFit } : {}) };
    });
    masks.forEach((id, k) => {
      if (owned.has(id) || maskBefore.includes(id)) return;
      for (let i = after.length - 1; i >= 0; i--) {
        if (layers[i]?.mask !== undefined) continue;
        layers[i] = { ...layers[i], mask: k };
        break;
      }
    });
    const clean = trimmed(readLayers(layers));
    out = {
      ...out,
      edges: dropped.size ? out.edges.filter((e) => !dropped.has(e.id)) : out.edges,
      nodes: out.nodes.map((n) => (n.id === node.id ? { ...n, params: { ...n.params, layers: clean.length ? clean : null } } : n)),
    };
  }
  return out;
}
