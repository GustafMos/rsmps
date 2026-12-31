/**
 * MediaLibrary: imports, persists and decodes the user's media. Implements the engine `Host`.
 *
 * GPU memory model: every texture handed to the engine comes from `gpu.acquire()` and is retained by
 * the library while it sits in the frame store. The engine retains it again while one of its cached
 * node results references it. Eviction only drops the library's reference, so a texture is recycled
 * only when nobody uses it any more (no destroy-while-cached bugs, no engine.clear() on eviction).
 */
import { loadFontFamily } from './font-face';
import {
  ALL_FORMATS,
  AudioBufferSink,
  BlobSource,
  Input,
  VideoSampleSink,
  type InputVideoTrack,
  type VideoSample,
} from 'mediabunny';
import type { PcmAudio } from '../engine/audio/api';
import type { Gpu } from '../engine/gpu/gpu';
import type { AssetInfo, LiveSource, TextSpec } from '../engine/types';
import type { OutlinePathData } from '../engine/audio/types';
import { LiveSources, type LiveRequest } from './live';
import { ArCameraFeed, type ArCameraState } from './world-ar/camera-feed';
import { ArDepthFeed, type ArDepthState } from './world-ar/depth-feed';
import type { AssetProblem, FastCopyFormat, LibraryAsset, MediaLibrary } from './api';
import { mixToStereo } from './audio-util';
import { hapName, hapToRgba } from './hap';
import { HapPresenter, HapReader, type HapFramePlace } from './hap-video';
import { pcmLayoutOf, readIsoPcm } from './iso-pcm';
import { encodeWav } from './wav';
import { idbAll, idbDelete, idbGet, idbPut } from './db';
import { MediaSaving, tabStorage } from './media-saving';
import type { PathRouter } from './picture-tap';
import type { SignalRouter } from './signals';
import { uploadExternal } from './upload';
import { DECODER_BUSY_MS, decodersToClose } from './decoder-budget';
import { ElementPool, ElementVideo, aheadStep, codecLabel, snapTime, unsupportedHint, unsupportedMessage } from './video-element';
import { TimedFrameStore } from './lru';
import { noteDecoded, perf } from './perf';
import { cssFont, wrapLines } from './text';
import { errorMessage, uniqueId } from './util';

interface Frame {
  texture: GPUTexture;
  width: number;
  height: number;
}

interface AssetRecord {
  id: string;
  added: number;
  info: AssetInfo;
  /** The file, or the first frame for image sequences. */
  blob: Blob;
  /** Image sequences: one still per frame. */
  frames?: Blob[];
}

type Kind = AssetInfo['kind'];

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'ico'];
const VIDEO_EXT = ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'ogv', 'ts', 'mts', 'm2ts'];
const AUDIO_EXT = ['mp3', 'wav', 'ogg', 'oga', 'flac', 'm4a', 'aac', 'opus', 'weba'];
const MIDI_EXT = ['mid', 'midi', 'kar'];

function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i + 1).toLowerCase() : '';
}

const MODEL_EXT = ['glb', 'gltf', 'obj', 'vrm']; // .vrm is a .glb with a humanoid list
const LUT_EXT = ['cube'];
const SPLAT_EXT = ['ply', 'splat'];
const SUBTITLE_EXT = ['srt', 'vtt'];
const FONT_FILE_EXT = ['woff2', 'woff', 'ttf', 'otf']; // only the Page node takes them

/** First bytes of a file say whether it really is a 3D model of the kind its name claims. */
export function sniffModel(ext: string, head: Uint8Array): { ok: boolean; reason?: string } {
  const text = () => new TextDecoder().decode(head.subarray(0, 64)).trimStart();
  if (ext === 'glb' || ext === 'vrm') return head.length >= 12 && head[0] === 0x67 && head[1] === 0x6c && head[2] === 0x54 && head[3] === 0x46 ? { ok: true } : { ok: false, reason: 'This .glb file does not start with the "glTF" marker: it is damaged or not a GLB.' };
  if (ext === 'gltf') return text().startsWith('{') ? { ok: true } : { ok: false, reason: 'This .gltf file is not JSON.' };
  return head.length > 0 ? { ok: true } : { ok: false, reason: 'This model file is empty.' };
}

/** A GLB renamed to something else is still recognised by its first four bytes. */
export function isGlbMagic(head: Uint8Array): boolean {
  return head.length >= 4 && head[0] === 0x67 && head[1] === 0x6c && head[2] === 0x54 && head[3] === 0x46;
}

export function detectKind(file: { name: string; type: string }): Kind | null {
  const ext = extOf(file.name);
  const type = file.type.toLowerCase();
  if (LUT_EXT.includes(ext)) return 'lut';
  if (SPLAT_EXT.includes(ext)) return 'splat';
  if (SUBTITLE_EXT.includes(ext)) return 'subtitles';
  if (FONT_FILE_EXT.includes(ext)) return 'font';
  if (MODEL_EXT.includes(ext) || type === 'model/gltf-binary' || type === 'model/gltf+json' || type === 'model/obj') return 'model';
  if (MIDI_EXT.includes(ext) || type === 'audio/midi' || type === 'audio/x-midi' || type === 'audio/mid') return 'midi';
  if (type.startsWith('image/') || IMAGE_EXT.includes(ext)) return 'image';
  if (type.startsWith('video/') || VIDEO_EXT.includes(ext)) return 'video';
  if (type.startsWith('audio/') || AUDIO_EXT.includes(ext)) return 'audio';
  return null;
}

