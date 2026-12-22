/**
 * Blend Points: pairs every point of one cloud with a point of another, then moves between them. The pairing (which target point each
 * From point heads for) is worked out once per input pair; the blend itself is one lerp per point, on the card for big or card-resident clouds.
 * 'neat' sorts both clouds along a 3D Z-order (Morton) curve of their normalised positions, so neighbours go to neighbours; 'scattered' pairs by index.
 */
import type { NodeGpu, PointsValue } from '../types';
import { gpuPointsTextures, pointsToGpu } from './points-gpu';
import { pickSlot } from './points-gpu-ops';

export type BlendOrder = 'neat' | 'scattered';

function spread10(v: number): number {
  v &= 0x3ff;
  v = (v | (v << 16)) & 0x030000ff;
  v = (v | (v << 8)) & 0x0300f00f;
  v = (v | (v << 4)) & 0x030c30c3;
  v = (v | (v << 2)) & 0x09249249;
  return v >>> 0;
}

/** Point indices sorted along a Morton curve of the cloud's own bounding box (ties by index, so it is deterministic). */
export function mortonOrder(P: Float32Array, count: number): Uint32Array {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) {
    const v = P[i * 3 + k];
    if (v < lo[k]) lo[k] = v;
    if (v > hi[k]) hi[k] = v;
  }
  // one scale for all axes keeps the curve's shape; a flat axis stays in the middle
  const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-9);
  const code = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    const c = [0, 0, 0].map((_, k) => Math.max(0, Math.min(1023, Math.floor(((P[i * 3 + k] - lo[k]) / span) * 1023))));
    code[i] = (spread10(c[0]) | (spread10(c[1]) << 1) | (spread10(c[2]) << 2)) >>> 0;
  }
  const order = new Uint32Array(count);
  for (let i = 0; i < count; i++) order[i] = i;
  order.sort((a, b) => code[a] - code[b] || a - b);
  return order;
}

/** For each From point i, the index of the To point it heads for. Needs n > 0 and m > 0. */
export function pairPoints(from: PointsValue, to: PointsValue, order: BlendOrder): Uint32Array {
  const n = from.count, m = to.count;
  const idx = new Uint32Array(n);
  if (order === 'scattered') {
    for (let i = 0; i < n; i++) idx[i] = Math.min(m - 1, Math.floor((i * m) / n));
    return idx;
  }
  const of = mortonOrder(from.P, n);
  const ot = mortonOrder(to.P, m);
  for (let r = 0; r < n; r++) idx[of[r]] = ot[Math.min(m - 1, Math.floor((r * m) / n))];
  return idx;
}

/** Pairings kept per From value (and per key text when the producers give one), so frames after the first only blend. */
const byValue = new WeakMap<PointsValue, { to: PointsValue; order: BlendOrder; idx: Uint32Array }[]>();
const byKey = new Map<string, Uint32Array>();
export function pairingFor(from: PointsValue, to: PointsValue, order: BlendOrder): Uint32Array {
  const k = from.key && to.key ? `${from.key}|${to.key}|${order}|${from.count}|${to.count}` : '';
  if (k && byKey.has(k)) return byKey.get(k)!;
  let list = byValue.get(from);
  if (!list) byValue.set(from, (list = []));
  const hit = list.find((e) => e.to === to && e.order === order);
  if (hit) return hit.idx;
  const idx = pairPoints(from, to, order);
  if (list.length > 4) list.shift();
  list.push({ to, order, idx });
  if (k) {
    if (byKey.size > 8) byKey.delete(byKey.keys().next().value as string);
    byKey.set(k, idx);
  }
  return idx;
}

export const ease = (t: number): number => t * t * (3 - 2 * t);

/** The blend on the processor. Keeps From's other values; Cd and size are blended only when both sides have them. */
export function blendOnCpu(from: PointsValue, to: PointsValue, idx: Uint32Array, t: number): PointsValue {
  const n = from.count;
  const P = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const j = idx[i] * 3;
    for (let k = 0; k < 3; k++) P[i * 3 + k] = from.P[i * 3 + k] + (to.P[j + k] - from.P[i * 3 + k]) * t;
  }
  const attrs: PointsValue['attrs'] = { ...from.attrs };
  const mix = (name: string, size: number) => {
    const a = from.attrs[name], b = to.attrs[name];
    if (!a || !b || a.size !== size || b.size !== size) return;
    const d = new Float32Array(n * size);
    for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) d[i * size + k] = a.data[i * size + k] + (b.data[idx[i] * size + k] - a.data[i * size + k]) * t;
    attrs[name] = { ...a, data: d };
  };
  mix('Cd', 4);
  mix('size', 1);
  return { kind: 'points', count: n, P, attrs };
}

