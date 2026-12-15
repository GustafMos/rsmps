/**
 * The Detailed cloth weights: reads the pinned NeDO checkpoint from the model store (src/io/models.ts) and packs it
 * (src/engine/lib/cloth/neural/pt.ts). LAZY: creating the service fetches and loads nothing, and nothing is ever downloaded from here;
 * the file arrives only when the user presses Download (src/io/models.ts).
 */
import { NEDO_MODEL, setNedoWeightsService, type NedoWeightsService } from '../engine/lib/cloth/neural/weights-bridge';
import { readNedoCheckpoint } from '../engine/lib/cloth/neural/pt';
import { modelStore, type ModelStore } from './models';

export const NEDO_MISSING = 'The Detailed cloth solver is not on this device yet. Press Download detailed solver (0.5 MB, Apache-2.0). Nothing is downloaded until you do.';

export function createNedoWeightsService(store: ModelStore = modelStore()): NedoWeightsService {
  let packed: Float32Array | null = null;
  return {
    async ready() {
      const s = await store.refresh(NEDO_MODEL.id);
      if (s.state !== 'ready') packed = null;
      return s.state === 'ready';
    },
    async load() {
      if (packed) return packed;
      const bytes = await store.read(NEDO_MODEL.id);
      if (!bytes) throw new Error(NEDO_MISSING);
      packed = readNedoCheckpoint(bytes);
      return packed;
    },
  };
}

/** App start: make the weights service available to the cloth. */
export function installNedoWeights(): NedoWeightsService {
  const s = createNedoWeightsService();
  setNedoWeightsService(s);
  return s;
}
