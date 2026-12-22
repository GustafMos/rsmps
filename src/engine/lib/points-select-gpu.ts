/**
 * Group Points on the card: the same rules as points-select.ts, as one compute shader over the point textures. It writes only the texture
 * that holds the pick; position, colour, velocity and the other values are the input's own textures. Edges that are hard are compared
 * against thresholds rounded to float32 the way that gives the processor's answer.
 */
import { settleGpu } from '../gpu/gpu';
import type { MaskValue, NodeGpu, PointsValue } from '../types';
import { defaultPointSize } from './points';
import { fitsOnCard, gpuPointsBounds, gpuPointsRows, isTextureValue, MAX_EXTRA_TEXTURES, type ExtraLayout } from './points-gpu';
import { pointsForGpuOp } from './points-gpu-ops';
import { SELECTED, type PickOptions, type PickRule } from './points-select';

/** The layout with the pick in it: its old place, else the first free float, else a new texture; null when there is no room. */
function withPick(layout: ExtraLayout, name: string): { layout: ExtraLayout; offset: number } | null {
  const old = layout.find((e) => e.name === name);
  if (old) return old.size === 1 ? { layout, offset: old.offset } : null;
  const used = new Set<number>();
  for (const e of layout) for (let c = 0; c < e.size; c++) used.add(e.offset + c);
  let offset = 0;
  while (used.has(offset)) offset++;
  return offset < MAX_EXTRA_TEXTURES * 4 ? { layout: [...layout, { name, size: 1, offset }], offset } : null;
}

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
/** The smallest float32 that is not below `x`. */
function ceil32(x: number): number {
  f32[0] = x;
  if (f32[0] >= x) return f32[0];
  if (f32[0] === 0) u32[0] = 1;
  else if (f32[0] > 0) u32[0]++;
  else u32[0]--;
  return f32[0];
}
const floor32 = (x: number): number => -ceil32(-x);

/** Where one value of a point sits: 0 pos, 1 col, 2 vel, 3 / 4 extra textures, 5 nowhere; and the float inside it. */
function source(pv: PointsValue, name: string): [number, number] {
  const g = pv.gpu!;
  if (isTextureValue(name)) {
    if (g.made?.includes(name)) return [5, 0];
    if (name === 'Cd') return [1, 0];
    if (name === 'size') return [0, 3];
    return g.vel ? [2, name === 'age' ? 3 : 0] : [5, 0];
  }
  const e = g.extra?.layout.find((l) => l.name === name);
  return e ? [3 + Math.floor(e.offset / 4), e.offset % 4] : [5, 0];
}

const HEAD = /* wgsl */ `
@group(0) @binding(1) var posIn: texture_2d<f32>;
@group(0) @binding(2) var colIn: texture_2d<f32>;
@group(0) @binding(3) var velIn: texture_2d<f32>;
@group(0) @binding(4) var extra0: texture_2d<f32>;
@group(0) @binding(5) var extra1: texture_2d<f32>;
fn load(sel: u32, xy: vec2u) -> vec4f {
  switch sel {
    case 0u: { return textureLoad(posIn, xy, 0); }
    case 1u: { return textureLoad(colIn, xy, 0); }
    case 2u: { return textureLoad(velIn, xy, 0); }
    case 3u: { return textureLoad(extra0, xy, 0); }
    case 4u: { return textureLoad(extra1, xy, 0); }
    default: { return vec4f(0.0); }
  }
}`;