/** Long side (texels) a request resolves to, bucketed so near-identical proxies share cache entries. */
export function sizeBucket(width: number, height: number, maxSide: number, deviceMax: number): { bucket: number; width: number; height: number } {
  const longSide = Math.max(width, height);
  const wanted = Math.min(maxSide > 0 ? maxSide : longSide, deviceMax);
  if (wanted >= longSide) return { bucket: 0, width, height };
  const bucket = Math.max(8, Math.ceil(wanted / 8) * 8);
  const scale = Math.min(1, bucket / longSide);
  return { bucket, width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const FRAME_BUDGET_BYTES = 512 * 1024 * 1024;
/** Forward distance (s) over which the decoder keeps decoding instead of re-seeking. */
const SEEK_AHEAD_SECONDS = 1;
const THUMB_SIDE = 160;
/** Files looked at side by side while importing: enough that a small file does not wait for a big one, few enough for memory. */
const PROBES_AT_ONCE = 4;
/** Placeholder thumbnail of a 3D model: a plain cube outline. */
const MODEL_ICON = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#1e293b"/><g fill="none" stroke="#94a3b8" stroke-width="2.5" stroke-linejoin="round"><path d="M32 10 52 21v22L32 54 12 43V21z"/><path d="M12 21 32 32 52 21M32 32v22"/></g></svg>',
)}`;
/** Raw file bytes kept in memory for `assetBytes` (models and the like); older ones are read again when needed. */
const BYTES_CACHE_MAX = 192 * 1024 * 1024;
/** Decoded sound kept in memory (bytes); older tracks are decoded again when needed. */
const AUDIO_CACHE_BYTES = 256 * 1024 * 1024;
/** Longest sound track decoded (seconds): longer ones are cut with a warning, so one huge file cannot exhaust memory. */
const MAX_AUDIO_SECONDS = 20 * 60;

/** Dev-only switch: serve every video through an HTMLVideoElement (localStorage.rsmpsForceVideoElement = '1' or ?forceVideoElement). Read once. */
function forceVideoElement(): boolean {
  try {
    return !!import.meta.env?.DEV && (localStorage.getItem('rsmpsForceVideoElement') === '1' || /[?&]forceVideoElement\b/.test(location.search));
  } catch {
    return false;
  }
}

/** A reader that was asked for nothing this long (ms) is free to prepare the next clip on. */
const READER_IDLE_MS = 1000;
/** A reader made ready for a cut stands there this much longer (ms): the player asks up to 2 s ahead (`PREPARE_AHEAD`). */
const READER_HOLD_MS = 2000;
/** At most this many second readers are kept, and one unused this long (ms) is closed. */
const MAX_SPARES = 2;
const SPARE_KEEP_MS = 10_000;

/** True when a reader last asked for `asked` can go on to `t` without seeking. */
const continues = (asked: number | null, t: number): boolean => asked !== null && t >= asked - 1e-3 && t - asked <= SEEK_AHEAD_SECONDS;

/**
 * Of an asset's one or two readers (the main one first), the one that can go on to `t` without a seek: the nearest behind `t`, else the
 * main one. `asked` = what each was last asked for.
 */
export function pickReader(asked: readonly (number | null)[], t: number): number {
  let best = 0;
  let from = -Infinity;
  asked.forEach((a, i) => {
    if (continues(a, t) && a! > from) {
      best = i;
      from = a!;
    }
  });
  return best;
}

/* ---------------------------------------------------------------------------------------------- */
/* Video reader: one decoder cursor per asset                                                      */
/* ---------------------------------------------------------------------------------------------- */

class VideoReader {
  private input: Input;
  private track!: InputVideoTrack;
  private sink!: VideoSampleSink;
  private ready: Promise<void> | null = null;
  private iter: AsyncGenerator<VideoSample, void, unknown> | null = null;
  /** The latest sample at or before the last requested time. Owned by the reader. */
  cur: VideoSample | null = null;
  /** Start time of the sample after `cur` (Infinity once the stream ended). */
  nextStart = Infinity;
  private nextP: Promise<IteratorResult<VideoSample, void>> | null = null;
  private exhausted = false;
  private chain: Promise<unknown> = Promise.resolve();
  private scratch: OffscreenCanvas | null = null;
  /** Clip time last asked of this reader and when (see `pickReader`, `prepareFrame`). Set as the request is queued. */
  asked: number | null = null;
  askedAt = -Infinity;
  /** Frames delivered so far: a decode failure before the first one means "use the browser's player instead". */
  served = 0;

  constructor(
    private blob: Blob,
    private fps: number,
  ) {
    this.input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
  }

  private init(): Promise<void> {
    this.ready ??= (async () => {
      const track = await this.input.getPrimaryVideoTrack();
      if (!track) throw new Error('No video track.');
      if (!(await track.canDecode().catch(() => true))) {
        throw new Error('This browser cannot decode this video. Try re-encoding it to H.264 or VP9.');
      }
      this.track = track;
      this.sink = new VideoSampleSink(track);
    })();
    return this.ready;
  }

  /** Is a decoder standing open for this reader? */
  get open(): boolean {
    return !!this.iter;
  }

  /** Close the decoder once the work in hand is done; the next request seeks again. */
  release(): Promise<void> {
    return this.run(async () => this.dropCursor());
  }

  /** Serialise cursor work: one request at a time per asset. */
  run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn, fn);
    this.chain = next.catch(() => undefined);
    return next;
  }

  /** The decoded sample covering `t`, plus the time range it is valid for. Must run inside `run`. */
  async sampleAt(t: number): Promise<{ sample: VideoSample; start: number; end: number; seeked: boolean } | null> {
    await this.init();
    const cursorOk = this.iter && this.cur && t >= this.cur.timestamp && t - this.cur.timestamp <= SEEK_AHEAD_SECONDS;
    if (!cursorOk) this.seek(t);
    const iter = this.iter!;
    for (;;) {
      if (!this.nextP && !this.exhausted) this.nextP = iter.next();
      if (!this.nextP) break;
      let r: IteratorResult<VideoSample, void>;
      try {
        r = await this.nextP;
      } catch (err) {
        this.dropCursor(); // a failed decoder cannot continue: the next request re-seeks
        throw err;
      }
      if (r.done) {
        this.nextP = null;
        this.exhausted = true;
        this.nextStart = Infinity;
        break;
      }
      if (r.value.timestamp <= t + 1e-6 || !this.cur) {
        this.cur?.close();
        this.cur = r.value;
        this.nextP = null;
        continue;
      }
      this.nextStart = r.value.timestamp; // peeked; stays in nextP for the next call
      break;
    }
    if (!this.cur) {
      // Past the end of the stream, or before it begins: ask for the single nearest frame.
      const s = await this.sink.getSample(Math.max(0, t));
      if (!s) return null;
      this.cur = s;
      this.nextStart = Infinity;
    }
    this.served++;
    const cur = this.cur;
    // Keep the pipeline busy: ask for the following frame while the caller uploads this one.
    if (!this.nextP && !this.exhausted) {
      this.nextP = iter.next();
      this.nextP.catch(() => undefined);
    }
    const nominal = cur.duration > 0 ? cur.duration : 1 / this.fps;
    const end = this.exhausted ? Infinity : Math.max(this.nextStart, cur.timestamp + nominal * 0.5);
    return { sample: cur, start: cur.timestamp, end, seeked: !cursorOk };
  }

  private seek(t: number): void {
    this.dropCursor();
    this.exhausted = false;
    this.nextStart = Infinity;
    this.iter = this.sink.samples(Math.max(0, t));
  }

  private dropCursor(): void {
    const iter = this.iter;
    const pending = this.nextP;
    this.iter = null;
    this.nextP = null;
    this.cur?.close();
    this.cur = null;
    pending?.then((r) => (r.done ? undefined : r.value.close())).catch(() => undefined);
    void iter?.return(undefined).catch(() => undefined);
  }

  /** Upload a sample into a pooled texture of the requested size. */
  async upload(sample: VideoSample, width: number, height: number, texture: GPUTexture, device: GPUDevice): Promise<void> {
    const dw = sample.displayWidth;
    const dh = sample.displayHeight;
    const plain = sample.rotation === 0 && !sample.flip;
    if (plain) {
      const vf = sample.toVideoFrame();
      try {
        if (vf.displayWidth === dw && vf.displayHeight === dh) {
          await uploadExternal(device, vf, texture, width, height, { width: dw, height: dh });
          return;
        }
      } finally {
        vf.close();
      }
    }
    // Rotated, flipped or non-square pixels: let mediabunny draw it with the metadata applied.
    const canvas = (this.scratch ??= new OffscreenCanvas(width, height));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, width, height);
    sample.draw(ctx, 0, 0, width, height);
    await uploadExternal(device, canvas, texture, width, height);
  }

  async thumbnail(t: number, side: number): Promise<Blob | null> {
    await this.init();
    const s = await this.sink.getSample(Math.max(0, t));
    if (!s) return null;
    try {
      const scale = Math.min(1, side / Math.max(s.displayWidth, s.displayHeight));
      const w = Math.max(1, Math.round(s.displayWidth * scale));
      const h = Math.max(1, Math.round(s.displayHeight * scale));
      const canvas = new OffscreenCanvas(w, h);
      s.draw(canvas.getContext('2d')!, 0, 0, w, h);
      return await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 });
    } finally {
      s.close();
    }
  }

  dispose(): void {
    this.dropCursor();
    try {
      this.input.dispose();
    } catch {
      /* already disposed */
    }
  }
}

/* ---------------------------------------------------------------------------------------------- */
/* Library                                                                                         */
/* ---------------------------------------------------------------------------------------------- */

/** False once the browser has refused a VideoFrame as a texture source (then frames go through ImageBitmap). */

export class Library implements MediaLibrary {
  private infos = new Map<string, AssetInfo>();
  private blobs = new Map<string, Blob>();
  /** Image-sequence assets: the stills, in frame order. */
  private sequences = new Map<string, Blob[]>();
  private listeners = new Set<() => void>();
  private frames: TimedFrameStore<Frame>;
  private readers = new Map<string, VideoReader>();
  /** A second reader for a file that is on screen at one time while another time of it is wanted (see `prepareFrame`). */
  private spares = new Map<string, VideoReader>();
  private spareSweeper: ReturnType<typeof setInterval> | null = null;
  /** Videos served through an HTMLVideoElement because WebCodecs cannot decode them. */
  private elementAssets = new Set<string>();
  private pools = new Map<string, ElementPool>();
  private problems = new Map<string, AssetProblem>();
  /** HAP clips: served from their compressed textures, never through a video decoder (see hap-video.ts). */
  private hapReaders = new Map<string, HapReader>();
  /** Clips found to be HAP only when the video decoder refused them (imported before the app could read HAP). */
  private hapFound = new Set<string>();
  private hapPresenter: HapPresenter | null = null;
  /** Writes to storage that are not finished yet (see media-saving.ts). */
  readonly saving = new MediaSaving(tabStorage());
  /** Set by the UI: a file could not be written to storage. */
  onNotSaved: ((name: string, err: unknown) => void) | null = null;
  /** The last `added` stamp given out: stored order is file order, also within one millisecond. */
  private lastAdded = 0;
  private forceElement = forceVideoElement();
  private poolSweeper: ReturnType<typeof setInterval> | null = null;
  /** True while an export runs: video frames must be frame-exact (seek path only, never real-time playback). */
  exact = false;
  private frameBudget = FRAME_BUDGET_BYTES;
  private pending = new Map<string, Promise<Frame | null>>();
  private audio = new Map<string, Promise<PcmAudio | null>>();
  private audioBytes = new Map<string, number>();
  private thumbs = new Map<string, Promise<string | null>>();
  private textCanvas: OffscreenCanvas | null = null;
  readonly live: LiveSources;
  /** The AR view's camera picture, filled by the AR loop while a session is open. */
  readonly arCamera: ArCameraFeed;
  readonly arDepth: ArDepthFeed;
  /** Bumps on every change to the asset list; the player folds it into its frame-cache key. */
  version = 0;
  /** Set by createIo: called when decoded content for an existing id may have changed. */
  onInvalidate: (() => void) | null = null;
  /** Source of `Host.signal` (live audio or offline export tracks). Set by createIo. */
  signals: SignalRouter | null = null;
  /** Destination of `Host.publishPath` (the picture to sound drawings). Set by createIo. */
  paths: PathRouter | null = null;
  /** Destination of `Host.publishCatch` (live catches of Freeze into Points). Set by createIo. */
  catches: import('./freeze-catches').FreezeCatchesApi | null = null;

  constructor(private gpu: Gpu) {
    this.live = new LiveSources(gpu);
    this.arCamera = new ArCameraFeed(gpu);
    this.arDepth = new ArDepthFeed(gpu);
    this.frames = new TimedFrameStore<Frame>(this.frameBudget, (f) => this.gpu.release(f.texture));
  }

  /* --------------------------------- listing -------------------------------- */

  list(opts?: { includeHidden?: boolean }): AssetInfo[] {
    const all = [...this.infos.values()];
    return opts?.includeHidden ? all : all.filter((a) => !(a as LibraryAsset).hidden);
  }

  signal(nodeId: string, name: string, seconds: number): number {
    return this.signals?.signal(nodeId, name, seconds) ?? 0;
  }

  signalMoments(): ((seconds: number) => string) | null {
    return this.signals?.signalMoments() ?? null;
  }

  publishPath(nodeId: string, path: OutlinePathData, seconds: number): void {
    this.paths?.publish(nodeId, path, seconds);
  }

  async publishCatch(nodePath: string, c: { tick: number; at: number; bytes: Uint8Array; count: number }): Promise<string | null> {
    return this.catches ? this.catches.publish(nodePath, c) : null;
  }

  catchPending(nodePath: string, tick: number): boolean {
    return this.catches?.isPending(nodePath, tick) ?? false;
  }

  assetInfo(assetId: string): AssetInfo | null {
    return this.infos.get(assetId) ?? null;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.version++;
    for (const l of [...this.listeners]) {
      try {
        l();
      } catch (err) {
        console.error(err);
      }
    }
  }

  /* ------------------------------- import/restore --------------------------- */

  async fastCopy(assetId: string, opts: { maxSide: number; format?: FastCopyFormat; onProgress?: (fraction: number) => void; onNote?: (text: string) => void; signal?: AbortSignal }): Promise<AssetInfo> {
    const info = this.infos.get(assetId);
    const blob = this.blobs.get(assetId);
    if (!info || !blob || info.kind !== 'video') throw new Error('Only a video clip can be converted.');
    let file: File;
    if (opts.format && opts.format !== 'h264') {
      // HAP is written by the desktop app's FFmpeg (the browser has no encoder for it)
      const { makeHapCopy } = await import('./hap-copy');
      file = await makeHapCopy(blob, info.name, info, { ...opts, format: opts.format });
    } else {
      const { makeFastCopy } = await import('./fast-copy');
      await this.freeDecoders();
      file = await makeFastCopy(blob, info.name, info, opts);
    }
    const [made] = await this.add([file]);
    if (!made) throw new Error('The fast copy could not be added to Media.');
    return made;
  }

  private stamp(): number {
    return (this.lastAdded = Math.max(Date.now(), this.lastAdded + 1));
  }

  /** The one way an asset is written to storage: guarded until the write is over, and a failure is reported. Never rejects. */
  private persist(record: AssetRecord, name: string, opts: { begun?: boolean; hidden?: boolean } = {}): Promise<void> {
    if (!opts.begun) this.saving.begin([{ id: record.id, name, silent: opts.hidden }]);
    return idbPut('assets', record.id, record)
      .catch((err) => {
        console.warn(`"${name}" could not be saved for the next session: ${errorMessage(err)}`);
        this.onNotSaved?.(name, err);
      })
      .finally(() => this.saving.done(record.id));
  }

  async add(files: File[]): Promise<AssetInfo[]> {
    const ids = files.map(() => uniqueId('a'));
    const stamps = files.map(() => this.stamp());
    // written down before the first await: a reload from here on is named on the next start
    this.saving.begin(files.map((f, i) => ({ id: ids[i], name: f.name })));
    const infos: (AssetInfo | undefined)[] = [];
    const errors: (string | undefined)[] = [];
    let next = 0;
    const work = async () => {
      while (next < files.length) {
        const i = next++;
        const file = files[i];
        try {
          const info = await this.probe(file, ids[i]);
          infos[i] = info;
          void this.persist({ id: info.id, added: stamps[i], info, blob: file }, file.name, { begun: true });
        } catch (err) {
          this.saving.done(ids[i]);
          errors[i] = `${file.name}: ${errorMessage(err)}`;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(PROBES_AT_ONCE, files.length) }, work));
    const added: AssetInfo[] = [];
    infos.forEach((info, i) => {
      if (!info) return;
      this.infos.set(info.id, info);
      this.blobs.set(info.id, files[i]);
      added.push(info);
    });
    const failures = errors.filter(Boolean);
    if (added.length) this.notify();
    if (failures.length) {
      if (!added.length) throw new Error(failures.join('\n'));
      console.warn('Some files could not be imported:\n' + failures.join('\n'));
    }
    return added;
  }

  async addSequence(name: string, frames: Blob[] | ImageBitmap[], fps: number): Promise<AssetInfo> {
    if (frames.length === 0) throw new Error('An image sequence needs at least one frame.');
    const rate = Number.isFinite(fps) && fps > 0 ? fps : 12;
    const id = uniqueId('a');
    // listed before the stills are encoded: a reload during that is a loss too
    this.saving.begin([{ id, name }]);
    try {
      return await this.makeSequence(id, name, frames, rate);
    } catch (err) {
      this.saving.done(id);
      throw err;
    }
  }

  private async makeSequence(id: string, name: string, frames: Blob[] | ImageBitmap[], rate: number): Promise<AssetInfo> {
    const blobs: Blob[] = [];
    for (const f of frames as (Blob | ImageBitmap)[]) {
      if (f instanceof Blob) blobs.push(f);
      else {
        const canvas = new OffscreenCanvas(f.width, f.height);
        canvas.getContext('2d')!.drawImage(f, 0, 0);
        blobs.push(await canvas.convertToBlob({ type: 'image/png' }));
      }
    }
    let width = 0;
    let height = 0;
    try {
      const probe = await createImageBitmap(blobs[0]);
      width = probe.width;
      height = probe.height;
      probe.close();
    } catch {
      throw new Error('The first frame of the sequence could not be decoded.');
    }
    const info: AssetInfo = { id, name, kind: 'video', width, height, duration: blobs.length / rate, fps: rate, hasAudio: false };
    this.infos.set(info.id, info);
    this.sequences.set(info.id, blobs);
    this.blobs.set(info.id, blobs[0]);
    void this.persist({ id: info.id, added: this.stamp(), info, blob: blobs[0], frames: blobs }, name, { begun: true });
    this.notify();
    return info;
  }

  async attachSequence(owner: string, name: string, frames: Blob[], fps: number, meta?: Record<string, unknown>): Promise<AssetInfo> {
    if (frames.length === 0) throw new Error('An image sequence needs at least one frame.');
    const rate = Number.isFinite(fps) && fps > 0 ? fps : 12;
    const probe = await createImageBitmap(frames[0]).catch(() => null);
    if (!probe) throw new Error('The first frame of the sequence could not be decoded.');
    const { width, height } = probe;
    probe.close();
    // one hidden working sequence per owner AND paper layer (meta.layer, default 0)
    const wantLayer = typeof meta?.layer === 'number' ? meta.layer : 0;
    const existing = [...this.infos.values()].find((a) => (a as LibraryAsset).owner === owner && a.kind === 'video' && (((a as { layer?: number }).layer ?? 0) === wantLayer));
    const id = existing?.id ?? uniqueId('a');
    const info: LibraryAsset = { id, name, kind: 'video', width, height, duration: frames.length / rate, fps: rate, hasAudio: false, owner, hidden: true, ...(meta ?? {}) };
    if (existing) {
      // Same id, new frames: drop everything decoded for the old ones so the engine and player re-render.
      this.frames.dropGroups(`${id}|`);
      this.dropReaders(id);
    }
    this.infos.set(id, info);
    this.sequences.set(id, frames);
    this.blobs.set(id, frames[0]);
    void this.persist({ id, added: this.stamp(), info, blob: frames[0], frames }, name, { hidden: true });
    // A NEW sequence cannot be in any cached result yet: only replacing frames under the same id must flush the engine (a finished
    // process then invalidates its own node and downstream through its cache key, not the whole cache).
    if (existing) this.onInvalidate?.();
    this.notify(); // bumps `version`: the player's frame cache key changes
    return info;
  }

  async addRecording(name: string, pcm: PcmAudio): Promise<AssetInfo> {
    const frames = pcm.channels[0]?.length ?? 0;
    if (frames === 0) throw new Error('The recording is empty.');
    const channels = pcm.channels.slice(0, 2).map((c) => c.slice());
    const blob = new Blob([encodeWav({ sampleRate: pcm.sampleRate, channels }, 32) as BlobPart], { type: 'audio/wav' });
    const info: AssetInfo = { id: uniqueId('a'), name, kind: 'audio', width: 0, height: 0, duration: frames / pcm.sampleRate, fps: 0, hasAudio: true };
    this.infos.set(info.id, info);
    this.blobs.set(info.id, blob);
    // Serve it to the audio engine right away, without decoding the WAV again.
    this.audio.set(info.id, Promise.resolve({ sampleRate: pcm.sampleRate, channels }));
    this.audioBytes.set(info.id, channels.reduce((s, c) => s + c.byteLength, 0));
    void this.persist({ id: info.id, added: this.stamp(), info, blob }, name);
    this.notify();
    return info;
  }

  async addTexture(name: string, blob: Blob): Promise<AssetInfo> {
    const file = new File([blob], `${name.replace(/[\/:*?"<>|]+/g, '_') || 'texture'}.png`, { type: blob.type || 'image/png' });
    const [info] = await this.add([file]);
    if (!info) throw new Error('The texture could not be saved.');
    const tagged = { ...info, name, shelf: 'textures' } as AssetInfo & { shelf: string };
    this.infos.set(info.id, tagged);
    await this.persist({ id: info.id, added: this.stamp(), info: tagged, blob: file }, name);
    this.notify();
    return tagged;
  }

  textures(): AssetInfo[] {
    return [...this.infos.values()].filter((a) => (a as { shelf?: string }).shelf === 'textures' && !(a as LibraryAsset).hidden);
  }

  async rename(assetId: string, name: string): Promise<void> {
    const info = this.infos.get(assetId);
    const clean = name.trim();
    if (!info || !clean || clean === info.name) return;
    const next = { ...info, name: clean };
    this.infos.set(assetId, next);
    this.saving.begin([{ id: assetId, name: clean, silent: true }]);
    try {
      const rec = await idbGet<AssetRecord>('assets', assetId);
      if (rec) await idbPut('assets', assetId, { ...rec, info: next });
    } catch (err) {
      console.warn(`The new name of "${clean}" could not be saved for the next session: ${errorMessage(err)}`);
    } finally {
      this.saving.done(assetId);
    }
    this.notify();
  }

  assetMeta(assetId: string): { sequence: boolean; bytes: number; shelf?: string } {
    const frames = this.sequences.get(assetId);
    const bytes = frames ? frames.reduce((s, b) => s + b.size, 0) : (this.blobs.get(assetId)?.size ?? 0);
    const shelf = (this.infos.get(assetId) as { shelf?: string } | undefined)?.shelf;
    return { sequence: !!frames, bytes, ...(shelf ? { shelf } : {}) };
  }

  /**
   * Store opaque bytes (a process result: JSON, a typed array) as a hidden asset of `owner`. One asset per (owner, slot): a second call
   * REPLACES it under the same id. Read it back with `assetBytes`. Same persistence as `attachSequence` (one store for bakes and processes).
   */
  async attachBlob(owner: string, slot: string, name: string, blob: Blob, meta?: Record<string, unknown>): Promise<AssetInfo> {
    const existing = [...this.infos.values()].find((a) => (a as LibraryAsset).owner === owner && (a as { slot?: string }).slot === slot);
    const id = existing?.id ?? uniqueId('a');
    const info = { id, name, kind: 'model', width: 0, height: 0, duration: 0, fps: 0, hasAudio: false, owner, hidden: true, slot, ...(meta ?? {}) } as LibraryAsset;
    this.bytes.delete(id);
    this.bytesSize.delete(id);
    this.infos.set(id, info);
    this.blobs.set(id, blob);
    void this.persist({ id, added: this.stamp(), info, blob }, name, { hidden: true });
    // No engine flush: a process result's cache key carries its creation time, and the engine's parsed-JSON memo is keyed by it too.
    this.notify();
    return info;
  }

  /** Set by the UI at start-up: can this device make raytraced pictures (engine `Host.canRaytrace`)? Unset = yes. */
  raytraceAllowed: (() => boolean) | null = null;
  canRaytrace(): boolean {
    return this.raytraceAllowed?.() ?? true;
  }
  /** Set by createIo: may a picture that sharpens over several asks work now (engine `Host.refineNow`)? False while the player plays. Unset = yes. */
  refineAllowed: (() => boolean) | null = null;
  refineNow(): boolean {
    return this.refineAllowed?.() ?? true;
  }

  /** Set by createIo: what the process scheduler is doing with a node (engine `Host.processLive`). */
  liveProcess: ((nodeId: string) => import('../engine/types').ProcessLive | null) | null = null;
  processLive(nodeId: string): import('../engine/types').ProcessLive | null {
    return this.liveProcess?.(nodeId) ?? null;
  }
  /** Set by createIo in the desktop app: Splat from Video's COLMAP + Brush pipeline (engine `Host.splatTrain`); undefined on the web. */
  splatTrain?: import('../engine/types').SplatTrainHost;
  /** Set by createIo in the desktop app: Camera Tracker's COLMAP pipeline (engine `Host.cameraTrack`); undefined on the web. */
  cameraTrack?: import('../engine/types').CameraTrackHost;

  async removeOwned(owner: string): Promise<void> {
    for (const a of [...this.infos.values()]) if ((a as LibraryAsset).owner === owner) await this.remove(a.id);
  }

  /** A stored asset exactly as it is held (info, file, and the stills of an image sequence), for packing a project's media. Null when unknown. */
  assetRecord(assetId: string): { info: AssetInfo; blob: Blob; frames?: Blob[] } | null {
    const info = this.infos.get(assetId);
    const blob = this.blobs.get(assetId);
    if (!info || !blob) return null;
    const frames = this.sequences.get(assetId);
    return { info, blob, ...(frames?.length ? { frames } : {}) };
  }

  /** Put an asset in under the id it already has, without saving it (the exported web game loads its media this way). */
  loadKnown(info: AssetInfo, blob: Blob, frames?: Blob[]): void {
    this.infos.set(info.id, info);
    this.blobs.set(info.id, blob);
    if (frames?.length) this.sequences.set(info.id, frames);
    this.notify();
  }

  /**
   * A file (several: the stills of a sequence) put in under `id` for one job of the assistant's drawing page: probed like an import,
   * never written to storage. Take it out again with `remove`.
   */
  async lend(id: string, name: string, parts: Blob[], sequenceFps?: number): Promise<void> {
    const info = await this.probe(new File([parts[0]], name, { type: parts[0].type }), id);
    if (sequenceFps === undefined) this.loadKnown(info, parts[0]);
    else this.loadKnown({ ...info, kind: 'video', duration: parts.length / sequenceFps, fps: sequenceFps }, parts[0], parts);
  }

  async restore(): Promise<void> {
    let records: AssetRecord[] = [];
    try {
      records = await idbAll<AssetRecord>('assets');
    } catch (err) {
      console.warn('Could not restore media:', err);
      return;
    }
    records.sort((a, b) => a.added - b.added);
    for (const r of records) {
      if (!r?.info || !r.blob) continue;
      this.infos.set(r.id, r.info);
      this.blobs.set(r.id, r.blob);
      if (r.frames?.length) this.sequences.set(r.id, r.frames);
    }
    if (records.length) this.notify();
  }

  async remove(assetId: string): Promise<void> {
    if (!this.infos.delete(assetId)) return;
    this.saving.forget(assetId);
    this.blobs.delete(assetId);
    this.sequences.delete(assetId);
    this.frames.dropGroups(`${assetId}|`);
    this.dropReaders(assetId);
    this.dropHap(assetId);
    this.hapFound.delete(assetId);
    this.dropElements(assetId);
    this.problems.delete(assetId);
    this.audio.delete(assetId);
    this.bytes.delete(assetId);
    this.bytesSize.delete(assetId);
    const thumb = this.thumbs.get(assetId);
    this.thumbs.delete(assetId);
    void thumb?.then((url) => url && URL.revokeObjectURL(url));
    try {
      await idbDelete('assets', assetId);
    } catch (err) {
      console.warn('Could not delete the stored file:', err);
    }
    this.onInvalidate?.();
    this.notify();
  }

  private async probe(file: File, id: string): Promise<AssetInfo> {
    let kind = detectKind(file);
    if (!kind) {
      // Unknown name: a GLB is still recognised by its magic bytes.
      if (isGlbMagic(new Uint8Array(await file.slice(0, 4).arrayBuffer()))) kind = 'model';
      else throw new Error('Unsupported file type. Images, videos, audio, MIDI, 3D models (.glb, .gltf, .vrm, .obj), LUTs (.cube), fonts (.woff2, .ttf), subtitles (.srt, .vtt) and Gaussian splats (.ply, .splat) can be imported.');
    }
    if (kind === 'lut' || kind === 'splat' || kind === 'subtitles' || kind === 'font') return { id, name: file.name, kind, width: 0, height: 0, duration: 0, fps: 0, hasAudio: false };
    if (kind === 'model') {
      const verdict = sniffModel(extOf(file.name) || 'glb', new Uint8Array(await file.slice(0, 64).arrayBuffer()));
      if (!verdict.ok) throw new Error(verdict.reason);
      return { id, name: file.name, kind, width: 0, height: 0, duration: 0, fps: 0, hasAudio: false };
    }
    const base: AssetInfo = { id, name: file.name, kind, width: 0, height: 0, duration: 0, fps: 0, hasAudio: false };
    if (kind === 'midi') return base;
    if (kind === 'image') {
      let bmp: ImageBitmap;
      try {
        bmp = await createImageBitmap(file);
      } catch {
        throw new Error('The browser could not decode this image.');
      }
      const info = { ...base, width: bmp.width, height: bmp.height };
      bmp.close();
      return info;
    }
    // Video and audio go through mediabunny for probing.
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
    try {
      if (!(await input.canRead().catch(() => false))) throw new Error('Unreadable or unsupported media file.');
      const vtrack = kind === 'video' ? await pickVideoTrack(input) : null;
      const atrack = await input.getPrimaryAudioTrack().catch(() => null);
      if (kind === 'video' && !vtrack) {
        if (!atrack) throw new Error('No video track found.');
        base.kind = 'audio';
      }
      if (vtrack) {
        let width = 0;
        let height = 0;
        try {
          width = await vtrack.getDisplayWidth();
          height = await vtrack.getDisplayHeight();
        } catch {
          /* fall through */
        }
        if (!width || !height) {
          width = await vtrack.getCodedWidth();
          height = await vtrack.getCodedHeight();
        }
        let fps = 24;
        try {
          const m = await vtrack.computeFrameRateMetrics();
          fps = [m.bestGuessFrameRate, m.averageFrameRate, 24].find((v) => Number.isFinite(v) && v > 0) ?? 24;
        } catch {
          /* keep 24 */
        }
        const duration = await firstPositive([
          () => input.computeDuration(),
          () => vtrack.computeDuration(),
          () => input.getDurationFromMetadata([vtrack]),
        ]);
        let codec = '';
        try {
          // HAP is not a codec the demuxer knows by name: it is recognised by its sample entry ("Hap1", "HapY" ...) and played from its
          // compressed textures (hap-video.ts). The label is what later sends the clip down that path.
          codec = hapName(await vtrack.getInternalCodecId().catch(() => null)) ?? codecLabel(await vtrack.getCodec(), await vtrack.getCodecParameterString().catch(() => null));
        } catch {
          codec = '';
        }
        return { ...base, width, height, fps, duration, hasAudio: !!atrack, ...(codec ? { codec } : {}) } as AssetInfo;
      }
      const duration = await firstPositive([
        () => input.computeDuration(),
        () => (atrack ? atrack.computeDuration() : Promise.resolve(0)),
      ]);
      return { ...base, duration, hasAudio: true };
    } finally {
      input.dispose();
    }
  }

  /* ---------------------------------- frames -------------------------------- */

  assetFrame(assetId: string, seconds: number, maxSide: number): Promise<Frame | null> {
    const info = this.infos.get(assetId);
    if (!info) return Promise.resolve(null);
    if (info.kind !== 'image' && info.kind !== 'video') return Promise.resolve(null);
    if (!info.width || !info.height) return Promise.resolve(null);
    const device = this.gpu.device;
    const size = sizeBucket(info.width, info.height, maxSide, device.limits.maxTextureDimension2D);
    const group = `${assetId}|${size.bucket}`;
    const t = info.kind === 'image' ? 0 : Math.max(0, seconds);
    const hit = this.frames.find(group, t);
    if (hit) return Promise.resolve(hit);
    const sequence = this.sequences.get(assetId);
    if (sequence) return this.decodeSequenceFrame(info, sequence, size, group, t);
    if (info.kind === 'image') {
      let p = this.pending.get(group);
      if (!p) {
        p = this.decodeImage(info, size, group).finally(() => this.pending.delete(group));
        this.pending.set(group, p);
      }
      return p;
    }
    // The wanted frame is queued on the decoder BEFORE the one decoded ahead of it: the other way round, the decoder would run on to
    // the next frame first and the wanted one (now behind the cursor) would cost a seek back to the previous key frame, every frame.
    const began = perf.enabled ? performance.now() : 0;
    const wanted = this.decodeVideoFrame(info, size, group, t);
    this.readAheadVideo(info, size, group, t);
    if (!perf.enabled) return wanted;
    return wanted.finally(() => {
      perf.decode.waitMs += performance.now() - began;
    });
  }

  /** True while the player is playing: video frames are then decoded a little ahead (see `readAheadVideo`). Set by the player. */
  playing = false;
  /** The clip time each video was last asked for, to see a steady forward step. */
  private lastAsk = new Map<string, number>();

  /**
   * While playing, the frame after the one just asked for is decoded and uploaded in the background (the step is the one between the
   * last two requests, so a project frame rate that differs from the clip's is followed). The next evaluation then finds it in the store
   * instead of waiting for the decoder; a request that arrives while it is still being decoded waits for the same decode (the decoder
   * queue is in order and re-checks the store). Skipped for exports, jumps, looping back, the last frame and files the browser's own
   * player has to show (it could only seek).
   */
  private readAheadVideo(info: AssetInfo, size: { bucket: number; width: number; height: number }, group: string, t: number): void {
    const prev = this.lastAsk.get(info.id);
    this.lastAsk.set(info.id, t);
    if (!this.playing || this.exact || prev === undefined) return;
    const step = t - prev;
    if (!(step > 1e-6) || step > 0.25) return;
    const next = t + aheadStep(step, info.fps);
    if (next >= info.duration - 1e-3 || this.frames.find(group, next)) return;
    if (this.elementAssets.has(info.id) || this.forceElement || this.isHap(info)) return;
    if (perf.enabled) perf.decode.ahead++;
    void this.decodeVideoFrame(info, size, group, next).catch(() => undefined);
  }

  private takeTexture(width: number, height: number): GPUTexture {
    const tex = this.gpu.acquire(width, height, 'rgba8unorm');
    this.gpu.retain(tex);
    return tex;
  }

  private bytesOf(f: { width: number; height: number }): number {
    return f.width * f.height * 4;
  }

  private async decodeImage(info: AssetInfo, size: { bucket: number; width: number; height: number }, group: string): Promise<Frame | null> {
    const blob = this.blobs.get(info.id);
    if (!blob) return null;
    const bmp =
      size.bucket === 0
        ? await createImageBitmap(blob)
        : await createImageBitmap(blob, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' });
    if (!this.infos.has(info.id)) {
      bmp.close();
      return null;
    }
    // Read the size BEFORE close(): a closed ImageBitmap reports 0×0.
    const bw = bmp.width;
    const bh = bmp.height;
    const texture = this.takeTexture(bw, bh);
    try {
      this.gpu.device.queue.copyExternalImageToTexture({ source: bmp }, { texture, premultipliedAlpha: true }, [bw, bh]);
    } finally {
      bmp.close();
    }
    const frame: Frame = { texture, width: bw, height: bh };
    this.frames.put(group, 0, Infinity, this.bytesOf(frame), frame);
    return frame;
  }

  /** Image-sequence asset: frame = floor(seconds x fps), clamped to the last frame. */
  private decodeSequenceFrame(info: AssetInfo, stills: Blob[], size: { bucket: number; width: number; height: number }, group: string, t: number, ahead = true): Promise<Frame | null> {
    const idx = Math.min(stills.length - 1, Math.max(0, Math.floor(t * info.fps + 1e-6)));
    const key = `${group}#${idx}`;
    let p = this.pending.get(key);
    if (!p) {
      p = (async () => {
        const blob = stills[idx];
        const bmp =
          size.bucket === 0
            ? await createImageBitmap(blob)
            : await createImageBitmap(blob, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' });
        if (!this.infos.has(info.id)) {
          bmp.close();
          return null;
        }
        // Read the size BEFORE close(): a closed ImageBitmap reports 0×0.
        const bw = bmp.width;
        const bh = bmp.height;
        const texture = this.takeTexture(bw, bh);
        try {
          this.gpu.device.queue.copyExternalImageToTexture({ source: bmp }, { texture, premultipliedAlpha: true }, [bw, bh]);
        } finally {
          bmp.close();
        }
        const frame: Frame = { texture, width: bw, height: bh };
        const end = idx === stills.length - 1 ? Infinity : (idx + 1) / info.fps;
        this.frames.put(group, idx / info.fps, end, this.bytesOf(frame), frame);
        return frame;
      })().finally(() => this.pending.delete(key));
      this.pending.set(key, p);
    }
    if (ahead) this.readAhead(info, stills, size, group, idx);
    return p;
  }

  /**
   * Playing a sequence (a baked region) decodes the next frames while the current one is used, like a video decoder does: two
   * frames ahead, wrapping at the end (baked clips loop). Skipped for exports (they ask in order anyway).
   */
  private readAhead(info: AssetInfo, stills: Blob[], size: { bucket: number; width: number; height: number }, group: string, idx: number): void {
    if (this.exact || stills.length < 3 || !(info as LibraryAsset).owner) return;
    for (let d = 1; d <= 2; d++) {
      const next = (idx + d) % stills.length;
      const t = next / info.fps;
      if (this.frames.find(group, t + 1e-6) || this.pending.has(`${group}#${next}`)) continue;
      void this.decodeSequenceFrame(info, stills, size, group, t + 1e-6, false).catch(() => undefined);
    }
  }

  private decodeVideoFrame(info: AssetInfo, size: { bucket: number; width: number; height: number }, group: string, t: number, retried = false): Promise<Frame | null> {
    const blob = this.blobs.get(info.id);
    if (!blob) return Promise.resolve(null);
    if (this.isHap(info)) return this.hapFrame(info, size, group, t);
    let reader = this.readers.get(info.id);
    if (!reader) {
      reader = new VideoReader(blob, info.fps || 24);
      this.readers.set(info.id, reader);
    }
    if (this.elementAssets.has(info.id) || this.forceElement) return this.elementFrame(info, size, group, t);
    const main = reader;
    const spare = this.spares.get(info.id);
    const r = spare && pickReader([main.asked, spare.asked], t) === 1 ? spare : main;
    return this.decodeOn(r, info, size, group, t).catch(async (err) => {
      // the second reader failing says nothing about the file: close it and use the main one
      if (r !== main) {
        this.dropSpare(info.id);
        return this.decodeVideoFrame(info, size, group, t);
      }
      // WebCodecs could not decode this video (phone HEVC, 10-bit...) and never produced a frame: use the browser's player.
      if (r.served > 0 || !this.infos.has(info.id)) throw err;
      r.dispose();
      if (this.readers.get(info.id) === r) this.readers.delete(info.id);
      // the device may only have run out of decoders: give the others back and try once more
      if (!retried) {
        await this.freeDecoders();
        return this.decodeVideoFrame(info, size, group, t, true);
      }
      // ...unless it turns out to be a HAP clip imported before the app could read HAP (its stored label does not say so)
      if (!this.elementAssets.has(info.id) && (await this.sniffHap(info))) return this.hapFrame(info, size, group, t);
      this.elementAssets.add(info.id);
      return this.elementFrame(info, size, group, t).catch((e) => {
        // neither way worked now: ask the video decoder again next time instead of holding this until a restart
        this.elementAssets.delete(info.id);
        this.dropElements(info.id);
        throw e;
      });
    });
  }

  /** Give back the decoders of clips not read lately (`keep` is about to decode, so it counts as open). */
  private trimDecoders(keep: VideoReader): void {
    const all = [...this.readers.values(), ...this.spares.values()].map((r) => ({ r, open: r === keep || r.open, askedAt: r.askedAt }));
    for (const x of decodersToClose(all, performance.now())) if (x.r !== keep) void x.r.release();
  }

  /** Every decoder and <video> player not needed right now is closed (before a retry, or a job that needs one itself). */
  private async freeDecoders(): Promise<void> {
    const now = performance.now();
    await Promise.all([...this.readers.values(), ...this.spares.values()].filter((r) => now - r.askedAt >= DECODER_BUSY_MS).map((r) => r.release()));
    for (const id of [...this.pools.keys()]) this.dropElements(id);
  }

  /** Decode the frame at `t` on one reader, upload it and put it in the frame store. */
  private decodeOn(r: VideoReader, info: AssetInfo, size: { bucket: number; width: number; height: number }, group: string, t: number, position = false): Promise<Frame | null> {
    r.asked = t;
    r.askedAt = performance.now();
    this.trimDecoders(r);
    return r.run(async () => {
      // Another request queued ahead of us may already have decoded this frame (`position`: the cursor has to get there all the same).
      const again = this.frames.find(group, t);
      if (again && !position) return again;
      const got = await r.sampleAt(t);
      if (!got) return null;
      if (again) return again;
      if (perf.enabled) {
        perf.decode.requests++;
        if (got.seeked) perf.decode.seeks++;
        else perf.decode.sequential++;
        noteDecoded(`${group}@${Math.round(got.start * 1000)}`);
      }
      const texture = this.takeTexture(size.width, size.height);
      try {
        await r.upload(got.sample, size.width, size.height, texture, this.gpu.device);
      } catch (err) {
        this.gpu.release(texture);
        throw err;
      }
      const frame: Frame = { texture, width: size.width, height: size.height };
      if (this.infos.has(info.id)) this.frames.put(group, got.start, got.end, this.bytesOf(frame), frame);
      return frame;
    });
  }

  /**
   * Have the frame of a clip that is about to start decoded, and a decoder standing there, so the cut does not wait for a file to be
   * opened and sought into. Only for files the video decoder reads. Never fails into the caller and never changes how a file is read.
   */
  async prepareFrame(assetId: string, seconds: number, maxSide: number): Promise<void> {
    const info = this.infos.get(assetId);
    const blob = this.blobs.get(assetId);
    if (!info || !blob || info.kind !== 'video' || !info.width || !info.height) return;
    if (this.exact || this.sequences.has(assetId) || this.isHap(info) || this.elementAssets.has(assetId) || this.forceElement) return;
    const size = sizeBucket(info.width, info.height, maxSide, this.gpu.device.limits.maxTextureDimension2D);
    const group = `${assetId}|${size.bucket}`;
    const t = Math.max(0, seconds);
    const main = this.readers.get(assetId);
    const spare = this.spares.get(assetId);
    if (this.frames.find(group, t) && (continues(main?.asked ?? null, t) || continues(spare?.asked ?? null, t))) return;
    const idle = (r: VideoReader) => performance.now() - r.askedAt >= READER_IDLE_MS;
    let r: VideoReader;
    if (!main) {
      r = new VideoReader(blob, info.fps || 24);
      this.readers.set(assetId, r);
    } else if (idle(main)) r = main;
    else if (spare) {
      if (!idle(spare)) return;
      r = spare;
    } else {
      if (this.spares.size >= MAX_SPARES) {
        const oldest = [...this.spares].filter(([, s]) => idle(s)).sort((a, b) => a[1].askedAt - b[1].askedAt)[0];
        if (!oldest) return;
        this.dropSpare(oldest[0]);
      }
      r = new VideoReader(blob, info.fps || 24);
      this.spares.set(assetId, r);
      this.spareSweeper ??= setInterval(() => this.sweepSpares(), SPARE_KEEP_MS / 4);
    }
    try {
      const done = this.decodeOn(r, info, size, group, t, true);
      r.askedAt += READER_HOLD_MS; // it stands there until the cut: not free for another time straight away
      await done;
    } catch {
      // the picture asks again at the cut and handles it then
      if (this.spares.get(assetId) === r) this.dropSpare(assetId);
    }
  }

  private dropSpare(assetId: string): void {
    this.spares.get(assetId)?.dispose();
    this.spares.delete(assetId);
    if (!this.spares.size && this.spareSweeper) {
      clearInterval(this.spareSweeper);
      this.spareSweeper = null;
    }
  }

  private sweepSpares(): void {
    for (const [id, r] of [...this.spares]) if (performance.now() - r.askedAt >= SPARE_KEEP_MS) this.dropSpare(id);
  }

  /** Close the decoders of one asset. */
  private dropReaders(assetId: string): void {
    this.readers.get(assetId)?.dispose();
    this.readers.delete(assetId);
    this.dropSpare(assetId);
  }

  /* ------------------------------ HAP: frames that are already textures ------------------------- */

  private isHap(info: AssetInfo): boolean {
    return this.hapFound.has(info.id) || /^HAP\b/.test((info as LibraryAsset).codec ?? '');
  }

  private hapReader(info: AssetInfo): HapReader | null {
    let reader = this.hapReaders.get(info.id);
    if (!reader) {
      const blob = this.blobs.get(info.id);
      if (!blob) return null;
      reader = new HapReader(blob);
      this.hapReaders.set(info.id, reader);
    }
    return reader;
  }

  private dropHap(assetId: string): void {
    this.hapReaders.get(assetId)?.dispose();
    this.hapReaders.delete(assetId);
  }

  /** Is this clip HAP after all? Asked only once the ordinary decoder has refused it. */
  private async sniffHap(info: AssetInfo): Promise<boolean> {
    if (this.isHap(info)) return true;
    const reader = this.hapReader(info);
    if (!reader) return false;
    try {
      await reader.init();
    } catch {
      this.dropHap(info.id);
      return false;
    }
    if (!this.infos.has(info.id)) return false;
    this.hapFound.add(info.id);
    return true;
  }

  /**
   * A frame of a HAP clip: find it in the file, read it, put it on a texture. No decoder state, so any frame costs the same
   * and requests for different frames run side by side; two requests for the same frame share one read.
   */
  private async hapFrame(info: AssetInfo, size: { bucket: number; width: number; height: number }, group: string, t: number): Promise<Frame | null> {
    const reader = this.hapReader(info);
    if (!reader) return null;
    const place: HapFramePlace | null = await reader.locate(t);
    if (!place || !this.infos.has(info.id)) return null;
    const hit = this.frames.find(group, t);
    if (hit) return hit;
    const key = `${group}#hap${place.packet.timestamp}`;
    let p = this.pending.get(key);
    if (!p) {
      p = (async () => {
        const data = await reader.read(place);
        if (!this.infos.has(info.id)) return null;
        const presenter = (this.hapPresenter ??= new HapPresenter(this.gpu));
        const texture = presenter.present(data, reader.width, reader.height, size.width, size.height);
        this.gpu.retain(texture);
        const frame: Frame = { texture, width: size.width, height: size.height };
        this.frames.put(group, place.start, place.end, this.bytesOf(frame), frame);
        return frame;
      })().finally(() => this.pending.delete(key));
      this.pending.set(key, p);
    }
    return p;
  }

  /** Thumbnail of a HAP clip: one frame decoded on the CPU (small and rare, so not worth a trip through the GPU and back). */
  private async hapThumbnail(info: AssetInfo): Promise<Blob | null> {
    const reader = this.hapReader(info);
    if (!reader) return null;
    const place = await reader.locate(Math.min(1, info.duration * 0.1));
    if (!place) return null;
    const pixels = hapToRgba(await reader.read(place), reader.width, reader.height);
    const full = new OffscreenCanvas(reader.width, reader.height);
    full.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer as ArrayBuffer, pixels.byteOffset, pixels.length), reader.width, reader.height), 0, 0);
    const k = Math.min(1, THUMB_SIDE / Math.max(reader.width, reader.height));
    const w = Math.max(1, Math.round(reader.width * k));
    const h = Math.max(1, Math.round(reader.height * k));
    const canvas = new OffscreenCanvas(w, h);
    canvas.getContext('2d')!.drawImage(full, 0, 0, w, h);
    return canvas.convertToBlob({ type: 'image/webp', quality: 0.8 });
  }

  /* ------------------------- video through an HTMLVideoElement (fallback) ------------------------ */

  private poolFor(info: AssetInfo): ElementPool | null {
    let pool = this.pools.get(info.id);
    if (!pool) {
      const blob = this.blobs.get(info.id);
      if (!blob) return null;
      // Several elements of a 4K video are heavy: cap the pool by pixels (about 20 megapixels in total).
      const cap = Math.max(1, Math.min(3, Math.floor(20_000_000 / Math.max(1, info.width * info.height))));
      pool = new ElementPool(() => new ElementVideo(blob, info.fps || 24, info.duration), cap);
      this.pools.set(info.id, pool);
      this.poolSweeper ??= setInterval(() => {
        const now = performance.now();
        for (const p of this.pools.values()) p.sweep(now);
      }, 250);
    }
    return pool;
  }

  private markUnsupported(info: AssetInfo): Error {
    const label = (info as LibraryAsset).codec ?? 'this';
    this.problems.set(info.id, { code: 'unsupported-codec', codec: label, hint: unsupportedHint(info.name) });
    return new Error(unsupportedMessage(info.name, label));
  }

  assetProblem(assetId: string): AssetProblem | null {
    return this.problems.get(assetId) ?? null;
  }

  private async elementFrame(info: AssetInfo, size: { bucket: number; width: number; height: number }, group: string, t: number): Promise<Frame | null> {
    const pool = this.poolFor(info);
    if (!pool) return null;
    const fps = info.fps || 24;
    const snapped = snapTime(t, fps);
    const end = snapped + 1 / fps;
    const approxGroup = `${group}|p`;
    if (!this.exact) {
      // Frames from real-time playback are only approximately at their time: never served to exports (this.exact).
      const hit = this.frames.find(approxGroup, t);
      if (hit) return hit;
    }
    const ev = pool.pick(t);
    try {
      await ev.open();
    } catch {
      this.dropElements(info.id); // a player that failed to open stays failed: the next request makes a new one
      throw this.markUnsupported(info);
    }
    this.problems.delete(info.id);
    let frame: Frame | null = null;
    let at = snapped;
    let exactFrame = true;
    let reused = false;
    await ev.present(t, this.exact, async (info) => {
      at = info.at;
      exactFrame = info.exact;
      if (info.stale && ev.lastHandedTime !== null) {
        // Forward playback must not step back: show the frame handed out last again (it is in the store unless evicted).
        const last = this.frames.find(approxGroup, ev.lastHandedTime);
        if (last) {
          frame = last;
          reused = true;
          return;
        }
      }
      const texture = this.takeTexture(size.width, size.height);
      try {
        await uploadExternal(this.gpu.device, ev.video, texture, size.width, size.height, ev.size);
      } catch (err) {
        this.gpu.release(texture);
        throw err;
      }
      frame = { texture, width: size.width, height: size.height };
    });
    if (!frame) return null;
    const f: Frame = frame;
    if (perf.enabled) perf.decode.browser++;
    // A playing element's picture is stored under the frame it really shows, not under the time that was asked for.
    if (!reused && this.infos.has(info.id)) this.frames.put(exactFrame ? group : approxGroup, exactFrame ? snapped : at, exactFrame ? end : at + 1 / fps, this.bytesOf(f), f);
    return f;
  }

  private async elementThumbnail(info: AssetInfo): Promise<Blob | null> {
    const blob = this.blobs.get(info.id);
    if (!blob) return null;
    const ev = new ElementVideo(blob, info.fps || 24, info.duration);
    try {
      await ev.open();
      await ev.present(Math.min(1, info.duration * 0.1), true);
      const v = ev.video;
      const k = Math.min(1, THUMB_SIDE / Math.max(v.videoWidth, v.videoHeight));
      const w = Math.max(1, Math.round(v.videoWidth * k));
      const h = Math.max(1, Math.round(v.videoHeight * k));
      const canvas = new OffscreenCanvas(w, h);
      canvas.getContext('2d')!.drawImage(v, 0, 0, w, h);
      return await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 });
    } catch {
      this.markUnsupported(info);
      return null;
    } finally {
      ev.dispose();
    }
  }

  /* ----------------------------------- audio -------------------------------- */

  assetAudio(assetId: string): Promise<PcmAudio | null> {
    const info = this.infos.get(assetId);
    if (!info || (info.kind !== 'audio' && !(info.kind === 'video' && info.hasAudio))) return Promise.resolve(null);
    let p = this.audio.get(assetId);
    if (!p) {
      p = this.decodeAudio(info).catch((err) => {
        console.warn(`Could not decode audio of "${info.name}":`, err);
        this.audio.delete(assetId);
        return null;
      });
      this.audio.set(assetId, p);
      void p.then((pcm) => {
        if (pcm && this.audio.get(assetId) === p) {
          this.audioBytes.set(assetId, pcm.channels.reduce((s, c) => s + c.byteLength, 0));
          this.evictAudio(assetId);
        }
      });
    }
    // A video's sound track carries the clip's duration and frame rate: Media In needs them to map trim and speed.
    if (info.kind !== 'video') return p;
    return p.then((pcm) => (pcm ? { ...pcm, video: { duration: info.duration, fps: info.fps || 24 } } : null));
  }

  /** Decoded PCM is CPU memory: keep at most AUDIO_CACHE_BYTES, dropping the least recently decoded (never `keep`). */
  private evictAudio(keep: string): void {
    let total = 0;
    for (const n of this.audioBytes.values()) total += n;
    for (const id of [...this.audio.keys()]) {
      if (total <= AUDIO_CACHE_BYTES) break;
      if (id === keep) continue;
      total -= this.audioBytes.get(id) ?? 0;
      this.audio.delete(id);
      this.audioBytes.delete(id);
    }
  }

  private async decodeAudio(info: AssetInfo): Promise<PcmAudio | null> {
    const blob = this.blobs.get(info.id);
    if (!blob) return null;
    if (info.kind === 'audio') {
      try {
        const ctx = new OfflineAudioContext(2, 1, 48000);
        const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
        return audioBufferToPcm(buf);
      } catch {
        /* fall back to mediabunny below */
      }
    }
    try {
      const pcm = await decodeTrackPcm(blob);
      if (pcm) return pcm;
    } catch {
      /* fall back to the browser's decoder below */
    }
    // AAC in MP4 decodes in every browser even when the video does not.
    const ctx = new OfflineAudioContext(2, 1, 48000);
    return audioBufferToPcm(await ctx.decodeAudioData(await blob.arrayBuffer()));
  }

  /* --------------------------------- thumbnails ----------------------------- */

  thumbnail(assetId: string): Promise<string | null> {
    const info = this.infos.get(assetId);
    if (!info) return Promise.resolve(null);
    let p = this.thumbs.get(assetId);
    if (!p) {
      p = this.makeThumbnail(info).catch(() => null);
      this.thumbs.set(assetId, p);
    }
    return p;
  }

  private async makeThumbnail(info: AssetInfo): Promise<string | null> {
    const blob = this.blobs.get(info.id);
    if (!blob) return null;
    if (info.kind === 'model' || info.kind === 'lut' || info.kind === 'splat' || info.kind === 'subtitles' || info.kind === 'font') return MODEL_ICON; // a neutral placeholder: models are not rendered for thumbnails
    if (info.kind === 'image' || this.sequences.has(info.id)) {
      const long = Math.max(info.width, info.height);
      const scale = Math.min(1, THUMB_SIDE / Math.max(1, long));
      const w = Math.max(1, Math.round(info.width * scale));
      const h = Math.max(1, Math.round(info.height * scale));
      const bmp = await createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' });
      const canvas = new OffscreenCanvas(w, h);
      canvas.getContext('2d')!.drawImage(bmp, 0, 0);
      bmp.close();
      return URL.createObjectURL(await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 }));
    }
    if (info.kind === 'video') {
      if (this.isHap(info)) {
        // never the browser's player for HAP: it cannot play it, and would mark the clip as unusable
        const made = await this.hapThumbnail(info).catch(() => null);
        return made ? URL.createObjectURL(made) : null;
      }
      let reader = this.readers.get(info.id);
      if (!reader) {
        reader = new VideoReader(blob, info.fps || 24);
        this.readers.set(info.id, reader);
      }
      let out: Blob | null = null;
      if (!this.elementAssets.has(info.id) && !this.forceElement) {
        try {
          out = await reader.thumbnail(Math.min(1, info.duration * 0.1), THUMB_SIDE);
        } catch {
          out = null; // WebCodecs cannot decode it: try the browser's own player
        }
        if (!out && (await this.sniffHap(info))) out = await this.hapThumbnail(info).catch(() => null);
      }
      out ??= await this.elementThumbnail(info);
      return out ? URL.createObjectURL(out) : null;
    }
    return null;
  }

  /* ----------------------------------- text --------------------------------- */

  /** Release the <video> elements and object URLs of one asset (the choice of decoder is kept). */
  private dropElements(assetId: string): void {
    this.pools.get(assetId)?.dispose();
    this.pools.delete(assetId);
    if (this.pools.size === 0 && this.poolSweeper) {
      clearInterval(this.poolSweeper);
      this.poolSweeper = null;
    }
  }

  /** Diagnostics: how many times the element path had to seek (tests / dev tools). */
  elementSeeks(assetId: string): number {
    return this.pools.get(assetId)?.totalSeeks() ?? 0;
  }

  /** Host.liveFrame: webcam / URL pictures (see live.ts). Throws readable errors. */
  liveFrame(source: LiveSource, maxSide: number, at?: number): Promise<Frame | null> {
    // asked for a time that is not the player's present: a time node (Retime's stop-motion) is holding that moment
    const now = this.liveNow?.();
    const hold = at !== undefined && now !== undefined ? { at, held: Math.abs(at - now) > 1e-6 } : undefined;
    return this.live.frame(source as LiveRequest, maxSide, hold);
  }
  /** Host.liveBlocked: the device camera is not available while the AR view is open. */
  liveBlocked(source: LiveSource): boolean {
    return source.kind === 'camera' && this.live.camerasBlocked;
  }
  /** Host.liveWaiting: a camera that takes turns and has not been visited yet. */
  liveWaiting(source: LiveSource): boolean {
    return source.kind === 'camera' && this.live.waitingForTurn(source as LiveRequest);
  }
  /** Host.arCameraFrame: the camera picture of the open AR view (see world-ar/camera-feed.ts). */
  arCameraFrame(): ArCameraState {
    return this.arCamera.ask();
  }
  /** Host.arDepthFrame: the phone's depth picture of the open AR view (see world-ar/depth-feed.ts). */
  arDepthFrame(): ArDepthState {
    return this.arDepth.ask();
  }
  /** The AR view opened (true: device cameras are released and stay closed) or closed (false: they come back by themselves). */
  setCamerasSuspended(on: boolean): void {
    this.live.suspendCameras(on);
  }
  /** The player's present, in project seconds. Set by createIo. */
  liveNow: (() => number) | null = null;

  /**
   * Rasterised labels of the built-in generic fonts, by spec (most recently used last). A HUD redraws the same few strings every frame;
   * a custom font may finish loading after the first call, so only generic families are remembered. Callers only read the bitmap.
   */
  private textMemo = new Map<string, { data: Uint8ClampedArray; width: number; height: number } | null>();

  fontFamily(ids: readonly string[]): Promise<string | null> {
    return loadFontFamily(ids, async (id) => {
      const bytes = await this.assetBytes(id);
      return bytes ? { name: this.assetInfo(id)?.name ?? '', bytes } : null;
    });
  }

  rasterizeText(spec: TextSpec): { data: Uint8ClampedArray; width: number; height: number } | null {
    if (typeof OffscreenCanvas === 'undefined') return null;
    if (!/^(sans-serif|serif|monospace)$/.test(spec.font) || spec.text.length > 80) return this.rasterizeTextNow(spec);
    const key = `${spec.font}|${spec.sizePx}|${spec.weight}|${spec.italic ? 1 : 0}|${spec.align}|${spec.lineHeight}|${spec.maxWidthPx}|${spec.text}`;
    const hit = this.textMemo.get(key);
    if (hit !== undefined) {
      this.textMemo.delete(key);
      this.textMemo.set(key, hit);
      return hit;
    }
    const bmp = this.rasterizeTextNow(spec);
    this.textMemo.set(key, bmp);
    if (this.textMemo.size > 256) this.textMemo.delete(this.textMemo.keys().next().value as string);
    return bmp;
  }

  private rasterizeTextNow(spec: TextSpec): { data: Uint8ClampedArray; width: number; height: number } | null {
    const probe = (this.textCanvas ??= new OffscreenCanvas(8, 8));
    const mctx = probe.getContext('2d', { willReadFrequently: true })!;
    const font = cssFont(spec);
    mctx.font = font;
    mctx.letterSpacing = `${spec.spacingPx ?? 0}px`;
    const measure = (s: string) => mctx.measureText(s).width;
    const lines = wrapLines(spec.text, spec.maxWidthPx > 0 ? spec.maxWidthPx : 0, measure);
    const lineH = Math.max(1, spec.sizePx * (spec.lineHeight > 0 ? spec.lineHeight : 1.2));
    const pad = Math.ceil(spec.sizePx * 0.15) + 2;
    let textW = 0;
    for (const l of lines) textW = Math.max(textW, measure(l));
    const boxW = spec.maxWidthPx > 0 ? Math.max(spec.maxWidthPx, textW) : textW;
    const width = Math.max(1, Math.ceil(boxW + pad * 2));
    const height = Math.max(1, Math.ceil(lines.length * lineH + pad * 2));
    if (width > 16384 || height > 16384) return null;
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.font = font;
    if (spec.spacingPx) ctx.letterSpacing = `${spec.spacingPx}px`;
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = spec.align;
    const x = spec.align === 'left' ? pad : spec.align === 'center' ? width / 2 : width - pad;
    lines.forEach((line, i) => ctx.fillText(line, x, pad + lineH * (i + 0.5)));
    const image = ctx.getImageData(0, 0, width, height);
    return { data: image.data, width, height };
  }

  /**
   * Project switch: drop everything decoded (frames, textures, PCM, decoder cursors) for assets not in `keep`.
   * The assets themselves stay in memory as blobs and in IndexedDB.
   */
  releaseDecodedExcept(keep: ReadonlySet<string>): void {
    this.live.closeAll();
    for (const id of this.infos.keys()) {
      if (keep.has(id)) continue;
      this.frames.dropGroups(`${id}|`);
      this.dropReaders(id);
      this.dropHap(id);
      this.dropElements(id);
      this.bytes.delete(id);
      this.bytesSize.delete(id);
      this.audio.delete(id);
      this.audioBytes.delete(id);
    }
  }

  /** Decoded frames (GPU) plus decoded PCM, in bytes. */
  decodedBytes(): number {
    let pcm = 0;
    for (const n of this.bytesSize.values()) pcm += n;
    for (const n of this.audioBytes.values()) pcm += n;
    return this.frames.bytes + pcm;
  }

  /** CPU memory this library holds for decoded sound and cached file bytes (models), for the memory readout. */
  cpuBytes(): { audioPcmBytes: number; fileBytes: number } {
    let audio = 0;
    let files = 0;
    for (const n of this.audioBytes.values()) audio += n;
    for (const n of this.bytesSize.values()) files += n;
    return { audioPcmBytes: audio, fileBytes: files };
  }

  /** Drop every decoded frame and cached byte buffer (they are decoded / read again on demand). */
  dropFrames(): void {
    this.frames.clear();
    this.bytes.clear();
  }

  /* ----------------------------------- raw bytes ----------------------------------- */

  private bytes = new Map<string, Promise<ArrayBuffer | null>>();
  private bytesSize = new Map<string, number>();

  /**
   * The file's bytes (the first frame for an image sequence). The SAME ArrayBuffer instance is returned for the same asset until
   * the asset is removed or replaced, or the cache evicts it under pressure (a new instance after that): consumers may memoise
   * parsed data keyed by the buffer object.
   */
  assetBytes(assetId: string): Promise<ArrayBuffer | null> {
    const blob = this.blobs.get(assetId);
    if (!blob) return Promise.resolve(null);
    let p = this.bytes.get(assetId);
    if (!p) {
      p = blob.arrayBuffer().then(
        (buf) => {
          this.bytesSize.set(assetId, buf.byteLength);
          this.evictBytes(assetId);
          return buf;
        },
        () => {
          this.bytes.delete(assetId);
          return null;
        },
      );
      this.bytes.set(assetId, p);
    }
    return p;
  }

  private evictBytes(keep: string): void {
    let total = 0;
    for (const n of this.bytesSize.values()) total += n;
    for (const id of [...this.bytes.keys()]) {
      if (total <= BYTES_CACHE_MAX) break;
      if (id === keep) continue;
      total -= this.bytesSize.get(id) ?? 0;
      this.bytes.delete(id);
      this.bytesSize.delete(id);
    }
  }

  private imageGroups = new WeakMap<ArrayBuffer, string>();
  private imageGroupCounter = 0;

  /**
   * Decode PNG/JPEG/WebP bytes found inside a model file into a GPU texture (premultiplied). Cached per buffer object, inside
   * the decoded-frame store (so it counts toward the memory budget and is evicted under pressure).
   */
  async decodeImageBytes(bytes: ArrayBuffer, mime: string): Promise<Frame | null> {
    let group = this.imageGroups.get(bytes);
    if (!group) {
      group = `bytes:${++this.imageGroupCounter}:${mime}`;
      this.imageGroups.set(bytes, group);
    }
    const hit = this.frames.find(group, 0);
    if (hit) return hit;
    let bmp: ImageBitmap;
    try {
      bmp = await createImageBitmap(new Blob([bytes], { type: mime }), { premultiplyAlpha: 'none' });
    } catch {
      return null;
    }
    const w = bmp.width;
    const h = bmp.height;
    const texture = this.takeTexture(w, h);
    try {
      await uploadExternal(this.gpu.device, bmp, texture, w, h);
    } catch {
      this.gpu.release(texture);
      return null;
    } finally {
      bmp.close();
    }
    const frame: Frame = { texture, width: w, height: h };
    this.frames.put(group, 0, Infinity, this.bytesOf(frame), frame);
    return frame;
  }

  /**
   * After a device loss every texture handle here is invalid: forget them without releasing. Live sources keep their
   * camera or stream open and upload into new textures. Call after `Gpu.replaceDevice`.
   */
  onDeviceReset(): void {
    this.frames.clear();
    this.live.onDeviceReset();
    this.hapPresenter?.reset();
    this.pending.clear();
  }

  /** Set the byte budget of the decoded-frame store (evicts down to it); returns the previous one. */
  setFrameBudget(bytes: number): number {
    const prev = this.frameBudget;
    this.frameBudget = bytes;
    this.frames.maxBytes = bytes;
    return prev;
  }

  /** Release decoders and textures (page teardown). */
  dispose(): void {
    for (const r of this.readers.values()) r.dispose();
    this.readers.clear();
    for (const id of [...this.spares.keys()]) this.dropSpare(id);
    for (const id of [...this.hapReaders.keys()]) this.dropHap(id);
    this.hapPresenter?.dispose();
    this.hapPresenter = null;
    for (const id of [...this.pools.keys()]) this.dropElements(id);
    this.frames.clear();
  }
}

