import type { AssetInfo } from '../../engine/types';
import type { Io, ScanResult } from '../../io/api';
import type { Editor } from '../store/editor';
import { rawCommitOptions, rawOutputParams, type ExportSettings } from './exportOptions';
import { buildQuickGraph } from './quickExport';

/**
 * The raw render, straight to a file: the frames as scanned (perspective corrected, full scan resolution, lossless) with nothing
 * applied. It never goes through the clean-up graph. A temporary sequence is built, exported, and removed again unless the
 * owner picks "Also add to media library" in the toast (`onKeep` then gets the asset).
 */
export async function runRawExport(io: Io, ed: Editor, result: ScanResult, s: ExportSettings, onKeep: (asset: AssetInfo) => void): Promise<void> {
  const name = s.name.trim() || 'Scan';
  let asset: AssetInfo | null = null;
  try {
    asset = await io.scan.commit(result, rawCommitOptions(s, result.report));
    const { graph, outId } = buildQuickGraph(io, asset, s.format, { fps: s.fps, upscale: 1, loops: s.loops, name, output: rawOutputParams(s.format) });
    const ok = await ed.runExportGraph(graph, [outId], 'current', 0, s.format === 'sequence');
    const id = asset.id;
    const info = asset;
    let kept = false;
    const drop = setTimeout(() => { if (!kept) void io.library.remove(id); }, ok ? 20500 : 0);
    if (ok) ed.toast('Exported. The scan is not kept in the media library.', 'ok', [{ label: 'Also add to media library', run: () => { kept = true; clearTimeout(drop); onKeep(info); } }]);
  } catch (err) {
    ed.toast(`Export failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    if (asset) void io.library.remove(asset.id);
  }
}
