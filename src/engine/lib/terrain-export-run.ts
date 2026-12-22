/**
 * Export Terrain, the GPU part: builds every tile of the land at the final size with `remakeTerrain` (vertex-aligned, so touching tiles
 * share their edge row), reads it back in bands (small staging buffers), writes the files with the pure writers in terrain-export.ts and
 * frees the tile before the next one. Reports progress and stops when asked.
 */
import { settleGpu } from '../gpu/gpu';
import type { PictureBytes } from './terrain-export-types';
import type { NodeGpu, TerrainRegion, TerrainValue } from '../types';
import { regionOf, remakeTerrain, vertexRegion } from './terrain';
import {
  buildReadme,
  cropTile,
  encodeExr,
  encodeGlb,
  encodeMtl,
  encodeObj,
  encodePng16,
  encodePngRgb,
  encodePngRgba,
  encodeR16,
  halfLookup,
  heightMesh,
  heightsToU16,
  joinEdges,
  lastColumn,
  lastRow,
  planExport,
  type ExportFile,
  type ExportPlan,
  type ExportSettings,
} from './terrain-export';

export type { PictureBytes } from './terrain-export-types';

export interface ExportInputs {
  terrain: TerrainValue;
  /** Colour picture of the land (straight RGBA8), saved next to the heights and put on the model. */
  colors?: PictureBytes | null;
  /** Splat picture (raw RGBA weights), saved as PNG. */
  splat?: PictureBytes | null;
}

export interface ExportHooks {
  signal?: AbortSignal;
  onProgress?: (fraction: number, note: string) => void;
  /** Tests: pixels per side instead of the Size setting. */
  px?: number;
}

export interface ExportResult {
  files: ExportFile[];
  plan: ExportPlan;
  /** Terrain units of the lowest and highest point. */
  min: number;
  max: number;
}

const BAND_BYTES = 16 * 1024 * 1024;
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
}

/**
 * Heights (r + g) of an rgba16float terrain texture, read back `BAND_BYTES` at a time. `out` is filled row by row.
 * `signal` is checked between bands.
 */
export async function readHeights(gpu: NodeGpu, texture: GPUTexture, size: number, signal?: AbortSignal): Promise<Float32Array> {
  const device = gpu.device;
  const half = halfLookup();
  const out = new Float32Array(size * size);
  const bytesPerRow = Math.ceil((size * 8) / 256) * 256;
  const rows = Math.max(1, Math.min(size, Math.floor(BAND_BYTES / bytesPerRow)));
  // through the Gpu so the band buffer is counted and freed with the rest (see engine/gpu/memory.test.ts)
  const buffer = gpu.createBuffer({ size: bytesPerRow * rows, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST, label: 'terrain-export-band' }, 'readback-buffer');
  try {
    for (let y0 = 0; y0 < size; y0 += rows) {
      checkAbort(signal);
      const n = Math.min(rows, size - y0);
      const enc = device.createCommandEncoder();
      enc.copyTextureToBuffer({ texture, origin: { x: 0, y: y0 } }, { buffer, bytesPerRow, rowsPerImage: n }, [size, n, 1]);
      device.queue.submit([enc.finish()]);
      await settleGpu(device, buffer.mapAsync(GPUMapMode.READ, 0, bytesPerRow * n));
      const u16 = new Uint16Array(buffer.getMappedRange(0, bytesPerRow * n));
      const stride = bytesPerRow / 2;
      for (let r = 0; r < n; r++) {
        let at = r * stride;
        const to = (y0 + r) * size;
        for (let x = 0; x < size; x++, at += 4) out[to + x] = half[u16[at]] + half[u16[at + 1]];
      }
      buffer.unmap();
    }
  } finally {
    gpu.destroyBuffer(buffer);
  }
  return out;
}

const tileName = (plan: ExportPlan, i: number, j: number, ext: string, extra = '') => (plan.tileCount === 1 ? `terrain${extra}.${ext}` : `terrain_x${i}_y${j}${extra}.${ext}`);

