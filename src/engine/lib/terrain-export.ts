/**
 * Export Terrain, the pure part: what to save (the plan), and the CPU writers for the files other programs read.
 *
 *  - 16-bit grayscale PNG, RAW 16-bit little-endian (.r16), 32-bit float OpenEXR (one channel, uncompressed),
 *    OBJ and GLB meshes of a height grid (with UVs, normals and an optional colour picture), a splat picture as PNG,
 *    a small readme, and a stored .zip that holds many files.
 *  - Size rules of the game engines (Unreal 1009 / 2017 / 4033 / 8129, Unity 2^n + 1, others any).
 *  - Tiling N x N: every tile is made with its first and last row / column ON the edges of its part of the land, so touching tiles share
 *    the same row of heights. `joinEdges` makes that exact after the heights are read back.
 *
 * Nothing here touches the GPU (see terrain-export-run.ts). Heights arrive as float arrays, row 0 = the far (north) edge.
 */
import { writeGlb } from './glb-write';

export type ExportTarget = 'blender' | 'unreal' | 'unity' | 'godot' | 'other';
export type SizeKey = '1k' | '2k' | '4k' | '8k';
export type HeightFile = 'png16' | 'r16' | 'exr' | 'none';
export type ModelFile = 'none' | 'obj' | 'glb';
export type ModelDetail = 'low' | 'medium' | 'high' | 'full';

export const SIZE_KEYS: readonly SizeKey[] = ['1k', '2k', '4k', '8k'];

/** Pixels per side of one file for an engine. Unreal and Unity have their own sizes; everything else is a power of two. */
export function sizeFor(target: ExportTarget, key: SizeKey): number {
  const i = SIZE_KEYS.indexOf(key);
  if (target === 'unreal') return [1009, 2017, 4033, 8129][i];
  if (target === 'unity') return [1025, 2049, 4097, 8193][i];
  return [1024, 2048, 4096, 8192][i];
}

/** The size actually used: the largest size not above the device's biggest texture (a size can be reduced; then `reduced` says from what). */
export function usableSize(target: ExportTarget, key: SizeKey, maxTexture: number): { px: number; key: SizeKey; reducedFrom?: number } {
  let i = Math.max(0, SIZE_KEYS.indexOf(key));
  const wanted = sizeFor(target, SIZE_KEYS[i]);
  while (i > 0 && sizeFor(target, SIZE_KEYS[i]) > maxTexture) i--;
  const px = sizeFor(target, SIZE_KEYS[i]);
  return px === wanted ? { px, key: SIZE_KEYS[i] } : { px, key: SIZE_KEYS[i], reducedFrom: wanted };
}

export interface ExportSettings {
  target: ExportTarget;
  size: SizeKey;
  heightFile: HeightFile;
  model: ModelFile;
  modelDetail: ModelDetail;
  /** Tiles per side: 1, 2, 4 or 8. */
  tiles: number;
  /** Width of the whole land in metres (for the model and the readme). */
  widthMetres: number;
  /** Height from the lowest to the highest point of the land, in metres. */
  heightMetres: number;
}

export const DEFAULT_SETTINGS: ExportSettings = { target: 'other', size: '2k', heightFile: 'png16', model: 'none', modelDetail: 'medium', tiles: 1, widthMetres: 2000, heightMetres: 500 };

/** Most triangles all model tiles together may have. */
export const MAX_TRIANGLES = 4_000_000;
/** More than this many bytes of files cannot be held for one download. */
export const MAX_BYTES = 1.6e9;

const DETAIL_VERTS: Record<ModelDetail, number> = { low: 65, medium: 129, high: 257, full: Infinity };

/** Vertex step (in height points) of the model: a divisor of px - 1 near the wanted vertex count, so tiles still end exactly on their edge. */
export function meshStride(px: number, wantedVerts: number): number {
  const n = px - 1;
  let s = Number.isFinite(wantedVerts) ? Math.max(1, Math.ceil(n / Math.max(1, wantedVerts - 1))) : 1;
  while (s < n && n % s !== 0) s++;
  return Math.min(s, n);
}

