/**
 * Player: owns the WebGPU canvas and the render loop.
 *
 * - Single flight: at most one evaluation runs at a time; when it finishes it looks at the latest
 *   requested state (frame, view, proxy) and renders that. Intermediate states are skipped.
 * - Playing: a requestAnimationFrame clock locked to the project fps picks the frame index from wall time,
 *   so slow frames are dropped rather than the clock drifting.
 * - Paused: any view change re-renders at full resolution (or the forced proxy).
 * - Finished frames are kept in SYSTEM RAM, packed (see pixel-codec.ts), not as GPU textures: when the player is idle a shown frame is
 *   read back and packed in the background, and playing a cached frame decodes it into ONE reusable texture. The GPU holds none of
 *   them, so a long loop costs RAM (budgeted by the governor's ram budget) instead of VRAM.
 */
import type { Registry } from '../engine/define';
import type { EvalResult } from '../engine/engine';
import { DeviceReplacedError, type Gpu } from '../engine/gpu/gpu';
import { documentVisibility, type VisibilitySource } from './visibility';
import type { GraphDoc, ImageValue, LayerName, MaskValue } from '../engine/types';
import { layersOf } from '../engine/lib/layers';
import type { Player, PlayerState } from './api';
import type { AudioBridge } from './audio-bridge';
import type { PcmAudio } from '../engine/audio/api';
import { clockOf } from '../engine/lib/clock';
import { mediaMaxSide } from '../engine/lib/media-time';
import { upcomingMedia, type UpcomingMedia } from '../engine/lib/upcoming-media';
import { ProxyController, frameAtTime, proxyLevelAtLeast } from './clock';
import { PerfAggregator, perf, resetPerf, setPerfEnabled, type PerfSnapshot } from './perf';
import { lowerProxyCap } from './proxy-cap';
import { previewReason } from './preview-reason';
import { playbackProxyCap, type ViewerTarget } from './proxy-target';
import { OffscreenPresenter, presentToBlob } from './encode';
import { RenderedFrameCache } from './frame-cache';
import { isLossy, packFrame, unpackBytes, unpackToBitmap, type CacheQuality, type Packed } from './pixel-codec';
import { uploadExternal } from './upload';
import type { EvalGate } from './gate';
import type { Library } from './library';
import { upstream } from '../engine/graph';
import { feedsFromHistory, feedsFromLive, liveNodeIds, shootingIds, shootNodeIds, stampLive, stampShoot, withoutIdleStopMotionInputs } from './live-stamp';
import type { MemoryState } from './memory';
import { phoneAudioWired } from './phone-audio';
import { screenAudioWired } from './screen-audio';
import { webpageAudioWired } from './webpage';
import { signalTapIds } from '../engine/audio/runner';
import { feedsFromSignals } from './signal-scope';
import { needsInvalidate, type FrameEvent, type SignalRouter } from './signals';
import { pictureTapIds, type PathRouter } from './picture-tap';
import { conformImage, enlargeNearest } from './frame-gpu';
import { effectiveConform, isCustomFrame, readFrameParams, resolveFrame, scaleSize, type ConformAnchor, type Size } from './frame';
import { errorMessage, renderHash, totalFramesOf } from './util';
import { FILL_STILL, FILL_STARVED_MS, fillRestMs, FILL_WAITING_HIDDEN, FILL_WAITING_JOB, FILL_WAITING_PLAYING, STARVED_WAIT_MS, planFill, spareWhilePlaying, updateEstimate, type FillCacheInfo } from './fill-cache';

const FILL_KEY = 'rsmps.fillCache';
/** Rest between two renders of a provisional frame (a simulation catching up): about 30 % of a 120 ms piece, so the card stays under 70 % busy. */
const PROVISIONAL_REST_MS = 50;
/** A pointer held down this long without being released is taken as lost (released outside the window). */
const POINTER_STALE_MS = 15_000;
/** Paused: the user must have done nothing for this long before a background frame starts. */
const QUIET_MS = 200;

export interface PlayerDeps {
  gpu: Gpu;
  gate: EvalGate;
  registry: Registry;
  audio: AudioBridge;
  library: Library;
  router: SignalRouter;
  /** Picture to sound drawings (Outlines to Audio). Absent in tests that have no sound. */
  paths?: PathRouter;
  memory?: { snapshot(): MemoryState; relieve(): void };
  /** Phone microphone routing: told about every graph so it can map pairing tokens to Phone Camera nodes. */
  phoneAudio?: { setGraph(graph: GraphDoc): void };
  /** Whether the page is shown (default: the browser's page visibility). Background work waits while it is hidden. */
  visibility?: VisibilitySource | null;
}

interface FrameSpec {
  /** Frame size at proxy 1; undefined = the project canvas. */
  canvas?: Size;
  /** Conform to the frame (viewing an Output node only). */
  /** Output pixel size (> 1 only): render at 1/k and enlarge k times. */
  pixelSize?: number;
  conform?: { size: Size; mode: ReturnType<typeof effectiveConform>; anchor: ConformAnchor };
}

interface View {
  /** Selected nodes of the editor (last = primary): decides which Stop Motion shows its live picture while paused. */
  selection?: readonly string[];
  activeOutput?: string | null;
  graph: GraphDoc;
  node: string | null;
  port?: string;
  item: number;
  itemCount: number;
}

function sameIds(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  const x = a ?? [];
  const y = b ?? [];
  return x.length === y.length && x.every((id, i) => id === y[i]);
}

interface Job {
  graph: GraphDoc;
  node: string;
  port?: string;
  item: number;
  itemCount: number;
  frame: number;
  proxy: number;
  key: string;
  frameSpec: FrameSpec;
  /** A "Full-resolution frame" job: quality 'final', no frame-cache lookup or capture, no proxy measurement. */
  final?: boolean;
}

type Shown = { texture: GPUTexture; width: number; height: number };

/** A clip's first frame is asked for this long (seconds) before the clip shows. */
const PREPARE_AHEAD = 2;
/** RAM for packed frames until the governor sets the real budget. */
const CACHE_BYTES = 256 * 1024 * 1024;
/** Out-of-memory errors tolerated per frame before the error is shown. */
const OOM_RETRIES = 3;
/** Longest side of the program feed (the stream), in pixels. */
const PROGRAM_MAX_SIDE = 1920;

/**
 * One feed: an Output rendered into a steady canvas of its own, whatever the viewer shows. The program feed (`nodeId` null) follows the
 * active Output; a node feed (`setNodeFeed`) shows one fixed Output (a Display window). Both are counted by holder.
 */
class Feed {
  on = false;
  maxSide = PROGRAM_MAX_SIDE;
  holders = new Set<string>();
  canvas: HTMLCanvasElement | null = null;
  ctx: GPUCanvasContext | null = null;
  dirty = true;
  live = false;
  fps = 0;
  timer: ReturnType<typeof setInterval> | null = null;
  done: { graph: GraphDoc; frame: number; version: number; item: number; node: string } | null = null;
  /** `port`: the feed shows this output of the node instead of its main one (Screen Wall's picture for the screens). */
  constructor(readonly nodeId: string | null, readonly port?: string) {}
  get key(): string {
    return (this.nodeId ?? '') + (this.port ? `#${this.port}` : '');
  }
}
const FPS_RING = 256;
/** Frames kept waiting for the RAM cache while playing (each holds one texture of the viewed size). */
const CAPTURE_QUEUE = 4;
const EMPTY_ERRORS: ReadonlyMap<string, string> = new Map();

function isTextured(v: unknown): v is ImageValue | MaskValue {
  return !!v && typeof v === 'object' && 'texture' in (v as object) && 'width' in (v as object);
}

function bytesOf(t: { texture: GPUTexture }): number {
  return t.texture.width * t.texture.height * (t.texture.format === 'rgba8unorm' ? 4 : 8);
}

/** True when the page was opened with ?safe (see Player.setView). */
export const SAFE_MODE = typeof location !== 'undefined' && /[?&]safe/.test(location.search);

/** Preview scale while a live edit (walking) is going on. */
const INTERACTIVE_PROXY = 0.5;

export class PlayerImpl implements Player {
  private gpu: Gpu;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: GPUCanvasContext | null = null;
  private view: View | null = null;
  private key = '';
  private keyDirty = true;
  /** The view key whose last clean render was found static by the engine ('' = none). */
  private stillKey = '';
  private dirty = false;
  private redrawPending = false;

  private playing = false;
  private frame = 0;
  private totalFrames = 1;
  /** Run on: time does not wrap or end at the project length, and the graph is evaluated with Loop off (see `setRunOn`). */
  private runOn = false;
  private runOnSrc: GraphDoc | null = null;
  private runOnGraph: GraphDoc | null = null;
  /**
   * Lean play (a game plays): the frame goes straight to the screen. No RAM frame cache (no packing, no readback), no auto-quality
   * governor, no waiting for the GPU after every frame; the preview is as fine as the screen can show (never blurrier than the screen).
   */
  private lean = false;
  private proxyMode: 'auto' | number = 'auto';
  /** The fixed quality is the small device's default, not something the user picked. */
  private proxyFromDevice = false;
  /** A live edit is going on (walking through a scene): preview at reduced resolution, then one full-quality render when it ends. */
  private interactiveOn = false;
  private ctl = new ProxyController();
  /**
   * "Full-resolution frame" request. Valid for one frame of one view (key); `key` is filled in by the next `nextJob` (after pending key
   * changes are applied). Dropped when the frame, the key or the playing state differs, so the normal preview resumes by itself.
   */
  private fullReq: { frame: number; key: string | null; done: boolean } | null = null;

  private clockStartMs = 0;
  private clockStartFrame = 0;
  private lastCycle = 0;
  private raf = 0;
  /** Clip starts coming up (see `prepareUpcoming`), the pass each was last asked for in, and the frame last looked at. */
  private upcoming: { graph: GraphDoc; key: string; list: UpcomingMedia[] } | null = null;
  private preparedPass = new Map<number, number>();
  private preparedFrame = -1;

  private running = false;
  /** performance.now() when the evaluation in flight began; null while nothing is being rendered. */
  private jobSince: number | null = null;
  private kickQueued = false;
  private disposed = false;

  private cache: RenderedFrameCache<Packed>;
  /* Fill cache (see fillStep). */
  private fillOn = false;
  private fillTimer: ReturnType<typeof setTimeout> | null = null;
  /** Since when Fill cache has found no spare time while playing (null: not waiting). */
  private fillStarvedSince: number | null = null;
  /** When Fill cache last had to push a frame through while playing (for the "slow" note). */
  private fillSlowAt = -1e9;
  private fillBusy = false;
  /** The frame being read back and packed by Fill cache (it holds `capturing`), and the promise of that store. */
  private fillStoring = false;
  private fillStore: Promise<void> | null = null;
  private fillStoreFrameNo = -1;
  /** Bumped whenever a real render starts: a background frame in flight then drops its result. */
  private fillGen = 0;
  private fillEstimate = 40;
  private fillFails = 0;
  /** The cache could not take more frames under this key and limit. */
  private fillStopped: { key: string; maxBytes: number; fit: number } | null = null;
  /** Key under which background frames kept failing (no picture, errors). */
  private fillFailedKey: string | null = null;
  private bgBusy: (() => boolean) | null = null;
  /** The page is not shown (another app is in front, the screen is off): Fill cache and a simulation catching up wait. */
  private hidden = false;
  private visOff: (() => void) | null = null;
  /** A provisional frame wanted another render while the page was hidden: asked for again when it is shown. */
  private askedWhileHidden = false;
  private bgKey: ((feeding: ReadonlySet<string>) => string) | null = null;
  private lastActivity = 0;
  private pointers = 0;
  private pointerStamp = 0;
  private pointerOff: (() => void) | null = null;
  /** The one GPU texture cached frames are decoded into (retained by the player). */
  private restoreTex: GPUTexture | null = null;
  private cacheQuality: CacheQuality = 'compressed';
  /**
   * Frames waiting to be packed into the RAM cache, oldest first. While paused only the latest matters (one slot); while PLAYING up to
   * CAPTURE_QUEUE are kept, because a heavy graph never leaves the player idle: without a queue not one frame of the first pass would
   * reach the cache and the second pass would render everything again.
   */
  private pendingCaptures: { frame: number; texture: GPUTexture; width: number; height: number; proxy: number; key: string; tries: number; run: number }[] = [];
  private captureTimer: ReturnType<typeof setTimeout> | null = null;
  private capturing = false;
  private capturePresenter: OffscreenPresenter | null = null;
  /** Diagnostics of the RAM frame cache. */
  readonly cacheStats = { captured: 0, skipped: 0, restored: 0, restoreMs: 0, captureMs: 0, rawBytes: 0 };
  private shown: Shown | null = null;
  private shownKey = '';
  private presents = 0;
  private shownFrame = -1;
  private shownProxy = 1;
  /** Key/frame of the last job that finished without an image (null result, error, no canvas): do not retry it until something changes. */
  private audioNeeded = false;
  private hasSig = false;
  private sigTaps: { graph: GraphDoc; ids: Set<string> } | null = null;
  private sigScope: { graph: GraphDoc; node: string | null; prog: string | null; value: boolean } | null = null;
  private micNodes = 0;
  private clearPending = false;
  /** The loop came round with live sound: `Engine.newPass` before the next picture. */
  private newPassPending = false;
  /** Live sound was sampled on the last tick. */
  private soundHeard = false;
  /** Frames drawn during playback without their finishing touches (`EvalResult.playbackOnly`): drawn again when the view stands on one. */
  private plainFrames = new Set<number>();
  /**
   * Views whose picture builds on what was drawn before (`EvalResult.buildsOnPast`): their saved frames are replayed only when they are
   * one unbroken run over the whole clip, drawn in order from the first frame, at one size. Frames from two runs side by side would flash.
   */
  private pastKey = '';
  private runEnd = -1;
  private runProxy = 0;
  /** Which run queued captures belong to: a new run drops the old one's. */
  private runNo = 0;
  private liveIds = new Set<string>();
  private liveGraph: GraphDoc | null = null;
  private hasLive = false;
  /** The shown node sits downstream of a Live trail (history that nothing can rebuild): see `feedsFromHistory`. */
  private hasHistory = false;
  private liveTick = 0;
  /** Picture taps (Outlines to Audio): nodes the player evaluates itself every frame so their sound follows the picture. */
  private tapIds: string[] = [];
  private tapErrors: ReadonlyMap<string, string> = EMPTY_ERRORS;
  /** What the taps were last evaluated for: the document, the frame, the media version, the item. */
  private tapDone: { graph: GraphDoc; frame: number; version: number; item: number; proxy: number } | null = null;
  /** Stop Motion nodes that show the live picture while paused (see live-stamp.ts), and whether one feeds the viewed node. */
  private shootIds = new Set<string>();
  private hasShoot = false;
  private liveTimer: ReturnType<typeof setInterval> | null = null;
  private liveFps = 0;
  private curPixel = 1;
  private settledKey = '';
  private settledFrame = -1;
  private settledProxy = 1;
  /** Size the image has at proxy 1 (what the user sees reported). */
  private size: { width: number; height: number } | null = null;
  /** Actual texture size on screen. */
  private rendered: { width: number; height: number } | null = null;
  /** layer names of the picture on show (see PlayerState.shownLayers) */
  private shownLayers: LayerName[] = [];
  /** Last size measured in a proxy-1 render of the viewed node. Proxy-independent nodes (Pixelate, Resize) make `rendered / proxy` wrong. */
  private fullReal: { width: number; height: number } | null = null;
  private errors: ReadonlyMap<string, string> = EMPTY_ERRORS;
  /** Nodes whose picture on show is finished but not final yet (a live simulation catching up): node id → note. See EvalResult.provisional. */
  private notes: ReadonlyMap<string, string> = EMPTY_ERRORS;
  private provisionalTimer: ReturnType<typeof setTimeout> | null = null;
  private timings: ReadonlyMap<string, number> = EMPTY_ERRORS as unknown as ReadonlyMap<string, number>;
  private lostMessage: string | null = null;