/** The whole export: every file, the readme included. Throws an AbortError DOMException when cancelled; a plain Error with words otherwise. */
export async function runTerrainExport(gpu: NodeGpu, input: ExportInputs, settings: ExportSettings, hooks: ExportHooks = {}): Promise<ExportResult> {
  const { signal, onProgress } = hooks;
  const device = gpu.device;
  const plan = planExport(settings, { maxTexture: device.limits.maxTextureDimension2D, hasColors: !!input.colors, hasSplat: !!input.splat, px: hooks.px });
  if (plan.error) throw new Error(plan.error);
  const { px, tiles } = plan;
  const whole = regionOf(input.terrain);
  const tileRegion = (i: number, j: number): TerrainRegion => ({ x: whole.x + (i * whole.extent) / tiles, y: whole.y + (j * whole.extent) / tiles, extent: whole.extent / tiles });
  const build = (i: number, j: number) => remakeTerrain(gpu, input.terrain, vertexRegion(tileRegion(i, j), px), px);
  const steps = plan.tileCount * (tiles > 1 ? 2 : 1);
  let done = 0;
  const report = (note: string) => onProgress?.(Math.min(1, done / steps), note);

  // one range for every tile, so tiles of one land have the same black and white. One tile: measured from its own heights below.
  let min = Infinity;
  let max = -Infinity;
  if (tiles > 1) {
    for (let j = 0; j < tiles; j++) {
      for (let i = 0; i < tiles; i++) {
        checkAbort(signal);
        report(`Measuring the height, tile ${j * tiles + i + 1} of ${plan.tileCount}`);
        const t = build(i, j);
        try {
          const h = await readHeights(gpu, t.texture, px, signal);
          for (let k = 0; k < h.length; k++) {
            if (h[k] < min) min = h[k];
            if (h[k] > max) max = h[k];
          }
        } finally {
          gpu.recycle(t);
        }
        done++;
        await tick();
      }
    }
  }

  const files: ExportFile[] = [];
  const mtlNeeded = settings.model === 'obj' && !!input.colors;
  let leftEdge: Float32Array | null = null;
  const topEdges: (Float32Array | null)[] = new Array(tiles).fill(null);
  const tileWidth = settings.widthMetres / tiles;
  for (let j = 0; j < tiles; j++) {
    leftEdge = null;
    for (let i = 0; i < tiles; i++) {
      checkAbort(signal);
      report(`Saving tile ${j * tiles + i + 1} of ${plan.tileCount}`);
      const t = build(i, j);
      let h: Float32Array;
      try {
        h = await readHeights(gpu, t.texture, px, signal);
      } finally {
        gpu.recycle(t);
      }
      joinEdges(h, px, leftEdge, topEdges[i]);
      leftEdge = lastColumn(h, px);
      topEdges[i] = lastRow(h, px);
      if (tiles === 1) {
        for (let k = 0; k < h.length; k++) {
          if (h[k] < min) min = h[k];
          if (h[k] > max) max = h[k];
        }
      }
      const span = max > min ? max - min : 1;
      if (settings.heightFile === 'png16') files.push({ name: tileName(plan, i, j, 'png'), data: await encodePng16(heightsToU16(h, min, max), px) });
      else if (settings.heightFile === 'r16') files.push({ name: tileName(plan, i, j, 'r16'), data: encodeR16(heightsToU16(h, min, max)) });
      else if (settings.heightFile === 'exr') {
        const m = new Float32Array(h.length);
        for (let k = 0; k < m.length; k++) m[k] = Math.max(0, ((h[k] - min) / span) * settings.heightMetres);
        files.push({ name: tileName(plan, i, j, 'exr'), data: encodeExr(m, px) });
      }
      let colorPng: Uint8Array | null = null;
      if (input.colors) {
        const c = cropTile(input.colors.data, input.colors.width, input.colors.height, i, j, tiles);
        colorPng = await encodePngRgb(c.data, c.width, c.height);
        files.push({ name: tileName(plan, i, j, 'png', '_colors'), data: colorPng });
      }
      if (input.splat) {
        const c = cropTile(input.splat.data, input.splat.width, input.splat.height, i, j, tiles);
        files.push({ name: tileName(plan, i, j, 'png', '_splat'), data: await encodePngRgba(c.data, c.width, c.height) });
      }
      if (settings.model !== 'none') {
        const norm = new Float32Array(h.length);
        for (let k = 0; k < norm.length; k++) norm[k] = (h[k] - min) / span;
        const unreal = settings.target === 'unreal';
        const mesh = heightMesh(norm, px, plan.stride, { tileWidth, heightMetres: settings.heightMetres, col: i, row: j, tiles, scale: unreal ? 100 : 1, up: unreal ? 'z' : 'y' });
        const stem = tileName(plan, i, j, 'x').replace(/\.x$/, '');
        if (settings.model === 'glb') files.push({ name: `${stem}.glb`, data: encodeGlb(mesh, stem, colorPng) });
        else {
          files.push({ name: `${stem}.obj`, data: encodeObj(mesh, stem, mtlNeeded ? { file: `${stem}.mtl`, material: 'ground' } : undefined) });
          if (mtlNeeded) files.push({ name: `${stem}.mtl`, data: new TextEncoder().encode(encodeMtl('ground', tileName(plan, i, j, 'png', '_colors'))) });
        }
      }
      done++;
      await tick();
    }
  }
  const notes: string[] = [...plan.warnings];
  if (input.splat) notes.push('The splat map files hold four ground layers in red, green, blue and alpha (grass, rock, snow, sand or wet). Import them without changing the colours.');
  const readme = buildReadme({ settings, plan, min, max, fileNames: files.map((f) => f.name), notes });
  files.push({ name: 'readme.txt', data: new TextEncoder().encode(readme) });
  onProgress?.(1, 'Done');
  return { files, plan, min, max };
}