export interface ExportPlan {
  /** Pixels per side of every file. */
  px: number;
  reducedFrom?: number;
  /** Tiles per side and in all. */
  tiles: number;
  tileCount: number;
  /** Model: height points between model vertices (0 = no model), vertices per side of one tile, triangles in all. */
  stride: number;
  modelVerts: number;
  triangles: number;
  /** Plain warnings to show (never blocks). */
  warnings: string[];
  /** Why saving cannot start (null = it can). */
  error: string | null;
  /** Rough size of everything, in bytes. */
  bytes: number;
  /** One line: what will be saved. */
  summary: string;
  /** Names of the files per tile (stem + extension), in a short list for the inspector. */
  kinds: string[];
}

const HEIGHT_NAME: Record<HeightFile, string> = { png16: '16-bit height map', r16: 'raw 16-bit height map', exr: '32-bit EXR height map', none: '' };
const TARGET_NAME: Record<ExportTarget, string> = { blender: 'Blender', unreal: 'Unreal', unity: 'Unity', godot: 'Godot', other: '' };
const HEIGHT_EXT: Record<Exclude<HeightFile, 'none'>, string> = { png16: 'png', r16: 'r16', exr: 'exr' };

export interface PlanOptions {
  maxTexture?: number;
  hasColors?: boolean;
  hasSplat?: boolean;
  /** Tests: pixels per side, instead of the Size setting. */
  px?: number;
}

/** What saving would make. Pure: used by the node summary, the inspector and the save itself. */
export function planExport(s: ExportSettings, o: PlanOptions = {}): ExportPlan {
  const size = usableSize(s.target, s.size, o.maxTexture ?? 8192);
  const px = o.px ?? size.px;
  const tiles = [1, 2, 4, 8].includes(s.tiles) ? s.tiles : 1;
  const tileCount = tiles * tiles;
  const warnings: string[] = [];
  if (size.reducedFrom && o.px === undefined) warnings.push(`This device cannot make ${size.reducedFrom} px, so ${px} px is used.`);
  let stride = 0;
  let modelVerts = 0;
  let triangles = 0;
  if (s.model !== 'none') {
    const wanted = meshStride(px, DETAIL_VERTS[s.modelDetail]);
    stride = wanted;
    const tris = (st: number) => 2 * ((px - 1) / st) ** 2 * tileCount;
    while (stride < px - 1 && tris(stride) > MAX_TRIANGLES) {
      stride++;
      while (stride < px - 1 && (px - 1) % stride !== 0) stride++;
    }
    const side = (px - 1) / stride;
    modelVerts = side + 1;
    triangles = 2 * side * side * tileCount;
    if (stride !== wanted) warnings.push(`The 3D model would have too many triangles, so it is made simpler: ${triangles.toLocaleString('en-US')} triangles in all (the most is ${MAX_TRIANGLES.toLocaleString('en-US')}).`);
    else if (triangles > 1_000_000) warnings.push(`The 3D model has ${triangles.toLocaleString('en-US')} triangles. Many programs are slow with that many: try a lower Model detail.`);
  }
  const heightBytes = s.heightFile === 'exr' ? px * px * 4 : s.heightFile === 'none' ? 0 : px * px * 2;
  const modelBytes = s.model === 'none' ? 0 : modelVerts * modelVerts * (s.model === 'obj' ? 90 : 32) + triangles / tileCount * (s.model === 'obj' ? 24 : 12);
  const colourBytes = (o.hasColors ? 1 : 0) * Math.min(px, 2048) ** 2 * 3 + (o.hasSplat ? 1 : 0) * Math.min(px, 2048) ** 2 * 4;
  const bytes = tileCount * (heightBytes + modelBytes + colourBytes);
  let error: string | null = null;
  if (s.heightFile === 'none' && s.model === 'none' && !o.hasSplat) error = 'Nothing to save: choose a Height map file or a 3D model.';
  else if (bytes > MAX_BYTES) error = `That is about ${(bytes / 1e9).toFixed(1)} GB of files, more than one download can hold. Choose fewer Tiles or a smaller Size.`;
  else if (bytes > 400e6) warnings.push(`About ${(bytes / 1e6).toFixed(0)} MB of files: this takes a while and needs a lot of memory.`);
  if (s.target === 'unity' && size.px > 4097 && o.px === undefined) warnings.push('Unity terrains are at most 4097 px: save 4 x 4 tiles to go bigger.');

  const kinds: string[] = [];
  if (s.heightFile !== 'none') kinds.push(HEIGHT_NAME[s.heightFile]);
  if (s.model !== 'none') kinds.push(`3D model (.${s.model})`);
  if (o.hasColors) kinds.push('colour picture');
  if (o.hasSplat) kinds.push('splat map');
  const forWhat = TARGET_NAME[s.target] ? ` for ${TARGET_NAME[s.target]}` : '';
  let summary: string;
  if (error && s.heightFile === 'none' && s.model === 'none') summary = 'Nothing chosen to save';
  else {
    const what: string[] = [];
    if (s.heightFile !== 'none') what.push(`a ${HEIGHT_NAME[s.heightFile]}, ${px} px${forWhat && s.model === 'none' ? ',' : ''}`);
    if (s.model !== 'none') what.push(`a .${s.model} 3D model`);
    if (!what.length) what.push('the splat map');
    const tilePart = tileCount > 1 ? `${tiles} x ${tiles} tiles of ` : '';
    summary = `Saves ${tilePart}${what.join(' and ')}${forWhat}`;
  }
  return { px, reducedFrom: size.reducedFrom, tiles, tileCount, stride, modelVerts, triangles, warnings, error, bytes, summary, kinds };
}

