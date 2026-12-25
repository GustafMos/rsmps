/**
 * Small drawing helper for the "fall through pictures" nodes (Depth Flight, Cloud Tunnel): own render pipelines, one encoder per frame,
 * textures that are kept between frames, a tileable noise texture and a baked cloud puff.
 *
 * Everything here stays inside what a WebGL2 device can do (a live web page runs these shaders translated): render pipelines only, no
 * compute or storage, no vertex buffers (positions come from vertex_index / instance_index), uniform structs of vec4f only, every texture
 * sampled with ONE sampler (clamp `smp` or repeat `rep`), never a filtering sampler on a 32-bit float texture, no readback.
 */
import type { NodeGpu } from '../../types';

export type Tex = GPUTexture;

export interface PipeSpec {
  /** Unique name of the pipeline (cache key together with format and state). */
  key: string;
  code: string;
  vs: string;
  fs: string;
  format: GPUTextureFormat;
  /** How many textures the shader binds from binding 3 on. */
  textures: number;
  topology?: GPUPrimitiveTopology;
  /** Premultiplied "over". */
  blend?: boolean;
  /** Depth test against a depth24plus attachment; `write` says whether it stores. */
  depth?: { write: boolean } | null;
}

interface Pipe {
  pipeline: GPURenderPipeline;
  layout: GPUBindGroupLayout;
  textures: number;
}

interface DeviceCache {
  pipes: Map<string, Pipe>;
  clamp: GPUSampler;
  repeat: GPUSampler;
  /** Things made once per device (noise, puff, grids). */
  once: Map<string, unknown>;
  /** Things made from a picture, kept while the same picture comes back (least recently used thrown away). */
  kept: Map<string, { value: unknown; textures: Tex[] }>;
}

const caches = new WeakMap<GPUDevice, DeviceCache>();

/** Everything kept for this device is made again: the export found words that were not drawn yet when it was made. */
export function forgetKept(device: GPUDevice): void {
  const c = caches.get(device);
  c?.once.clear();
  c?.kept.clear();
}

function cacheOf(device: GPUDevice): DeviceCache {
  let c = caches.get(device);
  if (!c) {
    const filter = { magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' } as const;
    c = {
      pipes: new Map(),
      clamp: device.createSampler({ ...filter, addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' }),
      repeat: device.createSampler({ ...filter, addressModeU: 'repeat', addressModeV: 'repeat' }),
      once: new Map(),
      kept: new Map(),
    };
    caches.set(device, c);
  }
  return c;
}

export function pipe(gpu: NodeGpu, s: PipeSpec): Pipe {
  const c = cacheOf(gpu.device);
  const key = `${s.key}|${s.format}`;
  let p = c.pipes.get(key);
  if (p) return p;
  const device = gpu.device;
  const module = device.createShaderModule({ label: s.key, code: s.code });
  const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: both, buffer: { type: 'uniform' } },
      { binding: 1, visibility: both, sampler: { type: 'filtering' } },
      { binding: 2, visibility: both, sampler: { type: 'filtering' } },
      ...Array.from({ length: s.textures }, (_, i) => ({ binding: 3 + i, visibility: both, texture: { sampleType: 'float' as const } })),
    ],
  });
  const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
  const pipeline = device.createRenderPipeline({
    label: s.key,
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    vertex: { module, entryPoint: s.vs },
    fragment: { module, entryPoint: s.fs, targets: [{ format: s.format, ...(s.blend ? { blend: { color: over, alpha: over } } : {}) }] },
    primitive: { topology: s.topology ?? 'triangle-list', cullMode: 'none' },
    ...(s.depth ? { depthStencil: { format: 'depth24plus' as const, depthWriteEnabled: s.depth.write, depthCompare: 'less' as const } } : {}),
  });
  p = { pipeline, layout, textures: s.textures };
  c.pipes.set(key, p);
  return p;
}

export interface Target {
  texture: Tex;
  /** A single mip level (default: the whole texture's default view). */
  view?: GPUTextureView;
}

export interface Draw {
  pipe: Pipe;
  uniforms: Float32Array;
  textures: (Tex | GPUTextureView)[];
  verts: number;
  instances?: number;
  index?: GPUBuffer;
  /** Only this part of the target: left, top, width, height in whole pixels. */
  box?: [number, number, number, number];
}

