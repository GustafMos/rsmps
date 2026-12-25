/**
 * The desktop app's hidden drawing page (draw.html, desktop/draw.mjs): pictures and clips for an AI assistant, drawn with the app's
 * own engine and exporter. No screen, no editor. The main process calls `__rsmpsDraw` with a job id; the page fetches the job's
 * input from `./__draw/job/<id>`, posts the bytes it makes to `./__draw/out/<id>` and answers a small object.
 *
 * The person's own files of a job (`media` in its input) come from `./__draw/media/<id>/<file>/<part>`, by number only, are in the
 * library while the job runs and are never written to storage.
 */
import { enabledOutputs, outputNodes, selectOutputs } from '../engine/graph';
import type { GraphDoc, NodeInstance } from '../engine/types';
import { assetIdsOf, createIo } from '../io';
import type { Io } from '../io/api';
import { ioBakeDeps, type BakeDeps } from '../io/site/bake';
import type { Library } from '../io/library';
import { buildLiveZip } from '../io/site/live-export-app';
import { MAX_FRAMES, createPictureRendererWith, withRaytraced, type PictureOptions, type PictureRenderer, type PictureTools } from '../io/picture-core';
import { errorMessage } from '../io/util';

const NO_MEDIA = "media is not loaded for the assistant's pictures: add it in the app";
/** A node's words for media that is not there: one line for the whole graph says it instead. */
const MEDIA_ERROR = /Media file is missing|missing from Media/;
const SHEET_SIZE = 384;
/** Raytracing samples per frame of a clip: what the command line's clips use. A scene's own number is for a single final picture. */
const CLIP_SAMPLES = 16;
const SHEET_LIMIT_MS = 10 * 60 * 1000;

/** A file of the job, as described by the main process (src/mcp/folder-media.ts). */
interface JobMedia {
  id: string;
  name: string;
  fps?: number;
  sequence?: boolean;
  parts: string[];
}

interface SiteAsk {
  graph: GraphDoc;
  pageId: string;
  media?: JobMedia[];
}

interface ClipAsk {
  media?: JobMedia[];
  graph: GraphDoc;
  seconds: number;
  fps: number;
  size: number;
  raytraced: boolean;
}

const bytesOf = async (canvas: OffscreenCanvas): Promise<Uint8Array> => new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
const bitmap = (png: Uint8Array): Promise<ImageBitmap> => createImageBitmap(new Blob([png as BlobPart], { type: 'image/png' }));