/* -------------------------------------------------------------------------------------------------------------------------------- */
/* Half floats and edges                                                                                                              */
/* -------------------------------------------------------------------------------------------------------------------------------- */

let halfTable: Float32Array | null = null;
/** Half-float bits to a number, by lookup (65536 entries, built once). */
export function halfLookup(): Float32Array {
  if (halfTable) return halfTable;
  const t = new Float32Array(65536);
  for (let h = 0; h < 65536; h++) {
    const s = h & 0x8000 ? -1 : 1;
    const e = (h >> 10) & 0x1f;
    const f = h & 0x3ff;
    t[h] = e === 0 ? s * 2 ** -14 * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + f / 1024);
  }
  return (halfTable = t);
}

/**
 * Make touching tiles share the exact same edge heights. `left`: the last column of the tile to the left; `top`: the last row of the tile above.
 * Copies them over the first column / row (top first, then left, so a corner shared by four tiles agrees everywhere).
 */
export function joinEdges(h: Float32Array, px: number, left: Float32Array | null, top: Float32Array | null): void {
  if (top) h.set(top.subarray(0, px), 0);
  if (left) for (let y = 0; y < px; y++) h[y * px] = left[y];
}
export const lastColumn = (h: Float32Array, px: number): Float32Array => Float32Array.from({ length: px }, (_, y) => h[y * px + px - 1]);
export const lastRow = (h: Float32Array, px: number): Float32Array => h.slice((px - 1) * px, px * px);

/* -------------------------------------------------------------------------------------------------------------------------------- */
/* Height files                                                                                                                       */
/* -------------------------------------------------------------------------------------------------------------------------------- */

/** Heights to 16-bit steps: `min` becomes 0 and `max` becomes 65535 (one range for all tiles, so they match). */
export function heightsToU16(h: Float32Array, min: number, max: number): Uint16Array {
  const k = 65535 / (max > min ? max - min : 1);
  const out = new Uint16Array(h.length);
  for (let i = 0; i < h.length; i++) out[i] = Math.min(65535, Math.max(0, Math.round((h[i] - min) * k)));
  return out;
}

/** RAW 16-bit little-endian, row 0 first (what Unreal and Unity import as .r16 / .raw). */
export function encodeR16(v: Uint16Array): Uint8Array {
  const out = new Uint8Array(v.length * 2);
  for (let i = 0; i < v.length; i++) {
    out[i * 2] = v[i] & 255;
    out[i * 2 + 1] = v[i] >> 8;
  }
  return out;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array, start = 0, end = bytes.length, seed = 0): number {
  let c = ~seed >>> 0;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

async function zlibDeflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export type PngKind = 'gray16' | 'rgb8' | 'rgba8';
const PNG_FORMAT: Record<PngKind, { type: number; depth: number; bpp: number }> = {
  gray16: { type: 0, depth: 16, bpp: 2 },
  rgb8: { type: 2, depth: 8, bpp: 3 },
  rgba8: { type: 6, depth: 8, bpp: 4 },
};

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
  return out;
}

