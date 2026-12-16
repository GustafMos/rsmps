/**
 * Points on the graphics card (PointsValue.gpu): position, colour and velocity as rgba32float textures, point i = texel i, `width`
 * texels a row. A simulation writes them and Draw Points reads them with no copy back; a node that needs the numbers on the
 * processor calls `pointsOnCpu` first.
 *
 * Layout (the contract with the simulation):
 *   pos = x y z size     col = straight sRGB r g b a     vel = velocity x y z, age in seconds
 * Rows are `ceil(count / width)` high. Texels past `count` are padding and never read.
 *
 * To make output textures for a simulation: `const t = gpuPointsTextures(ctx.gpu, count, withVel)` inside render (pooled, so the
 * engine keeps them alive while the value is cached and recycles them after), write them, and return
 * `{ kind: 'points', count, P: new Float32Array(0), attrs: {}, gpu: t }`.
 */
import { settleGpu } from '../gpu/gpu';
import type { NodeGpu, PointsValue } from '../types';
import { defaultPointSize, type PointsBounds } from './points';

/** Texels per row of the layout (the most, for big clouds). */
export const GPU_POINTS_WIDTH = 2048;

/** Texels per row for `count` points: the count itself when small, else 2048. */
export function gpuPointsWidth(count: number): number {
  return Math.max(1, Math.min(GPU_POINTS_WIDTH, Math.floor(count)));
}

/** Rows the textures need for `count` points. */
export const gpuPointsRows = (count: number, width = gpuPointsWidth(count)): number => Math.max(1, Math.ceil(count / width));

/** Most points the layout can hold on this device. */
export function gpuPointsMax(gpu: NodeGpu): number {
  return GPU_POINTS_WIDTH * gpu.device.limits.maxTextureDimension2D;
}

/**
 * Pooled output textures for `count` points (rgba32float, usable as render target, storage, textureLoad and copy source/target).
 * They belong to the caller's current node render: the engine retains them when they sit inside the returned value.
 */
export function gpuPointsTextures(gpu: NodeGpu, count: number, withVel = true): NonNullable<PointsValue['gpu']> {
  const width = gpuPointsWidth(count);
  const rows = gpuPointsRows(count, width);
  const make = () => gpu.alloc(width, rows, 1, 'rgba32float').texture;
  return { width, pos: make(), col: make(), ...(withVel ? { vel: make() } : {}) };
}

interface Packed {
  width: number;
  rows: number;
  pos: Float32Array;
  col: Float32Array;
  vel: Float32Array | null;
}

/** The CPU arrays of a value as texel data (padded to whole rows). */
export function packPoints(v: PointsValue): Packed {
  const n = v.count;
  const width = gpuPointsWidth(n);
  const rows = gpuPointsRows(n, width);
  const texels = width * rows * 4;
  const pos = new Float32Array(texels);
  const col = new Float32Array(texels);
  const cd = v.attrs.Cd && v.attrs.Cd.size === 4 ? v.attrs.Cd.data : null;
  const sz = v.attrs.size && v.attrs.size.size === 1 ? v.attrs.size.data : null;
  const fallback = sz ? 0 : defaultPointSize(v);
  const vv = v.attrs.v && v.attrs.v.size === 3 ? v.attrs.v.data : null;
  const age = v.attrs.age && v.attrs.age.size === 1 ? v.attrs.age.data : null;
  const vel = vv || age ? new Float32Array(texels) : null;
  const P = v.P;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    pos[o] = P[i * 3];
    pos[o + 1] = P[i * 3 + 1];
    pos[o + 2] = P[i * 3 + 2];
    pos[o + 3] = sz ? sz[i] : fallback;
    if (cd) {
      col[o] = cd[o];
      col[o + 1] = cd[o + 1];
      col[o + 2] = cd[o + 2];
      col[o + 3] = cd[o + 3];
    } else {
      col[o] = col[o + 1] = col[o + 2] = col[o + 3] = 1;
    }
    if (vel) {
      if (vv) {
        vel[o] = vv[i * 3];
        vel[o + 1] = vv[i * 3 + 1];
        vel[o + 2] = vv[i * 3 + 2];
      }
      if (age) vel[o + 3] = age[i];
    }
  }
  return { width, rows, pos, col, vel };
}

/** Write packed texel data into a texture of the layout. */
export function writeTexels(device: GPUDevice, tex: GPUTexture, data: Float32Array, width: number, rows: number): void {
  device.queue.writeTexture({ texture: tex }, data.buffer as ArrayBuffer, { offset: data.byteOffset, bytesPerRow: width * 16 }, [width, rows]);
}

