/**
 * Recording a live picture (Webcam, Phone Camera, URL / Stream) into a video clip.
 *
 * `LiveRecorder` encodes: it draws the current picture of the source into a canvas and hands the frame to the same WebCodecs +
 * mediabunny path the exporter uses (H.264 in MP4, VP9 in WebM as the fallback). A <video> source (a camera) that has
 * requestVideoFrameCallback is recorded picture by picture, each at its own time; any other source is sampled on a timer at twice the
 * project frame rate (the timer also takes over when the video stops reporting pictures). Timestamps come from the clock, so the clip
 * plays in real time even when a tick was late or skipped. Picture only, no sound. The file is
 * kept in memory until Stop, so a recording ends by itself after `MAX_SECONDS` or `MAX_BYTES`.
 *
 * `LiveRecordController` is what the app uses (`io.liveRecorder`): one recording at a time, and the finished clip goes into the
 * Media library through the ordinary import path (`library.add`).
 */
import { BufferTarget, MediaStreamAudioTrackSource, Mp4OutputFormat, Output, Quality, VideoSample, VideoSampleSource, WebMOutputFormat, canEncodeAudio, canEncodeVideo, type AudioCodec, type VideoCodec } from 'mediabunny';
import type { AssetInfo, LiveSource } from '../engine/types';
import { choosePipeline, sourceOptions } from './encode-order';
import type { LiveRecordApi, LiveRecordFinish, LiveRecordResult, LiveRecordStart } from './api';

/* ----------------------------------------- pure helpers ----------------------------------------- */

/** Longest side of a recorded clip (larger pictures are scaled down). */
export const MAX_SIDE = 1920;
/** A recording stops by itself after this long… */
export const MAX_SECONDS = 30 * 60;
/** …or when the encoded clip (held in memory) reaches this size. */
export const MAX_BYTES = 1.5e9;
export const MIN_FPS = 5;
export const MAX_FPS = 60;
/** Manual mode: frames that may wait for the encoder before new ones are dropped. */
export const MAX_PENDING = 4;

/** Frame rate of a recording: the project's, kept between 5 and 60. */
export function clampFps(fps: number): number {
  return Number.isFinite(fps) ? Math.min(MAX_FPS, Math.max(MIN_FPS, fps)) : 30;
}

/** Size of the clip for a source picture: long side at most `maxSide` (aspect kept), both sides rounded DOWN to even (H.264 needs that). */
export function recordSize(width: number, height: number, maxSide = MAX_SIDE): { width: number; height: number } {
  const long = Math.max(width, height);
  const k = long > maxSide ? maxSide / long : 1;
  const even = (v: number) => Math.max(2, Math.floor((v * k + 1e-6) / 2) * 2);
  return { width: even(width), height: even(height) };
}

/** Which frame of the clip the picture at `elapsedSeconds` belongs to. */
export function frameIndexAt(elapsedSeconds: number, fps: number): number {
  return Math.max(0, Math.round(elapsedSeconds * fps));
}

/** How much data a recording gets: 'standard' (smaller files), 'high' (clean camera detail), 'best' (busy pictures, fast motion; about twice the size of high). */
export type RecordDetail = 'standard' | 'high' | 'best';

/** Bits per pixel per frame and the Mbps range for each detail level. */
const DETAIL: Record<RecordDetail, { bpp: number; min: number; max: number }> = {
  standard: { bpp: 0.15, min: 2_000_000, max: 25_000_000 },
  high: { bpp: 0.4, min: 8_000_000, max: 60_000_000 },
  best: { bpp: 0.7, min: 16_000_000, max: 120_000_000 },
};

/**
 * Bitrate (bits per second) for a clip of `width` x `height` at `fps`, from bits per pixel per frame (standard 0.15, high 0.4,
 * best 0.7), kept inside a range per level (2-25, 8-60, 16-120 Mbps). Above 30 fps the extra frames count half, because
 * neighbouring frames are alike and need less data: effFps = 30 + (fps - 30) / 2. Pure.
 */
export function recordBitrate(width: number, height: number, fps: number, detail: RecordDetail = 'high'): number {
  const d = DETAIL[detail] ?? DETAIL.high;
  const effFps = fps <= 30 ? fps : 30 + (fps - 30) * 0.5;
  return Math.round(Math.min(d.max, Math.max(d.min, d.bpp * width * height * effFps)));
}

