/**
 * Region shapes: the outline of a thing inside its box, as a small yes/no grid stretched over the box (`RegionShape` in types.ts).
 * Pure CPU packing here, plus the WGSL lookup the region nodes use on the graphics card.
 *
 * Why this layout: a shape is cheap to make (one pass over the box, at most 64 x 64 cells = 512 bytes), cheap to keep (regions carry it
 * by reference), cheap to sign (`key`), and cheap to upload (a small table of 10 bit numbers, exact in half floats, no big atlas texture).
 */
import type { NodeGpu, Region, RegionShape } from '../types';

/** Most cells along one side of a shape. */
export const SHAPE_MAX = 64;
const WORD_BITS = 10;
const TEXEL_BITS = WORD_BITS * 4;
const ROW_STEPS = [26, 52, 103];

function keyOf(w: number, h: number, bits: Uint8Array): string {
  let h1 = 2166136261;
  let h2 = 5381;
  for (let i = 0; i < bits.length; i++) {
    h1 = Math.imul(h1 ^ bits[i], 16777619);
    h2 = (Math.imul(h2, 33) + bits[i]) | 0;
  }
  return `${w}x${h}:${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}

/** A shape from a row-major list of cells (non-zero = inside). Returns undefined when nothing is inside. */
export function packShape(cells: ArrayLike<number>, w: number, h: number): RegionShape | undefined {
  const bits = new Uint8Array(Math.ceil((w * h) / 8));
  let any = false;
  for (let i = 0; i < w * h; i++) {
    if (cells[i]) {
      bits[i >> 3] |= 1 << (i & 7);
      any = true;
    }
  }
  return any ? { w, h, bits, key: keyOf(w, h, bits) } : undefined;
}

/** Is cell (x, y) inside the shape? Cells outside the grid are clamped to the nearest one. */
export function shapeAt(s: RegionShape, x: number, y: number): boolean {
  const cx = Math.min(s.w - 1, Math.max(0, x));
  const cy = Math.min(s.h - 1, Math.max(0, y));
  const i = cy * s.w + cx;
  return ((s.bits[i >> 3] >> (i & 7)) & 1) === 1;
}

/** Is the point (u, v) of the box (0..1 across it, v down) inside the shape? Nearest cell: the CPU twin of the shader's lookup. */
export function shapeContains(s: RegionShape, u: number, v: number): boolean {
  if (u < 0 || v < 0 || u > 1 || v > 1) return false;
  return shapeAt(s, Math.min(s.w - 1, Math.floor(u * s.w)), Math.min(s.h - 1, Math.floor(v * s.h)));
}

/**
 * The same outline for a different box: the picture area `newBox` shows the shape where it was in the picture (not stretched with the box).
 * Both boxes are normalised [x0, y0, x1, y1]. Cells outside the old box are empty. Returns undefined when nothing of the outline is left.
 * Cell density is kept (the grid grows or shrinks with the box, at most SHAPE_MAX a side).
 */
export function resampleShape(s: RegionShape, oldBox: readonly number[], newBox: readonly number[]): RegionShape | undefined {
  const ow = oldBox[2] - oldBox[0], oh = oldBox[3] - oldBox[1];
  const nw = newBox[2] - newBox[0], nh = newBox[3] - newBox[1];
  if (!(ow > 0 && oh > 0 && nw > 0 && nh > 0)) return undefined;
  const w = Math.max(1, Math.min(SHAPE_MAX, Math.round((s.w * nw) / ow)));
  const h = Math.max(1, Math.min(SHAPE_MAX, Math.round((s.h * nh) / oh)));
  const cells = new Uint8Array(w * h);
  for (let cy = 0; cy < h; cy++) {
    const v = (newBox[1] + ((cy + 0.5) / h) * nh - oldBox[1]) / oh;
    for (let cx = 0; cx < w; cx++) {
      const u = (newBox[0] + ((cx + 0.5) / w) * nw - oldBox[0]) / ow;
      if (shapeContains(s, u, v)) cells[cy * w + cx] = 1;
    }
  }
  return packShape(cells, w, h);
}

/**
 * The shape of everything labelled with one of `labs` inside `box` (normalised) of a `gw` x `gh` grid of region numbers (`labels`, 0 = nothing).
 * A cell is inside when at least half of the grid texels under it are.
 */
export function shapeFromLabels(labels: Int32Array, gw: number, gh: number, box: [number, number, number, number], labs: readonly number[]): RegionShape | undefined {
  const bx0 = box[0] * gw, by0 = box[1] * gh;
  const bw = Math.max(1e-6, (box[2] - box[0]) * gw), bh = Math.max(1e-6, (box[3] - box[1]) * gh);
  const w = Math.max(1, Math.min(SHAPE_MAX, Math.ceil(bw)));
  const h = Math.max(1, Math.min(SHAPE_MAX, Math.ceil(bh)));
  let top = 0;
  for (const l of labs) if (l > top) top = l;
  const lut = new Uint8Array(top + 1);
  for (const l of labs) lut[l] = 1;
  const cells = new Uint8Array(w * h);
  for (let cy = 0; cy < h; cy++) {
    const ya = by0 + (cy * bh) / h, yb = by0 + ((cy + 1) * bh) / h;
    const ys = Math.max(0, Math.floor(ya)), ye = Math.min(gh, Math.max(ys + 1, Math.ceil(yb)));
    for (let cx = 0; cx < w; cx++) {
      const xa = bx0 + (cx * bw) / w, xb = bx0 + ((cx + 1) * bw) / w;
      const xs = Math.max(0, Math.floor(xa)), xe = Math.min(gw, Math.max(xs + 1, Math.ceil(xb)));
      let on = 0, all = 0;
      for (let y = ys; y < ye; y++) {
        const row = y * gw;
        for (let x = xs; x < xe; x++) {
          all++;
          const l = labels[row + x];
          if (l > 0 && l <= top && lut[l] === 1) on++;
        }
      }
      if (all > 0 && on * 2 >= all) cells[cy * w + cx] = 1;
    }
  }
  return packShape(cells, w, h);
}

/* ------------------------------------ JSON (Analyze clip) ----------------------------------- */

/** A shape as plain JSON (bits as base64). */
export interface PackedShape {
  w: number;
  h: number;
  b64: string;
  key: string;
}

function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s);
}
function fromBase64(s: string): Uint8Array {
  const t = atob(s);
  const b = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i);
  return b;
}

/** A stored shape (full, or a bare key that points into the `shapes` dictionary). Anything that does not look like one gives undefined. */
function unpackShape(s: Partial<PackedShape> | undefined): RegionShape | undefined {
  if (!s || typeof s.b64 !== 'string' || !Number.isInteger(s.w) || !Number.isInteger(s.h) || s.w! < 1 || s.h! < 1 || s.w! > SHAPE_MAX || s.h! > SHAPE_MAX) return undefined;
  const bits = fromBase64(s.b64);
  if (bits.length !== Math.ceil((s.w! * s.h!) / 8)) return undefined;
  return { w: s.w!, h: s.h!, bits, key: keyOf(s.w!, s.h!, bits) };
}

/**
 * Regions ready for JSON. Shapes are stored once each in `shapes` (by key); a region keeps only `shape: key`.
 * Pass the same `shapes` dictionary for every frame of a clip so a shape that lasts many frames is stored once.
 */
export function packRegions(items: Region[], shapes: Record<string, PackedShape> = {}): unknown[] {
  return items.map((r) => {
    if (!r.shape) return r;
    const { shape, ...rest } = r;
    if (!shapes[shape.key]) shapes[shape.key] = { w: shape.w, h: shape.h, b64: toBase64(shape.bits), key: shape.key };
    return { ...rest, shape: shape.key };
  });
}

/**
 * The way back from `packRegions` for ONE frame (and from older stores, where each region carried its whole shape, or none).
 * `shapes` is the dictionary stored next to the frames; `cache` makes a shape come back as the same object every time.
 */
export function unpackRegions(items: unknown[], shapes?: Record<string, PackedShape>, cache?: Map<string, RegionShape | undefined>): Region[] {
  return (items as (Region & { shape?: unknown })[]).map((r) => {
    const raw = r.shape;
    if (raw === undefined || raw === null) return r;
    const { shape: _drop, ...rest } = r;
    let shape: RegionShape | undefined;
    if (typeof raw === 'string') {
      if (cache?.has(raw)) shape = cache.get(raw);
      else {
        shape = unpackShape(shapes?.[raw]);
        cache?.set(raw, shape);
      }
    } else shape = unpackShape(raw as Partial<PackedShape>);
    return (shape ? { ...rest, shape } : rest) as Region;
  });
}

/* ------------------------------------ the graphics card ----------------------------------- */

const wordCache = new WeakMap<RegionShape, Uint16Array>();

/** The shape's cells as 10 bit numbers (bit j of number k is cell 10k + j), made once per shape. */
function wordsOf(s: RegionShape): Uint16Array {
  let w = wordCache.get(s);
  if (!w) {
    const n = s.w * s.h;
    w = new Uint16Array(Math.ceil(n / TEXEL_BITS) * 4);
    for (let i = 0; i < n; i++) if ((s.bits[i >> 3] >> (i & 7)) & 1) w[(i / WORD_BITS) | 0] |= 1 << i % WORD_BITS;
    wordCache.set(s, w);
  }
  return w;
}

/**
 * The shapes of a list of regions as one small texture for the shader (`shp`): column i is region i, each texel holds 40 cells.
 * `info` is what goes next to the box in the region table: [has a shape (1 / 0), width, height, 0] per region.
 * Returns null when no region has a shape (nothing to upload, and the shader needs no lookup).
 */
export function regionShapeTable(gpu: NodeGpu, shapes: (RegionShape | undefined)[], cap = 64): { texture: GPUTexture; info: number[][] } | null {
  const n = Math.max(1, Math.min(cap, shapes.length));
  let rows = 0;
  for (let i = 0; i < Math.min(n, shapes.length); i++) {
    const s = shapes[i];
    if (s) rows = Math.max(rows, Math.ceil((s.w * s.h) / TEXEL_BITS));
  }
  if (rows === 0) return null;
  // fixed steps, so the texture size (and its cache entry) does not change as shapes come and go
  rows = ROW_STEPS.find((r) => r >= rows) ?? rows;
  const data = new Float32Array(n * rows * 4);
  const info: number[][] = [];
  for (let i = 0; i < shapes.length; i++) {
    const s = shapes[i];
    if (!s || i >= n) {
      info.push([0, 1, 1, 0]);
      continue;
    }
    const w = wordsOf(s);
    for (let t = 0; t < w.length / 4; t++) for (let k = 0; k < 4; k++) data[(t * n + i) * 4 + k] = w[t * 4 + k];
    info.push([1, s.w, s.h, 0]);
  }
  return { texture: gpu.dataTexture(data, n, rows).texture, info };
}

/**
 * WGSL lookup (the texture must be bound as `shp`, one column per region, as `regionShapeTable` makes it).
 * `regShape(i, w, h, q, k)`: how much of the box point `q` (0..1 across the box, y down) is inside region i's shape, 0..1.
 * Bilinear between cells, then a smooth step of half width `k` (in cell steps, 0.5 = as soft as the grid, small = crisp): soft edge at any size.
 */
export const SHAPE_WGSL = /* wgsl */ `
fn shpBit(i: i32, w: i32, h: i32, x: i32, y: i32) -> f32 {
  if (x < 0 || y < 0 || x >= w || y >= h) { return 0.0; }
  let b = y * w + x;
  let v = textureLoad(shp, vec2i(i, b / 40), 0);
  let r = b % 40;
  return f32((u32(v[r / 10]) >> u32(r % 10)) & 1u);
}
fn shpBilinear(i: i32, w: i32, h: i32, q: vec2f) -> f32 {
  let p = q * vec2f(f32(w), f32(h)) - vec2f(0.5);
  let f = floor(p);
  let t = p - f;
  let x0 = i32(f.x);
  let y0 = i32(f.y);
  let a = mix(shpBit(i, w, h, x0, y0), shpBit(i, w, h, x0 + 1, y0), t.x);
  let b = mix(shpBit(i, w, h, x0, y0 + 1), shpBit(i, w, h, x0 + 1, y0 + 1), t.x);
  return mix(a, b, t.y);
}
/**
 * How much of the box point q (0..1 across the box, y down) is inside region i's shape, 0..1: bilinear between cells, then a smooth step of half
 * width s.x, the lookup averaged over 3 x 3 taps s.y and s.z apart (in box units). s.z < 0 means one nearest lookup (cells of a pixel or less); s.y = 0 skips the averaging.
 * \`s\` comes from shpSoft.
 */
fn regShape(i: i32, w: i32, h: i32, q: vec2f, s: vec3f) -> f32 {
  var v = 0.0;
  if (s.z < 0.0) {
    // cells no bigger than a pixel: one lookup, nothing to smooth
    if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) { return 0.0; }
    return shpBit(i, w, h, i32(floor(q.x * f32(w))), i32(floor(q.y * f32(h))));
  } else if (s.y <= 0.0) {
    if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) { return 0.0; }
    v = shpBilinear(i, w, h, q);
  } else {
    for (var j = -1; j <= 1; j++) {
      for (var k = -1; k <= 1; k++) { v += shpBilinear(i, w, h, q + vec2f(f32(k) * s.y, f32(j) * s.z)); }
    }
    v = v / 9.0;
  }
  return smoothstep(0.5 - s.x, 0.5 + s.x, v);
}
/**
 * Edge settings for a region whose box is \`boxPx\` pixels and whose shape has w x h cells, for an edge about \`edgePx\` pixels wide:
 * x = half width of the smooth step, y and z = tap spacing (box units). Even the crispest edge averages a few taps half a cell apart,
 * so the staircase of the cell grid does not show; a wider edge spreads the taps further.
 */
fn shpSoft(boxPx: vec2f, w: i32, h: i32, edgePx: f32) -> vec3f {
  let cell = max(0.5 * (boxPx.x / f32(w) + boxPx.y / f32(h)), 0.5);
  let wide = edgePx > cell * 1.5;
  let e = select(cell, edgePx, wide);
  if (!wide && cell <= 1.0) { return vec3f(0.3, 0.0, -1.0); }
  return vec3f(select(0.3, 0.5, wide), 0.5 * e / max(boxPx.x, 1.0), 0.5 * e / max(boxPx.y, 1.0));
}
`;
