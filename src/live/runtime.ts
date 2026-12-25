/**
 * The page side of a live export: the real engine draws the graph's output into a canvas each frame at the page's own size.
 * The project size follows the canvas shape (long side capped), steps down when frames are slow and up again when there is
 * room. Nothing waits for the graphics card.
 *
 * Stills first: `startPage` answers the visitor from the first moment (the poster, then the stills of the sections);
 * `picture` then gets the graphics ready and takes over at the place the visitor has reached. Without WebGL2, with a shader
 * that fails, a card too slow or a lost context the page stays with its stills.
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
import { LiveHost, restingInput, type PageInput } from './host';
import { mediaLists, preloadPlan, type MediaList } from './media-plan';
import { Visitor } from './input';
import { judge, longestStep, openingScale, Pace, Refresh } from './pace';
import { mountReport } from './report';
import { startStills, type Stills, type StillSet } from './stills';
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
  /** A still of every section at rest, for when the live picture does not show (stills.ts). */
  stills?: StillSet;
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
  state: { frames: number; firstFrameMs: number | null; scale: number; width: number; height: number; position: number; frameMs: number; draws: number; settled: number; error: string | null; mode: 'stills' | 'live'; note: string; alone?: { page: number; chip: number }; probe?: boolean };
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

export interface LivePage {
  /** What the words of the page drive; it works before there is a picture and without one. */
  run: LiveRun;
  /** Get the graphics ready and draw. False: there is no live picture (the note says why). */
  picture(book: () => Promise<ShaderBook>): Promise<boolean>;
}

/** The part of the live picture the page's loop drives. */
interface Painter {
  frame(now: number): void;
  resize(): void;
  /** A test holds the page: draw, however slow. */
  force(): void;
}

