import { Registry } from '../define';
import { Engine } from '../engine';
import type { Gpu } from '../gpu/gpu';
import { registerBuiltins } from '../nodes';
import type { AnyNodeDef, Host } from '../types';

/**
 * An engine for nodes that only handle numbers, vectors and motion (no pictures): the GPU is a stand-in whose every call does nothing,
 * so these tests run on machines without WebGPU.
 */
export function numberEngine(extraDefs: AnyNodeDef[] = [], host: Host = { assetInfo: () => null, assetFrame: async () => null }) {
  const gpu = new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : () => undefined) }) as unknown as Gpu;
  const registry = new Registry();
  registerBuiltins(registry);
  extraDefs.forEach((d) => registry.register(d));
  return { registry, engine: new Engine(gpu, registry, host) };
}