const PICK_WGSL = /* wgsl */ `
struct U { head: vec4u, src: vec4u, ip: vec4u, out: vec4u, a: vec4f, b: vec4f, c: vec4f }
@group(0) @binding(0) var<uniform> u: U;
${HEAD}
@group(0) @binding(6) var maskIn: texture_2d<f32>;
@group(0) @binding(7) var outTex: texture_storage_2d<rgba32float, write>;

fn hashBits(i: u32, salt: u32) -> u32 {
  var h = (i * 0x9e3779b1u) ^ (salt * 0x85ebca6bu);
  h = (h ^ (h >> 16u)) * 0x7feb352du;
  h = (h ^ (h >> 15u)) * 0x846ca68bu;
  return h ^ (h >> 16u);
}
fn smooth01(t: f32) -> f32 { let c = clamp(t, 0.0, 1.0); return c * c * (3.0 - 2.0 * c); }
fn edge(m: f32, w: f32) -> f32 {
  if (w > 1e-9) { return smooth01(m / w * 0.5 + 0.5); }
  return select(0.0, 1.0, m >= 0.0);
}

fn rule(i: u32, xy: vec2u) -> f32 {
  let p = textureLoad(posIn, xy, 0).xyz;
  switch u.head.x {
    case 0u: { return edge(u.a.w - length(p - u.a.xyz), u.b.x); }
    case 1u: {
      if (u.c.x > 1e-9) { let q = u.b.xyz - abs(p - u.a.xyz); return edge(min(q.x, min(q.y, q.z)), u.c.x); }
      // hard box: a = low corner, b = high corner
      return select(0.0, 1.0, all(p >= u.a.xyz) && all(p <= u.b.xyz));
    }
    case 2u: { return select(0.0, 1.0, u.ip.w == 1u || hashBits(i, u.ip.z) < u.ip.y); }
    case 3u: {
      let v = load(u.src.x, xy)[u.src.y];
      return edge(select(u.a.x - v, v - u.a.x, u.ip.w == 1u), u.a.y);
    }
    case 4u: {
      let px = i32(floor(p.x / u.a.x + u.a.y / 2.0));
      let py = i32(floor(u.a.z / 2.0 - p.y / u.a.x));
      if (px < 0 || py < 0 || px >= i32(u.a.y) || py >= i32(u.a.z)) { return 0.0; }
      let v = textureLoad(maskIn, vec2i(px, py), 0).r;
      if (u.a.w > 0.0) { return smooth01((v - 0.5) / u.a.w * 0.5 + 0.5); }
      return select(0.0, 1.0, v >= 0.5);
    }
    case 5u: {
      let t = load(u.src.x, xy);
      let lo = u.src.y;
      let n = vec3f(t[lo], t[lo + 1u], t[lo + 2u]);
      let l = length(n);
      if (l < 1e-9) { return 0.0; }
      return edge(dot(n, u.a.xyz) / l - u.a.w, u.b.x);
    }
    case 6u: { return select(0.0, 1.0, i % u.ip.y == 0u); }
    case 7u: { return edge(select(u.a.x - p.y, p.y - u.a.x, u.ip.w == 1u), u.a.y); }
    default: { return 0.0; }
  }
}

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  let width = u.head.z;
  if (g.x >= width) { return; }
  let i = g.y * width + g.x;
  if (i >= u.head.y) { return; }
  let r = rule(i, g.xy);
  var b = 0.0;
  if (u.src.z != 5u) { b = load(u.src.z, g.xy)[u.src.w]; }
  var v = r;
  switch u.ip.x {
    case 1u: { v = max(b, r); }
    case 2u: { v = b * (1.0 - r); }
    case 3u: { v = min(b, r); }
    default: {}
  }
  if (u.head.w == 1u) { v = 1.0 - v; }
  var t = load(u.out.x, g.xy);
  t[u.out.y] = v;
  textureStore(outTex, g.xy, t);
}`;

const RANGE_WGSL = /* wgsl */ `
struct R { count: u32, width: u32, sel: u32, lane: u32 }
@group(0) @binding(0) var<uniform> r: R;
${HEAD}
@group(0) @binding(6) var<storage, read_write> out: array<f32, 4>;
var<workgroup> lo: array<f32, 256>;
var<workgroup> hi: array<f32, 256>;
@compute @workgroup_size(256) fn main(@builtin(local_invocation_index) li: u32) {
  var a = 3.4e38; var b = -3.4e38;
  for (var i = li; i < r.count; i += 256u) {
    let v = load(r.sel, vec2u(i % r.width, i / r.width))[r.lane];
    if (v < a) { a = v; }
    if (v > b) { b = v; }
  }
  lo[li] = a; hi[li] = b;
  workgroupBarrier();
  for (var s = 128u; s > 0u; s = s >> 1u) {
    if (li < s) { lo[li] = min(lo[li], lo[li + s]); hi[li] = max(hi[li], hi[li + s]); }
    workgroupBarrier();
  }
  if (li == 0u) { out[0] = lo[0]; out[1] = hi[0]; }
}`;

