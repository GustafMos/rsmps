/** Playback clock and the adaptive resolution controller. Pure. */

export interface ClockResult {
  frame: number;
  /** How many times the clip has wrapped since the clock started (loop mode). */
  cycle: number;
  /** True when playback should stop (end reached, not looping). */
  ended: boolean;
}

/**
 * Frame index = startFrame + floor(elapsed * fps). Frames are dropped, never stretched:
 * the clock always follows wall time.
 */
export function frameAtTime(startFrame: number, elapsedMs: number, fps: number, totalFrames: number, loop: boolean): ClockResult {
  const raw = startFrame + Math.floor((Math.max(0, elapsedMs) * fps) / 1000);
  if (loop) return { frame: raw % totalFrames, cycle: Math.floor(raw / totalFrames), ended: false };
  if (raw >= totalFrames) return { frame: totalFrames - 1, cycle: 0, ended: true };
  return { frame: raw, cycle: 0, ended: false };
}

export const PROXY_LEVELS = [1, 0.75, 0.5, 0.35, 0.25] as const;

/** The coarsest preview level that is still at least `scale` (never blurrier than asked). 0 when nothing is asked for. */
export function proxyLevelAtLeast(scale: number): number {
  if (!(scale > 0)) return 0;
  let level: number = PROXY_LEVELS[0];
  for (const l of PROXY_LEVELS) if (l >= scale - 1e-6) level = l;
  return level;
}

export interface ProxyTuning {
  /** Frames ignored after warmup() (shader compiles, cold caches). */
  warmupFrames: number;
  /** Size of the median window that decides over / under budget. */
  window: number;
  /** Consecutive over-budget medians before stepping down (levels above the floor). */
  lowerAfter: number;
  /** Median above budget * this counts as over. */
  overFactor: number;
  /** With no cost model: median below budget * this counts as comfortable (the cost is then assumed to follow the pixels). */
  underFactor: number;
  /** A climb needs its reason for this long before it happens (ms). */
  raiseAfterMs: number;
  /** A level abandoned for being too slow is not retried for this long (ms); doubles each time the same level is abandoned again. */
  retryAfterMs: number;
  /** Cap of that doubling (ms). */
  maxRetryAfterMs: number;
  /** Index of the lowest level used without sustained proof (0.5). */
  floorIndex: number;
  /** Over budget at the floor for this long before going below it (ms). */
  belowFloorAfterMs: number;
  /** Frames of one level whose median is what the cost model learns from (longer than `window`: steadier with noise). */
  modelWindow: number;
  /** Frames at a new level before the step that led there is judged. */
  judgeFrames: number;
  /** A step down must save at least this share of the frame time, else size does not help and it is undone. */
  minSaving: number;
  /**
   * A finer level is taken whatever the budget when it costs at most this share more than the coarsest one. Two levels measured this
   * close to each other count as costing the same.
   */
  freeCost: number;
  /** With a cost model: climb when the finer level is predicted under budget * this. Also the margin of a trial step up. */
  climbUnder: number;
  /** With no cost model: this long at a level with steady costs before one trial step up (ms). */
  probeAfterMs: number;
  /**
   * After "size does not help", a step down is not tried again for this long (doubling) unless the costs change; also the age at which what a finer
   * level cost is forgotten while there is room in the budget (costs can fall without this level's time moving much) (ms).
   */
  sizeRetryMs: number;
  /** The frame time of a level moving by more than this share means the costs changed: what was learned elsewhere is forgotten. */
  changeBy: number;
  /** ...for this many frames in a row. */
  changeFrames: number;
  /** A frame over median * this AND at least `hitchExtraMs` slower is a hitch (load, compile, garbage collection): not counted. */
  hitchFactor: number;
  hitchExtraMs: number;
  /** This many hitches in a row are not hitches any more: the measuring starts over from them (the level stays). */
  stallFrames: number;
}

export const DEFAULT_TUNING: ProxyTuning = {
  warmupFrames: 8,
  window: 5,
  lowerAfter: 6,
  overFactor: 1.0,
  underFactor: 0.55,
  raiseAfterMs: 1500,
  retryAfterMs: 10_000,
  maxRetryAfterMs: 120_000,
  floorIndex: 2,
  belowFloorAfterMs: 2000,
  modelWindow: 15,
  judgeFrames: 10,
  minSaving: 0.1,
  freeCost: 0.07,
  climbUnder: 0.85,
  probeAfterMs: 8000,
  sizeRetryMs: 120_000,
  changeBy: 0.25,
  changeFrames: 5,
  hitchFactor: 3,
  hitchExtraMs: 50,
  stallFrames: 3,
};

