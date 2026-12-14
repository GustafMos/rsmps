import { afterEach, describe, expect, it, vi } from 'vitest';
import { ANALYSIS_SIDE, MotionTracker, toGrey } from './stabilize';
import { openTrackSession, threadTrackSession } from './stabilize-session';
import { render } from './stabilize-testkit';

/** A synthetic shaky clip as straight RGBA8 frames. */
function clip(n: number, w = 320, h = 240): Uint8ClampedArray[] {
  const out: Uint8ClampedArray[] = [];
  for (let i = 0; i < n; i++) {
    const g = render(w, h, { ls: 0, rot: 0.004 * Math.sin(i), x: 0.02 * Math.sin(i * 1.7), y: 0.015 * Math.cos(i * 2.3) }, 3);
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let p = 0; p < w * h; p++) {
      const v = g.d[p];
      rgba[p * 4] = rgba[p * 4 + 1] = rgba[p * 4 + 2] = v;
      rgba[p * 4 + 3] = 255;
    }
    out.push(rgba);
  }
  return out;
}

afterEach(() => vi.unstubAllGlobals());

describe('Stabilize analysis session', () => {
  const W = 320;
  const H = 240;
  const frames = clip(8, W, H);
  const direct = () => {
    const tr = new MotionTracker();
    for (const f of frames) tr.push(toGrey(f, W, H, ANALYSIS_SIDE));
    return tr.result();
  };

  it('the in-thread session gives the same track as the tracker', async () => {
    const s = threadTrackSession(ANALYSIS_SIDE);
    for (const f of frames) await s.push(f.slice(), W, H);
    const r = await s.finish();
    expect(Array.from(r.track)).toEqual(Array.from(direct()));
    expect(r.size.w).toBe(256);
  });

  it('falls back in-thread where there is no Worker', async () => {
    const s = await openTrackSession(ANALYSIS_SIDE);
    expect(s.where).toBe('thread');
  });

  it('the worker gives the same track, through the real message protocol', async () => {
    // run the worker module against a fake global scope and a fake Worker that talks to it (transfer = structured clone)
    const scope: { onmessage: ((e: { data: unknown }) => void) | null; postMessage: (m: unknown) => void } = { onmessage: null, postMessage: () => {} };
    vi.stubGlobal('self', scope);
    await import('./stabilize.worker');
    const handler = scope.onmessage!;
    class FakeWorker {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      onerror = null;
      constructor() {
        scope.postMessage = (m) => queueMicrotask(() => this.onmessage?.({ data: m }));
      }
      postMessage(msg: { buffer?: ArrayBuffer }) {
        const copy = { ...msg, buffer: msg.buffer ? msg.buffer.slice(0) : undefined };
        handler({ data: copy });
      }
      terminate() {}
    }
    vi.stubGlobal('Worker', FakeWorker);
    const s = await openTrackSession(ANALYSIS_SIDE);
    expect(s.where).toBe('worker');
    for (const f of frames) await s.push(f.slice(), W, H);
    const r = await s.finish();
    s.close();
    expect(Array.from(r.track)).toEqual(Array.from(direct()));
    expect(r.stats.frames).toBe(frames.length);
  });

  it('prints the main-thread time per frame (in thread vs the hand-over to a worker)', async () => {
    const big = clip(6, 512, 384);
    const s = threadTrackSession(ANALYSIS_SIDE);
    for (const f of big) await s.push(f.slice(), 512, 384);
    const perFrame = s.blockedMs / big.length;
    const t0 = performance.now();
    const mc = new MessageChannel();
    for (const f of big) {
      const b = f.slice().buffer;
      mc.port1.postMessage(b, [b]);
    }
    const handover = (performance.now() - t0) / big.length;
    mc.port1.close();
    mc.port2.close();
    console.log(`stabilize blocked per frame: in thread ${perFrame.toFixed(1)} ms, worker hand-over ${handover.toFixed(2)} ms`);
    expect(perFrame).toBeGreaterThan(0);
  });
});
