/**
 * Web worker for Planar Track's analysis, so the page keeps drawing while a clip is tracked. All the maths is planar-track.ts; this
 * file only keeps the clip and carries messages (the page's side is planar-track-session.ts).
 *
 * In:  { id, op: 'begin' } | { id, op: 'frame', buffer, width, height, side, ignore } | { id, op: 'track', ref, quad } | { id, op: 'cancel', job }
 * Out: { id, progress } while tracking, then { id, ok: true, result? } | { id, ok: false, error, name? }.
 */
import { greyBytes, trackPlane, type GreyLike } from './planar-track';
import type { Pt } from './warp';

const ctx = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage(msg: unknown, transfer?: Transferable[]): void };

let frames: GreyLike[] = [];
let masks: (GreyLike | null)[] = [];
const jobs = new Map<number, AbortController>();

interface Message {
  id: number;
  op: string;
  buffer?: ArrayBuffer;
  width?: number;
  height?: number;
  side?: number;
  ignore?: GreyLike | null;
  ref?: number;
  quad?: Pt[];
  job?: number;
}

const fail = (id: number, err: unknown) => {
  const e = err instanceof Error ? err : new Error(String(err));
  ctx.postMessage({ id, ok: false, error: e.message.slice(0, 300), name: e.name });
};

ctx.onmessage = (e: MessageEvent) => {
  const m = e.data as Message;
  try {
    if (m.op === 'track') {
      const stop = new AbortController();
      jobs.set(m.id, stop);
      trackPlane(frames, m.ref!, m.quad!, { ignore: masks, signal: stop.signal, onProgress: (progress) => ctx.postMessage({ id: m.id, progress }) })
        .then((result) => ctx.postMessage({ id: m.id, ok: true, result }, [result.h.buffer, result.score.buffer, result.state.buffer] as ArrayBuffer[]))
        .catch((err) => fail(m.id, err))
        .finally(() => jobs.delete(m.id));
      return;
    }
    if (m.op === 'begin') {
      frames = [];
      masks = [];
    } else if (m.op === 'frame') {
      frames.push(greyBytes(new Uint8ClampedArray(m.buffer!), m.width!, m.height!, m.side!));
      masks.push(m.ignore ?? null);
    } else if (m.op === 'cancel') {
      jobs.get(m.job!)?.abort();
    }
    ctx.postMessage({ id: m.id, ok: true });
  } catch (err) {
    fail(m.id, err);
  }
};
