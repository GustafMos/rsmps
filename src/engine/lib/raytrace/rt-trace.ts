/**
 * Raytraced 3D Scene, layer 1: the GPU tracer and its accumulation buffer.
 *
 *   createAccum(gpu, w, h)                 the sum buffer + two guide pictures of one picture size
 *   uploadScene(gpu, packed, prev?)        packed scene -> long-lived buffers; with `prev` only changed ranges are rewritten
 *   tracePasses(gpu, scene, frame, accum, fromPass, count, budgetMs)   adds passes into the sum buffer
 *   destroyAccum / destroyScene            free them (also on device loss: the Gpu forgets handles itself)
 *
 * A pass is one sample per pixel. It is dispatched tile by tile, one submit per tile, awaiting the queue between small groups of tiles
 * so a slow card never gets one long dispatch (watchdog). The tile edge adapts (halves when slow, doubles when fast) and lives on the scene.
 * The result in `accum` does not depend on the tile size, nor on how passes were split over calls: random numbers are hash(pixel, pass, seed).
 */
import type { NodeGpu, SkyValue } from '../../types';
import { cameraBasis } from '../gen-camera';
import { gasAtlasSampler } from '../gas/render';
import {
  RT_ACCUM_BYTES, RT_ATTR_BYTES, RT_COVER_BYTES, RT_GUIDE_ALBEDO_FORMAT, RT_GUIDE_NORMAL_DEPTH_FORMAT, RT_INST_BYTES, RT_MAT_BYTES, RT_MAX_BOUNCES, RT_MAX_PIXELS, RT_MAX_SPARKS, RT_MAX_VOLUMES, RT_VOLS_BYTES, RT_VOL_BYTES,
  RT_NODE_BYTES, RT_SKY_COLS, RT_SKY_ROWS, rtTextureSize, RT_TILE_FAST_MS, RT_TILE_MAX, RT_TILE_MIN, RT_TILE_SLOW_MS, RT_TILE_START, RT_TRI_BYTES,
  type RtFrame, type RtPacked, type RtVolume,
} from './rt-layout';
import { rtLayerKernel } from './rt-layers';
import { RtGpuError, rtDeviceLost, rtGuard } from './rt-guard';
import { RT_KERNEL, RT_UNIFORM_BYTES, RT_UNIFORM_FLOATS, RT_UNIFORM_TILE_AT } from './rt-wgsl';

export interface RtAccum {
  width: number;
  height: number;
  /** rgb sum (f32 x3) + brightness-squared sum per pixel, row-major, row 0 = top. */
  buffer: GPUBuffer;
  /** One f32 per pixel: the number of passes whose first segment ended on a surface (or on the Sky behind). Pass 0 overwrites, later passes add 1 or 0. */
  cover: GPUBuffer;
  /** rgb = first-hit normal, a = depth (0 = nothing hit). Written by pass 0. */
  normalDepth: GPUTexture;
  /** rgb = first-hit albedo, a = coverage. Written by pass 0. */
  albedo: GPUTexture;
  bytes: number;
}

type BufName = 'nodes' | 'tris' | 'attrs' | 'insts' | 'mats';
const BUF_NAMES: BufName[] = ['nodes', 'tris', 'attrs', 'insts', 'mats'];
const REC: Record<BufName, number> = { nodes: RT_NODE_BYTES, tris: RT_TRI_BYTES, attrs: RT_ATTR_BYTES, insts: RT_INST_BYTES, mats: RT_MAT_BYTES };
const COUNT: Record<BufName, (p: RtPacked) => number> = {
  nodes: (p) => p.nodeCount,
  tris: (p) => p.triCount,
  attrs: (p) => p.attrCount ?? p.triCount,
  insts: (p) => p.instCount,
  mats: (p) => p.matCount,
};

