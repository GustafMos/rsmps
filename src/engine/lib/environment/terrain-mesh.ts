/**
 * Land as numbers and as a mesh: the bridge between a terrain texture (the GPU) and everything that stands on or looks at the land
 * (Terrain to Mesh, Scatter on Terrain, Terrain 3D's 3D Models input).
 *
 * The land is placed EXACTLY as Terrain 3D places it (lib/terrain-render.ts): a square `width` wide centred at (cx, cz); height 0 sits at
 * y = baseY (-1.5 + Move Y), height 1 is `height` higher; row 0 of the texture is the far edge (+z), column 0 the left edge (-x).
 * Heights are read back from the texture once per render (`readTerrainGrid`) with the GPU's own bilinear sampling at the grid points,
 * and between grid points they are interpolated bilinearly again, so a height asked for here is the height Terrain 3D draws (to within
 * a texel on a steep cliff).
 */
import type { NodeGpu, TerrainValue } from '../../types';
import type { ModelMaterial, ParsedModel } from '../gen-model';
import { inputReadKey, ReadMemo, type ReadKeyCtx } from '../read-memo';
import { TERRAIN_BASE_Y, TERRAIN_H_MAX, TERRAIN_H_MIN, TERRAIN_LOOKS } from '../terrain-render';

/** Where the land stands in the scene (the Place settings of Terrain 3D). */
export interface Land {
  width: number;
  /** Distance from height 0 to height 1. */
  height: number;
  cx: number;
  cz: number;
  /** y of height 0. */
  baseY: number;
}

/** The Land of Terrain 3D's Width / Height / Move X / Move Y / Move Z settings. */
export const landOf = (p: { width: number; height: number; moveX: number; moveY: number; moveZ: number }): Land => ({
  width: Math.max(0.01, p.width),
  height: Math.max(0.001, p.height),
  cx: p.moveX,
  cz: p.moveZ,
  baseY: TERRAIN_BASE_Y + p.moveY,
});

/** Heights on a square grid, `size` x `size` points from edge to edge (point 0 is the far / left edge, the last point the near / right edge). */
export interface HeightGrid {
  size: number;
  /** Raw terrain heights (0..1 at normal settings), row 0 = far edge. Not yet scaled by the land's height. */
  h: Float32Array;
  /** Identifies the content, so what was built from it can be kept. */
  key: string;
}

/** A grid from numbers (tests and tools). */
export function gridFrom(size: number, h: Float32Array | number[]): HeightGrid {
  const arr = Float32Array.from(h);
  return { size, h: arr, key: `${size}:${hashBytes(new Uint8Array(arr.buffer))}` };
}

function hashBytes(b: Uint8Array): string {
  let x = 0x811c9dc5;
  let y = 0x01000193;
  for (let i = 0; i < b.length; i++) {
    x = Math.imul(x ^ b[i], 16777619);
    y = Math.imul(y + b[i], 2246822519) ^ (y >>> 13);
  }
  return `${(x >>> 0).toString(36)}${(y >>> 0).toString(36)}`;
}

