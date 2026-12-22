import type { ScanAnalyzeOptions, ScanCommitOptions, ScanReport, ScanSession } from '../../io/api';
import type { QuickKind } from './quickExport';

/**
 * Whether "Even out lighting" starts switched on. It divides the room's light (shadows, a bright window side) out of the photos
 * using the blank paper. One constant, so the default can be changed in one line.
 */
export const RAW_EVEN_LIGHTING_DEFAULT = true;

/** The highest video bitrate (Mbps) the Output node offers. */
export const RAW_VIDEO_MBPS = 200;

export type ExportSize = 'full' | 'printed';

export interface ExportSettings {
  format: QuickKind;
  size: ExportSize;
  loops: number;
  /** Advanced: ink on a transparent background. Only PNG frames and sprite sheets can hold transparency. */
  drawingOnly: boolean;
  threshold: number;
  softness: number;
  name: string;
  fps: number;
  shootOn: number;
  holds: (number | null)[];
  missing: 'repeat' | 'blank' | 'skip';
}

export const FORMAT_CHOICES: { value: QuickKind; label: string }[] = [
  { value: 'mp4', label: 'Video (MP4)' },
  { value: 'webm', label: 'Video (WebM)' },
  { value: 'sequence', label: 'PNG frames (lossless, ZIP)' },
  { value: 'spritesheet', label: 'Sprite sheet' },
];

export const isVideoFormat = (f: QuickKind): boolean => f === 'mp4' || f === 'webm';
export const canBeTransparent = (f: QuickKind): boolean => f === 'sequence' || f === 'spritesheet';

/** What the Size row can offer: always the scan's own size; the printed size when it is known and differs. */
export function sizeChoices(report: Pick<ScanReport, 'frameWidthPx' | 'frameHeightPx' | 'printedFrameWidthPx' | 'printedFrameHeightPx'>): { value: ExportSize; label: string; width: number; height: number }[] {
  const full = { value: 'full' as const, label: `Full scan · ${report.frameWidthPx} × ${report.frameHeightPx}`, width: report.frameWidthPx, height: report.frameHeightPx };
  const pw = report.printedFrameWidthPx || 0;
  const ph = report.printedFrameHeightPx || 0;
  if (pw > 0 && ph > 0 && (pw !== report.frameWidthPx || ph !== report.frameHeightPx)) return [full, { value: 'printed' as const, label: `Printed size · ${pw} × ${ph}`, width: pw, height: ph }];
  return [full];
}

/** The size the exported frames have: the choice, or the full scan when the printed size is not on offer. */
export function exportSize(report: Parameters<typeof sizeChoices>[0], size: ExportSize): { width: number; height: number } {
  const c = sizeChoices(report);
  const hit = c.find((x) => x.value === size) ?? c[0];
  return { width: hit.width, height: hit.height };
}

/**
 * The raw render: frames as scanned and straightened, nothing applied. No guide removal, no paper clean-up, no contrast and no
 * upscale; "drawing only" only when asked for in Advanced (and the format can hold transparency).
 */
export function rawCommitOptions(s: ExportSettings, report: Parameters<typeof sizeChoices>[0]): ScanCommitOptions {
  const t = exportSize(report, s.size);
  const o: ScanCommitOptions = {
    name: s.name.trim() || 'Scan',
    fps: s.fps,
    drawingOnly: s.drawingOnly && canBeTransparent(s.format),
    threshold: s.threshold,
    softness: s.softness,
    missing: s.missing,
    keepOnlyDrawing: false,
    removeGuide: false,
    shootOn: s.shootOn,
    holds: s.holds.map((h) => h ?? 0),
  };
  // a different size only when the choice differs from what was recovered: otherwise the frames stay exactly as cut
  if (t.width !== report.frameWidthPx || t.height !== report.frameHeightPx) o.resizeTo = t;
  return o;
}

/** Output node settings of the raw render: the file is the frames and nothing else (no resample, no upscale, best video quality). */
export function rawOutputParams(format: QuickKind): Record<string, unknown> {
  const base: Record<string, unknown> = { scale: 1, conform: 'none', frame: 'project', pixelSize: 1, videoFor: 'general' };
  if (!isVideoFormat(format)) return base;
  return { ...base, autoBitrate: false, bitrate: RAW_VIDEO_MBPS, allKeys: true };
}

/** The analysis options stored in a session, with the lighting default filled in. */
export function analyzeOptionsOf(session: Pick<ScanSession, 'options'>): ScanAnalyzeOptions {
  const a = session.options.analyze ?? {};
  return { ...a, flatten: a.flatten ?? RAW_EVEN_LIGHTING_DEFAULT };
}

/** "24 of 24 frames found" and its second line. */
export function statusLines(r: Pick<ScanReport, 'recoveredFrames' | 'totalFrames' | 'pageCount' | 'frameWidthPx' | 'frameHeightPx'>): { found: string; detail: string } {
  const total = r.totalFrames || r.recoveredFrames;
  return {
    found: `${r.recoveredFrames} of ${total || '?'} frames found`,
    detail: `${r.pageCount} page${r.pageCount === 1 ? '' : 's'} · ${r.frameWidthPx} × ${r.frameHeightPx} px`,
  };
}