/** One encoder for one node render. Uniform buffers are handed back after `submit`. */
export class Frame {
  private enc: GPUCommandEncoder;
  private ubos: GPUBuffer[] = [];
  private cache: DeviceCache;

  constructor(private gpu: NodeGpu) {
    this.cache = cacheOf(gpu.device);
    this.enc = gpu.device.createCommandEncoder({ label: 'fall' });
  }

  /** One render pass: `clear` (default) starts from transparent black; `depth` attaches (and clears) a depth buffer. */
  pass(target: Target, draws: Draw[], opts: { clear?: boolean; depth?: Tex | null; value?: number } = {}): void {
    const rp = this.enc.beginRenderPass({
      colorAttachments: [{ view: target.view ?? this.gpu.view(target.texture), loadOp: opts.clear === false ? 'load' : 'clear', storeOp: 'store', clearValue: opts.value === undefined ? [0, 0, 0, 0] : [opts.value, opts.value, opts.value, 1] }],
      ...(opts.depth ? { depthStencilAttachment: { view: this.gpu.view(opts.depth), depthClearValue: 1, depthLoadOp: 'clear' as const, depthStoreOp: 'store' as const } } : {}),
    });
    const device = this.gpu.device;
    for (const d of draws) {
      const ubo = this.gpu.scratch(d.uniforms.byteLength, GPUBufferUsage.UNIFORM, 'fall uniforms');
      this.ubos.push(ubo);
      device.queue.writeBuffer(ubo, 0, d.uniforms as unknown as BufferSource);
      const group = device.createBindGroup({
        layout: d.pipe.layout,
        entries: [
          { binding: 0, resource: { buffer: ubo, size: d.uniforms.byteLength } },
          { binding: 1, resource: this.cache.clamp },
          { binding: 2, resource: this.cache.repeat },
          ...d.textures.map((t, i) => ({ binding: 3 + i, resource: 'createView' in t ? this.gpu.view(t) : t })),
        ],
      });
      rp.setPipeline(d.pipe.pipeline);
      if (d.box) rp.setScissorRect(...d.box);
      rp.setBindGroup(0, group);
      if (d.index) {
        rp.setIndexBuffer(d.index, 'uint32');
        rp.drawIndexed(d.verts, d.instances ?? 1);
      } else rp.draw(d.verts, d.instances ?? 1);
    }
    rp.end();
  }

  /** A plain copy of a texture of the same size and format. */
  copy(from: Tex, to: Tex): void {
    this.enc.copyTextureToTexture({ texture: from }, { texture: to }, [to.width, to.height]);
  }

  submit(): void {
    this.gpu.device.queue.submit([this.enc.finish()]);
    for (const b of this.ubos) this.gpu.releaseScratch(b);
    this.ubos = [];
    this.enc = this.gpu.device.createCommandEncoder({ label: 'fall' });
  }
}

/** A depth buffer for one frame; give it back with `gpu.releaseScratchTexture`. */
export const depthBuffer = (gpu: NodeGpu, width: number, height: number): Tex => gpu.scratchTexture({ width, height, format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'fall depth' });

/** A texture that stays until thrown away, to render into and sample from. */
export function keptTexture(gpu: NodeGpu, width: number, height: number, format: GPUTextureFormat = 'rgba8unorm', mips = 1): Tex {
  return gpu.createTexture({ label: 'fall kept', size: [width, height], format, mipLevelCount: mips, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST }, 'fall');
}

export const mipCount = (w: number, h: number): number => Math.floor(Math.log2(Math.max(w, h))) + 1;

const FULL = /* wgsl */ `
struct U { a: vec4f }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@group(0) @binding(3) var src: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  return textureSampleLevel(src, smp, pos.xy * u.a.xy, 0.0);
}
`;