const HEIGHT_PACK_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let ij = floor(uv * u.n);
  let s = textureSampleLevel(src, smp, clamp(ij / (u.n - 1.0), vec2f(0.0), vec2f(1.0)), 0.0);
  let h = s.r + s.g;
  let v = round(clamp((h + 0.5) / 2.5, 0.0, 1.0) * 65535.0);
  let hi = floor(v / 256.0);
  return vec4f(hi / 255.0, (v - hi * 256.0) / 255.0, 0.0, 1.0);
}`;

/**
 * Reads a terrain back to the CPU as a `size` x `size` grid (points from edge to edge). The heights are packed into two bytes of an
 * 8-bit picture on the GPU, so this works with the ordinary readback. Cost: one small pass and a copy (~1 MB at 512).
 * Not cached by texture: textures are recycled, so the same texture can hold another terrain next frame. Cache by `grid.key` instead.
 */
export async function readTerrainGrid(gpu: Pick<NodeGpu, 'pass' | 'read' | 'recycle'>, t: Pick<TerrainValue, 'texture' | 'size'>, size: number): Promise<HeightGrid> {
  const n = Math.max(2, Math.round(size));
  const img = gpu.pass({ label: 'terrain-grid', size: { width: n, height: n, unit: 1 }, textures: { src: { texture: t.texture } }, uniforms: { n }, wgsl: HEIGHT_PACK_WGSL });
  const px = await gpu.read(img, false);
  gpu.recycle(img);
  const h = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) h[i] = ((px[i * 4] * 256 + px[i * 4 + 1]) / 65535) * 2.5 - 0.5;
  return { size: n, h, key: `${n}:${hashBytes(px as unknown as Uint8Array)}` };
}

/** What a node's render ctx must offer for `readTerrainGridCached` (the real ctx does). */
export interface TerrainGridCtx extends ReadKeyCtx {
  readonly gpu: Pick<NodeGpu, 'pass' | 'read' | 'recycle'>;
}

/** A few grids are kept (one per node and setting); each is about 1 MB at 512. */
const gridCache = new ReadMemo<HeightGrid>(6, 32 << 20, (g) => g.h.byteLength);

/** Forget every kept grid (tests). */
export const clearTerrainGridCache = (): void => gridCache.clear();

/**
 * `readTerrainGrid`, but a still terrain is read once, not every frame (the read stops the frame until the graphics card is idle).
 * Kept by what the terrain is made of (see lib/read-memo.ts), so land that moves is still read every frame, exactly as before.
 */
export function readTerrainGridCached(ctx: TerrainGridCtx, t: Pick<TerrainValue, 'texture' | 'size' | 'region'>, size: number): Promise<HeightGrid> {
  const n = Math.max(2, Math.round(size));
  const r = t.region;
  return gridCache.get(inputReadKey(ctx, 'terrain', t.size, r ? `${r.x},${r.y},${r.extent}` : '', n), () => readTerrainGrid(ctx.gpu, t, n));
}

/** Texture coordinates (0..1, v = 0 at the far edge) of a point on the ground plane. */
export const landUV = (land: Land, x: number, z: number): [number, number] => [(x - land.cx) / land.width + 0.5, 0.5 - (z - land.cz) / land.width];

/** The raw terrain height at texture coordinates (u, v), bilinear, clamped to the range Terrain 3D reads. */
export function gridHeight(grid: HeightGrid, u: number, v: number): number {
  const n = grid.size;
  const fx = Math.min(1, Math.max(0, u)) * (n - 1);
  const fy = Math.min(1, Math.max(0, v)) * (n - 1);
  const x0 = Math.min(n - 2, Math.floor(fx));
  const y0 = Math.min(n - 2, Math.floor(fy));
  const tx = fx - x0;
  const ty = fy - y0;
  const h = grid.h;
  const a = h[y0 * n + x0];
  const b = h[y0 * n + x0 + 1];
  const c = h[(y0 + 1) * n + x0];
  const d = h[(y0 + 1) * n + x0 + 1];
  const r = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  return Math.min(TERRAIN_H_MAX, Math.max(TERRAIN_H_MIN, r));
}

/** The height of the ground (scene y) at (x, z): what Terrain 3D draws there. */
export function landHeight(grid: HeightGrid, land: Land, x: number, z: number): number {
  const [u, v] = landUV(land, x, z);
  return land.baseY + gridHeight(grid, u, v) * land.height;
}

/** The unit surface normal of the ground at (x, z). */
export function landNormal(grid: HeightGrid, land: Land, x: number, z: number): [number, number, number] {
  const e = (land.width / Math.max(2, grid.size - 1)) * 1.0;
  const hx = landHeight(grid, land, x + e, z) - landHeight(grid, land, x - e, z);
  const hz = landHeight(grid, land, x, z + e) - landHeight(grid, land, x, z - e);
  const l = Math.hypot(hx, 2 * e, hz);
  return [-hx / l, (2 * e) / l, -hz / l];
}

/** Is (x, z) over the land tile? */
export const onLand = (land: Land, x: number, z: number): boolean => Math.abs(x - land.cx) <= land.width / 2 && Math.abs(z - land.cz) <= land.width / 2;

/* ------------------------------------------------------------------------------------------------------------------------------ */

export interface TerrainMeshOptions {
  /** Squares per side (vertices per side = detail + 1). */
  detail: number;
  /** A key of TERRAIN_LOOKS (the automatic colours), or 'plain': white, so only the Material colours the land. */
  look: string;
  /** True when a picture is draped over the land: vertex colours stay white so the picture shows as it is. */
  picture: boolean;
  /** The ground never goes below this scene y (a flat sea of this height): used to hide things under water. Omit for the plain land. */
  floor?: number;
  /** Lower the whole surface by this much (a hidden stand-in must not poke through the land). */
  sink?: number;
  /**
   * Land higher than `level` (a terrain height) slopes down to it within `width` (a share of the land) of the four edges, so the open
   * sheet does not end in mid air above a sea (where its dark underside shows like a floating slab).
   */
  edge?: { width: number; level: number };
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
void toLinear;

/** The automatic colour of the land (sRGB 0..1): low ground to mid ground by height, rock where steep, snow high up. */
export function landColor(look: string, h: number, upY: number, noise = 0): [number, number, number] {
  const L = TERRAIN_LOOKS[look] ?? TERRAIN_LOOKS.natural;
  if (L.flat) return [L.mid[0], L.mid[1], L.mid[2]];
  const hN = Math.min(1, Math.max(0, h));
  const mixC = (a: readonly number[], b: readonly number[], t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  let s = mixC(L.low, L.mid, smooth(0.05, 0.5, hN + noise * 0.2));
  const steep = smooth(0.24, 0.44, 1 - upY);
  s = mixC(s, L.rock, steep);
  const sn = smooth(L.snowLine, L.snowLine + 0.14, hN + noise * 0.12) * (1 - steep * 0.75) * L.snowAmt;
  return mixC(s, L.high, sn);
}

const MESH_CACHE = new Map<string, ParsedModel>();

/**
 * The land as a real triangle mesh in scene coordinates (matrix = identity): `detail` squares per side, smooth normals, UVs that
 * lay a top-down picture over it (v = 0 at the far edge, like glTF), automatic colours per vertex.
 * Built from `grid` by bilinear sampling at every vertex; kept by (grid, land, options) for the next frame.
 */
export function buildTerrainMesh(grid: HeightGrid, land: Land, o: TerrainMeshOptions): ParsedModel {
  const D = Math.max(1, Math.round(o.detail));
  const key = [grid.key, land.width, land.height, land.cx, land.cz, land.baseY, D, o.look, o.picture, o.floor ?? 'x', o.sink ?? 0, o.edge ? `${o.edge.width},${o.edge.level}` : ''].join('|');
  const hit = MESH_CACHE.get(key);
  if (hit) {
    MESH_CACHE.delete(key);
    MESH_CACHE.set(key, hit);
    return hit;
  }
  const V = D + 1;
  const positions = new Float32Array(V * V * 3);
  const normals = new Float32Array(V * V * 3);
  const uvs = new Float32Array(V * V * 2);
  const colors = new Uint8Array(V * V * 4);
  const sink = o.sink ?? 0;
  const floor = o.floor ?? -Infinity;
  const y = new Float32Array(V * V);
  for (let j = 0; j < V; j++) {
    for (let i = 0; i < V; i++) {
      const u = i / D;
      const v = j / D;
      let high = land.baseY + gridHeight(grid, u, v) * land.height;
      if (o.edge && o.edge.width > 0) {
        const low = land.baseY + o.edge.level * land.height;
        if (high > low) high = low + (high - low) * smooth(0, o.edge.width, Math.min(u, 1 - u, v, 1 - v));
      }
      y[j * V + i] = Math.max(floor, high) - sink;
    }
  }
  const step = land.width / D;
  for (let j = 0; j < V; j++) {
    for (let i = 0; i < V; i++) {
      const k = j * V + i;
      const x = land.cx - land.width / 2 + i * step;
      const z = land.cz + land.width / 2 - j * step;
      positions[k * 3] = x;
      positions[k * 3 + 1] = y[k];
      positions[k * 3 + 2] = z;
      const hx = y[j * V + Math.min(V - 1, i + 1)] - y[j * V + Math.max(0, i - 1)];
      const hz = y[Math.max(0, j - 1) * V + i] - y[Math.min(V - 1, j + 1) * V + i]; // +z is toward row 0
      const dx = (Math.min(V - 1, i + 1) - Math.max(0, i - 1)) * step;
      const dz = (Math.min(V - 1, j + 1) - Math.max(0, j - 1)) * step;
      const nx = -hx / dx;
      const nz = -hz / dz;
      const l = Math.hypot(nx, 1, nz);
      normals[k * 3] = nx / l;
      normals[k * 3 + 1] = 1 / l;
      normals[k * 3 + 2] = nz / l;
      uvs[k * 2] = i / D;
      uvs[k * 2 + 1] = j / D;
      if (o.picture || o.look === 'plain') colors.fill(255, k * 4, k * 4 + 4);
      else {
        const wob = Math.sin(i * 0.9 + j * 0.37) * Math.sin(j * 0.83 - i * 0.29) * 0.5;
        const c = landColor(o.look, gridHeight(grid, i / D, j / D), 1 / l, wob);
        colors[k * 4] = Math.round(c[0] * 255);
        colors[k * 4 + 1] = Math.round(c[1] * 255);
        colors[k * 4 + 2] = Math.round(c[2] * 255);
        colors[k * 4 + 3] = 255;
      }
    }
  }
  const indices = new Uint32Array(D * D * 6);
  let t = 0;
  for (let j = 0; j < D; j++) {
    for (let i = 0; i < D; i++) {
      const a = j * V + i;
      const b = a + 1;
      const c = a + V;
      const d = c + 1;
      // the engine looks along +z with +x to the right (a left-handed view), so the top face is wound the other way round
      indices[t++] = a; indices[t++] = c; indices[t++] = b;
      indices[t++] = b; indices[t++] = c; indices[t++] = d;
    }
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (let k = 0; k < y.length; k++) {
    lo = Math.min(lo, y[k]);
    hi = Math.max(hi, y[k]);
  }
  const material: ModelMaterial = { baseColor: [1, 1, 1, 1], doubleSided: true, alphaMode: 'opaque', alphaCutoff: 0.5, texture: null };
  const mesh: ParsedModel = {
    positions,
    normals,
    uvs,
    colors,
    indices,
    groups: [{ start: 0, count: indices.length, material: 0 }],
    materials: [material],
    bounds: { min: [land.cx - land.width / 2, lo, land.cz - land.width / 2], max: [land.cx + land.width / 2, hi, land.cz + land.width / 2] },
    vertexCount: V * V,
    triangleCount: D * D * 2,
    hasUVs: true,
    hasColors: !o.picture,
    notes: [],
  };
  MESH_CACHE.set(key, mesh);
  while (MESH_CACHE.size > 4) MESH_CACHE.delete(MESH_CACHE.keys().next().value as string);
  return mesh;
}

/** Identity matrix, column-major (the mesh is already in scene coordinates). */
export const IDENTITY_4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
