import type { ParsedModel } from './gen-model';
import type { ModelPart, ModelValue, NodeGpu } from '../types';

/**
 * Helpers of 3D Array for real 3D models: fitting a model into one "copy slot", the copy budget, and the GPU buffers of a mesh.
 *
 * BUFFERS. A static mesh is the same object frame after frame, an animated one (a posed character) is a NEW object every frame.
 * The first time a mesh object is seen it is uploaded into pooled per-render scratch buffers (nothing to free, nothing to leak);
 * when the SAME object turns up again it is promoted into a small LRU of long-lived buffers (created with gpu.createBuffer and
 * destroyed on eviction or when the device is replaced). So a still model uploads once and an animated one never fills the cache.
 */

/** Triangles drawn in total (triangles of the model x copies) before the copy count is lowered. */
export const MODEL_TRIANGLE_BUDGET = 20_000_000;

export interface CopyBudget {
  copies: number;
  /** Plain-words reason when `copies` is lower than asked for, else ''. */
  note: string;
}

/** How many copies of a model with `triangles` triangles can be drawn when `requested` are asked for. Pure. */
export function modelCopyBudget(triangles: number, requested: number): CopyBudget {
  if (triangles <= 0 || triangles * requested <= MODEL_TRIANGLE_BUDGET) return { copies: requested, note: '' };
  const copies = Math.max(1, Math.floor(MODEL_TRIANGLE_BUDGET / triangles));
  return {
    copies,
    note: `heavy model (${triangles.toLocaleString('en-US')} triangles): only ${copies.toLocaleString('en-US')} of ${requested.toLocaleString('en-US')} copies are drawn. Use a lighter model or fewer copies`,
  };
}

export const modelTriangles = (m: ModelValue): number => m.parts.reduce((n, p) => n + p.mesh.triangleCount, 0);

const apply = (m: readonly number[], x: number, y: number, z: number): [number, number, number] => [
  m[0] * x + m[4] * y + m[8] * z + m[12],
  m[1] * x + m[5] * y + m[9] * z + m[13],
  m[2] * x + m[6] * y + m[10] * z + m[14],
];

/** Inverse transpose of the upper 3x3 of a column-major 4x4, as three column vec4s (12 numbers). Identity when singular. */
function normalMatrix(m: readonly number[]): number[] {
  const [a, b, c, d, e, f, g, h, i] = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]]; // rows of M3
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-18) return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  const k = 1 / det;
  // inverse = adj/det; its transpose has columns = rows of the inverse
  const inv = [A * k, (c * h - b * i) * k, (b * f - c * e) * k, B * k, (a * i - c * g) * k, (c * d - a * f) * k, C * k, (b * g - a * h) * k, (a * e - b * d) * k];
  // inv is row-major; transpose columns = rows of inv
  return [inv[0], inv[1], inv[2], 0, inv[3], inv[4], inv[5], 0, inv[6], inv[7], inv[8], 0];
}

export interface PartFit {
  /** Column-major 4x4: model space -> the copy's own space (centred, longest side = card width). */
  matrix: number[];
  /** Normal matrix, three column vec4s. */
  normal: number[];
}

/** Scene-space bounds of all parts and the fit that makes the whole model one card wide (centred on its bounds). */
export function fitModel(parts: readonly ModelPart[], cardWidth: number): { fits: PartFit[]; size: [number, number, number] } {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    if (p.mesh.triangleCount === 0) continue;
    const { min, max } = p.mesh.bounds;
    for (let k = 0; k < 8; k++) {
      const v = apply(p.matrix, k & 1 ? max[0] : min[0], k & 2 ? max[1] : min[1], k & 4 ? max[2] : min[2]);
      for (let j = 0; j < 3; j++) {
        if (v[j] < lo[j]) lo[j] = v[j];
        if (v[j] > hi[j]) hi[j] = v[j];
      }
    }
  }
  if (!Number.isFinite(lo[0])) return { fits: parts.map(() => ({ matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], normal: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] })), size: [0, 0, 0] };
  const size: [number, number, number] = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
  const longest = Math.max(size[0], size[1], size[2]);
  const s = longest > 1e-9 ? cardWidth / longest : 1;
  const c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const fits = parts.map((p) => {
    const m = p.matrix.slice();
    for (let j = 0; j < 12; j++) m[j] *= s;
    for (let j = 0; j < 3; j++) m[12 + j] = (m[12 + j] - c[j]) * s;
    return { matrix: m, normal: normalMatrix(p.matrix) };
  });
  return { fits, size };
}

/* ------------------------------------------------------------------ GPU buffers */