/** A measured frame time of one level. */
interface Sample {
  ms: number;
  at: number;
}

const medianOf = (a: number[]): number => [...a].sort((x, y) => x - y)[a.length >> 1];
const area = (i: number): number => PROXY_LEVELS[i] * PROXY_LEVELS[i];

/**
 * Chooses the playback proxy scale, calmly. Not all of a frame's time follows the picture size (a model run costs the same at every
 * size), so it learns `time(p) = fixed + perPixel * p^2` from the levels it has measured:
 * - it looks at the median of the last few render times, and hitches are not counted at all;
 * - over budget for a while it steps down one level, if that is expected to save time; the step is judged and undone when it did not;
 * - it climbs one level when the finer one is predicted to fit, or costs next to nothing more than the coarsest;
 * - a level abandoned for being too slow waits (longer each time) before it is retried.
 * The level and what was learned survive pause/play and loop wraps; `graphChanged()` forgets what was learned, `reset()` also returns to
 * the finest level.
 */
export class ProxyController {
  private idx = 0;
  /** The level was lowered because pictures were too slow or memory ran out (not only by the viewer's limit). Cleared when it is back at the limit. */
  private slowed = false;
  /** Index of the finest level allowed (the viewer is small: finer than this would only be thrown away). */
  private ceilIdx = 0;
  /** Index of the coarsest level allowed (see `setFloor`). */
  private minIdx = PROXY_LEVELS.length - 1;
  private times: number[] = [];
  private history: number[] = [];
  private warm = 0;
  private over = 0;
  private overSince = -1;
  private underSince = -1;
  private levelSince = -1;
  /** The hitches in a row so far. */
  private run: number[] = [];
  private abandonedUntil: number[] = PROXY_LEVELS.map(() => 0);
  private abandoned: number[] = PROXY_LEVELS.map(() => 0);
  private samples: (Sample | null)[] = PROXY_LEVELS.map(() => null);
  /** What this level cost when it was first measured (to notice that the costs changed). */
  private anchor = -1;
  private changed = 0;
  /** The step that led to the current level, until it has been judged. */
  private trial: { from: number; ms: number } | null = null;
  /** A step down saved nothing: none until then (longer each time it happens again). */
  private noHelpUntil = -1;
  private noHelps = 0;

  constructor(private t: ProxyTuning = DEFAULT_TUNING) {
    this.warm = t.warmupFrames;
  }

  get proxy(): number {
    return PROXY_LEVELS[this.idx];
  }

  /** The finest level playback may use (see `setCeiling`). */
  get ceiling(): number {
    return PROXY_LEVELS[this.ceilIdx];
  }

  /**
   * The finest level worth rendering (see `playbackProxyCap`). Playback starts there instead of at full size, and the controller never
   * climbs above it. Changing it restarts the measuring only when the current level has to change.
   */
  setCeiling(cap: number): void {
    let i = PROXY_LEVELS.findIndex((l) => l <= cap + 1e-6);
    if (i < 0) i = PROXY_LEVELS.length - 1;
    if (i === this.ceilIdx) return;
    // A level that sits at the limit only because of the limit (nothing was measured as too slow) follows the limit up again:
    // a viewer that was tiny while the page loaded, or one the user enlarged, must not leave playback at a quarter size.
    const atLimit = this.idx === this.ceilIdx && !this.slowed;
    this.ceilIdx = i;
    if (this.idx < i || (atLimit && this.idx > i)) {
      this.trial = null;
      this.move(i);
    }
  }

  /** Never go coarser than this level (0 = no limit). The ceiling wins when the floor is finer than it. */
  setFloor(floor: number): void {
    const i = PROXY_LEVELS.findIndex((l) => l <= floor + 1e-6);
    this.minIdx = floor > 0 && i >= 0 ? i : PROXY_LEVELS.length - 1;
    const lowest = Math.max(this.minIdx, this.ceilIdx);
    if (this.idx > lowest) {
      this.trial = null;
      this.move(lowest);
    }
  }

