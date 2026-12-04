/**
 * The seam between the AI Mask node (engine) and the model runtime (io). The engine has no model and no network: the app installs a
 * `AiMaskService` at start (src/io/ai-mask-ai.ts); the command line installs nothing; the tests install a fake one. Nothing in this
 * file downloads, fetches or loads anything.
 *
 * The model is SlimSAM-77 (a slimmed Segment Anything), two ONNX files: an ENCODER that reads a picture once into an "embedding" (the slow
 * part, about a second) and a small DECODER that turns the embedding plus the user's tapped points into a mask (fast, so every tap is
 * answered at once). The runtime keeps the embedding of the picture it saw last, so a new tap only runs the decoder.
 */

export const AI_MASK_MODEL = {
  /** Catalogue ids of the two files (src/io/model-catalogue.ts). */
  encoder: 'slimsam-77-encoder',
  decoder: 'slimsam-77-decoder',
  /** Upstream repository commit both files come from. Part of the node's process signature: another model makes a result stale. */
  revision: '5850ab45f587c112167512ffef949107115e26a0',
  /** The model works on a 1024 x 1024 square: the picture's long side is scaled to this, the rest is padded. */
  size: 1024,
  /** Masks come back at most this many pixels on the long side (the GPU enlarges them and snaps the edge to the picture). */
  workLong: 512,
} as const;

/** What the user tapped: normalised 0..1 (x right, y down). `keep` = this is part of the subject, otherwise it is not. */
export interface PromptPoint {
  x: number;
  y: number;
  keep: boolean;
}

export interface AiMaskResult {
  /** 0..255, 255 = subject, `width * height` values. */
  mask: Uint8Array;
  width: number;
  height: number;
  /** The model's own confidence (0..1) in the mask it chose, 0 when there was nothing to segment. */
  score: number;
}

/** One loaded model. Calls are serialised inside the service; call one after the other. */
export interface AiMaskEngine {
  /**
   * Cut out what the points describe. `rgba` is a straight sRGB picture, `width x height` (the node hands over at most about 1024 on the long
   * side). The engine scales it to the model's size itself and remembers its embedding, so asking again for the same picture with other points
   * only runs the small decoder. The mask is returned at a work size (long side at most `AI_MASK_MODEL.workLong`) in the picture's shape.
   * Without a keep point there is nothing to cut out: an empty mask.
   */
  segment(rgba: Uint8ClampedArray, width: number, height: number, points: readonly PromptPoint[], signal?: AbortSignal): Promise<AiMaskResult>;
  /** Which execution provider ran ('webgpu' | 'wasm'), for the panel. */
  readonly provider: string;
  /** Said to the user when the model runs on the processor. */
  readonly note?: string;
}

export interface AiMaskService {
  /** Are both model files on this computer? (Never downloads.) */
  modelReady(): Promise<boolean>;
  /** Load (or reuse) the model. Throws a readable error when it is not downloaded or cannot run. */
  open(signal?: AbortSignal): Promise<AiMaskEngine>;
}

let service: AiMaskService | null = null;
let readyHint: boolean | null = null;

export function setAiMaskService(s: AiMaskService | null): void {
  service = s;
}

export function getAiMaskService(): AiMaskService | null {
  return service;
}

/** A synchronous hint for the node's summary line (which cannot wait): is the model on this computer? null = not known yet. */
export function setAiMaskReadyHint(v: boolean | null): void {
  readyHint = v;
}

export function aiMaskReadyHint(): boolean | null {
  return readyHint;
}

/** Sentences shown when the node cannot work (the viewer, the node and the command line print them as they are). */
export const AI_MASK_MESSAGES = {
  needsModel: 'Needs the AI Mask model (21 MB, downloaded once). Press Download the model in the node panel, or open Plugins, AI models.',
  noRuntime: 'AI Mask needs the model runtime, which only the app has (the browser or the desktop app). Make the cutout there once: the tracked result is saved with the project.',
} as const;