  /** Performance panel (off by default): nothing below is measured while it is off. */
  private perfOn = false;
  private measureGpuOn = false;
  private agg = new PerfAggregator();
  private lastPerfFrame = -1;
  private lastDrawMs = 0;
  private saveBase = { captured: 0, captureMs: 0 };
  /** How big the picture is on the screen (set by the viewer): decides how fine the playback preview needs to be. */
  private viewerTarget: ViewerTarget | null = null;

  private fpsRing = new Float64Array(FPS_RING);
  private fpsHead = 0;
  private fpsCount = 0;

  private listeners = new Set<(s: PlayerState) => void>();
  private notifyQueued = false;
  private audioGraph: GraphDoc | null = null;
  private snapshotPresenter: OffscreenPresenter | null = null;

  /** Program feed (what a stream or the Output window sends): the Output rendered into a canvas of its own, whatever the viewer shows. */
  private program = new Feed(null);
  /** Node feeds (one Output each, for its Display window), by node id. Only feeds that are on are kept. */
  private nodeFeeds = new Map<string, Feed>();

  constructor(private deps: PlayerDeps) {
    this.gpu = deps.gpu;
    this.cache = new RenderedFrameCache<Packed>(CACHE_BYTES, () => undefined);
    this.watchPointers();
    const vis = deps.visibility === undefined ? documentVisibility() : deps.visibility;
    if (vis) {
      this.hidden = vis.hidden();
      this.visOff = vis.subscribe((h) => this.onVisibility(h));
    }
    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem(FILL_KEY) === '1') {
        this.fillOn = true;
        this.scheduleFill(500);
      }
    } catch {
      /* storage blocked: the switch starts off */
    }
    deps.audio.setAssets((id) => this.assetAudioReported(id));
    // The system can pause the sound after it was on (iOS: background, call, lock). Keep the UI in step, and let the next tap bring it back.
    deps.audio.onStateChange(() => {
      this.markChanged();
      this.armAudioResume();
    });
  }

  /** The page was hidden or shown: Fill cache and re-asks of a simulation that is catching up pause and go on. */
  private onVisibility(hidden: boolean): void {
    if (this.disposed || hidden === this.hidden) return;
    this.hidden = hidden;
    if (!hidden) {
      if (this.playing) this.ctl.warmup(); // the first frames after a tab switch are slow and say nothing about the project
      this.scheduleFill(0);
      if (this.askedWhileHidden) {
        this.askedWhileHidden = false;
        this.askAgainSoon();
      }
    }
    this.markChanged();
  }

  private audioProblemListeners = new Set<(message: string) => void>();
  private audioProblemsShown = new Set<string>();
  private audioResumeArmed = false;

  onAudioProblem(listener: (message: string) => void): () => void {
    this.audioProblemListeners.add(listener);
    return () => this.audioProblemListeners.delete(listener);
  }

  /** Sound of an asset for the audio engine. A clip that should have sound but cannot be read is reported once, in plain words. */
  private async assetAudioReported(id: string): Promise<PcmAudio | null> {
    const { library } = this.deps;
    let pcm: PcmAudio | null = null;
    try {
      pcm = await library.assetAudio(id);
    } catch (err) {
      console.warn('Could not load sound of asset', id, err);
    }
    if (!pcm && !this.audioProblemsShown.has(id)) {
      const info = library.assetInfo(id);
      if (info && (info.kind === 'audio' || (info.kind === 'video' && info.hasAudio))) {
        this.audioProblemsShown.add(id);
        const message = info.kind === 'video' ? `Couldn't read the sound in "${info.name}". The picture plays, but it will be silent.` : `Couldn't read the sound file "${info.name}". It will be silent.`;
        for (const l of this.audioProblemListeners) l(message);
      }
    }
    return pcm;
  }

  /** Sound was on but the system paused it: the next tap or key press (a user gesture, which iOS requires) turns it back on. */
  private armAudioResume(): void {
    const { audio } = this.deps;
    if (this.audioResumeArmed || this.disposed || !audio.wasStarted || audio.running) return;
    this.audioResumeArmed = true;
    const off = () => {
      document.removeEventListener('pointerdown', go, true);
      document.removeEventListener('keydown', go, true);
      this.audioResumeArmed = false;
    };
    const go = () => {
      off();
      if (audio.wasStarted && !audio.running) this.startAudio().then(() => this.markChanged(), () => undefined);
    };
    document.addEventListener('pointerdown', go, true);
    document.addEventListener('keydown', go, true);
  }

  /* ------------------------------ public API ------------------------------ */

  setCanvas(canvas: HTMLCanvasElement | null): void {
    if (this.ctx) {
      try {
        this.ctx.unconfigure();
      } catch {
        /* context already lost */
      }
    }
    this.canvas = canvas;
    this.ctx = null;
    if (!canvas) return;
    const ctx = canvas.getContext('webgpu') as unknown as GPUCanvasContext | null;
    if (!ctx) {
      this.errors = new Map([['canvas', 'This canvas cannot create a WebGPU context.']]);
      this.markChanged();
      return;
    }
    ctx.configure({
      device: this.gpu.device,
      format: navigator.gpu.getPreferredCanvasFormat(),
      alphaMode: 'premultiplied',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });
    this.ctx = ctx;
    // A fresh canvas is blank: redraw what we have, and make sure the current state gets rendered.
    if (this.shown) this.present(this.shown);
    this.dirty = true;
    this.kick();
  }

  setView(view: { graph: GraphDoc; node: string | null; port?: string; item: number; itemCount: number; activeOutput?: string | null; selection?: readonly string[] }): void {
    // Safe mode: open the app with ?safe in the address to load the project WITHOUT rendering anything,
    // so a setting that makes rendering hang can be fixed. Remove ?safe and reload to render again.
    if (SAFE_MODE) view = { ...view, node: null };
    const prev = this.view;
    const changed =
      !prev || prev.graph !== view.graph || prev.node !== view.node || prev.port !== view.port || prev.item !== view.item || prev.itemCount !== view.itemCount || (prev.activeOutput ?? null) !== (view.activeOutput ?? null) || !sameIds(prev.selection, view.selection);
    if (!prev || prev.node !== view.node || prev.port !== view.port || (prev.activeOutput ?? null) !== (view.activeOutput ?? null)) this.fullReal = null;
    const streamed = this.streamLevel();
    this.view = { graph: view.graph, node: view.node, port: view.port, item: view.item, itemCount: view.itemCount, activeOutput: view.activeOutput ?? null, selection: view.selection ?? [] };
    if (!changed) return;
    if (this.streamLevel() !== streamed || this.nodeFeeds.size) this.updateCeiling();
    this.keyDirty = true;
    this.updateLive(view);
    for (const f of this.feedsOn()) if (this.feedShared(f, prev) !== this.feedShared(f, this.view)) f.dirty = true;
    if (prev && !sameIds(prev.selection, view.selection)) this.dirty = true; // a Stop Motion may switch between its picture and its animation
    const p = view.graph.project;
    const total = totalFramesOf(p);
    const timeChanged = !prev || prev.graph.project.fps !== p.fps || prev.graph.project.duration !== p.duration || prev.graph.project.loopLength !== p.loopLength || prev.graph.project.loop !== p.loop || !!prev.graph.project.keepGoing !== !!p.keepGoing;
    this.totalFrames = total;
    // A new frame time is a new budget: the quality level the old one forced (120 fps needs a tiny picture) must not stay.
    if (prev && prev.graph.project.fps !== p.fps) this.ctl.reset();
    if (this.frame >= total && !this.runsOn()) this.frame = prev?.graph.project.keepGoing ? this.frame % total : total - 1;
    if (this.playing && timeChanged) this.anchorClock();
    if (view.graph !== this.audioGraph) {
      this.audioGraph = view.graph;
      this.deps.audio.setGraph(view.graph, this.deps.registry);
      this.updateAudioInfo(view.graph);
      if (timeChanged) this.syncTransport();
    }
    this.kick();
    this.markChanged();
  }

  /** Library content changed (asset removed or replaced): rendered frames may be stale. */
  invalidate(): void {
    this.keyDirty = true;
    this.tapDone = null;
    this.kick();
  }

  /**
   * Something the document does not hold changed what nodes draw (a model arrived or was removed): every cached picture is dropped and the
   * view and the feeds are drawn again, paused or playing. Waits for a running export.
   */
  redraw(): void {
    this.redrawPending = true;
    this.kick();
  }

  play(): void {
    if (this.playing || !this.view) return;
    if (!this.runsOn() && !this.view.graph.project.loop && this.frame >= this.totalFrames - 1) this.frame = 0;
    this.signalEvent('play');
    if (this.audioNeeded && !this.deps.audio.running) this.startAudio().then(() => this.markChanged(), () => undefined);
    this.resetMemoryCap();
    this.playing = true;
    this.deps.library.playing = true;
    this.updateCeiling();
    if (this.perfOn) {
      resetPerf();
      this.agg.clear();
      this.lastPerfFrame = -1;
      this.saveBase = { captured: this.cacheStats.captured, captureMs: this.cacheStats.captureMs };
    }
    this.updateLive(this.view);
    this.fullReq = null;
    this.ctl.warmup();
    this.anchorClock();
    this.syncTransport();
    this.raf = requestAnimationFrame(this.tick);
    this.dirty = true;
    this.kick();
    this.markChanged();
  }

  pause(): void {
    this.resetMemoryCap();
    if (!this.playing) return;
    this.playing = false;
    this.deps.library.playing = false;
    if (this.view) this.updateLive(this.view);
    // a picture playback could not finish (the 3D Scene's smoothing) is asked again now that it stands
    if (this.hasShoot || this.plainFrames.has(this.frame)) this.dirty = true;
    cancelAnimationFrame(this.raf);
    this.syncTransport();
    // Refine the frame on screen to full resolution.
    this.kick();
    this.markChanged();
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  seek(seconds: number): void {
    const fps = this.fps();
    this.frame = Math.min(this.totalFrames - 1, Math.max(0, Math.round(seconds * fps)));
    this.lastPerfFrame = -1;
    this.signalEvent('seek');
    if (this.playing) this.anchorClock();
    this.syncTransport();
    this.dirty = true;
    this.kick();
    this.markChanged();
  }

  step(frames: number): void {
    if (this.playing) this.pause();
    const total = this.totalFrames;
    let f = this.frame + Math.round(frames);
    if (this.view?.graph.project.loop) f = ((f % total) + total) % total;
    else f = Math.min(total - 1, Math.max(0, f));
    this.frame = f;
    this.signalEvent('step');
    this.syncTransport();
    this.dirty = true;
    this.kick();
    this.markChanged();
  }

  /**
   * The present, in project seconds: the time of the frame being rendered (the clock may already be a frame further on
   * while a frame renders).
   */
  nowSeconds(): number {
    const fps = this.view?.graph.project.fps ?? 0;
    return fps > 0 ? (this.settledFrame >= 0 ? this.settledFrame : this.frame) / fps : 0;
  }

  renderingSince(): number | null {
    return this.jobSince;
  }

  /**
   * Run on (live recording): the clock keeps counting past the project length instead of wrapping or stopping, and the graph is
   * evaluated with Loop off, so nothing snaps back to the start: motion that follows the clock keeps going and stepped randomness
   * keeps finding new values. Turning it off brings the playhead back inside the project.
   */
  getRunOn(): boolean {
    return this.runOn;
  }

  /** Time runs on: asked for by the caller (live, recording, games) or by the project's Keep going switch. */
  private runsOn(): boolean {
    return this.runOn || !!this.view?.graph.project.keepGoing;
  }

  setRunOn(on: boolean): void {
    if (on === this.runOn) return;
    this.runOn = on;
    this.runOnSrc = null;
    this.runOnGraph = null;
    if (!on) this.frame = this.frame % Math.max(1, this.totalFrames);
    this.signalEvent('seek'); // the loop appears or goes, and the frame may jump back
    this.keyDirty = true;
    this.dirty = true;
    if (this.playing) this.anchorClock();
    this.syncTransport();
    this.kick();
    this.markChanged();
  }

  /** The graph a frame is rendered from: the view's, with Loop off while running on. */
  private graphOf(view: { graph: GraphDoc }): GraphDoc {
    if (!(this.runOn || view.graph.project.keepGoing) || !view.graph.project.loop) return view.graph;
    if (this.runOnSrc !== view.graph) {
      this.runOnSrc = view.graph;
      this.runOnGraph = { ...view.graph, project: { ...view.graph.project, loop: false } };
    }
    return this.runOnGraph!;
  }

  /** Game play: see `lean`. Off again on Stop: the cache and the governor work as before, and the frame on show is rendered again. */
  setLean(on: boolean): void {
    if (on === this.lean) return;
    this.lean = on;
    if (on) {
      for (const c of this.pendingCaptures) this.gpu.release(c.texture);
      this.pendingCaptures = [];
    } else this.ctl.warmup();
    this.dirty = true;
    this.kick();
    this.markChanged();
  }

  getLean(): boolean {
    return this.lean;
  }

  setInteractive(on: boolean): void {
    if (this.interactiveOn === on) return;
    this.interactiveOn = on;
    this.dirty = true;
    this.kick();
    this.markChanged();
  }

  setProxy(mode: 'auto' | number, deviceDefault = false): void {
    this.proxyFromDevice = deviceDefault;
    this.proxyMode = mode === 'auto' ? 'auto' : Math.min(1, Math.max(0.05, mode));
    this.resetMemoryCap(); // choosing a quality again clears an out-of-memory lowering
    this.updateCeiling();
    this.ctl.reset();
    this.dirty = true;
    this.kick();
    this.markChanged();
  }

  setViewerTarget(target: ViewerTarget | null): void {
    this.viewerTarget = target;
    if (this.updateCeiling() && this.playing) {
      this.dirty = true;
      this.kick();
    }
  }

  /**
   * While Go live sends the viewer's own picture (the viewer shows the Output), the size the stream needs as a share of the full frame:
   * the same share `runFeed` would render at. 0 otherwise.
   */
  private streamScale(): number {
    const feed = this.program;
    return feed.on && feed.holders.has('stream') ? this.copyScale(feed) : 0;
  }

  /** The share of the full frame a feed needs when it copies the viewer's picture (it shows the same Output), else 0. */
  private copyScale(feed: Feed): number {
    if (!this.view || !this.feedShared(feed)) return 0;
    const spec = this.frameSpecFor(this.view);
    const full = spec.conform?.size ?? spec.canvas ?? this.view.graph.project;
    return Math.min(1, feed.maxSide / Math.max(1, full.width, full.height));
  }

  /** The preview level the stream needs (0 = no stream takes the viewer's picture): playback and paused frames are not drawn smaller. */
  private streamLevel(): number {
    return proxyLevelAtLeast(this.streamScale());
  }

  /**
   * Playback never renders finer than the screen can show (see playbackProxyCap), or than the stream needs if that is finer. Returns true
   * when the level moved.
   */
  private updateCeiling(): boolean {
    const full = this.size ?? this.view?.graph.project;
    const stream = this.streamLevel();
    // a Display window or a plugin's preview that copies the viewer's picture is usually bigger than the viewer: render what it needs
    const copies = [...this.nodeFeeds.values()].map((f) => (f.on ? this.copyScale(f) : 0));
    const cap = Math.max(full ? playbackProxyCap(this.viewerTarget, full) : 1, stream, proxyLevelAtLeast(Math.max(0, ...copies)));
    const before = this.ctl.proxy;
    this.ctl.setCeiling(cap);
    // a fixed quality overridden for the stream: the speed governor never goes below what the user chose
    this.ctl.setFloor(stream && this.proxyMode !== 'auto' ? proxyLevelAtLeast(this.proxyMode) : 0);
    return this.ctl.proxy !== before;
  }

  setPerf(on: boolean): void {
    if (on === this.perfOn) return;
    this.perfOn = on;
    setPerfEnabled(on);
    this.agg.clear();
    this.lastPerfFrame = -1;
    this.saveBase = { captured: this.cacheStats.captured, captureMs: this.cacheStats.captureMs };
  }

  /** Speed panel's "Include graphics card time": every node's timing then includes its graphics-card work (a little slower). */
  setMeasureGpu(on: boolean): void {
    if (on === this.measureGpuOn) return;
    this.measureGpuOn = on;
    this.deps.gate.setMeasureGpu(on);
    this.agg.clear();
  }

  perfSnapshot(): PerfSnapshot | null {
    if (!this.perfOn) return null;
    const now = performance.now();
    const w = this.agg.summary(now);
    const adapter = (this.gpu.device as unknown as { adapterInfo?: { vendor?: string; architecture?: string; description?: string } }).adapterInfo;
    const gpuName = adapter ? [adapter.vendor, adapter.architecture, adapter.description].filter(Boolean).join(' ') : '';
    const saved = this.cacheStats.captured - this.saveBase.captured;
    const d = perf.decode;
    return {
      playing: this.playing,
      projectFps: this.fps(),
      window: w,
      skipped: this.agg.skipped,
      rendered: this.rendered,
      full: this.size,
      scale: this.shown ? this.shownProxy : this.currentProxy(),
      cachedFrames: this.cache.frames.size,
      cachedShown: this.agg.cachedShown,
      cachedWrongSize: this.agg.cachedWrongSize,
      orderErrors: this.agg.orderErrors,
      longestGapMs: this.agg.longestGapMs,
      totalFrames: this.totalFrames,
      decode: { requests: d.requests, sequential: d.sequential, seeks: d.seeks, browser: d.browser, repeats: d.repeats, ahead: d.ahead, waitMs: d.waitMs },
      uploads: { count: perf.uploads.count, pixels: perf.uploads.pixels, sizes: [...perf.uploads.sizes] },
      saving: { saved, msEach: saved > 0 ? (this.cacheStats.captureMs - this.saveBase.captureMs) / saved : 0 },
      gpuName,
      deviceMemoryGB: (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? null,
      gpuTimeMeasured: this.measureGpuOn,
    };
  }

  renderFullFrame(): boolean {
    const view = this.view;
    if (!view?.node || this.disposed || this.lostMessage || !this.ctx) return false;
    if (this.playing) this.pause();
    this.fullReq = { frame: this.frame, key: null, done: false };
    this.dirty = true;
    this.kick();
    this.markChanged();
    return true;
  }

  getState(): PlayerState {
    return this.buildState();
  }

  setFillCache(on: boolean): void {
    if (on === this.fillOn) return;
    this.fillOn = on;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(FILL_KEY, on ? '1' : '0');
    } catch {
      /* the choice is simply not remembered */
    }
    this.fillStopped = null;
    this.fillFailedKey = null;
    this.fillFails = 0;
    if (on) this.scheduleFill(0);
    else {
      if (this.fillTimer) clearTimeout(this.fillTimer);
      this.fillTimer = null;
      this.fillGen++; // a frame in flight is dropped
    }
    this.markChanged();
  }

  setBackgroundBusy(fn: (() => boolean) | null): void {
    this.bgBusy = fn;
  }

  /**
   * Part of the frame cache key: what the background jobs among the given nodes (those feeding the viewed node) look like right now
   * ("caching" card state and its percentage step). A node being cached in the background draws something else than before, so its
   * frames are drawn again when that changes; nothing else about a job (and no other branch) touches the cache.
   */
  setBackgroundKey(fn: ((feeding: ReadonlySet<string>) => string) | null): void {
    this.bgKey = fn;
  }

  waitForSpareTime(estimateMs: number, signal?: AbortSignal): Promise<void> {
    const aborted = () => new DOMException('Aborted', 'AbortError');
    return new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(aborted());
      let timer: ReturnType<typeof setTimeout> | null = null;
      const onAbort = () => {
        if (timer) clearTimeout(timer);
        reject(aborted());
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      const waitStart = performance.now();
      const poll = () => {
        timer = null;
        if (this.disposed) return reject(aborted());
        if (!this.fillBusy && this.hasSpare(estimateMs, performance.now() - waitStart)) {
          signal?.removeEventListener('abort', onAbort);
          return resolve();
        }
        timer = setTimeout(poll, this.playing ? 6 : 40);
      };
      poll();
    });
  }

  presented(): number {
    return this.presents;
  }

  subscribe(listener: (state: PlayerState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async snapshot(): Promise<Blob | null> {
    const img = this.shown;
    if (!img) return null;
    // Hold the texture while the encode is in flight.
    this.gpu.retain(img.texture);
    try {
      this.snapshotPresenter ??= new OffscreenPresenter(this.gpu, false);
      const presenter = this.snapshotPresenter;
      presenter.dither = this.dither;
      try {
        return await presentToBlob(presenter, img, 'image/png');
      } finally {
        // A snapshot is rare: do not keep a WebGPU canvas (and its textures) around for it.
        presenter.dispose();
        this.snapshotPresenter = null;
      }
    } catch (err) {
      console.warn('Snapshot failed:', err);
      return null;
    } finally {
      this.gpu.release(img.texture);
    }
  }

  async grabNode(nodeId: string, port: string | undefined, maxSide = 0, mime: 'image/png' | 'image/jpeg' = 'image/png'): Promise<Blob | null> {
    const view = this.view;
    if (!view) return null;
    const graph = this.graphOf(view);
    const ids = liveNodeIds(graph, this.deps.registry);
    const spec = this.frameSpecFor(view);
    let res: EvalResult | null = null;
    try {
      res = await this.deps.gate.evaluateHeld({
        graph: ids.size ? stampLive(graph, ids, ++this.liveTick) : graph,
        node: nodeId,
        port,
        seconds: this.frame / graph.project.fps,
        item: view.item,
        itemCount: view.itemCount,
        proxy: 1,
        canvas: spec.canvas,
        quality: 'final',
        asPicture: true,
      });
      const v = res.value;
      if (!isTextured(v)) return null;
      const presenter = new OffscreenPresenter(this.gpu, mime === 'image/jpeg');
      presenter.dither = this.dither;
      try {
        const long = Math.max(v.width, v.height);
        if (maxSide > 0 && long > maxSide) {
          const k = maxSide / long;
          const size = { width: Math.max(2, Math.round(v.width * k)), height: Math.max(2, Math.round(v.height * k)) };
          const small = this.gpu.scoped(() => {
            const out = conformImage(this.gpu, v, size, 'stretch', 'center') as ImageValue;
            this.gpu.retain(out.texture);
            return out;
          });
          try {
            return await presentToBlob(presenter, small, mime, mime === 'image/jpeg' ? 0.92 : undefined);
          } finally {
            this.gpu.release(small.texture);
          }
        }
        return await presentToBlob(presenter, v, mime, mime === 'image/jpeg' ? 0.92 : undefined);
      } finally {
        presenter.dispose();
      }
    } catch (err) {
      console.warn('Grab failed:', err);
      return null;
    } finally {
      if (res) this.deps.gate.drop(res);
    }
  }

  setProgramFeed(on: boolean, who = 'stream', maxSide: number = PROGRAM_MAX_SIDE): void {
    if (this.disposed) return;
    const streamed = this.streamLevel();
    this.setFeed(this.program, on, who, maxSide);
    if (this.streamLevel() !== streamed) {
      // the viewer's own picture is what is sent: draw it again at the stream's size, or back at the chosen one
      this.updateCeiling();
      this.dirty = true;
      this.kick();
      this.markChanged();
    }
    // a node feed of the active Output shares the program's picture while it is on: it renders for itself again when that changes
    for (const f of this.nodeFeeds.values()) f.dirty = true;
  }

  /**
   * Always the same canvas while the feed is on, whatever the viewer shows. While the viewer shows the Output, its picture is copied in
   * (a GPU copy, nothing is drawn twice); otherwise the Output is rendered into it. One steady canvas matters: a capture started on a
   * canvas only gets a picture when that canvas draws again, so swapping canvases left the stream black until something changed.
   */
  programCanvas(): HTMLCanvasElement | null {
    return this.program.on ? this.program.canvas : null;
  }

  /** A feed of one Output (a Display window), counted by holder like the program feed. A deleted Output's feed stops by itself. */
  setNodeFeed(nodeId: string, on: boolean, who = 'display', maxSide: number = PROGRAM_MAX_SIDE, port?: string): void {
    if (this.disposed) return;
    const key = nodeId + (port ? `#${port}` : '');
    let f = this.nodeFeeds.get(key);
    if (!f) {
      if (!on) return;
      f = new Feed(nodeId, port);
      this.nodeFeeds.set(key, f);
    }
    this.setFeed(f, on, who, maxSide);
    if (!f.on) this.nodeFeeds.delete(key);
    if (this.updateCeiling()) {
      this.dirty = true;
      this.kick();
      this.markChanged();
    }
  }

  /**
   * Draw a node feed again although nothing changed. A capture of a canvas only gets a frame when the canvas draws, so a still picture
   * would never reach a viewer that connects later (a screen joining a Screen Wall).
   */
  refreshNodeFeed(nodeId: string, port?: string): void {
    const f = this.nodeFeeds.get(nodeId + (port ? `#${port}` : ''));
    if (!f?.on || this.disposed) return;
    f.dirty = true;
    f.done = null;
    this.kick();
  }

  /** The steady canvas of the Output's feed while it is on, else null. */
  nodeFeedCanvas(nodeId: string, port?: string): HTMLCanvasElement | null {
    const f = this.nodeFeeds.get(nodeId + (port ? `#${port}` : ''));
    return f?.on ? f.canvas : null;
  }

  private setFeed(feed: Feed, on: boolean, who: string, maxSide: number): void {
    // Several users (Go live, the camera for other apps) share one feed: it stays on while any of them wants it.
    if (on) feed.holders.add(who);
    else feed.holders.delete(who);
    const side = Math.max(16, Math.round(maxSide) || PROGRAM_MAX_SIDE);
    if (on && feed.on && side !== feed.maxSide) {
      feed.maxSide = side;
      feed.dirty = true;
      this.kick();
      return;
    }
    on = feed.holders.size > 0;
    if (on === feed.on) return;
    if (on) feed.maxSide = side;
    feed.on = on;
    feed.dirty = true;
    feed.done = null;
    if (on) {
      const canvas = document.createElement('canvas');
      // Not part of the page layout, but in the document so the browser keeps presenting (and capturing) it.
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.cssText = 'position:fixed;left:-99999px;top:0;width:16px;height:16px;opacity:0;pointer-events:none';
      document.body.appendChild(canvas);
      const ctx = canvas.getContext('webgpu') as unknown as GPUCanvasContext | null;
      if (ctx) {
        ctx.configure({ device: this.gpu.device, format: navigator.gpu.getPreferredCanvasFormat(), alphaMode: 'premultiplied', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
      }
      feed.canvas = canvas;
      feed.ctx = ctx;
      if (this.view) this.updateFeedLive(feed, this.view);
      this.kick();
    } else {
      this.stopFeed(feed);
    }
  }

  /** Every feed that is on: the program feed first. */
  private feedsOn(): Feed[] {
    const out: Feed[] = [];
    if (this.program.on) out.push(this.program);
    for (const f of this.nodeFeeds.values()) if (f.on) out.push(f);
    return out;
  }

  /** A High precision project: float pictures are quantized with a fixed dither when they reach the screen, a snapshot or the frame cache. Never in 8-bit projects. */
  private get dither(): boolean {
    return this.view?.graph.project.precision === 'high';
  }

  /** The node a feed shows: the active Output for the program feed, its own Output for a node feed. */
  private feedNodeId(feed: Feed, view: View): string | null {
    return feed.nodeId ?? this.programNodeId(view);
  }

  /** The viewer shows the feed's node itself (not one of its other outputs). */
  private feedShared(feed: Feed, view: View | null = this.view): boolean {
    return !!view && !feed.port && !view.port && view.node !== null && view.node === this.feedNodeId(feed, view);
  }

  private stopFeed(feed: Feed): void {
    feed.on = false;
    feed.holders.clear();
    if (feed.timer) clearInterval(feed.timer);
    feed.timer = null;
    feed.live = false;
    try {
      feed.ctx?.unconfigure();
    } catch {
      /* ignore */
    }
    feed.ctx = null;
    feed.canvas?.remove();
    feed.canvas = null;
    feed.done = null;
    if (feed.nodeId) this.nodeFeeds.delete(feed.key);
  }

  /** The node the program feed shows: the active Output, or (no Output in the project) what the viewer shows. */
  private programNodeId(view: View): string | null {
    const a = view.activeOutput;
    if (a && view.graph.nodes.some((n) => n.id === a && this.deps.registry.get(n.type)?.category === 'output')) return a;
    return view.node;
  }

  /** Keep rendering a feed at the project fps while a live picture (camera) feeds it and nothing is playing. */
  private updateFeedLive(feed: Feed, view: View): void {
    const id = this.feedNodeId(feed, view);
    feed.live = feed.on && !this.feedShared(feed, view) && feedsFromLive(view.graph, id, this.liveIds);
    if (feed.timer && (!feed.live || feed.fps !== view.graph.project.fps)) {
      clearInterval(feed.timer);
      feed.timer = null;
    }
    if (feed.live && !feed.timer) {
      const fps = view.graph.project.fps;
      feed.fps = fps;
      feed.timer = setInterval(() => {
        if (this.playing || this.disposed) return;
        feed.dirty = true;
        this.kick();
      }, Math.max(16, 1000 / fps));
    }
  }

  private presentFeed(feed: Feed, img: Shown): void {
    const canvas = feed.canvas;
    const ctx = feed.ctx;
    if (!canvas || !ctx) return;
    try {
      if (canvas.width !== img.width || canvas.height !== img.height) {
        canvas.width = img.width;
        canvas.height = img.height;
      }
      this.gpu.blit(img, ctx.getCurrentTexture(), true, this.dither);
    } catch {
      /* the feed canvas is lost: the next frame tries again */
    }
  }

  /** The program feed rendered `img` (its Output is not on the viewer): a node feed of the same Output shows the same picture, nothing is drawn twice. */
  private presentTwins(feed: Feed, id: string, img: Shown, frame: number, version: number, item: number, graph: GraphDoc): void {
    for (const f of this.nodeFeeds.values()) {
      if (!f.on || f === feed || f.nodeId !== id || f.port || feed.maxSide < f.maxSide) continue;
      this.presentFeed(f, img);
      f.dirty = false;
      f.done = { graph, frame, version, item, node: id };
    }
  }

  /** The node feed shows the Output the program feed is rendering (at least as big as it wants): it gets the program's picture instead of rendering it a second time. */
  private twinOfProgram(feed: Feed, view: View): boolean {
    return feed.nodeId !== null && !feed.port && this.program.on && !!this.program.ctx && this.program.maxSide >= feed.maxSide && this.programNodeId(view) === feed.nodeId;
  }

  /**
   * Render a feed's Output into its canvas. When the viewer shows the Output, this does nothing (the viewer's picture is copied in by
   * show()). Otherwise the Output is evaluated here (the engine reuses every node it shares with the viewed branch), at most
   * `feed.maxSide` px on the long side.
   */
  private async runFeed(feed: Feed): Promise<void> {
    const view = this.view;
    if (!feed.on || !view || !feed.ctx || this.disposed || this.lostMessage) return;
    if (feed.nodeId && !this.graphOf(view).nodes.some((n) => n.id === feed.nodeId)) {
      this.stopFeed(feed); // the Output was deleted: its feed ends with it
      return;
    }
    if (this.feedShared(feed, view)) {
      // the viewer shows the Output: its picture is copied in by show(); after a switch, copy what is on screen now
      if (feed.dirty && this.shown) {
        feed.dirty = false;
        this.presentFeed(feed, this.shown);
      }
      return;
    }
    if (this.twinOfProgram(feed, view)) {
      // the program feed draws this Output: ask it to draw once more so this canvas gets the picture too
      if (feed.dirty) {
        feed.dirty = false;
        this.program.dirty = true;
        this.program.done = null;
      }
      return;
    }
    if (this.deps.router.exporting || this.holds > 0) return;
    const id = this.feedNodeId(feed, view);
    if (!id) return;
    const graph = this.graphOf(view);
    const version = this.deps.library.version;
    const live = feed.live || this.liveSignals();
    const d = feed.done;
    if (!live && !feed.dirty && d && d.graph === graph && d.frame === this.frame && d.version === version && d.item === view.item && d.node === id) return;
    feed.dirty = false;
    const frame = this.frame;
    const spec = this.frameSpecFor(view, id);
    const full = spec.conform?.size ?? spec.canvas ?? { width: graph.project.width, height: graph.project.height };
    const proxy = spec.pixelSize ? 1 / spec.pixelSize : Math.min(1, feed.maxSide / Math.max(1, full.width, full.height));
    let res: EvalResult | null = null;
    try {
      res = await this.deps.gate.evaluateHeld({
        graph: this.stampShoot(live && this.liveIds.size ? stampLive(graph, this.liveIds, ++this.liveTick) : graph),
        node: id,
        ...(feed.port ? { port: feed.port } : {}),
        seconds: frame / graph.project.fps,
        item: view.item,
        itemCount: view.itemCount,
        proxy,
        canvas: spec.canvas,
        quality: 'preview',
      });
      const v = res.value;
      if (!isTextured(v) || !feed.on) return;
      const image: Shown = this.gpu.scoped(() => {
        let out: ImageValue | MaskValue = v;
        const cf = spec.conform;
        if (cf) out = conformImage(this.gpu, v, scaleSize(cf.size, proxy), cf.mode, cf.anchor);
        if (spec.pixelSize) out = enlargeNearest(this.gpu, out, spec.pixelSize);
        this.gpu.retain(out.texture);
        return { texture: out.texture, width: out.width, height: out.height };
      });
      try {
        this.presentFeed(feed, image);
        if (feed === this.program) this.presentTwins(feed, id, image, frame, version, view.item, graph);
      } finally {
        this.gpu.release(image.texture);
      }
      if (res.provisional?.size) this.askAgainSoon();
      else if (this.view && this.graphOf(this.view) === graph) feed.done = { graph, frame, version, item: view.item, node: id };
    } catch {
      /* the Output could not be drawn this time: the viewer reports errors for what it shows */
    } finally {
      if (res) this.deps.gate.drop(res);
    }
  }

  /** The program feed, then every node feed (no-ops when up to date). */
  private async runFeeds(): Promise<void> {
    const feeds = this.feedsOn();
    for (const f of feeds.filter((x) => x !== this.program)) await this.runFeed(f); // first: one may ask the program feed to draw again
    if (feeds.includes(this.program)) await this.runFeed(this.program);
  }

  setVolume(volume: number): void {
    this.deps.audio.setVolume(Math.min(1, Math.max(0, volume)));
  }

  async enableAudio(): Promise<void> {
    await this.startAudio();
    this.clearPending = this.liveSignals();
    this.dirty = true;
    this.kick();
    this.markChanged();
  }

  meter(nodeId: string): [number, number] | null {
    return this.deps.audio.meter(nodeId);
  }

  dispose(): void {
    this.disposed = true;
    if (this.fillTimer) clearTimeout(this.fillTimer);
    if (this.provisionalTimer) clearTimeout(this.provisionalTimer);
    this.pointerOff?.();
    this.visOff?.();
    this.visOff = null;
    if (this.liveTimer) clearInterval(this.liveTimer);
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.cache.clear();
    this.dropCapture();
    this.setShown(null);
    this.stopFeed(this.program);
    for (const f of [...this.nodeFeeds.values()]) this.stopFeed(f);
    this.freeRestoreTexture();
    this.listeners.clear();
    this.deps.audio.stop();
    try {
      this.ctx?.unconfigure();
    } catch {
      /* ignore */
    }
    this.ctx = null;
    this.canvas = null;
  }

  /* -------------------------------- internals ------------------------------ */

  /**
   * Frame to render the viewed node in. An Output node uses its own frame and conforms to it; any other node
   * uses the frame of the active output (no conform) so previews match what that output will export.
   */
  private frameSpecFor(view: View, nodeId: string | null = view.node): FrameSpec {
    const nodes = view.graph.nodes;
    const viewed = nodes.find((n) => n.id === nodeId);
    const isOutput = !!viewed && this.deps.registry.get(viewed.type)?.category === 'output';
    const source = isOutput ? viewed : view.activeOutput ? nodes.find((n) => n.id === view.activeOutput && this.deps.registry.get(n.type)?.category === 'output') : undefined;
    if (!source) return {};
    const fp = readFrameParams(source.params);
    const size = resolveFrame(view.graph.project, fp);
    const spec: FrameSpec = {};
    if (isCustomFrame(view.graph.project, size)) spec.canvas = size;
    if (fp.pixelSize > 1) spec.pixelSize = fp.pixelSize;
    if (isOutput) spec.conform = { size, mode: effectiveConform(fp), anchor: fp.conformAnchor };
    return spec;
  }

  /** Bytes of SYSTEM RAM held by the cache of rendered (packed) frames. */
  get cacheBytes(): number {
    return this.cache.bytes;
  }

  /** 'compressed' (default: exact when the picture deflates well, lossy JPEG/WebP otherwise) or 'lossless' (always exact, more RAM). */
  setCacheQuality(q: CacheQuality): void {
    if (q === this.cacheQuality) return;
    this.cacheQuality = q;
    this.cache.clear();
    this.dirty = true;
  }

  getCacheQuality(): CacheQuality {
    return this.cacheQuality;
  }

  private dropCapture(): void {
    this.capturePresenter?.dispose();
    this.capturePresenter = null;
    if (this.captureTimer) clearTimeout(this.captureTimer);
    this.captureTimer = null;
    for (const c of this.pendingCaptures) this.gpu.release(c.texture);
    this.pendingCaptures = [];
  }

  private freeRestoreTexture(): void {
    // A frame still on screen holds its own reference, so releasing ours is always right.
    if (this.restoreTex) this.gpu.release(this.restoreTex);
    this.restoreTex = null;
  }

  /** The reusable texture cached frames are decoded into, resized when the frame size changes. */
  private restoreTarget(width: number, height: number): GPUTexture {
    if (this.restoreTex && (this.restoreTex.width !== width || this.restoreTex.height !== height)) this.freeRestoreTexture();
    if (!this.restoreTex) {
      this.restoreTex = this.gpu.acquire(width, height);
      this.gpu.retain(this.restoreTex);
    }
    return this.restoreTex;
  }

  /** Decode a cached packed frame into the reusable texture. Null when it cannot be decoded (the frame is rendered instead). */
  private async restore(p: Packed): Promise<Shown | null> {
    const started = performance.now();
    try {
      const tex = this.restoreTarget(p.width, p.height);
      const device = this.gpu.device;
      if (isLossy(p)) {
        const bmp = await unpackToBitmap(p);
        try {
          await uploadExternal(device, bmp, tex, p.width, p.height);
        } finally {
          bmp.close();
        }
      } else {
        const bytes = await unpackBytes(p);
        device.queue.writeTexture({ texture: tex }, bytes as BufferSource, { bytesPerRow: p.width * 4, rowsPerImage: p.height }, [p.width, p.height]);
      }
      this.cacheStats.restored++;
      this.cacheStats.restoreMs += performance.now() - started;
      return { texture: tex, width: p.width, height: p.height };
    } catch {
      return null;
    }
  }

  /** The whole clip is saved from one run, at least as fine as playback wants it now. */
  private runDone(): boolean {
    const n = this.totalFrames;
    return this.runEnd === n - 1 && this.cache.frames.size >= n && this.runProxy >= this.fillProxy(this.frameSpecOfView()) - 1e-6;
  }

  /** Forget the saved frames and start collecting a run again. */
  private dropRun(): void {
    this.runNo++;
    this.runEnd = -1;
    this.cache.clear();
    for (const c of this.pendingCaptures.splice(0)) this.gpu.release(c.texture);
  }

  /**
   * A frame of a view that builds on its past was drawn: may it be saved? Only the first frame (a new run) or the one that goes on from
   * the run's last. Anything else moved the simulation elsewhere, so the run cannot be added to any more.
   */
  private extendRun(frame: number, proxy: number, startedOver: boolean): boolean {
    if (this.runDone()) return false;
    if (frame === 0) {
      this.dropRun();
      this.runProxy = proxy;
      this.runEnd = 0;
      return true;
    }
    const follows = this.runEnd >= 0 && !startedOver && (frame === this.runEnd || frame === this.runEnd + 1) && Math.abs(proxy - this.runProxy) < 1e-6;
    this.runEnd = follows ? frame : -1;
    return follows;
  }

  /** Remember the frame on screen for later: it is read back and packed when nothing else is going on. Latest wins. */
  private queueCapture(frame: number, image: Shown, proxy: number, key: string): void {
    if (this.cache.maxBytes <= 0) return;
    const have = this.playing ? this.cache.get(frame, proxy, proxy) : this.cache.get(frame, proxy);
    if (have) return;
    if (this.fillOn && this.playing && this.cache.has(frame, this.fillProxy(this.frameSpecOfView()))) return; // the frame at full playback size is kept
    if (this.pendingCaptures.some((c) => c.frame === frame && c.key === key && c.proxy >= proxy)) return;
    this.gpu.retain(image.texture);
    const room = this.playing ? CAPTURE_QUEUE : 1;
    while (this.pendingCaptures.length >= room) {
      this.gpu.release(this.pendingCaptures.shift()!.texture); // the oldest gives way: latest wins
      this.cacheStats.skipped++;
    }
    this.pendingCaptures.push({ run: this.runNo, frame, texture: image.texture, width: image.width, height: image.height, proxy, key, tries: 0 });
    this.scheduleCapture();
  }

  private scheduleCapture(): void {
    if (this.captureTimer || this.pendingCaptures.length === 0) return;
    this.captureTimer = setTimeout(() => {
      this.captureTimer = null;
      void this.runCapture();
    }, 25);
  }

  /** Pack a read-back frame for the cache. Lossy packing draws the texture into a canvas and lets the browser encode it: no pixel loops on the main thread. */
  private packRaw(raw: Parameters<typeof packFrame>[0], t: { texture: GPUTexture; width: number; height: number }): Promise<Packed> {
    const lossy = async (alpha: boolean) => {
      this.capturePresenter ??= new OffscreenPresenter(this.gpu, false);
      this.capturePresenter.dither = this.dither;
      return presentToBlob(this.capturePresenter, { texture: t.texture, width: t.width, height: t.height }, alpha ? 'image/webp' : 'image/jpeg', 0.97);
    };
    return packFrame(raw, t.width, t.height, this.cacheQuality, lossy);
  }

  private async runCapture(): Promise<void> {
    const job = this.pendingCaptures[0];
    if (!job || this.capturing || this.disposed) return;
    // Never compete with the render: paused, wait until the player and the GPU are idle. Playing, a heavy graph keeps the player busy
    // all the time, so the only condition is that the GPU is not running far ahead (at most one frame in flight).
    const busy = this.holds > 0 || this.deps.router.exporting || (this.playing ? this.gpu.queuedFrames > 1 : this.running || this.kickQueued || this.gpu.queuedFrames > 0);
    if (busy) {
      if (++job.tries > (this.playing ? 40 : 6)) {
        this.pendingCaptures.shift();
        this.gpu.release(job.texture);
        this.cacheStats.skipped++;
        if (this.pendingCaptures.length) this.scheduleCapture();
        return;
      }
      this.scheduleCapture();
      return;
    }
    this.pendingCaptures.shift();
    this.capturing = true;
    const started = performance.now();
    try {
      const raw = await this.gpu.readRaw({ texture: job.texture, width: job.width, height: job.height }, this.dither);
      if (job.key === this.key && job.run === this.runNo && !this.disposed) {
        const packed = await this.packRaw(raw, job);
        this.cache.setPlayhead(this.frame, this.totalFrames, this.playing);
        if (job.key === this.key && job.run === this.runNo && this.cache.put(job.frame, packed, job.proxy, packed.bytes)) {
          this.cacheStats.captured++;
          this.cacheStats.rawBytes += raw.byteLength;
          this.markChanged(); // the "cached frames" bar
        }
      }
    } catch {
      /* the cache is an optimisation */
    } finally {
      this.cacheStats.captureMs += performance.now() - started;
      this.gpu.release(job.texture);
      this.capturing = false;
      if (this.pendingCaptures.length) this.scheduleCapture();
    }
  }

  /**
   * Project switch: stop, drop every cached frame and the shown image, blank the canvas. The next `setView`
   * renders the new project from scratch.
   */
  releaseCaches(): void {
    this.pause();
    this.cache.clear();
    this.dropCapture();
    this.clearOutput();
    this.freeRestoreTexture();
    this.view = null;
    this.key = '';
    this.stillKey = '';
    this.keyDirty = true;
    this.fullReal = null;
    this.frame = 0;
    this.audioGraph = null;
    this.markChanged();
  }

  /**
   * Live pictures change without the graph changing: while a live node feeds the viewed node, keep rendering
   * while paused (at the project fps) and let stampLive() defeat the evaluation cache.
   */
  private updateLive(view: View): void {
    if (this.liveGraph !== view.graph) {
      this.liveGraph = view.graph;
      this.liveIds = liveNodeIds(view.graph, this.deps.registry);
    }
    // Stop Motion: only the selected one shows its live picture (while paused); the others show their animation and never read
    // their input, so a camera behind them is not live (and can close).
    this.shootIds = shootNodeIds(view.graph, view.selection ?? [], view.node);
    const shooting = shootingIds(view.graph, this.shootIds, !this.playing);
    this.hasLive = feedsFromLive(withoutIdleStopMotionInputs(view.graph, shooting), view.node, this.liveIds);
    this.hasHistory = feedsFromHistory(view.graph, view.node, this.deps.registry);
    this.hasShoot = this.shootIds.size > 0 && !!view.node && [...upstream(view.graph, view.node)].some((id) => this.shootIds.has(id));
    const fps = view.graph.project.fps;
    if (this.liveTimer && (!this.hasLive || this.liveFps !== fps)) {
      clearInterval(this.liveTimer);
      this.liveTimer = null;
    }
    if (this.hasLive && !this.liveTimer) {
      this.liveFps = fps;
      this.liveTimer = setInterval(() => {
        if (this.playing || this.disposed) return;
        this.dirty = true;
        this.kick();
      }, Math.max(16, 1000 / fps));
    }
    for (const f of this.feedsOn()) this.updateFeedLive(f, view);
  }

  private holds = 0;

  /** True while an export holds the player. */
  get isHeld(): boolean {
    return this.holds > 0;
  }

  /**
   * Stop rendering (and free the RAM frame cache) until the returned function is called. Exports use it so the player does not
   * evaluate, evict and recycle textures between export frames, and so its memory is free for the export.
   */
  hold(): () => void {
    this.holds++;
    this.cache.clear();
    this.dropCapture();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holds--;
      if (this.holds === 0) {
        this.tapDone = null;
        this.dirty = true;
        this.kick();
      }
    };
  }

  /** Show a GPU error (out of memory, invalid texture) in the state: a silently failed pass would otherwise look like a wrong picture. */
  reportGpuError(message: string): void {
    if (/out of memory/i.test(message) && this.oomStreak < OOM_RETRIES) {
      // Free what can be rebuilt and retry: the same frame first, then (while playing) at a lower resolution.
      this.oomStreak++;
      this.deps.memory?.relieve();
      if (this.oomStreak >= 2) {
        // a stream above the fixed quality is governed like Automatic, down to that quality
        if (this.playing && (this.proxyMode === 'auto' || (this.streamLevel() > 0 && this.ctl.proxy > this.proxyMode))) {
          this.ctl.forceLower();
          this.memoryLevel = this.ctl.proxy;
        }
        else this.proxyCap = lowerProxyCap(this.proxyCap, this.currentProxy());
      }
      this.dirty = true;
      this.kick();
      return;
    }
    // keep the first message: later ones are usually follow-ups ("texture is invalid") of the error that explains the cause
    if (this.errors.has('gpu')) return;
    this.errors = new Map([...this.errors, ['gpu', message]]);
    this.markChanged();
  }

  private oomStreak = 0;
  /** Forget an out-of-memory lowering (the user picked a quality, playback started or stopped, another project). */
  private resetMemoryCap(): void {
    this.oomStreak = 0;
    this.proxyCap = 1;
    this.memoryLevel = null;
  }
  /** Upper bound for the render resolution after repeated out-of-memory errors. */
  private proxyCap = 1;
  /** The level an out-of-memory error pushed automatic playback down to (the label says "low memory"). */
  private memoryLevel: number | null = null;

  get isPlaying(): boolean {
    return this.playing;
  }

  /** Byte budget of the RAM frame cache, in system RAM (set by the memory governor). */
  setCacheBudget(bytes: number): void {
    this.cache.setMaxBytes(bytes);
  }

  /** Drop the RAM frame cache (the shown picture stays). */
  dropFrameCache(): void {
    this.cache.clear();
  }

  /**
   * After a device loss was recovered (`Gpu.replaceDevice`): every texture handle here is invalid. Forget them, reconnect the
   * canvas to the new device and render the current view again.
   */
  onDeviceReset(): void {
    this.lostMessage = null;
    this.errors = new Map();
    this.pendingCaptures = []; // their textures belonged to the old device
    this.restoreTex = null;
    // The finished frames of Fill cache and playback are packed bytes in system memory: they do not depend on the card, so they stay
    // (a phone that loses the card in the background keeps its half-filled timeline). Only what was being drawn is dropped.
    this.fillGen++;
    this.fillFails = 0;
    this.fillFailedKey = null;
    this.fillStopped = null;
    this.shown = null;
    this.size = null;
    this.rendered = null;
    this.shownLayers = [];
    this.shownFrame = -1;
    this.snapshotPresenter = null;
    this.oomStreak = 0;
    this.proxyCap = 1;
    this.memoryLevel = null;
    const canvas = this.canvas;
    if (canvas) this.setCanvas(canvas); // configure the context with the new device
    this.keyDirty = true;
    this.dirty = true;
    this.kick();
    this.markChanged();
  }

  /** Device loss that could not be recovered: tell the user. */
  deviceLost(message: string): void {
    this.onDeviceLost(message);
  }

  /**
   * Live sound values matter only for what is being rendered: the viewed node, and the node the program feed shows. A sound tap in
   * an unrelated branch changes nothing there, so it must not stop frame caching or clear the engine (see signal-scope.ts).
   * The audio itself still starts for any tap (audioNeeded). Cached per graph / viewed node / program node.
   */
  private liveSignals(): boolean {
    return this.hasSig && this.deps.audio.running && this.signalsReachView();
  }

  private signalsReachView(): boolean {
    const view = this.view;
    if (!view) return false;
    const progIds = this.feedsOn().map((f) => this.feedNodeId(f, view));
    const prog = progIds.length ? progIds.join('|') : null;
    const c = this.sigScope;
    if (c && c.graph === view.graph && c.node === view.node && c.prog === prog) return c.value;
    let taps = this.sigTaps;
    if (!taps || taps.graph !== view.graph) taps = this.sigTaps = { graph: view.graph, ids: new Set(signalTapIds(view.graph, this.deps.registry)) };
    const value = feedsFromSignals(view.graph, view.node, taps.ids) || progIds.some((id) => feedsFromSignals(view.graph, id, taps.ids));
    this.sigScope = { graph: view.graph, node: view.node, prog, value };
    return value;
  }

  /** See needsInvalidate(): live bridge values must not be served from a cache. Call with `frame` already at its new place. */
  private signalEvent(ev: FrameEvent): void {
    if (needsInvalidate(this.liveSignals(), ev)) {
      this.clearPending = true;
      this.deps.router.flushHistory(this.frame, this.soundLoop()); // a new pass from here
    } else if (ev === 'wrap' && this.liveSignals()) this.newPassPending = true;
  }

  /** The loop length in frames that live sound history goes round, 0 = none (Loop off, or time runs on: then nothing wraps). */
  private soundLoop(): number {
    const p = this.view?.graph.project;
    return p?.loop && !this.runsOn() ? clockOf(p).loopFrames : 0;
  }

  private updateAudioInfo(graph: GraphDoc): void {
    const { audio, registry } = this.deps;
    this.hasSig = audio.hasSignals(graph, registry);
    this.deps.router.fps = graph.project.fps;
    this.setTaps(pictureTapIds(graph, registry), graph.project.fps);
    this.audioNeeded = this.hasSig || audio.hasAudio(graph, registry) || phoneAudioWired(graph) || screenAudioWired(graph) || webpageAudioWired(graph);
    this.deps.phoneAudio?.setGraph(graph);
    // nodes the browser will ask the microphone for: Microphone nodes, and a Camera In whose sound is wired
    const camHeard = (id: string) => graph.edges.some((e) => e.from.node === id && (e.from.port === 'audio' || e.from.port === 'tap'));
    this.micNodes = graph.nodes.filter((n) => !n.bypass && (n.type === 'microphone' || (n.type === 'camera-in' && camHeard(n.id)))).length;
  }

  private fps(): number {
    return this.view?.graph.project.fps ?? 24;
  }

  /** The picture taps of the graph now. One that is gone (or unwired) stops its sound. */
  private setTaps(ids: string[], fps: number): void {
    const paths = this.deps.paths;
    if (paths) {
      paths.fps = fps;
      for (const old of this.tapIds) if (!ids.includes(old)) paths.forget(old);
    }
    if (ids.length !== this.tapIds.length || ids.some((id, i) => id !== this.tapIds[i])) this.tapDone = null;
    this.tapIds = ids;
    if (!ids.length) this.tapErrors = EMPTY_ERRORS;
  }

  /**
   * Picture to sound: evaluate every picture tap for the frame on show, so its sound follows the picture (docs/ENGINE.md, "Picture to
   * sound"). The tap is stamped like a live node, so it renders again on every call even when its picture came from the cache.
   * Done once per (document, frame, media version) and only while nothing else owns the GPU.
   */
  private async runTaps(): Promise<void> {
    const view = this.view;
    const paths = this.deps.paths;
    if (!view || !paths || this.tapIds.length === 0 || this.disposed || !this.ctx) return;
    if (this.deps.router.exporting || paths.exporting || this.holds > 0) return;
    const graph = this.graphOf(view);
    const proxy = this.currentProxy();
    const version = this.deps.library.version;
    const done = this.tapDone;
    if (done && done.graph === graph && done.frame === this.frame && done.version === version && done.item === view.item && done.proxy === proxy) return;
    this.tapDone = { graph, frame: this.frame, version, item: view.item, proxy };
    const spec = this.frameSpecFor(view);
    const stamped = stampLive(graph, new Set(this.tapIds), ++this.liveTick);
    const errors = new Map<string, string>();
    for (const id of this.tapIds) {
      let res: EvalResult | null = null;
      try {
        res = await this.deps.gate.evaluateHeld({ graph: stamped, node: id, port: 'audio', seconds: this.frame / graph.project.fps, item: view.item, itemCount: view.itemCount, proxy, canvas: spec.canvas, quality: 'preview' });
        res.errors.forEach((v, k) => errors.set(k, v));
      } catch (err) {
        errors.set(id, errorMessage(err));
      } finally {
        if (res) this.deps.gate.drop(res);
      }
    }
    const had = this.tapErrors.size > 0;
    this.tapErrors = errors.size ? errors : EMPTY_ERRORS;
    if (had || errors.size) this.markChanged();
  }

  private anchorClock(): void {
    this.clockStartMs = performance.now();
    this.clockStartFrame = this.frame;
    this.lastCycle = 0;
    this.preparedPass.clear();
    this.preparedFrame = -1;
  }

  /**
   * While playing, have the first frame of every clip that starts within the next two seconds decoded before the picture gets there (opening
   * a file and seeking into it takes long enough to be seen at the cut). Asked once per pass, outside the gate: the picture never waits.
   */
  private prepareUpcoming(frame: number, cycle: number): void {
    const view = this.view;
    const { library, router } = this.deps;
    if (frame === this.preparedFrame || !view || router.exporting || !library.prepareFrame) return;
    this.preparedFrame = frame;
    const graph = this.graphOf(view);
    const ids = [view.node, view.activeOutput, ...this.feedsOn().map((f) => this.feedNodeId(f, view))].filter((id): id is string => !!id);
    const key = `${ids.join('|')}/${view.item}/${library.version}`;
    if (this.upcoming?.graph !== graph || this.upcoming.key !== key) {
      const list = upcomingMedia(graph, ids, view.item, (id) => {
        const info = library.assetInfo(id);
        return info?.kind === 'video' ? { duration: info.duration, fps: info.fps } : null;
      });
      this.upcoming = { graph, key, list };
      this.preparedPass.clear();
    }
    const list = this.upcoming.list;
    if (!list.length) return;
    const { fps, loop } = view.graph.project;
    const now = frame / fps;
    const length = this.totalFrames / fps;
    const loops = loop && !this.runsOn();
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      let wait = m.at - now;
      let pass = cycle;
      if (wait <= 0 && loops) {
        wait += length; // it comes round again after the wrap
        pass++;
      }
      if (!(wait > 0) || wait > PREPARE_AHEAD || (loops && m.at >= length) || this.preparedPass.get(i) === pass) continue;
      this.preparedPass.set(i, pass);
      const info = library.assetInfo(m.asset);
      if (!info) continue;
      const spec = this.frameSpecFor(view);
      const proxy = spec.pixelSize ? 1 / spec.pixelSize : this.currentProxy();
      library.prepareFrame(m.asset, m.seconds, mediaMaxSide(info, m.fullRes, proxy, spec.canvas ?? view.graph.project))?.catch(() => undefined);
    }
  }

  /** Turn the sound on. That takes a moment while the picture already plays, so the sound then joins where the picture is by now. */
  private async startAudio(): Promise<void> {
    await this.deps.audio.start();
    if (this.playing && !this.disposed) this.syncTransport(false, true);
  }

  /** `sync`: a loop wrap, only a real drift is corrected. `exact` (always with `sync`): the clock's own time, not rounded to a frame. */
  private syncTransport(sync = false, exact = sync): void {
    const p = this.view?.graph.project;
    if (!p) return;
    let seconds = this.frame / p.fps;
    if (exact) {
      seconds = this.clockStartFrame / p.fps + Math.max(0, performance.now() - this.clockStartMs) / 1000;
      if (p.loop && !this.runsOn()) seconds = (seconds % (this.totalFrames / p.fps)) % p.duration;
    }
    // running on: the sound does not wrap at the project length either
    this.deps.audio.setTransport({ playing: this.playing, seconds, ...(sync ? { sync } : {}), duration: this.runsOn() ? 1e7 : p.duration, loopSeconds: this.runsOn() ? 1e7 : clockOf(p).loopSeconds, loop: this.runsOn() ? false : p.loop, item: this.view?.item ?? 0 });
  }

  private tick = (now: number): void => {
    if (!this.playing || this.disposed) return;
    const p = this.view?.graph.project;
    if (p) {
      const r = this.runsOn()
        ? { frame: this.clockStartFrame + Math.floor((Math.max(0, now - this.clockStartMs) * p.fps) / 1000), cycle: 0, ended: false }
        : frameAtTime(this.clockStartFrame, now - this.clockStartMs, p.fps, this.totalFrames, p.loop);
      const wrapped = r.cycle !== this.lastCycle;
      if (wrapped) {
        this.lastCycle = r.cycle;
        this.frame = r.frame;
        this.signalEvent('wrap');
        this.syncTransport(true); // loop wrap: the audio wrapped by itself, only a real drift is corrected
        this.kick();
        this.markChanged();
      }
      if (r.ended) {
        this.frame = r.frame;
        this.playing = false;
        this.dirty = true;
        this.syncTransport();
        this.kick();
        this.markChanged();
        return;
      }
      if (this.liveSignals()) {
        this.soundHeard = true;
        this.deps.router.recordFrame(r.frame, this.soundLoop(), this.totalFrames);
      } else if (this.soundHeard) {
        this.soundHeard = false; // the sound stopped while playing (a phone call): its last loop must not play again as a ghost
        this.deps.router.flushHistory();
        this.clearPending = true;
      }
      if (r.frame !== this.frame) {
        this.frame = r.frame;
        this.kick();
        this.markChanged();
      }
      this.prepareUpcoming(r.frame, r.cycle);
    }
    this.raf = requestAnimationFrame(this.tick);
  };

  /** Start the render loop on a microtask so bursts of setView calls collapse into one pass. */
  private kick(): void {
    this.lastActivity = performance.now();
    if (this.running || this.kickQueued || this.disposed) return;
    this.kickQueued = true;
    queueMicrotask(() => {
      this.kickQueued = false;
      void this.pump();
    });
  }

  private async pump(): Promise<void> {
    if (this.running || this.disposed) return;
    this.running = true;
    try {
      for (;;) {
        if (this.redrawPending && !this.deps.router.exporting && this.holds === 0) {
          this.redrawPending = false;
          this.clearPending = true;
          this.tapDone = null;
          this.program.dirty = true;
          this.program.done = null;
          for (const f of this.nodeFeeds.values()) {
            f.dirty = true;
            f.done = null;
          }
        }
        if (this.clearPending) {
          this.clearPending = this.newPassPending = false;
          await this.deps.gate.clearEngine();
          this.cache.clear();
          this.dirty = true;
        } else if (this.newPassPending) {
          this.newPassPending = false;
          await this.deps.gate.newPass();
          this.cache.clear();
          this.dirty = true;
        }
        let job = this.nextJob();
        if (!job) {
          await this.runTaps(); // nothing more to show: now the picture taps (their sound follows this frame)
          await this.runFeeds(); // and the feeds (the program Output, Display windows), which the viewer does not have to be showing
          job = this.nextJob();
        }
        if (!job) break;
        this.fillGen++; // a real render starts: a background frame in flight gives way
        this.jobSince = performance.now();
        try {
          await this.execute(job);
        } finally {
          this.jobSince = null;
        }
        if (this.feedsOn().length) await this.runFeeds(); // while the viewer works, the stream must not starve (no-op when up to date)
      }
    } finally {
      this.running = false;
    }
  }

  private currentProxy(): number {
    const stream = this.streamLevel();
    if (this.lean && this.playing) {
      // as fine as the screen shows (rounded UP to a level, so never blurrier), never more than the picture itself; no governor
      const full = this.size ?? this.view?.graph.project;
      return Math.min(Math.max(full ? playbackProxyCap(this.viewerTarget, full) : 1, stream), this.proxyCap);
    }
    if (this.proxyMode !== 'auto') return Math.min(stream ? Math.max(this.proxyMode, this.playing ? this.ctl.proxy : stream) : this.proxyMode, this.proxyCap);
    if (this.interactiveOn) return Math.min(INTERACTIVE_PROXY, this.playing ? this.ctl.proxy : 1, this.proxyCap);
    return Math.min(this.playing ? this.ctl.proxy : 1, this.proxyCap);
  }

  private nextJob(): Job | null {
    const view = this.view;
    if (!view || this.disposed || this.lostMessage || !this.ctx) return null;
    if (this.deps.router.exporting || this.holds > 0) return null; // an export owns Host.signal / the GPU right now
    if (this.keyDirty) {
      // Only what feeds the viewed node (plus the active Output, whose frame settings size the picture) is part of the key: an edit in
      // another branch must not throw away the finished frames.
      const key = renderHash(this.graphOf(view), view.node, view.port, `${view.item}/${view.itemCount}/${this.deps.library.version}/${view.activeOutput ?? ''}${this.bgKey && view.node ? `/${this.bgKey(upstream(this.graphOf(view), view.node))}` : ''}`, view.activeOutput ? [view.activeOutput] : []);
      this.keyDirty = false;
      if (key !== this.key) {
        this.key = key;
        this.ctl.graphChanged();
        this.cache.clear();
        this.dirty = true;
      }
    }
    if (this.fullReq) {
      const r = this.fullReq;
      if (r.key === null && view.node) r.key = this.key;
      if (!view.node || this.playing || r.frame !== this.frame || r.key !== this.key) {
        this.fullReq = null;
        this.dirty = true;
        this.markChanged();
      }
    }
    if (!view.node) {
      if (this.shown || this.size) this.clearOutput();
      return null;
    }
    const spec = this.frameSpecFor(view);
    if (this.fullReq) {
      if (this.fullReq.done) return null;
      return { graph: this.graphOf(view), node: view.node, port: view.port, item: view.item, itemCount: view.itemCount, frame: this.frame, proxy: spec.pixelSize ? 1 / spec.pixelSize : 1, key: this.key, frameSpec: spec, final: true };
    }
    this.curPixel = spec.pixelSize ?? 1;
    const proxy = spec.pixelSize ? 1 / spec.pixelSize : this.currentProxy();
    const upToDate = !this.dirty && this.shown && this.shownKey === this.key && this.shownFrame === this.frame && this.shownProxy >= proxy - 1e-6;
    if (upToDate) return null;
    if (!this.dirty && this.settledKey === this.key && this.settledFrame === this.frame && this.settledProxy >= proxy - 1e-6) return null;
    return { graph: this.graphOf(view), node: view.node, port: view.port, item: view.item, itemCount: view.itemCount, frame: this.frame, proxy, key: this.key, frameSpec: spec };
  }

  /** While paused, Stop Motion nodes that may show their live picture are stamped to (see live-stamp.ts). */
  private stampShoot(graph: GraphDoc): GraphDoc {
    return this.hasShoot && !this.playing ? stampShoot(graph, this.shootIds) : graph;
  }

  private async execute(job: Job): Promise<void> {
    this.dirty = false;
    // Assume this job settles; a successful show() makes `shown` authoritative instead.
    this.settledKey = job.key;
    this.settledFrame = job.frame;
    this.settledProxy = job.proxy;
    const live = this.liveSignals() || this.hasLive || this.hasHistory || (this.hasShoot && !this.playing) || (this.lean && this.playing);
    this.cache.setPlayhead(this.frame, this.totalFrames, this.playing);
    // While playing, a frame cached at the finest playback size (filled in the background or rendered earlier) is used even when the quality
    // control has lowered the size: it costs nothing to show, and a full cache then plays at full speed and full sharpness. A lower-size
    // frame never replaces a sharper cached one (see the capture below).
    const capped = this.proxyCap < 0.999; // the graphics card ran out of memory: sharper frames are not restored then
    const fillSize = this.playing && !capped && !live && !job.final && !job.frameSpec.pixelSize ? this.fillProxy(job.frameSpec) : 0;
    // paused on a frame playback drew short of its best: not from the cache, or it would never sharpen
    // a view that builds on its past replays a complete run or nothing
    const past = this.pastKey === job.key;
    const cached = live || job.final || (!this.playing && this.plainFrames.has(job.frame)) ? undefined : past ? (this.runDone() ? this.cache.get(job.frame, 0) : undefined) : this.playing ? ((fillSize && this.cache.get(job.frame, fillSize)) || this.cache.get(job.frame, job.proxy, capped && this.playing ? job.proxy : Infinity)) : this.cache.get(job.frame, job.proxy);
    if (cached) {
      const img = await this.restore(cached.image);
      if (img) {
        if (this.keyDirty || job.key !== this.key) {
          this.markChanged();
          return;
        }
        this.show(img, job, cached.proxy, job.frameSpec.pixelSize ? 1 : cached.proxy);
        if (this.perfOn) this.notePerf(job, { evalMs: 0, decodeMs: 0, gpuWaitMs: 0, cached: true });
        return;
      }
      this.cache.clear(); // undecodable: render it again
    }
    const started = performance.now();
    const decodeBefore = this.perfOn ? perf.decode.waitMs : 0;
    const readBefore = this.perfOn ? this.deps.gate.readWaitMs : 0;
    let res: EvalResult;
    try {
      res = await this.deps.gate.evaluateHeld({
        graph: this.stampShoot(this.hasLive ? stampLive(job.graph, this.liveIds, ++this.liveTick) : job.graph),
        node: job.node,
        port: job.port,
        seconds: job.frame / job.graph.project.fps,
        item: job.item,
        itemCount: job.itemCount,
        proxy: job.proxy,
        canvas: job.frameSpec.canvas,
        quality: job.final ? 'final' : 'preview',
        asPicture: true,
        ...(this.playing && !job.final ? { playing: true } : {}),
      });
    } catch (err) {
      if (err instanceof DeviceReplacedError) {
        // the card was replaced while this was drawn: not an error of the project, `onDeviceReset` already asked for a new render
        if (job.final) this.fullReq = null;
        this.dirty = true;
        this.kick();
        return;
      }
      if (job.final) this.fullReq = null;
      this.errors = new Map([[job.node, errorMessage(err)]]);
      this.markChanged();
      return;
    }
    this.errors = res.errors;
    this.timings = res.timings;
    if (!this.keyDirty && job.key === this.key) this.noteStill(job.key, res);
    if (res.playbackOnly) this.plainFrames.add(job.frame);
    if (res.buildsOnPast && !this.keyDirty && job.key === this.key) this.pastKey = job.key;
    // A node returned a finished frame short of the one asked (a live simulation catching up): show it, never store it, ask again soon.
    const provisional = res.provisional?.size ? res.provisional : null;
    // what the node faces say: provisional notes first (a picture still being worked on), else the steady notes (`RenderCtx.note`)
    const shownNotes = provisional ?? (res.notes?.size ? res.notes : null);
    if (shownNotes || this.notes.size) this.notes = shownNotes ?? EMPTY_ERRORS;
    const evalMs = this.perfOn ? performance.now() - started : 0;
    const decodeMs = this.perfOn ? Math.min(evalMs, perf.decode.waitMs - decodeBefore) : 0;
    const readbackMs = this.perfOn ? Math.min(evalMs, this.deps.gate.readWaitMs - readBefore) : 0;
    let gpuWaitMs = 0;
    try {
    const stale = this.keyDirty || job.key !== this.key;
    const v = res.value;
    if (isTextured(v)) {
      if (stale) {
        this.markChanged();
        return;
      }
      // Conform / enlarge passes allocate temporaries: run them in a scope and retain only the final texture (the slot reference
      // for the cache / the shown image). The evaluation result itself is held by the gate until `drop` below.
      const image: Shown = this.gpu.scoped(() => {
        let shownValue: ImageValue | MaskValue = v;
        const cf = job.frameSpec.conform;
        if (cf) shownValue = conformImage(this.gpu, v, scaleSize(cf.size, job.proxy), cf.mode, cf.anchor);
        if (job.frameSpec.pixelSize) shownValue = enlargeNearest(this.gpu, shownValue, job.frameSpec.pixelSize);
        this.gpu.retain(shownValue.texture);
        return { texture: shownValue.texture, width: shownValue.width, height: shownValue.height };
      });
      try {
        this.show(image, job, job.proxy, job.frameSpec.pixelSize ? 1 : job.proxy, Object.keys(layersOf(v)) as LayerName[]);
        if (job.final) {
          if (this.fullReq) this.fullReq.done = true;
        } else if (!live && !provisional && (!res.buildsOnPast || this.extendRun(job.frame, job.proxy, !!res.startedOver))) this.queueCapture(job.frame, image, job.proxy, job.key);
      } finally {
        this.gpu.release(image.texture);
      }
      if (this.playing && !this.lean && (this.proxyMode === 'auto' || this.streamLevel() > 0) && !job.frameSpec.pixelSize) {
        // Wait for the GPU so the measurement is real and the queue cannot run away.
        const waitFrom = this.perfOn ? performance.now() : 0;
        await this.gpu.device.queue.onSubmittedWorkDone().catch(() => undefined);
        if (this.perfOn) gpuWaitMs = performance.now() - waitFrom;
        const budget = 1000 / job.graph.project.fps;
        // Only a frame drawn at the governor's own size says something about that size (not a live edit's smaller one), and none drawn
        // for a hidden page.
        if (!this.hidden && Math.abs(job.proxy - this.ctl.proxy) < 1e-6) this.ctl.report(performance.now() - started, budget, performance.now());
        if (this.memoryLevel !== null && this.ctl.proxy > this.memoryLevel + 1e-6) this.memoryLevel = null; // it climbed back
      }
      if (this.perfOn && this.playing && !job.final) this.notePerf(job, { evalMs, decodeMs, gpuWaitMs, readbackMs, nodes: res.timings, cached: false });
    } else if (!stale) {
      if (job.final) this.fullReq = null;
      this.clearOutput();
    }
    if (provisional && !stale) this.askAgainSoon();
    this.markChanged();
    } finally {
      this.deps.gate.drop(res);
    }
  }

  /** The picture on show is provisional: render the same frame again after a short rest (the card and the page get a turn in between). */
  private askAgainSoon(): void {
    if (this.provisionalTimer || this.disposed) return;
    if (this.hidden) {
      this.askedWhileHidden = true; // no drawing for a page nobody sees: asked again when it is shown
      return;
    }
    this.provisionalTimer = setTimeout(() => {
      this.provisionalTimer = null;
      if (this.disposed) return;
      this.dirty = true;
      for (const f of this.feedsOn()) f.dirty = true;
      this.kick();
    }, PROVISIONAL_REST_MS);
  }

  /** Put `image` on screen and remember what is showing. */
  /** `proxy`: what the cache/settle logic compares; `sizeProxy`: scale of the image relative to the full frame. */
  private show(image: Shown, job: Job, proxy: number, sizeProxy: number = proxy, layers: LayerName[] = []): void {
    this.oomStreak = 0;
    this.shownLayers = layers;
    this.rendered = { width: image.width, height: image.height };
    if (sizeProxy >= 0.999) this.fullReal = this.rendered;
    const full = this.fullReal ?? { width: Math.max(1, Math.round(image.width / sizeProxy)), height: Math.max(1, Math.round(image.height / sizeProxy)) };
    if (!this.size || this.size.width !== full.width || this.size.height !== full.height) {
      this.size = full;
      this.updateCeiling();
    }
    if (!this.present(image)) return;
    if (!job.port && this.view && job.node === this.view.node) {
      // the viewer shows the Output: a feed of it is the same picture (a GPU copy)
      for (const f of this.feedsOn()) {
        if (!this.feedShared(f, this.view)) continue;
        this.presentFeed(f, image);
        f.dirty = false;
      }
    }
    this.setShown(image);
    this.shownKey = job.key;
    if (job.key === this.key && !this.keyDirty) this.presents++;
    this.shownFrame = job.frame;
    this.shownProxy = proxy;
    this.fpsRing[this.fpsHead] = performance.now();
    this.fpsHead = (this.fpsHead + 1) % FPS_RING;
    this.fpsCount = Math.min(FPS_RING, this.fpsCount + 1);
    this.markChanged();
  }

  /** One frame was shown while playing: add it to the readout and count the frames the clock passed over. */
  private notePerf(job: Job, m: { evalMs: number; decodeMs: number; gpuWaitMs: number; readbackMs?: number; nodes?: ReadonlyMap<string, number>; cached: boolean }): void {
    if (!this.playing) return;
    const n = this.totalFrames;
    if (this.lastPerfFrame >= 0 && n > 0) {
      const gap = (((job.frame - this.lastPerfFrame) % n) + n) % n;
      if (gap > 1) this.agg.skipped += gap - 1;
      if (gap > n / 2) this.agg.orderErrors++; // went backwards
    }
    this.lastPerfFrame = job.frame;
    if (m.cached) {
      this.agg.cachedShown++;
      if (Math.abs(this.shownProxy - job.proxy) > 1e-6) this.agg.cachedWrongSize++;
    }
    this.agg.add({ at: performance.now(), evalMs: m.evalMs, decodeMs: m.decodeMs, drawMs: this.lastDrawMs, gpuWaitMs: m.gpuWaitMs, readbackMs: m.readbackMs, nodes: m.nodes, cached: m.cached });
  }

  private setShown(img: Shown | null): void {
    if (this.shown === img) return;
    if (img) this.gpu.retain(img.texture);
    if (this.shown) this.gpu.release(this.shown.texture);
    this.shown = img;
  }

  private present(img: Shown): boolean {
    const canvas = this.canvas;
    const ctx = this.ctx;
    if (!canvas || !ctx) return false;
    try {
      if (canvas.width !== img.width || canvas.height !== img.height) {
        canvas.width = img.width;
        canvas.height = img.height;
      }
      // The backing store is the rendered size; CSS shows it at the full-resolution size so the proxy is invisible.
      if (this.size) {
        canvas.style.width = `${this.size.width}px`;
        canvas.style.height = `${this.size.height}px`;
      }
      const from = this.perfOn ? performance.now() : 0;
      this.gpu.blit(img, ctx.getCurrentTexture(), true, this.dither);
      if (this.perfOn) this.lastDrawMs = performance.now() - from;
      return true;
    } catch (err) {
      this.errors = new Map([['canvas', errorMessage(err)]]);
      return false;
    }
  }

  private clearOutput(): void {
    this.setShown(null);
    this.size = null;
    this.rendered = null;
    this.shownLayers = [];
    this.shownFrame = -1;
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const enc = this.gpu.device.createCommandEncoder();
      enc
        .beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] })
        .end();
      this.gpu.device.queue.submit([enc.finish()]);
    } catch {
      /* nothing to clear */
    }
  }

  private onDeviceLost(message: string): void {
    this.lostMessage = `The GPU device was lost (${message || 'unknown reason'}). Reload the page to continue.`;
    this.playing = false;
    this.deps.library.playing = false;
    cancelAnimationFrame(this.raf);
    this.errors = new Map([['device', this.lostMessage]]);
    this.markChanged();
  }

  /* -------------------------------- Fill cache ----------------------------- */

  private frameSpecOfView(): FrameSpec {
    return this.view ? this.frameSpecFor(this.view) : {};
  }

  /**
   * The size background frames are drawn at: the finest size playback replays at (the playback ceiling, never an adaptively lowered
   * size), or the forced / pixel-grid size. Playback only replays cached frames of exactly the size it renders.
   */
  private fillProxy(spec: FrameSpec): number {
    if (spec.pixelSize) return 1 / spec.pixelSize;
    if (this.proxyMode !== 'auto') return Math.min(this.streamLevel() ? Math.max(this.proxyMode, this.ctl.ceiling) : this.proxyMode, this.proxyCap);
    return Math.min(this.ctl.ceiling, this.proxyCap);
  }

  /** Why frames cannot be cached for this view right now (plain words), or null. Same conditions the capture path uses. */
  private fillBlocked(): string | null {
    const view = this.view;
    if (!view || !view.node) return 'There is nothing to show yet.';
    if (this.lostMessage) return 'The graphics card was lost. Reload the page.';
    if (this.lean) return 'Not while a game is playing.';
    if (this.runsOn()) return 'Time keeps going here, so frames never repeat and cannot be saved.';
    if (this.liveSignals() || this.hasLive || this.hasShoot) return 'This picture uses a live source (camera or sound) that changes all the time, so its frames cannot be saved.';
    if (this.fillFailedKey === this.key) return 'This view has no picture to save.';
    return null;
  }

  /** The view is one picture on every frame (the engine found nothing in it that depends on time): nothing to cache. */
  private fillStill(): boolean {
    const view = this.view;
    if (!view || !view.node) return false;
    return !this.keyDirty && this.stillKey !== '' && this.stillKey === this.key;
  }

  /** Remember (sticky, per view key) what the player's own render of the view found: still, or not. Other evaluations never change it. */
  private noteStill(key: string, res: EvalResult): void {
    if (res.still) this.stillKey = key;
    else if (this.stillKey === key) this.stillKey = '';
  }

  private stillFrames(): ReadonlySet<number> {
    const n = this.totalFrames;
    if (this.stillSet?.size !== n) this.stillSet = new Set(Array.from({ length: n }, (_, i) => i));
    return this.stillSet;
  }
  private stillSet: Set<number> | null = null;

  private fillPlanNow() {
    const proxy = this.fillProxy(this.frameSpecOfView());
    const past = this.pastKey !== '' && this.pastKey === this.key;
    const done = past && this.runDone();
    const plan = planFill({
      total: this.totalFrames,
      // (a run is filled from the first frame on, whatever the playhead is)
      from: past ? 0 : this.playing ? this.frame + 1 : this.frame,
      has: past ? (f) => done || f <= this.runEnd : (f) => this.cache.has(f, proxy),
      bytes: this.cache.bytes,
      maxBytes: this.cache.maxBytes,
    });
    return { proxy, plan };
  }

  /** The cache is full for this view and limit (cleared again when the view, the limit changes or the cache is emptied). */
  private fillIsStopped(): boolean {
    const st = this.fillStopped;
    if (!st) return false;
    if (st.key !== this.key || st.maxBytes !== this.cache.maxBytes || this.cache.frames.size < st.fit * 0.9) this.fillStopped = null;
    return !!this.fillStopped;
  }

  private fillInfo(): FillCacheInfo {
    const total = this.totalFrames;
    if (!this.fillOn) return { on: false, state: 'off', cached: this.cache.frames.size, total, why: '' };
    const why = this.fillBlocked();
    if (why) return { on: true, state: 'unavailable', cached: 0, total, why };
    if (this.fillStill()) return { on: true, state: 'done', cached: total, total, why: FILL_STILL, still: true };
    const { plan } = this.fillPlanNow();
    if (plan.kind === 'done') return { on: true, state: 'done', cached: plan.cached, total, why: '' };
    const full = plan.kind === 'full' || this.fillIsStopped();
    const slow = !full && this.playing && performance.now() - this.fillSlowAt < 2 * FILL_STARVED_MS;
    const busy = !full && !!this.bgBusy?.();
    return { on: true, state: full ? 'full' : 'filling', cached: plan.cached, total, why: full ? '' : this.hidden ? FILL_WAITING_HIDDEN : busy ? FILL_WAITING_JOB : slow ? FILL_WAITING_PLAYING : this.fillNote(plan.cached) };
  }

  /** Plain words for what Fill cache is doing or waiting for right now (so it never looks like nothing is happening). */
  private fillNote(cached: number): string {
    if (this.playing && this.pastKey === this.key) return 'This picture builds on the frames before it: pause to cache all of it in one pass.';
    if (this.fillFails > 0) return 'One frame did not draw, trying again.';
    if (this.fillBusy || this.fillStore) return cached === 0 ? 'Drawing the first frame. A heavy picture can take a few seconds per frame.' : '';
    if (this.playing) return '';
    if (this.dragging()) return 'Waiting until you let go.';
    if (this.running || this.kickQueued || this.dirty || this.keyDirty || this.fullReq) return 'Waiting for the picture to finish drawing.';
    if (this.deps.router.exporting || this.holds > 0) return 'Waiting for the export to finish.';
    return '';
  }

  private watchPointers(): void {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const down = () => {
      this.pointers++;
      this.pointerStamp = performance.now();
      this.lastActivity = this.pointerStamp;
    };
    const up = () => {
      this.pointers = Math.max(0, this.pointers - 1);
      this.lastActivity = performance.now();
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    this.pointerOff = () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
  }

  /** Somebody is dragging (a slider, the scrub bar, a node): background work waits. */
  private dragging(): boolean {
    return this.pointers > 0 && performance.now() - this.pointerStamp < POINTER_STALE_MS;
  }

  /**
   * Is there room for `estimateMs` of background GPU work right now? Never while exporting, held, dragging or while the player still has
   * something to draw. Paused: also quiet for a moment. Playing: the frame on screen is the one the clock wants and the next one is due
   * later than the job would take (with a margin), or the job has waited so long (`waitedMs`, see `STARVED_WAIT_MS`) that it goes
   * anyway between two frames: on a slow graphics card there is never room, and playback skipping a frame now and then beats a job
   * that never finishes. Fill cache does not pass a wait, so it keeps the strict rule.
   */
  private hasSpare(estimateMs: number, waitedMs = 0): boolean {
    if (this.hidden) return false;
    if (this.disposed || this.holds > 0 || this.deps.router.exporting || this.lostMessage || !this.view) return false;
    if (this.dragging()) return false;
    if (this.running || this.kickQueued || this.dirty || this.keyDirty || this.fullReq || this.clearPending || this.newPassPending) return false;
    if (this.gpu.queuedFrames > 0 || (this.capturing && !(this.fillStoring && !this.playing))) return false;
    const now = performance.now();
    if (!this.playing) return this.pendingCaptures.length === 0 && now - this.lastActivity >= QUIET_MS;
    if (this.shownKey !== this.key || this.shownFrame !== this.frame) return false;
    const fps = this.fps();
    const elapsed = Math.max(0, now - this.clockStartMs);
    const due = this.clockStartMs + (Math.floor((elapsed * fps) / 1000) + 1) * (1000 / fps);
    return spareWhilePlaying(due - now, estimateMs, waitedMs);
  }

  private scheduleFill(delay: number): void {
    if (!this.fillOn || this.disposed) return;
    if (this.fillTimer) clearTimeout(this.fillTimer);
    this.fillTimer = setTimeout(() => {
      this.fillTimer = null;
      void this.fillStep();
    }, delay);
  }

  /** One round of Fill cache: draw the next missing frame if there is spare time, then come back (yielding to the browser in between). */
  private async fillStep(): Promise<void> {
    if (!this.fillOn || this.disposed || this.fillBusy) return;
    let next = 400;
    try {
      // never before the first picture is on screen: a heavy view must show one frame before it is asked for 150 more
      if (this.hidden) next = 1000;
      else if (this.shown && this.fillBlocked() === null && !this.fillStill() && !this.fillIsStopped() && !this.bgBusy?.()) {
        next = this.playing ? 6 : 60;
        // While playing on a slow card there is never spare time: after a long wait one frame is let in (the same rule background jobs use,
        // only slower), so filling still moves; the line beside the switch says what is going on meanwhile.
        const now = performance.now();
        if (!this.playing) this.fillStarvedSince = null;
        const waited = this.fillStarvedSince === null ? 0 : now - this.fillStarvedSince;
        const pushed = waited >= FILL_STARVED_MS;
        if (this.hasSpare(this.fillEstimate, pushed ? STARVED_WAIT_MS : 0)) {
          this.fillStarvedSince = null;
          if (pushed) this.fillSlowAt = now;
          const past = this.pastKey === this.key;
          // playing draws the frames in order itself; a background frame in between would break the run
          if (past && this.playing) {
            next = 400;
            return;
          }
          // a run that was broken off, or saved at another size, cannot be added to: begin again at the first frame
          if (past && !this.runDone() && !this.fillStore && !this.capturing && this.pendingCaptures.length === 0) {
            const size = this.fillProxy(this.frameSpecOfView());
            if (this.cache.frames.size !== this.runEnd + 1 || (this.runEnd >= 0 && Math.abs(this.runProxy - size) > 1e-6)) this.dropRun();
          }
          const { plan, proxy } = this.fillPlanNow();
          if (plan.kind === 'next' && this.fillStore && plan.frame === this.fillStoreFrameNo) {
            await this.fillStore; // that frame is still being stored: look again afterwards
            next = 0;
          } else if (plan.kind === 'next') {
            this.fillBusy = true;
            if (plan.cached === 0) this.markChanged(); // "Drawing the first frame"
            const drawn = performance.now();
            await this.fillOne(plan.frame, proxy);
            next = fillRestMs(performance.now() - drawn, this.playing); // idle gaps for the card between background frames
          } else next = 400;
        } else if (this.playing && this.fillStarvedSince === null) this.fillStarvedSince = now;
      }
    } catch {
      this.fillFails++;
    } finally {
      this.fillBusy = false;
      this.scheduleFill(next);
    }
  }

  /**
   * Draw one frame of the viewed node at `proxy` and keep it in the cache. Nothing on screen changes and the playhead stays where it
   * is. The result is dropped when the user did anything meanwhile (a real render started) or the view changed.
   */
  private async fillOne(frame: number, proxy: number): Promise<void> {
    const view = this.view;
    if (!view?.node) return;
    const gen = this.fillGen;
    const key = this.key;
    const graph = this.graphOf(view);
    const spec = this.frameSpecFor(view);
    const stale = () => gen !== this.fillGen || key !== this.key || this.keyDirty || this.disposed || !this.fillOn;
    const started = performance.now();
    let res: EvalResult | null = null;
    let image: Shown | null = null;
    try {
      res = await this.deps.gate.evaluateHeld({
        graph,
        node: view.node,
        port: view.port,
        seconds: frame / graph.project.fps,
        item: view.item,
        itemCount: view.itemCount,
        proxy,
        canvas: spec.canvas,
        quality: 'preview',
        asPicture: true,
      });
      if (stale()) return;
      this.noteStill(key, res);
      if (res.provisional?.size) {
        // a simulation (or a raytraced picture) still catching up: not this frame yet, nothing is stored; the next round asks for the same frame again.
        // The drawing took time all the same: the estimate (is there spare time?) stays honest.
        this.fillEstimate = updateEstimate(this.fillEstimate, performance.now() - started);
        return;
      }
      const v = res.value;
      if (!isTextured(v)) {
        if (++this.fillFails >= 2) this.fillFailedKey = key;
        return;
      }
      image = this.gpu.scoped(() => {
        let out: ImageValue | MaskValue = v;
        const cf = spec.conform;
        if (cf) out = conformImage(this.gpu, v, scaleSize(cf.size, proxy), cf.mode, cf.anchor);
        if (spec.pixelSize) out = enlargeNearest(this.gpu, out, spec.pixelSize);
        this.gpu.retain(out.texture);
        return { texture: out.texture, width: out.width, height: out.height };
      });
      await this.gpu.device.queue.onSubmittedWorkDone().catch(() => undefined);
      this.fillEstimate = updateEstimate(this.fillEstimate, performance.now() - started);
      if (stale()) return;
      // The packer is shared: wait for the previous frame's store (paused, it ran while this frame was drawn), then take it.
      if (this.fillStore) await this.fillStore;
      if (stale() || this.capturing) return;
      if (res.buildsOnPast) {
        // the first round only finds out that this view builds on its past: its run begins at frame 0
        this.pastKey = key;
        if (!this.extendRun(frame, proxy, !!res.startedOver)) return;
      }
      this.capturing = true;
      this.fillStoring = true;
      const tex = image;
      image = null; // the store below releases it
      const store = this.fillStoreFrame(frame, proxy, tex, key, stale).finally(() => {
        this.fillStoring = false;
        this.capturing = false;
        if (this.fillStore === store) this.fillStore = null;
        if (this.pendingCaptures.length) this.scheduleCapture();
      });
      this.fillStore = store;
      this.fillStoreFrameNo = frame;
      // Playing: strictly one thing at a time (playback comes first). Paused: the next frame is drawn while this one is read back and packed.
      if (this.playing) await store;
    } catch (err) {
      // The card was replaced while this frame was drawn: not the picture's fault. The next round draws it again on the new card.
      if (err instanceof DeviceReplacedError) return;
      if (++this.fillFails >= 3) this.fillFailedKey = key;
    } finally {
      if (image) this.gpu.release(image.texture);
      if (res) this.deps.gate.drop(res);
    }
  }

  /** Read back, pack and store one drawn frame; releases `image`. Never throws. */
  private async fillStoreFrame(frame: number, proxy: number, image: Shown, key: string, stale: () => boolean): Promise<void> {
    try {
      const raw = await this.gpu.readRaw({ texture: image.texture, width: image.width, height: image.height }, this.dither);
      if (stale()) return;
      const packed = await this.packRaw(raw, image);
      if (stale()) return;
      const had = this.cache.frames.has(frame);
      const before = this.cache.frames.size;
      this.cache.setPlayhead(this.frame, this.totalFrames, this.playing);
      const ok = this.cache.put(frame, packed, proxy, packed.bytes, true);
      // Anything evicted to make room means the limit is reached: stop instead of filling and evicting for ever.
      if (!ok || this.cache.frames.size < before + (had ? 0 : 1)) this.fillStopped = { key, maxBytes: this.cache.maxBytes, fit: this.cache.frames.size };
      this.fillFails = 0;
      this.cacheStats.captured++;
      this.markChanged();
    } catch {
      if (++this.fillFails >= 3) this.fillFailedKey = key;
    } finally {
      this.gpu.release(image.texture);
    }
  }

  /* ------------------------------ notifications ---------------------------- */

  /** At most one notification per animation frame. */
  private markChanged(): void {
    if (this.notifyQueued || this.listeners.size === 0) return;
    this.notifyQueued = true;
    const fire = () => {
      this.notifyQueued = false;
      if (this.disposed) return;
      const state = this.buildState();
      for (const l of this.listeners) l(state);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(fire);
    else setTimeout(fire, 16);
  }

  private measuredFps(): number {
    const now = performance.now();
    let n = 0;
    for (let i = 0; i < this.fpsCount; i++) if (now - this.fpsRing[i] <= 1000) n++;
    return n;
  }

  private buildState(): PlayerState {
    const fps = this.fps();
    const shown = this.shown ? this.shownProxy : this.currentProxy();
    // a fixed quality the stream overrides is explained like Automatic, not as "your choice"
    const overridden = this.proxyMode !== 'auto' && this.streamLevel() > 0 && Math.abs(shown - this.proxyMode) > 1e-6;
    return {
      playing: this.playing,
      seconds: this.frame / fps,
      frame: this.frame,
      totalFrames: this.totalFrames,
      measuredFps: this.measuredFps(),
      proxy: shown,
      proxyReason: previewReason({
        shown,
        mode: overridden ? 'auto' : this.proxyMode,
        deviceDefault: this.proxyFromDevice,
        ceiling: this.ctl.ceiling,
        memoryCap: this.proxyCap,
        memoryLevel: this.memoryLevel,
        playing: this.playing,
        live: this.interactiveOn,
        lean: this.lean,
        pixelSize: this.curPixel,
      }),
      fullRes: this.fullReq ? (this.fullReq.done ? 'shown' : 'rendering') : 'off',
      cachedFrames: this.fillStill() ? this.stillFrames() : this.cache.frames,
      fillCache: this.fillInfo(),
      viewStill: this.fillStill(),
      notes: this.notes,
      errors: this.tapErrors.size ? new Map([...this.errors, ...this.tapErrors]) : this.errors,
      timings: this.timings,
      imageSize: this.size,
      renderedSize: this.rendered,
      shownLayers: this.shownLayers,
      pixelSize: this.curPixel,
      memoryCap: this.proxyCap < 0.999 ? this.proxyCap : undefined,
      memory: this.deps.memory?.snapshot() ?? { allocatedBytes: this.gpu.allocatedBytes, budgetBytes: 0, pressure: 'ok' },
      audio: { needed: this.audioNeeded, running: this.deps.audio.running, interrupted: this.deps.audio.wasStarted && !this.deps.audio.running, micNodes: this.micNodes, micState: this.deps.audio.micState?.() ?? 'off' },
    };
  }
}
