/**
 * Live Depth: turning one raw model output after another into 0..1 depth that does not flicker. No GPU, no model.
 *
 * The model's numbers are relative (their scale and offset float from picture to picture), and live there is no whole clip to
 * normalise over (lib/depth-ai-math.ts does that for AI Depth). So each new output is first fitted onto the one before it
 * (`alignAffine`), its robust range is taken in those shared coordinates, the range is eased towards it, and the result is
 * blended with the previous frame wherever nothing moved. The stored reference is rescaled to the eased range every time, so nothing drifts over hours.
 */
import { alignAffine, normaliseDepth, RANGE_HEADROOM, robustRange, type DepthRange } from './depth-ai-math';

/** What the next frame needs of this one. */
export interface LivePast {
  /** This frame (or a fixed grid of samples of it) in shared coordinates (the eased range is 0..1), not clipped: what the next is fitted onto. */
  ref: Float32Array;
  /** The model output's size. */
  width: number;
  height: number;
  signature: string;
  timeMs: number;
}

export interface LiveDepthState extends LivePast {
  /** The finished depth, 0..1, 1 = near. */
  depth: Float32Array;
}

export interface SteadyOptions {
  timeMs: number;
  signature: string;
  /** Forget the past (an exact frame: export, scrub), so the result depends on this picture alone. */
  fresh: boolean;
  /** 0..1, the Steadiness setting. */
  steady: number;
}

/** Most of the past that the highest Steadiness keeps per new result. */
const MAX_KEEP = 0.85;
/** Pixels the fit looks at: enough for two numbers, cheap enough for every live result. */
const FIT_SAMPLES = 1024;

export interface LiveFit {
  /** Raw model output to shared coordinates: `scale * raw + shift`. */
  scale: number;
  shift: number;
  /** The eased range in those coordinates. */
  range: DepthRange;
  /** Share of the previous finished depth to keep in this one (0 = none, the past was not used). */
  keep: number;
  /** The given values in the eased range's 0..1: `LivePast.ref` of this frame. */
  ref: Float32Array;
}

/**
 * Fit one raw output (all of it, or the same grid of samples of it every time) onto the previous one and ease the range. `size` is the
 * model output's size: a past of another size, signature or a later time is not used.
 */
export function fitLive(prev: LivePast | null, data: Float32Array, size: { width: number; height: number }, o: SteadyOptions): LiveFit {
  let keep = Math.min(1, Math.max(0, o.steady)) * MAX_KEEP;
  const past = prev && !o.fresh && keep > 0 && prev.signature === o.signature && prev.width === size.width && prev.height === size.height && prev.ref.length === data.length && o.timeMs >= prev.timeMs ? prev : null;
  if (!past) keep = 0;
  const aligned = new Float32Array(data.length);
  let range: DepthRange;
  let scale = 1;
  let shift = 0;
  if (past) {
    const fit = alignAffine(past.ref, data, FIT_SAMPLES);
    ({ scale, shift } = fit);
    for (let i = 0; i < data.length; i++) aligned[i] = scale * data[i] + shift;
    const now = robustRange(aligned);
    // the previous range is 0..1 in these coordinates
    range = { lo: now.lo * (1 - keep), hi: 1 + (now.hi - 1) * (1 - keep) };
  } else {
    aligned.set(data);
    range = robustRange(aligned);
  }
  const span = Math.max(1e-6, range.hi - range.lo);
  for (let i = 0; i < aligned.length; i++) aligned[i] = (aligned[i] - range.lo) / span;
  return { scale, shift, range, keep, ref: aligned };
}

/** The same mapping `normaliseDepth` does on a fit, as one line for a shader: `clamp(raw * gain + offset, 0, 1)`. */
export function depthLine(fit: Pick<LiveFit, 'scale' | 'shift' | 'range'>): { gain: number; offset: number } {
  const span = fit.range.hi - fit.range.lo;
  const lo = fit.range.lo - span * RANGE_HEADROOM;
  const k = 1 / (span * (1 + 2 * RANGE_HEADROOM));
  return { gain: fit.scale * k, offset: (fit.shift - lo) * k };
}

/** A pixel whose depth moved by less than the first is flicker and is blended in full; by more than the second, something moved there and nothing of the past is kept. */
export const MOVED = [0.05, 0.15] as const;
/** The finished depth of one pixel: `now` blended with the last picture's, except where something moved (a blend there would leave a ghost of it behind). */
export function settle(now: number, past: number, keep: number): number {
  const x = Math.min(1, Math.max(0, (Math.abs(now - past) - MOVED[0]) / (MOVED[1] - MOVED[0])));
  return now + (past - now) * keep * (1 - x * x * (3 - 2 * x));
}

export function steadyDepth(prev: LiveDepthState | null, raw: { data: Float32Array; width: number; height: number }, o: SteadyOptions): LiveDepthState {
  const { data, width, height } = raw;
  const fit = fitLive(prev, data, raw, o);
  const aligned = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) aligned[i] = fit.scale * data[i] + fit.shift;
  const depth = normaliseDepth(aligned, fit.range);
  if (fit.keep > 0) for (let i = 0; i < depth.length; i++) depth[i] = settle(depth[i], prev!.depth[i], fit.keep);
  return { ref: fit.ref, depth, width, height, signature: o.signature, timeMs: o.timeMs };
}
