/**
 * The seam between the Body Pose node (engine) and the body-finder model (io). The engine has no model and no network: the app installs a
 * `BodyPoseService` at start (src/io/body-pose.ts); the command line installs nothing, so the node then outputs nobody and says why;
 * tests install a fake one. Nothing in this file loads or fetches anything.
 *
 * The model is Google's pose landmarker ("full", Apache-2.0), run with the `@mediapipe/tasks-vision` package (Apache-2.0). The model file
 * ships under `models/` and the package's WebAssembly under `mediapipe/`, both loaded only when a Body Pose node asks.
 */
import type { BodyPerson } from '../types';

/** The one model the node uses (pinned; it ships with the app, see public/models/). */
export const BODY_POSE_MODEL = {
  id: 'pose-landmarker-full',
  file: 'pose_landmarker_full.task',
  /** SHA-256 of the file, checked when the app loads it. */
  sha256: '4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad',
  bytes: 9398198,
  license: 'Apache-2.0 (Google, MediaPipe pose landmarker)',
  /** Long side of the picture handed to the model, in pixels. */
  long: 640,
} as const;

export interface BodyPoseOptions {
  /** Most people to look for (1..4). */
  max: number;
  /** Smallest overall confidence that counts as a person, 0..1. */
  minConfidence: number;
  /** A live source is wired in: a jump in `timeMs` (the loop restarting) does not restart the tracking. */
  liveInput?: boolean;
}

export interface BodyPoseEngine {
  /**
   * `rgba` is straight sRGB RGBA, `width x height`. `timeMs` is the frame's time (it may jump back when the user scrubs or the video loops);
   * `key` names the node asking, so that two nodes do not disturb each other's tracking. Returns people already in the contract's axes.
   */
  detect(rgba: Uint8ClampedArray, width: number, height: number, timeMs: number, key: string, opts: BodyPoseOptions): Promise<BodyPerson[]>;
  /** Which delegate ran ('gpu' | 'cpu'). */
  readonly provider: string;
}

export interface BodyPoseService {
  /** Load (or reuse) the model. Throws a readable error when it cannot run. */
  open(): Promise<BodyPoseEngine>;
}

let service: BodyPoseService | null = null;

export function setBodyPoseService(s: BodyPoseService | null): void {
  service = s;
}

export function getBodyPoseService(): BodyPoseService | null {
  return service;
}

/** Sentences for the node's summary line. */
export const BODY_POSE_MESSAGES = {
  noRuntime: 'No body finder here (it only runs in the app)',
  failed: 'The body finder could not run',
} as const;
