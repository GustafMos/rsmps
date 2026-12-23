/**
 * Keeps a slow finder (Body Pose, Face Capture) from holding up live frames.
 *
 * Live playback (a camera, a video that is playing): a frame starts a job on ITS picture and carries on at once with a finished result.
 * Without holding (`lib/live-hold.ts`) at most one job per node runs at a time, and the result a live frame shows is one job old: the picture
 * it was found in is the one the previous idle frame had, i.e. about the time the finder takes (a few frames) behind. A frame that finds
 * the finder busy does no work for it at all (not even the picture read-back).
 *
 * Everything else stays exact: an export or 'final' frame, a jump in time (scrubbing, a loop, the first frame), or a frame that is shown
 * again (same time) waits for a result found in THIS frame's own picture.
 *
 * With the source held back (`lib/live-hold.ts`) every picture gets a job of its own, several in flight, as long as the finder keeps up
 * with the pictures. Pictures are named by the live source's stamp: the frame takes the result found in exactly the picture that is shown
 * (the nearest one when there is none), and `lag` says how many pictures the source has to be held for that result to be finished.
 * Pictures and lags are counted per `view` (a size the graph is drawn at: the viewer, an output feed), since each keeps its own held pictures.
 */
import { liveDebug } from './live-debug';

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
  /** The live stamp of the picture `job` looks in, and of the picture that is shown (`ctx.liveStamps`). Absent: not a live source. */
  stamp?: string;
  shownStamp?: string;
  /** Which drawing of the graph this is (size, quality): pictures are counted per view. */
  view?: string;
  /** The source is to be held: start a job for every picture, several in flight. */
  pipeline?: boolean;
  /**
   * A weak device: one live job at a time (whatever `pipeline` says), and the next starts no sooner than this many ms after the last one was
   * first seen finished, so at least one picture is drawn with the finder idle. Absent: jobs follow each other at once.
   */
  rest?: number;
}

/** Results kept to choose from, lags kept to take the largest of (long, so the hold changes rarely), and the longest hold asked for (pictures). */
const KEPT = 32;
const LAGS = 90;
export const MAX_HOLD = 8;
/** A finder whose queue of jobs keeps growing is not keeping up: pictures per half of the window looked at, the growth that says so, and how long one job at a time then lasts (pictures, twice as long after each time). */
const PACE = 16;
const GROWTH = 2;
const RETRY = 150;

export interface LiveTracker<T> {
  /** Result to use for this frame (the newest one when live, this frame's own when exact). */
  run(key: string, r: LiveRun<T>): Promise<T>;
  /** Pictures between a live job's start and the first frame that used its result: the largest of the last ones, at most `MAX_HOLD`. */
  lag(key: string): number;
  /** Forget everything (or one key). */
  reset(key?: string): void;
  /** Frames whose shown (held) picture had a result of its own, and frames that had to take a neighbour's. */
  stats(key: string): { fits: number; misses: number };
}

interface View {
  /** Previous request, to tell playback from scrubbing. */
  prevTime: number;
  prevWall: number;
  /** Wall ms the previous exact call spent waiting for the finder: that time is ours, not the project's frame interval. */
  prevBlocked: number;
  /** Pictures counted so far and the last one's name. */
  count: number;
  picture: string | number | undefined;
  /** Start counts of jobs in flight, and of live results no frame has seen yet. */
  flying: number[];
  unseen: number[];
  lags: number[];
  /** First lag seen (0 = no job finished yet: one at a time until then). */
  firstLag: number;
  /** Jobs in flight at the last pictures; while `slow` is ahead of `count`, one job at a time. */
  depths: number[];
  slow: number;
  wait: number;
  /** When it was last drawn (runs of this key): a view no longer drawn does not set the hold. */
  seen: number;
}

interface Result<T> {
  value: T;
  /** Order the jobs started in (all views). */
  order: number;
  /** Start count in its view. */
  start: number;
  view: string;
  stamp: string | undefined;
  sig: string;
}

