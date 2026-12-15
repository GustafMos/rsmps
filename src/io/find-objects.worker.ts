/**
 * Web worker for Object Detection (see find-objects-proxy.ts). Messages in: { id, op: 'init' | 'open' | 'shapes' | 'detect' | 'dispose', ... };
 * out: { id, ok: true, result? } | { id, ok: false, error }. All the work is find-objects-core.ts; this file only carries messages.
 */
import { createFindObjectsCore, type FindObjectsCore } from './find-objects-core';

const ctx = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage(msg: unknown): void };

let core: FindObjectsCore | null = null;

ctx.onmessage = async (e) => {
  const m = e.data;
  try {
    let result: unknown;
    if (m.op === 'init') {
      void core?.dispose();
      core = createFindObjectsCore({ pageBase: m.pageBase, idleMs: m.idleMs });
    } else if (!core) {
      throw new Error('The object finder worker was not started');
    } else if (m.op === 'open') {
      result = { provider: await core.open() };
    } else if (m.op === 'shapes') {
      await core.setShapesModel(m.buffer ? new Uint8Array(m.buffer) : null);
    } else if (m.op === 'detect') {
      const answer = await core.detect(new Uint8ClampedArray(m.buffer), m.width, m.height, m.timeMs, m.key, m.options);
      result = { answer, provider: core.provider };
    } else if (m.op === 'dispose') {
      await core.dispose();
      core = null;
    }
    ctx.postMessage({ id: m.id, ok: true, result });
  } catch (err) {
    ctx.postMessage({ id: m.id, ok: false, error: (err instanceof Error ? err.message : String(err)).split('\n')[0].slice(0, 300) });
  }
};
