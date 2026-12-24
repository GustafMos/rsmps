/**
 * Go live (desktop app): sends what the viewer shows, with the sound mix, to a streaming service.
 *
 * HOW: the player's canvas is copied onto a hidden "stage" canvas of the stream's size at the stream's frame rate (so the stream
 * has a steady picture even while nothing in the viewer changes), `stage.captureStream()` plus the audio engine's output stream are
 * recorded by MediaRecorder in quarter-second pieces, and each piece is posted, in order, to the main process, which feeds FFmpeg
 * (desktop/addons/live.mjs). FFmpeg re-encodes to H.264 + AAC and sends it over RTMP. MediaRecorder keeps picture and sound in sync.
 *
 * WHAT IS SENT: the Output, at the stream's size. The viewer's size and Preview quality do not make the stream blurry (the player
 * renders at least what the stream needs, see `setProgramFeed`); only a computer that cannot keep up lowers it. The app window has to
 * stay visible: a hidden or minimised window stops drawing.
 */
import type { StreamApi } from '../../io/api';
import { createStore, type Store } from './createStore';

export type StreamService = 'twitch' | 'youtube' | 'tiktok' | 'custom';
export type StreamShape = 'same' | 'vertical';

/** One place to stream to. */
export interface StreamDestination {
  id: string;
  service: StreamService;
  /** Stream key. Kept on this computer only when `remember` is on. */
  key: string;
  /** TikTok and custom: rtmp:// or rtmps:// address (the Server URL). */
  url: string;
  on: boolean;
  /** 'same' = the picture as it is; 'vertical' = a 9:16 picture cut from the middle of it (TikTok). */
  shape: StreamShape;
}

export const MAX_DESTINATIONS = 4;
/** TikTok and "other" need the address as well as the key. */
export const needsAddress = (service: StreamService): boolean => service === 'tiktok' || service === 'custom';
export const defaultShape = (service: StreamService): StreamShape => (service === 'tiktok' ? 'vertical' : 'same');
export const SERVICE_LABELS: Record<StreamService, string> = { twitch: 'Twitch', youtube: 'YouTube', tiktok: 'TikTok', custom: 'Other (RTMP)' };

let nextId = 1;
export function newDestination(service: StreamService = 'twitch'): StreamDestination {
  return { id: `d${Date.now().toString(36)}${nextId++}`, service, key: '', url: '', on: true, shape: defaultShape(service) };
}

/** What a place still needs before it can be used, in plain words; null when it is ready. Only places that are switched on count. */
export function destinationMissing(d: StreamDestination): string | null {
  if (needsAddress(d.service) && !d.url.trim()) return d.service === 'tiktok' ? 'Paste the Server URL from TikTok.' : 'Paste the stream address.';
  if (d.service !== 'custom' && !d.key.trim()) return `Paste the ${SERVICE_LABELS[d.service]} stream key.`;
  return null;
}

/** Ready to go live: at least one place is on, and every place that is on has what it needs. */
export function destinationsReady(list: readonly StreamDestination[]): boolean {
  const on = list.filter((d) => d.on);
  return on.length > 0 && on.every((d) => destinationMissing(d) === null);
}

export interface StreamQuality {
  id: string;
  label: string;
  width: number;
  height: number;
  fps: number;
  /** Suggested video bitrate, kbit/s. */
  kbps: number;
}

/** The sizes streaming services recommend, with their usual bitrates. */
export const STREAM_QUALITIES: readonly StreamQuality[] = [
  { id: '720p30', label: '720p · 30 fps', width: 1280, height: 720, fps: 30, kbps: 3000 },
  { id: '720p60', label: '720p · 60 fps', width: 1280, height: 720, fps: 60, kbps: 4500 },
  { id: '1080p30', label: '1080p · 30 fps', width: 1920, height: 1080, fps: 30, kbps: 4500 },
  { id: '1080p60', label: '1080p · 60 fps', width: 1920, height: 1080, fps: 60, kbps: 6000 },
  { id: 'v720p30', label: 'Vertical 720 × 1280 · 30 fps', width: 720, height: 1280, fps: 30, kbps: 3000 },
];

