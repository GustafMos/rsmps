/**
 * The page side of a live export: the real engine draws the graph's output into a canvas each frame at the page's own size.
 * The project size follows the canvas shape (long side capped), steps down when frames are slow and up again when there is
 * room. Nothing waits for the graphics card; until the first frame is ready the still under the canvas is what shows.
 */
import './gpu-constants';
import { Engine } from '../engine/engine';
import type { Registry } from '../engine/define';
import { Gpu } from '../engine/gpu/gpu';
import { setLightDevice, setLivePage } from '../engine/lib/device-class';
import { parseLengths } from '../engine/lib/road/scene';
import { mediaMaxSide } from '../engine/lib/media-time';
import type { GraphDoc, ImageValue } from '../engine/types';
import { liveNodeIds, stampLive } from '../io/live-stamp';
import { LiveHost } from './host';
import { mediaLists, preloadPlan, type MediaList } from './media-plan';
import { Visitor } from './input';
import { longestStep, Pace, Refresh } from './pace';
import { mountReport } from './report';
import { coverPoint, hitSpot, inQuad, itemBox, type ItemBox, type Spot } from './spots';
import type { MediaEntry } from './media';
import type { ShaderBook } from './shader-book';
import { createLiveDevice } from './webgl-device';

export interface LiveData {
  graph: GraphDoc;
  /** The node whose picture the page shows. */
  output: string;
  port?: string;
  sections: number;
  media: MediaEntry[];
  /** The pictures the first frame is made of, in the order it asks for them. */
  first?: string[];
  /** One file with the tiny pictures that are not inside the page, by id; fetched after the first picture. */
  smalls?: string;
  /** Longest side of the picture in texels, on a computer and on a phone (a phone is sized by its points first). */
  maxSide?: number;
  phoneSide?: number;
  /** Sections per second while nothing is touched. */
  autoFall?: number;
}

export interface LiveRun {
  /** One section on (1) or back (-1). */
  turn(dir: number): void;
  /** Set when the page moves step by step: the progress at which it rests. */
  stepAt?: number;
  /** Moves Roam: the position says what is open, -1 nothing. */
  free?: boolean;
  /** Sideways counts: the page turns up and down, and its arrow buttons say so. */
  upDown?: boolean;
  visitor: Visitor;
  /** How many sections the fall goes through (or round). */
  sections: number;
  /** Where the picture's item stands in the window, for the words that ride on it. */
  box(item: number): ItemBox | null;
  /** The four corners of a thing of the picture, in window pixels. */
  quad(item: number): number[] | null;
  /** What the picture is doing: how far a project is open, sections per second, and the thing under the mouse. */
  input: { open: number; speed: number; hover: number };
  /** Stand still while a page is open over the picture; nothing is drawn unless something changes. */
  pause(on: boolean): void;
  /** Numbers for tests and for a look in the console. */
  state: { frames: number; firstFrameMs: number | null; scale: number; width: number; height: number; position: number; frameMs: number; draws: number; settled: number; error: string | null };
  /**
   * Stand at this position at full size; `state.settled` counts pictures drawn with everything loaded. With `seconds` time stands
   * still too (pictures that can be compared), with null it runs on (what a picture costs).
   */
  hold(position: number, seconds: number | null): void;
  stop(): void;
}

/** A phone draws this many picture pixels per CSS pixel when it can. */
const PHONE_RATIO = 1.75;
/** The least picture pixels per CSS pixel that still look good, and the least at all (only while still slow at the first). */
const GOOD_RATIO = { phone: 1.3, computer: 0.75 };
const LEAST_RATIO = { phone: 1, computer: 0.5 };
/** Pictures the graphics card may have on its hands: more only adds delay. */
const QUEUED = 2;

