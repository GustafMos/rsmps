/**
 * "Save splat file" of the splat nodes (Gaussian Splat, Splat from Video, Picture to Splats): find the node's splats, bake what the node
 * does to them (optional), write a .ply or .splat in chunks and hand it to the browser as a download. The maths and writers are in
 * engine/lib/splat-export.ts; this file only gathers the inputs and reports.
 */
import { defOf } from '../../engine/group';
import { resolveNodeParams } from '../../engine/engine';
import type { CameraValue, ImageValue, NodeInstance } from '../../engine/types';
import { bakeSplats, encodeSplatFile, exportLookOf, pictureSettingsOf, pictureToSplats, splatExportTransform, type HalfPicture, type SplatArrays, type SplatFileType } from '../../engine/lib/splat-export';
import type { UpHint } from '../../engine/lib/splat-cloud';
import { parsePly, parseSplatBytes, SplatError } from '../../engine/lib/splat-ply';
import { viewSetup } from '../../engine/lib/splat-math';
import { formatBytes } from '../lib/bake';
import { download } from '../palette/formats';
import type { AppCtx } from './context';

type Ctx = Pick<AppCtx, 'io' | 'ed'>;

export const SPLAT_EXPORT_NODES = ['splat-3d', 'splat-train', 'image-to-splats'] as const;
export const isSplatExportNode = (type: string): boolean => (SPLAT_EXPORT_NODES as readonly string[]).includes(type);

export interface SplatExportOptions {
  type: SplatFileType;
  /** Write what the node does (fit, turn, move, scale, opacity limit, crop, looks) into the splats. Not used by Picture to Splats. */
  apply: boolean;
}
export interface ExportProgress {
  fraction: number;
  note: string;
}

export interface BuiltSplatFile {
  blob: Blob;
  fileName: string;
  count: number;
  bytes: number;
  /** Plain one-line notes about what the file does not contain. */
  notes: string[];
}

const stem = (name: string) => name.replace(/\.[a-z0-9]{1,8}$/i, '');
const safeName = (name: string, fallback: string) => {
  const n = stem(name).trim().replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '');
  return n || fallback;
};

/** Why the node has nothing to save yet, in plain words (null = it has). Cheap: reads only the document and the process state. */
export function splatExportBlocker(app: Ctx, node: NodeInstance): string | null {
  const { ed, io } = app;
  const def = defOf(ed.registry, node);
  if (!def) return 'This node is not available.';
  if (node.type === 'splat-3d') return (resolveNodeParams(def, node.params).file as string[]).length ? null : 'Choose a splat file in this node first.';
  if (node.type === 'splat-train') {
    const st = io.processes.status(ed.state.graph, ed.fullId(node.id));
    return st?.result?.items.splat ? null : 'Press Reconstruct first: there are no trained splats to save yet.';
  }
  if (node.type === 'image-to-splats') return ed.state.level.edges.some((e) => e.to.node === node.id && e.to.port === 'image') ? null : 'Wire a picture into this node first.';
  return 'This node makes no splats.';
}

function readyOnDone(count: number, bytes: number, fileName: string): string {
  return `Saved ${count.toLocaleString('en-US')} splats, ${formatBytes(bytes)} (${fileName})`;
}

/** The file for a node (nothing is downloaded here). Throws an Error with a plain message. */
export async function buildSplatFile(app: Ctx, node: NodeInstance, opts: SplatExportOptions, onProgress: (p: ExportProgress) => void, signal: AbortSignal): Promise<BuiltSplatFile> {
  const { io, ed } = app;
  const def = defOf(ed.registry, node);
  if (!def) throw new Error('This node is not available.');
  const blocked = splatExportBlocker(app, node);
  if (blocked) throw new Error(blocked);
  const params = resolveNodeParams(def, node.params);
  const hooks = { signal, onProgress: (f: number, note: string) => onProgress({ fraction: f, note }) };
  const phase = (from: number, to: number) => ({ signal, onProgress: (f: number, note: string) => onProgress({ fraction: from + (to - from) * f, note }) });
  const notes: string[] = [];
  let arrays: SplatArrays;
  let up: UpHint;
  let base: string;
  const ext = opts.type === 'ply' ? '.ply' : '.splat';

  if (node.type === 'image-to-splats') {
    base = safeName(node.label || 'picture-splats', 'picture-splats');
    const { cloud, note } = await splatsOfPicture(app, node, params, phase(0, 0.6));
    arrays = cloud;
    up = '-y';
    if (note) notes.push(note);
    onProgress({ fraction: 0.6, note: 'Writing the file' });
    const built = await encodeSplatFile(arrays, { type: opts.type, up, ...phase(0.6, 1) });
    return { blob: built.blob, fileName: base + ext, count: arrays.count, bytes: built.bytes, notes };
  }

  let source;
  if (node.type === 'splat-3d') {
    const files = params.file as string[];
    const id = files[ed.state.item % files.length];
    const bytes = await io.library.assetBytes?.(id);
    if (!bytes) throw new Error('The splat file is missing. Choose it again in the node.');
    try {
      source = parseSplatBytes(bytes);
    } catch (e) {
      throw new Error(e instanceof SplatError ? e.message : `Could not read this splat file: ${e instanceof Error ? e.message : String(e)}`);
    }
    base = safeName(io.library.assetInfo(id)?.name ?? node.label ?? '', 'splats');
  } else {
    const item = io.processes.status(ed.state.graph, ed.fullId(node.id))?.result?.items.splat;
    const bytes = item ? await io.library.assetBytes?.(item.id) : null;
    if (!bytes) throw new Error('The trained splats are missing from this project (cleared storage or another computer). Press Reconstruct again.');
    source = parsePly(bytes);
    base = safeName(node.label || 'splat-from-video', 'splat-from-video');
  }
  onProgress({ fraction: 0, note: 'Preparing the splats' });
  if (opts.apply) {
    const baked = await bakeSplats(source, { xf: splatExportTransform(source, params), look: exportLookOf(params), yDown: true }, phase(0, 0.5));
    arrays = baked.cloud;
    up = '-y';
    if (baked.droppedByOpacity + baked.droppedByCrop) {
      const parts = [baked.droppedByOpacity ? `${baked.droppedByOpacity.toLocaleString('en-US')} too faint` : '', baked.droppedByCrop ? `${baked.droppedByCrop.toLocaleString('en-US')} cut away by the crop` : ''].filter(Boolean);
      notes.push(`Left out ${parts.join(' and ')}, as the node does.`);
    }
    if (baked.shDropped) notes.push('The shine that changes with the viewing angle was left out, because the splats were turned or recoloured.');
  } else {
    arrays = source;
    up = source.upHint;
  }
  if (opts.type === 'splat' && arrays.sh1) notes.push('The .splat type has no room for the shine that changes with the viewing angle: it was left out.');
  const built = await encodeSplatFile(arrays, { type: opts.type, up, ...phase(opts.apply ? 0.5 : 0, 1) });
  return { blob: built.blob, fileName: base + ext, count: arrays.count, bytes: built.bytes, notes };
}