const WGSL = /* wgsl */ `
struct U { count: u32, wFrom: u32, wTo: u32, wOut: u32, t: f32, flags: u32, lane: u32, b: u32 }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var posA: texture_2d<f32>;
@group(0) @binding(2) var colA: texture_2d<f32>;
@group(0) @binding(3) var posB: texture_2d<f32>;
@group(0) @binding(4) var colB: texture_2d<f32>;
@group(0) @binding(5) var<storage, read> idx: array<u32>;
@group(0) @binding(6) var posOut: texture_storage_2d<rgba32float, write>;
@group(0) @binding(7) var colOut: texture_storage_2d<rgba32float, write>;
@group(0) @binding(8) var pickIn: texture_2d<f32>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= u.wOut) { return; }
  let i = g.y * u.wOut + g.x;
  if (i >= u.count) { return; }
  let j = idx[i];
  let pa = textureLoad(posA, vec2u(i % u.wFrom, i / u.wFrom), 0);
  let pb = textureLoad(posB, vec2u(j % u.wTo, j / u.wTo), 0);
  var p = vec4f(mix(pa.xyz, pb.xyz, u.t), pa.w);
  if ((u.flags & 2u) != 0u) { p.w = mix(pa.w, pb.w, u.t); }
  var c = textureLoad(colA, vec2u(i % u.wFrom, i / u.wFrom), 0);
  if ((u.flags & 1u) != 0u) { c = mix(c, textureLoad(colB, vec2u(j % u.wTo, j / u.wTo), 0), u.t); }
  if ((u.flags & 4u) != 0u) {
    let at = vec2u(i % u.wFrom, i / u.wFrom);
    let w = textureLoad(pickIn, at, 0)[u.lane];
    let c0 = textureLoad(colA, at, 0);
    if (w <= 0.0) { p = pa; c = c0; }
    else if (w < 1.0) { p = pa + (p - pa) * w; c = c0 + (c - c0) * w; }
  }
  textureStore(posOut, g.xy, p);
  textureStore(colOut, g.xy, c);
}`;

const pipes = new WeakMap<GPUDevice, { layout: GPUBindGroupLayout; pipeline: GPUComputePipeline }>();
function pipe(device: GPUDevice) {
  let pl = pipes.get(device);
  if (!pl) {
    const C = GPUShaderStage.COMPUTE;
    const tex = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: C, texture: { sampleType: 'unfilterable-float' } });
    const store = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: C, storageTexture: { access: 'write-only', format: 'rgba32float' } });
    const layout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: C, buffer: { type: 'uniform' } }, tex(1), tex(2), tex(3), tex(4), { binding: 5, visibility: C, buffer: { type: 'read-only-storage' } }, store(6), store(7), tex(8)] });
    const module = device.createShaderModule({ label: 'blend points', code: WGSL });
    pl = { layout, pipeline: device.createComputePipeline({ label: 'blend points', layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }), compute: { module, entryPoint: 'main' } }) };
    pipes.set(device, pl);
  }
  return pl;
}

/**
 * The blend on the card. `from` / `to` may be CPU or card values (CPU ones are uploaded here, pooled in the caller's render scope).
 * `blendCd` / `blendSize`: both sides carry the value. `only` limits the blend to From's pick of that name. Returns a GPU-only value in new
 * textures; From's velocity and other values go along as they are.
 */
export function blendOnGpu(gpu: NodeGpu, fromIn: PointsValue, toIn: PointsValue, idx: Uint32Array, t: number, blendCd: boolean, blendSize: boolean, only: string | null = null): PointsValue {
  const from = pointsToGpu(gpu, fromIn), to = pointsToGpu(gpu, toIn);
  const a = from.gpu!, b = to.gpu!;
  const device = gpu.device;
  const pl = pipe(device);
  const out = gpuPointsTextures(gpu, from.count, false);
  const pick = pickSlot(from, only);
  const idxBuf = gpu.scratch(Math.max(16, idx.byteLength), GPUBufferUsage.STORAGE, 'blend points pairs');
  const ubo = gpu.scratch(32, GPUBufferUsage.UNIFORM, 'blend points frame');
  try {
    const buf = new ArrayBuffer(32);
    new Uint32Array(buf, 0, 4).set([from.count, a.width, b.width, out.width]);
    new Float32Array(buf, 16, 1)[0] = t;
    new Uint32Array(buf, 20, 1)[0] = (blendCd ? 1 : 0) | (blendSize ? 2 : 0) | (pick ? 4 : 0);
    new Uint32Array(buf, 24, 1)[0] = pick?.lane ?? 0;
    device.queue.writeBuffer(ubo, 0, buf);
    device.queue.writeBuffer(idxBuf, 0, idx.buffer as ArrayBuffer, idx.byteOffset, idx.byteLength);
    const bg = device.createBindGroup({
      layout: pl.layout,
      entries: [
        { binding: 0, resource: { buffer: ubo, size: 32 } },
        { binding: 1, resource: gpu.view(a.pos) },
        { binding: 2, resource: gpu.view(a.col) },
        { binding: 3, resource: gpu.view(b.pos) },
        { binding: 4, resource: gpu.view(b.col) },
        { binding: 5, resource: { buffer: idxBuf, size: Math.max(16, idx.byteLength) } },
        { binding: 6, resource: gpu.view(out.pos) },
        { binding: 7, resource: gpu.view(out.col) },
        { binding: 8, resource: gpu.view(pick?.tex ?? a.pos) },
      ],
    });
    const rows = Math.max(1, Math.ceil(from.count / out.width));
    const enc = device.createCommandEncoder({ label: 'blend points' });
    const pass = enc.beginComputePass();
    pass.setPipeline(pl.pipeline);
    pass.setBindGroup(0, bg);
    pass.dispatchWorkgroups(Math.ceil(out.width / 8), Math.ceil(rows / 8));
    pass.end();
    device.queue.submit([enc.finish()]);
  } finally {
    gpu.releaseScratch(idxBuf);
    gpu.releaseScratch(ubo);
  }
  const made = a.made?.filter((k) => !(k === 'Cd' && blendCd) && !(k === 'size' && blendSize));
  const carried = { ...(a.vel ? { vel: a.vel } : {}), ...(a.extra ? { extra: a.extra } : {}), ...(made?.length ? { made } : {}), ...(only !== null ? { cpuLike: true } : {}) };
  return { kind: 'points', count: from.count, P: new Float32Array(0), attrs: {}, gpu: { ...out, ...carried } };
}
