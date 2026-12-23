/**
 * One still picture (or a few times side by side) of a graph, headless. PURE of Node: no files and no image library here, so it also
 * runs in a browser window; whoever uses it says how to reach the graphics card, the graph's media and PNG (`PictureTools`).
 * src/cli/picture.ts does that for the command line. One GPU per renderer, one render at a time, with a time limit.
 */
import type { Registry } from '../engine/define';
import { Engine } from '../engine/engine';
import { selectOutputs } from '../engine/graph';
import type { Gpu } from '../engine/gpu/gpu';
import { loadBooleans } from '../engine/lib/recipe';
import { rtExport } from '../engine/lib/raytrace/rt-render';
import { modelerShape } from '../engine/lib/recipe/node';
import type { GraphDoc, Host, ImageValue, MaskValue, ModelPart, ModelValue } from '../engine/types';
import { errorMessage } from './util';
import { hasPresetLooks, lighterScene, plainLooks } from './picture-lighter';

export const MAX_TIMES = 4;
export const MAX_SIZE = 2048;
/** A picture that is kept as a file may be larger. */
export const MAX_SAVED_SIZE = 4096;
/** Samples of a "best" raytraced picture. */
export const BEST_SAMPLES = 256;
/** MCP clients give up at 60 s. */
export const TIME_LIMIT_MS = 55000;
/** Most frames a clip holds. */
export const MAX_FRAMES = 1200;
/** A saved picture longer than this is answered with a smaller copy, at most `PREVIEW_SIZE` long: the file keeps the full size. */
const PREVIEW_OVER = 1600;
const PREVIEW_SIZE = 1024;

/** The graph raytraced or not; a normal view gets what make_scene gives one. */
export function withRaytraced(graph: GraphDoc, on: boolean): GraphDoc {
  return {
    ...graph,
    nodes: graph.nodes.map((n) => {
      if (n.type !== 'scene-3d' || (n.params.raytraced === true) === on) return n;
      return { ...n, params: { ...n.params, raytraced: on, ...(on ? {} : { shadows: true, contactShading: 0.5, skyLight: 'matched' }) } };
    }),
  };
}

export interface PictureOptions {
  /** Seconds into the clip; several are joined side by side. */
  times?: number[];
  /** Longest side of one picture in pixels. */
  size?: number;
  /** The most `size` may be (absent: MAX_SIZE). */
  maxSize?: number;
  quality?: 'quick' | 'good' | 'best';
  /** For a picture that takes its time (src/mcp/jobs.ts): stop tracing this many ms after it starts, and give up after `limitMs`. */
  byMs?: number;
  limitMs?: number;
  /** For a picture someone waits for: a heavy 3D scene that would not fit in the time is drawn with less, and that is said. */
  stepDown?: boolean;
  /** The picture is kept as a file: a large one also comes back smaller, as `Picture.preview`. */
  preview?: boolean;
}

export interface Picture {
  png: Uint8Array;
  /** A smaller copy to answer with, when `PictureOptions.preview` was asked and the picture is large. */
  preview?: Uint8Array;
  width: number;
  height: number;
  warnings: string[];
  /** One line when the finished picture is largely pure white or nearly black (the worst of the times). */
  tone?: string;
  /** Raytraced graphs: the samples in the picture (the fewest of the times; 0 = it is the normal view) and how many were asked for. */
  samples?: { done: number; asked: number };
}

/** How much of an RGB picture is blown to white (every channel over 250) and nearly black (every channel under 8), 0..1. */
export function toneShares(rgb: Uint8Array): { white: number; black: number } {
  let white = 0;
  let black = 0;
  for (let i = 0; i < rgb.length; i += 3) {
    if (rgb[i] > 250 && rgb[i + 1] > 250 && rgb[i + 2] > 250) white++;
    else if (rgb[i] < 8 && rgb[i + 1] < 8 && rgb[i + 2] < 8) black++;
  }
  const n = rgb.length / 3 || 1;
  return { white: white / n, black: black / n };
}

/** `scene`: the picture is of a 3D scene. Elsewhere white or black is often meant (a title card), and there is no light to change. */
export function toneLine(shares: { white: number; black: number }[], scene = true): string | undefined {
  const white = Math.max(0, ...shares.map((s) => s.white));
  const black = Math.max(0, ...shares.map((s) => s.black));
  if (white > 0.03) return `! ${Math.round(white * 100)}% of the picture is blown out to white${scene ? ': lower sky.brightness, sun.strength or finish.exposure' : ' (fine if that is meant)'}`;
  if (black > 0.4) return `! ${Math.round(black * 100)}% of the picture is nearly black${scene ? ': raise sky.brightness, ambient, sun.strength or finish.exposure' : ' (fine if that is meant)'}`;
  return undefined;
}

