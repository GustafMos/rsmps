/**
 * Website export. The pictures wired into the pages are rendered by the ordinary exporter from a TEMPORARY graph (the project's own
 * graph is never changed): one temporary Output per wired picture, a video when it moves and a PNG when it is still. The result is the
 * site's files (HTML, CSS, assets) for zip.ts.
 */
import { canEncodeVideo } from 'mediabunny';
import type { Registry } from '../../engine/define';
import { connect, upstream } from '../../engine/graph';
import { PAGE_TYPE } from '../../engine/lib/page-blocks';
import type { GraphDoc, ImageValue, NodeInstance } from '../../engine/types';
import type { ExportRequest, ExportedFile, Io } from '../api';
import { hashString, throwIfAborted, totalFramesOf } from '../util';
import { SITE_CSS, pageDocument, pageFileNames, slug, type PageMedia } from './html';
import { inlineProjects } from '../../engine/lib/project-list-inline';
import { buildSite, type Site, type SiteSource } from './model';
import { zipSite } from './zip';

export interface BakeDeps {
  registry: Registry;
  /** 'video', 'image'... of a Media In file. */
  assetKind(id: string): string | undefined;
  /** A small fingerprint of the picture `node` (a temporary Output) shows at `seconds`; `still` when the engine knows no frame differs. */
  look(graph: GraphDoc, node: string, seconds: number, item: number): Promise<{ hash: string; still: boolean }>;
  run(req: ExportRequest): Promise<ExportedFile[]>;
  /** Can this browser write an H.264 MP4 of this size? If not the videos are VP9 WebM. */
  canH264(width: number, height: number, fps: number): Promise<boolean>;
  /** Run any processes the temporary Outputs need first; returns the graph to render. */
  prepare?(graph: GraphDoc, outputs: string[], signal?: AbortSignal): Promise<GraphDoc>;
}

export interface BakeOptions {
  item: number;
  signal?: AbortSignal;
  renderQuality?: 'proxy' | 'high';
  onProgress?: (p: { label: string; fraction: number }) => void;
}

export interface BakedSite {
  /** Path inside the zip to contents. */
  files: Record<string, Uint8Array | string>;
  title: string;
  /** Seconds of one video loop (0 when there is no video). */
  loopSeconds: number;
}

const BG: Record<'dark' | 'light', [number, number, number, number]> = {
  dark: [15 / 255, 16 / 255, 18 / 255, 1],
  light: [247 / 255, 247 / 255, 245 / 255, 1],
};

interface Asset {
  source: SiteSource;
  look: 'dark' | 'light';
  size: number;
  /** File name without extension, inside assets/. */
  name: string;
  moving?: boolean;
}

const keyOf = (s: SiteSource, look: string) => `${s.node}|${s.port}|${look}`;

function assetsOf(site: Site): Map<string, Asset> {
  const out = new Map<string, Asset>();
  const files = pageFileNames(site);
  site.pages.forEach((page, i) => {
    const base = i === 0 ? 'home' : files[i].replace(/\.html$/, '');
    let n = 0;
    for (const b of page.blocks) {
      if (b.type !== 'media' || !b.source) continue;
      const key = keyOf(b.source, page.look);
      const had = out.get(key);
      if (had) had.size = Math.max(had.size, page.mediaSize);
      else out.set(key, { source: b.source, look: page.look, size: page.mediaSize, name: `${base}-${++n}` });
    }
  });
  return out;
}

/** The frame of a baked picture: the project's shape, long side = the page's media size, both sides even (video needs it). */
export function mediaFrame(project: { width: number; height: number }, size: number): { width: number; height: number } {
  const k = size / Math.max(project.width, project.height);
  const even = (n: number) => Math.max(2, Math.round((n * k) / 2) * 2);
  return { width: even(project.width), height: even(project.height) };
}

/**
 * A throwaway copy of the graph: the project's Outputs and Audio Outs (and Page nodes, which render nothing) are left out (so videos carry no sound), one pass of the master
 * loop is the length. `graph` is not changed; nodes are shared, never edited.
 */
export function tempGraph(graph: GraphDoc, registry: Registry): GraphDoc {
  const sinks = new Set(graph.nodes.filter((n) => n.type === PAGE_TYPE || registry.get(n.type)?.category === 'output').map((n) => n.id));
  const p = graph.project;
  const loop = p.loopLength;
  const duration = typeof loop === 'number' && loop > 0 && loop < p.duration ? loop : p.duration;
  return {
    ...graph,
    project: { ...p, duration, loops: 1 },
    nodes: graph.nodes.filter((n) => !sinks.has(n.id)),
    edges: graph.edges.filter((e) => !sinks.has(e.from.node) && !sinks.has(e.to.node)),
  };
}

const node = (id: string, type: string, params: Record<string, unknown>, label?: string): NodeInstance => ({ id, type, x: 0, y: 0, params, ...(label ? { label } : {}) });

