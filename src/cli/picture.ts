/**
 * One still picture (or a few times side by side) of a graph, headless, for the MCP server's `make_scene` / `render_picture` and
 * `rsmps model scene --picture`. One GPU per process, one render at a time, with a time limit.
 */
import sharp from 'sharp';
import type { Registry } from '../engine/define';
import { Engine } from '../engine/engine';
import { Gpu, createHeadlessDevice } from '../engine/gpu/gpu';
import { loadBooleans } from '../engine/lib/recipe';
import { rtExport } from '../engine/lib/raytrace/rt-render';
import { modelerShape } from '../engine/lib/recipe/node';
import type { GraphDoc, ImageValue, MaskValue, ModelPart, ModelValue } from '../engine/types';
import { errorMessage } from '../io/util';
import { NodeHost } from './host';
import { selectOutputs } from './render';

export const MAX_TIMES = 4;
export const MAX_SIZE = 2048;
/** Samples of a "best" raytraced picture. */
export const BEST_SAMPLES = 256;
/** MCP clients give up at 60 s. */
export const TIME_LIMIT_MS = 55000;

export interface PictureOptions {
  /** Seconds into the clip; several are joined side by side. */
  times?: number[];
  /** Longest side of one picture in pixels. */
  size?: number;
  quality?: 'quick' | 'good' | 'best';
  /** For a picture that takes its time (src/mcp/jobs.ts): stop tracing this many ms after it starts, and give up after `limitMs`. */
  byMs?: number;
  limitMs?: number;
}