export interface StreamSettings {
  /** Where to send the stream, 1 to MAX_DESTINATIONS. Keys are kept on this computer only when `remember` is on. */
  destinations: StreamDestination[];
  quality: string;
  /** Video bitrate, kbit/s. 0 = the quality's suggestion. */
  kbps: number;
  remember: boolean;
  /** Microphone for the stream only (never played to the speakers): '' = none, 'default' = the system default, or a device id. */
  /** Old projects stored a microphone here. Kept so stored settings still parse; ignored (microphones are nodes now). */
  mic: string;
  /** Live mode: time keeps running instead of looping while streaming. */
  live: boolean;
}

export const DEFAULT_STREAM_SETTINGS: StreamSettings = { destinations: [{ id: 'd0', service: 'twitch', key: '', url: '', on: true, shape: 'same' }], quality: '720p30', kbps: 0, remember: false, mic: 'default', live: true };
const KEY = 'rsmps.stream.settings';

type Store2 = Pick<Storage, 'getItem' | 'setItem'>;

/** Settings from storage. The key comes back only if it was stored with "remember". */
export function loadStreamSettings(store: Store2 | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): StreamSettings {
  try {
    const raw = JSON.parse(store?.getItem(KEY) ?? 'null');
    if (raw && typeof raw === 'object') {
      const o = raw as Partial<StreamSettings>;
      const remember = o.remember === true;
      return {
        destinations: loadDestinations(raw as Record<string, unknown>, remember),
        quality: STREAM_QUALITIES.some((q) => q.id === o.quality) ? (o.quality as string) : DEFAULT_STREAM_SETTINGS.quality,
        kbps: typeof o.kbps === 'number' && o.kbps >= 0 && o.kbps <= 51000 ? Math.round(o.kbps) : 0,
        remember,
        mic: typeof o.mic === 'string' && o.mic.length <= 500 ? o.mic : DEFAULT_STREAM_SETTINGS.mic,
        live: typeof o.live === 'boolean' ? o.live : DEFAULT_STREAM_SETTINGS.live,
      };
    }
  } catch {
    /* storage unavailable or damaged */
  }
  return { ...DEFAULT_STREAM_SETTINGS };
}

const SERVICES: readonly StreamService[] = ['twitch', 'youtube', 'tiktok', 'custom'];
const asService = (v: unknown): StreamService => (SERVICES.includes(v as StreamService) ? (v as StreamService) : 'twitch');

/** The list of places from stored settings. Settings from before the list (one service, key and address) become one place. */
function loadDestinations(o: Record<string, unknown>, remember: boolean): StreamDestination[] {
  const take = (v: unknown, i: number): StreamDestination => {
    const d = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    const service = asService(d.service);
    return {
      id: typeof d.id === 'string' && d.id ? d.id.slice(0, 40) : `d${i}`,
      service,
      key: remember && typeof d.key === 'string' ? d.key : '',
      url: typeof d.url === 'string' ? d.url.slice(0, 500) : '',
      on: d.on !== false,
      shape: needsAddress(service) ? (d.shape === 'same' || d.shape === 'vertical' ? d.shape : defaultShape(service)) : 'same',
    };
  };
  const list = Array.isArray(o.destinations) ? o.destinations.slice(0, MAX_DESTINATIONS).map(take) : [];
  return list.length ? list : [take({ service: o.service, key: o.key, url: o.url }, 0)];
}

/** Store the settings; the stream key only with "remember" (it is as good as a password to the channel). */
export function saveStreamSettings(s: StreamSettings, store: Store2 | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): void {
  try {
    store?.setItem(KEY, JSON.stringify({ ...s, destinations: s.destinations.map((d) => ({ ...d, key: s.remember ? d.key : '' })) }));
  } catch {
    /* private window */
  }
}

