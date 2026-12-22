/**
 * Points as fog (Volume from Points): every point is a soft puff, the puffs add up into a density field on a box of cells, and the field is the
 * same picture of tiles a gas has (lib/gas/render.ts `GasAtlas`), so the 3D Scene draws it with its own camera, sun and depth like any other fog.
 *
 * `fogFromPoints` is pure (CPU); `fogAtlas` puts the field on the card. The colour of a cloud is one colour (the density-weighted average of
 * the points' Cd), because the gas shader has one smoke colour.
 */
import type { ImageValue, NodeGpu, PointsValue } from '../types';
import { defaultPointSize, pointsBounds } from './points';
import { toHalf } from './points-rebuild';

/** Cells along the longest side of the box, including the empty border the shader fades out. */
export const FOG_CELLS = 72;
/** Empty cells kept round the cloud: the gas shader fades the last 7 cells at every side. */
export const FOG_BORDER = 8;
/** Most points splatted; more are thinned evenly (each kept one counts for the ones skipped). */
export const FOG_MAX_POINTS = 50_000;
const WORK_BUDGET = 120_000_000;

export interface FogOptions {
  /** 0 = tight round puffs, 1 = big wispy ones. */
  softness: number;
}

export interface FogGrid {
  nx: number;
  ny: number;
  nz: number;
  lo: [number, number, number];
  hi: [number, number, number];
  /** Density per cell, 0..1, x fastest. */
  density: Float32Array;
  /** The cloud's colour (straight sRGB 0..1). */
  color: [number, number, number];
  /** Longest side of the points' own box, scene units (the thickness is scaled by it). */
  extent: number;
  used: number;
}

/** A point's puff reaches this many times its size (size is about 0.8 x the gap between points, so Softness 0.5 reaches about two gaps). */
const puffRadius = (size: number, softness: number) => size * (1.2 + 2 * Math.min(1, Math.max(0, softness)));

