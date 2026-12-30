/**
 * The seam between the Hand Tracking node (engine) and the hand-finder model (io), the same shape as body-pose-bridge.ts: the app installs a
 * `HandService` at start (src/io/hands.ts); the command line installs nothing, so the node finds no hands there and says why.
 * Nothing in this file loads or fetches anything.
 *
 * The model is Google's hand landmarker (Apache-2.0), run with `@mediapipe/tasks-vision`. The file ships under `models/`.
 */
import type { Hand } from './hands';

export const HAND_MODEL = {
  id: 'hand-landmarker',
  file: 'hand_landmarker.task',
  /** SHA-256 of the file, checked when the app loads it. */
  sha256: 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1',
  bytes: 7819105,
  license: 'Apache-2.0 (Google, MediaPipe hand landmarker)',
  /** Long side of the picture handed to the model, in pixels. */
  long: 640,
} as const;

export interface HandOptions {
  /** Most hands to look for (1..4). */
  max: number;
  /** A live source is wired in: a jump in `timeMs` (the loop restarting) does not restart the tracking. */
  liveInput?: boolean;
}

export interface HandEngine {
  /** `rgba` is straight sRGB RGBA, `width x height`; `key` names the node asking. */
  detect(rgba: Uint8ClampedArray, width: number, height: number, timeMs: number, key: string, opts: HandOptions): Promise<Hand[]>;
  readonly provider: string;
}

export interface HandService {
  /** Load (or reuse) the model. Throws a readable error when it cannot run. */
  open(): Promise<HandEngine>;
}

let service: HandService | null = null;

export function setHandService(s: HandService | null): void {
  service = s;
}

export function getHandService(): HandService | null {
  return service;
}

export const HAND_MESSAGES = { noRuntime: 'No hand finder here (it only runs in the app)' } as const;