interface State<T> {
  pending: Set<Promise<void>>;
  /** The newest job started (for an exact frame at the same time). */
  pendingTime: number;
  last: { value: T; time: number; sig: string; order: number } | null;
  error: unknown;
  hasError: boolean;
  started: number;
  history: Result<T>[];
  views: Map<string, View>;
  fits: number;
  misses: number;
  runs: number;
  /** With `rest`: when a live frame first found the finder idle (null: a job has started since). */
  idleSince: number | null;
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

const keep = <T,>(a: T[], v: T, n: number) => {
  a.push(v);
  if (a.length > n) a.shift();
};

export function createLiveTracker<T>(opts: LiveTrackerOptions = {}): LiveTracker<T> {
  const real = opts.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const now = () => (clockOverride ? clockOverride() : real());
  const states = new Map<string, State<T>>();
  const stateFor = (key: string): State<T> => {
    let s = states.get(key);
    if (!s) {
      if (states.size > 64) states.delete(states.keys().next().value as string);
      s = { pending: new Set(), pendingTime: NaN, last: null, error: undefined, hasError: false, started: 0, history: [], views: new Map(), fits: 0, misses: 0, runs: 0, idleSince: null };
      states.set(key, s);
    }
    return s;
  };
  const viewFor = (s: State<T>, name: string): View => {
    let v = s.views.get(name);
    if (!v) {
      if (s.views.size > 8) s.views.delete(s.views.keys().next().value as string);
      v = { prevTime: NaN, prevWall: 0, prevBlocked: 0, count: 0, picture: undefined, flying: [], unseen: [], lags: [], firstLag: 0, depths: [], slow: 0, wait: RETRY, seen: 0 };
      s.views.set(name, v);
    }
    return v;
  };

  const start = (s: State<T>, v: View, r: LiveRun<T>, live: boolean): Promise<T> => {
    const sig = r.signature ?? '';
    const startCount = v.count;
    const order = ++s.started;
    s.idleSince = null;
    const p = r.job(live);
    s.pendingTime = r.timeMs;
    v.flying.push(startCount);
    const landed = () => void v.flying.splice(v.flying.indexOf(startCount), 1);
    const done = p.then(
      (value) => {
        landed();
        if (!s.last || order > s.last.order) s.last = { value, time: r.timeMs, sig, order };
        keep(s.history, { value, order, start: startCount, view: r.view ?? '', stamp: r.stamp, sig }, KEPT);
        if (live) v.unseen.push(startCount);
        s.hasError = false;
      },
      (e) => {
        landed();
        s.error = e;
        s.hasError = true;
      },
    );
    const mine: Promise<void> = done.then(() => {
      s.pending.delete(mine);
    });
    s.pending.add(mine);
    return p;
  };

  /** Whether this live frame starts a job. Held: one for every new picture, unless the finder cannot keep up. */
  const due = (s: State<T>, v: View, r: LiveRun<T>, again: boolean): boolean => {
    if (r.rest !== undefined) {
      if (s.pending.size) return false;
      const wall = now();
      if (s.idleSince === null) {
        s.idleSince = wall;
        return false;
      }
      return wall - s.idleSince >= r.rest;
    }
    if (!r.pipeline || r.stamp === undefined) return !s.pending.size;
    if (again && (v.flying.length > 0 || s.history.some((e) => e.stamp === r.stamp))) return false;
    if (!v.flying.length) return true;
    if (!v.firstLag || v.firstLag > MAX_HOLD || v.count < v.slow) return false;
    const d = v.depths;
    // far more in flight than its latency needs, or a queue that keeps growing
    if (v.flying.length > Math.min(MAX_HOLD + 1, Math.max(2 * v.firstLag, v.firstLag + 4)) || (d.length >= 2 * PACE && Math.min(...d.slice(PACE)) - Math.min(...d.slice(0, PACE)) >= GROWTH)) {
      liveDebug.oneAtATime++;
      v.slow = v.count + v.wait;
      v.wait *= 2;
      v.depths = [];
      return false;
    }
    return true;
  };

  return {
    async run(key, r) {
      const s = stateFor(key);
      const name = r.view ?? '';
      const v = viewFor(s, name);
      v.seen = ++s.runs;
      const wall = now();
      const picture = r.stamp ?? r.picture;
      const again = picture !== undefined && picture === v.picture;
      if (!again) {
        v.count++;
        // (not while the queue is first filling up)
        if (v.firstLag && v.count > v.slow + 2 * MAX_HOLD) keep(v.depths, v.flying.length, 2 * PACE);
      }
      v.picture = picture;
      const gap = wall - v.prevWall - v.prevBlocked;
      // A live source's pictures keep coming in real time, so a jump in project time (the loop restarting) is not a jump for them.
      const liveOn = r.stamp !== undefined && gap > 0 && gap <= 250;
      const playing = !r.exact && (s.last?.sig ?? '') === (r.signature ?? '') && (again || liveOn || isPlaying(r.timeMs - v.prevTime, gap));
      v.prevBlocked = 0;
      v.prevTime = r.timeMs;
      v.prevWall = wall;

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
        for (const at of v.unseen) {
          const lag = v.count - at;
          v.firstLag ||= lag;
          keep(v.lags, Math.min(MAX_HOLD, lag), LAGS);
        }
        v.unseen = [];
        // (A paused live camera re-renders the same project time, so a repeated time is not a reason to stop looking.)
        if (due(s, v, r, again)) void start(s, v, r, true).catch(() => undefined); // errors are kept for the next frame
        return pick(s, v, name, r) ?? s.last.value;
      }
      // What was found before a jump belongs to other pictures.
      s.history = s.history.filter((e) => e.view !== name);
      v.unseen = [];
      // Exact: wait for the jobs in flight (the finder follows one video in order), then look at this frame's own picture.
      // The time spent waiting is taken off the next frame's interval check, or a slow finder (frames more than 250 ms apart) would keep playback exact for good.
      const waitStart = now();
      try {
        return await exact(s, v, r);
      } finally {
        v.prevBlocked = now() - waitStart;
      }
    },
    lag(key) {
      const s = states.get(key);
      let max = 0;
      for (const v of s?.views.values() ?? []) if (s!.runs - v.seen < LAGS) max = Math.max(max, ...v.lags);
      return max;
    },
    reset(key) {
      if (key === undefined) states.clear();
      else states.delete(key);
    },
    stats(key) {
      const s = states.get(key);
      return { fits: s?.fits ?? 0, misses: s?.misses ?? 0 };
    },
  };
  /** The result for the shown picture: its own, else the kept one found nearest to it (the newer of two as near). */
  function pick(s: State<T>, v: View, view: string, r: LiveRun<T>): T | undefined {
    const held = r.held ?? 0;
    if (held <= 0) return undefined;
    const sig = r.signature ?? '';
    const shown = r.shownStamp === undefined ? NaN : Number(r.shownStamp);
    let best: T | undefined;
    let gap = Infinity;
    let order = 0;
    for (const e of s.history) {
      if (e.sig !== sig) continue;
      if (r.shownStamp !== undefined && e.stamp === r.shownStamp) {
        s.fits++;
        liveDebug.fits++;
        return e.value;
      }
      // stamps are a rising counter; without them the pictures of this view are counted
      const d = Number.isFinite(shown) && e.stamp !== undefined ? Math.abs(Number(e.stamp) - shown) : e.view === view ? Math.abs(e.start - (v.count - held)) : Infinity;
      if (d < gap || (d === gap && e.order > order)) (best = e.value), (gap = d), (order = e.order);
    }
    if (r.shownStamp !== undefined) s.misses++, liveDebug.misses++;
    return best;
  }
  async function exact(s: State<T>, v: View, r: LiveRun<T>): Promise<T> {
    if (s.pending.size) {
      const same = r.timeMs === s.pendingTime;
      await Promise.all(s.pending);
      if (same && s.last && s.last.time === r.timeMs) return s.last.value;
      if (s.hasError) {
        const e = s.error;
        s.hasError = false;
        s.error = undefined;
        throw e;
      }
    }
    try {
      return await start(s, v, r, false);
    } catch (e) {
      s.hasError = false; // thrown to this caller already
      s.error = undefined;
      throw e;
    }
  }
}