/** Fill every mip level of `texture` from the one above (level 0 must already hold the picture, submitted). */
export function buildMips(gpu: NodeGpu, frame: Frame, texture: Tex): void {
  const p = pipe(gpu, { key: 'fall mip', code: FULL, vs: 'vs', fs: 'fs', format: texture.format, textures: 1 });
  let w = texture.width;
  let h = texture.height;
  for (let level = 1; level < texture.mipLevelCount; level++) {
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
    frame.pass({ texture, view: texture.createView({ baseMipLevel: level, mipLevelCount: 1 }) }, [{ pipe: p, uniforms: new Float32Array([1 / w, 1 / h, 0, 0]), textures: [texture.createView({ baseMipLevel: level - 1, mipLevelCount: 1 })], verts: 3 }]);
  }
}

/** Copy (resample) `from` into level 0 of `to`. */
export function blit(gpu: NodeGpu, frame: Frame, from: Tex, to: Tex): void {
  const p = pipe(gpu, { key: 'fall mip', code: FULL, vs: 'vs', fs: 'fs', format: to.format, textures: 1 });
  frame.pass({ texture: to, view: to.createView({ baseMipLevel: 0, mipLevelCount: 1 }) }, [{ pipe: p, uniforms: new Float32Array([1 / to.width, 1 / to.height, 0, 0]), textures: [from.createView({ baseMipLevel: 0, mipLevelCount: 1 })], verts: 3 }]);
}

/** Made once per device. */
export function once<T>(gpu: NodeGpu, key: string, make: () => T): T {
  const c = cacheOf(gpu.device);
  let v = c.once.get(key) as T | undefined;
  if (v === undefined) c.once.set(key, (v = make()));
  return v;
}

/** Enough for a few such nodes side by side: fewer, and they push each other out and everything is made again every frame. */
const MAX_KEPT = 32;

/** Something made from pictures (textures), kept under `key` while it keeps being asked for. An empty key means: never reuse. */
export function kept<T>(gpu: NodeGpu, key: string, make: (own: (t: Tex) => Tex) => T): T {
  const c = cacheOf(gpu.device);
  const have = key ? c.kept.get(key) : undefined;
  if (have) {
    c.kept.delete(key);
    c.kept.set(key, have);
    return have.value as T;
  }
  const textures: Tex[] = [];
  const value = make((t) => (textures.push(t), t));
  c.kept.set(key || `once-${Math.random()}`, { value, textures });
  while (c.kept.size > MAX_KEPT) {
    const [k, old] = c.kept.entries().next().value as [string, { textures: Tex[] }];
    c.kept.delete(k);
    for (const t of old.textures) gpu.destroyTexture(t);
  }
  return value;
}

/** Index buffer of a grid of nx by ny cells; vertex k is at (k % (nx+1), k / (nx+1)). */
export function gridIndex(gpu: NodeGpu, nx: number, ny: number): { buffer: GPUBuffer; count: number } {
  return once(gpu, `grid ${nx}x${ny}`, () => {
    const idx = new Uint32Array(nx * ny * 6);
    let k = 0;
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const a = y * (nx + 1) + x;
        const b = a + 1;
        const c = a + nx + 1;
        const d = c + 1;
        idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
      }
    }
    const buffer = gpu.createBuffer({ label: 'fall grid', size: idx.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST }, 'fall');
    gpu.device.queue.writeBuffer(buffer, 0, idx);
    return { buffer, count: idx.length };
  });
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Tileable 256 x 256 noise: a flow (curl) in r g, two soft cloud layers in b and a. The same numbers on every device. */
export function noisePixels(n = 256): Uint8Array {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const layer = (cells: number): Float32Array => {
    const g = new Float32Array(cells * cells).map(rnd);
    const out = new Float32Array(n * n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const fx = (x / n) * cells;
        const fy = (y / n) * cells;
        const ix = fx | 0;
        const iy = fy | 0;
        let u = fx - ix;
        let v = fy - iy;
        u = u * u * u * (u * (u * 6 - 15) + 10);
        v = v * v * v * (v * (v * 6 - 15) + 10);
        const a = g[iy * cells + ix];
        const b = g[iy * cells + ((ix + 1) % cells)];
        const c = g[((iy + 1) % cells) * cells + ix];
        const d = g[((iy + 1) % cells) * cells + ((ix + 1) % cells)];
        out[y * n + x] = lerp(lerp(a, b, u), lerp(c, d, u), v);
      }
    }
    return out;
  };
  const fbm = (base: number, octaves: number): Float32Array => {
    const o = new Float32Array(n * n);
    let amp = 0.5;
    let total = 0;
    for (let k = 0; k < octaves; k++) {
      const l = layer(base << k);
      for (let i = 0; i < n * n; i++) o[i] += l[i] * amp;
      total += amp;
      amp *= 0.55;
    }
    for (let i = 0; i < n * n; i++) o[i] /= total;
    return o;
  };
  const pot = fbm(5, 3);
  const f1 = fbm(4, 5);
  const f2 = fbm(7, 5);
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const dx = pot[y * n + ((x + 1) % n)] - pot[y * n + ((x + n - 1) % n)];
      const dy = pot[((y + 1) % n) * n + x] - pot[((y + n - 1) % n) * n + x];
      data[i * 4] = clamp01(0.5 + dy * 9) * 255;
      data[i * 4 + 1] = clamp01(0.5 - dx * 9) * 255;
      data[i * 4 + 2] = clamp01((f1[i] - 0.5) * 1.7 + 0.5) * 255;
      data[i * 4 + 3] = clamp01((f2[i] - 0.5) * 1.8 + 0.5) * 255;
    }
  }
  return data;
}

