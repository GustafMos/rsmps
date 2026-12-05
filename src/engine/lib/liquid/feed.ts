/**
 * Brings the solid things of the right frames to a Liquid 3D run (see colliders.ts). The liquid at frame k depends on where the things
 * were at frames 0..k, so a run remembers the signature of the things each simulated frame was made with. Before frame k is asked for:
 *   - a few already simulated frames are looked at again; if the things there are not what the run saw, everything from there is forgotten
 *     and simulated again (the earliest frame that differs is found between the looked-at ones),
 *   - the things of the frames still to simulate are asked for (at their own time, through the node's `pull`).
 * A static wire (the same on every frame) is read once.
 */
import type { ColliderFeed, LiquidRunLike } from './sim';
import type { ColliderSet } from './colliders';

export interface FeedSource {
  /** Does what is wired change with time? (false: one reading serves every frame) */
  varies: boolean;
  /** The things of the frame being drawn right now. */
  current: ColliderSet;
  /** Which simulated frame that is. */
  currentFrame: number;
  /** The things at another frame. */
  at(frame: number): Promise<ColliderSet>;
}

export async function prepareFeed(run: LiquidRunLike, k: number, src: FeedSource): Promise<ColliderFeed> {
  const memo = new Map<number, ColliderSet>();
  const of = async (f: number): Promise<ColliderSet> => {
    if (!src.varies || f === src.currentFrame) return src.current;
    let s = memo.get(f);
    if (!s) memo.set(f, (s = await src.at(f)));
    return s;
  };
  const front = run.frontier;
  const probes = [...new Set([0, Math.min(k, front), Math.floor(front / 4), Math.floor(front / 2), Math.floor((front * 3) / 4), front])].filter((p) => p <= front).sort((a, b) => a - b);
  let ok = -1;
  for (const p of probes) {
    const seen = run.setSig(p);
    if (seen === undefined) continue;
    if ((await of(p)).sig !== seen) {
      run.invalidateFrom(ok + 1);
      break;
    }
    ok = p;
  }
  const out = new Map<number, ColliderSet>();
  for (let f = run.frontier; f <= k; f++) if (run.setSig(f) === undefined) out.set(f, await of(f));
  return { get: (f) => out.get(f) };
}