/** The density field of the points, or null when there is nothing to splat (no points, or all of size 0). */
export function fogFromPoints(points: PointsValue, o: FogOptions): FogGrid | null {
  const n = points.count;
  if (n <= 0 || points.P.length < n * 3) return null;
  const box = pointsBounds(points);
  const sz = points.attrs.size;
  const hasSize = !!sz && sz.size === 1 && sz.data.length >= n;
  const dflt = defaultPointSize(points, box);
  const cd = points.attrs.Cd && points.attrs.Cd.size === 4 && points.attrs.Cd.data.length >= n * 4 ? points.attrs.Cd.data : null;
  let ids: number[] = [];
  let rmax = 0;
  const stride = Math.max(1, Math.ceil(n / FOG_MAX_POINTS));
  for (let i = 0; i < n; i += stride) {
    const s = hasSize ? sz!.data[i] : dflt;
    if (!(s > 0) || !isFinite(s)) continue;
    ids.push(i);
    rmax = Math.max(rmax, puffRadius(s, o.softness));
  }
  if (!ids.length) return null;
  const side = Math.max(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2], 1e-6);
  const cell = (side + 2 * rmax) / (FOG_CELLS - 2 * FOG_BORDER);
  const pad = FOG_BORDER * cell + rmax;
  const dims = [0, 1, 2].map((a) => Math.max(8, Math.ceil((box.max[a] - box.min[a] + 2 * pad) / cell)));
  const [nx, ny, nz] = dims;
  const lo: [number, number, number] = [box.center[0] - (nx * cell) / 2, box.center[1] - (ny * cell) / 2, box.center[2] - (nz * cell) / 2];
  const hi: [number, number, number] = [lo[0] + nx * cell, lo[1] + ny * cell, lo[2] + nz * cell];
  const radiusOf = (i: number) => puffRadius(hasSize ? sz!.data[i] : dflt, o.softness);
  // thin further when the puffs would touch too many cells
  const work = (list: number[]) => list.reduce((w, i) => w + Math.pow((2 * radiusOf(i)) / cell + 2, 3), 0);
  let skip = stride;
  const w0 = work(ids);
  if (w0 > WORK_BUDGET) {
    const extra = Math.ceil(w0 / WORK_BUDGET);
    ids = ids.filter((_, j) => j % extra === 0);
    skip *= extra;
  }
  const dens = new Float32Array(nx * ny * nz);
  const cr = new Float32Array(nx * ny * nz * 3);
  const P = points.P;
  for (const i of ids) {
    const r = radiusOf(i);
    const px = (P[i * 3] - lo[0]) / cell - 0.5, py = (P[i * 3 + 1] - lo[1]) / cell - 0.5, pz = (P[i * 3 + 2] - lo[2]) / cell - 0.5;
    const R = r / cell;
    const x0 = Math.max(0, Math.ceil(px - R)), x1 = Math.min(nx - 1, Math.floor(px + R));
    const y0 = Math.max(0, Math.ceil(py - R)), y1 = Math.min(ny - 1, Math.floor(py + R));
    const z0 = Math.max(0, Math.ceil(pz - R)), z1 = Math.min(nz - 1, Math.floor(pz + R));
    const r2 = R * R;
    const red = cd ? cd[i * 4] : 1, green = cd ? cd[i * 4 + 1] : 1, blue = cd ? cd[i * 4 + 2] : 1;
    // a puff with no Cd alpha drawn (alpha 0) adds nothing
    const alpha = cd ? cd[i * 4 + 3] : 1;
    if (!(alpha > 0)) continue;
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) {
      let o2 = x0 + nx * (y + ny * z);
      for (let x = x0; x <= x1; x++, o2++) {
        const q = ((x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2) / r2;
        if (q >= 1) continue;
        const k = (1 - q) * (1 - q) * skip * alpha;
        dens[o2] += k;
        cr[o2 * 3] += k * red;
        cr[o2 * 3 + 1] += k * green;
        cr[o2 * 3 + 2] += k * blue;
      }
    }
  }
  let sr = 0, sg = 0, sb = 0, st = 0;
  for (let o2 = 0; o2 < dens.length; o2++) {
    const d = dens[o2];
    if (d > 0) {
      sr += cr[o2 * 3];
      sg += cr[o2 * 3 + 1];
      sb += cr[o2 * 3 + 2];
      st += d;
      // soft saturation: a thick heart is not twice as dense as a thin shell
      dens[o2] = 1 - Math.exp(-0.8 * d);
    }
  }
  const color: [number, number, number] = st > 0 ? [sr / st, sg / st, sb / st] : [1, 1, 1];
  return { nx, ny, nz, lo, hi, density: dens, color, extent: side, used: ids.length };
}

/** Tiles of a field: slice z in tile (z % cols, floor(z / cols)); the same layout as `gasToAtlas`. */
export function fogLayout(nx: number, ny: number, nz: number, maxSide: number): { cols: number; rows: number } {
  let cols = Math.min(nz, Math.max(1, Math.round(Math.sqrt((nz * ny) / nx))));
  while (cols * nx > maxSide && cols > 1) cols--;
  return { cols, rows: Math.ceil(nz / cols) };
}

/** Put the field on the card as a picture of tiles (r = density, g = 0 temperature). Kept and freed like any picture. */
export function fogAtlas(gpu: NodeGpu, g: FogGrid, unit: number): { image: ImageValue; cols: number } {
  const device = gpu.device;
  const { cols, rows } = fogLayout(g.nx, g.ny, g.nz, device.limits.maxTextureDimension2D);
  const W = cols * g.nx, H = rows * g.ny;
  const image = gpu.alloc(W, H, unit, 'rgba16float');
  const half = new Uint16Array(W * H * 4);
  for (let z = 0; z < g.nz; z++) {
    const ox = (z % cols) * g.nx;
    const oy = Math.floor(z / cols) * g.ny;
    for (let y = 0; y < g.ny; y++) for (let x = 0; x < g.nx; x++) half[((oy + y) * W + ox + x) * 4] = toHalf(g.density[x + g.nx * (y + g.ny * z)]);
  }
  device.queue.writeTexture({ texture: image.texture }, half, { bytesPerRow: W * 8, rowsPerImage: H }, [W, H]);
  return { image, cols };
}
