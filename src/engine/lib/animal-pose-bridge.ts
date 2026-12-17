/**
 * The seam between the Animal Pose node (engine) and the animal finder (io). The engine has no model and no network: the app installs an
 * `AnimalPoseService` at start (src/io/animal-pose.ts); the command line installs nothing, so the node then outputs no animals and says so;
 * tests install a fake one. Nothing in this file loads or fetches anything.
 *
 * Two models work together, both shipped with the app (public/models/) and loaded only when an Animal Pose node asks:
 *  - FINDER: Google's EfficientDet-Lite0 object detector (Apache-2.0, COCO classes), run with `@mediapipe/tasks-vision` (the WebAssembly is
 *    the one Body Pose and Face Capture share). It gives one box per animal.
 *  - SKELETON: our own 17-point animal model (scripts/animal-pose/, trained on AP-10K, DINOv2 ViT-S/14 backbone), run with onnxruntime-web.
 *    It looks at the animal cropped by its box.
 */

/**
 * The skeleton model for the PROCESSOR (WebAssembly; pinned; it ships with the app, see public/models/). Per-channel 8-bit copy (MatMul and
 * Gemm only), chosen on 500 COCO animals (scripts/animal-pose/published/variants_eval.md): closer to the full model and faster than the
 * per-tensor one. Change `file`, `sha256` and `bytes` together.
 */
export const ANIMAL_POSE_MODEL = {
  id: 'animal-pose-vits14-int8pc',
  file: 'animal-pose-vits14-int8pc.onnx',
  // From training run 47463210622 (scripts/animal-pose/published/), made by .github/workflows/animal-pose-eval.yml.
  sha256: '6c2accb39370ba023d6fab043b60fbce6c92b6c1b53bea27cfeae5a3d48e5fe8',
  bytes: 26340654,
  license: 'MIT for our training code; weights trained on AP-10K (CC BY 4.0) from DINOv2 (Apache-2.0)',
  /** Model input side and heatmap side, in pixels. */
  input: 224,
  heat: 56,
  keypoints: 17,
} as const;

/**
 * The skeleton model for the GRAPHICS CARD (WebGPU): the same network with fp16-stored weights and fp32 compute, which the card runs
 * several times faster than the processor runs the 8-bit file.
 * If the card cannot run it (or the file is missing) the app uses ANIMAL_POSE_MODEL on the processor instead.
 */
export const ANIMAL_POSE_MODEL_GPU = {
  id: 'animal-pose-vits14-w16',
  file: 'animal-pose-vits14-w16.onnx',
  sha256: '56f3f8407c4941cdd7981e5fad355e8dce1b69f52aee9481aff57567a5f4903b',
  bytes: 45197382,
  input: 224,
  heat: 56,
  keypoints: 17,
} as const;

/** The animal finder (pinned; ships with the app). */
export const ANIMAL_DETECTOR_MODEL = {
  id: 'efficientdet-lite0',
  file: 'efficientdet_lite0.tflite',
  sha256: '0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb',
  bytes: 4602795,
  license: 'Apache-2.0 (Google, MediaPipe object detector, EfficientDet-Lite0)',
} as const;

/** Which animals to look for. */
export type AnimalKind = 'all' | 'cat' | 'dog';

/** One animal as the finder found it in one frame, in normalised picture coordinates (0..1, y DOWN). */
export interface AnimalFound {
  /** 'cat', 'dog', 'horse', ... */
  label: string;
  /** How sure the finder is that this is the animal, 0..1. */
  score: number;
  /** [x0, y0, x1, y1] */
  box: [number, number, number, number];
  /** The 17 points in AP-10K order (see ANIMAL_POINTS in animal-pose.ts). */
  points: [number, number][];
  /** How sure the skeleton model is of each point (the peak of its heatmap), 0..1. Length 17. */
  pointScores: number[];
}

export interface AnimalPoseOptions {
  kind: AnimalKind;
  /** Most animals to follow (1..4). */
  max: number;
  /** Smallest finder score that counts as an animal, 0..1. */
  minConfidence: number;
  /** A live (playing) frame: the finder may be skipped and the last box reused, see `findEvery`. Exact frames (paused, scrubbed, exported) always run the finder. */
  live?: boolean;
  /** While live: run the finder on every Nth picture; in between the skeleton model is run on the last box, grown and moved with the skeleton. 1 = every picture. */
  findEvery?: number;
}

export interface AnimalPoseEngine {
  /**
   * `rgba` is straight sRGB RGBA, `width x height`. `timeMs` is the frame's time; `key` names the node asking.
   * Returns the animals, biggest first, already in picture coordinates.
   */
  detect(rgba: Uint8ClampedArray, width: number, height: number, timeMs: number, key: string, opts: AnimalPoseOptions): Promise<AnimalFound[]>;
  /** Where the skeleton model runs: 'webgpu' (graphics card) or 'wasm' (processor). Known once the models are loaded. */
  readonly provider: string;
}

export interface AnimalPoseService {
  /** Load (or reuse) the models. Throws a readable error when they cannot run. */
  open(): Promise<AnimalPoseEngine>;
}

let service: AnimalPoseService | null = null;

export function setAnimalPoseService(s: AnimalPoseService | null): void {
  service = s;
}

export function getAnimalPoseService(): AnimalPoseService | null {
  return service;
}

let lastProvider = '';
/** The page reports where the skeleton model runs once it knows ('webgpu' or 'wasm'), so the node can say so in plain words. */
export function setAnimalPoseProvider(p: string): void {
  lastProvider = p;
}
export function animalPoseProvider(): string {
  return lastProvider;
}
/** Shown on the node when the skeleton model runs on the processor: slow, and the user should know why and what helps. */
export const ANIMAL_POSE_SLOW_NOTE = 'Running without the graphics card in this browser, so it is slow (a few updates a second). Chrome or the desktop app is faster.';

/** Sentences for the node's summary line. */
export const ANIMAL_POSE_MESSAGES = {
  noRuntime: 'No animal finder here (it only runs in the app)',
  none: 'No animal found in this frame',
} as const;
