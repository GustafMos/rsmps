/**
 * The page's side of Stabilize's analysis. One session follows one clip: push the frames in order, then finish for the track.
 * In a browser the work runs in a module worker (stabilize.worker.ts) so the page keeps drawing; with no worker (node, vitest, the
 * CLI) or if it cannot start, the same maths runs in this thread. The two give identical tracks (same code, same order).
 */
import { MotionTracker, toGrey, type TrackStats } from './stabilize';

export interface TrackResult {
  track: Float32Array;
  stats: TrackStats;
  /** Size of the grey pictures the motion was measured on. */
  size: { w: number; h: number };
}

export interface TrackSession {
  readonly where: 'worker' | 'thread';
  /** Add the next frame (straight RGBA8). The pixels are handed over (a worker takes the buffer): do not use `rgba` afterwards. */
  push(rgba: Uint8ClampedArray, w: number, h: number): Promise<{ uncertain: number }>;
  finish(): Promise<TrackResult>;
  close(): void;
  /** Milliseconds this thread spent inside push() so far (the time the page was blocked by the analysis). */
  readonly blockedMs: number;
}

interface WorkerLike {
  postMessage(msg: unknown, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  onerror: ((e: unknown) => void) | null;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function spawn(): WorkerLike | null {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('./stabilize.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
  } catch {
    return null;
  }
}

/** The analysis in this thread. */
export function threadTrackSession(side: number): TrackSession {
  const tracker = new MotionTracker();
  let size = { w: 0, h: 0 };
  const s = {
    where: 'thread' as const,
    blockedMs: 0,
    async push(rgba: Uint8ClampedArray, w: number, h: number) {
      const t0 = now();
      const g = toGrey(rgba, w, h, side);
      if (!size.w) size = { w: g.w, h: g.h };
      tracker.push(g);
      s.blockedMs += now() - t0;
      return { uncertain: tracker.stats.uncertain };
    },
    async finish(): Promise<TrackResult> {
      return { track: tracker.result(), stats: tracker.stats, size };
    },
    close() {},
  };
  return s;
}

/** A worker session, or the in-thread one when no worker can start. `mode: 'thread'` forces the in-thread one. */
export async function openTrackSession(side: number, mode: 'auto' | 'thread' = 'auto'): Promise<TrackSession> {
  const worker = mode === 'thread' ? null : spawn();
  if (!worker) return threadTrackSession(side);
  let nextId = 1;
  const waiting = new Map<number, { ok: (v: unknown) => void; fail: (e: Error) => void }>();
  const failAll = (e: Error) => {
    for (const w of waiting.values()) w.fail(e);
    waiting.clear();
  };
  worker.onmessage = (e) => {
    const m = e.data as { id: number; ok: boolean; result?: unknown; error?: string };
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.ok) w.ok(m.result);
    else w.fail(new Error(m.error ?? 'The analysis failed'));
  };
  worker.onerror = (e) => failAll(new Error(String((e as { message?: string })?.message ?? 'The analysis worker stopped')));
  const call = (msg: Record<string, unknown>, transfer: Transferable[] = []) =>
    new Promise<unknown>((ok, fail) => {
      const id = nextId++;
      waiting.set(id, { ok, fail });
      worker.postMessage({ id, ...msg }, transfer);
    });
  try {
    await call({ op: 'begin' });
  } catch {
    worker.terminate();
    return threadTrackSession(side);
  }
  const s = {
    where: 'worker' as const,
    blockedMs: 0,
    async push(rgba: Uint8ClampedArray, w: number, h: number) {
      const t0 = now();
      // transfer the buffer (no copy); a view that is not the whole buffer is copied first
      const buffer = rgba.byteOffset === 0 && rgba.byteLength === rgba.buffer.byteLength ? (rgba.buffer as ArrayBuffer) : (rgba.slice().buffer as ArrayBuffer);
      const p = call({ op: 'frame', buffer, width: w, height: h, side }, [buffer]);
      s.blockedMs += now() - t0;
      return (await p) as { uncertain: number };
    },
    async finish() {
      return (await call({ op: 'finish' })) as TrackResult;
    },
    close() {
      worker.terminate();
    },
  };
  return s;
}