/* ---------------------------------------------------------------------------------------------- */
/* helpers                                                                                         */
/* ---------------------------------------------------------------------------------------------- */

async function pickVideoTrack(input: Input): Promise<InputVideoTrack | null> {
  try {
    const decodable = await input.getPrimaryVideoTrack({ filter: (t) => t.canDecode().catch(() => false) });
    if (decodable) return decodable;
  } catch {
    /* fall through */
  }
  return input.getPrimaryVideoTrack().catch(() => null);
}

async function firstPositive(fns: (() => Promise<number | null>)[]): Promise<number> {
  for (const fn of fns) {
    try {
      const v = await fn();
      if (v !== null && Number.isFinite(v) && v > 0) return v;
    } catch {
      /* try the next strategy */
    }
  }
  return 0;
}

function audioBufferToPcm(buf: AudioBuffer): PcmAudio {
  const channels = Array.from({ length: Math.min(2, buf.numberOfChannels) }, () => new Float32Array(buf.length));
  mixToStereo(channels, 0, Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c))); // 5.1 and the like are folded down
  return { sampleRate: buf.sampleRate, channels };
}

/** PCM sound of an MP4 / MOV track, read by iso-pcm.ts. Null for other codecs and containers (and fragmented files). */
async function decodeIsoPcm(blob: Blob, track: { codec: string | null; numberOfChannels: number; sampleRate: number; id: number }): Promise<PcmAudio | null> {
  if (!pcmLayoutOf(track.codec) || !(track.sampleRate > 0)) return null;
  const read = async (start: number, end: number) => new Uint8Array(await blob.slice(start, end).arrayBuffer());
  const pcm = await readIsoPcm(read, blob.size, { codec: track.codec, channels: track.numberOfChannels, trackId: track.id }, MAX_AUDIO_SECONDS * track.sampleRate);
  if (!pcm || pcm.channels[0].length === 0) return null;
  if (pcm.channels.length <= 2) return { sampleRate: track.sampleRate, channels: pcm.channels };
  const channels = [new Float32Array(pcm.channels[0].length), new Float32Array(pcm.channels[0].length)];
  mixToStereo(channels, 0, pcm.channels);
  return { sampleRate: track.sampleRate, channels };
}