/** A PNG from raw sample bytes (16-bit samples big-endian, rows top to bottom). Rows use the Sub filter, which suits smooth heights. */
export async function encodePng(samples: Uint8Array, width: number, height: number, kind: PngKind): Promise<Uint8Array> {
  const f = PNG_FORMAT[kind];
  const stride = width * f.bpp;
  if (samples.length !== stride * height) throw new Error('encodePng: the data does not match the size.');
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const src = y * stride;
    const dst = y * (stride + 1);
    raw[dst] = 1;
    for (let i = 0; i < stride; i++) raw[dst + 1 + i] = (samples[src + i] - (i >= f.bpp ? samples[src + i - f.bpp] : 0)) & 255;
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = f.depth;
  ihdr[9] = f.type;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', ihdr), pngChunk('IDAT', await zlibDeflate(raw)), pngChunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** 16-bit grayscale PNG of a height picture. */
export function encodePng16(v: Uint16Array, size: number): Promise<Uint8Array> {
  const bytes = new Uint8Array(v.length * 2);
  for (let i = 0; i < v.length; i++) {
    bytes[i * 2] = v[i] >> 8;
    bytes[i * 2 + 1] = v[i] & 255;
  }
  return encodePng(bytes, size, size, 'gray16');
}

/** RGB8 PNG from straight RGBA bytes (alpha dropped). */
export function encodePngRgb(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): Promise<Uint8Array> {
  const out = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; i < width * height; i++, j += 3) {
    out[j] = rgba[i * 4];
    out[j + 1] = rgba[i * 4 + 1];
    out[j + 2] = rgba[i * 4 + 2];
  }
  return encodePng(out, width, height, 'rgb8');
}

/** RGBA8 PNG (a splat map keeps its fourth layer in the alpha channel). */
export const encodePngRgba = (rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): Promise<Uint8Array> => encodePng(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.length), width, height, 'rgba8');

/** The part of a picture (straight RGBA8) that is tile (i, j) of n x n, as a new RGBA array. */
export function cropTile(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, i: number, j: number, n: number): { data: Uint8Array; width: number; height: number } {
  const x0 = Math.round((i * width) / n);
  const x1 = Math.round(((i + 1) * width) / n);
  const y0 = Math.round((j * height) / n);
  const y1 = Math.round(((j + 1) * height) / n);
  const w = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) data.set(rgba.subarray(((y0 + y) * width + x0) * 4, ((y0 + y) * width + x0 + w) * 4), y * w * 4);
  return { data, width: w, height: h };
}

/** 32-bit float OpenEXR, one channel (Y), no compression: every height in metres. Row 0 is the top. */
export function encodeExr(v: Float32Array, size: number): Uint8Array {
  const enc = new TextEncoder();
  const header: number[] = [];
  const bytes = (b: Uint8Array | number[]) => void header.push(...b);
  const int = (n: number) => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, n, true);
    return b;
  };
  const float = (n: number) => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setFloat32(0, n, true);
    return b;
  };
  const attr = (name: string, type: string, value: Uint8Array | number[]) => {
    bytes(enc.encode(`${name}\0${type}\0`));
    bytes(int(value.length));
    bytes(value);
  };
  const box = [...int(0), ...int(0), ...int(size - 1), ...int(size - 1)];
  attr('channels', 'chlist', [...enc.encode('Y\0'), ...int(2), 0, 0, 0, 0, ...int(1), ...int(1), 0]);
  attr('compression', 'compression', [0]);
  attr('dataWindow', 'box2i', box);
  attr('displayWindow', 'box2i', box);
  attr('lineOrder', 'lineOrder', [0]);
  attr('pixelAspectRatio', 'float', float(1));
  attr('screenWindowCenter', 'v2f', [...float(0), ...float(0)]);
  attr('screenWindowWidth', 'float', float(1));
  header.push(0);
  const lineBytes = size * 4;
  const tableAt = 8 + header.length;
  const dataAt = tableAt + size * 8;
  const out = new Uint8Array(dataAt + size * (8 + lineBytes));
  out.set([0x76, 0x2f, 0x31, 0x01, 2, 0, 0, 0], 0);
  out.set(header, 8);
  const dv = new DataView(out.buffer);
  for (let y = 0; y < size; y++) {
    const at = dataAt + y * (8 + lineBytes);
    dv.setBigUint64(tableAt + y * 8, BigInt(at), true);
    dv.setInt32(at, y, true);
    dv.setInt32(at + 4, lineBytes, true);
    for (let x = 0; x < size; x++) dv.setFloat32(at + 8 + x * 4, v[y * size + x], true);
  }
  return out;
}

/* -------------------------------------------------------------------------------------------------------------------------------- */
/* Models                                                                                                                             */
/* -------------------------------------------------------------------------------------------------------------------------------- */

