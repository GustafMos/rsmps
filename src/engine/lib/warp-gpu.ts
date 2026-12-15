/**
 * Mesh Warp, the GPU part: draws the warped triangles of a picture with an own render pipeline (4x multisampled, so the edges of the
 * warped picture are smooth), plus optional guide lines. The result is an ordinary pooled image of the same size and precision a
 * `gpu.pass` would give (`gpu.alloc` follows the working precision of the project).
 */
import type { ImageValue, NodeGpu } from '../types';

const SAMPLES = 4;

const SHADER = /* wgsl */ `
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@group(0) @binding(0) var smp: sampler;
@group(0) @binding(1) var src: texture_2d<f32>;
@vertex fn vs(@location(0) p: vec2f, @location(1) uv: vec2f) -> VOut {
  var o: VOut;
  o.pos = vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
  o.uv = uv;
  return o;
}
@fragment fn fs(i: VOut) -> @location(0) vec4f { return textureSampleLevel(src, smp, i.uv, 0.0); }
@vertex fn vsLine(@location(0) p: vec2f) -> @builtin(position) vec4f { return vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0); }
@fragment fn fsLine() -> @location(0) vec4f { return vec4f(1.0, 0.82, 0.29, 1.0); }
`;

interface Pipes {
  tri: GPURenderPipeline;
  line: GPURenderPipeline;
  linear: GPUSampler;
}
const cache = new WeakMap<GPUDevice, Map<string, Pipes>>();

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
    const tri = device.createRenderPipeline({
      label: 'mesh-warp',
      layout: 'auto',
      vertex: {
        module,
        entryPoint: 'vs',
        buffers: [{ arrayStride: 16, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }, { shaderLocation: 1, offset: 8, format: 'float32x2' }] }],
      },
      fragment: { module, entryPoint: 'fs', targets: [{ format, blend }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      multisample,
    });
    const line = device.createRenderPipeline({
      label: 'mesh-warp-lines',
      layout: 'auto',
      vertex: { module, entryPoint: 'vsLine', buffers: [{ arrayStride: 8, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }] }] },
      fragment: { module, entryPoint: 'fsLine', targets: [{ format, blend }] },
      primitive: { topology: 'line-list' },
      multisample,
    });
    p = { tri, line, linear: device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' }) };
    byFormat.set(format, p);
  }
  return p;
}

/**
 * Draws `tri` (4 floats per vertex: x, y, u, v; see `tessellate`) sampling `src`, then `lines` (x, y pairs, line list) on top.
 * Transparent outside the surface. The caller returns the image from its render (the engine's pool owns it).
 */
export function drawMesh(gpu: NodeGpu, src: ImageValue, tri: Float32Array, lines: Float32Array | null): ImageValue {
  const device = gpu.device;
  const out = gpu.alloc(src.width, src.height, src.unit);
  const format = out.texture.format;
  const pipes = pipesFor(device, format);
  const msaa = gpu.scratchTexture({ width: out.width, height: out.height, format, usage: GPUTextureUsage.RENDER_ATTACHMENT, sampleCount: SAMPLES, label: 'mesh-warp msaa' });
  const temp: GPUBuffer[] = [];
  try {
    const enc = device.createCommandEncoder({ label: 'mesh-warp' });
    const rp = enc.beginRenderPass({
      colorAttachments: [{ view: gpu.view(msaa), resolveTarget: gpu.view(out.texture), loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 0] }],
    });
    if (tri.length >= 12) {
      const vb = gpu.scratch(tri.byteLength, GPUBufferUsage.VERTEX, 'mesh-warp vertices');
      temp.push(vb);
      device.queue.writeBuffer(vb, 0, tri as unknown as BufferSource);
      rp.setPipeline(pipes.tri);
      rp.setBindGroup(0, device.createBindGroup({ layout: pipes.tri.getBindGroupLayout(0), entries: [{ binding: 0, resource: pipes.linear }, { binding: 1, resource: gpu.view(src.texture) }] }));
      rp.setVertexBuffer(0, vb, 0, tri.byteLength);
      rp.draw(tri.length / 4);
    }
    if (lines && lines.length >= 4) {
      const lb = gpu.scratch(lines.byteLength, GPUBufferUsage.VERTEX, 'mesh-warp lines');
      temp.push(lb);
      device.queue.writeBuffer(lb, 0, lines as unknown as BufferSource);
      rp.setPipeline(pipes.line);
      rp.setVertexBuffer(0, lb, 0, lines.byteLength);
      rp.draw(lines.length / 2);
    }
    rp.end();
    device.queue.submit([enc.finish()]);
  } finally {
    gpu.releaseScratchTexture(msaa);
    for (const b of temp) gpu.releaseScratch(b);
  }
  return out;
}