export function startPage(canvas: HTMLCanvasElement, data: LiveData, registry: Registry, onShown: () => void, onLost: () => void): LivePage {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const phone = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;
  /** One object from the start: the visitor writes it, the engine's host reads it. */
  const input: PageInput = restingInput();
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
  visitor.step(0, input);
  const startedOn = input.position;
  const upDown = moves === 'step' && setting('sideways', false);

  /** The live picture, once the graphics are ready; it is on the page once `live`. */
  let painter: Painter | null = null;
  let gl: WebGL2RenderingContext | null = null;
  let live = false;
  /** It has been on the page at least once. */
  let wasLive = false;
  let stopped = false;
  let dirty = true;
  let held: number | null = null;
  /** Position and size are held for a test. */
  let pinned = false;
  let seconds = 0;
  let last = performance.now();
  let cursor = '';
  // the clickable things of the last picture drawn; the pointer turns into a hand over one
  let spots: Spot[] | undefined;
  const shownSpots = () => (live ? spots : undefined);

  visitor.hit = (x, y) => {
    const all = shownSpots();
    if (!all?.length) return -1;
    const at = coverPoint(x, y, canvas.getBoundingClientRect(), canvas.width, canvas.height);
    return hitSpot(all, at.x, at.y);
  };
  visitor.act = (x, y) => {
    const all = shownSpots();
    if (!all?.length) return {};
    const at = coverPoint(x, y, canvas.getBoundingClientRect(), canvas.width, canvas.height);
    const hit = [...all].reverse().find((s) => inQuad(s.quad, at.x, at.y));
    return { go: hit?.go, stay: hit?.stay, hold: hit?.hold, miss: !hit && all.some((s) => s.only) };
  };
  visitor.things = () => {
    const box = canvas.getBoundingClientRect();
    return [...new Set((shownSpots() ?? []).map((s) => s.item))].flatMap((item) => {
      const b = item < 0 ? null : itemBox(shownSpots(), item, box, canvas.width, canvas.height);
      return b ? [{ item, x: b.left + b.width / 2, y: b.top + b.height / 2 }] : [];
    });
  };
  // (a long press of a finger that holds a thing must not select words or bring the system's callout)
  const holds = moves === 'step' && setting('holdGrabs', false);
  if (holds) document.documentElement.classList.add('live-hold');
  // a page with stills is swiped before its picture is there: the browser must not take the stroke for scrolling
  if (data.stills) document.documentElement.classList.add('live-stills');
  const quad = (item: number) => {
    const spot = shownSpots()?.find((s) => s.item === item);
    if (!spot) return null;
    const b = canvas.getBoundingClientRect();
    const k = Math.max(b.width / Math.max(1, canvas.width), b.height / Math.max(1, canvas.height));
    const [w, h] = [canvas.width * k, canvas.height * k];
    return spot.quad.map((v, i) => (i % 2 ? b.top + (b.height - h) / 2 + v * h : b.left + (b.width - w) / 2 + v * w));
  };
  const run: LiveRun = { visitor, quad, input, box: (item) => itemBox(shownSpots(), item, canvas.getBoundingClientRect(), canvas.width, canvas.height), sections: Math.max(1, data.sections), pause: (on) => visitor.pause(on), turn: (dir) => visitor.turn(dir), ...(upDown ? { upDown: true } : {}), ...(moves === 'roam' ? { stepAt: 0, free: true } : moves === 'step' || moves === 'leaf' || snap ? { stepAt: moves === 'leaf' ? 0 : setting('restAt', 0.5) } : {}), state: { frames: 0, firstFrameMs: null, scale: 1, width: 0, height: 0, position: input.position, frameMs: 0, draws: 0, settled: 0, error: null, mode: 'stills', note: 'loading the live picture' }, hold, stop };

  const newStills = (): Stills | null =>
    data.stills ? startStills({ canvas, stills: data.stills, sections: Math.max(1, data.sections), offset: moves === 'leaf' ? 0 : setting('restAt', 0.5), loop: setting('loop', false), upDown }) : null;
  let stills = newStills();

  function resize(): void {
    if (painter) return painter.resize();
    const w = canvas.clientWidth || innerWidth;
    const h = canvas.clientHeight || innerHeight;
    input.aspect = w / Math.max(1, h);
    input.windowHeight = h;
  }
  const observer = new ResizeObserver(() => resize());
  observer.observe(canvas);
  resize();

  function hold(position: number, at: number | null): void {
    held = at;
    pinned = true;
    visitor.hold(position);
    run.state.settled = 0;
    painter?.force();
    dirty = true;
  }

  function loop(now: number): void {
    if (stopped) return;
    frame = requestAnimationFrame(loop);
    const dt = Math.min(longestStep(moves), Math.max(0, (now - last) / 1000));
    refreshRate = refresh.add(now - last);
    last = now;
    if (document.hidden) {
      hiddenSince = true;
      return;
    }
    // until the picture is on the page or the visitor does something, time and what moves by itself stand still: the
    // poster and the first live picture then agree
    const passed = wasLive || visitor.acted ? dt : 0;
    if (held !== null) seconds = held;
    else if (!visitor.paused && (!still || pinned)) seconds += passed;
    if (visitor.step(passed, input)) dirty = true;
    run.state.position = input.position;
    const want = visitor.cursor();
    if (want !== cursor) document.documentElement.style.cursor = cursor = want;
    // the poster is right until something has moved
    if (!live && stills && (wasLive || visitor.acted || Math.abs(input.position - startedOn) > 0.02)) stills.update(input.position);
    painter?.frame(now);
  }
  const refresh = new Refresh();
  let refreshRate = 1000 / 60;
  /** The tab was away: what was being timed does not count. */
  let hiddenSince = false;
  let frame = requestAnimationFrame(loop);
  const unreport = mountReport(canvas, () => gl, () => run.state);

  function fail(note: string): false {
    painter = null;
    run.state.note = note;
    run.state.error ??= note;
    console.warn(`The live picture could not start (${note}); the still stays.`);
    return false;
  }

  function lost(e: Event): void {
    e.preventDefault();
    canvas.removeEventListener('webglcontextlost', lost);
    if (!data.stills) {
      stop();
      onLost();
      return;
    }
    painter = null;
    live = false;
    run.state.mode = 'stills';
    run.state.note = 'the graphics context was lost';
    // (a lost canvas may show as blank while it fades)
    canvas.style.visibility = 'hidden';
    stills ??= newStills();
    onLost();
  }

  async function picture(load: () => Promise<ShaderBook>): Promise<boolean> {
    // (a turn for the browser first: making the context can take a while)
    await new Promise((r) => setTimeout(r, 0));
    if (stopped) return false;
    const context = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!context) return fail('no WebGL2');
    gl = context;
    canvas.addEventListener('webglcontextlost', lost);
    try {
      const made = await paint(context, await load());
      if (context.isContextLost()) return false;
      painter = made;
      made.resize();
      return true;
    } catch (e) {
      return fail((e as Error).message);
    }
  }

  async function paint(gl: WebGL2RenderingContext, book: ShaderBook): Promise<Painter> {
    setLightDevice(phone);
    const device = createLiveDevice(gl, { program: (key) => book[key] });
    setLivePage(device, true);
    await device.warm(Object.values(book));
    const gpu = new Gpu(device);
    gpu.limits.idleBytes = (phone ? 96 : 192) * 1024 * 1024;
    gpu.limits.scratchBytes = (phone ? 96 : 128) * 1024 * 1024;
    const host = new LiveHost(gpu, data.media, undefined, input);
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
    const liveIds = liveNodeIds(data.graph, registry);

    let upgraded = false;
    let resized = false;
    let busy = false;
    const pace = new Pace();
    /** Animation frame the last picture was started on, and what had arrived by then. */
    let startedAt = 0;
    let arrived = 0;
    /** Fences behind pictures the graphics card has not finished. */
    const queued: WebGLSync[] = [];
    /** Picture pixels per CSS pixel at full size. */
    let fullRatio = 1;
    let tick = 0;
    let graph = data.graph;
    host.onUpgrade = () => (upgraded = true);
    const cap = phone ? (data.phoneSide ?? 2200) : (data.maxSide ?? 1600);
    /** A page with stills only takes over from them if this machine draws it fast enough (not asked by tests: #live, hold). */
    const measures = !!data.stills && !location.hash.includes('live');
    /** A few pictures drawn unseen and timed: when the running one was started, what had arrived, whether at the least size. */
    let test: { times: number[]; tries: number; least: boolean; start: number; arrivals: number } | null = null;
    let tooSlow = false;
    /** Since when only the right picture is waited for. */
    let ready = 0;

    /** The least part of the full size that still looks good, and the least at all. */
    const floorScale = () => Math.min(1, (phone ? GOOD_RATIO.phone : GOOD_RATIO.computer) / fullRatio);
    const leastScale = () => Math.min(floorScale(), (phone ? LEAST_RATIO.phone : LEAST_RATIO.computer) / fullRatio);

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
      input.aspect = width / height;
      input.windowHeight = h;
      if (width === run.state.width && height === run.state.height) return;
      run.state.width = width;
      run.state.height = height;
      run.state.scale = pace.scale;
      resized = true;
      dirty = true;
    }

    /** The picture takes over from the stills. */
    function show(): void {
      live = wasLive = true;
      shownAt = performance.now();
      startedAt = 0;
      firstSection = ((Math.floor(input.position) % data.sections) + data.sections) % data.sections;
      reach = 0;
      host.blocking = false;
      if (data.smalls) void host.loadSmalls(data.smalls);
      run.state.mode = 'live';
      run.state.note = '';
      stills?.stop();
      stills = null;
      canvas.style.visibility = '';
      onShown();
    }

    async function draw(): Promise<void> {
      busy = true;
      // asked for by the report box: one picture on its own, the page's part and the graphics card's timed apart
      const probing = run.state.probe && !test && !queued.length ? performance.now() : 0;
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
        const drawnAt = input.position;
        const res = await engine.evaluate({ graph: stampLive(graph, liveIds, ++tick), node: data.output, port: data.port, seconds, quality: 'preview', smooth: true });
        await gpu.checkErrors();
        if (gl.isContextLost() || stopped) return;
        const failed = [...res.errors.values()][0];
        if (failed) {
          // a picture with a failed part is not shown: the still, or the last good picture, stays
          if (run.state.error !== failed) console.warn(`Live picture: ${failed}`);
          run.state.error = failed;
          if (!wasLive && data.stills) fail(failed);
          return;
        }
        const v = res.value as ImageValue | null;
        if (!v?.texture) return;
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        device.present(v.texture);
        if (probing) {
          const submitted = performance.now();
          // reading a point back waits for the card to finish
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
          run.state.alone = { page: submitted - probing, chip: performance.now() - submitted };
          run.state.probe = false;
          startedAt = 0;
        }
        const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (fence) queued.push(fence);
        gl.flush();
        spots = v.spots;
        run.state.settled = calm && host.idle && !upgraded ? run.state.settled + 1 : 0;
        run.state.frames++;
        run.state.draws = device.draws;
        const first = run.state.firstFrameMs === null;
        if (first) {
          run.state.firstFrameMs = performance.now();
          if (measures && !pinned) test = { times: [], tries: 0, least: false, start: 0, arrivals: 0 };
          else ready = performance.now();
        }
        if (!live && !test && !tooSlow) {
          ready ||= performance.now();
          // it takes over where the visitor is now, with the pictures of that place
          const current = Math.abs(drawnAt - input.position) < 0.05 && host.idle && !upgraded;
          if (!data.stills || pinned || current || performance.now() - ready > 3000) show();
        }
      } catch (e) {
        if (gl.isContextLost() || stopped) return;
        run.state.error = (e as Error).message;
        console.warn(`Live picture: ${run.state.error}`);
        if (!wasLive && data.stills) fail(run.state.error);
      } finally {
        busy = false;
      }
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
      if (!live || pinned) return;
      if (pace.sample(ms, refreshRate, steady, floorScale(), leastScale())) {
        resize();
        if (host.quality !== pace.lightness) {
          host.quality = pace.lightness;
          dirty = true;
        }
      }
    }

    /** One step of timing the unseen pictures. The card is asked, never waited for. */
    function measure(now: number): void {
      const t = test!;
      if (queued.length) return;
      if (t.start) {
        // a picture that waited for a file, or for the tab, says nothing about the machine
        if (!hiddenSince && host.arrivals === t.arrivals) t.times.push(now - t.start);
        t.start = 0;
        const said = judge(t.times, !t.least);
        const verdict = said === 'more' && t.tries >= 6 ? 'fast' : said;
        if (verdict === 'slow' && !t.least) {
          // once more at the smallest size there is
          Object.assign(t, { least: true, times: [], tries: 0 });
          pace.scale = leastScale();
          resize();
        } else if (verdict === 'slow') {
          test = null;
          tooSlow = true;
          run.state.note = `too slow here: ${Math.round(Math.max(...t.times))} ms a picture`;
          gpu.trim();
          return;
        } else if (verdict === 'fast') {
          // (timed at the smallest size there is: the page stays there)
          if (!t.least) {
            pace.scale = openingScale(t.times, refreshRate, floorScale());
            resize();
          }
          test = null;
          ready = now;
          dirty = true;
          return;
        }
      }
      // the first picture after a change of size builds everything again and is not timed
      const timing = !resized;
      t.tries++;
      hiddenSince = false;
      t.arrivals = host.arrivals;
      t.start = timing ? performance.now() : 0;
      dirty = false;
      void draw();
    }

    /** Has the graphics card room for another picture? */
    function room(): boolean {
      while (queued.length && gl.getSyncParameter(queued[0], gl.SYNC_STATUS) === gl.SIGNALED) gl.deleteSync(queued.shift()!);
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
      if (!live) return;
      const { width, height } = run.state;
      const section = ((Math.floor(input.position) % data.sections) + data.sections) % data.sections;
      const moved = visitor.acted;
      const on = moved || section !== firstSection;
      reach = Math.max(reach, Math.min(farthest, on ? 2 : moved || performance.now() - shownAt > 1000 ? 1 : 0));
      const room = phone ? 2 : 4;
      for (let step = 0; step <= reach; step++) {
        const plan = preloadPlan(lists, section, input.speed, lastAsked, step);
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

    return {
      resize,
      force() {
        pace.reset();
        host.quality = 1;
        test = null;
        tooSlow = false;
        ready ||= performance.now();
        resize();
      },
      frame(now) {
        fetchAhead();
        if (tooSlow) return;
        // with less motion asked for, a new picture is drawn only when something changed
        const idle = live && !dirty && !upgraded && (visitor.paused || (still && !pinned));
        // the wait is not a slow picture: the next one is timed on its own
        if (idle || hiddenSince) startedAt = 0;
        const free = room();
        if (busy) return;
        if (test) return measure(now);
        hiddenSince = false;
        if (idle || !free) return;
        timed(now, resized);
        dirty = false;
        void draw();
      },
    };
  }

  function stop(): void {
    stopped = true;
    painter = null;
    cancelAnimationFrame(frame);
    observer.disconnect();
    visitor.dispose();
    stills?.stop();
    stills = null;
    document.documentElement.classList.remove('live-hold', 'live-stills');
    unreport();
    canvas.removeEventListener('webglcontextlost', lost);
  }

  return { run, picture };
}
