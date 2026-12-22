import type { PreviewReason } from '../../io/preview-reason';
import { createStore, type Store } from './createStore';
import type { Io, PlayerState } from '../../io/api';
import type { FillCacheInfo } from '../../io/fill-cache';
import type { LayerName } from '../../engine/types';

/**
 * The slow-moving part of player state, exposed to React. Per-frame values (time, frame, cache)
 * are NOT here: transport components read them imperatively from `io.player`.
 */
export interface PlayerSlice {
  playing: boolean;
  errors: ReadonlyMap<string, string>;
  /** Nodes showing a finished but not final picture (a simulation catching up): node id → note for the node's face. */
  notes: ReadonlyMap<string, string>;
  timings: ReadonlyMap<string, number>;
  fps: number;
  proxyPct: number;
  proxyReason: PreviewReason | null;
  /** The last reduced preview scale (percent) seen while the preview was below 100 %, or null if none yet. "Keep this look" uses it when the preview is at 100 % because playback stopped. */
  lastProxyPct: number | null;
  fullRes: 'off' | 'rendering' | 'shown';
  /** Output pixel size in effect (1 = off): the preview scale readout is not a playback proxy then. */
  pixelSize: number;
  /** Percent the graphics card forced the preview down to after running out of memory, or null. */
  memoryCapPct: number | null;
  /** The graphics memory budget cannot hold what a picture needs. */
  memoryFull: boolean;
  imageSize: { width: number; height: number } | null;
  /** layers the picture on show carries (empty = none) */
  layers: readonly LayerName[];
  totalFrames: number;
  /** "Fill cache" switch and progress. */
  fillCache: FillCacheInfo;
  /** The viewed picture does not depend on time (see PlayerState.viewStill): the wires have nothing to show as live. */
  viewStill: boolean;
  audio: { needed: boolean; running: boolean; interrupted: boolean; micNodes: number; micState: 'off' | 'opening' | 'ready' | 'blocked' | 'unavailable' };
}

const NO_LAYERS: readonly LayerName[] = [];
const sameList = (a: readonly string[], b: readonly string[] | undefined): boolean => a.length === (b?.length ?? 0) && a.every((x, i) => x === b![i]);

const FILL_OFF: FillCacheInfo = { on: false, state: 'off', cached: 0, total: 1, why: '' };

/** Longest wait between two publishes of the per-node speed numbers while playing. */
const TIMINGS_EVERY_MS = 250;

const EMPTY: ReadonlyMap<string, never> = new Map<string, never>();

function sameFill(a: FillCacheInfo, b: FillCacheInfo): boolean {
  return a.on === b.on && a.state === b.state && a.cached === b.cached && a.total === b.total && a.why === b.why;
}

function sameMap<V>(a: ReadonlyMap<string, V>, b: ReadonlyMap<string, V>): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return true;
}

export function createPlayerStore(io: Io): Store<PlayerSlice> {
  const store = createStore<PlayerSlice>({
    playing: false,
    errors: EMPTY,
    notes: EMPTY,
    timings: EMPTY,
    fps: 0,
    proxyPct: 100,
    proxyReason: null,
    lastProxyPct: null,
    fullRes: 'off',
    pixelSize: 1,
    memoryCapPct: null,
    memoryFull: false,
    imageSize: null,
    layers: NO_LAYERS,
    totalFrames: 1,
    fillCache: FILL_OFF,
    viewStill: false,
    audio: { needed: false, running: false, interrupted: false, micNodes: 0, micState: 'off' },
  });
  // Speed numbers change every frame while playing; publish them to the UI at most 4 times a second.
  // The newest set waits in `pending` and is flushed by a timer, or at once when playback stops.
  let pending: ReadonlyMap<string, number> | null = null;
  let lastFlush = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    if (timer !== null) { clearTimeout(timer); timer = null; }
    if (!pending) return;
    const cur = store.get();
    const t = pending;
    pending = null;
    lastFlush = Date.now();
    if (!sameMap(cur.timings, t)) store.set({ ...cur, timings: t });
  };
  const apply = (s: PlayerState) => {
    const cur = store.get();
    const fresh = new Map<string, number>();
    for (const [k, v] of s.timings) fresh.set(k, Math.round(v * 10) / 10);
    let timings: ReadonlyMap<string, number> = sameMap(cur.timings, fresh) ? cur.timings : fresh;
    if (s.playing && cur.playing && timings !== cur.timings && Date.now() - lastFlush < TIMINGS_EVERY_MS) {
      pending = fresh;
      if (timer === null) timer = setTimeout(flush, TIMINGS_EVERY_MS - (Date.now() - lastFlush));
      timings = cur.timings;
    } else {
      pending = null;
      if (timer !== null) { clearTimeout(timer); timer = null; }
      if (timings !== cur.timings) lastFlush = Date.now();
    }
    const next: PlayerSlice = {
      playing: s.playing,
      errors: sameMap(cur.errors, s.errors) ? cur.errors : new Map(s.errors),
      notes: sameMap(cur.notes, s.notes ?? EMPTY) ? cur.notes : new Map(s.notes),
      timings,
      fps: Math.round(s.measuredFps),
      proxyPct: Math.round(s.proxy * 100),
      proxyReason: s.proxyReason ?? null,
      lastProxyPct: s.proxy < 0.995 && s.pixelSize <= 1 ? Math.round(s.proxy * 1000) / 10 : cur.lastProxyPct,
      fullRes: s.fullRes ?? 'off',
      pixelSize: s.pixelSize,
      memoryCapPct: s.memoryCap === undefined ? null : Math.round(s.memoryCap * 100),
      memoryFull: s.memory?.full ?? false,
      imageSize:
        cur.imageSize && s.imageSize && cur.imageSize.width === s.imageSize.width && cur.imageSize.height === s.imageSize.height
          ? cur.imageSize
          : s.imageSize,
      layers: sameList(cur.layers, s.shownLayers) ? cur.layers : [...(s.shownLayers ?? [])],
      totalFrames: s.totalFrames,
      fillCache: sameFill(cur.fillCache, s.fillCache) ? cur.fillCache : { ...s.fillCache },
      viewStill: !!s.viewStill,
      audio:
        cur.audio.needed === s.audio.needed && cur.audio.running === s.audio.running && cur.audio.interrupted === s.audio.interrupted && cur.audio.micNodes === s.audio.micNodes && cur.audio.micState === s.audio.micState
          ? cur.audio
          : { needed: s.audio.needed, running: s.audio.running, interrupted: s.audio.interrupted, micNodes: s.audio.micNodes, micState: s.audio.micState },
    };
    if (
      next.playing !== cur.playing ||
      next.errors !== cur.errors ||
      next.notes !== cur.notes ||
      next.timings !== cur.timings ||
      next.fps !== cur.fps ||
      next.proxyPct !== cur.proxyPct ||
      next.proxyReason !== cur.proxyReason ||
      next.lastProxyPct !== cur.lastProxyPct ||
      next.fullRes !== cur.fullRes ||
      next.pixelSize !== cur.pixelSize ||
      next.memoryCapPct !== cur.memoryCapPct ||
      next.memoryFull !== cur.memoryFull ||
      next.imageSize !== cur.imageSize ||
      next.layers !== cur.layers ||
      next.totalFrames !== cur.totalFrames ||
      next.fillCache !== cur.fillCache ||
      next.viewStill !== cur.viewStill ||
      next.audio !== cur.audio
    ) {
      store.set(next);
    }
  };
  apply(io.player.getState());
  io.player.subscribe(apply);
  return store;
}