/**
 * CPU points as pooled textures (inside the caller's render scope). Returns a NEW value with `gpu` set and the CPU arrays kept. A value
 * that already has `gpu` is returned as is. Count 0 gives a 1 x 1 texture pair.
 */
export function pointsToGpu(gpu: NodeGpu, v: PointsValue): PointsValue {
  if (v.gpu) return v;
  const pk = packPoints(v);
  const t = gpuPointsTextures(gpu, v.count, !!pk.vel);
  if (v.count > 0) {
    writeTexels(gpu.device, t.pos, pk.pos, pk.width, pk.rows);
    writeTexels(gpu.device, t.col, pk.col, pk.width, pk.rows);
    if (pk.vel && t.vel) writeTexels(gpu.device, t.vel, pk.vel, pk.width, pk.rows);
  }
  return { ...v, gpu: t };
}

const readbacks = new WeakMap<PointsValue, Promise<PointsValue>>();

async function readTexels(gpu: NodeGpu, tex: GPUTexture, count: number, width: number): Promise<Float32Array> {
  const rows = gpuPointsRows(count, width);
  const bytesPerRow = Math.ceil((width * 16) / 256) * 256;
  const buffer = gpu.scratch(bytesPerRow * rows, GPUBufferUsage.MAP_READ, 'points readback');
  try {
    const enc = gpu.device.createCommandEncoder({ label: 'points readback' });
    enc.copyTextureToBuffer({ texture: tex }, { buffer, bytesPerRow, rowsPerImage: rows }, [width, rows]);
    gpu.device.queue.submit([enc.finish()]);
    await settleGpu(gpu.device, buffer.mapAsync(GPUMapMode.READ, 0, bytesPerRow * rows));
    const mapped = new Float32Array(buffer.getMappedRange(0, bytesPerRow * rows));
    const out = new Float32Array(count * 4);
    const rowFloats = bytesPerRow / 4;
    for (let y = 0; y < rows; y++) {
      const n = Math.min(width, count - y * width);
      if (n <= 0) break;
      out.set(mapped.subarray(y * rowFloats, y * rowFloats + n * 4), y * width * 4);
    }
    buffer.unmap();
    return out;
  } finally {
    gpu.releaseScratch(buffer);
  }
}

/**
 * The numbers of GPU points on the processor: P, and the values size, Cd, and (when the value has a `vel` texture) v and age. A value
 * that already has CPU data (or no points) is returned unchanged. The result keeps `gpu` (the same textures, still true to the numbers),
 * so it can still be drawn without another upload. Read once per value however many nodes ask.
 */
export function pointsOnCpu(gpu: NodeGpu, v: PointsValue): Promise<PointsValue> {
  if (!v.gpu || v.count === 0 || v.P.length >= v.count * 3) return Promise.resolve(v);
  let hit = readbacks.get(v);
  if (!hit) {
    hit = (async () => {
      const g = v.gpu!;
      const n = v.count;
      const [pos, col, vel] = await Promise.all([readTexels(gpu, g.pos, n, g.width), readTexels(gpu, g.col, n, g.width), g.vel ? readTexels(gpu, g.vel, n, g.width) : Promise.resolve(null)]);
      const P = new Float32Array(n * 3);
      const size = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        P[i * 3] = pos[i * 4];
        P[i * 3 + 1] = pos[i * 4 + 1];
        P[i * 3 + 2] = pos[i * 4 + 2];
        size[i] = pos[i * 4 + 3];
      }
      const attrs: PointsValue['attrs'] = { ...v.attrs, size: { size: 1, data: size }, Cd: { size: 4, data: col } };
      if (vel) {
        const vv = new Float32Array(n * 3);
        const age = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          vv[i * 3] = vel[i * 4];
          vv[i * 3 + 1] = vel[i * 4 + 1];
          vv[i * 3 + 2] = vel[i * 4 + 2];
          age[i] = vel[i * 4 + 3];
        }
        attrs.v = { size: 3, data: vv };
        attrs.age = { size: 1, data: age };
      }
      return { ...v, P, attrs };
    })();
    readbacks.set(v, hit);
    hit.catch(() => readbacks.delete(v));
  }
  return hit;
}

/* ---------------------------- bounds without a copy back ------------------------------ */

