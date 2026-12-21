/**
 * The point effects (Jitter, Noise Move, Attractor, Set Attribute) as one compute shader over the pooled point textures
 * (PointsValue.gpu), plus Transform Points. Each run writes NEW position / colour / velocity textures (the other values' textures are shared
 * with the input) and returns a GPU-only value. The maths matches points-ops.ts (the CPU path): the
 * same integer hashes and the same value noise, so both paths give the same numbers within float tolerance.
 */
import { settleGpu } from '../gpu/gpu';
import type { NodeGpu, PointsValue } from '../types';
import { extrasMatch, fitsOnCard, gpuPointsBounds, gpuPointsMax, gpuPointsRows, gpuPointsTextures, isTextureValue, pointsToGpu } from './points-gpu';
import { hasMotionData, turnMatrix, type MoveOptions, type ValueSource } from './points-ops';
import { defaultPointSize } from './points';
import { SELECTED } from './points-select';

/** Clouds at least this big are put on the card (one upload) so the effect runs there. Smaller CPU clouds stay on the processor. */
export const GPU_OPS_MIN_POINTS = 50000;

/** `v` without textures that no longer carry the same values as its numbers. */
export function withoutStaleGpu(v: PointsValue): PointsValue {
  if (!v.gpu || v.P.length < v.count * 3 || extrasMatch(v)) return v;
  const { gpu: _g, ...rest } = v;
  return rest;
}

/**
 * The value to run an effect on the card with, or null when the processor path should be used (small CPU cloud, more values of its own
 * than the textures hold). A big CPU cloud is uploaded once (pooled, in the caller's render scope).
 */
export function pointsForGpuOp(gpu: NodeGpu, raw: PointsValue, minPoints = GPU_OPS_MIN_POINTS, needMotion = false): PointsValue | null {
  if (raw.count <= 0) return null;
  if (raw.gpu) {
    if (raw.P.length < raw.count * 3) return raw;
    if (!fitsOnCard(raw)) return null;
    return extrasMatch(raw) ? raw : pointsToGpu(gpu, withoutStaleGpu(raw));
  }
  if (raw.count < minPoints || raw.count > gpuPointsMax(gpu) || !fitsOnCard(raw)) return null;
  // By age / speed the processor path needs both velocity and age, else it returns the cloud unchanged: leave that to it
  if (needMotion && !hasMotionData(raw)) return null;
  return pointsToGpu(gpu, raw);
}

/** The pick a node limited to "Only selected" uses: its name, or null when the node changes every point. */
export const pickName = (p: { onlySelected?: boolean; selectName: string }): string | null => (p.onlySelected ? p.selectName.trim() || SELECTED : null);

/** A pick kept in the position / colour textures (someone named it `size`, say) is left to the processor. */
export const pickOnCard = (name: string | null): boolean => name === null || !isTextureValue(name);

/** Where the pick sits on the card, or null when the points have no such value (the effect is then not limited, as on the processor). */
export function pickSlot(pv: PointsValue, name: string | null): { tex: GPUTexture; lane: number } | null {
  if (name === null) return null;
  const x = pv.gpu?.extra;
  const e = x?.layout.find((l) => l.name === name);
  return e ? { tex: x!.tex[Math.floor(e.offset / 4)], lane: e.offset % 4 } : null;
}

