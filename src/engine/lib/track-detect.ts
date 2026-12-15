/**
 * GPU → CPU glue for detectors: reduce a strength mask to a fixed analysis grid, read it back and
 * label connected components. The grid is ALWAYS 256 texels on the long side, whatever the input size,
 * so a 2x larger copy of an image produces (nearly) identical normalised regions.
 */
import type { ImageValue, MaskValue, NodeGpu, Region } from '../types';
import { createLiveTracker } from './live-detect';
import { componentsToRegions, labelComponentsEx, type DetectOptions } from './track-core';

export const ANALYSIS_LONG = 256;

export function analysisSize(w: number, h: number): { width: number; height: number } {
  const s = ANALYSIS_LONG / Math.max(1, Math.max(w, h));
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

/** Box-filter resample to the analysis grid (area average when shrinking, linear when growing). */
export function toAnalysisGrid(gpu: NodeGpu, src: ImageValue | MaskValue): ImageValue {
  const size = analysisSize(src.width, src.height);
  const foot = Math.max(src.width / size.width, src.height / size.height);
  return gpu.pass({
    label: 'track-analysis-grid',
    size: { ...size, unit: 1 },
    textures: { src },
    uniforms: { taps: Math.min(8, Math.max(1, Math.ceil(foot))) },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2f(textureDimensions(src));
  let foot = dims / u.size;
  let n = i32(u.taps);
  var acc = vec4f(0.0);
  for (var j = 0; j < n; j++) {
    for (var i = 0; i < n; i++) {
      let o = (vec2f(f32(i), f32(j)) + 0.5) / u.taps - 0.5;
      acc += textureSampleLevel(src, smp, uv + o * foot / dims, 0.0);
    }
  }
  return acc / (u.taps * u.taps);
}`,
  });
}

/** Detect regions in a strength mask (red channel, 0.5 = on/off boundary). */
export async function regionsFromStrength(gpu: NodeGpu, strength: ImageValue | MaskValue, o: DetectOptions, label: string): Promise<Region[]> {
  const grid = toAnalysisGrid(gpu, strength);
  const data = await gpu.read(grid, false);
  const { comps, labels } = labelComponentsEx(data, grid.width, grid.height, 128);
  return componentsToRegions(comps, grid.width, grid.height, o, label, labels);
}

/** One finder job at a time per node: live frames never wait for the graphics card (lib/live-detect.ts); exports and scrubbing stay exact. */
const tracker = createLiveTracker<Region[]>();

export interface LiveRegionsRequest {
  /** The node's `ctx.path`. */
  path: string;
  /** Frame time in seconds. */
  seconds: number;
  /** 'final' quality: always wait for this frame's own result. */
  exact: boolean;
  /** What the picture depends on besides the settings (`ctx.inputSignature(...)`). */
  inputSignature: string;
}

/**
 * Same result as `regionsFromStrength`, but while playing live the frame starts the read-back and carries on at once with the newest
 * finished result (one job old). Exports, 'final' quality, scrubbing, the first frame and a repeated frame wait for their own picture.
 */
export function regionsFromStrengthLive(gpu: NodeGpu, strength: ImageValue | MaskValue, o: DetectOptions, label: string, req: LiveRegionsRequest): Promise<Region[]> {
  return tracker.run(req.path, {
    timeMs: req.seconds * 1000,
    exact: req.exact,
    signature: `${req.inputSignature}|${label}|${JSON.stringify(o)}`,
    job: () => {
      // The shrink and the read-back are queued right here, before anything is awaited: the frame may end (and its textures be reused)
      // before the bytes arrive, and nothing below touches the texture again.
      const grid = toAnalysisGrid(gpu, strength);
      const { width, height } = grid;
      const read = gpu.read(grid, false);
      return read.then((data) => {
        const { comps, labels } = labelComponentsEx(data, width, height, 128);
        return componentsToRegions(comps, width, height, o, label, labels);
      });
    },
  });
}

/** Forget what the live finders remember (tests). */
export function resetLiveRegions(): void {
  tracker.reset();
}