export const qualityOf = (id: string): StreamQuality => STREAM_QUALITIES.find((q) => q.id === id) ?? STREAM_QUALITIES[0];

/** MediaRecorder formats, best first: H.264 is the cheapest to make (often hardware), VP8 works everywhere. FFmpeg re-encodes either. */
export const RECORDER_TYPES = ['video/x-matroska;codecs=avc1,opus', 'video/webm;codecs=h264,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm'];
export function recorderType(isSupported: (type: string) => boolean): string | null {
  return RECORDER_TYPES.find((t) => isSupported(t)) ?? null;
}

/** 3725 -> "1:02:05", 65 -> "1:05". */
export function streamClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Where a picture of `sw` x `sh` sits inside `dw` x `dh`, whole and centred (black bars around it). */
export function fitInside(sw: number, sh: number, dw: number, dh: number): { x: number; y: number; w: number; h: number } {
  if (!(sw > 0) || !(sh > 0)) return { x: 0, y: 0, w: dw, h: dh };
  const k = Math.min(dw / sw, dh / sh);
  const w = Math.round(sw * k);
  const h = Math.round(sh * k);
  return { x: Math.round((dw - w) / 2), y: Math.round((dh - h) / 2), w, h };
}

export interface StreamUi {
  phase: 'idle' | 'starting' | 'live' | 'stopping';
  /** Seconds on air. */
  seconds: number;
  kbps: number;
  fps: number;
  /** FFmpeg's speed: below about 0.9 the computer cannot keep up. */
  speed: number;
  /** Pieces are piling up faster than they are sent. */
  behind: boolean;
  /** Why the last stream ended, when it was not stopped by the user. */
  error: string | null;
  /** The places being streamed to, with how each is doing. */
  destinations: { label: string; ok: boolean; error: string | null }[];
  /** Live mode is on: time keeps running, no looping. */
  liveMode: boolean;
}

const IDLE: StreamUi = { phase: 'idle', seconds: 0, kbps: 0, fps: 0, speed: 0, behind: false, error: null, destinations: [], liveMode: false };
const PIECE_MS = 250;
/** More than this waiting to be sent (a few seconds of recording) means the encoder or the connection is not keeping up. */
const BEHIND_BYTES = 24 * 1024 * 1024;
/**
 * Asked of the recorder at least, far above the stream's bitrate: FFmpeg encodes again, and the less this first pass loses the better. Measured
 * at 720p30 sent at 6000 kbit/s: VMAF 91.3 asking 15 Mbit, 94.8 asking 60, 96.2 with no first encode. The browser's encoder makes
 * about half of what is asked.
 */
export const RECORD_BPS = 60_000_000;

/** The hidden canvas of the stream's size that is recorded. */
export interface StreamStage {
  canvas: HTMLCanvasElement;
  /** Show this canvas (the player's). Call again when the player gets a new canvas. */
  attach(src: HTMLCanvasElement): void;
  /** Draw the current picture, fitted, with black around it. */
  draw(): void;
  dispose(): void;
}

/** The parts of the browser the controller uses, injectable for tests. */
export interface StreamEnv {
  findCanvas(): HTMLCanvasElement | null;
  createStage(width: number, height: number): StreamStage | null;
  capture(stage: HTMLCanvasElement, fps: number): MediaStream | null;
  recorder(stream: MediaStream, options: MediaRecorderOptions): MediaRecorder;
  isTypeSupported(type: string): boolean;
  mediaStream(tracks: MediaStreamTrack[]): MediaStream;
  every(ms: number, fn: () => void): () => void;
  /** The stream's own sound mix (one audio track that always exists). Null where the browser has no Web Audio. */
  createMix(): StreamMix | null;
}

/** Where the engine's sound and the microphone are mixed for the stream. Never connected to the speakers. */
export interface StreamMix {
  /** The mixed sound: one audio track. */
  readonly stream: MediaStream;
  /** Add a source to the mix. Returns false when it has no audio track. */
  add(source: MediaStream): boolean;
  close(): void;
}

