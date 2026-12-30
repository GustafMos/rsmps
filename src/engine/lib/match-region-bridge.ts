/**
 * The seam between Match Cut's "Custom region" pattern (engine) and the model runtime (io), like ai-mask-bridge.ts. The app installs a
 * `RegionService` at start (src/io/match-region-ai.ts); the command line installs nothing; the tests install a fake one. Nothing in
 * this file downloads, fetches or loads anything.
 *
 * The model is DINOv2 small: it gives one feature vector per 14 x 14 pixel patch of a picture, and patches that look like the same
 * thing have vectors that point the same way. The search itself is match-region.ts.
 */
import type { FeatureModel } from './match-region';

export const REGION_MODEL = {
  /** Catalogue id (src/io/model-catalogue.ts). */
  id: 'dinov2-small',
  /** Upstream repository commit of the file. Part of Process's signature: another model makes a result stale. */
  revision: '8b1f705a3a7f6f062f6bdd21986c1583d3ef105d',
  sizeLabel: '44 MB',
} as const;

/** One loaded model. */
export interface RegionEngine extends FeatureModel {
  /** 'webgpu' | 'wasm'. */
  readonly provider: string;
  /** Said to the user when the model runs on the processor. */
  readonly note?: string;
}

export interface RegionService {
  /** Is the model file on this computer? (Never downloads.) */
  modelReady(): Promise<boolean>;
  /** Load (or reuse) the model. Throws a readable error when it is not downloaded or cannot run. */
  open(): Promise<RegionEngine>;
}

let service: RegionService | null = null;
let readyHint: boolean | null = null;

export function setRegionService(s: RegionService | null): void {
  service = s;
}

export function getRegionService(): RegionService | null {
  return service;
}

/** A synchronous hint for the node's summary line: is the model on this computer? null = not known yet. */
export function setRegionReadyHint(v: boolean | null): void {
  readyHint = v;
}

export function regionReadyHint(): boolean | null {
  return readyHint;
}

export const REGION_MESSAGES = {
  needsModel: 'Custom region needs the Match Cut image model (44 MB, downloaded once). Press Download the model in the node panel, or open Plugins, AI models.',
  noRuntime: 'Custom region needs the model runtime, which only the app has (the browser or the desktop app). Press Process there once: the matches are saved with the project.',
  noRegion: 'Draw the pattern first: press Draw pattern in the settings.',
} as const;
