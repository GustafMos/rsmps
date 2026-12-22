/**
 * Keeps a slow finder (Body Pose, Face Capture) from holding up live frames.
 *
 * Live playback (a camera, a video that is playing): at most one job per node runs at a time. A frame that finds the finder idle starts a
 * job on ITS picture and carries on at once with the newest finished result; the node's smoother then moves that result on to the frame's
 * own time. A frame that finds the finder busy does no work for it at all (not even the picture read-back).
 * So the result a live frame shows is one job old: the picture it was found in is the one the previous idle frame had, i.e. about the
 * time the finder takes (a few frames) behind.
 *
 * Everything else stays exact: an export or 'final' frame, a jump in time (scrubbing, a loop, the first frame), or a frame that is shown
 * again (same time) waits for a result found in THIS frame's own picture.
 *
 * With the source held back (`lib/live-hold.ts`) the frame takes, of the last finished results, the one found nearest to the picture that
 * is shown, and `lag` says how many pictures the source has to be held for the newest result to fit.
 */

export interface LiveTrackerOptions {
  /** Wall clock in ms (tests pass a fake). Default `performance.now`. */
  now?: () => number;
}

export interface LiveRun<T> {
  /** Called at most once, synchronously inside `run`: start the job on this frame's picture (read it back right now, it may not be touched later). `live` is true for a live frame (a smaller picture is enough: the result is shown a few frames late anyway) and false for an exact one. */
  job: (live: boolean) => Promise<T>;
  /** Frame time in ms. */
  timeMs: number;
  /** 'final' quality: always wait for this frame's own result. */
  exact: boolean;
  /** What the job depends on besides the picture (the node's settings, as text). A change makes this frame exact. */
  signature?: string;
  /** How many pictures behind the shown picture is (`ctx.liveHeld`): a live frame takes the result found nearest to it. 0 = the newest. */
  held?: number;
  /** Which picture this is (`ctx.pictureNumber`): asking twice for one counts once. Absent: every call is a new picture. */
  picture?: number;
}

/** Results kept to choose from, lags kept to take the largest of, and the longest hold asked for (pictures). */
const KEPT = 8;
const LAGS = 30;
export const MAX_HOLD = 6;

export interface LiveTracker<T> {
  /** Result to use for this frame (the newest one when live, this frame's own when exact). */
  run(key: string, r: LiveRun<T>): Promise<T>;
  /** Pictures between a live job's start and the first frame that used its result: the largest of the last ones, at most `MAX_HOLD`. */
  lag(key: string): number;
  /** Forget everything (or one key). */
  reset(key?: string): void;
}

interface State<T> {
  pending: Promise<void> | null;
  pendingTime: number;
  last: { value: T; time: number; sig: string } | null;
  error: unknown;
  hasError: boolean;
  /** Previous request, to tell playback from scrubbing. */
  prevTime: number;
  prevWall: number;
  /** Wall ms the previous exact call spent waiting for the finder: that time is ours, not the project's frame interval. */
  prevBlocked: number;
  /** Pictures counted so far, the last one's number, finished results (oldest first) with the count their job started at, and lags. */
  count: number;
  picture: number | undefined;
  history: { value: T; start: number; sig: string }[];
  /** Start count of a live result no frame has used yet. */
  unused: number | null;
  lags: number[];
}

/**
 * A frame is "live" when it follows the previous one closely: it came within a quarter of a second, and the project time stood still
 * (the player re-renders the same frame over and over for a live camera while paused) or moved forward no faster than the wall clock
 * (playing, even when the machine is slower than the video). Time jumping back or far ahead (scrubbing, a loop) or a long gap
 * (someone tweaked a setting) is not live: that frame is exact.
 */
function isPlaying(dt: number, wall: number): boolean {
  if (!(wall > 0) || wall > 250) return false;
  return dt === 0 || (dt > 0 && dt <= wall * 1.5 + 80);
}

/** Tests only: a wall clock for every tracker, so "is this frame live?" does not depend on how busy the test machine is. `null` puts the real clock back. */
let clockOverride: (() => number) | null = null;
export function setLiveDetectClock(clock: (() => number) | null): void {
  clockOverride = clock;
}