/** What the controller needs from the player for Live mode. */
export interface StreamHost {
  getRunOn(): boolean;
  setRunOn(on: boolean): void;
  play(): void;
  /** The program feed: the Output drawn into a canvas of its own, so the stream never shows what the viewer previews. */
  setProgramFeed(on: boolean, who?: string, maxSide?: number): void;
  programCanvas(): HTMLCanvasElement | null;
}

export const browserStreamEnv: StreamEnv = {
  findCanvas: () => document.querySelector<HTMLCanvasElement>('canvas.rs-viewer__canvas'),
  createStage(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return null;
    // The picture is taken the way the Output window takes it: the player's canvas is captured into a <video>, which always
    // holds the latest frame (a WebGPU canvas itself is empty again once its frame has been shown, so copying it at any
    // moment gives black). Where the browser cannot capture the canvas, the canvas is copied directly as a fallback.
    let src: HTMLCanvasElement | null = null;
    let video: HTMLVideoElement | null = null;
    const drop = () => {
      const stream = video?.srcObject as MediaStream | null;
      stream?.getTracks().forEach((t) => t.stop());
      if (video) video.srcObject = null;
      video = null;
    };
    return {
      canvas,
      attach(next) {
        if (next === src) return;
        drop();
        src = next;
        try {
          const stream = (next as HTMLCanvasElement & { captureStream?: () => MediaStream }).captureStream?.();
          if (stream) {
            video = document.createElement('video');
            video.muted = true;
            video.playsInline = true;
            video.srcObject = stream;
            void video.play().catch(() => undefined);
          }
        } catch {
          video = null;
        }
      },
      draw() {
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, width, height);
        const fromVideo = video && video.videoWidth > 0 && video.videoHeight > 0;
        const pic: HTMLVideoElement | HTMLCanvasElement | null = fromVideo ? video : src;
        const pw = fromVideo ? video!.videoWidth : (src?.width ?? 0);
        const ph = fromVideo ? video!.videoHeight : (src?.height ?? 0);
        if (!pic || !(pw > 0) || !(ph > 0)) return;
        const r = fitInside(pw, ph, width, height);
        try {
          ctx.drawImage(pic, r.x, r.y, r.w, r.h);
        } catch {
          /* the player's canvas is being replaced: keep the black frame */
        }
      },
      dispose: drop,
    };
  },
  capture: (stage, fps) => (stage as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }).captureStream?.(fps) ?? null,
  recorder: (stream, options) => new MediaRecorder(stream, options),
  isTypeSupported: (type) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type),
  mediaStream: (tracks) => new MediaStream(tracks),
  every(ms, fn) {
    const t = window.setInterval(fn, ms);
    return () => window.clearInterval(t);
  },
  createMix() {
    const Ctx = typeof AudioContext !== 'undefined' ? AudioContext : undefined;
    if (!Ctx) return null;
    const ctx = new Ctx();
    void ctx.resume().catch(() => undefined);
    const dest = ctx.createMediaStreamDestination();
    return {
      stream: dest.stream,
      add(source) {
        if (source.getAudioTracks().length === 0) return false;
        ctx.createMediaStreamSource(source).connect(dest);
        return true;
      },
      close() {
        dest.stream.getTracks().forEach((t) => t.stop());
        void ctx.close().catch(() => undefined);
      },
    };
  },
};

export class StreamController {
  readonly store: Store<StreamUi> = createStore<StreamUi>({ ...IDLE });
  private id = '';
  private rec: MediaRecorder | null = null;
  private videoTracks: MediaStreamTrack[] = [];
  private queue: Blob[] = [];
  private queued = 0;
  private pumping: Promise<void> | null = null;
  private stops: (() => void)[] = [];
  private mix: StreamMix | null = null;
  /** Live mode: the run-on state to put back, or null when Live mode is not on. */
  private runOnBefore: boolean | null = null;

  constructor(
    private api: StreamApi,
    private toast: (message: string, kind: 'info' | 'error' | 'ok') => void,
    private env: StreamEnv = browserStreamEnv,
    private host: StreamHost | null = null,
  ) {}

