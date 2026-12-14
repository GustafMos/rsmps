/**
 * Live catches of Freeze into Points ("Freeze now" on a live camera or in the AR view).
 *
 * A live camera has no past to pull, so a catch is stored data, like a recorded take: the node catches the frame it is drawing, hands
 * the packed points to `Host.publishCatch`, and this file
 *  - stores them as a HIDDEN asset of the library, owned by `freeze:<project>:<node path>` (the store bakes and process results use),
 *  - tells the editor, which adds `{ asset, at, count }` to the node's `catches` param in ONE undo step.
 * From then on the node reads the catch from the asset, so a recording and a later export show the same statues. Undo removes the entry;
 * the asset stays (redo must still work) and is dropped when the project is next loaded and no node names it (`prune`, like bakes).
 *
 * Catches are camera pictures of people, so they travel the way other media of the project does: they stay with the project on this
 * device, and a share link or shared file carries the empty list (io/share.ts) and says so.
 */
import { GROUP_MAX_DEPTH, GROUP_TYPE, groupData } from '../engine/group';
import { catchesOf, type CatchEntry } from '../engine/lib/freeze-catch-list';
import type { AssetInfo, GraphDoc, NodeInstance } from '../engine/types';

export const FREEZE_NODE = 'freeze-to-points';
/** Hidden assets of live catches are owned by `freeze:<project>:<node path>`. */
export const CATCH_OWNER = 'freeze:';
export const catchOwner = (projectId: string, nodePath: string): string => `${CATCH_OWNER}${projectId}:${nodePath}`;

/** What catches need from the media library (a fake in tests). */
export interface CatchLibrary {
  attachBlob(owner: string, slot: string, name: string, blob: Blob, meta?: Record<string, unknown>): Promise<AssetInfo>;
  list(opts?: { includeHidden?: boolean }): AssetInfo[];
  remove(id: string): Promise<void>;
}

export interface FreezeCatchesApi {
  /** Set by the editor: add `entry` to the `catches` of the node at `nodePath`, as one undo step. Without it nothing is stored. */
  onCatch: ((nodePath: string, entry: CatchEntry) => void) | null;
  /** `Host.publishCatch`. */
  publish(nodePath: string, c: { tick: number; at: number; bytes: Uint8Array; count: number }): Promise<string | null>;
  /** Remove the stored catches of `projectId` that no node names any more. Call on project LOAD, never after an edit (undo must still work). */
  prune(projectId: string, graph: GraphDoc): Promise<number>;
}

/** Every Freeze into Points of a graph, inside groups too. */
function freezeNodes(graph: GraphDoc): NodeInstance[] {
  const out: NodeInstance[] = [];
  const walk = (nodes: NodeInstance[], depth: number) => {
    for (const n of nodes) {
      if (n.type === FREEZE_NODE) out.push(n);
      if (n.type === GROUP_TYPE && depth < GROUP_MAX_DEPTH) walk(groupData(n).nodes, depth + 1);
    }
  };
  walk(graph.nodes, 0);
  return out;
}

export class FreezeCatches implements FreezeCatchesApi {
  onCatch: ((nodePath: string, entry: CatchEntry) => void) | null = null;

  constructor(
    private library: CatchLibrary,
    private activeProject: () => Promise<string | null>,
  ) {}

  async publish(nodePath: string, c: { tick: number; at: number; bytes: Uint8Array; count: number }): Promise<string | null> {
    if (!this.onCatch || !c.bytes?.length) return null;
    const project = (await this.activeProject()) ?? 'project';
    const info = await this.library.attachBlob(catchOwner(project, nodePath), `catch-${c.tick}`, `Frozen catch ${c.count} points`, new Blob([c.bytes as BlobPart], { type: 'application/octet-stream' }), { freezeCatch: true });
    const entry = catchesOf([{ asset: info.id, at: c.at, count: c.count }])[0];
    if (!entry) return null;
    this.onCatch(nodePath, entry);
    return info.id;
  }

  async prune(projectId: string, graph: GraphDoc): Promise<number> {
    const named = new Set<string>();
    for (const n of freezeNodes(graph)) for (const e of catchesOf(n.params.catches)) named.add(e.asset);
    const prefix = `${CATCH_OWNER}${projectId}:`;
    let n = 0;
    for (const a of this.library.list({ includeHidden: true }) as (AssetInfo & { owner?: string })[]) {
      if (!a.owner?.startsWith(prefix) || named.has(a.id)) continue;
      await this.library.remove(a.id);
      n++;
    }
    return n;
  }
}
