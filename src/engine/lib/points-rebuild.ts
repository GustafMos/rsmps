/**
 * Points turned back into a picture, a mask or a landscape (the rulebook ways in lib/points-rules.ts, run from lib/points-convert.ts).
 *
 * Points that remember what they came from ("from": a picture, a mask, a landscape) rebuild exactly that thing, using the points' MOVED
 * positions: a point that was moved or jittered carries its colour (or height) to its new spot. Any other points are drawn as dots like
 * Draw Points does with its default settings, or (landscape) splatted into a height grid. Pure CPU maths here; the GPU only gets the result.
 */
import type { ImageValue, MaskValue, NodeGpu, PointsValue, TerrainValue } from '../types';
import { PICTURE_WIDTH, pointsBounds, TERRAIN_BASE_Y } from './points';
import { drawPoints } from './points-draw';
import { halfLookup } from './terrain-export';

export interface Canvas {
  width: number;
  height: number;
  unit: number;
}

/** Straight RGBA8 pixels (row 0 = top). */
export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** The pixels a picture-or-mask point cloud rebuilds: each point fills its `step` x `step` cell at its (moved) position; later points cover earlier ones. Null for points that did not come from a picture or mask. */
export function pixelsFromPoints(points: PointsValue): Pixels | null {
  const from = points.from;
  if (!from || (from.kind !== 'picture' && from.kind !== 'mask') || !(from.width > 0) || !(from.height > 0)) return null;
  const { width, height } = from;
  const st = Math.max(1, Math.round(from.step));
  const unit = PICTURE_WIDTH / width;
  const data = new Uint8ClampedArray(width * height * 4);
  const Cd = points.attrs.Cd;
  const mask = from.kind === 'mask' ? points.attrs.mask : undefined;
  const half = st >> 1;
  for (let i = 0; i < points.count; i++) {
    // pixel-space centre of the point (the pixel it stood on has its centre at integer + 0.5)
    const cx = points.P[i * 3] / unit + width / 2;
    const cy = height / 2 - points.P[i * 3 + 1] / unit;
    const x0 = Math.floor(cx - half);
    const y0 = Math.floor(cy - half);
    let r: number, g: number, b: number, a: number;
    if (from.kind === 'mask') {
      const v = Math.round(255 * Math.min(1, Math.max(0, mask ? mask.data[i] : Cd ? Cd.data[i * 4] : 1)));
      r = g = b = v;
      a = 255;
    } else {
      const k = i * 4;
      r = Cd ? Cd.data[k] * 255 : 255;
      g = Cd ? Cd.data[k + 1] * 255 : 255;
      b = Cd ? Cd.data[k + 2] * 255 : 255;
      a = Cd ? Cd.data[k + 3] * 255 : 255;
    }
    for (let y = Math.max(0, y0); y < Math.min(height, y0 + st); y++) {
      for (let x = Math.max(0, x0); x < Math.min(width, x0 + st); x++) {
        const o = (y * width + x) * 4;
        data[o] = r;
        data[o + 1] = g;
        data[o + 2] = b;
        data[o + 3] = a;
      }
    }
  }
  return { data, width, height };
}

/** Points as a picture: points that came from a picture rebuild it pixel by pixel; any others are drawn as dots seen from the front (Draw Points with its default settings). `points` must be on the CPU. */
export async function pointsToPicture(gpu: NodeGpu, points: PointsValue, canvas: Canvas, pixels: Pixels | null | undefined = pixelsFromPoints(points)): Promise<ImageValue> {
  if (pixels && points.from?.kind === 'picture') return gpu.upload(pixels.data, pixels.width, pixels.height, canvas.unit, true);
  return drawDots(gpu, points, canvas);
}

/** The default Draw Points look. */
export function drawDots(gpu: NodeGpu, points: PointsValue, canvas: Canvas): Promise<ImageValue> {
  return drawPoints(gpu, points, { look: 'round', sizeScale: 1, glow: 0, fade: 0, glowBlend: 'soft', camera: null, sprite: null, width: canvas.width, height: canvas.height, unit: canvas.unit });
}