/** Add a temporary Output fed by `from`. */
function addOutput(g: GraphDoc, registry: Registry, id: string, from: { node: string; port: string }, params: Record<string, unknown>, label: string): GraphDoc {
  const withNode = { ...g, nodes: [...g.nodes, node(id, 'image-out', params, label)] };
  return connect(withNode, registry, from, { node: id, port: 'image' });
}

/** The throwaway graph that plays only `source`: one Audio Out, so the sound file holds what is wired into Music and nothing else. */
export function musicGraph(graph: GraphDoc, registry: Registry, source: SiteSource, id = '__site-music'): GraphDoc {
  const g = tempGraph(graph, registry);
  return connect({ ...g, nodes: [...g.nodes, node(id, 'audio-out', {})] }, registry, source, { node: id, port: 'audio' });
}

const AUDIO_FILE = /\.(m4a|mp3|ogg|webm|wav)$/;

/** Does the picture move? A video file upstream, or different frames at the start, one frame on, a third and two thirds in. */
async function isMoving(deps: BakeDeps, g: GraphDoc, out: string, opts: BakeOptions): Promise<boolean> {
  const up = upstream(g, out);
  const video = g.nodes.some((n) => up.has(n.id) && n.type === 'media-in' && Array.isArray(n.params.assets) && n.params.assets.some((a) => typeof a === 'string' && deps.assetKind(a) === 'video'));
  if (video) return true;
  const frames = totalFramesOf(g.project);
  if (frames <= 1) return false;
  let first: string | null = null;
  for (const f of new Set([0, 1, Math.floor(frames / 3), Math.floor((2 * frames) / 3)])) {
    throwIfAborted(opts.signal);
    const seen = await deps.look(g, out, f / g.project.fps, opts.item);
    if (seen.still) return false;
    if (first === null) first = seen.hash;
    else if (seen.hash !== first) return true;
  }
  return false;
}