  /** Back to the finest allowed level (the user changed the proxy mode, or the frame budget changed). */
  reset(): void {
    this.idx = this.ceilIdx;
    this.slowed = false;
    this.graphChanged();
  }

  /** Another picture is rendered now: keep the level, forget what was learned about its costs. */
  graphChanged(): void {
    this.abandonedUntil = PROXY_LEVELS.map(() => 0);
    this.abandoned = PROXY_LEVELS.map(() => 0);
    this.samples = PROXY_LEVELS.map(() => null);
    this.anchor = -1;
    this.trial = null;
    this.noHelpUntil = -1;
    this.noHelps = 0;
    this.levelSince = -1;
    this.warmup();
  }

  /** Out of memory: drop one resolution level now. */
  forceLower(now: number = performance.now()): void {
    if (this.idx < PROXY_LEVELS.length - 1) {
      this.abandonedUntil[this.idx] = now + this.t.retryAfterMs * 3;
      this.trial = null;
      this.move(this.idx + 1);
    }
  }

  /** Playback started (or was interrupted): keep the level and what was learned, but ignore the next frames and restart timers. */
  warmup(): void {
    this.warm = this.t.warmupFrames;
    this.restartWindow();
    this.over = 0;
    this.overSince = -1;
    this.underSince = -1;
    this.changed = 0;
  }

  /** Feed the time one rendered frame took (ms) at wall-clock `now` (ms). Returns the proxy for the next frame. */
  report(renderMs: number, budgetMs: number, now: number = performance.now()): number {
    if (this.warm > 0) {
      this.warm--;
      return this.proxy;
    }
    const t = this.t;
    if (this.levelSince < 0) this.levelSince = now;
    if (this.times.length >= 3) {
      const usual = medianOf(this.times);
      if (renderMs > usual * t.hitchFactor && renderMs - usual >= t.hitchExtraMs) {
        this.run.push(renderMs);
        if (this.run.length >= t.stallFrames) {
          // a stall, or the project became much heavier: start over from these frames, so a real rise is answered no later
          this.over = medianOf(this.run) > budgetMs * t.overFactor ? this.run.length - 1 : 0;
          this.overSince = -1;
          this.underSince = -1;
          this.times = this.run.slice();
          this.history = this.run.slice();
          this.run = [];
        }
        return this.proxy;
      }
    }
    this.run = [];
    this.times.push(renderMs);
    if (this.times.length > t.window) this.times.shift();
    this.history.push(renderMs);
    if (this.history.length > t.modelWindow) this.history.shift();
    if (this.times.length < t.window) return this.proxy;
    const median = medianOf(this.times);
    this.noteChange(median, now);
    const settled = medianOf(this.history);
    this.samples[this.idx] = { ms: settled, at: now };

    if (this.noHelpUntil >= 0 && now >= this.noHelpUntil) {
      this.noHelpUntil = -1;
      this.forgetOtherLevels(); // try again: what "no help" was learned from is old
    }
    if (this.anchor < 0 && this.history.length >= t.judgeFrames) this.anchor = settled;
    const over = median > budgetMs * t.overFactor;
    if (over) {
      this.over++;
      if (this.overSince < 0) this.overSince = now;
    } else {
      this.over = 0;
      this.overSince = -1;
    }
    if (this.trial) {
      // nothing else moves until the last step is judged
      if (this.history.length >= t.judgeFrames) this.judge(settled, budgetMs, now);
      if (this.trial || this.warm > 0) return this.proxy;
    }
    if (!over) this.forgetOldFiner(median, budgetMs, now);

    const predict = this.model(settled);
    if (over && this.idx < Math.min(this.minIdx, PROXY_LEVELS.length - 1)) {
      const atFloor = this.idx >= t.floorIndex;
      const ready = atFloor ? now - this.overSince >= t.belowFloorAfterMs : this.over >= t.lowerAfter;
      const helps = this.noHelpUntil < 0 && (!predict || predict(this.idx + 1) <= settled * (1 - t.minSaving));
      if (ready && helps) {
        this.underSince = -1;
        this.abandon(this.idx, now);
        this.trial = { from: this.idx, ms: settled };
        this.move(this.idx + 1);
        return this.proxy;
      }
    }

    const up = this.idx - 1;
    let want = false;
    if (up >= this.ceilIdx) {
      if (predict) {
        const then = predict(up);
        want = then < budgetMs * t.climbUnder || then <= predict(PROXY_LEVELS.length - 1) * (1 + t.freeCost);
      } else if (median < budgetMs * t.underFactor && median * (area(up) / area(this.idx)) < budgetMs * 0.9) {
        want = true;
      } else {
        // nothing is known about the finer level: try it once in a while (at the coarsest level it is the only way to learn anything)
        want = now - this.levelSince >= t.probeAfterMs && (median < budgetMs * t.climbUnder || this.idx === PROXY_LEVELS.length - 1);
      }
    }
    if (!want) this.underSince = -1;
    else {
      if (this.underSince < 0) this.underSince = now;
      if (now - this.underSince >= t.raiseAfterMs && now >= this.abandonedUntil[up]) {
        this.trial = { from: this.idx, ms: settled };
        this.move(up);
      }
    }
    return this.proxy;
  }

