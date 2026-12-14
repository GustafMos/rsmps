/**
 * The seam between the Find Objects node (engine) and the object finders (io). The engine has no model and no network: the app installs a
 * `FindObjectsService` at start (src/io/find-objects.ts); the command line installs nothing, so the node then finds nothing and says so;
 * tests install a fake one. Nothing in this file loads or fetches anything.
 *
 * Two finders, one answer:
 *  - BOXES (always there): the small object finder that ships with the app (EfficientDet-Lite0 through MediaPipe, also used by Animal Pose).
 *    Gives a box and an everyday name per thing.
 *  - SHAPES (optional download, only when the user presses "Get shapes model"): RF-DETR-Seg Nano (Roboflow, Apache-2.0) run with onnxruntime-web
 *    in the same worker. Gives the same plus the outline of each thing.
 */
import type { RegionShape } from '../types';

/** The small finder that ships with the app (the same file Animal Pose uses; see animal-pose-bridge.ts). */
export { ANIMAL_DETECTOR_MODEL as OBJECT_FINDER_MODEL } from './animal-pose-bridge';

/**
 * The shapes model: RF-DETR-Seg Nano exported to ONNX. Catalogue id of the file in src/io/model-catalogue.ts.
 *
 * TODO(B0): no trustworthy ready-made Nano Seg ONNX exists yet (Roboflow publishes safetensors only; the third-party ONNX copies found have no
 * model card, size or tensor list). Until the project exports and hosts one (design.md section 5), `revision`, `bytes` and `sha256` stay empty,
 * the catalogue does NOT list the file and the node works on boxes only. Fill the three values in (model-catalogue.ts picks them up) to turn it on.
 */
export const FIND_OBJECTS_MODEL = {
  id: 'rf-detr-seg-nano',
  file: 'rf-detr-seg-nano.onnx',
  /** Upstream commit of the pinned file. EMPTY = not published yet. */
  revision: '',
  bytes: 0,
  sha256: '',
  sizeLabel: 'about 35 MB',
  /** Model input side, in pixels (the picture is squeezed to a square), and the side of the mask grid it answers with. */
  input: 312,
  maskSide: 78,
  /** Answer tensors: boxes [1,N,4] (cx cy w h, 0..1), class logits [1,N,91] (COCO ids), masks [1,N,78,78] (logits). */
  classes: 91,
} as const;

/** Is the shapes model published (pinned) in this build? */
export const shapesModelPublished = (): boolean => FIND_OBJECTS_MODEL.sha256.length === 64 && FIND_OBJECTS_MODEL.bytes > 0 && FIND_OBJECTS_MODEL.revision.length > 0;

/** One thing the finder found, in normalised picture coordinates (0..1, y DOWN). */
export interface FoundObject {
  /** An everyday name in lower case: 'person', 'bowl', ... */
  label: string;
  score: number;
  /** [x0, y0, x1, y1] */
  box: [number, number, number, number];
  /** Its outline inside the box, when the shapes model made the answer. */
  shape?: RegionShape;
}

export interface FindObjectsOptions {
  /** Smallest score that counts, 0..1. */
  sure: number;
  /** Most things to return. */
  max: number;
  /** Smallest thing, as a share of the picture's area (0..1). */
  minArea: number;
  /** Names to keep (lower case); empty = everything. */
  lookFor: readonly string[];
  /** Use the shapes model when it is on this computer. */
  shapes: boolean;
}

export interface FindObjectsAnswer {
  objects: FoundObject[];
  /** Did the shapes model make this answer? */
  withShapes: boolean;
  /** The shapes model was wanted and on this computer but could not run (the answer is boxes). */
  shapesFailed?: boolean;
}

export interface FindObjectsEngine {
  /** `rgba` is straight sRGB RGBA, `width x height`. */
  detect(rgba: Uint8ClampedArray, width: number, height: number, timeMs: number, key: string, opts: FindObjectsOptions): Promise<FindObjectsAnswer>;
  /** 'webgpu' | 'wasm' for the shapes model, 'boxes' when only the small finder runs. */
  readonly provider: string;
}

export interface FindObjectsService {
  /** Load (or reuse) the finders. Throws a readable error when they cannot run. */
  open(): Promise<FindObjectsEngine>;
}

let service: FindObjectsService | null = null;
export function setFindObjectsService(s: FindObjectsService | null): void {
  service = s;
}
export function getFindObjectsService(): FindObjectsService | null {
  return service;
}

/** Is the shapes model on this computer? The page tells the node (its summary line cannot wait). null = not known yet. */
let shapesReady: boolean | null = null;
export function setShapesReadyHint(v: boolean | null): void {
  shapesReady = v;
}
export function shapesReadyHint(): boolean | null {
  return shapesReady;
}

/** What the node last found, for its one-line summary (the line cannot see the frame). */
export interface FindObjectsLast { count: number; withShapes: boolean; provider: string; failed?: boolean }
const lastByNode = new Map<string, FindObjectsLast>();
export function setFindObjectsLast(key: string, v: FindObjectsLast | null): void {
  if (v) lastByNode.set(key, v);
  else lastByNode.delete(key);
}
/** What the node at `key` (its path) last found; with no key, any node's (for the summary line, which has no path). */
export function findObjectsLast(key?: string): FindObjectsLast | null {
  if (key !== undefined) return lastByNode.get(key) ?? null;
  let v: FindObjectsLast | null = null;
  for (const x of lastByNode.values()) v = x;
  return v;
}

/** Sentences for the node's summary line and panel. */
export const FIND_OBJECTS_MESSAGES = {
  noRuntime: 'No object finder here (it only runs in the app)',
  needWire: 'Wire a video or camera into Video or camera',
  boxesOnly: (n: number) => `${n === 1 ? '1 thing' : `${n} things`} · boxes only. Get the shapes model (${FIND_OBJECTS_MODEL.sizeLabel}) for real outlines.`,
  boxesOnlyFailed: (n: number) => `${n === 1 ? '1 thing' : `${n} things`} · boxes only. The shapes model is installed but could not run on this computer.`,
  boxesOnlySoon: (n: number) => `${n === 1 ? '1 thing' : `${n} things`} · boxes only. Outlines come in a later version.`,
  shapes: (n: number) => `${n === 1 ? '1 thing' : `${n} things`} with outlines`,
  nothing: 'Nothing found yet. Try a lower How sure, or a picture with people or everyday objects.',
  notPublished: 'The shapes model is not published yet, so there is nothing to download. Things are found as boxes for now.',
} as const;
