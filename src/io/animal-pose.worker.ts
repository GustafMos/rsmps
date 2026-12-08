/**
 * Web worker for the animal finder and skeleton model (see animal-pose-proxy.ts). Messages in: { id, op: 'init' | 'open' | 'detect' | 'dispose', ... };
 * out: { id, ok: true, result? } | { id, ok: false, error }. All the work is animal-pose-core.ts; this file only carries messages.
 */
import { createAnimalPoseCore, type AnimalPoseCore } from './animal-pose-core';

const ctx = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage(msg: unknown): void };

let core: AnimalPoseCore | null = null;

ctx.onmessage = async (e) => {
  const m = e.data;
  try {
    let result: unknown;
    if (m.op === 'init') {
      core?.dispose();
      core = createAnimalPoseCore({ pageBase: m.pageBase, idleMs: m.idleMs });
    } else if (!core) {
      throw new Error('The animal worker was not started');
    } else if (m.op === 'open') {
      result = { provider: await core.open() };
    } else if (m.op === 'detect') {
      const found = await core.detect(new Uint8ClampedArray(m.buffer), m.width, m.height, m.timeMs, m.key, m.options);
      result = { found, provider: core.provider };
    } else if (m.op === 'dispose') {
      await core.dispose();
      core = null;
    }
    ctx.postMessage({ id: m.id, ok: true, result });
  } catch (err) {
    ctx.postMessage({ id: m.id, ok: false, error: (err instanceof Error ? err.message : String(err)).split('\n')[0].slice(0, 300) });
  }
};