export type PictureRenderer = ((graph: GraphDoc, opts: PictureOptions) => Promise<Picture>) & {
  /** The 3D parts on the 3D Model output of these nodes at the start of the clip (make_scene measures what it cannot work out itself). */
  measure?: (graph: GraphDoc, nodes: readonly string[]) => Promise<Map<string, ModelPart[]>>;
};

export interface PictureTools {
  /** May throw: said as "no usable graphics". */
  gpu(): Promise<Gpu>;
  /** Registers the graph's media itself. */
  host(gpu: Gpu, graph: GraphDoc): Promise<Host & { close?(): void; dropCaches?(): void }>;
  /** Raw RGBA (straight, as gpu.read gives) over black, resized to `toWidth` x `toHeight`, as PNG. */
  png(rgba: Uint8ClampedArray, width: number, height: number, toWidth: number, toHeight: number): Promise<Uint8Array>;
  /** Pictures of `width` x `height` side by side with a 4 px grey (#808080) gap. */
  join(pngs: Uint8Array[], width: number, height: number): Promise<Uint8Array>;
  /** A PNG's RGB bytes, for the tone check. */
  rgb(png: Uint8Array): Promise<Uint8Array>;
  /** A PNG made smaller so that its longest side is `maxSide`. */
  shrink(png: Uint8Array, maxSide: number): Promise<Uint8Array>;
}

const NO_GPU = 'No picture: this computer has no usable graphics (WebGPU). Everything else works; open the link to see it.';

/** Settings changed for the picture only: fewer raytracing samples when quick, finer water when good. */
function forPicture(graph: GraphDoc, quality: 'quick' | 'good' | 'best', size: number): { graph: GraphDoc; width: number; height: number; raytraced: number } {
  const good = quality !== 'quick';
  const samples = quality === 'best' ? BEST_SAMPLES : quality === 'good' ? 64 : 16;
  const { width, height } = graph.project;
  const k = size / Math.max(width, height);
  const W = Math.max(1, Math.round(width * k));
  const H = Math.max(1, Math.round(height * k));
  const relative = graph.project.lengthMode !== 'absolute';
  const raytraced = graph.nodes.some((n) => !n.bypass && n.type === 'scene-3d' && n.params.raytraced === true) ? samples : 0;
  // many samples smooth the edges by themselves
  const ss = !good || (quality === 'best' && raytraced) ? 1 : 2;
  const nodes = graph.nodes.map((n) => {
    if (n.type === 'scene-3d' && n.params.raytraced === true) return { ...n, params: { ...n.params, rtRenderSamples: samples } };
    if (n.type === 'liquid-3d' && good && (n.params.quality ?? 'phone') === 'phone') return { ...n, params: { ...n.params, quality: 'normal' } };
    return n;
  });
  const project = relative ? { ...graph.project, width: W * ss, height: H * ss } : graph.project;
  return { graph: { ...graph, nodes, project }, width: W, height: H, raytraced };
}

