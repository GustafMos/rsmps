import { describe, expect, it } from 'vitest';
import { Registry } from '../../engine/define';
import { registerBuiltins } from '../../engine/nodes';
import type { AssetInfo } from '../../engine/types';
import { RAW_EVEN_LIGHTING_DEFAULT, analyzeOptionsOf, rawCommitOptions, rawOutputParams, sizeChoices, statusLines, type ExportSettings } from './exportOptions';
import { buildQuickGraph } from './quickExport';

const report = { frameWidthPx: 1240, frameHeightPx: 930, printedFrameWidthPx: 480, printedFrameHeightPx: 360 };
const settings = (o: Partial<ExportSettings> = {}): ExportSettings => ({ format: 'mp4', size: 'full', loops: 1, drawingOnly: false, threshold: 0.12, softness: 0.1, name: ' Torus ', fps: 12, shootOn: 2, holds: [null, 3], missing: 'repeat', ...o });

describe('raw scan export', () => {
  it('starts from the scan as photographed: no guide removal, no drawing-only, no resize', () => {
    const o = rawCommitOptions(settings(), report);
    expect(o).toMatchObject({ name: 'Torus', keepOnlyDrawing: false, removeGuide: false, drawingOnly: false, shootOn: 2, holds: [0, 3] });
    expect(o.resizeTo).toBeUndefined();
  });
  it('resizes only when the printed size is chosen and different', () => {
    expect(rawCommitOptions(settings({ size: 'printed' }), report).resizeTo).toEqual({ width: 480, height: 360 });
    expect(rawCommitOptions(settings({ size: 'printed' }), { ...report, printedFrameWidthPx: 0, printedFrameHeightPx: 0 }).resizeTo).toBeUndefined();
  });
  it('offers the printed size only when it is known and differs', () => {
    expect(sizeChoices(report).map((c) => c.label)).toEqual(['Full scan · 1240 × 930', 'Printed size · 480 × 360']);
    expect(sizeChoices({ ...report, printedFrameWidthPx: 1240, printedFrameHeightPx: 930 })).toHaveLength(1);
    expect(sizeChoices({ ...report, printedFrameWidthPx: undefined })).toHaveLength(1);
  });
  it('drawing only applies to PNG frames and sprite sheets, never to video', () => {
    expect(rawCommitOptions(settings({ drawingOnly: true }), report).drawingOnly).toBe(false);
    expect(rawCommitOptions(settings({ drawingOnly: true, format: 'sequence' }), report).drawingOnly).toBe(true);
  });
  it('video is written at the highest quality, without upscale or resampling', () => {
    expect(rawOutputParams('mp4')).toMatchObject({ scale: 1, conform: 'none', autoBitrate: false, bitrate: 200 });
    expect(rawOutputParams('sequence')).toEqual({ scale: 1, conform: 'none', frame: 'project', pixelSize: 1, videoFor: 'general' });
  });
  it('the Output node accepts those settings and keeps the frame size', () => {
    const registry = new Registry();
    registerBuiltins(registry);
    const asset = { id: 'a', name: 'a', kind: 'video', width: 1240, height: 930, duration: 2, fps: 12, hasAudio: false } as AssetInfo;
    const { graph, outId } = buildQuickGraph({ registry } as never, asset, 'mp4', { fps: 12, upscale: 1, loops: 1, name: 'x', output: rawOutputParams('mp4') });
    const out = graph.nodes.find((n) => n.id === outId)!;
    expect(out.params).toMatchObject({ kind: 'video', codec: 'avc', scale: 1, bitrate: 200, autoBitrate: false, conform: 'none' });
    expect(graph.project).toMatchObject({ width: 1240, height: 930 });
  });
  it('evens out lighting by default, and keeps what the owner chose', () => {
    expect(analyzeOptionsOf({ options: {} }).flatten).toBe(RAW_EVEN_LIGHTING_DEFAULT);
    expect(analyzeOptionsOf({ options: { analyze: { flatten: false } } }).flatten).toBe(false);
  });
  it('says what was found', () => {
    expect(statusLines({ recoveredFrames: 24, totalFrames: 24, pageCount: 2, frameWidthPx: 1240, frameHeightPx: 930 })).toEqual({ found: '24 of 24 frames found', detail: '2 pages · 1240 × 930 px' });
  });
});
