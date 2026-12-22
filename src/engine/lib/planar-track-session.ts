/**
 * The page's side of Planar Track's analysis. One session holds one clip: push the frames in order, then track (as often as the
 * quad or the reference frame changes). In a browser the work runs in a module worker (planar-track.worker.ts) so the page keeps
 * drawing; with no worker (node, vitest, the CLI) or if it cannot start, the same maths runs in this thread.
 */
import { greyBytes, trackPlane, type GreyLike, type PlanarResult } from './planar-track';
import type { Pt } from './warp';

export interface PlanarJob {
  ref: number;
  quad: Pt[];
  onProgress?: (done: number) => void;
  signal?: AbortSignal;
}

export interface PlanarSession {
  readonly where: 'worker' | 'thread';
  /** Add the next frame (straight RGBA8), with what to ignore in it (values above 127). The pixels are handed over: do not use `rgba` afterwards. */
  push(rgba: Uint8ClampedArray, w: number, h: number, ignore?: GreyLike | null): Promise<void>;
  track(job: PlanarJob): Promise<PlanarResult>;
  close(): void;
}

interface WorkerLike {
  postMessage(msg: unknown, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  onerror: ((e: unknown) => void) | null;
}

function spawn(): WorkerLike | null {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('./planar-track.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
  } catch {
    return null;
  }
}

/** The analysis in this thread. */
export function threadPlanarSession(side: number): PlanarSession {
  const frames: GreyLike[] = [];
  const masks: (GreyLike | null)[] = [];
  return {
    where: 'thread',
    async push(rgba, w, h, ignore) {
      frames.push(greyBytes(rgba, w, h, side));
      masks.push(ignore ?? null);
    },
    track: (job) => trackPlane(frames, job.ref, job.quad, { ignore: masks, onProgress: job.onProgress, signal: job.signal }),
    close() {
      frames.length = 0;
      masks.length = 0;
    },
  };
}

/** A worker session, or the in-thread one when no worker can start. `mode: 'thread'` forces the in-thread one. */
export async function openPlanarSession(side: number, mode: 'auto' | 'thread' = 'auto'): Promise<PlanarSession> {
  const worker = mode === 'thread' ? null : spawn();
  if (!worker) return threadPlanarSession(side);
  let nextId = 1;
  const waiting = new Map<number, { ok: (v: unknown) => void; fail: (e: Error) => void; progress?: (done: number) => void }>();
  const failAll = (e: Error) => {
    for (const w of waiting.values()) w.fail(e);
    waiting.clear();
  };
  worker.onmessage = (e) => {
    const m = e.data as { id: number; ok?: boolean; progress?: number; result?: unknown; error?: string; name?: string };
    const w = waiting.get(m.id);
    if (!w) return;
    if (m.progress !== undefined) return w.progress?.(m.progress);
    waiting.delete(m.id);
    if (m.ok) w.ok(m.result);
    else w.fail(Object.assign(new Error(m.error ?? 'The analysis failed'), m.name ? { name: m.name } : {}));
  };
  worker.onerror = (e) => failAll(new Error(String((e as { message?: string })?.message ?? 'The analysis worker stopped')));
  const call = (msg: Record<string, unknown>, transfer: Transferable[] = [], progress?: (done: number) => void, id = nextId++) =>
    new Promise<unknown>((ok, fail) => {
      waiting.set(id, { ok, fail, progress });
      worker.postMessage({ id, ...msg }, transfer);
    });
  try {
    await call({ op: 'begin' });
  } catch {
    worker.terminate();
    return threadPlanarSession(side);
  }
  return {
    where: 'worker',
    async push(rgba, w, h, ignore) {
      // transfer the buffer (no copy); a view that is not the whole buffer is copied first
      const buffer = rgba.byteOffset === 0 && rgba.byteLength === rgba.buffer.byteLength ? (rgba.buffer as ArrayBuffer) : (rgba.slice().buffer as ArrayBuffer);
      await call({ op: 'frame', buffer, width: w, height: h, side, ignore: ignore ?? null }, [buffer]);
    },
    async track(job) {
      const { signal } = job;
      if (signal?.aborted) throw Object.assign(new Error('Tracking was cancelled'), { name: 'AbortError' });
      const id = nextId++;
      const stop = () => worker.postMessage({ id: nextId++, op: 'cancel', job: id });
      const p = call({ op: 'track', ref: job.ref, quad: job.quad }, [], job.onProgress, id);
      signal?.addEventListener('abort', stop, { once: true });
      try {
        return (await p) as PlanarResult;
      } finally {
        signal?.removeEventListener('abort', stop);
      }
    },
    close() {
      worker.terminate();
      failAll(new Error('The analysis was closed'));
    },
  };
}