export interface RtScene {
  buffers: Record<BufName, GPUBuffer>;
  /** Bytes allocated per buffer (capacity; a rewrite that fits keeps the buffer). */
  capacity: Record<BufName, number>;
  /** Colour pictures, one layer each (always at least one layer so the binding exists; 1 x 1 x 1 when there are no pictures). */
  textures: GPUTexture;
  /** The 2d-array view of `textures`, made once. */
  texView: GPUTextureView;
  textureKey: string;
  /** 1 x 1 stand-in bound as the Sky when there is none. */
  noSky: GPUTexture;
  /** 1 x 1 stand-in for the Sky's table, and four zero floats for the fire lights, bound when there are none. */
  noTable: GPUTexture;
  noLights: GPUBuffer;
  /** 1 x 1 stand-in for the four gas atlases, bound when a box is not used. */
  noAtlas: GPUTexture;
  /** The packed scene this was made from (kept to find changed ranges next time; treat as immutable). */
  packed: RtPacked;
  /** Ray offset: 1e-4 of the scene size (at least 1e-4). */
  eps: number;
  /** Current tile edge (adapts). */
  tile: number;
  /** Bytes written to the GPU by the last uploadScene call. */
  bytesWritten: number;
  /** Tiles dispatched by the last tracePasses call. */
  tiles: number;
  /** Milliseconds one pass took in the last tracePasses call (call time / passes done), and how many tiles one pass was. */
  lastPassMs: number;
  lastPassTiles: number;
  /** True once a group of tiles has been timed on this card (before that every group is a single small tile). */
  calibrated?: boolean;
  /** True once destroyScene ran (or a newer scene took over its parts). */
  destroyed: boolean;
  /** Total GPU bytes held. */
  bytes: number;
}

export interface RtTraceOptions {
  /** Force this tile edge and never adapt (tests, export). */
  tile?: number;
  /** Where an earlier call cut the FIRST pass (see `stop`): it goes on from there. */
  resume?: { y: number; x: number; band: number } | null;
  /**
   * Filled in by the call, and the way to ask for a budget that can end INSIDE a pass: `y`, `x` and `band` say where the cut pass stands (rows above `y` and the
   * first `x` columns of the band `y` to `y + band` are traced; `band` 0 = the call ended on a whole pass), `ms` = milliseconds this call spent tracing,
   * `tiles` = tiles it traced. A cut pass is why a heavy scene (one pass = seconds) still answers within the budget.
   */
  stop?: { y: number; x: number; band: number; ms: number; tiles: number };
}

const f16Zero = new Uint16Array([0, 0, 0, 0]);

// ---------------------------------------------------------------- accumulation
export function createAccum(gpu: NodeGpu, width: number, height: number): RtAccum {
  if (width * height > RT_MAX_PIXELS) throw new Error('The raytraced picture is larger than 8.3 million pixels.');
  const bytes = width * height * RT_ACCUM_BYTES;
  const buffer = gpu.createBuffer(
    { label: 'rt-accum', size: Math.max(16, bytes), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST },
    'raytrace',
  );
  const tex = (label: string, format: GPUTextureFormat) =>
    gpu.createTexture(
      { label, size: { width, height }, format, usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC },
      'raytrace',
    );
  const cover = gpu.createBuffer(
    { label: 'rt-cover', size: Math.max(16, width * height * RT_COVER_BYTES), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST },
    'raytrace',
  );
  const normalDepth = tex('rt-guide-normal-depth', RT_GUIDE_NORMAL_DEPTH_FORMAT);
  const albedo = tex('rt-guide-albedo', RT_GUIDE_ALBEDO_FORMAT);
  return { width, height, buffer, cover, normalDepth, albedo, bytes: bytes + width * height * (RT_COVER_BYTES + 16) };
}

export function destroyAccum(gpu: NodeGpu, a: RtAccum): void {
  gpu.destroyBuffer(a.buffer);
  gpu.destroyBuffer(a.cover);
  gpu.destroyTexture(a.normalDepth);
  gpu.destroyTexture(a.albedo);
}

// ---------------------------------------------------------------- scene upload
function changedRuns(next: Float32Array, prev: Float32Array | null, n: number): [number, number][] {
  if (!prev) return n > 0 ? [[0, n]] : [];
  const GAP = 32; // words: two changes closer than this are one write
  const a = new Uint32Array(next.buffer, next.byteOffset, n);
  const m = Math.min(n, prev.length);
  const b = new Uint32Array(prev.buffer, prev.byteOffset, m);
  const runs: [number, number][] = [];
  let i = 0;
  while (i < m) {
    if (a[i] === b[i]) { i++; continue; }
    const s0 = i;
    let last = i;
    while (i < m && i - last <= GAP) {
      if (a[i] !== b[i]) last = i;
      i++;
    }
    runs.push([s0, last + 1]);
  }
  if (n > m) runs.push([m, n]);
  return runs;
}

