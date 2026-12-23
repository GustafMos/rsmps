/**
 * "Save as .glb": the 3D of a node as one file with its look, in the browser. The parts and their size come from lib/model-save.ts (shared
 * with `rsmps model save`), the file from lib/model-glb.ts; this file gathers the inputs, keeps their pictures alive and reports.
 */
import { defOf, nodeAtPath } from '../../engine/group';
import { partsToGlb } from '../../engine/lib/model-glb';
import { builtInFigureNotes, loadedFileNodes, materialNamer, modelPartsOf, modelPorts, modelSizeOf, movingPartsOf, ownSizeOf, partImages, remembered, SCENE_TYPE, type ModelEvaluate } from '../../engine/lib/model-save';
import type { ImageValue, InputDef, ModelPart, NodeInstance } from '../../engine/types';
import { formatBytes } from '../lib/bake';
import { download } from '../palette/formats';
import { safetyStore } from '../safety';
import type { AppCtx } from './context';

type Ctx = Pick<AppCtx, 'io' | 'ed'>;

/** A file name from a node's title: letters, digits, dots and dashes only. */
export function modelFileName(title: string, ext: string): string {
  const base = title.trim().replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `${base || 'model'}.${ext}`;
}

const idOf = (app: Ctx, node: NodeInstance) => [...app.ed.state.path, node.id].join('/');

/** True for the nodes that have something to save: a 3D Scene, and every node with a 3D Model output. */
export function canSaveModel(app: Ctx, node: NodeInstance): boolean {
  return node.type === SCENE_TYPE || modelPorts(app.ed.state.graph, app.ed.registry, idOf(app, node)).length > 0;
}

/** Why there is nothing to save yet, in plain words (null = there is). Cheap: reads only the document. */
export function modelSaveBlocker(app: Ctx, node: NodeInstance): string | null {
  const wired = new Set(app.ed.state.level.edges.filter((e) => e.to.node === node.id).map((e) => e.to.port));
  if (node.type === SCENE_TYPE) return wired.has('models') ? null : 'Wire a 3D Model into 3D Models first.';
  const def = defOf(app.ed.registry, node);
  for (const [port, input] of Object.entries((def?.inputs ?? {}) as Record<string, InputDef>)) {
    if (input.type !== 'model' || wired.has(port)) continue;
    const need = def?.guide?.needs?.find((n) => n.input === port);
    if (need) return need.hint;
    if (input.required) return `Wire a 3D Model into ${input.label ?? port} first.`;
  }
  return null;
}

export interface SavedModel {
  fileName: string;
  bytes: number;
  parts: number;
  triangles: number;
  notes: string[];
}