/** points-ops' `hash01` and value noise (`noise3`) as WGSL: the same integers, so the same numbers as the processor. */
export const NOISE_WGSL = /* wgsl */ `
fn hash01(i: u32, salt: u32) -> f32 {
  var h = (i * 0x9e3779b1u) ^ (salt * 0x85ebca6bu);
  h = (h ^ (h >> 16u)) * 0x7feb352du;
  h = (h ^ (h >> 15u)) * 0x846ca68bu;
  h = h ^ (h >> 16u);
  return f32(h) / 4294967296.0;
}
fn nhash(ix: i32, iy: i32, iz: i32, seed: u32) -> f32 {
  var h = (bitcast<u32>(ix) * 0x27d4eb2du) ^ (bitcast<u32>(iy) * 0x165667b1u) ^ (bitcast<u32>(iz) * 0x9e3779b1u) ^ (seed * 0x85ebca6bu);
  h = (h ^ (h >> 15u)) * 0x2c1b3c6du;
  h = (h ^ (h >> 12u)) * 0x297a2d39u;
  h = h ^ (h >> 15u);
  return f32(h) / 4294967296.0;
}
fn noise3(p: vec3f, seed: u32) -> f32 {
  let fl = floor(p);
  let t = p - fl;
  let w = t * t * (3.0 - 2.0 * t);
  let ix = i32(fl.x); let iy = i32(fl.y); let iz = i32(fl.z);
  let x00 = mix(nhash(ix, iy, iz, seed), nhash(ix + 1, iy, iz, seed), w.x);
  let x10 = mix(nhash(ix, iy + 1, iz, seed), nhash(ix + 1, iy + 1, iz, seed), w.x);
  let x01 = mix(nhash(ix, iy, iz + 1, seed), nhash(ix + 1, iy, iz + 1, seed), w.x);
  let x11 = mix(nhash(ix, iy + 1, iz + 1, seed), nhash(ix + 1, iy + 1, iz + 1, seed), w.x);
  let y0 = mix(x00, x10, w.y);
  let y1 = mix(x01, x11, w.y);
  return mix(y0, y1, w.z) * 2.0 - 1.0;
}
`;