export function uploadScene(gpu: NodeGpu, packed: RtPacked, prev?: RtScene | null): RtScene {
  const dev = gpu.device;
  const maxBinding = dev.limits.maxStorageBufferBindingSize;
  const buffers = {} as Record<BufName, GPUBuffer>;
  const capacity = {} as Record<BufName, number>;
  let bytesWritten = 0;
  let bytes = 0;
  for (const name of BUF_NAMES) {
    const need = Math.max(REC[name], COUNT[name](packed) * REC[name]);
    if (need > maxBinding) throw new Error('The scene is too large to trace on this graphics card.');
    const data = packed[name];
    const n = need / 4;
    const reuse = prev && prev.capacity[name] >= need && !prev.destroyed;
    let buf: GPUBuffer;
    if (reuse) {
      buf = prev!.buffers[name];
      // the very same array as last time (a moved part keeps the meshes): nothing to compare or copy
      const runs = data === prev!.packed[name] ? [] : changedRuns(data, prev!.packed[name], Math.min(n, data.length));
      for (const [s, e] of runs) {
        dev.queue.writeBuffer(buf, s * 4, data.buffer, data.byteOffset + s * 4, (e - s) * 4);
        bytesWritten += (e - s) * 4;
      }
      capacity[name] = prev!.capacity[name];
    } else {
      buf = gpu.createBuffer({ label: `rt-${name}`, size: need, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }, 'raytrace');
      const len = Math.min(n, data.length);
      if (len > 0) dev.queue.writeBuffer(buf, 0, data.buffer, data.byteOffset, len * 4);
      bytesWritten += len * 4;
      capacity[name] = need;
    }
    buffers[name] = buf;
    bytes += capacity[name];
  }
  // buffers that were replaced are freed now (the kept ones live on in the new scene)
  if (prev && !prev.destroyed) {
    for (const name of BUF_NAMES) if (prev.buffers[name] !== buffers[name]) gpu.destroyBuffer(prev.buffers[name]);
  }
  const textureKey = packed.textures.map((t) => `${t.layer}:${t.key}`).join('|');
  let textures: GPUTexture;
  let texView: GPUTextureView;
  if (prev && !prev.destroyed && prev.textureKey === textureKey) {
    textures = prev.textures;
    texView = prev.texView;
  } else {
    if (prev && !prev.destroyed) gpu.destroyTexture(prev.textures);
    textures = buildTextureArray(gpu, packed);
    texView = textures.createView({ dimension: '2d-array' });
  }
  const noSky = prev && !prev.destroyed ? prev.noSky : makeNoSky(gpu);
  const noTable = prev && !prev.destroyed ? prev.noTable : makeNoTable(gpu);
  const noLights = prev && !prev.destroyed ? prev.noLights : makeNoLights(gpu);
  const noAtlas = prev && !prev.destroyed ? prev.noAtlas : makeNoSky(gpu, 'rt-no-gas-atlas');
  bytes += packed.textures.length ? rtTextureSize(packed.textures.length) ** 2 * 4 * packed.textures.length + 8 : 12;
  if (prev) prev.destroyed = true; // its parts are now owned by the new scene
  const b = packed.bounds;
  const extent = Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2], 1);
  return { buffers, capacity, textures, texView, textureKey, noSky, noTable, noLights, noAtlas, packed, eps: 1e-4 * extent, tile: prev?.tile ?? RT_TILE_START, bytesWritten, tiles: 0, lastPassMs: 0, lastPassTiles: 0, bytes, destroyed: false };
}

function makeNoTable(gpu: NodeGpu): GPUTexture {
  const t = gpu.createTexture({ label: 'rt-no-sky-table', size: { width: 1, height: 1 }, format: 'r32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }, 'raytrace');
  gpu.device.queue.writeTexture({ texture: t }, new Float32Array([0]), { bytesPerRow: 4 }, { width: 1, height: 1 });
  return t;
}

function makeNoLights(gpu: NodeGpu): GPUBuffer {
  const b = gpu.createBuffer({ label: 'rt-no-lights', size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }, 'raytrace');
  gpu.device.queue.writeBuffer(b, 0, new Float32Array(4));
  return b;
}

function makeNoSky(gpu: NodeGpu, label = 'rt-no-sky'): GPUTexture {
  const t = gpu.createTexture({ label, size: { width: 1, height: 1 }, format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }, 'raytrace');
  gpu.device.queue.writeTexture({ texture: t }, f16Zero, { bytesPerRow: 8 }, { width: 1, height: 1 });
  return t;
}

/** All pictures into one array, at the size their number allows (resized with a pass, then copied into its layer). */
function buildTextureArray(gpu: NodeGpu, packed: RtPacked): GPUTexture {
  const none = packed.textures.length === 0;
  const layers = Math.max(1, packed.textures.length);
  const side = rtTextureSize(layers);
  const tex = gpu.createTexture(
    {
      label: 'rt-colour-pictures',
      size: { width: none ? 1 : side, height: none ? 1 : side, depthOrArrayLayers: layers },
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    },
    'raytrace',
  );
  if (packed.textures.length === 0) {
    gpu.device.queue.writeTexture({ texture: tex }, new Uint8Array([255, 255, 255, 255]), { bytesPerRow: 4 }, { width: 1, height: 1 });
    return tex;
  }
  for (const t of packed.textures) {
    const resized = gpu.pass({
      label: 'rt-resize-picture',
      format: 'rgba8unorm', // the pictures array is 8-bit and a copy needs equal formats: this pass is the convert
      size: { width: side, height: side, unit: 1 },
      textures: { src: t.image },
      wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0); }',
    });
    const enc = gpu.device.createCommandEncoder({ label: 'rt-copy-picture' });
    enc.copyTextureToTexture({ texture: resized.texture }, { texture: tex, origin: { x: 0, y: 0, z: t.layer } }, { width: side, height: side });
    gpu.device.queue.submit([enc.finish()]);
    gpu.recycle(resized);
  }
  return tex;
}

