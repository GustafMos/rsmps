/**
 * Live Depth: turning one raw model output after another into 0..1 depth that does not flicker. No GPU, no model.
 *
 * The model's numbers are relative (their scale and offset float from picture to picture), and live there is no whole clip to
 * normalise over (lib/depth-ai-math.ts does that for AI Depth). So each new output is first fitted onto the one before it
 * (`alignAffine`), its robust range is taken in those shared coordinates, the range is eased towards it, and the result is
 * blended with the previous frame. The stored reference is rescaled to the eased range every time, so nothing drifts over hours.
 */
import { alignAffine, blendFrames, normaliseDepth, robustRange, type DepthRange } from './depth-ai-math';

export interface LiveDepthState {
  /** This frame in shared coordinates (the eased range is 0..1), not clipped: what the next frame is fitted onto. */
  ref: Float32Array;
  /** The finished depth, 0..1, 1 = near. */
  depth: Float32Array;
  width: number;
  height: number;
  signature: string;
  timeMs: number;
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

export function steadyDepth(prev: LiveDepthState | null, raw: { data: Float32Array; width: number; height: number }, o: SteadyOptions): LiveDepthState {
  const { data, width, height } = raw;
  const keep = Math.min(1, Math.max(0, o.steady)) * MAX_KEEP;
  const past = prev && !o.fresh && keep > 0 && prev.signature === o.signature && prev.width === width && prev.height === height && o.timeMs >= prev.timeMs ? prev : null;
  const aligned = new Float32Array(data.length);
  let range: DepthRange;
  if (past) {
    const fit = alignAffine(past.ref, data, FIT_SAMPLES);
    for (let i = 0; i < data.length; i++) aligned[i] = fit.scale * data[i] + fit.shift;
    const now = robustRange(aligned);
    // the previous range is 0..1 in these coordinates
    range = { lo: now.lo * (1 - keep), hi: 1 + (now.hi - 1) * (1 - keep) };
  } else {
    aligned.set(data);
    range = robustRange(aligned);
  }
  const span = Math.max(1e-6, range.hi - range.lo);
  let depth = normaliseDepth(aligned, range);
  if (past) depth = blendFrames(depth, past.depth, keep, new Float32Array(depth.length));
  for (let i = 0; i < aligned.length; i++) aligned[i] = (aligned[i] - range.lo) / span;
  return { ref: aligned, depth, width, height, signature: o.signature, timeMs: o.timeMs };
}