export interface MeshBuffers {
  vertex: GPUBuffer;
  index: GPUBuffer;
}
interface Cached extends MeshBuffers {
  device: GPUDevice;
  gpu: NodeGpu;
  bytes: number;
}
const cache = new Map<ParsedModel, Cached>();
const seen = new WeakSet<ParsedModel>();
const MAX_CACHED = 6;
const MAX_CACHED_BYTES = 256 * 1024 * 1024;
/** Meshes that may not be evicted because the frame being built already uses their buffers. */
let inFrame = new Set<ParsedModel>();
let stage = new Float32Array(0);

const VERTEX_BYTES = 36;

/** Interleaved vertices (position, normal, uv, rgba8) into `stage`. */
function pack(m: ParsedModel): Float32Array {
  const n = m.vertexCount * 9;
  if (stage.length < n) stage = new Float32Array(Math.max(n, stage.length * 2));
  const f = stage;
  const u = new Uint32Array(f.buffer);
  for (let i = 0; i < m.vertexCount; i++) {
    const o = i * 9;
    f[o] = m.positions[i * 3];
    f[o + 1] = m.positions[i * 3 + 1];
    f[o + 2] = m.positions[i * 3 + 2];
    f[o + 3] = m.normals[i * 3];
    f[o + 4] = m.normals[i * 3 + 1];
    f[o + 5] = m.normals[i * 3 + 2];
    f[o + 6] = m.uvs[i * 2];
    f[o + 7] = m.uvs[i * 2 + 1];
    u[o + 8] = (m.colors[i * 4] | (m.colors[i * 4 + 1] << 8) | (m.colors[i * 4 + 2] << 16) | (m.colors[i * 4 + 3] << 24)) >>> 0;
  }
  return f;
}

function destroy(c: Cached): void {
  c.gpu.destroyBuffer(c.vertex);
  c.gpu.destroyBuffer(c.index);
}

/** Start a frame: meshes used from now on cannot be evicted until the next `beginFrame`. */
export function beginMeshFrame(): void {
  inFrame = new Set();
}

/**
 * Buffers for one mesh. `temp` collects the scratch buffers the caller must `gpu.releaseScratch` after submitting.
 * Cached buffers are never released by the caller.
 */
export function meshBuffers(gpu: NodeGpu, mesh: ParsedModel, temp: GPUBuffer[], allowCache: boolean): MeshBuffers {
  const device = gpu.device;
  inFrame.add(mesh);
  let hit = cache.get(mesh);
  if (hit && hit.device !== device) {
    destroy(hit);
    cache.delete(mesh);
    hit = undefined;
  }
  if (hit) {
    cache.delete(mesh);
    cache.set(mesh, hit);
    return hit;
  }
  const vBytes = mesh.vertexCount * VERTEX_BYTES;
  const iBytes = mesh.indices.length * 4;
  if (vBytes > device.limits.maxBufferSize || iBytes > device.limits.maxBufferSize) {
    throw new Error(`3D Array: this model needs ${Math.round(Math.max(vBytes, iBytes) / 1048576)} MB in one GPU buffer, more than this graphics card allows. Use a lighter model.`);
  }
  const data = pack(mesh);
  if (allowCache && seen.has(mesh)) {
    // Seen before: it is a still model. Keep it on the GPU.
    const vertex = gpu.createBuffer({ label: 'array-3d vertices', size: vBytes, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }, 'vertex-buffer');
    device.queue.writeBuffer(vertex, 0, data.buffer, 0, vBytes);
    const index = gpu.createBuffer({ label: 'array-3d indices', size: Math.max(16, iBytes), usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST }, 'index-buffer');
    device.queue.writeBuffer(index, 0, mesh.indices.buffer as ArrayBuffer, mesh.indices.byteOffset, iBytes);
    const c: Cached = { vertex, index, device, gpu, bytes: vBytes + iBytes };
    cache.set(mesh, c);
    let total = 0;
    for (const v of cache.values()) total += v.bytes;
    for (const [k, v] of cache) {
      if (cache.size <= MAX_CACHED && total <= MAX_CACHED_BYTES) break;
      if (inFrame.has(k)) continue;
      cache.delete(k);
      total -= v.bytes;
      destroy(v);
    }
    return c;
  }
  seen.add(mesh);
  const vertex = gpu.scratch(vBytes, GPUBufferUsage.VERTEX, 'array-3d vertices');
  device.queue.writeBuffer(vertex, 0, data.buffer, 0, vBytes);
  const index = gpu.scratch(Math.max(16, iBytes), GPUBufferUsage.INDEX, 'array-3d indices');
  device.queue.writeBuffer(index, 0, mesh.indices.buffer as ArrayBuffer, mesh.indices.byteOffset, iBytes);
  temp.push(vertex, index);
  return { vertex, index };
}

/** Number of meshes kept on the GPU (tests). */
export const cachedMeshCount = (): number => cache.size;
