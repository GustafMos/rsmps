/**
 * The page side of a live export: the real engine draws the graph's output into a canvas each frame at the page's own size.
 * The project size follows the canvas shape (long side capped), steps down when frames are slow and up again when there is
 * room. Nothing waits for the graphics card; until the first frame is ready the still under the canvas is what shows.
 */
import './gpu-constants';
import { Engine } from '../engine/engine';
import type { Registry } from '../engine/define';
import { Gpu } from '../engine/gpu/gpu';
import { setLightDevice } from '../engine/lib/device-class';
import { mediaMaxSide } from '../engine/lib/media-time';
import type { GraphDoc, ImageValue } from '../engine/types';
import { liveNodeIds, stampLive } from '../io/live-stamp';
import { LiveHost } from './host';
import { mediaLists, preloadPlan, type MediaList } from './media-plan';
import { Visitor } from './input';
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
  /** Longest side of the picture in texels, on a computer and on a phone. */
  maxSide?: number;
  phoneSide?: number;
  /** Sections per second while nothing is touched. */
  autoFall?: number;
}

export interface LiveRun {
  visitor: Visitor;
  /** How many sections the fall goes through (or round). */
  sections: number;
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

const SCALES = [1, 0.8, 0.64, 0.5, 0.4];

export async function startLive(canvas: HTMLCanvasElement, data: LiveData, book: ShaderBook, registry: Registry, onShown: () => void, onLost: () => void): Promise<LiveRun | null> {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const phone = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;
  setLightDevice(phone);
  const device = createLiveDevice(gl, { program: (key) => book[key] });
  device.warm(Object.values(book));
  await device.compiled();
  const gpu = new Gpu(device);
  gpu.limits.idleBytes = (phone ? 64 : 192) * 1024 * 1024;
  gpu.limits.scratchBytes = (phone ? 48 : 128) * 1024 * 1024;
  const host = new LiveHost(gpu, data.media);
  host.budget = (phone ? 128 : 384) * 1024 * 1024;
  const lists = mediaLists(data.graph);
  for (const list of lists) if (list.depth) for (const id of list.assets) host.depthIds.add(id);
  const engine = new Engine(gpu, registry, host);
  engine.cacheBudget = (phone ? 96 : 256) * 1024 * 1024;
  // how the page moves by itself is set on its Page Input node; the export may override the speed
  const def = registry.get('page-input');
  const own = data.graph.nodes.find((n) => n.type === 'page-input')?.params ?? {};
  const setting = <T,>(name: string, fallback: T) => (own[name] ?? def?.params[name]?.default ?? fallback) as T;
  const visitor = new Visitor({
    sections: Math.max(1, data.sections),
    autoFall: data.autoFall ?? setting('autoFall', 0.05),
    restAt: setting('restAt', 0.5),
    rest: setting('rest', 0),
    loop: setting('loop', false),
    still,
  });
  const live = liveNodeIds(data.graph, registry);
  const run: LiveRun = { visitor, sections: Math.max(1, data.sections), pause: (on) => visitor.pause(on), state: { frames: 0, firstFrameMs: null, scale: 1, width: 0, height: 0, position: 0, frameMs: 0, draws: 0, settled: 0, error: null }, hold, stop };

  let stopped = false;
  let dirty = true;
  let upgraded = false;
  let resized = false;
  let busy = false;
  let shown = false;
  let step = 0;
  let slow = 0;
  let fast = 0;
  let tick = 0;
  let seconds = 0;
  let held: number | null = null;
  /** Position and size are held for a test. */
  let pinned = false;
  let last = performance.now();
  let drawnAt = 0;
  let graph = data.graph;
  host.onUpgrade = () => (upgraded = true);
  const cap = phone ? (data.phoneSide ?? 1100) : (data.maxSide ?? 1600);

  /**
   * The project takes the canvas's shape. Only noted here and applied at the start of the next picture: the engine must not be
   * cleared while it is drawing, and the canvas (which goes blank when its size changes) changes only as the picture lands.
   */
  function resize(): void {
    const w = canvas.clientWidth || innerWidth;
    const h = canvas.clientHeight || innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const k = Math.min(1, cap / (Math.max(w, h) * dpr)) * dpr * SCALES[step];
    const width = Math.max(16, Math.round((w * k) / 2) * 2);
    const height = Math.max(16, Math.round((h * k) / 2) * 2);
    host.input.aspect = width / height;
    if (width === run.state.width && height === run.state.height) return;
    run.state.width = width;
    run.state.height = height;
    run.state.scale = SCALES[step];
    resized = true;
    dirty = true;
  }

  const observer = new ResizeObserver(() => resize());
  observer.observe(canvas);
  resize();

  async function draw(): Promise<void> {
    busy = true;
    const from = performance.now();
    const calm = pinned && host.idle && !upgraded && !resized;
    try {
      if (resized) {
        graph = { ...data.graph, project: { ...data.graph.project, width: run.state.width, height: run.state.height } };
        engine.clear();
        gpu.trim();
        resized = false;
      }
      // a better picture arrived: only what shows it, and what hangs below that, is made again (its version is in the key)
      if (upgraded) {
        engine.assetsChanged();
        upgraded = false;
      }
      const { width, height } = graph.project;
      const res = await engine.evaluate({ graph: stampLive(graph, live, ++tick), node: data.output, port: data.port, seconds, quality: 'preview' });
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
      run.state.settled = calm && host.idle && !upgraded ? run.state.settled + 1 : 0;
      run.state.frames++;
      run.state.draws = device.draws;
      if (!shown) {
        shown = true;
        run.state.firstFrameMs = performance.now();
        host.blocking = false;
        onShown();
      }
    } catch (e) {
      run.state.error = (e as Error).message;
      console.warn(`Live picture: ${run.state.error}`);
    } finally {
      busy = false;
      pace(performance.now() - from);
    }
  }

  function hold(position: number, at: number | null): void {
    held = at;
    pinned = true;
    visitor.hold(position);
    run.state.settled = 0;
    step = 0;
    resize();
    dirty = true;
  }

  /** Step the size down when pictures come slowly, and up again after a long good stretch. */
  function pace(ms: number): void {
    const now = performance.now();
    const frame = drawnAt ? Math.min(500, now - drawnAt) : ms;
    drawnAt = now;
    run.state.frameMs = run.state.frameMs ? run.state.frameMs * 0.9 + frame * 0.1 : frame;
    if (run.state.frames < 5 || pinned) return;
    slow = run.state.frameMs > 42 ? slow + 1 : 0;
    fast = run.state.frameMs < 19 ? fast + 1 : 0;
    if (slow > 20 && step < SCALES.length - 1) {
      step++;
      slow = 0;
      resize();
    } else if (fast > 300 && step > 0) {
      step--;
      fast = 0;
      resize();
    }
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

  /** The current and the next two items of every list, a few at a time, at the size their node will ask for. */
  function fetchAhead(): void {
    const { width, height } = run.state;
    for (const { id, list } of preloadPlan(lists, Math.floor(host.input.position % data.sections + data.sections) % data.sections, host.input.speed, lastAsked)) {
      if (host.busyLoads >= (phone ? 2 : 4)) return;
      const info = host.assetInfo(id);
      if (info) host.preload(id, mediaMaxSide(info, list.fullRes, 1, { width, height }));
    }
  }

  let frame = 0;
  function loop(now: number): void {
    if (stopped) return;
    frame = requestAnimationFrame(loop);
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (document.hidden) return;
    if (held !== null) seconds = held;
    else if (!visitor.paused && (!still || pinned)) seconds += dt;
    if (visitor.step(dt, host.input)) dirty = true;
    run.state.position = host.input.position;
    fetchAhead();
    // with less motion asked for, a new picture is drawn only when something changed
    const idle = shown && !dirty && !upgraded && (visitor.paused || (still && !pinned));
    // the wait is not a slow picture: the next one is timed on its own
    if (idle && visitor.paused) drawnAt = 0;
    if (busy || idle) return;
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

  function stop(): void {
    stopped = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    visitor.dispose();
    canvas.removeEventListener('webglcontextlost', lost);
  }
  return run;
}