/** True when a recording must end (30 minutes or 1.5 GB, whichever comes first). */
export function limitReached(elapsedSeconds: number, bytes: number): boolean {
  return elapsedSeconds >= MAX_SECONDS || bytes >= MAX_BYTES;
}

/** Pixel size of anything a canvas can draw (video, image, bitmap, canvas, VideoFrame); 0 x 0 when it has no picture yet. */
export function sourceSize(src: unknown): { width: number; height: number } {
  const s = src as Record<string, unknown> | null;
  if (!s) return { width: 0, height: 0 };
  const pick = (a: string, b: string) => ({ width: Number(s[a]) || 0, height: Number(s[b]) || 0 });
  if ('videoWidth' in s) return pick('videoWidth', 'videoHeight');
  if ('naturalWidth' in s) return pick('naturalWidth', 'naturalHeight');
  if ('displayWidth' in s) return pick('displayWidth', 'displayHeight');
  return pick('width', 'height');
}

/**
 * Frames per second a live picture really delivers, when the browser says: a camera or phone stream shown in a <video> knows its
 * rate. Null for anything else (a still that refreshes, a stream that does not tell).
 */
export function streamFrameRate(src: unknown): number | null {
  const stream = (src as { srcObject?: { getVideoTracks?: () => { getSettings?: () => { frameRate?: number } }[] } } | null)?.srcObject;
  const rate = stream?.getVideoTracks?.()[0]?.getSettings?.().frameRate;
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : null;
}