export interface HeightMesh {
  /** Vertices per side. */
  n: number;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

export interface MeshOptions {
  /** Width of this tile in metres. */
  tileWidth: number;
  /** Metres from the lowest to the highest point of the whole land. */
  heightMetres: number;
  /** Where the tile sits: column and row (0 = west / north) of `tiles` x `tiles`. */
  col: number;
  row: number;
  tiles: number;
  /** Multiply every position (Unreal works in centimetres). */
  scale?: number;
  /** 'z' = Z is up (Unreal), default 'y' = Y is up (glTF, Blender import, Unity, Godot). */
  up?: 'y' | 'z';
}

/** A mesh of a height grid (heights 0..1 of the land's range, `px` x `px`), taking every `stride`-th point. Triangles face up. */
export function heightMesh(h: Float32Array, px: number, stride: number, o: MeshOptions): HeightMesh {
  const side = Math.floor((px - 1) / stride);
  const n = side + 1;
  const sc = o.scale ?? 1;
  const positions = new Float32Array(n * n * 3);
  const normals = new Float32Array(n * n * 3);
  const uvs = new Float32Array(n * n * 2);
  const ox = (o.col - (o.tiles - 1) / 2) * o.tileWidth;
  const oz = (o.row - (o.tiles - 1) / 2) * o.tileWidth;
  const step = o.tileWidth / side; // metres between vertices
  const hm = (x: number, y: number) => h[Math.min(px - 1, Math.max(0, y)) * px + Math.min(px - 1, Math.max(0, x))] * o.heightMetres;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const v = j * n + i;
      const gx = i * stride;
      const gy = j * stride;
      const x = ox + (i / side - 0.5) * o.tileWidth;
      const z = oz + (j / side - 0.5) * o.tileWidth;
      const y = hm(gx, gy);
      // slope from the neighbours one vertex away (one-sided at the border)
      const dx = (hm(gx + stride, gy) - hm(gx - stride, gy)) / (step * (i === 0 || i === side ? 1 : 2));
      const dz = (hm(gx, gy + stride) - hm(gx, gy - stride)) / (step * (j === 0 || j === side ? 1 : 2));
      const len = Math.hypot(dx, 1, dz);
      const [nx, ny, nz] = [-dx / len, 1 / len, -dz / len];
      if (o.up === 'z') {
        positions.set([x * sc, -z * sc, y * sc], v * 3);
        normals.set([nx, -nz, ny], v * 3);
      } else {
        positions.set([x * sc, y * sc, z * sc], v * 3);
        normals.set([nx, ny, nz], v * 3);
      }
      uvs[v * 2] = i / side;
      uvs[v * 2 + 1] = j / side; // v runs down the picture (glTF); the OBJ writer flips it
    }
  }
  const indices = new Uint32Array(side * side * 6);
  let k = 0;
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const a = j * n + i;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      indices.set([a, c, b, b, c, d], k);
      k += 6;
    }
  }
  return { n, positions, normals, uvs, indices };
}

const num = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(5).replace(/\.?0+$/, ''));

/** Wavefront OBJ text of a mesh (as a Blob, because a big one is many megabytes). `mtl`: name of a material file to use. */
export function encodeObj(m: HeightMesh, name: string, mtl?: { file: string; material: string }): Blob {
  const parts: string[] = [`# ${name}: made by Export Terrain\n`];
  if (mtl) parts.push(`mtllib ${mtl.file}\nusemtl ${mtl.material}\n`);
  parts.push(`o ${name}\n`);
  const chunk = 20000;
  const nv = m.n * m.n;
  for (let s = 0; s < nv; s += chunk) {
    let t = '';
    for (let v = s; v < Math.min(nv, s + chunk); v++) t += `v ${num(m.positions[v * 3])} ${num(m.positions[v * 3 + 1])} ${num(m.positions[v * 3 + 2])}\n`;
    parts.push(t);
  }
  for (let s = 0; s < nv; s += chunk) {
    let t = '';
    for (let v = s; v < Math.min(nv, s + chunk); v++) t += `vt ${num(m.uvs[v * 2])} ${num(1 - m.uvs[v * 2 + 1])}\n`;
    parts.push(t);
  }
  for (let s = 0; s < nv; s += chunk) {
    let t = '';
    for (let v = s; v < Math.min(nv, s + chunk); v++) t += `vn ${num(m.normals[v * 3])} ${num(m.normals[v * 3 + 1])} ${num(m.normals[v * 3 + 2])}\n`;
    parts.push(t);
  }
  for (let s = 0; s < m.indices.length; s += chunk * 3) {
    let t = '';
    for (let f = s; f < Math.min(m.indices.length, s + chunk * 3); f += 3) {
      const [a, b, c] = [m.indices[f] + 1, m.indices[f + 1] + 1, m.indices[f + 2] + 1];
      t += `f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}\n`;
    }
    parts.push(t);
  }
  return new Blob(parts, { type: 'text/plain' });
}