const WGSL = /* wgsl */ `
struct U { head: vec4u, ip: vec4u, a: vec4f, b: vec4f, c: vec4f, d: vec4f, pick: vec4u }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var posIn: texture_2d<f32>;
@group(0) @binding(2) var colIn: texture_2d<f32>;
@group(0) @binding(3) var velIn: texture_2d<f32>;
@group(0) @binding(4) var posOut: texture_storage_2d<rgba32float, write>;
@group(0) @binding(5) var colOut: texture_storage_2d<rgba32float, write>;
@group(0) @binding(6) var velOut: texture_storage_2d<rgba32float, write>;
@group(0) @binding(7) var<storage, read> aux: array<f32>;
@group(0) @binding(8) var pickIn: texture_2d<f32>;

${NOISE_WGSL}fn paletteAt(t: f32) -> vec3f {
  let m = u.ip.z;
  if (m == 0u) { return vec3f(0.0); }
  let f = clamp(t, 0.0, 1.0) * f32(m - 1u);
  let k = min(m - 1u, u32(floor(f)));
  let k2 = min(m - 1u, k + 1u);
  let fr = f - f32(k);
  let a = vec3f(aux[k * 3u], aux[k * 3u + 1u], aux[k * 3u + 2u]);
  let b = vec3f(aux[k2 * 3u], aux[k2 * 3u + 1u], aux[k2 * 3u + 2u]);
  return a + (b - a) * fr;
}

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  let width = u.head.z;
  if (g.x >= width) { return; }
  let i = g.y * width + g.x;
  if (i >= u.head.y) { return; }
  let xy = g.xy;
  var p = textureLoad(posIn, xy, 0);
  var c = textureLoad(colIn, xy, 0);
  var v = vec4f(0.0);
  let hasVel = u.head.w == 1u;
  if (hasVel) { v = textureLoad(velIn, xy, 0); }
  // head of pick: has a pick, its lane, the size the points have before the effect (0 = as stored)
  if (u.pick.z != 0u) { p.w = bitcast<f32>(u.pick.z); }
  let p0 = p;
  let c0 = c;
  let op = u.head.x;
  if (op == 1u) {
    // jitter: a = amount, cos, sin
    let s = u.ip.x;
    for (var k = 0u; k < 3u; k++) {
      let a = hash01(i * 3u + k, s) * 2.0 - 1.0;
      var b = 0.0;
      if (u.a.z != 0.0) { b = hash01(i * 3u + k, s + 7919u) * 2.0 - 1.0; }
      p[k] = p[k] + u.a.x * (a * u.a.y + b * u.a.z);
    }
  } else if (op == 2u) {
    // noise move: a = strength, 1/size, offset x, offset z
    let s = u.ip.x;
    let q = vec3f(p.x * u.a.y + u.a.z, p.y * u.a.y, p.z * u.a.y + u.a.w);
    p.x = p.x + u.a.x * noise3(q, s);
    p.y = p.y + u.a.x * noise3(q + vec3f(31.7, 17.3, 9.1), s + 1u);
    p.z = p.z + u.a.x * noise3(q + vec3f(57.9, 3.7, 41.3), s + 2u);
  } else if (op == 3u) {
    // attract: a = target xyz + strength, b.x = radius, ip.y = path points, ip.z = step
    var t = u.a.xyz;
    let n = u.ip.y;
    if (n > 0u) {
      var best = 3.4e38;
      for (var j = 0u; j < n; j += u.ip.z) {
        let q = vec3f(aux[j * 3u], aux[j * 3u + 1u], aux[j * 3u + 2u]);
        let dq = q - p.xyz;
        let d = dot(dq, dq);
        if (d < best) { best = d; t = q; }
      }
    }
    var w = u.a.w;
    if (u.b.x > 0.0) {
      let k = 1.0 - length(t - p.xyz) / u.b.x;
      w = select(u.a.w * k * k * (3.0 - 2.0 * k), 0.0, k <= 0.0);
    }
    p = vec4f(p.xyz + (t - p.xyz) * w, p.w);
  } else if (op == 4u || op == 5u) {
    // set value: ip.x = seed, ip.y = how (0 fixed 1 height 2 distance 3 random 4 age 5 speed), ip.z = palette stops
    // a = fixed colour / fixed value, b = from, to, min y, y span, c = centre xyz + furthest distance, d.x = largest age or speed
    let how = u.ip.y;
    var t = 0.0;
    if (how == 1u) { t = select(0.0, (p.y - u.b.z) / u.b.w, u.b.w > 1e-9); }
    else if (how == 2u) { t = select(0.0, length(p.xyz - u.c.xyz) / u.c.w, u.c.w > 1e-9); }
    else if (how == 3u) { t = hash01(i, u.ip.x); }
    else if (how == 4u) { t = select(0.0, clamp(v.w / u.d.x, 0.0, 1.0), u.d.x > 1e-9); }
    else if (how == 5u) { t = select(0.0, length(v.xyz) / u.d.x, u.d.x > 1e-9); }
    if (op == 4u) {
      if (how == 0u) { c = u.a; } else { c = vec4f(paletteAt(t), 1.0); }
    } else {
      p.w = select(u.b.x + (u.b.y - u.b.x) * t, u.a.x, how == 0u);
    }
  }
  if (u.pick.x == 1u) {
    // only the picked points change: nothing picked stays exactly as it was
    let w = textureLoad(pickIn, xy, 0)[u.pick.y];
    if (w <= 0.0) { p = p0; c = c0; }
    else if (w < 1.0) { p = p0 + (p - p0) * w; c = c0 + (c - c0) * w; }
  }
  textureStore(posOut, xy, p);
  textureStore(colOut, xy, c);
  if (hasVel) { textureStore(velOut, xy, v); }
}`;

const REDUCE_WGSL = /* wgsl */ `
struct R { count: u32, width: u32, mode: u32, pad: u32, centre: vec4f }
@group(0) @binding(0) var<uniform> r: R;
@group(0) @binding(1) var pos: texture_2d<f32>;
@group(0) @binding(2) var vel: texture_2d<f32>;
@group(0) @binding(3) var<storage, read_write> out: array<f32, 4>;
var<workgroup> best: array<f32, 256>;
@compute @workgroup_size(256) fn main(@builtin(local_invocation_index) li: u32) {
  var m = 0.0;
  for (var i = li; i < r.count; i += 256u) {
    let xy = vec2u(i % r.width, i / r.width);
    let t = textureLoad(pos, xy, 0);
    var x = 0.0;
    if (r.mode == 0u) { x = length(t.xyz - r.centre.xyz); }
    else if (r.mode == 1u) { x = textureLoad(vel, xy, 0).w; }
    else { x = length(textureLoad(vel, xy, 0).xyz); }
    m = max(m, x);
  }
  best[li] = m;
  workgroupBarrier();
  for (var s = 128u; s > 0u; s = s >> 1u) {
    if (li < s) { best[li] = max(best[li], best[li + s]); }
    workgroupBarrier();
  }
  if (li == 0u) { out[0] = best[0]; }
}`;

