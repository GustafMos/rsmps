/**
 * The seam between the Person Mask node (engine) and the person-cutout model (io). The engine has no model and no network: the app installs
 * a `PersonMaskService` at start (src/io/person-mask.ts); the command line installs nothing, so the node then outputs an empty mask and
 * says why; tests install a fake one. Nothing in this file loads or fetches anything.
 *
 * The models are Google's selfie segmenters (Apache-2.0), run with the `@mediapipe/tasks-vision` package (Apache-2.0), the same
 * package and WebAssembly as Body Pose. The model files ship under `models/` and one is loaded only when a Person Mask node asks for it.
 */

/** The model behind Quality: Fast (pinned; it ships with the app, see public/models/). */
export const PERSON_MASK_MODEL = {
  id: 'selfie-segmenter',
  file: 'selfie_segmenter.tflite',
  /** SHA-256 of the file, checked when the app loads it. */
  sha256: '191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b',
  bytes: 249537,
  license: 'Apache-2.0 (Google, MediaPipe selfie segmenter)',
  /** Long side of the picture handed to the model, in pixels (the model looks at 256 x 256). */
  long: 256,
  /** How the person map is read: the last mask is the person. */
  person: 'last-mask',
} as const;

/**
 * The model behind Quality: Better: Google's multiclass selfie segmenter. It answers with six confidence masks (background, hair, body skin,
 * face skin, clothes, others); the person is everything that is not background. Ships with the app like the others, loaded only when a
 * node asks for Better.
 */
export const PERSON_MASK_BETTER_MODEL = {
  id: 'selfie-multiclass',
  file: 'selfie_multiclass_256x256.tflite',
  sha256: 'c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0',
  bytes: 16371837,
  license: 'Apache-2.0 (Google, MediaPipe multiclass selfie segmenter)',
  long: 256,
  /** The first mask is the background: the person is 1 minus it. */
  person: 'not-background',
  classes: 6,
} as const;

export type PersonMaskQuality = 'fast' | 'better';

export const PERSON_MASK_MODELS = { fast: PERSON_MASK_MODEL, better: PERSON_MASK_BETTER_MODEL } as const;

/** 'new' = not asked for yet, 'ready' = it has loaded at least once (a released model loads again quickly). */
export type PersonMaskStatus = { state: 'new' | 'loading' | 'ready' } | { state: 'failed'; error: string };

/** A person-probability mask: `data[y * width + x]` in 0..1 (1 = person). */
export interface PersonMaskResult {
  data: Float32Array;
  width: number;
  height: number;
}

export interface PersonMaskEngine {
  /**
   * `rgba` is straight sRGB RGBA, `width x height`. `timeMs` is the frame's time (it may jump back when the user scrubs or the video
   * loops); `key` names the node asking, so that two nodes do not disturb each other.
   */
  segment(rgba: Uint8ClampedArray, width: number, height: number, timeMs: number, key: string): Promise<PersonMaskResult>;
  /** Which delegate ran ('gpu' | 'cpu'). */
  readonly provider: string;
}

export interface PersonMaskService {
  /** Load (or reuse) the model of this quality (default 'fast'). Throws a readable error when it cannot run. */
  open(quality?: PersonMaskQuality): Promise<PersonMaskEngine>;
  /** How far the model of this quality is. Absent (tests): it counts as ready. */
  status?(quality: PersonMaskQuality): PersonMaskStatus;
}

let service: PersonMaskService | null = null;

export function setPersonMaskService(s: PersonMaskService | null): void {
  service = s;
}

export function getPersonMaskService(): PersonMaskService | null {
  return service;
}

/** Sentences for the node's summary line. */
export const PERSON_MASK_MESSAGES = {
  noRuntime: 'No person finder here (it only runs in the app)',
  failed: 'The person finder could not run',
  loading: 'Loading the Better model, showing Fast until it is ready',
  betterFailed: 'Better could not load',
  showingFast: 'Showing Fast.',
} as const;
