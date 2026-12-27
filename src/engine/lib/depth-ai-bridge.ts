/**
 * The seam between the AI Depth node (engine) and the model runtime (io). The engine has no model and no network: the app installs a
 * `DepthAiService` at start (src/io/depth-ai.ts); the command line installs nothing, so a job there fails with a plain sentence; the
 * tests install a fake one. Nothing in this file downloads, fetches or loads anything.
 */
import { faceChanged } from './face-signal';

/** The small model: what Live Depth uses and AI Depth's default. Pinned: the revision is part of the node's process signature, so a different model makes a result stale. */
export const DEPTH_AI_MODEL = {
  id: 'depth-anything-v2-small',
  /** Upstream repository commit the downloaded file comes from (see src/io/model-catalogue.ts). */
  revision: '4472b7362082ad9968fee890ca0f1e5aca36b93d',
} as const;

/**
 * The large model AI Depth can use instead (never Live Depth): Depth Anything 3 Mono Large, 4-bit build. It takes only these square
 * inputs, in half precision: the picture is stretched to the square and the depth is stretched back.
 */
export const DEPTH_AI_LARGE_MODEL = {
  id: 'depth-anything-3-mono-large',
  revision: '17ee0593a09b26b69e0922f1e794fa32b025349e',
  squareSizes: [252, 364, 518, 728, 1036],
} as const;

/** The square size nearest to the asked long side. */
export function nearestSquare(long: number, sizes: readonly number[]): number {
  return sizes.reduce((best, s) => (Math.abs(s - long) < Math.abs(best - long) ? s : best), sizes[0]);
}

/** How a picture becomes the model's input (the model catalogue in io reads these too). */
export const DEPTH_AI_INPUT = {
  /** Both sides of the input are a multiple of this. */
  multiple: 14,
  mean: [0.485, 0.456, 0.406],
  std: [0.229, 0.224, 0.225],
} as const;

/** The raw model output still on the graphics card (see `DepthEngine.inferGpu`). */
export interface DepthGpuOutput {
  /** `width * height` values, row after row: f32, or f16 packed two to a u32. */
  buffer: GPUBuffer;
  width: number;
  height: number;
  type: 'float32' | 'float16';
  /** Give the buffer back. Call it once the passes that read it are submitted. */
  dispose(): void;
}

export interface DepthInferenceResult {
  /** Raw model output, larger = nearer, `width * height` values (relative, affine-invariant: never compare two frames' numbers directly). */
  data: Float32Array;
  width: number;
  height: number;
}

/** One loaded model. Jobs are serialised inside the service; call `infer` one after the other. */
export interface DepthEngine {
  /**
   * Run the model on a picture. `rgba` is straight sRGB RGBA, `width x height`; the engine resizes it to a size the model takes
   * (long side about `long`, multiples of 14), runs it and returns the raw output at that size.
   */
  infer(rgba: Uint8ClampedArray, width: number, height: number, long: number, signal?: AbortSignal): Promise<DepthInferenceResult>;
  /**
   * The same run with nothing leaving the graphics card. `input` is a storage buffer on `device` holding float32 NCHW [1, 3, height, width],
   * already resized (`modelDims`) and normalised (`DEPTH_AI_INPUT`). Null when the model does not run on `device` (or it failed): use `infer`.
   * Missing when this engine never can.
   */
  inferGpu?(device: GPUDevice, input: GPUBuffer, width: number, height: number): Promise<DepthGpuOutput | null>;
  /** Which execution provider ran ('webgpu' | 'wasm'), for the panel. */
  readonly provider: string;
  /** Said to the user when the model runs on the CPU. */
  readonly note?: string;
}

export interface DepthAiService {
  /** Is the model file on this computer? (Never downloads.) `model` is a catalogue id; default the small one. */
  modelReady(model?: string): Promise<boolean>;
  /** Load (or reuse) a model. Throws a readable error when it is not downloaded or cannot run. */
  open(signal?: AbortSignal, model?: string): Promise<DepthEngine>;
}

let service: DepthAiService | null = null;

export function setDepthAiService(s: DepthAiService | null): void {
  service = s;
}

export function getDepthAiService(): DepthAiService | null {
  return service;
}

let readyHint: boolean | null = null;

/**
 * Is the model on this computer, as last heard from the model store? Null = not known. Set by the app when the model arrives or is removed
 * (src/io/depth-ai.ts), for what cannot wait for `modelReady()`: a node's summary line, and Live Depth's "ask again now".
 */
export function setDepthAiReadyHint(v: boolean | null): void {
  if (v === readyHint) return;
  readyHint = v;
  faceChanged();
}

export function depthAiReadyHint(): boolean | null {
  return readyHint;
}

/** Sentences shown when the job cannot start (the panel and the command line print them as they are). */
export const DEPTH_AI_MESSAGES = {
  noRuntime:
    'AI Depth needs the model runtime, which only the app has (the browser or the desktop app). Run it there once: the result is saved with the project, and exports and the command line then use it.',
  noModel: 'The AI depth model is not on this computer yet. Open Plugins, find "AI models", and press Download (50 MB, Apache-2.0). Nothing is downloaded until you do.',
  noLargeModel: 'The large depth model is not on this computer yet. Open Plugins, find "AI models", and press Download on Depth Anything 3 Mono Large (352 MB, Apache-2.0), or set Model to Small.',
} as const;
