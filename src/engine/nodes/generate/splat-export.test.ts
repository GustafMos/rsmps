import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { resolveNodeParams } from '../../engine';
import { bakeSplats, encodeSplatFile, exportLookOf, pictureSettingsOf, pictureToSplats, splatExportTransform, type HalfPicture } from '../../lib/splat-export';
import { parseSplatBytes } from '../../lib/splat-ply';
import { torusCloud } from '../../lib/splat-gen';
import { viewSetup } from '../../lib/splat-math';
import { buildNode, cam, evalPort, putCloud, splatHost } from '../../lib/splat-testutil';
import type { ImageValue } from '../../types';
import splat3d from './splat-3d.node';
import pictureNode from './image-to-splats.node';

/**
 * Round trips through the real renderer: what a splat node shows, saved with "Apply my changes" and loaded back into Gaussian Splat with a
 * neutral transform, is the same picture. And Picture to Splats: the file made on the CPU draws like the node's own GPU splats.
 */
const files = new Map<string, ArrayBuffer>();
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness([], splatHost(files)));
const T = { timeout: 120_000 };
const instant = { yieldNow: async () => {} };
const ORTHO = cam({ projection: 'orthographic', orthoSize: 4 });
const meanDiff = (a: { data: Uint8ClampedArray }, b: { data: Uint8ClampedArray }) => {
  let s = 0;
  for (let i = 0; i < a.data.length; i++) s += Math.abs(a.data[i] - b.data[i]);
  return s / a.data.length;
};

async function draw(file: string, params: Record<string, unknown>, wire: Parameters<typeof buildNode>[3], project?: Record<string, number>) {
  const t = await H();
  const g = buildNode(t, 'splat-3d', { viewDependent: false, file: [file], ...params }, wire, project);
  return t.pixels((await evalPort(t, g, 'image', { quality: 'final' })) as ImageValue);
}

describe('Gaussian Splat: save with Apply my changes, load back', () => {
  it('shows the same picture (fit, turn, move, scale, crop, opacity limit, size, colour looks)', T, async () => {
    const cloud = torusCloud(3000, 11);
    putCloud(files, 'orig', cloud);
    const mine = {
      autoFit: true, orientation: 'auto', rotX: 20, rotY: 35, rotZ: -15, posX: 0.25, posY: -0.1, objectScale: 1.3,
      minOpacity: 0.4, cropMode: 'sphere', cropRadius: 1.0, cropX: 0.1, splatSize: 1.2, exposure: 0.3, saturation: 0.8, tint: [1, 0.9, 1, 1], opacityMul: 1.1,
    };
    const before = await draw('orig', mine, { camera: ORTHO });
    // what the panel does
    const parsed = parseSplatBytes(files.get('orig')!);
    const resolved = resolveNodeParams(splat3d, { ...mine, file: ['orig'] });
    const baked = await bakeSplats(parsed, { xf: splatExportTransform(parsed, resolved), look: exportLookOf(resolved), yDown: true }, instant);
    expect(baked.droppedByOpacity + baked.droppedByCrop).toBeGreaterThan(50);
    expect(baked.cloud.count).toBeLessThan(parsed.count);
    const { blob } = await encodeSplatFile(baked.cloud, { type: 'ply', up: '-y', ...instant });
    files.set('baked', await blob.arrayBuffer());
    // loaded back with the neutral defaults: no Fit to view, no turn, no move, nothing cut
    const after = await draw('baked', { autoFit: false, orientation: 'auto', rotX: 0, rotY: 0, rotZ: 0, minOpacity: 0 }, { camera: ORTHO });
    let covered = 0;
    for (let i = 3; i < before.data.length; i += 4) if (before.data[i] > 40) covered++;
    expect(covered).toBeGreaterThan(300); // the picture is not empty
    expect(meanDiff(before, after)).toBeLessThan(1.2);
    // and with Apply my changes OFF the file is the data as loaded: loading it gives the original picture
    const raw = await encodeSplatFile(parsed, { type: 'ply', up: parsed.upHint, ...instant });
    files.set('raw', await raw.blob.arrayBuffer());
    const a = await draw('orig', mine, { camera: ORTHO });
    const b = await draw('raw', mine, { camera: ORTHO });
    expect(meanDiff(a, b)).toBeLessThan(0.5);
  });

  it('a .splat file made here loads back with the same positions (8-bit colour)', T, async () => {
    const cloud = torusCloud(2000, 3);
    putCloud(files, 'orig2', cloud);
    const parsed = parseSplatBytes(files.get('orig2')!);
    const resolved = resolveNodeParams(splat3d, { autoFit: true, orientation: 'asis', file: ['orig2'] });
    const baked = await bakeSplats(parsed, { xf: splatExportTransform(parsed, resolved), look: exportLookOf(resolved), yDown: true }, instant);
    const { blob } = await encodeSplatFile(baked.cloud, { type: 'splat', up: null, ...instant });
    const back = parseSplatBytes(await blob.arrayBuffer());
    expect(back.count).toBe(baked.cloud.count);
    for (let i = 0; i < 30; i++) expect(back.positions[i * 3 + 1]).toBe(baked.cloud.positions[i * 3 + 1]);
  });
});

describe('Picture to Splats: the file made on the CPU draws like the node', () => {
  it('matches the GPU splats (picture + depth, edge break, default camera)', T, async () => {
    const t = await H();
    const IW = 192, IH = 128;
    const image = t.fromFn(IW, IH, (x, y) => [Math.round((x / (IW - 1)) * 255), Math.round((y / (IH - 1)) * 255), x > 100 && x < 150 && y > 40 && y < 90 ? 255 : 90, 255]);
    const depth = t.fromFn(IW, IH, (x, y) => { const g = x > 100 && x < 150 && y > 40 && y < 90 ? 255 : Math.round(80 + 40 * Math.sin(x / 20)); return [g, g, g, 255]; });
    const params = { density: 96, near: 3.5, far: 5.5, edgeBreak: 0.5, thickness: 0.3 };
    const project = { width: IW, height: IH };
    const gpuNode = buildNode(t, 'image-to-splats', params, { image, depth }, project);
    const gpuPx = await t.pixels((await evalPort(t, gpuNode, 'image', { quality: 'final' })) as ImageValue);
    // export: the same inputs, read back like the panel does
    const half = (img: ImageValue): Promise<HalfPicture> => t.gpu.readFloat(img).then((data) => ({ width: img.width, height: img.height, data }));
    const resolved = resolveNodeParams(pictureNode, params);
    const capture = viewSetup({ kind: 'camera', projection: 'perspective', fov: resolved.captureFov as number, orthoSize: 4, position: [0, 0, -(resolved.captureDistance as number)], target: [0, 0, 0], roll: 0, shift: [0, 0] }, IW, IH);
    const cloud = await pictureToSplats(await half(image), await half(depth), capture, pictureSettingsOf(resolved, image), instant);
    expect(cloud.count).toBeGreaterThan(96 * 64 * 0.8);
    const { blob } = await encodeSplatFile(cloud, { type: 'ply', up: '-y', ...instant });
    files.set('picture', await blob.arrayBuffer());
    const cpuPx = await draw('picture', { autoFit: false, orientation: 'auto', rotX: 0, rotY: 0, minOpacity: 0 }, { camera: cam({ fov: 40, position: [0, 0, -4.5] }) }, project);
    // splat order differs a little (the node walks the grid, the viewer sorts): the pictures agree to within a few levels
    expect(meanDiff(gpuPx, cpuPx), 'mean difference').toBeLessThan(4);
  });
});
