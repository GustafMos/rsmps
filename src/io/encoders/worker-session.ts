/**
 * The page's side of encode.worker.ts: GIF, APNG and single-PNG encoding off the main thread.
 *
 * `beginOwnVideoOffThread` has the shape of `beginOwnVideo` (own-export.ts) and gives the same bytes: for GIF and APNG it returns an
 * `EncodeSession` whose frames are moved (not copied) to a module worker; every other format, and any place without Workers
 * (node, vitest, the CLI), runs in-thread exactly as before. One frame may be encoding while the next one renders; `addFrame` waits for
 * the frame before it, so memory stays bounded and a failure shows up on the next call. `abort()` (or the signal) stops the worker.
 */
import type { EncodeSession } from './util';
import { beginOwnVideo, type OwnVideoConfig } from '../own-export';
import { encodePngRgba } from '../png-encode';

export interface WorkerLike {
  postMessage(msg: unknown, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  onerror: ((e: unknown) => void) | null;
}

export type AbortableSession = EncodeSession & { abort(): void };

export const spawnEncodeWorker = (): WorkerLike | null => {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('./encode.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
  } catch {
    return null;
  }
};

/** A little request/answer channel over a worker. Answers come back in the order the requests went. */
function channel(worker: WorkerLike, onDead: (e: Error) => void) {
  let nextId = 1;
  const waiting = new Map<number, { ok: (v: unknown) => void; fail: (e: Error) => void }>();
  const failAll = (e: Error) => {
    onDead(e);
    for (const w of waiting.values()) w.fail(e);
    waiting.clear();
  };
  worker.onmessage = (e) => {
    const { id, ok, result, error } = (e.data ?? {}) as { id: number; ok: boolean; result?: unknown; error?: string };
    const w = waiting.get(id);
    if (!w) return;
    waiting.delete(id);
    if (ok) w.ok(result);
    else w.fail(new Error(String(error ?? 'The encoder failed')));
  };
  worker.onerror = (e) => failAll(new Error(String((e as { message?: string })?.message ?? 'The encoder stopped unexpectedly')));
  return {
    call: <T>(msg: Record<string, unknown>, transfer: Transferable[] = []): Promise<T> =>
      new Promise<T>((ok, fail) => {
        const id = nextId++;
        waiting.set(id, { ok: ok as (v: unknown) => void, fail });
        try {
          worker.postMessage({ ...msg, id }, transfer);
        } catch (err) {
          waiting.delete(id);
          fail(err instanceof Error ? err : new Error(String(err)));
        }
      }),
    failAll,
  };
}

/** The pixels as a buffer the worker may own: the array's own buffer when it is exactly that, else a copy. */
function movable(rgba: Uint8Array | Uint8ClampedArray): ArrayBuffer {
  if (rgba.byteOffset === 0 && rgba.byteLength === rgba.buffer.byteLength && rgba.buffer instanceof ArrayBuffer) return rgba.buffer;
  return rgba.slice().buffer as ArrayBuffer;
}

export function beginWorkerSession(kind: 'gif' | 'apng', options: Record<string, unknown>, worker: WorkerLike, signal?: AbortSignal): AbortableSession {
  let dead: Error | null = null;
  const ch = channel(worker, (e) => (dead = e));
  let last: Promise<unknown> = ch.call({ op: 'begin', kind, options });
  last.catch(() => undefined);
  const abort = () => {
    dead ??= new DOMException('Export canceled', 'AbortError');
    ch.failAll(dead);
    worker.terminate();
  };
  if (signal) {
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  }
  return {
    abort,
    async addFrame(rgba) {
      await last; // the frame before this one is done (bounded memory; its error surfaces here)
      if (dead) throw dead;
      const buffer = movable(rgba);
      last = ch.call({ op: 'frame', buffer }, [buffer]);
      last.catch(() => undefined);
    },
    async finish() {
      try {
        await last;
        if (dead) throw dead;
        return await ch.call<Uint8Array[]>({ op: 'finish' });
      } finally {
        signal?.removeEventListener('abort', abort);
        worker.terminate();
      }
    },
  };
}

/** Same as `beginOwnVideo`, but GIF and APNG are encoded in a worker when there is one. `abort()` exists only on those sessions. */
export function beginOwnVideoOffThread(c: OwnVideoConfig, signal?: AbortSignal, spawn: () => WorkerLike | null = spawnEncodeWorker): EncodeSession & { abort?(): void } {
  if (c.row.route === 'own' && (c.row.own === 'gif' || c.row.own === 'apng')) {
    const worker = spawn();
    if (worker) {
      const { width, height, fps } = c;
      const base = { width, height, fps };
      const options = c.row.own === 'gif' ? { ...base, colors: c.gif?.colors ?? 256, dither: c.gif?.dither ?? 'ordered', palette: c.gif?.palette ?? 'local', loop: c.gif?.loop ?? 0 } : { ...base, loop: c.gif?.loop ?? 0 };
      return beginWorkerSession(c.row.own, options, worker, signal);
    }
  }
  return beginOwnVideo(c);
}

/** `encodePngRgba` in a worker when there is one (the pixels are copied, not moved: the caller keeps them). */
export async function encodePngOffThread(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, spawn: () => WorkerLike | null = spawnEncodeWorker): Promise<Uint8Array> {
  const worker = spawn();
  if (!worker) return encodePngRgba(rgba, width, height);
  const ch = channel(worker, () => undefined);
  try {
    const copy = rgba.slice().buffer as ArrayBuffer;
    return await ch.call<Uint8Array>({ op: 'png', buffer: copy, width, height }, [copy]);
  } catch {
    return encodePngRgba(rgba, width, height); // the worker could not start or died: do it here
  } finally {
    worker.terminate();
  }
}