export function destroyScene(gpu: NodeGpu, s: RtScene): void {
  if (s.destroyed) return;
  s.destroyed = true;
  for (const name of BUF_NAMES) gpu.destroyBuffer(s.buffers[name]);
  gpu.destroyTexture(s.textures);
  gpu.destroyTexture(s.noSky);
  gpu.destroyTexture(s.noTable);
  gpu.destroyBuffer(s.noLights);
  gpu.destroyTexture(s.noAtlas);
}

// ---------------------------------------------------------------- tracing
/** The sun disc as seen in mirrors never gets smaller than this (the real sun is about half a degree wide), so shiny things show a highlight even at softness 0. */
const MIRROR_SUN_MIN_RADIUS = (0.25 * Math.PI) / 180;

function frameUniform(scene: RtScene, f: RtFrame): Float32Array<ArrayBuffer> {
  const out = new Float32Array(RT_UNIFORM_FLOATS);
  const cam = f.camera;
  const basis = cameraBasis(cam);
  const short = Math.min(f.width, f.height);
  const tanH = Math.tan((Math.min(179, Math.max(1, cam.fov)) * Math.PI) / 360);
  out.set([...basis.position, cam.projection === 'orthographic' ? 0 : 1], 0);
  out.set([...basis.right, tanH], 4);
  out.set([...basis.up, Math.max(0.001, cam.orthoSize) / 2], 8);
  out.set([...basis.forward, Math.max(0, f.lightClamp ?? 0)], 12);
  out.set([f.width / short, f.height / short, cam.shift[0] * 2, cam.shift[1] * 2], 16);
  const sd = f.sun.dir;
  const sl = Math.hypot(sd[0], sd[1], sd[2]) || 1;
  out.set([sd[0] / sl, sd[1] / sl, sd[2] / sl, scene.eps], 20);
  out.set([...f.sun.color, Math.tan(Math.max(0, f.sun.radius))], 24);
  const sky = f.sky;
  out.set([...sky.even, sky.texture ? sky.strength : 1], 28);
  out.set([Math.cos(sky.turn), Math.sin(sky.turn), sky.texture ? 1 : 0, sky.showBehind ? 1 : 0], 32);
  // yzw = the middle of the scene: the origin of the picture projection of Materials without UVs (raster centres it on the scene too)
  const b = scene.packed.bounds;
  out.set([Math.tan(Math.max(MIRROR_SUN_MIN_RADIUS, f.sun.radius)), (b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2], 36);
  const u = new Uint32Array(out.buffer);
  // the Sky's table is used only with a Sky picture; fire lights only when a list is bound
  if (sky.cdf && sky.texture) { u[40] = RT_SKY_COLS; u[41] = RT_SKY_ROWS + 1; }
  if (f.lights) u[42] = 1;
  if (f.aa) u[43] = 1;
  const t = RT_UNIFORM_TILE_AT;
  u[t + 4] = f.width;
  u[t + 5] = f.height;
  u[t + 8] = 0;
  u[t + 9] = f.seed >>> 0;
  u[t + 10] = scene.packed.tlasRoot;
  u[t + 11] = Math.max(1, Math.min(RT_MAX_BOUNCES, Math.floor(f.maxBounces ?? RT_MAX_BOUNCES)));
  return out;
}

/**
 * The gas uniform (RtVols). Boxes beyond RT_MAX_VOLUMES and sparks beyond RT_MAX_SPARKS are dropped; no boxes = head.x 0, and the kernel
 * then never reads anything else (the picture is the same bits as before gas existed).
 */
function volsUniform(f: RtFrame): { data: ArrayBuffer; boxes: RtVolume[] } {
  const data = new ArrayBuffer(RT_VOLS_BYTES);
  const fl = new Float32Array(data), u = new Uint32Array(data);
  const boxes = (f.volumes ?? []).slice(0, RT_MAX_VOLUMES);
  let nSpark = 0;
  boxes.forEach((b, i) => {
    const o = (16 + i * RT_VOL_BYTES) / 4;
    fl.set([...b.lo, b.cols], o);
    fl.set([...b.hi, b.time], o + 4);
    fl.set([b.nx, b.ny, b.nz, Math.max(1, b.steps)], o + 8);
    fl.set([...b.smoke, b.sigma], o + 12);
    fl.set([b.flameGain, b.fireSigma, b.detail, b.lightGain], o + 16);
    for (let k = 0; k < 4; k++) fl.set([...(b.flame[k] ?? b.flame[b.flame.length - 1] ?? [0, 0, 0]), 0], o + 20 + k * 4);
    const sparkAt = (16 + RT_MAX_VOLUMES * RT_VOL_BYTES) / 4;
    for (const sp of b.sparks ?? []) {
      if (nSpark >= RT_MAX_SPARKS) break;
      fl.set([sp.x, sp.y, sp.z, sp.r], sparkAt + nSpark * 8);
      fl.set([sp.heat, sp.b, i, 0], sparkAt + nSpark * 8 + 4);
      nSpark++;
    }
  });
  u[0] = boxes.length;
  u[1] = Math.max(1, Math.floor(f.volLaterSteps ?? 24));
  u[2] = Math.max(1, Math.floor(f.volShadowSteps ?? 16));
  u[3] = nSpark;
  return { data, boxes };
}

interface PipeState { pipeline: GPUComputePipeline | null; error: unknown; failed: boolean; promise: Promise<GPUComputePipeline> }
const pipes = new WeakMap<GPUDevice, PipeState>();
/** The kernel for scenes with layered materials (rt-layers.ts), built only when one is asked for. */
const layerPipes = new WeakMap<GPUDevice, PipeState>();

/**
 * The raytrace kernel is big: building it synchronously stalls the whole graphics process for seconds (and on some cards for so long
 * that the browser kills it). It is built with `createComputePipelineAsync`, once per device (a lost device is a new object, so it gets
 * its own), inside the fail-safe scopes; a refusal is remembered and thrown as an RtGpuError.
 */
export function rtPipeline(gpu: NodeGpu, layered = false): Promise<GPUComputePipeline> {
  const dev = gpu.device;
  const cache = layered ? layerPipes : pipes;
  let st = cache.get(dev);
  if (st?.failed) st = undefined; // a refused build is not kept for the next try (`rtPipelineReady` reports it first)
  if (!st) {
    const made: PipeState = { pipeline: null, error: undefined, failed: false, promise: undefined as unknown as Promise<GPUComputePipeline> };
    made.promise = rtGuard(dev, () => {
      const module = dev.createShaderModule({ label: 'raytrace', code: layered ? rtLayerKernel() : RT_KERNEL });
      return dev.createComputePipelineAsync({ label: 'raytrace', layout: 'auto', compute: { module, entryPoint: 'main' } });
    }).then(
      (p) => (made.pipeline = p),
      (err) => {
        made.failed = true;
        made.error = err;
        throw err;
      },
    );
    made.promise.catch(() => undefined); // read through `rtPipelineReady` / the awaiting caller, never "unhandled"
    cache.set(dev, (st = made));
  }
  return st.promise;
}

/** Forget the built kernel of a device (tests; a lost device needs nothing, it is a new object). */
export function rtPipelineForget(dev: GPUDevice): void {
  pipes.delete(dev);
  layerPipes.delete(dev);
}

/** The pipeline when it is built, null while it is still building (this starts the build); throws when the card refused it. */
export function rtPipelineReady(gpu: NodeGpu, layered = false): GPUComputePipeline | null {
  const cache = layered ? layerPipes : pipes;
  const old = cache.get(gpu.device);
  if (old?.failed) {
    cache.delete(gpu.device); // reported once: unticking Raytraced and ticking again builds it afresh
    throw old.error;
  }
  void rtPipeline(gpu, layered);
  return cache.get(gpu.device)!.pipeline;
}

/**
 * Add `count` passes (numbered fromPass ...) into the sum buffer. Pass 0 overwrites the sum, the cover and the guides, later ones add.
 * Stops early when `budgetMs` (> 0) has been used, always after a whole pass, and does at least one. Returns the passes done.
 * The tiles of a pass are made one row band at a time with the current tile edge, so the edge can change inside a pass (a slow card
 * does not run its first pass to the end at 256 px); the picture does not depend on any of it. `scene.lastPassMs` is left behind.
 */
export async function tracePasses(
  gpu: NodeGpu,
  scene: RtScene,
  frame: RtFrame,
  accum: RtAccum,
  fromPass: number,
  count: number,
  budgetMs: number,
  opts: RtTraceOptions = {},
): Promise<number> {
  if (frame.width !== accum.width || frame.height !== accum.height) throw new Error('The picture size does not match its accumulation buffer.');
  const dev = gpu.device;
  const data = frameUniform(scene, frame);
  const vols = volsUniform(frame);
  let ubo!: GPUBuffer;
  let vbo!: GPUBuffer;
  // pipeline, uniforms and bind group inside error scopes: a card that refuses the kernel gives an RtGpuError here, nothing uncaptured
  const pipeline = await rtPipeline(gpu, scene.packed.attrCount !== undefined); // compiled off the main stretch, once per device (see rtPipelineReady)
  const { bind } = await rtGuard(dev, () => {
  ubo = gpu.scratch(RT_UNIFORM_BYTES, GPUBufferUsage.UNIFORM, 'rt-frame');
  dev.queue.writeBuffer(ubo, 0, data);
  vbo = gpu.scratch(RT_VOLS_BYTES, GPUBufferUsage.UNIFORM, 'rt-gas');
  dev.queue.writeBuffer(vbo, 0, vols.data);
  const atlas = (i: number) => gpu.view(vols.boxes[i]?.atlas ?? scene.noAtlas);
  const skyTex = frame.sky.texture ?? scene.noSky;
  const bind = dev.createBindGroup({
    label: 'rt-bind',
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: ubo, size: RT_UNIFORM_BYTES } },
      { binding: 1, resource: { buffer: scene.buffers.nodes } },
      { binding: 2, resource: { buffer: scene.buffers.tris } },
      { binding: 3, resource: { buffer: scene.buffers.attrs } },
      { binding: 4, resource: { buffer: scene.buffers.insts } },
      { binding: 5, resource: { buffer: scene.buffers.mats } },
      { binding: 6, resource: { buffer: accum.buffer } },
      { binding: 7, resource: gpu.view(accum.normalDepth) },
      { binding: 8, resource: gpu.view(accum.albedo) },
      { binding: 9, resource: gpu.view(skyTex) },
      { binding: 10, resource: scene.texView },
      { binding: 11, resource: { buffer: accum.cover } },
      { binding: 12, resource: gpu.view(frame.sky.cdf && frame.sky.texture ? frame.sky.cdf : scene.noTable) },
      { binding: 13, resource: { buffer: frame.lights ?? scene.noLights } },
      { binding: 14, resource: { buffer: vbo, size: RT_VOLS_BYTES } },
      { binding: 15, resource: atlas(0) },
      { binding: 16, resource: atlas(1) },
      { binding: 17, resource: atlas(2) },
      { binding: 18, resource: atlas(3) },
      { binding: 19, resource: gasAtlasSampler(dev) },
    ],
  });
  return { bind };
  }).catch((err) => {
    if (ubo) gpu.releaseScratch(ubo);
    if (vbo) gpu.releaseScratch(vbo);
    throw err;
  });
  const fixed = opts.tile !== undefined;
  if (fixed) scene.tile = Math.max(1, Math.floor(opts.tile!));
  const W = frame.width;
  const H = frame.height;
  const tail = new Uint32Array(12); // tile (4), size (4), pass (4): the part of the uniform that changes per dispatch
  tail.set(new Uint32Array(data.buffer, RT_UNIFORM_TILE_AT * 4 + 16, 8), 4);
  const t0 = performance.now();
  let done = 0;
  let tiles = 0;
  let firstPassTiles = 0;
  const GROUP = 4;
  let cut: { y: number; x: number; band: number } | null = null;
  const from = opts.resume && opts.resume.band > 0 ? opts.resume : null;
  try {
    for (let k = 0; k < count; k++) {
      const pass = fromPass + k;
      const tilesBefore = tiles;
      for (let y = k === 0 && from ? Math.min(H, from.y) : 0; y < H; ) {
        const resumed = k === 0 && from !== null && y === from.y;
        const bandH = resumed ? Math.min(from!.band, H - y) : Math.min(scene.tile, H - y);
        let x = resumed ? Math.min(W, from!.x) : 0;
        while (x < W) {
          if (rtDeviceLost(dev)) throw new RtGpuError('the graphics card was reset', true);
          const tg = performance.now();
          let n = 0;
          // the first group on a card is ONE small tile: its time says how big the next ones may be (a watchdog reset needs one slow dispatch)
          const group = scene.calibrated ? GROUP : 1;
          await rtGuard(dev, () => {
            while (n < group && x < W) {
              const w = Math.min(scene.tile, W - x);
              tail.set([x, y, w, bandH], 0);
              tail[8] = pass;
              dev.queue.writeBuffer(ubo, RT_UNIFORM_TILE_AT * 4, tail);
              const enc = dev.createCommandEncoder({ label: 'rt-tile' });
              const cp = enc.beginComputePass({ label: 'rt-tile' });
              cp.setPipeline(pipeline);
              cp.setBindGroup(0, bind);
              cp.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(bandH / 8));
              cp.end();
              dev.queue.submit([enc.finish()]);
              tiles++;
              n++;
              x += w;
            }
          });
          await dev.queue.onSubmittedWorkDone();
          if (rtDeviceLost(dev)) throw new RtGpuError('the graphics card was reset', true);
          scene.calibrated = true;
          if (!fixed) {
            const per = (performance.now() - tg) / n;
            if (per > RT_TILE_SLOW_MS) scene.tile = Math.max(RT_TILE_MIN, Math.floor(scene.tile / 2));
            else if (per < RT_TILE_FAST_MS) scene.tile = Math.min(RT_TILE_MAX, scene.tile * 2);
          }
          // out of time between two groups of tiles: stop here, the rest of this pass is traced by the next call (the player asks again at once)
          if (opts.stop && budgetMs > 0 && performance.now() - t0 >= budgetMs && (x < W || y + bandH < H)) {
            cut = x < W ? { y, x, band: bandH } : { y: y + bandH, x: 0, band: Math.min(scene.tile, H - y - bandH) };
            break;
          }
        }
        if (cut) break;
        y += bandH;
      }
      if (cut) break;
      done++;
      if (done === 1) firstPassTiles = tiles - tilesBefore;
      if (budgetMs > 0 && performance.now() - t0 >= budgetMs) break;
    }
  } finally {
    const spent = performance.now() - t0;
    if (opts.stop) { opts.stop.y = cut?.y ?? 0; opts.stop.x = cut?.x ?? 0; opts.stop.band = cut?.band ?? 0; opts.stop.ms = spent; opts.stop.tiles = tiles; }
    scene.tiles = tiles;
    // no whole pass in this call (a cut one): the average over its tiles still tells how slow the card is
    scene.lastPassTiles = done > 0 ? firstPassTiles : tiles;
    scene.lastPassMs = done > 0 ? spent / done : spent;
    gpu.releaseScratch(ubo);
    gpu.releaseScratch(vbo);
  }
  return done;
}