/** "Phone take 2026-11-17 18.42.05.mp4" (local time; no characters a file system refuses). */
export function takeFileName(label: string, at: Date, ext: string): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${label} take ${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())} ${p(at.getHours())}.${p(at.getMinutes())}.${p(at.getSeconds())}.${ext}`;
}

/** "Recorder picture 2026-12-04 21.03.05.png": the same naming as a take, for one still picture. */
export function pictureFileName(label: string, at: Date, ext = 'png'): string {
  return takeFileName(label, at, ext).replace(' take ', ' picture ');
}

export { formatElapsed } from './elapsed';

/** Where a w x h picture goes in a W x H frame when it is fitted inside it (centered, aspect kept). */
export function containRect(w: number, h: number, W: number, H: number): { x: number; y: number; w: number; h: number } {
  const k = Math.min(W / w, H / h);
  return { x: (W - w * k) / 2, y: (H - h * k) / 2, w: w * k, h: h * k };
}

/* ----------------------------------------- recorder --------------------------------------------- */

export type LiveRecorderState = 'idle' | 'recording' | 'saving';

export interface LiveRecording {
  /** The clip has a sound track. */
  hasAudio: boolean;
  blob: Blob;
  name: string;
  frames: number;
  seconds: number;
  width: number;
  height: number;
}

export interface LiveRecorderOptions {
  /** Project frame rate (clamped to 5..60). */
  fps: number;
  /** First word of the file name ("Phone", "Webcam", "Stream"). */
  label?: string;
  /** How the node shows the picture: mirrored and / or turned clockwise in quarter turns. Read every frame. */
  orient?: () => { mirror: boolean; turns: number };
  /**
   * A live sound track to record with the picture (the app's sound mix), asked for once when the first picture arrives. Null or
   * absent = picture only. The clip then has sound from that moment on, in step with the picture.
   */
  audio?: () => MediaStreamTrack | null;
  /** Longest side of the clip (default 1920). */
  maxSide?: number;
  /**
   * No timer: the owner hands over each picture itself with `push()`, at the moment it has one, and is told which frame of the clip it
   * became. For a source whose pictures must stay matched to something else recorded with them (the AR view: one pose per frame).
   */
  manual?: boolean;
  /** How much data the clip gets (default 'high'). */
  detail?: RecordDetail;
}

interface Session {
  getSource: () => CanvasImageSource | null;
  fps: number;
  label: string;
  orient: () => { mirror: boolean; turns: number };
  audio: (() => MediaStreamTrack | null) | null;
  maxSide: number;
  detail: RecordDetail;
  /** True when the clip got a sound track. */
  hasAudio: boolean;
  started: Date;
  timer: ReturnType<typeof setInterval> | null;
  /** A <video> source driven by its own frame callback: the element and the pending callback handle. */
  vfc: { el: VideoWithFrames; handle: number } | null;
  /** performance.now() of the last frame callback (0 = none yet). */
  vfcAt: number;
  busy: boolean;
  stopping: boolean;
  work: Promise<void>;
  output: Output | null;
  source: VideoSampleSource | null;
  canvas: OffscreenCanvas | null;
  ctx: OffscreenCanvasRenderingContext2D | null;
  webm: boolean;
  shiftFrames: number;
  width: number;
  height: number;
  /** performance.now() of frame 0; 0 until the encoder is ready. */
  t0: number;
  /** Manual mode: the encoder is being set up / frames handed to the encoder and not yet taken. */
  settingUp: boolean;
  pending: number;
  lastN: number;
  frames: number;
  bytes: number;
  shownSecond: number;
  error: Error | null;
}

/** A <video> that can tell when it has a new picture (browsers: requestVideoFrameCallback). */
type VideoWithFrames = HTMLVideoElement & {
  requestVideoFrameCallback: (cb: (now: number, meta: { presentationTime?: number }) => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

/** True for a video element that has requestVideoFrameCallback. */
export function hasFrameCallback(src: unknown): src is VideoWithFrames {
  return !!src && typeof (src as { requestVideoFrameCallback?: unknown }).requestVideoFrameCallback === 'function' && 'videoWidth' in (src as object);
}

/** No frame callback for this long: the source is paused or stalled, and the timer takes over again. */
export const VFC_STALE_MS = 250;

const asError = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)));

export class LiveRecorder {
  private s: Session | null = null;
  private _state: LiveRecorderState = 'idle';
  private listeners = new Set<() => void>();
  /** Called once when the recording must end by itself: a limit was reached, or a frame could not be encoded. The owner then calls `stop()`. */
  onAutoStop: ((reason: 'limit' | 'error', error?: Error) => void) | null = null;

  get state(): LiveRecorderState {
    return this._state;
  }
  /** Seconds recorded so far (0 until the first frame). */
  get elapsed(): number {
    const s = this.s;
    if (!s || !s.t0) return 0;
    return s.stopping ? (s.lastN + 1) / s.fps : (performance.now() - s.t0) / 1000;
  }
  get frames(): number {
    return this.s?.frames ?? 0;
  }
  /** `performance.now()` at which frame 0 of the clip was taken; 0 until there is one. Lets several recordings be lined up in time. */
  get startedAt(): number {
    return this.s?.t0 ?? 0;
  }

  /** Called on every state change and about once a second while recording. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  /** Start recording what `getSource` returns. Ticks without a picture are skipped; nothing is encoded until the first picture. */
  start(getSource: () => CanvasImageSource | null, opts: LiveRecorderOptions): void {
    if (this._state !== 'idle') throw new Error('A recording is already running.');
    if (typeof VideoFrame === 'undefined' || typeof VideoEncoder === 'undefined' || typeof OffscreenCanvas === 'undefined') throw new Error('This browser cannot record video (it has no WebCodecs video encoder).');
    const fps = clampFps(opts.fps);
    const s: Session = {
      getSource,
      fps,
      label: opts.label ?? 'Live',
      orient: opts.orient ?? (() => ({ mirror: false, turns: 0 })),
      audio: opts.audio ?? null,
      maxSide: opts.maxSide ?? MAX_SIDE,
      detail: opts.detail ?? 'high',
      hasAudio: false,
      started: new Date(),
      timer: null,
      vfc: null,
      vfcAt: 0,
      busy: false,
      stopping: false,
      work: Promise.resolve(),
      output: null,
      source: null,
      canvas: null,
      ctx: null,
      webm: false,
      shiftFrames: 0,
      width: 0,
      height: 0,
      t0: 0,
      settingUp: false,
      pending: 0,
      lastN: -1,
      frames: 0,
      bytes: 0,
      shownSecond: -1,
      error: null,
    };
    this.s = s;
    this._state = 'recording';
    // Twice per frame: a timer that fires exactly once per frame lands on the same frame index twice now and then (timer jitter)
    // and so leaves a gap; a tick whose frame was already recorded costs nothing.
    if (opts.manual) {
      this.emit();
      return;
    }
    s.timer = setInterval(() => this.tick(s), 500 / fps);
    this.emit();
    this.tick(s);
  }

  /**
   * Manual mode: record `src` as it is right now. Returns the frame of the clip it became, or -1 when it was not taken (the encoder
   * is still being set up, this frame of the clip already has a picture, or the encoder is behind). The picture is read before this
   * returns, so the caller may change it straight after.
   */
  push(src: CanvasImageSource): number {
    const s = this.s;
    if (!s || this._state !== 'recording' || s.stopping || s.error) return -1;
    const size = sourceSize(src);
    if (!size.width || !size.height) return -1;
    if (!s.output) {
      if (!s.settingUp) {
        s.settingUp = true;
        s.work = s.work
          .then(() => this.setup(s, size.width, size.height))
          .catch((err) => {
            s.error = asError(err);
            this.halt(s);
            this.onAutoStop?.('error', s.error);
          });
      }
      return -1;
    }
    return this.take(s, src, size, performance.now());
  }

  /**
   * Encode `src` as the picture of the moment `at` (performance.now() scale). Returns the frame of the clip it became, or -1 when it
   * was not taken (the encoder is behind, or this frame of the clip already has a picture). The encoder must be set up.
   */
  private take(s: Session, src: CanvasImageSource, size: { width: number; height: number }, at: number): number {
    if (s.pending >= MAX_PENDING) return -1; // the encoder is behind: drop this picture rather than pile frames up in memory
    const now = at;
    if (!s.t0) s.t0 = now;
    const n = frameIndexAt((now - s.t0) / 1000, s.fps);
    if (n <= s.lastN) return -1;
    if (!this.draw(s, src, size)) return -1;
    const frame = new VideoFrame(s.canvas!, { timestamp: Math.round(((n + s.shiftFrames) / s.fps) * 1e6), duration: Math.round(1e6 / s.fps) });
    const sample = new VideoSample(frame);
    s.lastN = n;
    s.frames++;
    s.pending++;
    s.work = s.work
      .then(() => s.source!.add(sample))
      .catch((err) => {
        if (!s.error) {
          s.error = asError(err);
          this.halt(s);
          this.onAutoStop?.('error', s.error);
        }
      })
      .then(() => {
        sample.close();
        s.pending--;
      });
    if (limitReached((now - s.t0) / 1000, s.bytes) && !s.stopping) {
      this.halt(s);
      this.onAutoStop?.('limit');
    }
    const second = Math.floor(this.elapsed);
    if (second !== s.shownSecond) {
      s.shownSecond = second;
      this.emit();
    }
    return n;
  }

  /** Draw the source into the clip's canvas the way the node shows it. False when the picture went away mid-draw. */
  private draw(s: Session, src: CanvasImageSource, size: { width: number; height: number }): boolean {
    const { mirror, turns } = s.orient();
    const swap = turns % 2 === 1;
    const g = s.ctx!;
    const W = s.width;
    const H = s.height;
    try {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#000';
      g.fillRect(0, 0, W, H);
      // The picture as the node shows it (turned, then mirrored), fitted into the clip: a source that changes size mid-take is letterboxed.
      const r = containRect(swap ? size.height : size.width, swap ? size.width : size.height, W, H);
      g.translate(W / 2, H / 2);
      if (mirror) g.scale(-1, 1);
      g.rotate((turns * Math.PI) / 2);
      const dw = swap ? r.h : r.w;
      const dh = swap ? r.w : r.h;
      g.drawImage(src, -dw / 2, -dh / 2, dw, dh);
      return true;
    } catch (err) {
      if ((err as { name?: string })?.name === 'SecurityError') throw err;
      return false; // a picture that went away between the check and the draw (a replaced phone frame): skip this tick
    }
  }

  private tick(s: Session): void {
    if (s.busy || s.stopping || this.s !== s) return;
    const src = s.getSource();
    this.watch(s, src);
    // A video that reports its own pictures is recorded from those reports; the timer only steps in until the first one and when they stop.
    if (s.output && s.vfc && s.vfcAt > 0 && performance.now() - s.vfcAt < VFC_STALE_MS) return;
    if (s.pending > 0) return; // pictures of the frame callback are still being encoded
    s.busy = true;
    s.work = this.step(s, src)
      .catch((err) => {
        s.error = asError(err);
      })
      .then(() => {
        s.busy = false;
        if (s.stopping || this.s !== s) return;
        const limit = s.t0 > 0 && limitReached((performance.now() - s.t0) / 1000, s.bytes);
        if (s.error || limit) {
          this.halt(s);
          this.onAutoStop?.(s.error ? 'error' : 'limit', s.error ?? undefined);
          return;
        }
        const second = Math.floor(this.elapsed);
        if (second !== s.shownSecond) {
          s.shownSecond = second;
          this.emit();
        }
      });
  }

  /** Follow `src`: when it is a <video> with a frame callback, register for its next picture; follow it if the element changes. */
  private watch(s: Session, src: CanvasImageSource | null): void {
    if (s.stopping || this.s !== s || !src) return;
    if (!hasFrameCallback(src)) {
      this.unwatch(s);
      return;
    }
    if (s.vfc?.el === src) return;
    this.unwatch(s);
    s.vfcAt = 0;
    this.arm(s, src);
  }

  private arm(s: Session, el: VideoWithFrames): void {
    s.vfc = { el, handle: el.requestVideoFrameCallback((now, meta) => this.onVideoFrame(s, el, now, meta)) };
  }

  private unwatch(s: Session): void {
    const v = s.vfc;
    s.vfc = null;
    if (v) v.el.cancelVideoFrameCallback?.(v.handle);
  }

  /** A new picture of the watched <video> is current now: draw and encode it as the frame its own time belongs to. */
  private onVideoFrame(s: Session, el: VideoWithFrames, now: number, meta: { presentationTime?: number }): void {
    if (s.vfc?.el !== el || s.stopping || this.s !== s) return;
    this.arm(s, el); // always ask for the next one first
    const nowMs = performance.now();
    s.vfcAt = nowMs;
    if (!s.output || s.busy || s.error) return; // the timer sets the encoder up
    const size = sourceSize(el);
    if (!size.width || !size.height) return;
    const own = Number.isFinite(meta?.presentationTime) ? (meta.presentationTime as number) : Number.isFinite(now) ? now : nowMs;
    const at = Math.min(own, nowMs); // a picture cannot be from the future
    try {
      this.take(s, el, size, at);
    } catch (err) {
      if (!s.error) {
        s.error = asError(err);
        this.halt(s);
        this.onAutoStop?.('error', s.error);
      }
      return;
    }
    const second = Math.floor(this.elapsed);
    if (second !== s.shownSecond) {
      s.shownSecond = second;
      this.emit();
    }
  }

  /** No more frames: the timer is off, `elapsed` is frozen at the clip's length. */
  private halt(s: Session): void {
    if (s.timer) clearInterval(s.timer);
    s.timer = null;
    this.unwatch(s);
    s.stopping = true;
  }

  private async step(s: Session, src: CanvasImageSource | null): Promise<void> {
    if (!src) return;
    const size = sourceSize(src);
    if (!size.width || !size.height) return;
    const { turns } = s.orient();
    const swap = turns % 2 === 1;
    if (!s.output) {
      await this.setup(s, swap ? size.height : size.width, swap ? size.width : size.height);
      return; // the picture may have changed while the encoder was set up: the next tick records frame 0
    }
    if (!s.t0) s.t0 = performance.now();
    const n = frameIndexAt((performance.now() - s.t0) / 1000, s.fps);
    if (n <= s.lastN) return;
    if (!this.draw(s, src, size)) return;
    const frame = new VideoFrame(s.canvas!, { timestamp: Math.round(((n + s.shiftFrames) / s.fps) * 1e6), duration: Math.round(1e6 / s.fps) });
    const sample = new VideoSample(frame);
    try {
      await s.source!.add(sample);
    } finally {
      sample.close();
    }
    s.lastN = n;
    s.frames++;
  }

  /** Pick the codec and frame order for this size (measured like an export does), then open the file. */
  private async setup(s: Session, srcW: number, srcH: number): Promise<void> {
    const { width, height } = recordSize(srcW, srcH, s.maxSide);
    const fps = s.fps;
    const bitrate = recordBitrate(width, height, fps, s.detail);
    const quality = new Quality({ bitrate });
    let chosen: { codec: VideoCodec; webm: boolean; realtime: boolean } | null = null;
    const tries: { codec: VideoCodec; webm: boolean; realtime: boolean }[] = [
      // These are files, not a stream: the quality mode first (the realtime mode may drop frames and rates the picture less carefully)
      { codec: 'avc', webm: false, realtime: false },
      { codec: 'avc', webm: false, realtime: true },
      { codec: 'vp9', webm: true, realtime: false },
      { codec: 'vp9', webm: true, realtime: true },
    ];
    for (const t of tries) {
      if (await canEncodeVideo(t.codec, { width, height, frameRate: fps, quality, ...(t.realtime ? { latencyMode: 'realtime' as const } : {}) }).catch(() => false)) {
        chosen = t;
        break;
      }
    }
    if (!chosen) throw new Error(`This browser cannot encode ${width}x${height} video (tried H.264 and VP9).`);
    // Frame order is measured, not assumed (see encode-order.ts): encoders that emit B-frames get the Baseline profile or all key frames.
    const pick = await choosePipeline({ codec: chosen.codec, webm: chosen.webm }, { width, height, fps }, false, undefined, (codec) =>
      VideoEncoder.isConfigSupported({ codec, width, height, framerate: fps, bitrate, avc: { format: 'avc' } })
        .then((r) => r.supported === true)
        .catch(() => false),
    );
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('This browser could not make a canvas to record into.');
    const output = new Output({ format: chosen.webm ? new WebMOutputFormat() : new Mp4OutputFormat(), target: new BufferTarget() });
    const source = new VideoSampleSource({
      codec: chosen.codec,
      quality,
      keyFrameInterval: 1,
      ...(chosen.realtime ? { latencyMode: 'realtime' as const } : {}),
      ...sourceOptions(pick.options, fps),
      onEncodedPacket: (packet) => {
        s.bytes += packet.data.byteLength;
      },
    });
    output.addVideoTrack(source, { frameRate: fps });
    // Sound, when the owner has a live track for it: AAC in MP4 and Opus in WebM where the browser can encode them (Opus in MP4 as
    // the fallback). A track that cannot be encoded is left out with a warning; the picture is still recorded.
    const track = s.audio?.() ?? null;
    if (track && track.readyState === 'live') {
      const st = track.getSettings?.() ?? {};
      const cfg = { numberOfChannels: Math.min(2, st.channelCount ?? 2), sampleRate: st.sampleRate ?? 48000, bitrate: 192_000 };
      let codec: AudioCodec | null = null;
      for (const c of (chosen.webm ? ['opus'] : ['aac', 'opus']) as AudioCodec[]) {
        if (await canEncodeAudio(c, cfg).catch(() => false)) {
          codec = c;
          break;
        }
      }
      if (codec) {
        const audio = new MediaStreamAudioTrackSource(track as MediaStreamAudioTrack, { codec, bitrate: cfg.bitrate });
        // a sound encoder that breaks mid-take ends the recording the way a picture error does: what was recorded is still saved
        void audio.errorPromise.catch((err) => {
          if (this.s === s && !s.stopping) this.onAutoStop?.('error', asError(err));
        });
        output.addAudioTrack(audio);
        s.hasAudio = true;
      } else console.warn('This browser cannot encode the sound of a recording: the clip has the picture only.');
    }
    await output.start();
    s.canvas = canvas;
    s.ctx = ctx;
    s.webm = chosen.webm;
    s.shiftFrames = pick.shiftFrames;
    s.width = width;
    s.height = height;
    s.source = source;
    s.output = output;
  }

  /** Finish the file. Rejects (and releases the encoder) when no frame was recorded. */
  async stop(): Promise<LiveRecording> {
    const s = this.s;
    if (!s || this._state !== 'recording') throw new Error('Nothing is being recorded.');
    this.halt(s);
    this._state = 'saving';
    this.emit();
    let done = false;
    try {
      await s.work;
      if (!s.output || s.frames === 0) throw s.error ?? new Error('Nothing was recorded: no picture arrived.');
      await s.output.finalize();
      done = true;
      const buffer = (s.output.target as BufferTarget).buffer;
      if (!buffer) throw new Error('The recording could not be written.');
      const ext = s.webm ? 'webm' : 'mp4';
      return {
        hasAudio: s.hasAudio,
        blob: new Blob([buffer], { type: s.webm ? 'video/webm' : 'video/mp4' }),
        name: takeFileName(s.label, s.started, ext),
        frames: s.frames,
        seconds: (s.lastN + 1) / s.fps,
        width: s.width,
        height: s.height,
      };
    } finally {
      if (!done) await s.output?.cancel().catch(() => undefined);
      this.s = null;
      this._state = 'idle';
      this.emit();
    }
  }

  /** Throw the recording away and release the encoder. */
  async cancel(): Promise<void> {
    const s = this.s;
    if (!s || this._state !== 'recording') return;
    this.halt(s);
    this._state = 'saving';
    this.emit();
    try {
      await s.work;
      await s.output?.cancel().catch(() => undefined);
    } finally {
      this.s = null;
      this._state = 'idle';
      this.emit();
    }
  }
}

/* ----------------------------------------- controller ------------------------------------------- */

export interface LiveRecordDeps {
  /** `LiveSources` (src/io/live.ts). */
  live: { drawable(source: LiveSource): CanvasImageSource | null; hasPicture(source: LiveSource): boolean };
  /** The Media library's ordinary import. */
  add(files: File[]): Promise<AssetInfo[]>;
  recorder?: LiveRecorder;
}

/** `io.liveRecorder`: one recording at a time; the finished clip is imported into the Media library. */
export class LiveRecordController implements LiveRecordApi {
  private rec: LiveRecorder;
  private node: string | null = null;
  private finishing: Promise<LiveRecordResult | null> | null = null;
  private finished = new Set<(f: LiveRecordFinish) => void>();
  private listeners = new Set<() => void>();

  constructor(private d: LiveRecordDeps) {
    this.rec = d.recorder ?? new LiveRecorder();
    this.rec.onAutoStop = (reason, error) => void this.finish(reason, error);
    this.rec.subscribe(() => this.emit());
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  get state(): LiveRecorderState {
    return this.finishing ? 'saving' : this.rec.state;
  }
  get nodeId(): string | null {
    return this.node;
  }
  get elapsed(): number {
    return this.rec.elapsed;
  }
  get frames(): number {
    return this.rec.frames;
  }

  ready(source: LiveSource): boolean {
    return this.d.live.hasPicture(source);
  }

  start(o: LiveRecordStart): void {
    if (this.state !== 'idle') throw new Error('A recording is already running. Stop it first.');
    this.rec.start(
      () => {
        const src = o.source();
        if (src === 'gone') {
          void this.finish('gone');
          return null;
        }
        return src ? this.d.live.drawable(src) : null;
      },
      { fps: o.fps, label: o.label, orient: o.orient, audio: o.audio },
    );
    this.node = o.nodeId;
  }

  stop(): Promise<LiveRecordResult | null> {
    return this.finish('stop');
  }

  /** Stop, import the clip and tell the listeners. Every way a recording ends comes through here; resolves null when nothing was saved. */
  finish(reason: LiveRecordFinish['reason'], error?: Error): Promise<LiveRecordResult | null> {
    if (this.finishing) return this.finishing;
    if (this.rec.state !== 'recording') return Promise.resolve(null);
    const nodeId = this.node ?? '';
    const run = async (): Promise<LiveRecordResult | null> => {
      let out: LiveRecordFinish;
      try {
        const take = await this.rec.stop();
        const [asset] = await this.d.add([new File([take.blob], take.name, { type: take.blob.type })]);
        if (!asset) throw new Error('The clip could not be added to Media.');
        out = { reason, nodeId, result: { asset, name: take.name, seconds: take.seconds, frames: take.frames, width: take.width, height: take.height, hasAudio: take.hasAudio }, error: error?.message };
      } catch (err) {
        out = { reason, nodeId, result: null, error: asError(err).message };
      }
      this.node = null;
      this.finishing = null;
      this.emit();
      for (const l of [...this.finished]) l(out);
      return out.result;
    };
    this.finishing = run();
    return this.finishing;
  }

  async cancel(): Promise<void> {
    if (this.finishing) return;
    await this.rec.cancel();
    this.node = null;
    this.emit();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onFinished(listener: (f: LiveRecordFinish) => void): () => void {
    this.finished.add(listener);
    return () => this.finished.delete(listener);
  }
}
