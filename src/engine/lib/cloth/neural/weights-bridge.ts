/**
 * The seam between the Detailed cloth solver (engine) and the NeDO weights (io). The engine has no file and no network: the app installs
 * a `NedoWeightsService` at start (src/io/nedo-weights.ts); the command line installs one only if it is given a file; tests install a
 * fake one. Nothing in this file downloads, fetches or loads anything.
 */

/** The one checkpoint the solver uses. Pinned: part of the cloth signature, so a different model starts a new run. */
export const NEDO_MODEL = {
  id: 'nedo-cloth-2026-12-05',
  /** Upstream repository commit the checkpoint comes from (see src/io/model-catalogue.ts). */
  revision: '7fdfb8c074c44d8257089f992e37cb431ed58933',
  params: 113574,
} as const;

export interface NedoWeightsService {
  /** Are the weights on this device? (Never downloads.) */
  ready(): Promise<boolean>;
  /** The packed weights (`PACKED_LAYOUT` order, `NEDO_MODEL.params` numbers). Throws a readable error when not ready. */
  load(): Promise<Float32Array>;
}

let service: NedoWeightsService | null = null;

export function setNedoWeightsService(s: NedoWeightsService | null): void {
  service = s;
}

export function getNedoWeightsService(): NedoWeightsService | null {
  return service;
}
