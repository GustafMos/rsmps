import { defineNode } from '../../define';
import { nearestOnTrack, progressOf, wrapDelta } from '../../lib/track';
import type { TrackValue } from '../../types';

/**
 * Lap Counter: counts laps of a car on a Race Track. It keeps its own progress between frames (`keepsState`, see Drive).
 * `reached` is the furthest the car has got along the road, counted from the start line over all laps, forward only: driving backwards
 * never raises it, so reversing over the line and coming back counts nothing. A lap is done each time `reached` passes a whole number of
 * track lengths.
 */
export interface LapState {
  /** Where the car is now, in road distance from the start line (can be negative behind the line). */
  at: number;
  /** The furthest it has been. */
  reached: number;
  /** Segment of the road last frame (hint for the closest-point search). */
  seg: number;
  /** Lap numbers done, and when the current lap began (seconds), the best lap so far (0 = none yet). */
  lapsDone: number;
  lapStart: number;
  bestLap: number;
}

/** One step: the car is at (x, z) at `seconds`. Pure. */
export function stepLaps(prev: LapState | null, track: TrackValue, x: number, z: number, seconds: number): LapState {
  const hit = nearestOnTrack(track, x, z, prev?.seg);
  if (!prev) {
    // the car may start a little behind the line: that is a negative distance, so crossing the line the first time is no lap
    const at = hit.s > track.length / 2 ? hit.s - track.length : hit.s;
    return { at, reached: Math.max(0, at), seg: hit.seg, lapsDone: 0, lapStart: seconds, bestLap: 0 };
  }
  const at = prev.at + wrapDelta(track, hit.s - (((prev.at % track.length) + track.length) % track.length));
  const reached = Math.max(prev.reached, at);
  let lapsDone = prev.lapsDone;
  let lapStart = prev.lapStart;
  let bestLap = prev.bestLap;
  const done = Math.floor(reached / track.length);
  if (done > lapsDone) {
    const time = seconds - prev.lapStart;
    if (done === lapsDone + 1 && time > 0 && (bestLap === 0 || time < bestLap)) bestLap = time;
    lapsDone = done;
    lapStart = seconds;
  }
  return { at, reached, seg: hit.seg, lapsDone, lapStart, bestLap };
}

export default defineNode({
  id: 'lap-counter',
  title: 'Lap Counter',
  category: 'game',
  madeFor: ['game'],
  keepsState: true,
  description:
    'Counts the laps of your car on a Race Track. Wire the Track from the Race Track and the Motion from Drive, then press Play on the Game page. It only counts laps driven the right way round: reversing over the start line does not count.',
  guide: {
    does: 'Tells you which lap the car is on, how far round the track it is, and when the race is over.',
    steps: [
      'Wire a Race Track\'s Track and a Drive\'s Motion into this node.',
      'Set how many Laps the race has.',
      'Open the Game page and press Play. Lap, Progress and Finished are numbers you can wire into other nodes.',
    ],
    seeAlso: ['race-track', 'drive'],
  },
  keywords: ['lap', 'laps', 'race', 'counter', 'finish', 'progress', 'game', 'timer', 'checkpoint'],
  inputs: {
    track: { type: 'track', label: 'Track', hint: 'From a Race Track.' },
    motion: { type: 'motion', label: 'Motion', hint: 'The car\'s Motion, from Drive.' },
  },
  outputs: {
    lap: { type: 'number', label: 'Lap', hint: 'The lap the car is on now, starting at 1. Stays at the last lap when the race is over.' },
    progress: { type: 'number', label: 'Progress', hint: '0 at the start line, 1 just before it again.' },
    finished: { type: 'number', label: 'Finished', hint: '0 while racing, 1 once all laps are done.' },
    lapTime: { type: 'number', label: 'Lap time', hint: 'Seconds since this lap began.', visibleIf: (p) => p.advOut === true },
    bestLap: { type: 'number', label: 'Best lap', hint: 'Seconds of the fastest lap so far (0 = none yet).', visibleIf: (p) => p.advOut === true },
  },
  params: {
    laps: { type: 'number', default: 3, min: 1, max: 99, step: 1, integer: true, label: 'Laps', hint: 'How many laps the race has.' },
    advOut: { type: 'bool', default: false, label: 'Advanced outputs', group: 'Advanced', hint: 'Shows Lap time and Best lap on the node.' },
  },
  summary: (p, wired) => {
    const miss = ['track', 'motion'].filter((k) => !wired?.has(k));
    if (miss.length) return `not counting yet: wire ${miss.map((k) => (k === 'track' ? 'a Race Track\'s Track' : 'Drive\'s Motion')).join(' and ')}`;
    return `${p.laps} laps · counts while the game plays`;
  },
  render(ctx) {
    const p = ctx.params;
    const track = ctx.in.track;
    const motion = ctx.in.motion;
    if (!track || !motion) return { lap: 1, progress: 0, finished: 0, lapTime: 0, bestLap: 0 };
    const last = ctx.lastState<LapState>();
    const st = stepLaps(last ? last.state : null, track, motion.pos[0], motion.pos[2], ctx.time.seconds);
    const finished = st.lapsDone >= p.laps;
    return {
      lap: Math.min(p.laps, st.lapsDone + 1),
      progress: progressOf(track, st.at),
      finished: finished ? 1 : 0,
      lapTime: Math.max(0, ctx.time.seconds - st.lapStart),
      bestLap: st.bestLap,
      state: st,
    };
  },
});
