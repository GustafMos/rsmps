/**
 * Web worker for Stabilize's analysis: the grey conversion, the corner matching (normalised cross-correlation) and the RANSAC fit
 * for every frame, so the page keeps drawing while a clip is analysed. All the maths is lib/stabilize.ts; this file only carries
 * messages (the page's side is stabilize-session.ts).
 *
 * In:  { id, op: 'begin' } | { id, op: 'frame', buffer, width, height, side } | { id, op: 'finish' }
 * Out: { id, ok: true, result? } | { id, ok: false, error }. Answered in order.
 */
import { MotionTracker, toGrey } from './stabilize';

const ctx = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage(msg: unknown, transfer?: Transferable[]): void };

let tracker = new MotionTracker();
let size = { w: 0, h: 0 };

ctx.onmessage = (e: MessageEvent) => {
  const m = e.data as { id: number; op: string; buffer?: ArrayBuffer; width?: number; height?: number; side?: number };
  try {
    let result: unknown;
    let transfer: Transferable[] = [];
    if (m.op === 'begin') {
      tracker = new MotionTracker();
      size = { w: 0, h: 0 };
    } else if (m.op === 'frame') {
      const g = toGrey(new Uint8ClampedArray(m.buffer!), m.width!, m.height!, m.side);
      if (!size.w) size = { w: g.w, h: g.h };
      tracker.push(g);
      result = { uncertain: tracker.stats.uncertain };
    } else if (m.op === 'finish') {
      const track = tracker.result();
      result = { track, stats: tracker.stats, size };
      transfer = [track.buffer as ArrayBuffer];
    }
    ctx.postMessage({ id: m.id, ok: true, result }, transfer);
  } catch (err) {
    ctx.postMessage({ id: m.id, ok: false, error: (err instanceof Error ? err.message : String(err)).slice(0, 300) });
  }
};
