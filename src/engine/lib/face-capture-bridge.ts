/**
 * The seam between the Face Capture node (engine) and the face-finder model (io). The engine has no model and no network: the app installs
 * a `FaceCaptureService` at start (src/io/face-capture.ts); the command line installs nothing, so the node then outputs no faces and says
 * why; tests install a fake one. Nothing in this file loads or fetches anything.
 *
 * The model is Google's face landmarker (Apache-2.0), run with the `@mediapipe/tasks-vision` package (Apache-2.0), the same package and
 * WebAssembly Body Pose uses. The model file ships under `models/`, loaded only when a Face Capture node asks.
 */
import type { FacePerson } from '../types';

/** The one model the node uses (pinned; it ships with the app, see public/models/). */
export const FACE_CAPTURE_MODEL = {
  id: 'face-landmarker-float16',
  file: 'face_landmarker.task',
  /** SHA-256 of the file, checked when the app loads it. */
  sha256: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
  bytes: 3758596,
  license: 'Apache-2.0 (Google, MediaPipe face landmarker)',
  /** Long side of the picture handed to the model, in pixels. */
  long: 640,
} as const;

export interface FaceCaptureOptions {
  /** Most faces to look for (1..4). */
  max: number;
  /** Smallest confidence that a face is there, 0..1. */
  minConfidence: number;
  /** A live source is wired in: a jump in `timeMs` (the loop restarting) does not restart the tracking. */
  liveInput?: boolean;
}

export interface FaceCaptureEngine {
  /**
   * `rgba` is straight sRGB RGBA, `width x height`. `timeMs` is the frame's time (it may jump back when the user scrubs or the video loops);
   * `key` names the node asking, so that two nodes do not disturb each other's tracking. Returns faces already in the contract's axes.
   */
  detect(rgba: Uint8ClampedArray, width: number, height: number, timeMs: number, key: string, opts: FaceCaptureOptions): Promise<FacePerson[]>;
  /** Which delegate ran ('gpu' | 'cpu'). */
  readonly provider: string;
}

export interface FaceCaptureService {
  /** Load (or reuse) the model. Throws a readable error when it cannot run. */
  open(): Promise<FaceCaptureEngine>;
}

let service: FaceCaptureService | null = null;

export function setFaceCaptureService(s: FaceCaptureService | null): void {
  service = s;
}

export function getFaceCaptureService(): FaceCaptureService | null {
  return service;
}

/** Sentences for the node's summary line. */
export const FACE_CAPTURE_MESSAGES = {
  noRuntime: 'No face finder here (it only runs in the app)',
  failed: 'The face finder could not run',
} as const;