/** Picture, depth and capture camera of a Picture to Splats node, read back from whatever is wired into it, then built on the CPU. */
async function splatsOfPicture(app: Ctx, node: NodeInstance, params: Record<string, unknown>, hooks: { signal: AbortSignal; onProgress: (f: number, note: string) => void }): Promise<{ cloud: SplatArrays; note: string }> {
  const { io, ed } = app;
  const graph = ed.state.graph;
  const seconds = io.player.getState().seconds;
  const wired = (port: string) => ed.state.level.edges.find((e) => e.to.node === node.id && e.to.port === port);
  const fetch = async (port: string) => {
    const e = wired(port);
    if (!e) return null;
    const id = [...ed.state.path, e.from.node].join('/');
    // the first evaluation after the graph changed can come back empty while the viewer is still drawing: ask again before giving up
    let v: Awaited<ReturnType<typeof io.evaluate>> = null;
    for (let attempt = 0; attempt < 4 && !v; attempt++) {
      if (hooks.signal.aborted) throw new DOMException('Aborted', 'AbortError');
      if (attempt) await new Promise((r) => setTimeout(r, 200));
      v = await io.evaluate(graph, id, { port: e.from.port, seconds, item: ed.state.item, proxy: 1 });
    }
    return v;
  };
  const half = async (v: unknown): Promise<HalfPicture | null> => {
    const img = v as ImageValue | null;
    if (!img || img.kind !== 'image') return null;
    // read right away: the engine may reuse the picture once something else is evaluated
    return { width: img.width, height: img.height, data: await io.engine.gpu.readFloat(img) };
  };
  hooks.onProgress(0, 'Reading the picture');
  const image = await half(await fetch('image'));
  if (!image) throw new Error('The picture input gives no picture right now. Check the node wired into it.');
  const hadDepth = !!wired('depth');
  const depth = await half(await fetch('depth'));
  const capVal = (await fetch('captureCamera')) as CameraValue | null;
  const cam: CameraValue =
    capVal && capVal.kind === 'camera'
      ? capVal
      : { kind: 'camera', projection: 'perspective', fov: params.captureFov as number, orthoSize: 4, position: [0, 0, -(params.captureDistance as number)], target: [0, 0, 0], roll: 0, shift: [0, 0] };
  const settings = pictureSettingsOf(params, image);
  const cloud = await pictureToSplats(image, depth, viewSetup(cam, image.width, image.height), settings, { signal: hooks.signal, onProgress: (f, n) => hooks.onProgress(0.1 + 0.9 * f, n) });
  const note = !depth ? (hadDepth ? 'The wired depth gave no picture, so the guessed depth was used.' : `No depth picture is wired: the splats use the node's guessed depth (${String(params.guess)}).`) : '';
  return { cloud, note };
}

/** Build the file and hand it to the browser. Returns the built file, or null when cancelled / failed (a toast says why). */
export async function saveSplatFile(app: Ctx, node: NodeInstance, opts: SplatExportOptions, onProgress: (p: ExportProgress) => void, signal: AbortSignal): Promise<BuiltSplatFile | null> {
  const { ed } = app;
  try {
    const f = await buildSplatFile(app, node, opts, onProgress, signal);
    download(f.fileName, f.blob, opts.type === 'ply' ? 'application/x-ply' : 'application/octet-stream');
    ed.toast(`${readyOnDone(f.count, f.bytes, f.fileName)}.${f.notes.length ? ` ${f.notes.join(' ')}` : ''}`, f.notes.length ? 'info' : 'ok');
    return f;
  } catch (err) {
    if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) ed.toast('Saving the splat file was cancelled. Nothing was downloaded.', 'info');
    else ed.toast(`The splat file could not be saved: ${err instanceof Error ? err.message : String(err)}`, 'error');
    return null;
  }
}
