/**
 * The seam between the Person Mask node (engine) and the person-cutout model (io). The engine has no model and no network: the app installs
 * a `PersonMaskService` at start (src/io/person-mask.ts); the command line installs nothing, so the node then outputs an empty mask and
 * says why; tests install a fake one. Nothing in this file loads or fetches anything.
 *
 * The model is Google's selfie segmenter (float16, Apache-2.0), run with the `@mediapipe/tasks-vision` package (Apache-2.0), the same
 * package and WebAssembly as Body Pose. The model file ships under `models/` and is loaded only when a Person Mask node asks.
 */

/** The one model the node uses (pinned; it ships with the app, see public/models/). */
export const PERSON_MASK_MODEL = {
  id: 'selfie-segmenter',
  file: 'selfie_segmenter.tflite',
  /** SHA-256 of the file, checked when the app loads it. */
  sha256: '191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b',
  bytes: 249537,
  license: 'Apache-2.0 (Google, MediaPipe selfie segmenter)',
  /** Long side of the picture handed to the model, in pixels (the model looks at 256 x 256). */
  long: 256,
} as const;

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
  /** Load (or reuse) the model. Throws a readable error when it cannot run. */
  open(): Promise<PersonMaskEngine>;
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
} as const;
