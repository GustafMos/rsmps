/**
 * Export Terrain's "Save files": reads what is wired into the node, runs the tile-by-tile export (engine/lib/terrain-export-run.ts) and hands
 * the result to the browser as one .zip. This file only gathers the inputs and reports in plain words.
 */
import { defOf } from '../../engine/group';
import { resolveNodeParams } from '../../engine/engine';
import type { ImageValue, NodeInstance, TerrainValue } from '../../engine/types';
import { exportSettingsOf } from '../../engine/nodes/terrain/terrain-export.node';
import { planExport, zipFiles, type ExportPlan } from '../../engine/lib/terrain-export';
import { runTerrainExport, type PictureBytes } from '../../engine/lib/terrain-export-run';
import { formatBytes } from '../lib/bake';
import { download } from '../palette/formats';
import type { AppCtx } from './context';

type Ctx = Pick<AppCtx, 'io' | 'ed'>;

export const TERRAIN_EXPORT_TYPE = 'terrain-export';

export interface ExportProgress {
  fraction: number;
  note: string;
}

const wiredFrom = (app: Ctx, node: NodeInstance, port: string) => app.ed.state.level.edges.find((e) => e.to.node === node.id && e.to.port === port);

/** Why there is nothing to save yet (null = there is). */
export function terrainExportBlocker(app: Ctx, node: NodeInstance): string | null {
  if (!wiredFrom(app, node, 'terrain')) return 'Wire a terrain into this node first (for example from Mountains).';
  return exportPlanOf(app, node).error;
}

/** What saving would do right now. */
export function exportPlanOf(app: Ctx, node: NodeInstance): ExportPlan {
  const def = defOf(app.ed.registry, node);
  const params = def ? resolveNodeParams(def, node.params) : node.params;
  const max = app.io.engine.gpu.device.limits.maxTextureDimension2D;
  return planExport(exportSettingsOf(params), { maxTexture: max, hasColors: !!wiredFrom(app, node, 'colors'), hasSplat: !!wiredFrom(app, node, 'splat') });
}

async function fetchPort(app: Ctx, node: NodeInstance, port: string, signal: AbortSignal): Promise<unknown> {
  const { io, ed } = app;
  const e = wiredFrom(app, node, port);
  if (!e) return null;
  const id = [...ed.state.path, e.from.node].join('/');
  let v: Awaited<ReturnType<typeof io.evaluate>> = null;
  // the first evaluation after the graph changed can come back empty while the viewer is still drawing: ask again before giving up
  for (let attempt = 0; attempt < 4 && !v; attempt++) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    if (attempt) await new Promise((r) => setTimeout(r, 200));
    v = await io.evaluate(ed.state.graph, id, { port: e.from.port, seconds: io.player.getState().seconds, item: ed.state.item, proxy: 1 });
  }
  return v;
}

export interface SavedFiles {
  fileName: string;
  bytes: number;
  files: number;
  plan: ExportPlan;
}

/** Build the .zip and hand it to the browser. Returns what was saved, or null when cancelled or failed (a toast says why). */
export async function saveTerrainFiles(app: Ctx, node: NodeInstance, onProgress: (p: ExportProgress) => void, signal: AbortSignal): Promise<SavedFiles | null> {
  const { io, ed } = app;
  try {
    const blocked = terrainExportBlocker(app, node);
    if (blocked) throw new Error(blocked);
    const def = defOf(ed.registry, node);
    const settings = exportSettingsOf(def ? resolveNodeParams(def, node.params) : node.params);
    onProgress({ fraction: 0, note: 'Reading the land' });
    const terrain = (await fetchPort(app, node, 'terrain', signal)) as TerrainValue | null;
    if (!terrain || terrain.kind !== 'terrain') throw new Error('The terrain input gives no land right now. Check the node wired into it.');
    const gpu = io.engine.gpu;
    const picture = async (port: string, raw: boolean): Promise<PictureBytes | null> => {
      const img = (await fetchPort(app, node, port, signal)) as ImageValue | null;
      if (!img || img.kind !== 'image') return null;
      // read right away: the engine may reuse the picture once something else is evaluated
      return { width: img.width, height: img.height, data: raw ? await gpu.readRaw(img) : await gpu.read(img, true) };
    };
    const colors = await picture('colors', false);
    const splat = await picture('splat', true);
    const res = await runTerrainExport(gpu.facade(), { terrain, colors, splat }, settings, { signal, onProgress: (fraction, note) => onProgress({ fraction: fraction * 0.9, note }) });
    onProgress({ fraction: 0.92, note: 'Packing the .zip' });
    const zip = await zipFiles(res.files);
    const stem = (node.label || 'terrain').trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'terrain';
    const fileName = `${stem}.zip`;
    download(fileName, zip, 'application/zip');
    ed.toast(`Saved ${fileName}: ${res.files.length} files, ${formatBytes(zip.size)}. The readme.txt inside lists the numbers to type into the other program.`, 'ok');
    return { fileName, bytes: zip.size, files: res.files.length, plan: res.plan };
  } catch (err) {
    if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) ed.toast('Saving was cancelled. Nothing was downloaded.', 'info');
    else ed.toast(`The files could not be saved: ${err instanceof Error ? err.message : String(err)}`, 'error');
    return null;
  }
}
