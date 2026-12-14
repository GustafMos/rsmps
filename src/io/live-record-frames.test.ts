import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* A LiveRecorder with a fake encoder: what is checked is which pictures reach it and at which frame, not the video. */
const added: number[] = [];
const encodeChecks: { codec: string; realtime: boolean }[] = [];

vi.mock('mediabunny', () => {
  class Quality {
    constructor(public o: unknown) {}
  }
  class Fmt {}
  class Output {
    target = { buffer: new ArrayBuffer(8) };
    addVideoTrack() {}
    addAudioTrack() {}
    async start() {}
    async finalize() {}
    async cancel() {}
  }
  class VideoSample {
    constructor(public frame: { timestamp: number }) {}
    close() {}
  }
  class VideoSampleSource {
    async add(sample: { frame: { timestamp: number } }) {
      added.push(sample.frame.timestamp);
    }
  }
  return {
    BufferTarget: class {},
    MediaStreamAudioTrackSource: class {},
    Mp4OutputFormat: Fmt,
    WebMOutputFormat: Fmt,
    Output,
    Quality,
    VideoSample,
    VideoSampleSource,
    canEncodeAudio: async () => false,
    canEncodeVideo: async (codec: string, o: { latencyMode?: string }) => {
      encodeChecks.push({ codec, realtime: o.latencyMode === 'realtime' });
      return true;
    },
  };
});
vi.mock('./encode-order', () => ({
  choosePipeline: async () => ({ options: {}, shiftFrames: 0 }),
  sourceOptions: () => ({}),
}));

import { LiveRecorder, MAX_PENDING } from './live-record';

type Cb = (now: number, meta: { presentationTime?: number }) => void;

function fakeVideo() {
  const v = {
    videoWidth: 640,
    videoHeight: 360,
    cbs: new Map<number, Cb>(),
    next: 1,
    requestVideoFrameCallback(cb: Cb) {
      const h = v.next++;
      v.cbs.set(h, cb);
      return h;
    },
    cancelVideoFrameCallback(h: number) {
      v.cbs.delete(h);
    },
    /** Deliver one picture that was presented at `t` (performance.now scale). */
    frame(t: number) {
      const list = [...v.cbs.entries()];
      v.cbs.clear();
      for (const [, cb] of list) cb(t, { presentationTime: t });
    },
  };
  return v;
}

let nowMs = 1000;
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

beforeEach(() => {
  vi.useFakeTimers();
  added.length = 0;
  encodeChecks.length = 0;
  nowMs = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
  const g = globalThis as Record<string, unknown>;
  g.VideoFrame = class {
    constructor(_c: unknown, public init: { timestamp: number }) {}
    get timestamp() {
      return this.init.timestamp;
    }
    close() {}
  };
  g.VideoEncoder = class {};
  g.OffscreenCanvas = class {
    constructor(public width: number, public height: number) {}
    getContext() {
      return new Proxy({}, { get: () => () => undefined, set: () => true });
    }
  };
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  const g = globalThis as Record<string, unknown>;
  delete g.VideoFrame;
  delete g.VideoEncoder;
  delete g.OffscreenCanvas;
});

describe('LiveRecorder', () => {
  it('tries the quality mode of each codec before its realtime mode', async () => {
    const rec = new LiveRecorder();
    rec.start(() => ({ width: 320, height: 240 }) as unknown as CanvasImageSource, { fps: 25 });
    await vi.advanceTimersByTimeAsync(5);
    await flush();
    expect(encodeChecks[0]).toEqual({ codec: 'avc', realtime: false });
    await rec.cancel();
  });

  it('records a video picture by picture, each at the frame of its own time', async () => {
    const v = fakeVideo();
    const rec = new LiveRecorder();
    rec.start(() => v as unknown as CanvasImageSource, { fps: 25 });
    await vi.advanceTimersByTimeAsync(5); // the timer sets the encoder up
    await flush();
    expect(v.cbs.size).toBe(1);
    // pictures 40 ms apart at 1000, then a late delivery of the next two (the main thread was busy)
    nowMs = 1000;
    v.frame(1000);
    nowMs = 1040;
    v.frame(1040);
    nowMs = 1080;
    v.frame(1080);
    nowMs = 1130;
    v.frame(1120); // delivered 10 ms late: it is still the picture of 1120 (frame 3)
    await flush();
    expect(added).toEqual([0, 40000, 80000, 120000]);
    expect(rec.startedAt).toBe(1000);
    expect(rec.frames).toBe(4);
    expect(v.cbs.size).toBe(1); // re-registered after every picture
    await rec.cancel();
    expect(v.cbs.size).toBe(0);
  });

  it('does not take one picture twice, and the timer stays quiet while pictures are reported', async () => {
    const v = fakeVideo();
    const rec = new LiveRecorder();
    rec.start(() => v as unknown as CanvasImageSource, { fps: 25 });
    await vi.advanceTimersByTimeAsync(5);
    await flush();
    nowMs = 1000;
    v.frame(1000);
    nowMs = 1010;
    v.frame(1010); // the same frame index: skipped
    await flush();
    nowMs = 1030;
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(20); // timer ticks happen, but a picture was reported a moment ago
    await flush();
    expect(added).toEqual([0]);
    await rec.cancel();
  });

  it('falls back to the timer when the video stops reporting pictures', async () => {
    const v = fakeVideo();
    const rec = new LiveRecorder();
    rec.start(() => v as unknown as CanvasImageSource, { fps: 25 });
    await vi.advanceTimersByTimeAsync(5);
    await flush();
    nowMs = 1000;
    v.frame(1000);
    await flush();
    nowMs = 1400; // 400 ms of silence
    await vi.advanceTimersByTimeAsync(25);
    await flush();
    expect(added).toEqual([0, 400000]);
    await rec.cancel();
  });

  it('follows the video when the source becomes another element', async () => {
    let cur = fakeVideo();
    const first = cur;
    const rec = new LiveRecorder();
    rec.start(() => cur as unknown as CanvasImageSource, { fps: 25 });
    await vi.advanceTimersByTimeAsync(5);
    await flush();
    cur = fakeVideo();
    nowMs = 1030;
    await vi.advanceTimersByTimeAsync(25);
    expect(first.cbs.size).toBe(0);
    expect(cur.cbs.size).toBe(1);
    await rec.cancel();
  });

  it('keeps using the timer for a source that is not a video', async () => {
    const rec = new LiveRecorder();
    rec.start(() => ({ width: 320, height: 240 }) as unknown as CanvasImageSource, { fps: 25 });
    await vi.advanceTimersByTimeAsync(5);
    await flush();
    nowMs = 1000;
    await vi.advanceTimersByTimeAsync(25);
    await flush();
    nowMs = 1050;
    await vi.advanceTimersByTimeAsync(25);
    await flush();
    expect(added.length).toBeGreaterThan(0);
    await rec.cancel();
  });

  it('drops pictures rather than blocking when the encoder is far behind', async () => {
    const v = fakeVideo();
    const rec = new LiveRecorder();
    rec.start(() => v as unknown as CanvasImageSource, { fps: 25 });
    await vi.advanceTimersByTimeAsync(5);
    await flush();
    for (let i = 0; i < MAX_PENDING + 3; i++) {
      nowMs = 1000 + i * 40;
      v.frame(nowMs); // no await between: nothing has been taken by the encoder yet
    }
    expect(rec.frames).toBe(MAX_PENDING);
    await flush();
    await rec.cancel();
  });
});
