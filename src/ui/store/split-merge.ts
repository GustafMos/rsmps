/**
 * Split / Merge as a general selection gesture. A node kind registers what "split this node into one node per part" and
 * "merge these nodes into one" mean for it; the selection toolbar and the context menu then offer them for any registered kind.
 * Pure functions on a graph (no UI), so the editor and the tests share them. Keyframes is the first kind (keyframes-split.ts).
 */
import type { Registry } from '../../engine/define';
import type { GraphDoc, NodeInstance } from '../../engine/types';

export interface SplitMergeKind {
  /** The node type this applies to. */
  type: string;
  splitLabel: string;
  mergeLabel: string;
  /** Can this node be split right now (it has 2+ parts)? */
  canSplit(node: NodeInstance): boolean;
  /** The split graph (every wire kept, the picture unchanged). */
  split(g: GraphDoc, registry: Registry, nodeId: string): GraphDoc;
  /** Why these nodes (all of this type, 2+) cannot be merged, or null when they can. */
  mergeBlocker(g: GraphDoc, nodes: NodeInstance[]): string | null;
  merge(g: GraphDoc, registry: Registry, ids: string[]): GraphDoc;
}

const kinds = new Map<string, SplitMergeKind>();
export const registerSplitMerge = (k: SplitMergeKind): void => void kinds.set(k.type, k);

export interface SplitMergeOffer {
  kind: SplitMergeKind;
  /** Selected nodes of this kind. */
  ids: string[];
  split: boolean;
  merge: boolean;
}

/** What the current selection can split / merge: one offer per registered kind present in the selection. */
export function splitMergeOffers(g: GraphDoc, selection: readonly string[]): SplitMergeOffer[] {
  const out: SplitMergeOffer[] = [];
  for (const kind of kinds.values()) {
    const nodes = g.nodes.filter((n) => selection.includes(n.id) && n.type === kind.type);
    if (!nodes.length) continue;
    out.push({ kind, ids: nodes.map((n) => n.id), split: nodes.some((n) => kind.canSplit(n)), merge: nodes.length > 1 });
  }
  return out;
}