export const encodeMtl = (material: string, texture?: string): string =>
  `newmtl ${material}\nKa 1 1 1\nKd ${texture ? '1 1 1' : '0.5 0.5 0.45'}\nKs 0 0 0\nd 1\n${texture ? `map_Kd ${texture}\n` : ''}`;

/** Binary glTF of a mesh, with the colour picture (PNG bytes) embedded when given. */
export function encodeGlb(m: HeightMesh, name: string, colorPng?: Uint8Array | null): Uint8Array {
  const pad4 = (n: number) => (n + 3) & ~3;
  const pos = new Uint8Array(m.positions.buffer, m.positions.byteOffset, m.positions.byteLength);
  const nor = new Uint8Array(m.normals.buffer, m.normals.byteOffset, m.normals.byteLength);
  const uv = new Uint8Array(m.uvs.buffer, m.uvs.byteOffset, m.uvs.byteLength);
  const idx = new Uint8Array(m.indices.buffer, m.indices.byteOffset, m.indices.byteLength);
  const views: { bytes: Uint8Array; target?: number }[] = [
    { bytes: pos, target: 34962 },
    { bytes: nor, target: 34962 },
    { bytes: uv, target: 34962 },
    { bytes: idx, target: 34963 },
  ];
  if (colorPng) views.push({ bytes: colorPng });
  let total = 0;
  const offsets = views.map((v) => {
    const at = total;
    total += pad4(v.bytes.length);
    return at;
  });
  const bin = new Uint8Array(total);
  views.forEach((v, i) => bin.set(v.bytes, offsets[i]));
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < m.positions.length; v += 3) {
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a], m.positions[v + a]);
      max[a] = Math.max(max[a], m.positions[v + a]);
    }
  }
  const count = m.positions.length / 3;
  const json = {
    asset: { version: '2.0', generator: 'Export Terrain' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name }],
    meshes: [{ name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [
      {
        name: 'ground',
        pbrMetallicRoughness: colorPng ? { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 } : { baseColorFactor: [0.5, 0.5, 0.45, 1], metallicFactor: 0, roughnessFactor: 1 },
      },
    ],
    ...(colorPng ? { textures: [{ source: 0, sampler: 0 }], images: [{ bufferView: 4, mimeType: 'image/png' }], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }] } : {}),
    accessors: [
      { bufferView: 0, componentType: 5126, count, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5126, count, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count, type: 'VEC2' },
      { bufferView: 3, componentType: 5125, count: m.indices.length, type: 'SCALAR' },
    ],
    bufferViews: views.map((v, i) => ({ buffer: 0, byteOffset: offsets[i], byteLength: v.bytes.length, ...(v.target ? { target: v.target } : {}) })),
    buffers: [{ byteLength: total }],
  };
  return writeGlb(json, bin);
}

/* -------------------------------------------------------------------------------------------------------------------------------- */
/* Zip and readme                                                                                                                     */
/* -------------------------------------------------------------------------------------------------------------------------------- */

export interface ExportFile {
  name: string;
  data: Uint8Array | Blob;
}

const u32 = (n: number) => new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]);
const u16 = (n: number) => new Uint8Array([n & 255, (n >>> 8) & 255]);

