import { describe, expect, it } from 'vitest';
import { createWorkerLandmarker, WorkerUnavailable, type WorkerLike } from './mediapipe-proxy';

/** A worker that answers like src/io/mediapipe.worker.ts, on a timer. */
function fakeWorker(opts: { failCreate?: string; crashAtStart?: boolean } = {}) {
  const log: { op: string; transfer: number; msg: any }[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  let terminated = false;
  const w: WorkerLike = {
    onmessage: null,
    onerror: null,
    terminate: () => { terminated = true; },
    postMessage(msg: any, transfer: Transferable[] = []) { // eslint-disable-line @typescript-eslint/no-explicit-any
      log.push({ op: msg.op, transfer: transfer.length, msg });
      setTimeout(() => {
        if (opts.crashAtStart) return void w.onerror?.({ message: 'script failed' });
        if (msg.op === 'create' && opts.failCreate) return w.onmessage?.({ data: { id: msg.id, ok: false, error: opts.failCreate } });
        if (msg.op === 'detect') return w.onmessage?.({ data: { id: msg.id, ok: true, result: { landmarks: [], worldLandmarks: [], n: msg.timestampMs } } });
        if (msg.op !== 'close') w.onmessage?.({ data: { id: msg.id, ok: true } });
      }, 1);
    },
  };
  return { w, log, terminated: () => terminated };
}
const args = { task: 'pose' as const, model: new Uint8Array([1, 2, 3]), delegate: 'GPU' as const, count: 1, wasmBase: 'http://x/mediapipe' };

describe('mediapipe worker proxy', () => {
  it('creates the landmarker in the worker, moves a copy of each picture, and returns the answer', async () => {
    const f = fakeWorker();
    const lm = await createWorkerLandmarker<{ n: number }>(args, () => f.w);
    expect(f.log[0].msg).toMatchObject({ op: 'create', task: 'pose', delegate: 'GPU', count: 1, wasmBase: 'http://x/mediapipe' });
    const pic = new Uint8ClampedArray([1, 2, 3, 4]);
    const res = await lm.detectForVideo({ data: pic, width: 1, height: 1 }, 42);
    expect(res.n).toBe(42);
    expect(f.log[1].transfer).toBe(1); // the buffer is moved...
    expect(pic.length).toBe(4); // ...from a copy: the caller still has its own picture (another finder may share it)
    await lm.setOptions({ numPoses: 2 });
    lm.close();
    expect(f.terminated()).toBe(true);
  });

  it('a worker that cannot start is "unavailable"; a landmarker error is its own', async () => {
    await expect(createWorkerLandmarker(args, () => fakeWorker({ crashAtStart: true }).w)).rejects.toBeInstanceOf(WorkerUnavailable);
    await expect(createWorkerLandmarker(args, () => { throw new Error('nope'); })).rejects.toBeInstanceOf(WorkerUnavailable);
    const f = fakeWorker({ failCreate: 'no webgl' });
    const e = await createWorkerLandmarker(args, () => f.w).catch((x) => x);
    expect(e).not.toBeInstanceOf(WorkerUnavailable);
    expect(String(e.message)).toMatch(/no webgl/);
    expect(f.terminated()).toBe(true);
  });
});