export function noiseTexture(gpu: NodeGpu): Tex {
  return once(gpu, 'noise', () => {
    const n = 256;
    const t = keptTexture(gpu, n, n, 'rgba8unorm', mipCount(n, n));
    gpu.device.queue.writeTexture({ texture: t }, noisePixels(n) as unknown as BufferSource, { bytesPerRow: n * 4 }, [n, n]);
    const f = new Frame(gpu);
    buildMips(gpu, f, t);
    f.submit();
    return t;
  });
}

const PUFF = /* wgsl */ `
struct U { a: vec4f }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@group(0) @binding(3) var noise: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
fn dens(uv: vec2f) -> f32 {
  let w = vec2f(textureSampleLevel(noise, rep, uv * 0.42, 1.0).r, textureSampleLevel(noise, rep, uv * 0.42 + 0.37, 1.0).g) - 0.5;
  let q = uv - 0.5 + w * 0.13;
  let f = textureSampleLevel(noise, rep, uv * 0.8 + w * 0.12, 0.0).b * 0.68 + textureSampleLevel(noise, rep, uv * 1.7 + w * 0.2, 0.0).a * 0.32;
  let r = length(q) * 2.0;
  let body = 1.0 - smoothstep(0.0, 1.0, r + (0.55 - f) * 1.25);
  let fall = 1.0 - smoothstep(0.45, 1.0, length(uv - 0.5) * 2.0);
  return clamp(body * (0.3 + f * f * 1.6), 0.0, 1.0) * fall;
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy * u.a.xy;
  let d = dens(uv);
  let e = 0.05;
  let g = vec2f(dens(uv + vec2f(e, 0.0)) - dens(uv - vec2f(e, 0.0)), dens(uv + vec2f(0.0, e)) - dens(uv - vec2f(0.0, e)));
  return vec4f(d, clamp(0.5 - g.x * 1.1, 0.0, 1.0), clamp(0.5 - g.y * 1.1, 0.0, 1.0), 1.0);
}
`;

/** One soft cloud puff: density in r, its slope in g b. */
export function puffTexture(gpu: NodeGpu): Tex {
  return once(gpu, 'puff', () => {
    const noise = noiseTexture(gpu);
    const n = 384;
    const t = keptTexture(gpu, n, n, 'rgba8unorm', mipCount(n, n));
    const f = new Frame(gpu);
    const p = pipe(gpu, { key: 'fall puff', code: PUFF, vs: 'vs', fs: 'fs', format: 'rgba8unorm', textures: 1 });
    f.pass({ texture: t, view: t.createView({ baseMipLevel: 0, mipLevelCount: 1 }) }, [{ pipe: p, uniforms: new Float32Array([1 / n, 1 / n, 0, 0]), textures: [noise], verts: 3 }]);
    f.submit();
    buildMips(gpu, f, t);
    f.submit();
    return t;
  });
}

export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const mix = lerp;
export { clamp01 };
