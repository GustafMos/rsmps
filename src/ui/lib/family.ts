import { WIRE_FAMILIES, isTerrainNode, nodeFamily } from '../../engine/families';
import type { AnyNodeDef } from '../../engine/types';

/** The colour of a node's strip, chip or dot: the family of the main thing it makes (Terrain stays black, the one exception). */
export function nodeColor(def: Pick<AnyNodeDef, 'id' | 'category' | 'outputs'> | undefined): string {
  if (!def) return 'var(--fam-project)';
  if (isTerrainNode(def)) return 'var(--strip-terrain)';
  return `var(${WIRE_FAMILIES[nodeFamily(def)].token})`;
}

/** A menu section's chip: the family colour most of its nodes share. */
export function sectionColor(defs: readonly Pick<AnyNodeDef, 'id' | 'category' | 'outputs'>[]): string {
  const n = new Map<string, number>();
  for (const d of defs) n.set(nodeColor(d), (n.get(nodeColor(d)) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'var(--fam-project)';
}

export { menuSection } from '../../engine/families';
