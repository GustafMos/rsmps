/**
 * Runs a MediaPipe landmarker (pose, face or hand) in a module Web Worker, so that finding people never holds up the page. The page keeps
 * everything else (fetching the model file, checking its SHA-256, the choice of graphics card or processor, the fallbacks); the worker
 * only builds the landmarker and runs it. The picture goes over as a moved buffer, the answer comes back as plain numbers.
 *
 * `WorkerUnavailable` means "no worker here" (none in this environment, or its script could not start): the caller then runs the
 * landmarker on the main thread as before. Any other error is the landmarker's own (for example no WebGL for the graphics card).
 */

export type LandmarkerTask = 'pose' | 'face' | 'hand';

export class WorkerUnavailable extends Error {}

/** The slice of `Worker` that the proxy uses (tests pass a fake). */
export interface WorkerLike {
  postMessage(msg: unknown, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((e: { data: any }) => void) | null; // eslint-disable-line @typescript-eslint/no-explicit-any
  onerror: ((e: unknown) => void) | null;
  onmessageerror?: ((e: unknown) => void) | null;
}

export interface ProxyArgs {
  task: LandmarkerTask;
  model: Uint8Array;
  delegate: 'GPU' | 'CPU';
  count: number;
  /** Absolute URL of the folder with the WebAssembly (`mediapipe/`). A worker's own location is not the page's. */
  wasmBase: string;
}

export interface LandmarkerProxy<R> {
  setOptions(o: Record<string, unknown>): Promise<void>;
  detectForVideo(image: { data: Uint8ClampedArray; width: number; height: number }, timestampMs: number): Promise<R>;
  close(): void;
}

export const spawnMediapipeWorker = (): WorkerLike => {
  if (typeof Worker === 'undefined') throw new WorkerUnavailable('no workers here');
  return new Worker(new URL('./mediapipe.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
};

export async function createWorkerLandmarker<R>(a: ProxyArgs, spawn: () => WorkerLike = spawnMediapipeWorker): Promise<LandmarkerProxy<R>> {
  let worker: WorkerLike;
  try {
    worker = spawn();
  } catch (e) {
    throw e instanceof WorkerUnavailable ? e : new WorkerUnavailable(e instanceof Error ? e.message : String(e));
  }
  let nextId = 1;
  let ready = false;
  let dead: Error | null = null;
  const waiting = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void }>(); // eslint-disable-line @typescript-eslint/no-explicit-any
  const failAll = (e: Error) => {
    dead = e;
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
  // A script that cannot load or crashes: before the first answer that is "no worker here"; afterwards a plain failure (the runtime falls back).
  worker.onerror = (e) => failAll(ready ? new Error('The finder stopped unexpectedly') : new WorkerUnavailable(String((e as { message?: string })?.message ?? 'the worker could not start')));
  worker.onmessageerror = () => failAll(new Error('The finder could not read a message'));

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
    // The model is copied (the page keeps its own for the processor fallback).
    await call({ op: 'create', task: a.task, model: a.model.slice(), delegate: a.delegate, count: a.count, wasmBase: a.wasmBase });
  } catch (e) {
    worker.terminate();
    throw e;
  }
  ready = true;

  return {
    setOptions: (o) => call<void>({ op: 'options', options: o }),
    detectForVideo: (image, timestampMs) => {
      // A copy that moves: the same picture may be shared with another finder, which must keep its own bytes.
      const buffer = image.data.slice().buffer;
      return call<R>({ op: 'detect', buffer, width: image.width, height: image.height, timestampMs }, [buffer]);
    },
    close() {
      try {
        worker.postMessage({ op: 'close', id: 0 });
      } catch {
        /* gone */
      }
      worker.terminate();
      failAll(new Error('closed'));
    },
  };
}