export async function bakeSite(deps: BakeDeps, project: GraphDoc, rootId: string, opts: BakeOptions): Promise<BakedSite> {
  const graph = inlineProjects(project, deps.registry);
  const site = buildSite(graph, rootId);
  if (!site) throw new Error('Pick a Page node to export.');
  const { registry } = deps;
  const assets = assetsOf(site);
  const files: Record<string, Uint8Array | string> = {};
  const media = new Map<string, PageMedia>();
  let loopSeconds = 0;

  if (assets.size) {
    opts.onProgress?.({ label: 'Looking at the pictures…', fraction: 0 });
    const list = [...assets.values()];
    let probe = tempGraph(graph, registry);
    // a switched-off Audio Out means "no sound track", also for a video file that brings its own sound
    probe = { ...probe, nodes: [...probe.nodes, node('__site-mute', 'audio-out', { enabled: false })] };
    const probeIds = list.map((_, i) => `__site-probe${i}`);
    list.forEach((a, i) => (probe = addOutput(probe, registry, probeIds[i], a.source, {}, a.name)));
    if (deps.prepare) probe = await deps.prepare(probe, probeIds, opts.signal);
    for (let i = 0; i < list.length; i++) list[i].moving = await isMoving(deps, probe, probeIds[i], opts);

    let g: GraphDoc = { ...probe, nodes: probe.nodes.filter((n) => !probeIds.includes(n.id)), edges: probe.edges.filter((e) => !probeIds.includes(e.to.node)) };
    const outputs: string[] = [];
    const wanted: { asset: Asset; name: string; ext: RegExp }[] = [];
    const fps = g.project.fps;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const size = mediaFrame(g.project, a.size);
      const frame = { frame: 'custom', frameWidth: size.width, frameHeight: size.height, name: a.name };
      const id = `__site-out${i}`;
      if (!a.moving) {
        g = addOutput(g, registry, id, a.source, { ...frame, kind: 'image', imageFormat: 'png' }, `Picture ${a.name}`);
        outputs.push(id);
        wanted.push({ asset: a, name: a.name, ext: /\.png$/ });
        continue;
      }
      // video has no transparency: lay the picture over the page's background colour
      const bg = `__site-bg${i}`;
      const stack = `__site-stack${i}`;
      g = { ...g, nodes: [...g.nodes, node(bg, 'solid', { color: BG[a.look] }), node(stack, 'stack', {})] };
      g = connect(g, registry, { node: bg, port: 'image' }, { node: stack, port: 'images' });
      g = connect(g, registry, a.source, { node: stack, port: 'images' });
      const over = { node: stack, port: 'image' };
      const codec = (await deps.canH264(size.width, size.height, fps)) ? 'avc' : 'vp9';
      g = addOutput(g, registry, id, over, { ...frame, kind: 'video', codec, videoFor: 'general' }, `Video ${a.name}`);
      g = addOutput(g, registry, `${id}-poster`, over, { ...frame, kind: 'image', imageFormat: 'jpeg', quality: 0.85 }, `Poster ${a.name}`);
      outputs.push(id, `${id}-poster`);
      wanted.push({ asset: a, name: a.name, ext: /\.(mp4|webm)$/ }, { asset: a, name: a.name, ext: /\.jpg$/ });
      loopSeconds = totalFramesOf(g.project) / fps;
    }
    throwIfAborted(opts.signal);
    const made = await deps.run({
      graph: g,
      outputs,
      items: 'current',
      item: opts.item,
      zip: false,
      runProcesses: !!deps.prepare,
      signal: opts.signal,
      ...(opts.renderQuality ? { renderQuality: opts.renderQuality } : {}),
      onProgress: (p) => opts.onProgress?.({ label: p.label, fraction: p.fraction * 0.98 }),
    });
    throwIfAborted(opts.signal);
    for (const w of wanted) {
      const file = made.find((f) => f.name.startsWith(`${w.name}.`) && w.ext.test(f.name));
      if (!file) {
        const why = await made.find((f) => f.name === 'errors.txt')?.blob.text();
        throw new Error(why?.trim() || `The picture ${w.name} could not be rendered.`);
      }
      const path = `assets/${file.name}`;
      files[path] = new Uint8Array(await file.blob.arrayBuffer());
      const key = keyOf(w.asset.source, w.asset.look);
      const had = media.get(key);
      if (/\.(mp4|webm)$/.test(file.name)) media.set(key, { kind: 'video', src: path, poster: had?.kind === 'image' ? had.src : undefined });
      else if (had?.kind === 'video') had.poster = path;
      else media.set(key, { kind: 'image', src: path });
    }
  }

  // one sound file per wired sound, rendered apart from the pictures so no video gets it as its sound track
  const names0 = pageFileNames(site);
  const tracks = new Map<string, { source: SiteSource; name: string }>();
  site.pages.forEach((page, i) => {
    const base = i === 0 ? 'home' : names0[i].replace(/\.html$/, '');
    for (const b of page.blocks) {
      if (b.type !== 'music' || !b.source) continue;
      const key = keyOf(b.source, 'music');
      if (!tracks.has(key)) tracks.set(key, { source: b.source, name: `${base}-music` });
    }
  });
  for (const [key, t] of tracks) {
    throwIfAborted(opts.signal);
    opts.onProgress?.({ label: 'Making the music…', fraction: 0.98 });
    const id = '__site-music';
    let g = musicGraph(graph, registry, t.source, id);
    if (deps.prepare) g = await deps.prepare(g, [id], opts.signal);
    const made = await deps.run({ graph: g, outputs: [id], items: 'current', item: opts.item, zip: false, audioFormat: 'm4a', runProcesses: !!deps.prepare, signal: opts.signal });
    throwIfAborted(opts.signal);
    const file = made.find((f) => AUDIO_FILE.test(f.name));
    if (!file) {
      const why = await made.find((f) => f.name === 'errors.txt')?.blob.text();
      throw new Error(why?.trim() || 'The music could not be made.');
    }
    const path = `assets/${t.name}${AUDIO_FILE.exec(file.name)![0]}`;
    files[path] = new Uint8Array(await file.blob.arrayBuffer());
    media.set(key, { kind: 'audio', src: path });
    loopSeconds = totalFramesOf(g.project) / g.project.fps;
  }

  opts.onProgress?.({ label: 'Writing the pages…', fraction: 0.99 });
  // an empty picture slot is only a hint for the editor: the website leaves it out
  const clean: Site = { pages: site.pages.map((p) => ({ ...p, blocks: p.blocks.filter((b) => (b.type !== 'media' && b.type !== 'music') || b.source) })) };
  const names = pageFileNames(clean);
  clean.pages.forEach((page, i) => {
    files[names[i]] = pageDocument(clean, i, { media: (s, slot) => media.get(keyOf(s, slot === 0 ? 'music' : page.look)) ?? null });
  });
  files['style.css'] = SITE_CSS;
  return { files, title: site.pages[0].title, loopSeconds };
}

export async function buildWebsiteZip(deps: BakeDeps, graph: GraphDoc, rootId: string, opts: BakeOptions): Promise<{ zip: Blob; fileName: string; loopSeconds: number }> {
  const site = await bakeSite(deps, graph, rootId, opts);
  const zip = await zipSite(site.files);
  throwIfAborted(opts.signal);
  return { zip, fileName: `${slug(site.title) || 'my'}-website.zip`, loopSeconds: site.loopSeconds };
}

/** Side of the small frames the still / moving question looks at. */
const LOOK_SIDE = 192;

/** The real app behind BakeDeps. */
export function ioBakeDeps(io: Io): BakeDeps {
  return {
    registry: io.registry,
    assetKind: (id) => io.library.assetInfo(id)?.kind,
    look: async (graph, id, seconds, item) => {
      let hash = '';
      let still = false;
      await io.evaluate(graph, id, {
        seconds,
        item,
        proxy: Math.min(1, LOOK_SIDE / Math.max(graph.project.width, graph.project.height)),
        use: async (v) => {
          still = io.engine.isStill(graph, id);
          const image = v as ImageValue | null;
          if (image && 'texture' in image) hash = hashString((await io.engine.gpu.read(image, true, true)).join(','));
        },
      });
      return { hash, still };
    },
    run: (req) => io.exporter.run(req),
    canH264: (width, height, frameRate) => canEncodeVideo('avc', { width, height, frameRate }).catch(() => false),
  };
}
