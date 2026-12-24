/**
 * How large a live page draws, from how long its pictures take. A slow machine is brought to a smooth picture within a couple of
 * seconds with one big step worked out from the measured time (cost goes with the area), not many small ones. Pure.
 */

/** Longer than this between pictures is not smooth. */
const SLOW_MS = 42;
/** What a step down aims for. */
const AIM_MS = 33;
/** Faster than this for long enough: there is room to draw larger again. */
const FAST_MS = 19;
/** A decision needs this much time or this many pictures. */
const WINDOW_MS = 600;
const WINDOW_N = 12;
/** Good windows in a row before growing. */
const FAST_WINDOWS = 25;

export class Pace {
  /** Part of the full size, along each side. */
  scale = 1;
  private samples: number[] = [];
  private sum = 0;
  private fast = 0;
  /** The first pictures (shaders, pictures arriving) and the one after each change say nothing. */
  private skip = 2;

  /**
   * One more picture took `ms`. `floor` is the smallest part that still looks good, `bottom` the smallest at all: the floor is
   * left only when the picture is still slow there. Returns true when the size changed.
   */
  sample(ms: number, floor: number, bottom: number): boolean {
    if (this.skip > 0) {
      this.skip--;
      return false;
    }
    this.samples.push(ms);
    this.sum += ms;
    const n = this.samples.length;
    if (n < WINDOW_N && !(n >= 2 && this.sum >= WINDOW_MS)) return false;
    const typical = [...this.samples].sort((a, b) => a - b)[n >> 1];
    this.samples = [];
    this.sum = 0;
    let next = this.scale;
    if (typical > SLOW_MS) {
      this.fast = 0;
      const low = this.scale <= floor + 1e-6 ? bottom : floor;
      next = Math.max(Math.min(low, this.scale), this.scale * Math.min(0.85, Math.sqrt(AIM_MS / typical)));
    } else if (typical < FAST_MS && this.scale < 1) {
      if (++this.fast >= FAST_WINDOWS) {
        this.fast = 0;
        next = Math.min(1, this.scale * 1.2);
      }
    } else this.fast = 0;
    if (next === this.scale) return false;
    this.scale = next;
    this.skip = 1;
    return true;
  }

  reset(): void {
    this.scale = 1;
    this.samples = [];
    this.sum = 0;
    this.fast = 0;
  }
}