export interface Picture {
  png: Uint8Array;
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

export function toneLine(shares: { white: number; black: number }[]): string | undefined {
  const white = Math.max(0, ...shares.map((s) => s.white));
  const black = Math.max(0, ...shares.map((s) => s.black));
  if (white > 0.03) return `! ${Math.round(white * 100)}% of the picture is blown out to white: lower sky.brightness, sun.strength or finish.exposure`;
  if (black > 0.4) return `! ${Math.round(black * 100)}% of the picture is nearly black: raise sky.brightness, ambient, sun.strength or finish.exposure`;
  return undefined;
}

export type PictureRenderer = ((graph: GraphDoc, opts: PictureOptions) => Promise<Picture>) & {
  /** The 3D parts on the 3D Model output of these nodes at the start of the clip (make_scene measures what it cannot work out itself). */
  measure?: (graph: GraphDoc, nodes: readonly string[]) => Promise<Map<string, ModelPart[]>>;
};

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

export function createPictureRenderer(registry: Registry, o: { device?: () => Promise<GPUDevice>; limitMs?: number } = {}): PictureRenderer {
  let gpu: Promise<Gpu> | null = null;
  let tail: Promise<unknown> = Promise.resolve();

  const open = (): Promise<Gpu> => {
    gpu ??= (o.device ?? createHeadlessDevice)().then(
      (d) => new Gpu(d),
      () => {
        gpu = null;
        throw new Error(NO_GPU);
      },
    );
    return gpu;
  };

  /** The frames drawn so far side by side (one frame as it is). */
  const join = async (frames: Buffer[], width: number, height: number, warnings: Set<string>, samples?: Picture['samples']): Promise<Picture> => {
    const tone = toneLine(await Promise.all(frames.map(async (f) => toneShares(await sharp(f).removeAlpha().raw().toBuffer()))));
    const total = width * frames.length + 4 * (frames.length - 1);
    const png =
      frames.length === 1
        ? frames[0]
        : await sharp({ create: { width: total, height, channels: 3, background: '#808080' } })
            .composite(frames.map((input, i) => ({ input, left: i * (width + 4), top: 0 })))
            .png()
            .toBuffer();
    return { png, width: total, height, warnings: [...warnings], ...(tone ? { tone } : {}), ...(samples ? { samples } : {}) };
  };

  /** `by`: when the pictures should be done. `soFar` keeps what is drawn, for when the hard limit comes first. */
  const render = async (input: GraphDoc, opts: PictureOptions, by: number, over: () => boolean, soFar: (make: () => Promise<Picture> | null) => void): Promise<Picture> => {
    const quality = opts.quality ?? 'quick';
    const size = Math.min(MAX_SIZE, Math.max(64, Math.round(opts.size ?? 512)));
    const asked = opts.times?.length ? opts.times : [0];
    const times = asked.slice(0, MAX_TIMES);
    const { graph, width, height, raytraced } = forPicture(input, quality, size);
    let samples: Picture['samples'];
    // the same graph, moment and size asked again goes on with the samples it has
    const same = JSON.stringify([graph.nodes.map((n) => [n.id, n.type, n.bypass, n.params]), graph.edges, graph.project]);
    const out = selectOutputs(graph, registry).nodes[0];
    if (!out) throw new Error('This graph has no Output node (image-out) with a picture.');
    const dev = await open();
    await loadBooleans();
    const host = new NodeHost(dev, { sequenceFps: graph.project.fps });
    const engine = new Engine(dev, registry, host);
    const warnings = new Set<string>();
    // no time is left out or moved without saying so
    if (asked.length > times.length) warnings.add(`at most ${MAX_TIMES} times: ${asked.slice(MAX_TIMES).join(', ')} s not drawn`);
    const beyond = times.filter((t) => t < 0 || t > graph.project.duration);
    if (beyond.length) warnings.add(`${beyond.join(', ')} s is outside the ${graph.project.duration} s clip: the nearest end is drawn`);
    const missed = (drawn: number) => `only ${drawn} of ${times.length} times were drawn in time (not ${times.slice(drawn).join(', ')} s; a picture has a time limit: ask for fewer times, a smaller picture_size or picture "quick")`;
    try {
      for (const n of graph.nodes) {
        const assets = n.params.assets;
        if (!n.bypass && Array.isArray(assets)) for (const id of assets) if (typeof id === 'string') await host.register(id);
      }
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
      const frames: Buffer[] = [];
      soFar(() => (frames.length ? join([...frames], width, height, new Set([...warnings, missed(frames.length)]), samples) : null));
      let slowest = 0;
      for (const [i, t] of times.entries()) {
        if (over()) break;
        const started = performance.now();
        // not another one when the ones so far took longer than what is left
        if (frames.length && started + slowest * 0.8 > by) {
          warnings.add(missed(frames.length));
          break;
        }
        const seconds = Math.min(Math.max(0, t), graph.project.duration);
        rtExport.last = null;
        rtExport.keep = raytraced ? `${seconds} ${same}` : null;
        const res = await engine.evaluate({ graph, node: out.id, seconds, item: 0, itemCount: 1, proxy: 1, quality: 'final', deadline: started + Math.max(0, by - started) / (times.length - i) });
        for (const note of res.notes?.values() ?? []) if (/stopped at|no time for|Raytrac.*normal (picture|view)|[Rr]aytrac.*(switched off|too)/.test(note)) warnings.add(note);
        rtExport.keep = null;
        if (raytraced) {
          // nothing was traced: whatever the reason, this is the normal view, and that has to be said
          const got = (rtExport.last as { done: number; asked: number } | null) ?? { done: 0, asked: raytraced };
          if (!samples || got.done < samples.done) samples = got;
          if (!got.done) warnings.add('no raytraced sample was made in the time: this is the normal view, not a raytraced one');
        }
        for (const [id, msg] of res.errors) {
          const n = graph.nodes.find((x) => x.id === id);
          // the built-in skies are files the app downloads; only the studio is made in code
          warnings.add(n?.type === 'sky' && n.params.sky !== 'studio' ? 'only the studio sky can be drawn here; the link shows the one you chose' : `${n?.label ?? id}: ${msg}`);
        }
        const v = res.value as ImageValue | MaskValue | null;
        if (!v || typeof v !== 'object' || !('texture' in v)) throw new Error([...warnings][0] ?? 'Nothing is connected to the output.');
        dev.retain(v.texture);
        dev.begin();
        try {
          const data = await dev.read(v, false);
          // over black: a see-through background would look different in every viewer
          frames.push(
            await sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width: v.width, height: v.height, channels: 4 } })
              .flatten({ background: '#000000' })
              .resize(width, height, { fit: 'fill' })
              .png()
              .toBuffer(),
          );
        } finally {
          dev.end();
          dev.release(v.texture);
        }
        slowest = Math.max(slowest, performance.now() - started);
      }
      return await join(frames, width, height, warnings, samples);
    } finally {
      engine.clear();
      host.dropCaches();
      host.close();
    }
  };

  const measure = async (graph: GraphDoc, ids: readonly string[]): Promise<Map<string, ModelPart[]>> => {
    const run = async () => {
      const dev = await open();
      await loadBooleans();
      const host = new NodeHost(dev, { sequenceFps: graph.project.fps });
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
        host.dropCaches();
        host.close();
      }
    };
    const done = tail.then(run);
    tail = done.catch(() => undefined);
    return done;
  };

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
        if (have) have.then(resolve, () => reject(nothing));
        else reject(nothing);
      }, limit);
      tail = tail.then(async () => {
        if (late) return;
        if (opts.byMs !== undefined) by = performance.now() + opts.byMs;
        try {
          resolve(await render(graph, opts, by, () => late, (make) => (partial = make)));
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