const PREVIEW_WGSL = /* wgsl */ `
struct U { count: u32, width: u32, lane: u32, pad: u32, size: f32 }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var posIn: texture_2d<f32>;
@group(0) @binding(2) var pickIn: texture_2d<f32>;
@group(0) @binding(3) var posOut: texture_storage_2d<rgba32float, write>;
@group(0) @binding(4) var colOut: texture_storage_2d<rgba32float, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= u.width || g.y * u.width + g.x >= u.count) { return; }
  var p = textureLoad(posIn, g.xy, 0);
  let w = clamp(textureLoad(pickIn, g.xy, 0)[u.lane], 0.0, 1.0);
  p.w = select(p.w, u.size, u.size > 0.0) * (0.8 + 0.5 * w);
  textureStore(posOut, g.xy, p);
  textureStore(colOut, g.xy, vec4f(mix(vec3f(0.42, 0.42, 0.44), vec3f(0.31, 0.4, 0.95), w), 0.45 + 0.55 * w));
}`;

const pipes = new WeakMap<GPUDevice, Map<string, GPUComputePipeline>>();
function pipe(device: GPUDevice, label: string, code: string): GPUComputePipeline {
  let m = pipes.get(device);
  if (!m) pipes.set(device, (m = new Map()));
  let p = m.get(label);
  if (!p) m.set(label, (p = device.createComputePipeline({ label, layout: 'auto', compute: { module: device.createShaderModule({ label, code }), entryPoint: 'main' } })));
  return p;
}

function dispatch(device: GPUDevice, pipeline: GPUComputePipeline, entries: [number, GPUBindingResource][], x: number, y: number, label: string, after?: (e: GPUCommandEncoder) => void): void {
  const bg = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: entries.map(([binding, resource]) => ({ binding, resource })) });
  const enc = device.createCommandEncoder({ label });
  const pass = enc.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bg);
  pass.dispatchWorkgroups(x, y);
  pass.end();
  after?.(enc);
  device.queue.submit([enc.finish()]);
}

/** The textures in the order of the shaders' bindings 1 to 5 (the position texture stands in for the missing ones). */
function inputs(gpu: NodeGpu, pv: PointsValue): [number, GPUBindingResource][] {
  const g = pv.gpu!;
  return [g.pos, g.col, g.vel ?? g.pos, g.extra?.tex[0] ?? g.pos, g.extra?.tex[1] ?? g.pos].map((t, i) => [i + 1, gpu.view(t)]);
}

/** Smallest and largest number at one place of the points. */
async function rangeOf(gpu: NodeGpu, pv: PointsValue, [sel, lane]: [number, number]): Promise<[number, number]> {
  const device = gpu.device;
  const out = gpu.scratch(16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, 'points range');
  const ubo = gpu.scratch(16, GPUBufferUsage.UNIFORM, 'points range frame');
  const read = gpu.scratch(16, GPUBufferUsage.MAP_READ, 'points range read');
  try {
    device.queue.writeBuffer(ubo, 0, new Uint32Array([pv.count, pv.gpu!.width, sel, lane]));
    const p = pipe(device, 'points range', RANGE_WGSL);
    const used = inputs(gpu, pv);
    dispatch(device, p, [[0, { buffer: ubo, size: 16 }], ...used, [6, { buffer: out, size: 16 }]], 1, 1, 'points range', (e) => e.copyBufferToBuffer(out, 0, read, 0, 16));
    await settleGpu(device, read.mapAsync(GPUMapMode.READ, 0, 16));
    const f = new Float32Array(read.getMappedRange(0, 16).slice(0));
    read.unmap();
    return [f[0], f[1]];
  } finally {
    gpu.releaseScratch(out);
    gpu.releaseScratch(ubo);
    gpu.releaseScratch(read);
  }
}