/** A texture that is neither PNG nor JPEG (a loaded file's WebP), decoded by the browser into straight RGBA8. */
async function pixelsOf(data: ArrayBuffer, mime: string): Promise<{ data: Uint8ClampedArray; width: number; height: number } | null> {
  try {
    const bitmap = await createImageBitmap(new Blob([data], { type: mime }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const g = canvas.getContext('2d')!;
    g.drawImage(bitmap, 0, 0);
    bitmap.close();
    return g.getImageData(0, 0, canvas.width, canvas.height);
  } catch {
    return null; // the writer leaves the picture out and says so
  }
}

/** The "With movement" tick, kept for the session: the Inspector's button and the node menu both follow it. */
export const movementChoice = { on: true };

/** The "File's own size" tick, kept like the one above. */
export const ownSizeChoice = { on: false };

/** True when exactly one loaded model goes into the file, so "File's own size" means something. Cheap: reads only the document. */
export function canKeepOwnSize(app: Ctx, node: NodeInstance): boolean {
  return loadedFileNodes(app.ed.state.graph, app.ed.registry, idOf(app, node)).length === 1;
}

export interface SaveModelOptions {
  /** Save what moves too: the parts are worked out over the project's time. */
  movement?: boolean;
  /** The one loaded model keeps its file's size and origin. */
  ownSize?: boolean;
  /** 0..1 while the movement is worked out. */
  onProgress?: (done: number) => void;
}

/** Writes the .glb and hands it to the browser. Returns what was saved, or null when cancelled or failed (a toast says why). */
export async function saveModelFile(app: Ctx, node: NodeInstance, signal: AbortSignal, opts: SaveModelOptions = {}): Promise<SavedModel | null> {
  const { io, ed } = app;
  const graph = ed.state.graph;
  const id = idOf(app, node);
  // with movement the file's still state is the start
  const seconds = opts.movement ? 0 : io.player.getState().seconds;
  const item = ed.state.item;
  const gpu = io.engine.gpu;
  const kept: GPUTexture[] = [];
  let changed = false;
  const check = () => {
    changed ||= ed.state.graph !== graph;
    if (changed || signal.aborted) throw new DOMException('Aborted', 'AbortError');
  };
  const retain = (parts: ModelPart[]) => {
    for (const image of partImages(parts)) {
      gpu.retain(image.texture);
      kept.push(image.texture);
    }
  };
  let varies = false;
  /** Evaluation at one time; `keep` = hold on to the pictures it brings. */
  const askAt = (seconds: number, keep: boolean): ModelEvaluate => async (at, port) => {
    let errors: ReadonlyMap<string, string> = new Map();
    let got: Awaited<ReturnType<ModelEvaluate>>['value'] = null;
    // the first evaluation after a change can come back empty while the viewer is still drawing: ask again before giving up
    for (let attempt = 0; attempt < 4 && !got && !errors.size; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 200));
      check();
      await io.evaluate(graph, at, {
        port,
        seconds,
        item,
        onErrors: (e) => (errors = e),
        onVaries: (v) => (varies ||= v),
        use: async (value) => {
          got = value;
          // retained at once: the next evaluation may recycle what the engine no longer holds
          if (keep && value && typeof value === 'object' && !Array.isArray(value) && value.kind === 'model') retain(value.parts);
        },
      });
    }
    return { value: got, errors };
  };
  const evaluate = remembered(askAt(seconds, true));
  try {
    const blocked = modelSaveBlocker(app, node);
    if (blocked) throw new Error(blocked);
    // (while paused the engine answers with nothing)
    if (safetyStore.get().paused) throw new Error('Rendering is paused. Press Resume rendering first.');
    const first = await modelPartsOf(evaluate, graph, ed.registry, id);
    const size = opts.ownSize && canKeepOwnSize(app, node) ? await ownSizeOf(evaluate, graph, ed.registry, id, first) : await modelSizeOf(evaluate, graph, ed.registry, id);
    // (outside `exclusive`: the app stays usable while the times are worked out, one evaluation at a time)
    // (from the node menu there is no progress bar)
    if (opts.movement && varies && !opts.onProgress) ed.toast('Working out the movement. The download follows.', 'info');
    const sampled = opts.movement && varies ? await movingPartsOf((when) => askAt(when, false), graph, ed.registry, id, first, { check, onProgress: opts.onProgress, keep: retain }) : null;
    const parts = sampled?.parts ?? first;
    const title = node.label || defOf(ed.registry, node)?.title || 'model';
    const made = await io.exclusive(() =>
      gpu.scopedAsync(() =>
        partsToGlb(gpu.facade(), parts, {
          root: size.root,
          name: graph.name,
          materialName: materialNamer(graph, ed.registry),
          ...(sampled ? { motion: sampled.motion } : {}),
          check,
          decode: async (data, mime): Promise<ImageValue | null> => {
            const p = await pixelsOf(data, mime);
            return p ? gpu.facade().upload(p.data, p.width, p.height, 1) : null;
          },
        }),
      ),
    );
    check();
    const fileName = modelFileName(nodeAtPath(graph, id)?.label || title, 'glb');
    download(fileName, new Blob([made.glb as BlobPart], { type: 'model/gltf-binary' }), 'model/gltf-binary');
    // the node menu shows only this message, so a figure nobody chose is said here too
    const figures = builtInFigureNotes(graph, parts);
    ed.toast([`Saved ${fileName}, ${formatBytes(made.glb.length)}.`, ...figures].join(' '), figures.length ? 'info' : 'ok');
    return { fileName, bytes: made.glb.length, parts: made.parts, triangles: made.triangles, notes: [...new Set([...figures, ...size.notes, ...(sampled?.notes ?? []), ...made.notes])] };
  } catch (err) {
    if (changed) ed.toast('The project changed while saving, so nothing was downloaded. Press Save as .glb again.', 'info');
    else if (signal.aborted) ed.toast('Saving was cancelled. Nothing was downloaded.', 'info');
    else ed.toast(`The 3D could not be saved: ${err instanceof Error ? err.message : String(err)}`, 'error');
    return null;
  } finally {
    for (const t of kept) gpu.release(t);
  }
}
