/**
 * The seam between the Detect Faces node (engine) and the face-finder model (io). The engine has no model and no network: the app installs a
 * `FaceDetectService` at start (src/io/face-detect.ts); the command line installs nothing, so the node then outputs no faces and says why;
 * tests install a fake one. Nothing in this file loads or fetches anything.
 *
 * The model is YuNet (OpenCV Zoo, MIT), the dynamic-size file `face_detection_yunet_2026may.onnx`, shipped with the app under `models/`.
 */
import type { Region } from '../types';

/** The one model the node uses (pinned; it ships with the app, see public/models/). */
export const FACE_DETECT_MODEL = {
  id: 'yunet-2026may',
  file: 'face_detection_yunet_2026may.onnx',
  /** SHA-256 of the file, checked when the app loads it. */
  sha256: 'ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0',
  bytes: 229738,
  license: 'MIT (OpenCV Zoo / libfacedetection.train, Shiqi Yu)',
  /** Long side of the picture the model looks at, in pixels (a multiple of 32). */
  long: 512,
} as const;

/** One face as the model found it, in normalised frame coordinates (see `Region.points` for the order of the five landmarks). */
export type FaceDetection = Pick<Region, 'score' | 'box'> & { points: [number, number][] };

export interface FaceDetectOptions {
  /** Smallest score that counts as a face, 0..1. */
  threshold: number;
  /** Most faces to return (the best ones). */
  max: number;
}

export interface FaceDetectEngine {
  /** `rgba` is straight sRGB RGBA, `width x height` (already shrunk by the node; the engine resizes it to a multiple of 32 if it is not one). */
  detect(rgba: Uint8ClampedArray, width: number, height: number, opts: FaceDetectOptions): Promise<FaceDetection[]>;
  /** Which execution provider ran ('wasm' | 'webgpu'). */
  readonly provider: string;
}

export interface FaceDetectService {
  /** Load (or reuse) the model. Throws a readable error when it cannot run. */
  open(): Promise<FaceDetectEngine>;
}

let service: FaceDetectService | null = null;

export function setFaceDetectService(s: FaceDetectService | null): void {
  service = s;
}

export function getFaceDetectService(): FaceDetectService | null {
  return service;
}

/** Sentences for the node's summary line. */
export const FACE_DETECT_MESSAGES = {
  noRuntime: 'No face finder here (it only runs in the app)',
  failed: 'The face finder could not run',
} as const;
