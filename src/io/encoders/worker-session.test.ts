import { describe, expect, it } from 'vitest';
import { beginGif, beginApng } from './index';
import { beginWorkerSession, encodePngOffThread, type WorkerLike } from './worker-session';
import { encodePngRgba } from '../png-encode';
import { beginOwnVideoOffThread } from './worker-session';
import { rowByValue as findCodec } from '../export-codecs';

/** A fake worker that runs the same code as encode.worker.ts, in-thread, through the same message shape. */
async function fakeWorker(): Promise<WorkerLike> {
  const { beginGif: g } = await import('./gif');
  const { beginApng: a } = await import('./apng');
  let session: ReturnType<typeof g> | ReturnType<typeof a> | null = null;
  let chain: Promise<void> = Promise.resolve();
  const w: WorkerLike = {
    onmessage: null,
    onerror: null,
    terminate() {},
    postMessage(m: unknown) {
      const msg = m as { id: number; op: string; kind?: string; options?: never; buffer?: ArrayBuffer; width?: number; height?: number };
      chain = chain.then(async () => {
        let result: unknown;
        if (msg.op === 'begin') session = msg.kind === 'apng' ? a(msg.options as never) : g(msg.options as never);
        else if (msg.op === 'frame') await session!.addFrame(new Uint8ClampedArray(msg.buffer!));
        else if (msg.op === 'finish') result = await session!.finish();
        else if (msg.op === 'png') result = await encodePngRgba(new Uint8ClampedArray(msg.buffer!), msg.width!, msg.height!);
        w.onmessage?.({ data: { id: msg.id, ok: true, result } });
      });
    },
  };
  return w;
}

const frames = [0, 1, 2].map((k) => {
  const d = new Uint8ClampedArray(16 * 12 * 4);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = (i * 7 + k * 60) & 255;
    d[i + 1] = (i * 3) & 255;
    d[i + 2] = k * 90;
    d[i + 3] = 255;
  }
  return d;
});
const cat = (parts: Uint8Array[]) => Buffer.concat(parts.map((p) => Buffer.from(p)));

describe('encoder worker session', () => {
  it('GIF bytes are identical to in-thread encoding', async () => {
    const o = { width: 16, height: 12, fps: 10, colors: 64, dither: 'ordered' as const, palette: 'local' as const, loop: 0 };
    const ref = beginGif(o);
    for (const f of frames) ref.addFrame(f.slice());
    const s = beginWorkerSession('gif', o, await fakeWorker());
    for (const f of frames) await s.addFrame(f.slice());
    expect(cat(await s.finish()).equals(cat(await ref.finish()))).toBe(true);
  });
  it('APNG bytes are identical to in-thread encoding', async () => {
    const o = { width: 16, height: 12, fps: 10, loop: 0 };
    const ref = beginApng(o);
    for (const f of frames) ref.addFrame(f.slice());
    const s = beginWorkerSession('apng', o, await fakeWorker());
    for (const f of frames) await s.addFrame(f.slice());
    expect(cat(await s.finish()).equals(cat(await ref.finish()))).toBe(true);
  });
  it('PNG bytes are identical', async () => {
    const a = await encodePngOffThread(frames[0], 16, 12, () => null);
    const b = await encodePngOffThread(frames[0], 16, 12, fakeWorkerSync);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });
  it('falls back in-thread without a worker', () => {
    const row = findCodec('gif');
    if (!row) return;
    const s = beginOwnVideoOffThread({ row, width: 16, height: 12, fps: 10, frames: 1 }, undefined, () => null);
    expect(typeof s.addFrame).toBe('function');
    expect(s.abort).toBeUndefined();
  });
  it('abort rejects pending work', async () => {
    const w = await fakeWorker();
    w.postMessage = () => {}; // never answers
    const s = beginWorkerSession('gif', { width: 16, height: 12 }, w);
    const p = s.finish();
    s.abort();
    await expect(p).rejects.toThrow();
  });
});

function fakeWorkerSync(): WorkerLike {
  const w: WorkerLike = {
    onmessage: null,
    onerror: null,
    terminate() {},
    postMessage(m: unknown) {
      const msg = m as { id: number; buffer: ArrayBuffer; width: number; height: number };
      void encodePngRgba(new Uint8ClampedArray(msg.buffer), msg.width, msg.height).then((r) => w.onmessage?.({ data: { id: msg.id, ok: true, result: r } }));
    },
  };
  return w;
}
