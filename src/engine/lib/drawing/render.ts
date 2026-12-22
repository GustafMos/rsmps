/**
 * Draw node, the GPU part: stencil then cover in one multisampled pass. Per shape the triangles are marked in the stencil (a stroke
 * just sets it; a fill counts windings, or flips it for even-odd), then a quad over the shape blends the colour once where the stencil
 * is set and clears it. So a see-through stroke that crosses itself has one even tone. An eraser covers with destination-out.
 * Up to 1920x1080 it is drawn at double size and halved.
 */
import type { ImageValue, NodeGpu } from '../../types';
import type { Mesh, Shape } from './outline';

const SAMPLES = 4;
const SUPERSAMPLE_PIXELS = 1920 * 1080;
/** x, y, r, g, b, a per vertex of a cover quad. */
const COVER_FLOATS = 6;

const SHADER = /* wgsl */ `
struct VOut { @builtin(position) pos: vec4f, @location(0) col: vec4f };
@vertex fn vsMark(@location(0) p: vec2f) -> @builtin(position) vec4f { return vec4f(p, 0.0, 1.0); }
@fragment fn fsMark() -> @location(0) vec4f { return vec4f(0.0); }
@vertex fn vsCover(@location(0) p: vec2f, @location(1) col: vec4f) -> VOut { return VOut(vec4f(p, 0.0, 1.0), col); }
@fragment fn fsCover(i: VOut) -> @location(0) vec4f { return i.col; }
`;

type Pipes = Record<Shape['mode'] | 'over' | 'erase', GPURenderPipeline>;
const cache = new WeakMap<GPUDevice, Map<GPUTextureFormat, Pipes>>();

function pipesFor(device: GPUDevice, format: GPUTextureFormat): Pipes {
  let byFormat = cache.get(device);
  if (!byFormat) cache.set(device, (byFormat = new Map()));
  let pipes = byFormat.get(format);
  if (pipes) return pipes;
  const module = device.createShaderModule({ label: 'draw', code: SHADER });
  const make = (entry: 'Mark' | 'Cover', front: GPUStencilFaceState, back: GPUStencilFaceState, blend?: GPUBlendState) =>
    device.createRenderPipeline({
      label: 'draw',
      layout: 'auto',
      vertex: {
        module,
        entryPoint: `vs${entry}`,
        buffers: [
          entry === 'Mark'
            ? { arrayStride: 8, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }] }
            : { arrayStride: COVER_FLOATS * 4, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }, { shaderLocation: 1, offset: 8, format: 'float32x4' }] },
        ],
      },
      fragment: { module, entryPoint: `fs${entry}`, targets: [{ format, blend, writeMask: blend ? GPUColorWrite.ALL : 0 }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'stencil8', depthWriteEnabled: false, depthCompare: 'always', stencilFront: front, stencilBack: back },
      multisample: { count: SAMPLES },
    });
  const mark = (passOp: GPUStencilOperation, backOp = passOp) => make('Mark', { compare: 'always', passOp }, { compare: 'always', passOp: backOp });
  const cover = (src: GPUBlendFactor) => {
    const part: GPUBlendComponent = { srcFactor: src, dstFactor: 'one-minus-src-alpha', operation: 'add' };
    const face: GPUStencilFaceState = { compare: 'not-equal', passOp: 'zero' };
    return make('Cover', face, face, { color: part, alpha: part });
  };
  pipes = { stroke: mark('replace'), nonzero: mark('increment-wrap', 'decrement-wrap'), evenodd: mark('invert'), over: cover('one'), erase: cover('zero') };
  byFormat.set(format, pipes);
  return pipes;
}

/** Draws `mesh` (built in pixels of the `width` x `height` result) on a transparent picture. */
export function renderMesh(gpu: NodeGpu, size: { width: number; height: number; unit: number }, mesh: Mesh): ImageValue {
  const device = gpu.device;
  const { width, height, unit } = size;
  const limit = device.limits.maxTextureDimension2D;
  const scale = width * height <= SUPERSAMPLE_PIXELS && Math.max(width, height) * 2 <= limit ? 2 : 1;
  const out = gpu.alloc(width * scale, height * scale, unit);
  const format = out.texture.format;
  const pipes = pipesFor(device, format);
  const attachment = (f: GPUTextureFormat) => gpu.scratchTexture({ width: out.width, height: out.height, format: f, usage: GPUTextureUsage.RENDER_ATTACHMENT, sampleCount: SAMPLES, label: 'draw msaa' });
  const msaa = attachment(format);
  const stencil = attachment('stencil8');
  const temp: GPUBuffer[] = [];
  const upload = (data: Float32Array) => {
    if (data.byteLength > device.limits.maxBufferSize) throw new Error('This drawing has too much detail to draw at this size. Use fewer or shorter strokes.');
    const buffer = gpu.scratch(data.byteLength, GPUBufferUsage.VERTEX, 'draw vertices');
    temp.push(buffer);
    device.queue.writeBuffer(buffer, 0, data as Float32Array<ArrayBuffer>);
    return buffer;
  };
  try {
    const enc = device.createCommandEncoder({ label: 'draw' });
    const rp = enc.beginRenderPass({
      colorAttachments: [{ view: gpu.view(msaa), resolveTarget: gpu.view(out.texture), loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 0] }],
      depthStencilAttachment: { view: gpu.view(stencil), stencilLoadOp: 'clear', stencilStoreOp: 'discard', stencilClearValue: 0 },
    });
    if (mesh.shapes.length) {
      // pixels -> clip space
      const clipX = (x: number) => (x / width) * 2 - 1;
      const clipY = (y: number) => 1 - (y / height) * 2;
      const marks = new Float32Array(mesh.tri.length);
      for (let i = 0; i < marks.length; i += 2) {
        marks[i] = clipX(mesh.tri[i]);
        marks[i + 1] = clipY(mesh.tri[i + 1]);
      }
      const quads = new Float32Array(mesh.shapes.length * 6 * COVER_FLOATS);
      mesh.shapes.forEach(({ box, color: [r, g, b, a] }, s) => {
        const x0 = clipX(box[0] - 1);
        const y0 = clipY(box[1] - 1);
        const x1 = clipX(box[2] + 1);
        const y1 = clipY(box[3] + 1);
        [x0, y0, x1, y0, x0, y1, x0, y1, x1, y0, x1, y1].forEach((v, i, all) => {
          if (i % 2 === 0) quads.set([v, all[i + 1], r * a, g * a, b * a, a], s * 6 * COVER_FLOATS + (i / 2) * COVER_FLOATS);
        });
      });
      const markBuffer = upload(marks);
      const coverBuffer = upload(quads);
      mesh.shapes.forEach((shape, s) => {
        rp.setPipeline(pipes[shape.mode]);
        rp.setStencilReference(1);
        rp.setVertexBuffer(0, markBuffer);
        rp.draw(shape.count, 1, shape.first);
        rp.setPipeline(pipes[shape.erase ? 'erase' : 'over']);
        rp.setStencilReference(0);
        rp.setVertexBuffer(0, coverBuffer);
        rp.draw(6, 1, s * 6);
      });
    }
    rp.end();
    device.queue.submit([enc.finish()]);
  } finally {
    gpu.releaseScratchTexture(msaa);
    gpu.releaseScratchTexture(stencil);
    for (const b of temp) gpu.releaseScratch(b);
  }
  if (scale === 1) return out;
  // the middle of each pixel lies between four of the big one's: a linear sample is their average
  const half = gpu.pass({ label: 'draw-halve', size: { width, height, unit }, textures: { src: out }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0); }' });
  gpu.recycle(out);
  return half;
}