/** A .zip with every file stored without compression (the pictures are already compressed). Throws a plain Error when it would pass 4 GB. */
export async function zipFiles(files: ExportFile[]): Promise<Blob> {
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const date = new Date();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const dosDate = (Math.max(0, date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  for (const f of files) {
    const bytes = f.data instanceof Blob ? new Uint8Array(await f.data.arrayBuffer()) : f.data;
    const name = enc.encode(f.name);
    const crc = crc32(bytes);
    const local = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(dosTime), ...u16(dosDate), ...u32(crc), ...u32(bytes.length), ...u32(bytes.length), ...u16(name.length), ...u16(0), ...name]);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(dosTime), ...u16(dosDate), ...u32(crc), ...u32(bytes.length), ...u32(bytes.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...name]));
    parts.push(local as BlobPart, bytes as BlobPart);
    offset += local.length + bytes.length;
    if (offset > 0xfffffff0) throw new Error('The files are too big for one .zip (4 GB). Choose fewer Tiles or a smaller Size.');
  }
  const size = central.reduce((n, c) => n + c.length, 0);
  parts.push(...(central as BlobPart[]));
  parts.push(new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(size), ...u32(offset), ...u16(0)]) as BlobPart);
  return new Blob(parts, { type: 'application/zip' });
}

export interface ReadmeInfo {
  settings: ExportSettings;
  plan: ExportPlan;
  /** Terrain units of the lowest and the highest point. */
  min: number;
  max: number;
  fileNames: string[];
  notes: string[];
}

const nice = (x: number) => (Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 1 ? x.toFixed(1) : x.toFixed(3));

/** The readme.txt that goes in the zip: what is in it and the numbers to type into the other program. Plain words. */
export function buildReadme(r: ReadmeInfo): string {
  const { settings: s, plan: p } = r;
  const w = s.widthMetres;
  const hm = s.heightMetres;
  const L: string[] = ['TERRAIN EXPORT', '', 'Files:', ...r.fileNames.map((f) => `  ${f}`), ''];
  if (p.tileCount > 1) L.push(`The land is cut into ${p.tiles} x ${p.tiles} tiles. Names end in _x (column from the left) and _y (row from the top). Touching tiles share the same row of points, so they join without a seam.`, '');
  if (s.heightFile !== 'none') {
    L.push(
      'Heights:',
      `  Every height file is ${p.px} x ${p.px} points.`,
      `  The lowest point of the land is black (0) and the highest is white (${s.heightFile === 'exr' ? 'its height in metres' : '65535'}), the same for every tile.`,
      `  In the terrain's own numbers the land goes from ${nice(r.min)} (lowest) to ${nice(r.max)} (highest).`,
      `  Real height: ${hm} m from the lowest to the highest point. Real width: ${w} m${p.tileCount > 1 ? ` in all, ${nice(w / p.tiles)} m per tile` : ''}.`,
      ''
    );
    const tw = w / p.tiles;
    if (s.target === 'unreal') {
      L.push(
        'In Unreal (Landscape > Import from File, Heightmap file, .r16 or .png):',
        `  Scale X and Y: ${nice((tw * 100) / (p.px - 1))}   (centimetres between two points)`,
        `  Scale Z: ${nice((hm * 100) / 512)}   (at Scale Z 100 the full height map spans 512 m; this makes the highest point ${hm} m above the lowest)`,
        '  The size is one that Unreal accepts as it is.',
        ''
      );
    } else if (s.target === 'unity') {
      L.push('In Unity (Terrain Settings > Import Raw, Depth 16 bit, Byte Order Windows):', `  Resolution ${p.px}, Terrain Width ${nice(tw)}, Terrain Length ${nice(tw)}, Terrain Height ${hm}.`, '  Use the .r16 file; Unity reads it as a .raw file.', '');
    } else if (s.target === 'blender') {
      L.push('In Blender: use the .png as a Displace texture (set its Color Space to Non-Color) on a plane, with Strength ' + hm + ' and Midlevel 0, or import the .glb / .obj model.', '');
    } else if (s.target === 'godot') {
      L.push('In Godot: use the picture in a height-map terrain add-on, or import the .glb model. Height scale: ' + hm + '. Width: ' + nice(tw) + ' m.', '');
    } else {
      L.push('In another program, set the height scale to ' + hm + ' m and the width to ' + nice(tw) + ' m' + (p.tileCount > 1 ? ' per tile' : '') + '.', '');
    }
  }
  if (s.model !== 'none') {
    L.push(
      '3D model:',
      `  ${p.modelVerts} x ${p.modelVerts} points per tile, ${p.triangles.toLocaleString('en-US')} triangles in all. Units are ${s.target === 'unreal' ? 'centimetres, Z up' : 'metres, Y up'}.`,
      `  The land is ${w} m wide and ${hm} m tall from its lowest point (at 0).`,
      ''
    );
  }
  for (const n of r.notes) L.push(n);
  return L.join('\n').trimEnd() + '\n';
}
