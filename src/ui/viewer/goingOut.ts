/**
 * "Is the player's picture going out of the app?" The Output window, a Go live stream and a recording all capture the player's canvas, so
 * while any of them is active Orbit view is unavailable: the audience (and the clip) always sees the scene's own camera.
 */
import { useSelector } from '../store/createStore';
import type { Live } from '../store/live';
import type { OutputUi } from '../store/output';
import type { RecorderUi } from '../store/recorder';
import type { StreamUi } from '../store/stream';

export type GoingOut = 'output' | 'stream' | 'recording' | null;

/** Which of the three is active (a stream first, then a recording, then the Output window), or null. Pure. */
export function goingOutOf(output: Pick<OutputUi, 'open'>, stream: Pick<StreamUi, 'phase'>, recorder: Pick<RecorderUi, 'phase'>): GoingOut {
  if (stream.phase !== 'idle') return 'stream';
  if (recorder.phase === 'recording') return 'recording';
  if (output.open) return 'output';
  return null;
}

/** Plain-words reason Orbit view is unavailable, for the disabled button's tooltip. */
export function orbitBlockedReason(g: Exclude<GoingOut, null>): string {
  const what = g === 'output' ? 'the Output window is open' : g === 'stream' ? 'you are live' : 'a recording is running';
  return `Orbit view is off while ${what}, so your audience always sees the scene camera`;
}

type Stores = Pick<Live, 'output' | 'stream' | 'recorder'>;

/** Reads the three stores now. */
export const readGoingOut = (live: Stores): GoingOut => goingOutOf(live.output.store.get(), live.stream.store.get(), live.recorder.store.get());

/** The same, as a hook (re-renders when it changes). */
export function useGoingOut(live: Stores): GoingOut {
  const open = useSelector(live.output.store, (o) => o.open);
  const stream = useSelector(live.stream.store, (o) => o.phase);
  const rec = useSelector(live.recorder.store, (o) => o.phase);
  return goingOutOf({ open }, { phase: stream }, { phase: rec });
}