/** Decode the primary audio track with mediabunny (used for video sound tracks). */
async function decodeTrackPcm(blob: Blob): Promise<PcmAudio | null> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) return null;
    // Uncompressed sound in MP4 / MOV is read from the file's own tables: the demuxer misreads the layout phone apps write
    // (one entry per buffer), taking one sample out of each buffer, which is heard as ticking. See iso-pcm.ts.
    const own = await decodeIsoPcm(blob, track).catch(() => null);
    if (own) return own;
    const sink = new AudioBufferSink(track);
    const parts: { buffer: AudioBuffer; timestamp: number }[] = [];
    for await (const wrapped of sink.buffers(0, MAX_AUDIO_SECONDS)) parts.push(wrapped);
    if (parts.length && parts[parts.length - 1].timestamp + parts[parts.length - 1].buffer.duration >= MAX_AUDIO_SECONDS - 1) {
      console.warn(`The sound track is longer than ${MAX_AUDIO_SECONDS / 60} minutes: only the first part is used.`);
    }
    if (parts.length === 0) return null;
    const rate = parts[0].buffer.sampleRate;
    const nch = Math.min(2, Math.max(1, parts[0].buffer.numberOfChannels));
    const last = parts[parts.length - 1];
    const length = Math.ceil((last.timestamp + last.buffer.duration) * rate) + 1;
    const channels = Array.from({ length: nch }, () => new Float32Array(length));
    for (const { buffer, timestamp } of parts) {
      const at = Math.max(0, Math.round(timestamp * rate));
      // Packets are laid down by their own time stamps. More than two channels (5.1 ...) are folded down to stereo, centre included.
      const src = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
      if (src.length <= 2) for (let c = 0; c < nch; c++) channels[c].set(src[Math.min(c, src.length - 1)].subarray(0, Math.max(0, Math.min(buffer.length, length - at))), at);
      else {
        for (let c = 0; c < nch; c++) channels[c].fill(0, at, Math.min(length, at + buffer.length)); // overlapping packets replace, like the plain copy
        mixToStereo(channels, at, src);
      }
    }
    return { sampleRate: rate, channels };
  } finally {
    input.dispose();
  }
}
