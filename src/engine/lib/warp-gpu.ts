/**
 * Mesh Warp, the GPU part: draws the warped triangles of a picture with an own render pipeline (4x multisampled, so the edges of the
 * warped picture are smooth), plus optional guide lines. The result is an ordinary pooled image of the same size and precision a
 * `gpu.pass` would give (`gpu.alloc` follows the working precision of the project).
 */
import type { ImageValue, NodeGpu } from '../types';

const SAMPLES = 4;

const SHADER = /* wgsl */ `
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) loc: vec2f, @location(2) look: vec2f, @location(3) soft: vec2f };
@group(0) @binding(0) var smp: sampler;
@group(0) @binding(1) var src: texture_2d<f32>;
@vertex fn vs(@location(0) p: vec2f, @location(1) uv: vec2f, @location(2) loc: vec2f, @location(3) look: vec2f, @location(4) soft: vec2f) -> VOut {
  var o: VOut;
  o.pos = vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
  o.uv = uv;
  o.loc = loc;
  o.look = look;
  o.soft = soft;
  return o;
}
// look = (opacity, brightness); a negative brightness paints the surface plain white (Highlight)
@fragment fn fs(i: VOut) -> @location(0) vec4f {
  var cov = 1.0;
  if (i.soft.x > 0.0) { cov = min(cov, min(i.loc.x, 1.0 - i.loc.x) / i.soft.x); }
  if (i.soft.y > 0.0) { cov = min(cov, min(i.loc.y, 1.0 - i.loc.y) / i.soft.y); }
  cov = clamp(cov, 0.0, 1.0) * i.look.x;
  if (i.look.y < 0.0) { return vec4f(cov); }
  let c = textureSampleLevel(src, smp, i.uv, 0.0);
  return vec4f(c.rgb * i.look.y, c.a) * cov;
}
struct LOut { @builtin(position) pos: vec4f, @location(0) col: vec4f };
@vertex fn vsLine(@location(0) p: vec2f, @location(1) col: vec4f) -> LOut {
  var o: LOut;
  o.pos = vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
  o.col = col;
  return o;
}
@fragment fn fsLine(i: LOut) -> @location(0) vec4f { return i.col; }
`;

interface Pipes {
  tri: GPURenderPipeline;
  line: GPURenderPipeline;
  linear: GPUSampler;
}
const cache = new WeakMap<GPUDevice, Map<string, Pipes>>();

/** Floats per vertex of a surface's triangles (see lib/projection-map.ts): x, y, u, v, s, t, opacity, brightness, softS, softT. */
const TRI_FLOATS = 10;
/** Floats per vertex of a guide line: x, y, r, g, b, a. */
const LINE_FLOATS = 6;

function pipesFor(device: GPUDevice, format: GPUTextureFormat): Pipes {
  let byFormat = cache.get(device);
  if (!byFormat) cache.set(device, (byFormat = new Map()));
  let p = byFormat.get(format);
  if (!p) {
    const module = device.createShaderModule({ label: 'mesh-warp', code: SHADER });
    const blend: GPUBlendState = {
      color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
    };
    const multisample = { count: SAMPLES };
    const f32 = (n: number) => n * 4;
    const tri = device.createRenderPipeline({
      label: 'mesh-warp',
      layout: 'auto',
      vertex: {
        module,
        entryPoint: 'vs',
        buffers: [{
          arrayStride: f32(TRI_FLOATS),
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x2' },
            { shaderLocation: 1, offset: f32(2), format: 'float32x2' },
            { shaderLocation: 2, offset: f32(4), format: 'float32x2' },
            { shaderLocation: 3, offset: f32(6), format: 'float32x2' },
            { shaderLocation: 4, offset: f32(8), format: 'float32x2' },
          ],
        }],
      },
      fragment: { module, entryPoint: 'fs', targets: [{ format, blend }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      multisample,
    });
    const line = device.createRenderPipeline({
      label: 'mesh-warp-lines',
      layout: 'auto',
      vertex: {
        module,
        entryPoint: 'vsLine',
        buffers: [{ arrayStride: f32(LINE_FLOATS), attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }, { shaderLocation: 1, offset: 8, format: 'float32x4' }] }],
      },
      fragment: { module, entryPoint: 'fsLine', targets: [{ format, blend }] },
      primitive: { topology: 'line-list' },
      multisample,
    });
    p = { tri, line, linear: device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' }) };
    byFormat.set(format, p);
  }
  return p;
}

/** One thing to draw: `tri` (TRI_FLOATS per vertex, 3 vertices per triangle) sampling `src`. */
export interface SurfaceDraw {
  src: ImageValue;
  tri: Float32Array;
}

/**
 * The general drawing: every `draws` entry in order (later on top), then `lines` (x0, y0, x1, y1, r, g, b, a per segment) on top, in ONE
 * multisampled pass. `ground` is what the picture starts as (transparent or opaque black). The result is `width` x `height`.
 * The caller returns the image from its render (the engine's pool owns it).
 */