/** A canvas over `background`, resized with the browser's best filter. */
function canvasOf(width: number, height: number, background: string): { canvas: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D } {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

function browserTools(io: Io): PictureTools {
  // the renderer closes the host after each picture: the app's library stays open
  const library = io.library as unknown as Record<string | symbol, unknown>;
  const host = new Proxy(library, {
    get(target, key) {
      if (key === 'close' || key === 'dropCaches') return undefined;
      const value = target[key];
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  }) as unknown as Awaited<ReturnType<PictureTools['host']>>;
  return {
    gpu: async () => io.engine.gpu,
    host: async () => host,
    async png(rgba, width, height, toWidth, toHeight) {
      // straight alpha in; drawn over black, as a see-through background looks different in every viewer
      const image = await createImageBitmap(new ImageData(new Uint8ClampedArray(rgba), width, height));
      const { canvas, ctx } = canvasOf(toWidth, toHeight, '#000000');
      ctx.drawImage(image, 0, 0, toWidth, toHeight);
      image.close();
      return bytesOf(canvas);
    },
    async join(pngs, width, height) {
      const { canvas, ctx } = canvasOf(width * pngs.length + 4 * (pngs.length - 1), height, '#808080');
      for (const [i, png] of pngs.entries()) {
        const image = await bitmap(png);
        ctx.drawImage(image, i * (width + 4), 0);
        image.close();
      }
      return bytesOf(canvas);
    },
    async rgb(png) {
      const image = await bitmap(png);
      const { ctx } = canvasOf(image.width, image.height, '#000000');
      ctx.drawImage(image, 0, 0);
      image.close();
      const { data } = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
      const out = new Uint8Array((data.length / 4) * 3);
      for (let i = 0, o = 0; i < data.length; i += 4, o += 3) out.set(data.subarray(i, i + 3), o);
      return out;
    },
    async shrink(png, maxSide) {
      const image = await bitmap(png);
      const k = Math.min(1, maxSide / Math.max(image.width, image.height));
      const { canvas, ctx } = canvasOf(Math.max(1, Math.round(image.width * k)), Math.max(1, Math.round(image.height * k)), '#000000');
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      image.close();
      return bytesOf(canvas);
    },
  };
}

async function jobInput<T>(id: string): Promise<T> {
  const res = await fetch(`./__draw/job/${id}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('The drawing job is gone.');
  return (await res.json()) as T;
}

async function mediaFile(id: string, file: number, part: number): Promise<Blob> {
  const res = await fetch(`./__draw/media/${id}/${file}/${part}`, { cache: 'no-store' });
  if (!res.ok) throw new Error((await res.text()) || 'A media file of the job could not be read.');
  return res.blob();
}

/** Runs `work` with the job's files in the library; two jobs may share one. */
function lender(io: Io) {
  const lent = new Map<string, { users: number; ready: Promise<void> }>();
  return async <T>(id: string, media: JobMedia[] | undefined, work: () => Promise<T>): Promise<T> => {
    const mine: string[] = [];
    try {
      for (const [i, m] of (media ?? []).entries()) {
        let entry = lent.get(m.id);
        if (!entry) {
          const load = async () => {
            const parts: Blob[] = [];
            for (let k = 0; k < m.parts.length; k++) parts.push(await mediaFile(id, i, k));
            await (io.library as Library).lend(m.id, m.name, parts, m.sequence ? m.fps : undefined);
          };
          lent.set(m.id, (entry = { users: 0, ready: load() }));
        }
        entry.users++;
        mine.push(m.id);
        await entry.ready;
      }
      return await work();
    } finally {
      for (const asset of mine) {
        const entry = lent.get(asset)!;
        if (--entry.users) continue;
        lent.delete(asset);
        await io.library.remove(asset);
      }
    }
  };
}

async function send(id: string, name: 'picture' | 'preview' | 'sheet' | 'video' | 'site', body: Blob | Uint8Array, about = ''): Promise<void> {
  const res = await fetch(`./__draw/out/${id}?name=${name}${about}`, { method: 'POST', body: body as BodyInit });
  if (!res.ok) throw new Error((await res.text()) || 'The file could not be handed over.');
}

async function main(): Promise<void> {
  await document.fonts?.load("700 16px 'Pixeloid'").catch(() => undefined); // the Text node's own font, before the first picture
  const io = await createIo();
  const picture: PictureRenderer = createPictureRendererWith(io.registry, browserTools(io));
  const progress = new Map<string, string>();
  const running = new Map<string, AbortController>();

  /** The graph refers to media: none of it is here (the library is empty). */
  const noMedia = (graph: GraphDoc): boolean => [...assetIdsOf(graph, io.registry)].some((id) => !io.library.assetInfo(id));

  const withMedia = lender(io);

  const draw = async (id: string) => {
    const { graph, opts, media } = await jobInput<{ graph: GraphDoc; opts: PictureOptions; media?: JobMedia[] }>(id);
    return withMedia(id, media, () => drawNow(id, graph, opts));
  };

  const drawNow = async (id: string, graph: GraphDoc, opts: PictureOptions) => {
    const missing = noMedia(graph);
    let p;
    try {
      p = await picture(graph, opts);
    } catch (err) {
      const why = errorMessage(err);
      throw new Error(missing && MEDIA_ERROR.test(why) ? `No picture: ${NO_MEDIA}.` : why);
    }
    await send(id, 'picture', p.png);
    if (p.preview) await send(id, 'preview', p.preview);
    const warnings = missing ? [NO_MEDIA, ...p.warnings.filter((w) => !MEDIA_ERROR.test(w))] : p.warnings;
    return { width: p.width, height: p.height, warnings, tone: p.tone, samples: p.samples };
  };

  /** A copy of the graph that the exporter turns into one video: the first picture Output, the asked size, speed and length. */
  const forClip = (ask: ClipAsk): { graph: GraphDoc; out: NodeInstance; frames: number } => {
    const graph = withRaytraced(ask.graph, ask.raytraced);
    const out = selectOutputs(graph, io.registry).nodes[0] ?? outputNodes(graph, io.registry).find((n) => n.type === 'image-out');
    if (!out) throw new Error('This graph has no Output node (image-out) with a picture.');
    const frames = Math.max(1, Math.min(MAX_FRAMES, Math.round(ask.seconds * ask.fps)));
    const { width, height } = graph.project;
    const k = ask.size / Math.max(width, height);
    const even = (v: number) => Math.max(2, Math.round((v * k) / 2) * 2);
    // sizes in real pixels change the picture when the canvas changes: there the Output does the resizing
    const absolute = graph.project.lengthMode === 'absolute';
    const sized = absolute ? { frame: 'custom', frameWidth: even(width), frameHeight: even(height), conform: 'stretch' } : { frame: 'project' };
    const others = new Set(enabledOutputs(graph, io.registry).filter((n) => n.type === 'image-out' && n.id !== out.id).map((n) => n.id));
    const nodes = graph.nodes.map((n) => {
      if (n.type === 'scene-3d' && n.params.raytraced === true) return { ...n, params: { ...n.params, rtRenderSamples: CLIP_SAMPLES } };
      // the sound of an Audio Output goes into the video, so it stays on
      if (others.has(n.id)) return { ...n, params: { ...n.params, enabled: false, sendTo: [] } };
      if (n.id !== out.id) return n;
      return { ...n, bypass: false, params: { ...n.params, ...sized, enabled: true, sendTo: [], kind: 'video', codec: 'avc', videoFor: 'general', orientation: 'as-is', scale: 1, autoBitrate: false, bitrate: 8, name: 'clip' } };
    });
    const project = { ...graph.project, fps: ask.fps, duration: frames / ask.fps, loops: 1, ...(absolute ? {} : { width: even(width), height: even(height) }) };
    return { graph: { ...graph, nodes, project }, out, frames };
  };

  /** Up to four moments side by side, so the clip can be looked at. */
  const sheet = async (id: string, graph: GraphDoc, seconds: number, fps: number): Promise<void> => {
    const last = Math.max(0, seconds - 1 / fps);
    const times = [...new Set([0, 1, 2, 3].map((i) => Math.round(((i * last) / 3) * 1000) / 1000))];
    const p = await picture(graph, { times, size: SHEET_SIZE, quality: 'quick', limitMs: SHEET_LIMIT_MS });
    await send(id, 'sheet', p.png);
  };

  /** "Export website" for a live Page, as the app's own button does it (src/io/site/live-export-app.ts). */
  const site = async (id: string) => {
    const { graph, pageId, media } = await jobInput<SiteAsk>(id);
    return withMedia(id, media, async () => {
      const deps: BakeDeps = {
        ...ioBakeDeps(io),
        prepare: async (temp, outputs, signal) => (io.processes.pending(temp, outputs).length ? io.processes.runPending(temp, outputs, { signal, item: 0, onResult: () => undefined }) : temp),
      };
      const live = await buildLiveZip(io, deps, graph, pageId, { item: 0 });
      await send(id, 'site', live.zip, `&size=${live.zip.size}`);
      return { programBytes: live.programBytes, baked: live.baked, notes: live.notes };
    });
  };

  const clip = async (id: string) => {
    const stop = new AbortController();
    running.set(id, stop);
    progress.set(id, 'starting');
    try {
      const ask = await jobInput<ClipAsk>(id);
      return await withMedia(id, ask.media, () => clipNow(id, ask, stop));
    } catch (err) {
      if (stop.signal.aborted) return { stopped: true };
      throw err;
    } finally {
      running.delete(id);
      progress.delete(id);
    }
  };

  const clipNow = async (id: string, ask: ClipAsk, stop: AbortController) => {
    const made = forClip(ask);
    const missing = noMedia(made.graph);
    const files = await io.exporter.run({
      graph: made.graph,
      outputs: [made.out.id],
      items: 'current',
      item: 0,
      zip: false,
      runProcesses: true,
      signal: stop.signal,
      onProgress: (p) => progress.set(id, `${Math.min(made.frames, Math.round(p.fraction * made.frames))} of ${made.frames} frames`),
    });
    const errors = files.find((f) => f.name === 'errors.txt');
    const said = errors ? (await errors.blob.text()).trim().split('\n').filter(Boolean).map((l) => l.replace(/^warning: /, '')) : [];
    const video = files.find((f) => /\.(mp4|webm)$/i.test(f.name));
    if (!video) throw new Error(said.join('; ') || 'No video was made.');
    const notes = missing ? [NO_MEDIA, ...said.filter((l) => !MEDIA_ERROR.test(l))] : said;
    const ext = /\.webm$/i.test(video.name) ? '.webm' : '.mp4';
    await send(id, 'video', video.blob, `&size=${video.blob.size}&ext=${ext}`);
    progress.set(id, 'drawing the stills');
    const seconds = made.graph.project.duration;
    await sheet(id, withRaytraced(ask.graph, ask.raytraced), seconds, ask.fps).catch(() => undefined); // the video is what counts
    return { ext, notes, words: `${made.frames} of ${made.frames} frames, ${seconds.toFixed(1)} s of video at ${ask.fps} fps` };
  };

  // a failure comes back as words: an error thrown through the main process loses them
  const said = <T>(work: (id: string) => Promise<T>) => (id: string) => work(id).catch((err: unknown) => ({ error: errorMessage(err) }));
  (window as unknown as Record<string, unknown>).__rsmpsDraw = {
    picture: said(draw),
    clip: said(clip),
    site: said(site),
    progress: (id: string) => progress.get(id) ?? '',
    cancel: (id: string) => {
      running.get(id)?.abort();
      return running.has(id);
    },
  };
}

void main().catch((err: unknown) => {
  (window as unknown as Record<string, unknown>).__rsmpsDrawFailed = errorMessage(err);
});