  /** The step to this level has been measured: was it worth it? */
  private judge(ms: number, budgetMs: number, now: number): void {
    const { from, ms: before } = this.trial!;
    this.trial = null;
    // Saving more than the pixels could explain: something else ended meanwhile (a load), so the old figure says nothing.
    if (ms < before * Math.min(1, area(this.idx) / area(from)) * 0.75) this.samples[from] = null;
    if (from < this.idx) {
      // went down
      if (ms > before * (1 - this.t.minSaving)) {
        this.noHelpUntil = now + this.t.sizeRetryMs * 2 ** this.noHelps++;
        this.abandonedUntil[from] = 0;
        this.abandoned[from]--;
        this.move(from);
      }
    } else if (ms > budgetMs * this.t.overFactor && ms > before * (1 + this.t.minSaving)) {
      // went up and it does not fit
      this.abandon(this.idx, now);
      this.move(from);
    }
  }

  /** Predicted frame time of a level, or null while only one level has been measured. Anchored at the current level's time. */
  private model(here: number): ((i: number) => number) | null {
    let other = -1;
    this.samples.forEach((s, i) => {
      if (s && i !== this.idx && (other < 0 || s.at > this.samples[other]!.at)) other = i;
    });
    if (other < 0) return null;
    const there = this.samples[other]!.ms;
    // two levels this close in time: the difference is noise, and stretched over the other levels it would mislead
    const slope = Math.abs(here - there) <= this.t.freeCost * Math.max(here, there) ? 0 : (here - there) / (area(this.idx) - area(other));
    const perPixel = Math.min(Math.max(0, slope), here / area(this.idx)); // fixed and perPixel are both >= 0
    const fixed = here - perPixel * area(this.idx);
    return (i) => fixed + perPixel * area(i);
  }

  /** With room in the budget, an old figure for a finer level must not keep playback small for good. */
  private forgetOldFiner(median: number, budgetMs: number, now: number): void {
    if (median >= budgetMs * this.t.climbUnder) return;
    // each time the level proved too slow, the figure is believed twice as long
    this.samples = this.samples.map((s, i) => (s && i < this.idx && now - s.at >= this.t.sizeRetryMs * 2 ** Math.max(0, this.abandoned[i] - 1) ? null : s));
  }

  private noteChange(median: number, now: number): void {
    if (this.anchor < 0 || Math.abs(median - this.anchor) <= this.anchor * this.t.changeBy) {
      this.changed = 0;
      return;
    }
    if (++this.changed < this.t.changeFrames) return;
    this.changed = 0;
    this.anchor = -1;
    this.levelSince = now; // a trial step waits for steady costs
    this.history = [...this.times];
    this.noHelpUntil = -1;
    this.noHelps = 0;
    this.forgetOtherLevels();
  }

  private forgetOtherLevels(): void {
    this.samples = this.samples.map((s, i) => (i === this.idx ? s : null));
  }

  private abandon(i: number, now: number): void {
    const times = ++this.abandoned[i];
    this.abandonedUntil[i] = now + Math.min(this.t.maxRetryAfterMs, this.t.retryAfterMs * 2 ** (times - 1));
  }

  private move(i: number): void {
    if (i > this.idx && i > this.ceilIdx) this.slowed = true;
    if (i <= this.ceilIdx) this.slowed = false;
    this.idx = i;
    this.anchor = -1;
    this.levelSince = -1;
    this.warmup();
  }

  private restartWindow(): void {
    this.times = [];
    this.history = [];
    this.run = [];
  }
}