// ---------------------------------------------------------------- the Sky's bright parts
const TABLE_WGSL = /* wgsl */ `
@group(0) @binding(0) var<uniform> pp: vec4<u32>; // x = mip level, y / z = its width / height
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> outT: array<f32>;
var<workgroup> rowSum: array<f32, ${RT_SKY_ROWS}>;
@compute @workgroup_size(${RT_SKY_ROWS})
fn main(@builtin(local_invocation_index) y: u32) {
  let PI = 3.14159265358979;
  let cl = cos((0.5 - (f32(y) + 0.5) / f32(${RT_SKY_ROWS})) * PI);
  let sy = min(u32((f32(y) + 0.5) / f32(${RT_SKY_ROWS}) * f32(pp.z)), pp.z - 1u);
  var run = 0.0;
  for (var x = 0u; x < ${RT_SKY_COLS}u; x = x + 1u) {
    let sx = min(u32((f32(x) + 0.5) / f32(${RT_SKY_COLS}) * f32(pp.y)), pp.y - 1u);
    // the kernel reads the picture smoothed, so a bright patch reaches a little past its edge: a texel counts at least a third of the brightest next to it
    var l = 0.0;
    var own = 0.0;
    for (var dy = -1; dy <= 1; dy = dy + 1) {
      for (var dx = -1; dx <= 1; dx = dx + 1) {
        let qx = (i32(sx) + dx + i32(pp.y)) % i32(pp.y);
        let qy = clamp(i32(sy) + dy, 0, i32(pp.z) - 1);
        let c = textureLoad(src, vec2<i32>(qx, qy), i32(pp.x)).rgb;
        let v = clamp(dot(c, vec3<f32>(0.2126, 0.7152, 0.0722)), 0.0, 1e30);
        if (dx == 0 && dy == 0) { own = v; }
        l = max(l, v);
      }
    }
    l = max(own, 0.3 * l);
    run = run + (l + 1e-6) * cl;
    outT[y * ${RT_SKY_COLS}u + x] = run;
  }
  for (var x = 0u; x < ${RT_SKY_COLS}u; x = x + 1u) {
    outT[y * ${RT_SKY_COLS}u + x] = select(outT[y * ${RT_SKY_COLS}u + x] / run, 1.0, x == ${RT_SKY_COLS - 1}u);
  }
  rowSum[y] = run;
  workgroupBarrier();
  if (y == 0u) {
    var total = 0.0;
    for (var j = 0u; j < ${RT_SKY_ROWS}u; j = j + 1u) { total = total + rowSum[j]; }
    var acc = 0.0;
    for (var j = 0u; j < ${RT_SKY_COLS}u; j = j + 1u) {
      if (j < ${RT_SKY_ROWS}u) { acc = acc + rowSum[j]; }
      outT[${RT_SKY_ROWS}u * ${RT_SKY_COLS}u + j] = select(acc / total, 1.0, j >= ${RT_SKY_ROWS - 1}u);
    }
  }
}
`;

