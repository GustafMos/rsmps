import { useEffect, useSyncExternalStore } from 'react';
import { getDepthAiService } from '../../engine/lib/depth-ai-bridge';
import { DEPTH_ANYTHING_V2_SMALL_ID } from '../../io/model-catalogue';
import { modelStore } from '../../io/models';
import { useEd } from '../store/context';
import { fedByLiveDepth } from './depthGuess';

export type DepthGuess = { why: 'no-model' } | { why: 'downloading'; pct: number } | { why: 'no-runtime' };

let asked = false;
let known = false;

/** Why depth is guessed on this computer, or null: the real model is used (or nobody has looked yet). */
export function useDepthGuess(): DepthGuess | null {
  const store = modelStore();
  useSyncExternalStore((fn) => store.subscribe(fn), () => store.version);
  useEffect(() => {
    if (asked) return;
    asked = true;
    // `status` answers "absent" before the storage was looked at: nothing is said until it was
    void store.refresh(DEPTH_ANYTHING_V2_SMALL_ID).then(() => {
      known = true;
      void store.refresh(DEPTH_ANYTHING_V2_SMALL_ID); // tells the other users of this hook
    });
  }, [store]);
  if (!getDepthAiService()) return { why: 'no-runtime' };
  const s = store.status(DEPTH_ANYTHING_V2_SMALL_ID);
  if (s.state === 'downloading') return { why: 'downloading', pct: Math.min(100, Math.round((s.received / Math.max(1, s.total)) * 100)) };
  return s.state === 'ready' || !known ? null : { why: 'no-model' };
}

export const GUESS_SUMMARY = 'Depth is a quick guess';

/** The summary line of a node whose Depth input comes from a guessing Live Depth, else ''. `id` is the node's path, `wired` its wired inputs. */
export function useGuessSummary(id: string, wired: ReadonlySet<string>): string {
  const guess = useDepthGuess();
  const fed = useEd((s) => wired.has('depth') && fedByLiveDepth(s.graph, id, 'depth'));
  return guess && fed ? GUESS_SUMMARY : '';
}
