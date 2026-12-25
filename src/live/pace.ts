/**
 * How large a live page draws, from how often its pictures arrive. Sharpness is kept: a hitch (a shader compiling, a picture
 * uploading, a tab that was busy) changes nothing, only a picture rate that is slow for a second and a half of steady drawing
 * does, and then in small steps. A step that brings nothing back is undone (the time is not spent on pixels). Pure.
 */

/** A decision needs this much steady time and at least this many pictures. */
const WINDOW_MS = 1500;
const WINDOW_N = 8;
/** Longer than this between two pictures is not drawing at all (a tab put away): left out. Shorter hitches the median ignores. */
const HITCH_MS = 1500;
/** Slower than this (and than the screen's own rhythm allows) is not smooth: 45 pictures per second. */
const SLOW_MS = 22;
/** One step down, and one back up. */
export const STEP = 0.75;
/** After the size steps a slow page draws fewer particles: this much of them per step, and never less than the least. */
export const LIGHT_STEP = 0.65;
export const LEAST_LIGHT = 0.3;
/** A step must bring at least this much, or it was for nothing. */
const GAIN = 0.9;
/** Steps tried in a row before they are all undone. */
const TRIES = 2;
/** After undone steps, or a step up that did not hold, wait this long before trying again. */
const WAIT_MS = 20000;
const UP_WAIT_MS = 4000;

export class Pace {
  /** Part of the full size, along each side. */
  scale = 1;
  /** 1..LEAST_LIGHT: how much of the finer extras to draw (Host.lightness). It does not come back by itself. */
  lightness = 1;
  private samples: number[] = [];
  private sum = 0;
  /** A trial of stepping down: where it started. */
  private trial: { scale: number; median: number; steps: number } | null = null;
  /** No stepping down until the picture rate gets clearly worse than this, or the wait is over. */
  private held: { median: number; until: number } | null = null;
  private time = 0;
  private upAt = 0;
  private upWait = UP_WAIT_MS;
  private wait = WAIT_MS;
  private wentUp = false;

  /**
   * One more picture came `ms` after the one before. `refresh` is the screen's own interval (measured), `steady` is false while
   * something passing is going on (compiling, uploading, just resized). `floor` is the smallest part that still looks good and
   * `bottom` the smallest at all: the floor is left only when the picture is still slow there. True when the size or the
   * lightness changed.
   */
  sample(ms: number, refresh: number, steady: boolean, floor: number, bottom: number): boolean {
    this.time += Math.min(ms, 1000);
    if (!steady || ms > HITCH_MS) return false;
    this.samples.push(ms);
    this.sum += ms;
    if (this.samples.length < WINDOW_N || this.sum < WINDOW_MS) return false;
    const median = [...this.samples].sort((a, b) => a - b)[this.samples.length >> 1];
    this.samples = [];
    this.sum = 0;
    return this.decide(median, refresh, floor, bottom);
  }

  private decide(median: number, refresh: number, floor: number, bottom: number): boolean {
    const slow = median > Math.max(SLOW_MS, refresh * 1.4);
    const before = this.scale;
    const trial = this.trial;
    if (trial) {
      if (median < trial.median * GAIN) {
        // it helped: what is still slow starts a new trial from here
        this.trial = null;
        this.wait = WAIT_MS;
      } else if (trial.steps < TRIES && this.scale > bottom + 1e-6) {
        trial.steps++;
        this.scale = this.down(floor, bottom);
        return this.scale !== before;
      } else {
        // no gain: the time is not spent on pixels
        this.trial = null;
        this.held = { median: trial.median, until: this.time + this.wait };
        this.wait *= 2;
        this.scale = trial.scale;
        return this.scale !== before;
      }
    }
    if (slow) {
      if (this.wentUp) this.upWait = Math.min(60000, this.upWait * 3);
      this.wentUp = false;
      // a smaller size did not help, or there is none left: it is not the pixels, so draw less
      if (this.held && this.time < this.held.until && median < this.held.median * 1.3) return this.lighten();
      this.held = null;
      this.scale = this.down(floor, bottom);
      if (this.scale !== before) {
        this.trial = { scale: before, median, steps: 1 };
        this.upAt = this.time + this.upWait;
      } else return this.lighten();
    } else {
      this.wentUp = false;
      if (this.scale < 1 && median <= Math.max(19, refresh * 1.2) && this.time >= this.upAt) {
        this.scale = Math.min(1, this.scale / STEP);
        this.wentUp = true;
        this.upAt = this.time + 1500;
      }
    }
    return this.scale !== before;
  }

  private lighten(): boolean {
    const before = this.lightness;
    this.lightness = Math.max(LEAST_LIGHT, before * LIGHT_STEP);
    return this.lightness !== before;
  }

  private down(floor: number, bottom: number): number {
    const low = this.scale <= floor + 1e-6 ? bottom : floor;
    return Math.max(Math.min(low, this.scale), this.scale * STEP);
  }

  reset(): void {
    this.scale = 1;
    this.lightness = 1;
    this.samples = [];
    this.sum = 0;
    this.trial = this.held = null;
    this.upWait = UP_WAIT_MS;
    this.wait = WAIT_MS;
    this.upAt = 0;
    this.wentUp = false;
  }
}

/** The screen's own frame interval from the recent animation frame intervals: the quick ones tell, whatever the page costs. */
export class Refresh {
  private recent: number[] = [];
  private value = 1000 / 60;
  private count = 0;

  add(ms: number): number {
    if (ms < 3 || ms > 100) return this.value;
    this.recent.push(ms);
    if (this.recent.length > 120) this.recent.shift();
    if (++this.count % 20 === 0) {
      const sorted = [...this.recent].sort((a, b) => a - b);
      // never taken for slower than 60: a page that is slow from the start must not pass for a slow screen
      this.value = Math.min(1000 / 60, sorted[sorted.length >> 3]);
    }
    return this.value;
  }
}

/** The most time one frame may move a page on: a fall slows on a slow frame rather than jumps. */
export const longestStep = (moves: unknown): number => (moves === 'fall' ? 0.05 : 0.1);

/**
 * The size to open with, from the unseen pictures timed at full size: a machine that draws them slower than smooth starts at the
 * smallest size that still looks good, so that it does not lag while the size steps down; `Pace` grows it again if there is room.
 */
export function openingScale(times: readonly number[], refresh: number, floor: number): number {
  if (!times.length) return 1;
  const median = [...times].sort((a, b) => a - b)[times.length >> 1];
  return median > Math.max(SLOW_MS, refresh * 1.4) ? floor : 1;
}

/** A picture slower than this, also at the smallest size, is not shown: the page keeps its stills. */
export const SLOW_PICTURE_MS = 150;

/**
 * Do these few timed pictures say the machine can draw the page? Two of one kind decide. With `hasty` (a smaller size is still
 * to be tried) one far too slow does alone; the last word needs two, so that one stall does not settle it. Pure.
 */
export function judge(times: readonly number[], hasty = false): 'fast' | 'slow' | 'more' {
  const slow = times.filter((t) => t > SLOW_PICTURE_MS).length;
  if (times.length - slow >= 2) return 'fast';
  if (slow >= 2 || (hasty && times.some((t) => t > SLOW_PICTURE_MS * 4))) return 'slow';
  return 'more';
}
