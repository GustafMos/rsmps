/** What the parts wired into one node give it. Used by the engine and by the export inlining, so they always agree. */
import type { AnyNodeDef, PartValue } from '../types';

export function mergeParts(def: AnyNodeDef, parts: readonly (PartValue | null)[]): { params: Record<string, unknown>; wrong: string[] } {
  const all = parts.filter((v): v is PartValue => v?.kind === 'part');
  const right = all.filter((v) => v.of === def.id);
  // the later wire wins
  const params = Object.assign({}, ...right.map((v) => v.values)) as Record<string, unknown>;
  if (def.partValues && right.length) Object.assign(params, def.partValues(right));
  return { params, wrong: [...new Set(all.filter((v) => v.of !== def.id).map((v) => v.of))] };
}

/**
 * For a target's `partValues`: the wired parts of one numbered type fill its slots in wire order (`slots`: per slot, the part's
 * setting -> the target's). Once one is wired the parts decide all slots, the rest get `empty`; without one the node's own stay.
 */
export function slotValues(parts: readonly PartValue[], type: string, slots: readonly Record<string, string>[], empty: Record<string, unknown>): Record<string, unknown> {
  const mine = parts.filter((p) => p.part === type);
  if (!mine.length) return {};
  return Object.fromEntries(slots.flatMap((slot, i) => Object.entries(slot).map(([own, key]) => [key, structuredClone(mine[i]?.values[slots[0][own]] ?? empty[own])])));
}