const BOUNDS_WGSL = /* wgsl */ `
@group(0) @binding(0) var pos: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> out: array<f32, 8>;
struct U { count: u32, width: u32, all: u32 }
@group(0) @binding(2) var<uniform> u: U;
var<workgroup> mn: array<vec3f, 256>;
var<workgroup> mx: array<vec3f, 256>;
var<workgroup> sz: array<f32, 256>;
@compute @workgroup_size(256) fn main(@builtin(local_invocation_index) li: u32) {
  var lo = vec3f(1e30); var hi = vec3f(-1e30); var big = 0.0;
  for (var i = li; i < u.count; i += 256u) {
    let t = textureLoad(pos, vec2u(i % u.width, i / u.width), 0);
    let p = t.xyz;
    if ((t.w > 0.0 || u.all == 1u) && all(abs(p) < vec3f(1e30))) { lo = min(lo, p); hi = max(hi, p); if (t.w < 1e30) { big = max(big, t.w); } }
  }
  mn[li] = lo; mx[li] = hi; sz[li] = big;
  workgroupBarrier();
  for (var s = 128u; s > 0u; s = s >> 1u) {
    if (li < s) { mn[li] = min(mn[li], mn[li + s]); mx[li] = max(mx[li], mx[li + s]); sz[li] = max(sz[li], sz[li + s]); }
    workgroupBarrier();
  }
  if (li == 0u) {
    out[0] = mn[0].x; out[1] = mn[0].y; out[2] = mn[0].z;
    out[3] = mx[0].x; out[4] = mx[0].y; out[5] = mx[0].z; out[6] = sz[0];
  }
}`;

const boundsPipes = new WeakMap<GPUDevice, { layout: GPUBindGroupLayout; pipeline: GPUComputePipeline }>();
const boundsCache = new WeakMap<PointsValue, Promise<GpuPointsBounds>>();
const boundsCacheAll = new WeakMap<PointsValue, Promise<GpuPointsBounds>>();

/** The box around GPU points, found on the card and read back as 24 bytes (not the points). Points of size 0 are skipped (they are not drawn) unless `includeAll`. */
/** The box and the biggest dot size of points on the card. */
export type GpuPointsBounds = PointsBounds & { maxSize: number };

export function gpuPointsBounds(gpu: NodeGpu, v: PointsValue, includeAll = false): Promise<GpuPointsBounds> {
  const zero: GpuPointsBounds = { min: [0, 0, 0], max: [0, 0, 0], center: [0, 0, 0], radius: 0, maxSize: 0 };
  const g = v.gpu;
  if (!g || v.count === 0) return Promise.resolve(zero);
  const cache = includeAll ? boundsCacheAll : boundsCache;
  let hit = cache.get(v);
  if (!hit) {
    hit = (async () => {
      const device = gpu.device;
      let pl = boundsPipes.get(device);
      if (!pl) {
        const layout = device.createBindGroupLayout({
          entries: [
            { binding: 0, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'unfilterable-float' } },
            { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
            { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
          ],
        });
        const module = device.createShaderModule({ label: 'points bounds', code: BOUNDS_WGSL });
        pl = { layout, pipeline: device.createComputePipeline({ label: 'points bounds', layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }), compute: { module, entryPoint: 'main' } }) };
        boundsPipes.set(device, pl);
      }
      const { layout, pipeline } = pl;
      const out = gpu.scratch(32, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, 'points bounds');
      const ubo = gpu.scratch(16, GPUBufferUsage.UNIFORM, 'points bounds frame');
      const read = gpu.scratch(32, GPUBufferUsage.MAP_READ, 'points bounds read');
      try {
        device.queue.writeBuffer(ubo, 0, new Uint32Array([v.count, g.width, includeAll ? 1 : 0, 0]));
        const bg = device.createBindGroup({ layout, entries: [{ binding: 0, resource: gpu.view(g.pos) }, { binding: 1, resource: { buffer: out, size: 32 } }, { binding: 2, resource: { buffer: ubo, size: 16 } }] });
        const enc = device.createCommandEncoder({ label: 'points bounds' });
        const pass = enc.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bg);
        pass.dispatchWorkgroups(1);
        pass.end();
        enc.copyBufferToBuffer(out, 0, read, 0, 32);
        device.queue.submit([enc.finish()]);
        await settleGpu(gpu.device, read.mapAsync(GPUMapMode.READ, 0, 32));
        const f = new Float32Array(read.getMappedRange(0, 32).slice(0));
        read.unmap();
        if (f[0] > f[3]) return zero;
        const min: [number, number, number] = [f[0], f[1], f[2]];
        const max: [number, number, number] = [f[3], f[4], f[5]];
        return {
          min,
          max,
          center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
          radius: Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2,
          maxSize: f[6],
        };
      } finally {
        gpu.releaseScratch(out);
        gpu.releaseScratch(ubo);
        gpu.releaseScratch(read);
      }
    })();
    cache.set(v, hit);
    hit.catch(() => cache.delete(v));
  }
  return hit;
}