export function createPictureRendererWith(registry: Registry, tools: PictureTools, o: { limitMs?: number } = {}): PictureRenderer {
  let gpu: Promise<Gpu> | null = null;
  let tail: Promise<unknown> = Promise.resolve();

  const open = (): Promise<Gpu> => {
    gpu ??= (async () => tools.gpu())().catch(() => {
      gpu = null;
      throw new Error(NO_GPU);
    });
    return gpu;
  };

  /** The frames drawn so far side by side (one frame as it is). */
  const join = async (frames: Uint8Array[], width: number, height: number, scene: boolean, warnings: Set<string>, samples?: Picture['samples']): Promise<Picture> => {
    const tone = toneLine(await Promise.all(frames.map(async (f) => toneShares(await tools.rgb(f)))), scene);
    const total = width * frames.length + 4 * (frames.length - 1);
    const png = frames.length === 1 ? frames[0] : await tools.join(frames, width, height);
    return { png, width: total, height, warnings: [...warnings], ...(tone ? { tone } : {}), ...(samples ? { samples } : {}) };
  };

  /** `by`: when the pictures should be done, `end`: when they must be. `soFar` keeps what is drawn, for when the hard limit comes first. */
  const render = async (input: GraphDoc, opts: PictureOptions, by: number, end: number, over: () => boolean, soFar: (make: () => Promise<Picture> | null) => void): Promise<Picture> => {
    const quality = opts.quality ?? 'quick';
    const size = Math.min(opts.maxSize ?? MAX_SIZE, Math.max(64, Math.round(opts.size ?? 512)));
    const asked = opts.times?.length ? opts.times : [0];
    const times = asked.slice(0, MAX_TIMES);
    let { graph, width, height, raytraced } = forPicture(input, quality, size);
    const light = opts.stepDown && !raytraced ? lighterScene(graph) : null;
    const scene = input.nodes.some((n) => n.type === 'scene-3d' && !n.bypass);
    let samples: Picture['samples'];
    // the same graph, moment and size asked again goes on with the samples it has
    const same = JSON.stringify([graph.nodes.map((n) => [n.id, n.type, n.bypass, n.params]), graph.edges, graph.project]);
    const out = selectOutputs(graph, registry).nodes[0];
    if (!out) throw new Error('This graph has no Output node (image-out) with a picture.');
    const dev = await open();
    await loadBooleans();
    const host = await tools.host(dev, graph);
    const engine = new Engine(dev, registry, host);
    const warnings = new Set<string>();
    // no time is left out or moved without saying so
    if (asked.length > times.length) warnings.add(`at most ${MAX_TIMES} times: ${asked.slice(MAX_TIMES).join(', ')} s not drawn`);
    const beyond = times.filter((t) => t < 0 || t > graph.project.duration);
    if (beyond.length) warnings.add(`${beyond.join(', ')} s is outside the ${graph.project.duration} s clip: the nearest end is drawn`);
    const missed = (drawn: number) => `only ${drawn} of ${times.length} times were drawn in time (not ${times.slice(drawn).join(', ')} s; a picture has a time limit: ask for fewer times, a smaller picture_size or picture "quick")`;
    try {
      // a 3D Modeler draws a plain cube when its recipe is bad, so say which and why
      for (const n of graph.nodes) {
        if (n.bypass || n.type !== 'modeler-3d') continue;
        let shape = modelerShape(n.params);
        if (shape.pending) {
          await loadBooleans();
          shape = modelerShape(n.params);
        }
        if (shape.error) warnings.add(`${n.label ?? n.id}: recipe error, a plain cube is drawn instead: ${shape.error}`);
      }
      const frames: Uint8Array[] = [];
      /** What the picture leaves out to fit the time; said with it. */
      let leftOut: string[] = [];
      const said = (extra: string[] = []) => new Set([...warnings, ...(leftOut.length ? [`left out so the picture fits the time: ${leftOut.join(', ')}`] : []), ...extra]);
      soFar(() => (frames.length ? join([...frames], width, height, scene, said(frames.length < times.length ? [missed(frames.length)] : []), samples) : null));
      /** One moment of `drawn` as a PNG, and how long its 3D Scene and the read-back took. */
      const frameOf = async (drawn: GraphDoc, t: number, deadline: number): Promise<{ png: Uint8Array; sceneMs: number }> => {
        const seconds = Math.min(Math.max(0, t), drawn.project.duration);
        rtExport.last = null;
        rtExport.keep = raytraced ? `${seconds} ${same}` : null;
        const res = await engine.evaluate({ graph: drawn, node: out.id, seconds, item: 0, itemCount: 1, proxy: 1, quality: 'final', deadline });
        for (const note of res.notes?.values() ?? []) if (/stopped at|did not fit|no time for|Raytrac.*normal (picture|view)|[Rr]aytrac.*(switched off|too)/.test(note)) warnings.add(note);
        rtExport.keep = null;
        if (raytraced) {
          // nothing was traced: whatever the reason, this is the normal view, and that has to be said
          const got = (rtExport.last as { done: number; asked: number } | null) ?? { done: 0, asked: raytraced };
          if (!samples || got.done < samples.done) samples = got;
          if (!got.done) warnings.add('no raytraced sample was made in the time: this is the normal view, not a raytraced one');
        }
        for (const [id, msg] of res.errors) {
          const n = drawn.nodes.find((x) => x.id === id);
          // the built-in skies are files the app downloads; only the studio is made in code
          warnings.add(n?.type === 'sky' && n.params.sky !== 'studio' ? 'only the studio sky can be drawn here; the link shows the one you chose' : `${n?.label ?? id}: ${msg}`);
        }
        const v = res.value as ImageValue | MaskValue | null;
        if (!v || typeof v !== 'object' || !('texture' in v)) throw new Error([...warnings][0] ?? 'Nothing is connected to the output.');
        const reading = performance.now();
        dev.retain(v.texture);
        dev.begin();
        try {
          const data = await dev.read(v, false);
          // over black: a see-through background would look different in every viewer
          const png = await tools.png(data, v.width, v.height, width, height);
          const scene = drawn.nodes.filter((n) => n.type === 'scene-3d').reduce((s, n) => s + (res.timings.get(n.id) ?? 0), 0);
          return { png, sceneMs: scene + performance.now() - reading };
        } finally {
          dev.end();
          dev.release(v.texture);
        }
      };
      /**
       * The first moment of a heavy scene: drawn light first, so there is a picture whatever happens, then as asked when the time its 3D
       * Scene took says that fits. Material presets that take too long to make are left for plain colours, at half the size.
       */
      const firstLight = async (t: number): Promise<void> => {
        const lit = light!;
        const started = performance.now();
        // presets are made node by node, so they can be given up between two
        let stopped = false;
        const giveUp = started + (end - started) * 0.42;
        engine.shouldAbort = hasPresetLooks(lit.graph) ? () => (stopped ||= performance.now() > giveUp) : null;
        let drawn: { png: Uint8Array; sceneMs: number } | null = null;
        const before = new Set(warnings);
        try {
          drawn = await frameOf(lit.graph, t, by);
        } catch (err) {
          if (!stopped) throw err;
        } finally {
          engine.shouldAbort = null;
        }
        if (stopped) {
          warnings.clear();
          for (const w of before) warnings.add(w);
          graph = plainLooks(lit.graph, registry);
          const k = 0.5;
          if (graph.project.lengthMode !== 'absolute') graph = { ...graph, project: { ...graph.project, width: Math.max(1, Math.round(graph.project.width * k)), height: Math.max(1, Math.round(graph.project.height * k)) } };
          (width = Math.max(1, Math.round(width * k))), (height = Math.max(1, Math.round(height * k)));
          leftOut = [...lit.left, 'plain colours instead of material presets', 'half size'];
          frames.push((await frameOf(graph, t, by)).png);
          return;
        }
        leftOut = lit.left;
        frames.push(drawn!.png);
        // the same picture with everything: only the 3D Scene is drawn again
        if (over() || performance.now() + drawn!.sceneMs * lit.factor * 1.3 > by) {
          graph = lit.graph;
          return;
        }
        const full = await frameOf(graph, t, by);
        frames[0] = full.png;
        leftOut = [];
      };
      let slowest = 0;
      for (const [i, t] of times.entries()) {
        if (over()) break;
        const started = performance.now();
        // not another one when the ones so far took longer than what is left
        if (frames.length && started + slowest * 0.8 > by) {
          warnings.add(missed(frames.length));
          break;
        }
        if (i === 0 && light) await firstLight(t);
        else frames.push((await frameOf(graph, t, started + Math.max(0, by - started) / (times.length - i))).png);
        slowest = Math.max(slowest, performance.now() - started);
      }
      return await join(frames, width, height, scene, said(), samples);
    } finally {
      engine.shouldAbort = null;
      engine.clear();
      host.dropCaches?.();
      host.close?.();
    }
  };

  const measure = async (graph: GraphDoc, ids: readonly string[]): Promise<Map<string, ModelPart[]>> => {
    const run = async () => {
      const dev = await open();
      await loadBooleans();
      const host = await tools.host(dev, graph);
      const engine = new Engine(dev, registry, host);
      try {
        const out = new Map<string, ModelPart[]>();
        for (const id of ids) {
          const res = await engine.evaluate({ graph, node: id, port: 'model', seconds: 0, item: 0, itemCount: 1, proxy: 1, quality: 'preview' });
          const v = res.value as ModelValue | null;
          if (v?.kind === 'model') out.set(id, v.parts);
        }
        return out;
      } finally {
        engine.clear();
        host.dropCaches?.();
        host.close?.();
      }
    };
    const done = tail.then(run);
    tail = done.catch(() => undefined);
    return done;
  };

  const withPreview = async (p: Picture, asked: boolean | undefined): Promise<Picture> =>
    asked && Math.max(p.width, p.height) > PREVIEW_OVER ? { ...p, preview: await tools.shrink(p.png, PREVIEW_SIZE) } : p;

  const draw: PictureRenderer = (graph, opts) =>
    new Promise<Picture>((resolve, reject) => {
      const limit = opts.limitMs ?? o.limitMs ?? TIME_LIMIT_MS;
      // counted from the ask (a picture may wait for the one before it); raytracing stops early enough to finish inside it
      const end = performance.now() + limit;
      let by = end - Math.max(limit * 0.15, Math.min(8000, limit * 0.4));
      let late = false;
      let partial: () => Promise<Picture> | null = () => null;
      const timer = setTimeout(() => {
        late = true;
        const have = partial();
        const nothing = new Error(`No picture: rendering took longer than ${Math.round(limit / 1000)} s. Ask for a smaller size, an earlier time or quality "quick".`);
        if (have) have.then((p) => withPreview(p, opts.preview)).then(resolve, () => reject(nothing));
        else reject(nothing);
      }, limit);
      tail = tail.then(async () => {
        if (late) return;
        if (opts.byMs !== undefined) by = performance.now() + opts.byMs;
        try {
          resolve(await withPreview(await render(graph, opts, by, end, () => late, (make) => (partial = make)), opts.preview));
        } catch (err) {
          reject(new Error(errorMessage(err)));
        } finally {
          clearTimeout(timer);
        }
      });
    });
  draw.measure = measure;
  return draw;
}