const RULE_ID: Record<PickRule, number> = { ball: 0, box: 1, random: 2, value: 3, mask: 4, facing: 5, nth: 6, height: 7 };

export type GpuPickOptions = Omit<PickOptions, 'mask'> & { mask?: MaskValue | null };

/**
 * Group Points on the card, or null when the processor should do it (small cloud on the processor, no room for one more value, a pick
 * named like position / colour data). `preview`: the picture's points (previewOfPick), made on the card too.
 */
export async function selectPointsOnGpu(gpu: NodeGpu, raw: PointsValue, o: GpuPickOptions, wantPreview: boolean): Promise<{ points: PointsValue; preview: PointsValue | null } | null> {
  const name = o.name || SELECTED;
  if (raw.count <= 0 || isTextureValue(name)) return null;
  const onCardOnly = !!raw.gpu && raw.P.length < raw.count * 3;
  if (!onCardOnly && !fitsOnCard(raw)) return null;
  const planned = withPick(raw.gpu?.extra?.layout ?? [], name);
  // (a CPU cloud that is not on the card yet: check there is room before uploading it)
  if (onCardOnly || raw.gpu) {
    if (!planned) return null;
  } else if (Object.entries(raw.attrs).reduce((n, [k, a]) => n + (isTextureValue(k) || k === name ? 0 : a.size), 1) > MAX_EXTRA_TEXTURES * 4) return null;
  const pv = pointsForGpuOp(gpu, raw);
  if (!pv) return null;
  const g = pv.gpu!;
  const at = withPick(g.extra?.layout ?? [], name);
  if (!at) return null;

  const n = pv.count;
  const device = gpu.device;
  const soft = Math.max(0, Math.min(1, o.soft));
  const ip: [number, number, number, number] = [{ replace: 0, add: 1, subtract: 2, overlap: 3 }[o.how], 0, 0, 0];
  const a = [0, 0, 0, 0], b = [0, 0, 0, 0], c = [0, 0, 0, 0];
  let rule = RULE_ID[o.rule];
  let val: [number, number] = [5, 0];
  if (o.rule === 'ball' || o.rule === 'box' || o.rule === 'height') {
    const bb = await gpuPointsBounds(gpu, pv, true);
    const R = Math.max(bb.radius, 1e-6);
    const centre = [0, 1, 2].map((k) => bb.center[k] + o.centre[k] * R);
    if (o.rule === 'ball') {
      const r = Math.max(0, o.radius) * R;
      a.splice(0, 4, centre[0], centre[1], centre[2], r);
      b[0] = soft * r;
    } else if (o.rule === 'box') {
      const h = [0, 1, 2].map((k) => Math.max(0, o.box[k]) * R);
      const w = soft * Math.min(h[0], h[1], h[2]);
      c[0] = w;
      for (let k = 0; k < 3; k++) {
        a[k] = w > 1e-9 ? centre[k] : ceil32(centre[k] - h[k]);
        b[k] = w > 1e-9 ? h[k] : floor32(centre[k] + h[k]);
      }
    } else {
      const range = bb.max[1] - bb.min[1];
      const share = Math.min(1, Math.max(0, o.share));
      const cut = o.top ? bb.max[1] - share * range : bb.min[1] + share * range;
      a[0] = o.top ? ceil32(cut) : floor32(cut);
      a[1] = soft * range;
      ip[3] = o.top ? 1 : 0;
    }
  } else if (o.rule === 'random') {
    ip[1] = o.share > 0 && o.share < 1 ? Math.ceil(o.share * 4294967296) : 0;
    ip[2] = o.seed | 0;
    ip[3] = o.share >= 1 ? 1 : 0;
  } else if (o.rule === 'value') {
    val = source(pv, o.attr);
    if (val[0] === 5) rule = 8;
    else {
      let w = 0;
      if (soft > 0) {
        const [lo, hi] = await rangeOf(gpu, pv, val);
        w = soft * Math.max(hi - lo, 0);
      }
      a[0] = o.above ? ceil32(o.number) : floor32(o.number);
      a[1] = w;
      ip[3] = o.above ? 1 : 0;
    }
  } else if (o.rule === 'mask') {
    const m = o.mask;
    if (!m || m.width < 1 || m.height < 1) rule = 8;
    else a.splice(0, 4, 4 / m.width, m.width, m.height, soft);
  } else if (o.rule === 'facing') {
    const N = g.extra?.layout.find((l) => l.name === 'N');
    if (!N || N.size < 3) rule = 8;
    else {
      val = source(pv, 'N');
      const l = Math.hypot(...o.direction) || 1;
      const cut = Math.cos((Math.min(180, Math.max(0, o.spread)) * Math.PI) / 180);
      a.splice(0, 4, o.direction[0] / l, o.direction[1] / l, o.direction[2] / l, cut - 1e-6);
      b[0] = soft;
    }
  } else if (o.rule === 'nth') {
    ip[1] = Math.max(1, Math.round(o.every));
  }

  const before: [number, number] = o.how === 'replace' ? [5, 0] : source(pv, name);
  const tex = Math.floor(at.offset / 4);
  const oldTex = g.extra?.tex[tex];
  const rows = gpuPointsRows(n, g.width);
  const make = () => gpu.alloc(g.width, rows, 1, 'rgba32float').texture;
  const written = make();
  const list = [...(g.extra?.tex ?? [])];
  list[tex] = written;
  const ubo = gpu.scratch(112, GPUBufferUsage.UNIFORM, 'group points frame');
  const dummy = o.rule === 'mask' && o.mask ? null : gpu.alloc(1, 1, 1, 'rgba32float');
  try {
    const buf = new ArrayBuffer(112);
    new Uint32Array(buf, 0, 16).set([rule, n, g.width, o.flip ? 1 : 0, val[0], val[1], before[0], before[1], ...ip, oldTex ? 3 + tex : 5, at.offset % 4, 0, 0]);
    new Float32Array(buf, 64, 12).set([...a, ...b, ...c]);
    device.queue.writeBuffer(ubo, 0, buf);
    const mask = o.rule === 'mask' && o.mask ? o.mask.texture : dummy!.texture;
    dispatch(device, pipe(device, 'group points', PICK_WGSL), [[0, { buffer: ubo, size: 112 }], ...inputs(gpu, pv), [6, gpu.view(mask)], [7, gpu.view(written)]], Math.ceil(g.width / 8), Math.ceil(rows / 8), 'group points');
  } finally {
    gpu.releaseScratch(ubo);
    if (dummy) gpu.recycle(dummy);
  }

  const points: PointsValue = {
    kind: 'points', count: n, P: new Float32Array(0), attrs: {},
    gpu: { width: g.width, pos: g.pos, col: g.col, ...(g.vel ? { vel: g.vel } : {}), extra: { layout: at.layout, tex: list }, ...(g.made ? { made: g.made } : {}), cpuLike: true },
  };
  if (pv.tris) points.tris = pv.tris;
  if (pv.from) points.from = pv.from;
  if (!wantPreview) return { points, preview: null };

  const size = g.made?.includes('size') ? defaultPointSize(points, await gpuPointsBounds(gpu, points, true)) : 0;
  const pos = make(), col = make();
  const frame = gpu.scratch(32, GPUBufferUsage.UNIFORM, 'group points preview frame');
  try {
    const buf = new ArrayBuffer(32);
    new Uint32Array(buf, 0, 4).set([n, g.width, at.offset % 4, 0]);
    new Float32Array(buf, 16, 1)[0] = size;
    device.queue.writeBuffer(frame, 0, buf);
    dispatch(device, pipe(device, 'group points preview', PREVIEW_WGSL), [[0, { buffer: frame, size: 32 }], [1, gpu.view(g.pos)], [2, gpu.view(written)], [3, gpu.view(pos)], [4, gpu.view(col)]], Math.ceil(g.width / 8), Math.ceil(rows / 8), 'group points preview');
  } finally {
    gpu.releaseScratch(frame);
  }
  const preview: PointsValue = { kind: 'points', count: n, P: new Float32Array(0), attrs: {}, gpu: { width: g.width, pos, col, cpuLike: true } };
  if (points.from) preview.from = points.from;
  return { points, preview };
}