interface Pl { layout: GPUBindGroupLayout; pipeline: GPUComputePipeline }
const opPipes = new WeakMap<GPUDevice, Pl>();
const reducePipes = new WeakMap<GPUDevice, Pl>();

const texEntry = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'unfilterable-float' } });
const storeEntry = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: 'write-only', format: 'rgba32float' } });

function pipeline(device: GPUDevice, cache: WeakMap<GPUDevice, Pl>, label: string, code: string, entries: GPUBindGroupLayoutEntry[]): Pl {
  let pl = cache.get(device);
  if (!pl) {
    const layout = device.createBindGroupLayout({ entries });
    const module = device.createShaderModule({ label, code });
    pl = { layout, pipeline: device.createComputePipeline({ label, layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }), compute: { module, entryPoint: 'main' } }) };
    cache.set(device, pl);
  }
  return pl;
}

export interface OpParams {
  op: 1 | 2 | 3 | 4 | 5;
  ip?: [number, number, number, number];
  a?: [number, number, number, number];
  b?: [number, number, number, number];
  c?: [number, number, number, number];
  d?: [number, number, number, number];
  /** Flat floats for the shader's `aux` buffer (path points or palette stops). */
  aux?: Float32Array;
  /** Keep `tris` and `from` (the points still sit where the surface says). Moving effects only. */
  keepSurface: boolean;
  /** "Only selected": the pick's name (null or missing = every point). */
  only?: string | null;
  /** Values this effect writes (no longer filler). */
  sets?: string;
  /** Use this as every point's size before the effect (a filler size from before the points moved). */
  sizeNow?: number;
}

/** What a result carries over from `pv`: the other values (same textures, no copy) and what is only filler. */
function carried(pv: PointsValue, only: string | null | undefined, sets?: string): Partial<NonNullable<PointsValue['gpu']>> {
  const g = pv.gpu!;
  const made = g.made?.filter((k) => k !== sets);
  // the processor used to make this result (a pick, or values of its own): keep looking like it did
  const cpuLike = only != null || !!g.extra;
  return { ...(g.extra ? { extra: g.extra } : {}), ...(made?.length ? { made } : {}), ...(cpuLike ? { cpuLike } : {}) };
}

