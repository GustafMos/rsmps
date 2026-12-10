/**
 * Simulate Points, "Bump into picture": the picture's shape as a solid wall in the z = 0 picture plane (the plane To Points stands a
 * picture in: 4 scene units wide, centred, row 0 at the top), as a signed distance field. The field is built on the processor once per
 * picture (a few milliseconds for a 768 cell wide grid) and uploaded as one small texture the integrate shader reads. Pure maths first
 * (`colliderFromPixels`, tested without a card), then the texture.
 */
import { PICTURE_WIDTH, pictureMask } from '../points';
import type { ImageValue } from '../../types';

export interface ColliderData {
  /** Grid cells across and down. */
  gw: number;
  gh: number;
  /** Scene units per cell. */
  cell: number;
  /** Half the picture's size in scene units (the picture's frame is x in -halfW..halfW, y in -halfH..halfH). */
  halfW: number;
  halfH: number;
  /** Signed distance to the shape in scene units (negative inside), row 0 on top, cell centres. */
  field: Float32Array;
  /** True when the shape was made from brightness because the picture has no transparency. */
  fromBrightness: boolean;
}

const INF = 1e20;

/** Squared distance transform of one row/column (Felzenszwalb & Huttenlocher). `f` is overwritten with the result. */
function edt1d(f: Float64Array, n: number, v: Int32Array, z: Float64Array, d: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const p = v[k];
    d[q] = (q - p) * (q - p) + f[p];
  }
  for (let q = 0; q < n; q++) f[q] = d[q];
}

/** Distance (in cells) from every cell to the nearest cell where `target[i] === 1` (a large number when there is none). */
function distanceTo(target: Uint8Array, gw: number, gh: number): Float64Array {
  const g = new Float64Array(gw * gh);
  for (let i = 0; i < g.length; i++) g[i] = target[i] ? 0 : INF;
  const m = Math.max(gw, gh);
  const f = new Float64Array(m);
  const d = new Float64Array(m);
  const v = new Int32Array(m);
  const z = new Float64Array(m + 1);
  for (let x = 0; x < gw; x++) {
    for (let y = 0; y < gh; y++) f[y] = g[y * gw + x];
    edt1d(f, gh, v, z, d);
    for (let y = 0; y < gh; y++) g[y * gw + x] = f[y];
  }
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) f[x] = g[y * gw + x];
    edt1d(f, gw, v, z, d);
    for (let x = 0; x < gw; x++) g[y * gw + x] = Math.sqrt(f[x]);
  }
  return g;
}

/** The distance field of straight RGBA8 pixels (row 0 = top). Pure. `maxSide` = most grid cells on the long side. */
export function colliderFromPixels(data: Uint8ClampedArray, width: number, height: number, maxSide = 768): ColliderData {
  const { solid, fromBrightness } = pictureMask(data, width, height);
  const block = Math.max(1, Math.ceil(Math.max(width, height) / maxSide));
  const gw = Math.ceil(width / block);
  const gh = Math.ceil(height / block);
  // a cell is solid when any of its pixels is (thin strokes survive the shrinking)
  const occ = new Uint8Array(gw * gh);
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / block) * gw;
    for (let x = 0; x < width; x++) if (solid[y * width + x]) occ[row + Math.floor(x / block)] = 1;
  }
  const empty = new Uint8Array(gw * gh);
  for (let i = 0; i < empty.length; i++) empty[i] = occ[i] ? 0 : 1;
  const toSolid = distanceTo(occ, gw, gh);
  const toEmpty = distanceTo(empty, gw, gh);
  let any = false;
  for (let i = 0; i < occ.length && !any; i++) any = occ[i] === 1;
  const cellsField = new Float32Array(gw * gh);
  for (let i = 0; i < cellsField.length; i++) {
    const big = 1e4;
    cellsField[i] = occ[i] ? -Math.min(big, toEmpty[i] - 0.5) : Math.min(big, any ? toSolid[i] : big) - 0.5;
  }
  // [1 2 1] blur, twice: takes the staircase out of the slope so points slide on a smooth edge
  const tmp = new Float32Array(gw * gh);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < gh; y++)
      for (let x = 0; x < gw; x++) {
        const l = cellsField[y * gw + Math.max(0, x - 1)];
        const r = cellsField[y * gw + Math.min(gw - 1, x + 1)];
        tmp[y * gw + x] = (l + 2 * cellsField[y * gw + x] + r) / 4;
      }
    for (let y = 0; y < gh; y++)
      for (let x = 0; x < gw; x++) {
        const u = tmp[Math.max(0, y - 1) * gw + x];
        const dn = tmp[Math.min(gh - 1, y + 1) * gw + x];
        cellsField[y * gw + x] = (u + 2 * tmp[y * gw + x] + dn) / 4;
      }
  }
  const unit = PICTURE_WIDTH / width;
  const cell = block * unit;
  for (let i = 0; i < cellsField.length; i++) cellsField[i] *= cell;
  return { gw, gh, cell, halfW: PICTURE_WIDTH / 2, halfH: (height * unit) / 2, field: cellsField, fromBrightness };
}

const kept = new WeakMap<object, Promise<ColliderData>>();

/** The collider of a picture, built once per picture value (reads it back from the card). */
export function colliderFrom(gpu: { read(image: { texture: GPUTexture; width: number; height: number }, straight?: boolean): Promise<Uint8ClampedArray> }, image: ImageValue): Promise<ColliderData> {
  let p = kept.get(image);
  if (!p) {
    p = gpu.read(image, true).then((d) => colliderFromPixels(d, image.width, image.height));
    kept.set(image, p);
  }
  return p;
}

/** Upload the field as a one channel float texture (the caller destroys it). */
export function colliderTexture(device: GPUDevice, c: ColliderData, alloc?: { createTexture?(d: GPUTextureDescriptor): GPUTexture }): GPUTexture {
  const desc: GPUTextureDescriptor = { label: 'points-sim solid field', size: [c.gw, c.gh], format: 'r32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST };
  if (!alloc?.createTexture) throw new Error('points-sim: the collider texture needs the app GPU allocator');
  const tex = alloc.createTexture(desc);
  device.queue.writeTexture({ texture: tex }, c.field as unknown as BufferSource, { bytesPerRow: c.gw * 4 }, [c.gw, c.gh]);
  return tex;
}
