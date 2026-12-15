/**
 * The page's side of the object finder worker (find-objects.worker.ts): the same shape as `FindObjectsCore`, with the work done in a module Web Worker
 * so the page never waits for it. The picture goes over as a moved copy, the answer comes back as plain numbers.
 *
 * `WorkerUnavailable` (from mediapipe-proxy.ts) means "no worker here": the caller then runs the core on the page.
 */
import type { FindObjectsAnswer, FindObjectsOptions } from '../engine/lib/find-objects-bridge';
import type { FindObjectsCore } from './find-objects-core';
import { WorkerUnavailable, type WorkerLike } from './mediapipe-proxy';

export const spawnFindObjectsWorker = (): WorkerLike => {
  if (typeof Worker === 'undefined') throw new WorkerUnavailable('no workers here');
  return new Worker(new URL('./find-objects.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
};

export async function createWorkerFindObjects(a: { pageBase: string; idleMs?: number; onDead?: () => void }, spawn: () => WorkerLike = spawnFindObjectsWorker): Promise<FindObjectsCore> {
  let worker: WorkerLike;
  try {
    worker = spawn();
  } catch (e) {
    throw e instanceof WorkerUnavailable ? e : new WorkerUnavailable(e instanceof Error ? e.message : String(e));
  }
  let nextId = 1;
  let ready = false;
  let dead: Error | null = null;
  let provider = 'boxes';
  const waiting = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void }>(); // eslint-disable-line @typescript-eslint/no-explicit-any
  const failAll = (e: Error) => {
    const wasDead = !!dead;
    dead = e;
    if (ready && !wasDead) a.onDead?.();
    for (const w of waiting.values()) w.fail(e);
    waiting.clear();
  };
  worker.onmessage = (e) => {
    const { id, ok, result, error } = e.data ?? {};
    const w = waiting.get(id);
    if (!w) return;
    waiting.delete(id);
    if (ok) w.ok(result);
    else w.fail(new Error(String(error ?? 'The worker failed')));
  };
  worker.onerror = (e) => failAll(ready ? new Error('The object finder stopped unexpectedly') : new WorkerUnavailable(String((e as { message?: string })?.message ?? 'the worker could not start')));
  worker.onmessageerror = () => failAll(new Error('The object finder could not read a message'));

  const call = <T>(msg: Record<string, unknown>, transfer: Transferable[] = []): Promise<T> =>
    new Promise<T>((ok, fail) => {
      if (dead) return fail(dead);
      const id = nextId++;
      waiting.set(id, { ok, fail });
      try {
        worker.postMessage({ ...msg, id }, transfer);
      } catch (e) {
        waiting.delete(id);
        fail(new Error(e instanceof Error ? e.message : String(e)));
      }
    });

  try {
    await call({ op: 'init', pageBase: a.pageBase, idleMs: a.idleMs });
  } catch (e) {
    worker.terminate();
    throw e;
  }
  ready = true;

  return {
    get provider() {
      return provider;
    },
    async open() {
      const r = await call<{ provider: string }>({ op: 'open' });
      provider = r.provider;
      return provider;
    },
    async setShapesModel(bytes: Uint8Array | null) {
      // A copy that moves (the page keeps its own bytes).
      const buffer = bytes ? bytes.slice().buffer : null;
      await call({ op: 'shapes', buffer }, buffer ? [buffer] : []);
    },
    async detect(rgba: Uint8ClampedArray, width: number, height: number, timeMs: number, key: string, options: FindObjectsOptions) {
      // A copy that moves: the same picture may be shared with another finder, which must keep its own bytes.
      const buffer = rgba.slice().buffer;
      const r = await call<{ answer: FindObjectsAnswer; provider: string }>({ op: 'detect', buffer, width, height, timeMs, key, options }, [buffer]);
      provider = r.provider;
      return r.answer;
    },
    async dispose() {
      try {
        worker.postMessage({ op: 'dispose', id: 0 });
      } catch {
        /* gone */
      }
      worker.terminate();
      failAll(new Error('closed'));
    },
  };
}