/** Run one effect over `pv` (which must have `gpu`). Returns a GPU-only value in NEW textures. */
export function runPointsOp(gpu: NodeGpu, pv: PointsValue, o: OpParams): PointsValue {
  const g = pv.gpu!;
  const device = gpu.device;
  const pl = pipeline(device, opPipes, 'points op', WGSL, [
    { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
    texEntry(1), texEntry(2), texEntry(3), storeEntry(4), storeEntry(5), storeEntry(6),
    { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
    texEntry(8),
  ]);
  const pick = pickSlot(pv, o.only ?? null);
  const out = gpuPointsTextures(gpu, pv.count, !!g.vel);
  const dummy = g.vel ? null : gpu.alloc(1, 1, 1, 'rgba32float');
  const auxBytes = Math.max(16, (o.aux?.byteLength ?? 0) + 4);
  const aux = gpu.scratch(auxBytes, GPUBufferUsage.STORAGE, 'points op aux');
  const ubo = gpu.scratch(112, GPUBufferUsage.UNIFORM, 'points op frame');
  try {
    const buf = new ArrayBuffer(112);
    new Uint32Array(buf, 0, 4).set([o.op, pv.count, g.width, g.vel ? 1 : 0]);
    new Uint32Array(buf, 16, 4).set(o.ip ?? [0, 0, 0, 0]);
    const f = new Float32Array(buf, 32, 16);
    f.set(o.a ?? [0, 0, 0, 0], 0);
    f.set(o.b ?? [0, 0, 0, 0], 4);
    f.set(o.c ?? [0, 0, 0, 0], 8);
    f.set(o.d ?? [0, 0, 0, 0], 12);
    const u = new Uint32Array(buf, 96, 4);
    u.set([pick ? 1 : 0, pick?.lane ?? 0, 0, 0]);
    if (o.sizeNow) u[2] = new Uint32Array(new Float32Array([o.sizeNow]).buffer)[0];
    device.queue.writeBuffer(ubo, 0, buf);
    if (o.aux && o.aux.length) device.queue.writeBuffer(aux, 0, o.aux.buffer as ArrayBuffer, o.aux.byteOffset, o.aux.byteLength);
    const bg = device.createBindGroup({
      layout: pl.layout,
      entries: [
        { binding: 0, resource: { buffer: ubo, size: 112 } },
        { binding: 1, resource: gpu.view(g.pos) },
        { binding: 2, resource: gpu.view(g.col) },
        { binding: 3, resource: gpu.view(g.vel ?? g.pos) },
        { binding: 4, resource: gpu.view(out.pos) },
        { binding: 5, resource: gpu.view(out.col) },
        { binding: 6, resource: gpu.view(out.vel ?? dummy!.texture) },
        { binding: 7, resource: { buffer: aux, size: auxBytes } },
        { binding: 8, resource: gpu.view(pick?.tex ?? g.pos) },
      ],
    });
    const rows = Math.max(1, Math.ceil(pv.count / g.width));
    const enc = device.createCommandEncoder({ label: 'points op' });
    const pass = enc.beginComputePass();
    pass.setPipeline(pl.pipeline);
    pass.setBindGroup(0, bg);
    pass.dispatchWorkgroups(Math.ceil(g.width / 8), Math.ceil(rows / 8));
    pass.end();
    device.queue.submit([enc.finish()]);
  } finally {
    gpu.releaseScratch(aux);
    gpu.releaseScratch(ubo);
    if (dummy) gpu.recycle(dummy);
  }
  const res: PointsValue = { kind: 'points', count: pv.count, P: new Float32Array(0), attrs: {}, gpu: { ...out, ...carried(pv, o.only, o.sets) } };
  if (o.keepSurface) {
    if (pv.tris) res.tris = pv.tris;
    if (pv.from) res.from = pv.from;
  }
  return res;
}

/** The biggest distance from `centre` (mode 0), age (1) or speed (2) among all the points (like the processor path, size 0 counts too). */
async function maxOf(gpu: NodeGpu, pv: PointsValue, mode: 0 | 1 | 2, centre: [number, number, number]): Promise<number> {
  const g = pv.gpu!;
  const device = gpu.device;
  const pl = pipeline(device, reducePipes, 'points reduce', REDUCE_WGSL, [
    { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
    texEntry(1), texEntry(2),
    { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
  ]);
  const out = gpu.scratch(16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, 'points reduce');
  const ubo = gpu.scratch(32, GPUBufferUsage.UNIFORM, 'points reduce frame');
  const read = gpu.scratch(16, GPUBufferUsage.MAP_READ, 'points reduce read');
  try {
    const buf = new ArrayBuffer(32);
    new Uint32Array(buf, 0, 4).set([pv.count, g.width, mode, 0]);
    new Float32Array(buf, 16, 4).set([centre[0], centre[1], centre[2], 0]);
    device.queue.writeBuffer(ubo, 0, buf);
    const bg = device.createBindGroup({
      layout: pl.layout,
      entries: [
        { binding: 0, resource: { buffer: ubo, size: 32 } },
        { binding: 1, resource: gpu.view(g.pos) },
        { binding: 2, resource: gpu.view(g.vel ?? g.pos) },
        { binding: 3, resource: { buffer: out, size: 16 } },
      ],
    });
    const enc = device.createCommandEncoder({ label: 'points reduce' });
    const pass = enc.beginComputePass();
    pass.setPipeline(pl.pipeline);
    pass.setBindGroup(0, bg);
    pass.dispatchWorkgroups(1);
    pass.end();
    enc.copyBufferToBuffer(out, 0, read, 0, 16);
    device.queue.submit([enc.finish()]);
    await settleGpu(device, read.mapAsync(GPUMapMode.READ, 0, 16));
    const v = new Float32Array(read.getMappedRange(0, 16).slice(0))[0];
    read.unmap();
    return v;
  } finally {
    gpu.releaseScratch(out);
    gpu.releaseScratch(ubo);
    gpu.releaseScratch(read);
  }
}

/** Jitter on the card. Same numbers as points-ops `jitterPoints`. */
export function jitterOnGpu(gpu: NodeGpu, pv: PointsValue, amount: number, seed: number, phase: number, cycles: number, only: string | null = null): PointsValue {
  const th = Math.PI * 2 * phase * cycles;
  const c = cycles > 0 ? Math.cos(th) : 1, sn = cycles > 0 ? Math.sin(th) : 0;
  return runPointsOp(gpu, pv, { op: 1, ip: [seed | 0, 0, 0, 0], a: [amount, c, sn, 0], keepSurface: true, only });
}

/** Noise Move on the card. Same numbers as points-ops `noiseMovePoints`. */
export function noiseMoveOnGpu(gpu: NodeGpu, pv: PointsValue, strength: number, size: number, seed: number, phase: number, cycles: number, only: string | null = null): PointsValue {
  const inv = 1 / Math.max(1e-4, size);
  const th = Math.PI * 2 * phase * cycles;
  const ox = cycles > 0 ? Math.cos(th) : 0, oz = cycles > 0 ? Math.sin(th) : 0;
  return runPointsOp(gpu, pv, { op: 2, ip: [seed | 0, 0, 0, 0], a: [strength, inv, ox, oz], keepSurface: true, only });
}

/** Attractor on the card. Same numbers as points-ops `attractPoints`. */
export function attractOnGpu(gpu: NodeGpu, pv: PointsValue, target: [number, number, number], strength: number, radius: number, path?: { pts: [number, number, number][] } | null, only: string | null = null): PointsValue {
  const pts = path && path.pts.length > 0 ? path.pts : null;
  const step = pts ? Math.max(1, Math.ceil((pv.count * pts.length) / 4e7)) : 1;
  let aux: Float32Array | undefined;
  if (pts) {
    aux = new Float32Array(pts.length * 3);
    for (let j = 0; j < pts.length; j++) aux.set(pts[j], j * 3);
  }
  return runPointsOp(gpu, pv, { op: 3, ip: [0, pts ? pts.length : 0, step, 0], a: [target[0], target[1], target[2], strength], b: [radius, 0, 0, 0], aux, keepSurface: true, only });
}

/**
 * Set Attribute (colour or size) on the card. Returns the value unchanged when by age / speed and the points carry no velocity. The result
 * has no `tris` / `from` change: colours and sizes do not move points, so they are kept.
 */
export async function setValueOnGpu(
  gpu: NodeGpu,
  pv: PointsValue,
  what: 'Cd' | 'size',
  how: ValueSource,
  o: { fixed: [number, number, number, number]; value: number; from: number; to: number; colors: [number, number, number][]; seed: number; only?: string | null },
): Promise<PointsValue> {
  const g = pv.gpu!;
  if ((how === 'age' || how === 'speed') && (!g.vel || g.made?.some((k) => k === 'v' || k === 'age'))) return pv;
  // a filler size from before the points moved: a partly picked cloud must keep the size the processor would give it
  const sizeNow = what === 'size' && o.only != null && g.made?.includes('size') && g.cpuLike ? defaultPointSize(pv, await gpuPointsBounds(gpu, pv, true)) : undefined;
  const code = { fixed: 0, height: 1, distance: 2, random: 3, age: 4, speed: 5 }[how];
  const b: [number, number, number, number] = [o.from, o.to, 0, 0];
  const c: [number, number, number, number] = [0, 0, 0, 0];
  const d: [number, number, number, number] = [0, 0, 0, 0];
  if (how === 'height' || how === 'distance') {
    const box = await gpuPointsBounds(gpu, pv, true);
    if (how === 'height') {
      b[2] = box.min[1];
      b[3] = box.max[1] - box.min[1];
    } else {
      c[0] = box.center[0]; c[1] = box.center[1]; c[2] = box.center[2];
      c[3] = await maxOf(gpu, pv, 0, box.center);
    }
  } else if (how === 'age') d[0] = await maxOf(gpu, pv, 1, [0, 0, 0]);
  else if (how === 'speed') d[0] = await maxOf(gpu, pv, 2, [0, 0, 0]);
  let aux: Float32Array | undefined;
  if (what === 'Cd' && how !== 'fixed') {
    aux = new Float32Array(o.colors.length * 3);
    o.colors.forEach((col, k) => aux!.set(col, k * 3));
  }
  return runPointsOp(gpu, pv, {
    op: what === 'Cd' ? 4 : 5,
    ip: [o.seed | 0, code, o.colors.length, 0],
    a: what === 'Cd' ? o.fixed : [o.value, 0, 0, 0],
    b,
    c,
    d,
    aux,
    keepSurface: true,
    only: o.only,
    sets: what,
    sizeNow,
  });
}

/* ------------------------------------ Transform Points ------------------------------------ */

const MOVE_WGSL = /* wgsl */ `
struct U { head: vec4u, at: vec4u, r0: vec4f, r1: vec4f, r2: vec4f, pivot: vec4f, scale: vec4f, inv: vec4f, shift: vec4f }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var posIn: texture_2d<f32>;
@group(0) @binding(2) var nIn: texture_2d<f32>;
@group(0) @binding(3) var pickIn: texture_2d<f32>;
@group(0) @binding(4) var posOut: texture_storage_2d<rgba32float, write>;
@group(0) @binding(5) var nOut: texture_storage_2d<rgba32float, write>;
fn turn(v: vec3f) -> vec3f { return vec3f(dot(u.r0.xyz, v), dot(u.r1.xyz, v), dot(u.r2.xyz, v)); }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  let width = u.head.y;
  if (g.x >= width || g.y * width + g.x >= u.head.x) { return; }
  let p0 = textureLoad(posIn, g.xy, 0);
  var w = 1.0;
  if (u.head.z == 1u) { w = textureLoad(pickIn, g.xy, 0)[u.head.w]; }
  var p = vec4f(u.pivot.xyz + turn((p0.xyz - u.pivot.xyz) * u.scale.xyz) + u.shift.xyz, p0.w);
  if (w <= 0.0) { p = p0; } else if (w < 1.0) { p = vec4f(p0.xyz + (p.xyz - p0.xyz) * w, p0.w); }
  // a filler size follows the new spread of the points
  if (u.scale.w > 0.0) { p.w = u.scale.w; }
  textureStore(posOut, g.xy, p);
  if (u.at.x == 1u) {
    var t = textureLoad(nIn, g.xy, 0);
    let lo = u.at.y;
    let n0 = vec3f(t[lo], t[lo + 1u], t[lo + 2u]);
    var n = turn(n0 * u.inv.xyz);
    let l = length(n);
    if (l > 0.0) { n = n / l; }
    if (w <= 0.0) { n = n0; } else if (w < 1.0) { n = n0 + (n - n0) * w; }
    for (var k = 0u; k < 3u; k++) { t[lo + k] = n[k]; }
    textureStore(nOut, g.xy, t);
  }
}`;

const movePipes = new WeakMap<GPUDevice, Pl>();

/**
 * Transform Points on the card: positions and normals. Same numbers as points-ops `movePoints` (then `limitToPicked` when `only` is
 * set). Colour, velocity and the other values are the input's own textures.
 */
export async function moveOnGpu(gpu: NodeGpu, pv: PointsValue, o: MoveOptions, only: string | null = null): Promise<PointsValue> {
  const g = pv.gpu!;
  const device = gpu.device;
  const pl = pipeline(device, movePipes, 'points move', MOVE_WGSL, [
    { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
    texEntry(1), texEntry(2), texEntry(3), storeEntry(4), storeEntry(5),
  ]);
  const s: [number, number, number] = [o.scale * o.scaleAxes[0], o.scale * o.scaleAxes[1], o.scale * o.scaleAxes[2]];
  const m = turnMatrix(o.turn);
  const pivot = o.aroundMiddle ? (await gpuPointsBounds(gpu, pv, true)).center : [0, 0, 0];
  const pick = pickSlot(pv, only);
  const nAt = g.extra?.layout.find((l) => l.name === 'N' && l.size === 3);
  const nTex = nAt ? Math.floor(nAt.offset / 4) : -1;
  const rows = gpuPointsRows(pv.count, g.width);
  const make = () => gpu.alloc(g.width, rows, 1, 'rgba32float').texture;
  const pos = make();
  const extra = nAt ? { layout: g.extra!.layout, tex: g.extra!.tex.map((t, i) => (i === nTex ? make() : t)) } : g.extra;
  const dummy = nAt ? null : gpu.alloc(1, 1, 1, 'rgba32float');
  const ubo = gpu.scratch(144, GPUBufferUsage.UNIFORM, 'points move frame');
  const run = (sizeNow: number) => {
    const buf = new ArrayBuffer(144);
    new Uint32Array(buf, 0, 8).set([pv.count, g.width, pick ? 1 : 0, pick?.lane ?? 0, nAt ? 1 : 0, nAt ? nAt.offset % 4 : 0, 0, 0]);
    const inv = s.map((k) => (Math.abs(k) > 1e-9 ? 1 / k : 0));
    new Float32Array(buf, 32, 28).set([
      m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0,
      pivot[0], pivot[1], pivot[2], 0, s[0], s[1], s[2], sizeNow, inv[0], inv[1], inv[2], 0, o.move[0], o.move[1], o.move[2], 0,
    ]);
    device.queue.writeBuffer(ubo, 0, buf);
    const bg = device.createBindGroup({
      layout: pl.layout,
      entries: [
        { binding: 0, resource: { buffer: ubo, size: 144 } },
        { binding: 1, resource: gpu.view(g.pos) },
        { binding: 2, resource: gpu.view(nAt ? g.extra!.tex[nTex] : g.pos) },
        { binding: 3, resource: gpu.view(pick?.tex ?? g.pos) },
        { binding: 4, resource: gpu.view(pos) },
        { binding: 5, resource: gpu.view(nAt ? extra!.tex[nTex] : dummy!.texture) },
      ],
    });
    const enc = device.createCommandEncoder({ label: 'points move' });
    const pass = enc.beginComputePass();
    pass.setPipeline(pl.pipeline);
    pass.setBindGroup(0, bg);
    pass.dispatchWorkgroups(Math.ceil(g.width / 8), Math.ceil(rows / 8));
    pass.end();
    device.queue.submit([enc.finish()]);
  };
  const res = (): PointsValue => {
    const out: PointsValue = {
      kind: 'points', count: pv.count, P: new Float32Array(0), attrs: {},
      // Transform Points always ran on the processor, so its result is framed like a processor one
      gpu: { width: g.width, pos, col: g.col, ...(g.vel ? { vel: g.vel } : {}), ...(extra ? { extra } : {}), ...(g.made ? { made: g.made } : {}), cpuLike: true },
    };
    if (pv.tris) out.tris = pv.tris;
    if (pv.from) out.from = pv.from;
    return out;
  };
  try {
    run(0);
    const spreads = s.some((k) => k !== 1) || o.turn.some((k) => k !== 0);
    if (g.made?.includes('size') && spreads) {
      const temp = res();
      run(defaultPointSize(temp, await gpuPointsBounds(gpu, temp, true)));
    }
  } finally {
    gpu.releaseScratch(ubo);
    if (dummy) gpu.recycle(dummy);
  }
  return res();
}
