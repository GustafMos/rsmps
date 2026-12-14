/**
 * Web worker for the slow encoders (animated GIF, animated PNG, single PNG), so the page keeps drawing while a file is made.
 * All the work is gif.ts / apng.ts / png-encode.ts; this file only carries messages (see worker-session.ts for the page's side).
 *
 * In:  { id, op: 'begin', kind: 'gif' | 'apng', options } | { id, op: 'frame', buffer } | { id, op: 'finish' } | { id, op: 'png', buffer, width, height }
 * Out: { id, ok: true, result? } | { id, ok: false, error }. Messages are answered in order, one at a time.
 */
import { beginApng } from './apng';
import { beginGif } from './gif';
import type { EncodeSession } from './util';
import { encodePngRgba } from '../png-encode';

const ctx = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage(msg: unknown, transfer?: Transferable[]): void };

let session: EncodeSession | null = null;
let queue: Promise<void> = Promise.resolve();

const handle = async (m: { id: number; op: string; kind?: string; options?: never; buffer?: ArrayBuffer; width?: number; height?: number }): Promise<void> => {
  try {
    let result: unknown;
    let transfer: Transferable[] = [];
    if (m.op === 'begin') {
      session = m.kind === 'apng' ? beginApng(m.options as never) : beginGif(m.options as never);
    } else if (m.op === 'frame') {
      if (!session) throw new Error('The encoder was not started');
      await session.addFrame(new Uint8ClampedArray(m.buffer!));
    } else if (m.op === 'finish') {
      if (!session) throw new Error('The encoder was not started');
      const parts = await session.finish();
      session = null;
      result = parts;
      transfer = parts.map((p) => p.buffer).filter((b, i, a) => b instanceof ArrayBuffer && a.indexOf(b) === i);
    } else if (m.op === 'png') {
      const bytes = await encodePngRgba(new Uint8ClampedArray(m.buffer!), m.width!, m.height!);
      result = bytes;
      transfer = [bytes.buffer as ArrayBuffer];
    }
    ctx.postMessage({ id: m.id, ok: true, result }, transfer);
  } catch (err) {
    ctx.postMessage({ id: m.id, ok: false, error: (err instanceof Error ? err.message : String(err)).slice(0, 300) });
  }
};

ctx.onmessage = (e) => {
  queue = queue.then(() => handle(e.data));
};