/** Points as a mask: points that came from a mask rebuild it; any others are drawn as dots and their brightness becomes the mask. */
export async function pointsToMask(gpu: NodeGpu, points: PointsValue, canvas: Canvas, pixels: Pixels | null | undefined = pixelsFromPoints(points)): Promise<MaskValue> {
  if (pixels && points.from?.kind === 'mask') return { ...gpu.upload(pixels.data, pixels.width, pixels.height, canvas.unit, true), kind: 'mask' };
  const dots = await drawDots(gpu, points, canvas);
  return gpu.passMask({
    label: 'points-to-mask',
    size: dots,
    textures: { src: dots },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = textureSampleLevel(src, smpNearest, uv, 0.0);
  let l = clamp(dot(c.rgb, vec3f(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
  return vec4f(l, l, l, 1.0);
}`,
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Landscapes                                                                                   */
/* ------------------------------------------------------------------------------------------ */

export interface Place {
  width: number;
  height: number;
  moveX: number;
  moveY: number;
  moveZ: number;
}
export interface Heights {
  /** 0..1, row 0 = the far edge (+z), `size` x `size`. */
  heights: Float32Array;
  size: number;
  place: Place;
}

const DEFAULT_PLACE: Place = { width: 6, height: 1.5, moveX: 0, moveY: 0, moveZ: 0 };

/**
 * The height grid of points: points that came from a landscape (and still are one point per grid spot) give back their heights, moved
 * heights included. Any other points are splatted into a grid (the highest point per cell; holes filled smoothly) that covers their box.
 */
export function heightsFromPoints(points: PointsValue): Heights {
  const from = points.from;
  if (from?.kind === 'terrain' && from.cols >= 2 && from.cols * from.rows === points.count && from.cols === from.rows) {
    const place = from.place ?? DEFAULT_PLACE;
    const n = from.cols;
    const heights = new Float32Array(n * n);
    const baseY = TERRAIN_BASE_Y + place.moveY;
    for (let i = 0; i < n * n; i++) heights[i] = (points.P[i * 3 + 1] - baseY) / (place.height || 1);
    return { heights, size: n, place: { ...place } };
  }
  return splatHeights(points);
}

/** Splat any points into a height grid (see heightsFromPoints). */
export function splatHeights(points: PointsValue): Heights {
  const n = points.count;
  if (n === 0) return { heights: new Float32Array(4), size: 2, place: { ...DEFAULT_PLACE, height: 1e-3 } };
  const box = pointsBounds(points);
  const size = Math.min(512, Math.max(16, Math.round(Math.sqrt(n) * 1.25)));
  const ext = Math.max(box.max[0] - box.min[0], box.max[2] - box.min[2], 1e-6);
  const cx = (box.max[0] + box.min[0]) / 2;
  const cz = (box.max[2] + box.min[2]) / 2;
  const minY = box.min[1];
  const range = Math.max(box.max[1] - box.min[1], 1e-6);
  const best = new Float32Array(size * size).fill(-Infinity);
  for (let i = 0; i < n; i++) {
    const ix = Math.min(size - 1, Math.max(0, Math.floor(((points.P[i * 3] - cx) / ext + 0.5) * size)));
    const iz = Math.min(size - 1, Math.max(0, Math.floor((0.5 - (points.P[i * 3 + 2] - cz) / ext) * size)));
    const y = points.P[i * 3 + 1];
    if (y > best[iz * size + ix]) best[iz * size + ix] = y;
  }
  const filled = new Uint8Array(size * size);
  const heights = new Float32Array(size * size);
  let todo = 0;
  for (let i = 0; i < size * size; i++) {
    if (best[i] > -Infinity) {
      filled[i] = 1;
      heights[i] = (best[i] - minY) / range;
    } else todo++;
  }
  const real = filled.slice();
  // fill the holes from their neighbours, ring after ring
  for (let pass = 0; todo > 0 && pass < size * 2; pass++) {
    const add: number[] = [];
    const val: number[] = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (filled[y * size + x]) continue;
        let s = 0, c = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= size || yy >= size || !filled[yy * size + xx]) continue;
            s += heights[yy * size + xx];
            c++;
          }
        }
        if (c) {
          add.push(y * size + x);
          val.push(s / c);
        }
      }
    }
    if (!add.length) break;
    add.forEach((k, j) => {
      heights[k] = val[j];
      filled[k] = 1;
    });
    todo -= add.length;
  }
  // smooth only the cells that were holes (real points stay exactly where they are)
  for (let pass = 0; pass < 6; pass++) {
    const next = heights.slice();
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (real[y * size + x]) continue;
        let s = 0, c = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = Math.min(size - 1, Math.max(0, x + dx)), yy = Math.min(size - 1, Math.max(0, y + dy));
            s += heights[yy * size + xx];
            c++;
          }
        }
        next[y * size + x] = s / c;
      }
    }
    heights.set(next);
  }
  return { heights, size, place: { width: ext, height: range, moveX: cx, moveY: minY - TERRAIN_BASE_Y, moveZ: cz } };
}

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
/** A number as half-float bits (round to nearest even). */
export function toHalf(v: number): number {
  f32[0] = v;
  const x = u32[0];
  const sign = (x >>> 16) & 0x8000;
  const e = ((x >>> 23) & 0xff) - 127 + 15;
  const m = x & 0x7fffff;
  if (e >= 31) return sign | 0x7bff;
  if (e <= 0) {
    const shift = 14 - e;
    if (shift > 24) return sign;
    const full = m | 0x800000;
    let h = full >> shift;
    const rem = full & ((1 << shift) - 1);
    const mid = 1 << (shift - 1);
    if (rem > mid || (rem === mid && h & 1)) h++;
    return sign | h;
  }
  let h = sign | (e << 10) | (m >> 13);
  const rem = m & 0x1fff;
  if (rem > 0x1000 || (rem === 0x1000 && h & 1)) h++;
  return h;
}

/** A landscape from a height grid: the texture holds each height split over `.r` and `.g` (see lib/terrain.ts). */
export function terrainFromHeights(gpu: NodeGpu, grid: Heights): TerrainValue {
  const { size, heights } = grid;
  const img = gpu.alloc(size, size, 1, 'rgba16float');
  const half = halfLookup();
  const bits = new Uint16Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const h = Math.min(60000, Math.max(-60000, heights[i]));
    const rb = toHalf(h);
    bits[i * 4] = rb;
    bits[i * 4 + 1] = toHalf(h - half[rb]);
  }
  gpu.device.queue.writeTexture({ texture: img.texture }, bits.buffer as ArrayBuffer, { offset: 0, bytesPerRow: size * 8 }, [size, size]);
  return { kind: 'terrain', texture: img.texture, size, place: { ...grid.place } };
}