  get supported(): boolean {
    return this.api.supported;
  }
  get live(): boolean {
    return this.store.get().phase !== 'idle';
  }

  /** Start streaming. Resolves true when on air; false (with `error` set and a toast) when it could not start. */
  async start(settings: StreamSettings): Promise<boolean> {
    if (this.live) return false;
    const q = qualityOf(settings.quality);
    const on = settings.destinations.filter((d) => d.on);
    if (!on.length) return false;
    const fail = (message: string): false => {
      this.cleanup();
      this.store.set(() => ({ ...IDLE, error: message }));
      this.toast(message, 'error');
      return false;
    };
    this.store.set(() => ({ ...IDLE, phase: 'starting' }));
    const type = recorderType((t) => this.env.isTypeSupported(t));
    this.host?.setProgramFeed(true, 'stream', Math.max(q.width, q.height));
    const source = (): HTMLCanvasElement | null => this.host?.programCanvas() ?? this.env.findCanvas();
    const canvas = source();
    if (!type) return fail('This version of the app cannot record its output for streaming.');
    if (!canvas) return fail('There is no picture to stream yet: open a project with an Output first.');
    const stage = this.env.createStage(q.width, q.height);
    const video = stage && this.env.capture(stage.canvas, q.fps);
    if (!stage || !video) return fail('The picture could not be captured for streaming.');
    stage.attach(canvas);
    stage.draw();
    this.stops.push(
      this.env.every(1000 / q.fps, () => {
        stage.attach(source() ?? canvas);
        stage.draw();
      }),
      () => stage.dispose(),
    );
    this.videoTracks = video.getVideoTracks();
    // The stream's own mix: the engine's program sound (everything wired to Audio Output, microphones included), now or whenever it starts, so there is always a sound track.
    const mix = this.env.createMix();
    this.mix = mix;
    let engineIn: MediaStream | null = null;
    const connectEngine = (): void => {
      if (!mix || engineIn) return;
      const src = this.api.audioStream();
      if (src && mix.add(src)) engineIn = src;
    };
    connectEngine();
    const audioTracks = mix ? mix.stream.getAudioTracks() : (this.api.audioStream()?.getAudioTracks() ?? []);
    try {
      const started = await this.api.start({ destinations: on.map((d) => ({ service: d.service, key: d.key.trim(), url: d.url.trim(), shape: d.shape })), width: q.width, height: q.height, fps: q.fps, videoKbps: settings.kbps > 0 ? settings.kbps : q.kbps, hasAudio: audioTracks.length > 0 });
      this.id = started.id;
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
    try {
      const media = this.env.mediaStream([...this.videoTracks, ...audioTracks]);
      const record = (videoBitsPerSecond: number, retry: number | null): void => {
        const rec = this.env.recorder(media, { mimeType: type, videoBitsPerSecond, audioBitsPerSecond: 256_000 });
        let delivered = false;
        rec.ondataavailable = (e) => {
          if (this.rec !== rec || !e.data || e.data.size === 0) return;
          delivered = true;
          this.queue.push(e.data);
          this.queued += e.data.size;
          this.pump();
        };
        const broke = 'The recording of the output stopped unexpectedly.';
        rec.onerror = () => {
          if (this.rec !== rec) return;
          // nothing was recorded yet: a graphics card may refuse the high rate, so try once more with a modest one
          if (delivered || retry === null || this.store.get().phase !== 'live') return void this.end(broke);
          try {
            record(retry, null);
          } catch {
            void this.end(broke);
          }
        };
        rec.start(PIECE_MS);
        this.rec = rec;
      };
      const modest = Math.max(8_000_000, (settings.kbps || q.kbps) * 2500);
      record(Math.max(RECORD_BPS, modest), modest);
    } catch (err) {
      void this.api.stop(this.id).catch(() => undefined);
      return fail(`The output could not be recorded for streaming (${err instanceof Error ? err.message : String(err)}).`);
    }
    this.stops.push(
      this.env.every(1000, () => {
        connectEngine(); // sound turned on after going live still reaches the stream
        void this.poll();
      }),
    );
    if (settings.live && this.host) {
      this.runOnBefore = this.host.getRunOn();
      this.host.setRunOn(true);
      this.host.play();
    }
    this.store.set((s) => ({ ...s, phase: 'live', destinations: on.map((d) => ({ label: SERVICE_LABELS[d.service], ok: true, error: null })), liveMode: this.runOnBefore !== null }));
    if (!engineIn) this.toast('Live, but no sound is coming in yet. Wire a Microphone or a sound to your Audio Output: it joins the stream as soon as it is there.', 'info');
    return true;
  }

  /** Stop by the user: send what is recorded, then end the stream. */
  async stop(): Promise<void> {
    if (!this.live || this.store.get().phase === 'stopping') return;
    await this.end(null);
  }

  private pump(): void {
    if (this.pumping) return;
    this.pumping = (async () => {
      while (this.queue.length) {
        const piece = this.queue.shift()!;
        try {
          await this.api.chunk(this.id, await piece.arrayBuffer());
        } catch (err) {
          this.queue.length = 0;
          this.queued = 0;
          void this.end(err instanceof Error ? err.message : String(err));
          return;
        }
        this.queued -= piece.size;
        const behind = this.queued > BEHIND_BYTES;
        if (behind !== this.store.get().behind) this.store.set((s) => ({ ...s, behind }));
      }
    })().finally(() => {
      this.pumping = null;
    });
  }

  private async poll(): Promise<void> {
    if (this.store.get().phase !== 'live') return;
    try {
      const info = await this.api.info();
      const cur = info.current && info.current.id === this.id ? info.current : null;
      if (cur) this.store.set((s) => (s.phase === 'live' ? { ...s, destinations: cur.destinations, seconds: Math.max(cur.seconds, cur.wallSeconds), kbps: cur.kbps, fps: cur.fps, speed: cur.speed } : s));
      else if (this.store.get().phase === 'live') await this.end(info.last && info.last.id === this.id && info.last.error ? info.last.error : 'The stream ended.');
    } catch {
      /* a missed status is not the end of the stream */
    }
  }

  /** `error` null = stopped on purpose. */
  private async end(error: string | null): Promise<void> {
    if (this.store.get().phase === 'idle' || this.store.get().phase === 'stopping') return;
    this.store.set((s) => ({ ...s, phase: 'stopping' }));
    const rec = this.rec;
    if (rec && rec.state !== 'inactive') {
      const flushed = new Promise<void>((resolve) => {
        rec.onstop = () => resolve();
        window.setTimeout(resolve, 1500);
      });
      try {
        rec.stop();
      } catch {
        /* already stopped */
      }
      if (!error) await flushed;
    }
    if (!error && this.pumping) await Promise.race([this.pumping, new Promise((r) => window.setTimeout(r, 3000))]);
    let reason = error;
    try {
      const info = await this.api.stop(this.id);
      if (!reason && info.last?.id === this.id && info.last.error) reason = info.last.error;
    } catch {
      /* the main process is gone or already stopped */
    }
    this.cleanup();
    this.store.set(() => ({ ...IDLE, error: reason }));
    if (reason) this.toast(`The stream stopped: ${reason}`, 'error');
    else this.toast('The stream has ended.', 'ok');
  }

  private cleanup(): void {
    for (const off of this.stops.splice(0)) off();
    for (const t of this.videoTracks.splice(0)) t.stop(); // the picture capture only: the sound stream belongs to the audio engine
    this.mix?.close();
    this.mix = null;
    if (this.runOnBefore !== null) this.host?.setRunOn(this.runOnBefore);
    this.runOnBefore = null;
    this.host?.setProgramFeed(false, 'stream');
    this.rec = null;
    this.queue.length = 0;
    this.queued = 0;
    this.id = '';
  }
}