export async function startLive(canvas: HTMLCanvasElement, data: LiveData, book: ShaderBook, registry: Registry, onShown: () => void, onLost: () => void): Promise<LiveRun | null> {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const phone = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;
  setLightDevice(phone);
  const device = createLiveDevice(gl, { program: (key) => book[key] });
  setLivePage(device, true);
  device.warm(Object.values(book));
  const gpu = new Gpu(device);
  gpu.limits.idleBytes = (phone ? 96 : 192) * 1024 * 1024;
  gpu.limits.scratchBytes = (phone ? 96 : 128) * 1024 * 1024;
  const host = new LiveHost(gpu, data.media);
  if (data.first) host.prefetch(data.first);
  await device.compiled();
  host.budget = (phone ? 192 : 384) * 1024 * 1024;
  const lists = mediaLists(data.graph);
  // on a metered or slow line nothing beyond the next section is fetched
  const line = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  const farthest = line?.saveData || /(^|-)(2g|3g)$/.test(line?.effectiveType ?? '') ? 1 : 2;
  /** How many sections ahead may be fetched: nothing before the first picture, then more as the visitor stays and moves. */
  let reach = -1;
  /** Pictures whose full file may be fetched now, and all pictures that lists hand out. */
  let allowed = new Set<string>();
  const inLists = new Set(lists.flatMap((l) => l.assets));
  host.mayUpgrade = (id) => reach >= 0 && (!inLists.has(id) || allowed.has(id));
  for (const list of lists) if (list.depth) for (const id of list.assets) host.depthIds.add(id);
  const engine = new Engine(gpu, registry, host);
  engine.cacheBudget = (phone ? 128 : 256) * 1024 * 1024;
  // how the page moves by itself is set on its Page Input node; the export may override the speed
  const def = registry.get('page-input');
  const own = data.graph.nodes.find((n) => n.type === 'page-input')?.params ?? {};
  const setting = <T,>(name: string, fallback: T) => (own[name] ?? def?.params[name]?.default ?? fallback) as T;
  const moves = setting<string>('moves', 'fall');
  const momentum = moves === 'fall' && setting<string>('feel', 'gentle') === 'momentum';
  const snap = momentum && setting('snap', false);
  const lengths = parseLengths(String(setting('lengths', '')));
  const visitor = new Visitor({
    sections: Math.max(1, data.sections),
    autoFall: data.autoFall ?? setting('autoFall', 0.05),
    step: moves === 'step',
    moves,
    momentum,
    snap,
    lengths: lengths.length ? lengths : undefined,
    parkAt: setting('parkAt', -1),
    tilt: setting('tilt', true),
    advance: setting('advance', 0),
    throwDrag: setting('throwDrag', 2.7),
    throwMost: setting('throwMost', 14),
    throwStiff: setting('throwStiff', 6),
    wheelPush: setting('wheelPush', 0.034),
    dragSpan: setting('dragSpan', 0.28),
    dragAxis: setting<'both' | 'up' | 'locked'>('dragAxis', 'both'),
    dragBy: setting<'height' | 'width'>('dragBy', 'height'),
    tapFront: setting('tapFront', false),
    tapOpens: setting('tapOpens', false),
    pinch: setting<'move' | 'zoom' | 'off'>('pinch', 'move'),
    lookSwipe: setting('lookSwipe', false),
    headTurn: setting('headTurn', false),
    upForward: setting('upForward', false),
    stay: setting('stay', false),
    hold: setting('hold', 0),
    tour: String(setting('tour', '')).split(/[\s,]+/).filter(Boolean).map(Number).filter((v) => v >= 0 && v < data.sections),
    tourEvery: setting('tourEvery', 2.9),
    visit: setting('visit', false),
    // a wired Drag: a sideways stroke turns the picture instead of moving the page
    turns: data.graph.edges.some((e) => e.from.port === 'drag' && data.graph.nodes.find((n) => n.id === e.from.node)?.type === 'page-input'),
    flick: setting('flick', false),
    sideways: setting('sideways', false),
    holdGrabs: setting('holdGrabs', false),
    restAt: setting('restAt', 0.5),
    rest: setting('rest', 0),
    loop: setting('loop', false),
    still,
  });
  // the clickable things of the last picture drawn; the pointer turns into a hand over one
  let spots: Spot[] | undefined;
  visitor.hit = (x, y) => {
    if (!spots?.length) return -1;
    const at = coverPoint(x, y, canvas.getBoundingClientRect(), canvas.width, canvas.height);
    return hitSpot(spots, at.x, at.y);
  };
  visitor.act = (x, y) => {
    if (!spots?.length) return {};
    const at = coverPoint(x, y, canvas.getBoundingClientRect(), canvas.width, canvas.height);
    const hit = [...spots].reverse().find((s) => inQuad(s.quad, at.x, at.y));
    return { go: hit?.go, stay: hit?.stay, hold: hit?.hold, miss: !hit && spots.some((s) => s.only) };
  };
  visitor.things = () => {
    const box = canvas.getBoundingClientRect();
    return [...new Set((spots ?? []).map((s) => s.item))].flatMap((item) => {
      const b = item < 0 ? null : itemBox(spots, item, box, canvas.width, canvas.height);
      return b ? [{ item, x: b.left + b.width / 2, y: b.top + b.height / 2 }] : [];
    });
  };
  // (a long press of a finger that holds a thing must not select words or bring the system's callout)
  const holds = moves === 'step' && setting('holdGrabs', false);
  if (holds) document.documentElement.classList.add('live-hold');
  let cursor = '';
  const live = liveNodeIds(data.graph, registry);
  const quad = (item: number) => {
    const spot = spots?.find((s) => s.item === item);
    if (!spot) return null;
    const b = canvas.getBoundingClientRect();
    const k = Math.max(b.width / Math.max(1, canvas.width), b.height / Math.max(1, canvas.height));
    const [w, h] = [canvas.width * k, canvas.height * k];
    return spot.quad.map((v, i) => (i % 2 ? b.top + (b.height - h) / 2 + v * h : b.left + (b.width - w) / 2 + v * w));
  };
  const run: LiveRun = { visitor, quad, input: host.input, box: (item) => itemBox(spots, item, canvas.getBoundingClientRect(), canvas.width, canvas.height), sections: Math.max(1, data.sections), pause: (on) => visitor.pause(on), turn: (dir) => visitor.turn(dir), ...(moves === 'step' && setting('sideways', false) ? { upDown: true } : {}), ...(moves === 'roam' ? { stepAt: 0, free: true } : moves === 'step' || moves === 'leaf' || snap ? { stepAt: moves === 'leaf' ? 0 : setting('restAt', 0.5) } : {}), state: { frames: 0, firstFrameMs: null, scale: 1, width: 0, height: 0, position: 0, frameMs: 0, draws: 0, settled: 0, error: null }, hold, stop };

  let stopped = false;
  let dirty = true;
  let upgraded = false;
  let resized = false;
  let busy = false;
  let shown = false;
  const pace = new Pace();
  const refresh = new Refresh();
  /** Animation frame the last picture was started on, and what had arrived by then. */
  let startedAt = 0;
  let arrived = 0;
  /** Fences behind pictures the graphics card has not finished. */
  const queued: WebGLSync[] = [];
  /** Picture pixels per CSS pixel at full size. */
  let fullRatio = 1;
  let tick = 0;
  let seconds = 0;
  let held: number | null = null;
  /** Position and size are held for a test. */
  let pinned = false;
  let last = performance.now();
  let graph = data.graph;
  host.onUpgrade = () => (upgraded = true);
  const cap = phone ? (data.phoneSide ?? 2200) : (data.maxSide ?? 1600);

  /**
   * The project takes the canvas's shape. Only noted here and applied at the start of the next picture: the engine must not be
   * cleared while it is drawing, and the canvas (which goes blank when its size changes) changes only as the picture lands.
   */
  function resize(): void {
    const w = canvas.clientWidth || innerWidth;
    const h = canvas.clientHeight || innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, phone ? PHONE_RATIO : 2);
    fullRatio = Math.min(1, cap / (Math.max(w, h) * dpr)) * dpr;
    const k = fullRatio * pace.scale;
    const width = Math.max(16, Math.round((w * k) / 2) * 2);
    const height = Math.max(16, Math.round((h * k) / 2) * 2);
    host.input.aspect = width / height;
    host.input.windowHeight = h;
    if (width === run.state.width && height === run.state.height) return;
    run.state.width = width;
    run.state.height = height;
    run.state.scale = pace.scale;
    resized = true;
    dirty = true;
  }

  const observer = new ResizeObserver(() => resize());
  observer.observe(canvas);
  resize();

  async function draw(): Promise<void> {
    busy = true;
    const calm = pinned && host.idle && !upgraded && !resized;
    try {
      if (resized) {
        graph = { ...data.graph, project: { ...data.graph.project, width: run.state.width, height: run.state.height } };
        // the pictures go, what nodes remember stays: a car does not start over because the picture got smaller
        engine.clear({ demote: true });
        gpu.trim();
        resized = false;
      }
      // a better picture arrived: only what shows it, and what hangs below that, is made again (its version is in the key)
      if (upgraded) {
        engine.assetsChanged();
        upgraded = false;
      }
      const { width, height } = graph.project;
      const res = await engine.evaluate({ graph: stampLive(graph, live, ++tick), node: data.output, port: data.port, seconds, quality: 'preview', smooth: true });
      await gpu.checkErrors();
      const failed = [...res.errors.values()][0];
      if (failed) {
        // a picture with a failed part is not shown: the still, or the last good picture, stays
        if (run.state.error !== failed) console.warn(`Live picture: ${failed}`);
        run.state.error = failed;
        return;
      }
      const v = res.value as ImageValue | null;
      if (!v?.texture || stopped) return;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      device.present(v.texture);
      const fence = gl!.fenceSync(gl!.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (fence) queued.push(fence);
      gl!.flush();
      spots = v.spots;
      run.state.settled = calm && host.idle && !upgraded ? run.state.settled + 1 : 0;
      run.state.frames++;
      run.state.draws = device.draws;
      if (!shown) {
        shown = true;
        run.state.firstFrameMs = performance.now();
        shownAt = performance.now();
        firstSection = ((Math.floor(host.input.position) % data.sections) + data.sections) % data.sections;
        reach = 0;
        host.blocking = false;
        if (data.smalls) void host.loadSmalls(data.smalls);
        onShown();
      }
    } catch (e) {
      run.state.error = (e as Error).message;
      console.warn(`Live picture: ${run.state.error}`);
    } finally {
      busy = false;
    }
  }

  function hold(position: number, at: number | null): void {
    held = at;
    pinned = true;
    visitor.hold(position);
    run.state.settled = 0;
    pace.reset();
    host.quality = 1;
    resize();
    dirty = true;
  }

  /** Draw smaller when pictures keep coming slowly, and larger again once there is room (pace.ts). */
  function timed(now: number, resizing: boolean): void {
    const ms = startedAt ? now - startedAt : 0;
    startedAt = now;
    if (!ms) return;
    run.state.frameMs = run.state.frameMs ? run.state.frameMs * 0.9 + Math.min(1000, ms) * 0.1 : ms;
    // a picture arriving (decoded and uploaded) or a new size is passing work, not what this machine can do
    const steady = !resizing && host.arrivals === arrived && now - shownAt > 800;
    arrived = resizing ? -1 : host.arrivals;
    if (!shown || pinned) return;
    const floor = Math.min(1, (phone ? GOOD_RATIO.phone : GOOD_RATIO.computer) / fullRatio);
    const bottom = Math.min(floor, (phone ? LEAST_RATIO.phone : LEAST_RATIO.computer) / fullRatio);
    if (pace.sample(ms, rate, steady, floor, bottom)) {
      resize();
      if (host.quality !== pace.lightness) {
        host.quality = pace.lightness;
        dirty = true;
      }
    }
  }

  /** Has the graphics card room for another picture? Asked, never waited for. */
  function room(): boolean {
    while (queued.length && gl!.getSyncParameter(queued[0], gl!.SYNC_STATUS) === gl!.SIGNALED) gl!.deleteSync(queued.shift()!);
    return queued.length < QUEUED;
  }

  /** The last item asked of each list whose number no plan can work out. */
  function lastAsked(list: MediaList): number {
    let best = 0;
    let at = -1;
    list.assets.forEach((id, i) => {
      const n = host.askedAt.get(id) ?? -1;
      if (n > at) [at, best] = [n, i];
    });
    return best;
  }

  let shownAt = 0;
  let firstSection = 0;

  /**
   * The pictures of this section first, then (once the page has stood for a second, or the visitor moves) the next one, then
   * (once the visitor moves on) the one after: a later picture is never asked for while an earlier one is on its way.
   */
  function fetchAhead(): void {
    if (!shown) return;
    const { width, height } = run.state;
    const section = ((Math.floor(host.input.position) % data.sections) + data.sections) % data.sections;
    const moved = visitor.acted;
    const on = moved || section !== firstSection;
    reach = Math.max(reach, Math.min(farthest, on ? 2 : moved || performance.now() - shownAt > 1000 ? 1 : 0));
    const room = phone ? 2 : 4;
    for (let step = 0; step <= reach; step++) {
      const plan = preloadPlan(lists, section, host.input.speed, lastAsked, step);
      if (step === 0) allowed = new Set();
      for (const { id } of plan) allowed.add(id);
      let waiting = false;
      for (const { id, list } of plan) {
        const info = host.assetInfo(id);
        if (!info) continue;
        const side = list.fit?.(info, { width, height }, list.place ?? 0) ?? list.side ?? mediaMaxSide(info, list.fullRes, 1, { width, height });
        if (host.ready(id, side)) continue;
        waiting = true;
        if (host.busyLoads < room) host.preload(id, side);
      }
      if (step === 0) host.upgradeDrawn(inLists);
      if (waiting) return;
    }
  }

  let frame = 0;
  let rate = 1000 / 60;
  function loop(now: number): void {
    if (stopped) return;
    frame = requestAnimationFrame(loop);
    const dt = Math.min(longestStep(moves), Math.max(0, (now - last) / 1000));
    rate = refresh.add(now - last);
    last = now;
    if (document.hidden) {
      startedAt = 0;
      return;
    }
    // until the first picture is on the page, time and what moves by itself stand still
    const passed = shown ? dt : 0;
    if (held !== null) seconds = held;
    else if (!visitor.paused && (!still || pinned)) seconds += passed;
    if (visitor.step(passed, host.input)) dirty = true;
    run.state.position = host.input.position;
    const want = visitor.cursor();
    if (want !== cursor) document.documentElement.style.cursor = cursor = want;
    fetchAhead();
    // with less motion asked for, a new picture is drawn only when something changed
    const idle = shown && !dirty && !upgraded && (visitor.paused || (still && !pinned));
    // the wait is not a slow picture: the next one is timed on its own
    if (idle) startedAt = 0;
    if (busy || idle || !room()) return;
    timed(now, resized);
    dirty = false;
    void draw();
  }

  const lost = (e: Event) => {
    e.preventDefault();
    stop();
    onLost();
  };
  canvas.addEventListener('webglcontextlost', lost);
  frame = requestAnimationFrame(loop);
  const unreport = mountReport(canvas, gl, () => run.state);

  function stop(): void {
    stopped = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    visitor.dispose();
    if (holds) document.documentElement.classList.remove('live-hold');
    unreport();
    canvas.removeEventListener('webglcontextlost', lost);
  }
  return run;
}
