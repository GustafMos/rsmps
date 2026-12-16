import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NEDO_MODEL, getNedoWeightsService } from '../engine/lib/cloth/neural/weights-bridge';
import { MODEL_CATALOGUE, modelEntry } from './model-catalogue';
import { MemoryModelBackend, ModelStore } from './models';
import { createNedoWeightsService, installNedoWeights } from './nedo-weights';

const FILE = new Uint8Array(readFileSync('test-assets/nedo/2026-12-05.pt'));

describe('Detailed cloth weights service', () => {
  it('has one catalogue entry with size, licence and source', () => {
    const e = modelEntry(NEDO_MODEL.id)!;
    expect(e.bytes).toBe(FILE.length);
    expect(e.sha256).toBe('2be06733c735120e89ad008b1a79e216290a3026db9b83d5cb6389e06b3c498f');
    expect(e.license.name).toBe('Apache-2.0');
    expect(e.host).toBe('raw.githubusercontent.com');
    expect(e.url).toContain(NEDO_MODEL.revision);
    expect(new URL(e.url).hostname).toBe(e.host);
    expect(e.sizeLabel).toBe('0.5 MB');
    expect(MODEL_CATALOGUE.filter((m) => m.id === NEDO_MODEL.id)).toHaveLength(1);
  });

  it('is not ready with an empty store, and load says what to do', async () => {
    const store = new ModelStore({ backend: new MemoryModelBackend(), fetch: (async () => { throw new Error('no network in tests'); }) as typeof fetch });
    const s = createNedoWeightsService(store);
    expect(await s.ready()).toBe(false);
    await expect(s.load()).rejects.toThrow(/Download/);
  });

  it('loads the packed weights once the file is stored', async () => {
    const backend = new MemoryModelBackend();
    await backend.put(NEDO_MODEL.id, new Blob([FILE]));
    const store = new ModelStore({ backend, fetch: (async () => { throw new Error('no network in tests'); }) as typeof fetch });
    const s = createNedoWeightsService(store);
    expect(await s.ready()).toBe(true);
    const w = await s.load();
    expect(w.length).toBe(NEDO_MODEL.params);
    expect(await s.load()).toBe(w);
  });

  it('installs itself at start', () => {
    installNedoWeights();
    expect(getNedoWeightsService()).not.toBeNull();
  });
});