export function createLiveTracker<T>(opts: LiveTrackerOptions = {}): LiveTracker<T> {
  const real = opts.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const now = () => (clockOverride ? clockOverride() : real());
  const states = new Map<string, State<T>>();
  const stateFor = (key: string): State<T> => {
    let s = states.get(key);
    if (!s) {
      if (states.size > 64) states.delete(states.keys().next().value as string);
      s = { pending: null, pendingTime: NaN, last: null, error: undefined, hasError: false, prevTime: NaN, prevWall: 0, prevBlocked: 0, count: 0, picture: undefined, history: [], unused: null, lags: [] };
      states.set(key, s);
    }
    return s;
  };

  const start = (s: State<T>, r: LiveRun<T>, live: boolean): Promise<T> => {
    const sig = r.signature ?? '';
    const startCount = s.count;
    const p = r.job(live);
    s.pendingTime = r.timeMs;
    const done = p.then(
      (value) => {
        // A result is only kept when nothing newer was kept in the meantime (a rewind starts over).
        s.last = { value, time: r.timeMs, sig };
        s.history.push({ value, start: startCount, sig });
        if (s.history.length > KEPT) s.history.shift();
        s.unused = live ? startCount : null;
        s.hasError = false;
      },
      (e) => {
        s.error = e;
        s.hasError = true;
      },
    );
    const mine = done.then(() => {
      if (s.pending === mine) s.pending = null;
    });
    s.pending = mine;
    return p;
  };

  return {
    async run(key, r) {
      const s = stateFor(key);
      const wall = now();
      const again = r.picture !== undefined && r.picture === s.picture;
      if (!again) s.count++;
      s.picture = r.picture;
      const playing = !r.exact && (s.last?.sig ?? '') === (r.signature ?? '') && (again || isPlaying(r.timeMs - s.prevTime, wall - s.prevWall - s.prevBlocked));
      s.prevBlocked = 0;
      s.prevTime = r.timeMs;
      s.prevWall = wall;

      if (s.hasError) {
        // The background job failed: show the reason on the node once, then try again.
        const e = s.error;
        s.hasError = false;
        s.error = undefined;
        s.last = null;
        s.history = [];
        throw e;
      }
      if (playing && s.last) {
        if (s.unused !== null) {
          s.lags.push(Math.min(MAX_HOLD, s.count - s.unused));
          if (s.lags.length > LAGS) s.lags.shift();
          s.unused = null;
        }
        // (A paused live camera re-renders the same project time, so a repeated time is not a reason to stop looking.)
        if (!s.pending) void start(s, r, true).catch(() => undefined); // errors are kept for the next frame
        return nearest(s, r.signature ?? '', r.held ?? 0) ?? s.last.value;
      }
      // What was found before a jump belongs to other pictures.
      s.history = [];
      // Exact: wait for any job in flight (the finder follows one video in order), then look at this frame's own picture.
      // The time spent waiting is taken off the next frame's interval check, or a slow finder (frames more than 250 ms apart) would keep playback exact for good.
      const waitStart = now();
      try {
        return await exact(s, r);
      } finally {
        s.prevBlocked = now() - waitStart;
      }
    },
    lag(key) {
      return Math.max(0, ...(states.get(key)?.lags ?? []));
    },
    reset(key) {
      if (key === undefined) states.clear();
      else states.delete(key);
    },
  };
  /** The kept result found nearest to the picture `held` behind this one (the newer of two as near). */
  function nearest(s: State<T>, sig: string, held: number): T | undefined {
    if (held <= 0) return undefined;
    let best: T | undefined;
    let gap = Infinity;
    for (const e of s.history) {
      const d = Math.abs(e.start - (s.count - held));
      if (e.sig === sig && d <= gap) (best = e.value), (gap = d);
    }
    return best;
  }
  async function exact(s: State<T>, r: LiveRun<T>): Promise<T> {
    if (s.pending) {
      if (r.timeMs === s.pendingTime) {
        await s.pending;
        if (s.last && s.last.time === r.timeMs) return s.last.value;
      } else await s.pending;
      if (s.hasError) {
        const e = s.error;
        s.hasError = false;
        s.error = undefined;
        throw e;
      }
    }
    try {
      return await start(s, r, false);
    } catch (e) {
      s.hasError = false; // thrown to this caller already
      s.error = undefined;
      throw e;
    }
  }
}