export function drawSurfaces(
  gpu: NodeGpu,
  size: { width: number; height: number; unit: ImageValue['unit'] },
  draws: SurfaceDraw[],
  lines: Float32Array | null,
  ground: 'transparent' | 'black' = 'transparent',
): ImageValue {
  const device = gpu.device;
  const out = gpu.alloc(size.width, size.height, size.unit);
  const format = out.texture.format;
  const pipes = pipesFor(device, format);
  const msaa = gpu.scratchTexture({ width: out.width, height: out.height, format, usage: GPUTextureUsage.RENDER_ATTACHMENT, sampleCount: SAMPLES, label: 'mesh-warp msaa' });
  const temp: GPUBuffer[] = [];
  try {
    const enc = device.createCommandEncoder({ label: 'mesh-warp' });
    const rp = enc.beginRenderPass({
      colorAttachments: [{ view: gpu.view(msaa), resolveTarget: gpu.view(out.texture), loadOp: 'clear', storeOp: 'discard', clearValue: ground === 'black' ? [0, 0, 0, 1] : [0, 0, 0, 0] }],
    });
    const drawable = draws.filter((d) => d.tri.length >= TRI_FLOATS * 3);
    if (drawable.length) {
      // one vertex buffer for all surfaces; each draw uses its own range
      const total = drawable.reduce((n, d) => n + d.tri.length, 0);
      const all = new Float32Array(total);
      let at = 0;
      for (const d of drawable) { all.set(d.tri, at); at += d.tri.length; }
      const vb = gpu.scratch(all.byteLength, GPUBufferUsage.VERTEX, 'mesh-warp vertices');
      temp.push(vb);
      device.queue.writeBuffer(vb, 0, all as unknown as BufferSource);
      rp.setPipeline(pipes.tri);
      rp.setVertexBuffer(0, vb, 0, all.byteLength);
      let first = 0;
      for (const d of drawable) {
        const n = d.tri.length / TRI_FLOATS;
        rp.setBindGroup(0, device.createBindGroup({ layout: pipes.tri.getBindGroupLayout(0), entries: [{ binding: 0, resource: pipes.linear }, { binding: 1, resource: gpu.view(d.src.texture) }] }));
        rp.draw(n, 1, first);
        first += n;
      }
    }
    if (lines && lines.length >= 8) {
      // segments carry one colour each: expand to two vertices of LINE_FLOATS
      const segs = lines.length / 8;
      const v = new Float32Array(segs * 2 * LINE_FLOATS);
      for (let i = 0; i < segs; i++) {
        const s = i * 8;
        const o = i * 2 * LINE_FLOATS;
        v.set([lines[s], lines[s + 1], lines[s + 4], lines[s + 5], lines[s + 6], lines[s + 7]], o);
        v.set([lines[s + 2], lines[s + 3], lines[s + 4], lines[s + 5], lines[s + 6], lines[s + 7]], o + LINE_FLOATS);
      }
      const lb = gpu.scratch(v.byteLength, GPUBufferUsage.VERTEX, 'mesh-warp lines');
      temp.push(lb);
      device.queue.writeBuffer(lb, 0, v as unknown as BufferSource);
      rp.setPipeline(pipes.line);
      rp.setVertexBuffer(0, lb, 0, v.byteLength);
      rp.draw(segs * 2);
    }
    rp.end();
    device.queue.submit([enc.finish()]);
  } finally {
    gpu.releaseScratchTexture(msaa);
    for (const b of temp) gpu.releaseScratch(b);
  }
  return out;
}

/**
 * Mesh Warp: draws `tri` (4 floats per vertex: x, y, u, v; see `tessellate`) sampling `src`, then `lines` (x, y pairs, line list) on top
 * in amber. Transparent outside the surface.
 */
export function drawMesh(gpu: NodeGpu, src: ImageValue, tri: Float32Array, lines: Float32Array | null): ImageValue {
  const n = tri.length / 4;
  const wide = new Float32Array(n * TRI_FLOATS);
  for (let i = 0; i < n; i++) {
    const o = i * TRI_FLOATS;
    wide.set([tri[i * 4], tri[i * 4 + 1], tri[i * 4 + 2], tri[i * 4 + 3], tri[i * 4 + 2], tri[i * 4 + 3], 1, 1, 0, 0], o);
  }
  let coloured: Float32Array | null = null;
  if (lines && lines.length >= 4) {
    const segs = lines.length / 4;
    coloured = new Float32Array(segs * 8);
    for (let i = 0; i < segs; i++) coloured.set([lines[i * 4], lines[i * 4 + 1], lines[i * 4 + 2], lines[i * 4 + 3], 1, 0.82, 0.29, 1], i * 8);
  }
  return drawSurfaces(gpu, src, [{ src, tri: wide }], coloured);
}
