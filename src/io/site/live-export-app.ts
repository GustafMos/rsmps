/**
 * "Export website" for a live layout, in the app: the same export as scripts/live-export (src/live/export-core.ts), with the
 * trace on a graphics device of its own (so what the viewer draws meanwhile is not in it), the media from the library and the
 * program from the pieces the build wrote to live-runtime/.
 */
import { gzipSync } from 'fflate';
import { createBrowserDevice, Gpu } from '../../engine/gpu/gpu';
import type { AssetInfo, GraphDoc } from '../../engine/types';
import { exportLive, type Baked, type ExportEnv, type ProgramFiles } from '../../live/export-core';
import { LiveHost } from '../../live/host';
import type { MediaEntry } from '../../live/media';
import { loadTranslator } from '../../live/translate';
import type { LiveManifest } from '../../../vite-plugins/live-runtime';
import type { Io } from '../api';
import { bakeSite, mediaFrame, type BakeDeps } from './bake';
import { slug } from './html';
import { zipSite } from './zip';

const RUNTIME_DIR = 'live-runtime/';
const WASM = 'live/rsmps-shaders.wasm';

const NOT_HERE = 'Live website export works in the installed or online app, not in a development copy.';

/** The program pieces these node types need, with everything they import, and the little file that starts them. */
export function programFiles(manifest: LiveManifest, types: readonly string[]): { files: string[]; start: string } {
  const pieces = [...new Set(types.map((t) => {
    const f = manifest.types[t];
    if (!f) throw new Error(`The node type "${t}" cannot be put on a live page.`);
    return f;
  }))].sort();
  const need = new Set<string>();
  const queue = [manifest.core, ...pieces];
  while (queue.length) {
    const f = queue.pop()!;
    if (need.has(f)) continue;
    need.add(f);
    queue.push(...(manifest.imports[f] ?? []));
  }
  const start = [
    `import{boot,startPageUi}from'./${manifest.core}';`,
    ...pieces.map((f, i) => `import*as n${i} from'./${f}';`),
    `boot([${pieces.map((_, i) => `n${i}`).join(',')}]);`,
    'startPageUi();',
  ].join('\n');
  return { files: [...need].sort(), start };
}

async function fetchProgram(base: string, types: readonly string[]): Promise<ProgramFiles> {
  const get = async (path: string): Promise<Uint8Array> => {
    const res = await fetch(new URL(RUNTIME_DIR + path, base).href);
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  };
  let manifest: LiveManifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(await get('manifest.json'))) as LiveManifest;
  } catch {
    throw new Error(typeof navigator !== 'undefined' && navigator.onLine === false ? 'The page files could not be fetched. Check that you are online, then export again.' : NOT_HERE);
  }
  const { files, start } = programFiles(manifest, types);
  const out: Record<string, Uint8Array | string> = { 'js/start.js': start };
  await Promise.all(files.map(async (f) => (out[`js/${f}`] = await get(f))));
  return { files: out, src: 'js/start.js', module: true, preload: files.map((f) => `js/${f}`) };
}

export interface LiveZip {
  zip: Blob;
  fileName: string;
  /** Gzipped bytes of everything but the media and fonts. */
  programBytes: number;
  baked: string[];
  notes: string[];
}