const tables = new WeakMap<GPUDevice, Map<string, GPUTexture>>();
/** Tables kept at once: a sky made of a moving picture is a new one every frame. */
const MAX_TABLES = 12;

/**
 * The table of a Sky picture's bright parts: 128 x 65, r32float. Rows 0 to 63: the running sum across the row of the texels' brightness (weighted by the
 * sine of the height angle), ending in 1; row 64: the running sum over the rows (the first 64 numbers, ending in 1). Made on the graphics card from the
 * mip of the picture that is about 128 wide (nothing is read back), once per sky (`key`); the oldest are freed past a dozen, all by rtDispose.
 */
export async function skyTable(gpu: NodeGpu, sky: SkyValue): Promise<GPUTexture> {
  const dev = gpu.device;
  let per = tables.get(dev);
  if (!per) tables.set(dev, (per = new Map()));
  const have = per.get(sky.key);
  if (have) {
    per.delete(sky.key);
    per.set(sky.key, have);
    return have;
  }
  const level = Math.max(0, Math.min(Math.max(1, sky.mips) - 1, Math.round(Math.log2(Math.max(1, sky.width) / RT_SKY_COLS))));
  const w = Math.max(1, sky.width >> level), h = Math.max(1, sky.height >> level);
  const rows = RT_SKY_ROWS + 1;
  const buf = gpu.createBuffer({ label: 'rt-sky-table-sums', size: rows * RT_SKY_COLS * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }, 'raytrace');
  const ub = gpu.scratch(16, GPUBufferUsage.UNIFORM, 'rt-sky-table');
  dev.queue.writeBuffer(ub, 0, new Uint32Array([level, w, h, 0]));
  const tex = gpu.createTexture({ label: 'rt-sky-table', size: { width: RT_SKY_COLS, height: rows }, format: 'r32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }, 'raytrace');
  const pipe = gpu.computePipeline('raytrace sky table', TABLE_WGSL);
  const enc = dev.createCommandEncoder({ label: 'rt-sky-table' });
  const cp = enc.beginComputePass({ label: 'rt-sky-table' });
  cp.setPipeline(pipe);
  cp.setBindGroup(0, dev.createBindGroup({
    layout: pipe.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: ub, size: 16 } }, { binding: 1, resource: gpu.view(sky.texture) }, { binding: 2, resource: { buffer: buf } }],
  }));
  cp.dispatchWorkgroups(1);
  cp.end();
  enc.copyBufferToTexture({ buffer: buf, bytesPerRow: RT_SKY_COLS * 4 }, { texture: tex }, { width: RT_SKY_COLS, height: rows });
  dev.queue.submit([enc.finish()]);
  await dev.queue.onSubmittedWorkDone();
  gpu.releaseScratch(ub);
  gpu.destroyBuffer(buf);
  per.set(sky.key, tex);
  while (per.size > MAX_TABLES) {
    const old = per.keys().next().value as string;
    gpu.destroyTexture(per.get(old)!);
    per.delete(old);
  }
  return tex;
}

/** Frees the Sky tables made on this device (rtDispose calls it). */
export function disposeSkyTables(gpu: NodeGpu): void {
  const per = tables.get(gpu.device);
  if (!per) return;
  for (const t of per.values()) gpu.destroyTexture(t);
  tables.delete(gpu.device);
}
