/**
 * "Fill cache": pure decisions (no GPU, no clock). The player renders the frames that are missing from its frame cache one at a time in
 * the background (see PlayerImpl.fillStep); this file decides which frame is next, when to stop, when there is spare time, and what to say.
 */

/** First frame at or after `from` (wrapping round the clip) for which `has` is false; null when every frame is there. */
export function nextMissing(from: number, total: number, has: (frame: number) => boolean): number | null {
  if (total <= 0) return null;
  const start = ((Math.round(from) % total) + total) % total;
  for (let i = 0; i < total; i++) {
    const f = (start + i) % total;
    if (!has(f)) return f;
  }
  return null;
}

export interface FillInput {
  total: number;
  /** Where to start looking (the playhead, or the frame after it while playing). */
  from: number;
  /** True when the frame is cached at the size playback replays at. */
  has: (frame: number) => boolean;
  /** Bytes the cache holds now, and its limit. */
  bytes: number;
  maxBytes: number;
}

export type FillPlan = { kind: 'next'; frame: number; cached: number } | { kind: 'done'; cached: number } | { kind: 'full'; cached: number };

/** Room kept free when judging whether one more frame fits: frames differ in size a little. */
const FIT_MARGIN = 1.1;

/**
 * What to do next. `done` once every frame is cached; `full` when one more frame would not fit in the cache's memory limit (the cache
 * must never be asked to evict to make room, or filling and evicting would go on forever); otherwise the next missing frame.
 */
export function planFill(i: FillInput): FillPlan {
  let cached = 0;
  for (let f = 0; f < i.total; f++) if (i.has(f)) cached++;
  if (cached >= i.total) return { kind: 'done', cached };
  if (i.maxBytes <= 0) return { kind: 'full', cached };
  const avg = cached > 0 ? i.bytes / cached : 0;
  if (cached > 0 && i.bytes + avg * FIT_MARGIN > i.maxBytes) return { kind: 'full', cached };
  const frame = nextMissing(i.from, i.total, i.has);
  return frame === null ? { kind: 'done', cached } : { kind: 'next', frame, cached };
}

/** Time to leave free behind a background job while playing: the job's cost plus a margin. */
export function spareNeededMs(estimateMs: number): number {
  return Math.max(0, estimateMs) * 1.3 + 3;
}

/** While playing: true when the next frame is due far enough away for a job that takes about `estimateMs`. */
export function hasSpareBeforeNextFrame(timeLeftMs: number, estimateMs: number): boolean {
  return timeLeftMs >= spareNeededMs(estimateMs);
}

/**
 * How long a background job may wait for spare time while playing before it is let in anyway. On a slower graphics card every
 * playing frame fills its whole slot, so there is never spare time; after this long the job gets one unit between two frames
 * (playback may skip a frame). Half a second: a job gets about two units a second at most, which is slow but steady.
 */
export const STARVED_WAIT_MS = 500;

/**
 * While playing: may a background job run now? Yes when the next frame is far enough away (as above), or when the job has waited
 * `waitedMs` without finding room for `STARVED_WAIT_MS` or longer. The caller still checks everything else (nothing drawing,
 * not dragging, the shown frame is current).
 */
export function spareWhilePlaying(timeLeftMs: number, estimateMs: number, waitedMs: number): boolean {
  return hasSpareBeforeNextFrame(timeLeftMs, estimateMs) || waitedMs >= STARVED_WAIT_MS;
}

/** While playing, how long Fill cache finds no spare time before it says so (and lets one frame in per STARVED_WAIT_MS). */
export const FILL_STARVED_MS = 2000;
export const FILL_WAITING_PLAYING = 'Playback is using all the time, so frames are cached slowly. Pause for the fastest fill.';
export const FILL_WAITING_HIDDEN = 'Paused while the app is in the background. It goes on when you come back.';
export const FILL_STILL = 'Nothing moves here: it is one picture, so there is nothing to cache.';
export const FILL_WAITING_JOB = 'Waiting for a background job (a "caching" card) to finish.';

/**
 * How long to rest after a background frame that took `frameMs`, before the next one. Frames of a heavy picture drawn back to back keep
 * the graphics card at 100 % for as long as the fill takes (a phone gets hot and the page stalls); resting 40 % of such a frame's time
 * (30 % while playing) leaves the card idle for a quarter of the time. Quick frames (under 30 ms) need no rest: they fill at full speed.
 */
export function fillRestMs(frameMs: number, playing: boolean): number {
  if (!(frameMs >= 30)) return 0;
  return Math.min(1500, frameMs * (playing ? 0.3 : 0.4));
}

/** Running estimate of what one background frame costs: smooth, but a slow frame counts at once. */
export function updateEstimate(previous: number, measured: number): number {
  if (!(measured >= 0)) return previous;
  return measured > previous ? measured : previous * 0.7 + measured * 0.3;
}

export type FillState = 'off' | 'filling' | 'done' | 'full' | 'unavailable';

export interface FillCacheInfo {
  on: boolean;
  state: FillState;
  /** Frames cached at the size playback replays at, and all frames of the clip. */
  cached: number;
  total: number;
  /** Plain-language reason when the state is 'unavailable', or why 'filling' is slow or waiting. */
  why: string;
  /** True when the view is one picture on every frame (state is 'done'): there is nothing to cache. */
  still?: boolean;
}

/** Name of the setting that limits the frame cache (Settings > Performance). */
export const CACHE_LIMIT_SETTING = 'Computer memory limit';

/** The line shown next to the switch. `short`: for a phone. */
export function fillCacheText(i: FillCacheInfo, short = false): string {
  switch (i.state) {
    case 'off':
      return '';
    case 'filling':
      return short ? `${i.cached}/${i.total}${i.why ? ' (slow)' : ''}` : `Caching ${i.cached} of ${i.total} frames${i.why ? `. ${i.why}` : ''}`;
    case 'done':
      if (i.still) return short ? 'Still picture' : FILL_STILL;
      return short ? 'All cached' : `All ${i.total} frames cached`;
    case 'full':
      return short ? `Full ${i.cached}/${i.total}` : `Memory full: ${i.cached} of ${i.total} frames fit. Raise ${CACHE_LIMIT_SETTING} in Settings > Performance.`;
    case 'unavailable':
      return short ? 'Not possible here' : i.why;
  }
}

export const FILL_CACHE_HINT = 'Draws every frame once, in the background, until the whole timeline is green. Playback stays smooth: it only uses spare time.';