export async function buildLiveZip(
  io: Io,
  deps: BakeDeps,
  graph: GraphDoc,
  pageId: string,
  opts: { item: number; signal?: AbortSignal; renderQuality?: 'proxy' | 'high'; onProgress?: (p: { label: string; fraction: number }) => void },
): Promise<LiveZip> {
  const base = document.baseURI;
  const wasm = await fetch(new URL(WASM, base).href).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(NOT_HERE))));
  const device = await createBrowserDevice();
  const urls = new Map<string, string>();
  /** Assets made here (baked branches): never added to the library. */
  const extra = new Map<string, { info: AssetInfo; blob: Blob }>();
  const record = (id: string) => extra.get(id) ?? io.library.assetRecord?.(id) ?? null;
  const info = (id: string) => extra.get(id)?.info ?? io.library.assetInfo(id) ?? null;
  const blobOf = (id: string): Blob => {
    const r = record(id) as { info: AssetInfo; blob: Blob; frames?: Blob[] } | null;
    if (!r) throw new Error('A media file is missing. Add it to its node again.');
    if (r.frames?.length) throw new Error(`${r.info.name} is a folder of frames; a live page needs a video file or a picture.`);
    return r.blob;
  };
  const url = (id: string): string => {
    let u = urls.get(id);
    if (!u) urls.set(id, (u = URL.createObjectURL(blobOf(id))));
    return u;
  };
  const toWebp = async (canvas: OffscreenCanvas, quality: number) => new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality })).arrayBuffer());

  const env: ExportEnv = {
    registry: io.registry,
    device,
    translate: await loadTranslator(wasm),
    signal: opts.signal,
    progress: (label, fraction) => opts.onProgress?.({ label, fraction }),
    host: async (ids) => {
      const entries: MediaEntry[] = ids.flatMap((id) => {
        const i = info(id);
        if (!i || (i.kind !== 'image' && i.kind !== 'video' && i.kind !== 'model' && i.kind !== 'lut' && i.kind !== 'splat' && i.kind !== 'font')) return [];
        return [{ id, name: i.name, kind: i.kind, width: i.width, height: i.height, large: url(id), duration: i.duration, fps: i.fps }];
      });
      return new LiveHost(new Gpu(device), entries);
    },
    info,
    bytes: async (id) => new Uint8Array(await blobOf(id).arrayBuffer()),
    picture: async (id, side, quality) => {
      const full = await createImageBitmap(blobOf(id));
      const k = Math.min(1, side / Math.max(full.width, full.height));
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(full.width * k)), Math.max(1, Math.round(full.height * k)));
      const c = canvas.getContext('2d')!;
      c.imageSmoothingQuality = 'high';
      c.drawImage(full, 0, 0, canvas.width, canvas.height);
      full.close();
      return { data: await toWebp(canvas, quality), width: canvas.width, height: canvas.height };
    },
    encode: async (rgba, width, height, quality, side) => {
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
      const k = side ? Math.min(1, side / Math.max(width, height)) : 1;
      if (k === 1) return toWebp(canvas, quality);
      const small = new OffscreenCanvas(Math.round(width * k), Math.round(height * k));
      const c = small.getContext('2d')!;
      c.imageSmoothingQuality = 'high';
      c.drawImage(canvas, 0, 0, small.width, small.height);
      return toWebp(small, quality);
    },
    bake: async (project, source): Promise<Baked> => {
      // the ordinary website bake does the work: a still or a loop of what one wire shows
      const id = '__live-bake';
      const temp: GraphDoc = {
        ...project,
        nodes: [...project.nodes, { id, type: 'page', x: 0, y: 0, params: { layout: 'column', blocks: [{ id: 'b1', type: 'media', slot: 1 }], mediaSize: '1280' } }],
        edges: [...project.edges.filter((e) => e.to.node !== id), { id: `${id}-wire`, from: source, to: { node: id, port: 'media1' } }],
      };
      const site = await bakeSite(deps, temp, id, { item: opts.item, signal: opts.signal, renderQuality: opts.renderQuality });
      const made = Object.entries(site.files).find(([path]) => path.startsWith('assets/') && !path.endsWith('.jpg'));
      if (!made) throw new Error('A branch could not be turned into a picture.');
      const ext = made[0].slice(made[0].lastIndexOf('.') + 1);
      const video = ext === 'mp4' || ext === 'webm';
      const size = mediaFrame(project.project, 1280);
      return { kind: video ? 'video' : 'image', data: made[1] as Uint8Array, ext, width: size.width, height: size.height, duration: video ? site.loopSeconds : 0, fps: video ? project.project.fps : 0 };
    },
    addAsset: async (name, b) => {
      const id = `__live-${name}`;
      const blob = new Blob([b.data as BlobPart], { type: b.kind === 'video' ? `video/${b.ext}` : `image/${b.ext}` });
      extra.set(id, { info: { id, name, kind: b.kind, width: b.width, height: b.height, duration: b.duration, fps: b.fps, hasAudio: false }, blob });
      return id;
    },
    program: (types) => fetchProgram(base, types),
  };

  try {
    const made = await exportLive(env, graph, { pageId });
    opts.onProgress?.({ label: 'Packing the website…', fraction: 0.95 });
    const enc = new TextEncoder();
    const programBytes = Object.entries(made.files)
      .filter(([path]) => !/^((media|fonts)\/|stills-)/.test(path))
      .reduce((n, [, data]) => n + gzipSync(typeof data === 'string' ? enc.encode(data) : data).length, 0);
    return { zip: await zipSite(made.files), fileName: `${slug(made.title) || 'my'}-website.zip`, programBytes, baked: made.baked, notes: made.notes };
  } finally {
    for (const u of urls.values()) URL.revokeObjectURL(u);
    device.destroy();
  }
}
