/**
 * Mesh Warp 3D, the GPU part for a picture: draws the picture as a 3D sheet (a triangle mesh with uvs) through a camera with a real
 * depth buffer, so a sheet folded over itself shows the nearer part. Two-sided, the picture's own colours ("Unlit") or a soft light ("Lit"),
 * transparent ground, 4x multisampled, optional guide lines on top. Same sampling and premultiplied-alpha handling as Mesh Warp (lib/warp-gpu.ts),
 * so an untouched sheet seen through `sheetCamera` is the picture again.
 * Perspective and orthographic cameras are drawn; any other lens is drawn as perspective (the caller says so in a note).
 */
import type { CameraValue, ImageValue, NodeGpu } from '../types';
import { cameraBasis } from './gen-camera';

const SAMPLES = 4;
const DEPTH_FORMAT: GPUTextureFormat = 'depth32float';
const NEAR = 0.05;
const FAR = 2000;

const SHADER = /* wgsl */ `
struct Fr {
  camPos: vec4f, right: vec4f, up: vec4f, fwd: vec4f,   // xyz basis; right.w = tan(fov/2), up.w = ortho half size, camPos.w = 1 perspective / 0 orthographic
  view: vec4f,    // short/width, short/height, 2*shiftX, 2*shiftY
  depth: vec4f,   // near, far, lit (0 / 1), 0
};
@group(0) @binding(0) var<uniform> fr: Fr;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var src: texture_2d<f32>;
fn project(wp: vec3f) -> vec4f {
  let d = wp - fr.camPos.xyz;
  let v = vec3f(dot(d, fr.right.xyz), dot(d, fr.up.xyz), dot(d, fr.fwd.xyz));
  let near = fr.depth.x; let far = fr.depth.y;
  if (fr.camPos.w > 0.5) {
    return vec4f((v.x / fr.right.w + fr.view.z * v.z) * fr.view.x, (v.y / fr.right.w + fr.view.w * v.z) * fr.view.y, far * (v.z - near) / (far - near), v.z);
  }
  let h = fr.up.w;
  return vec4f((v.x / h + fr.view.z) * fr.view.x, (v.y / h + fr.view.w) * fr.view.y, (v.z - near) / (far - near), 1.0);
}
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) wpos: vec3f, @location(2) nrm: vec3f };
@vertex fn vs(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f) -> VOut {
  var o: VOut;
  o.pos = project(p);
  o.uv = uv;
  o.wpos = p;
  o.nrm = n;
  return o;
}
@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let c = textureSampleLevel(src, smp, i.uv, 0.0);
  if (c.a < 0.004) { discard; }
  var rgb = c.rgb;
  if (fr.depth.z > 0.5) {
    var n = normalize(i.nrm);
    let toCam = select(-fr.fwd.xyz, normalize(fr.camPos.xyz - i.wpos), fr.camPos.w > 0.5);
    if (dot(n, toCam) < 0.0) { n = -n; }
    let L = normalize(fr.right.xyz * -0.35 + fr.up.xyz * 0.55 - fr.fwd.xyz);
    rgb = rgb * (0.38 + 0.78 * max(dot(n, L), 0.0));
  }
  return vec4f(rgb, c.a);
}
struct LOut { @builtin(position) pos: vec4f, @location(0) col: vec4f };
@vertex fn vsLine(@location(0) p: vec3f, @location(1) col: vec4f) -> LOut {
  var o: LOut;
  o.pos = project(p);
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

function pipesFor(device: GPUDevice, format: GPUTextureFormat): Pipes {
  let byFormat = cache.get(device);
  if (!byFormat) cache.set(device, (byFormat = new Map()));
  let p = byFormat.get(format);
  if (!p) {
    const module = device.createShaderModule({ label: 'mesh-warp-3d', code: SHADER });
    const blend: GPUBlendState = {
      color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
    };
    const multisample = { count: SAMPLES };
    const tri = device.createRenderPipeline({
      label: 'mesh-warp-3d',
      layout: 'auto',
      vertex: {
        module,
        entryPoint: 'vs',
        buffers: [{ arrayStride: 32, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 2, offset: 24, format: 'float32x2' }] }],
      },
      fragment: { module, entryPoint: 'fs', targets: [{ format, blend }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'less' },
      multisample,
    });
    const line = device.createRenderPipeline({
      label: 'mesh-warp-3d-lines',
      layout: 'auto',
      vertex: { module, entryPoint: 'vsLine', buffers: [{ arrayStride: 28, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x4' }] }] },
      fragment: { module, entryPoint: 'fsLine', targets: [{ format, blend }] },
      primitive: { topology: 'line-list' },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'always' },
      multisample,
    });
    p = { tri, line, linear: device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' }) };
    byFormat.set(format, p);
  }
  return p;
}

/**
 * The built-in camera of a sheet: in front of the picture (on -z), looking at its middle, perspective with field of view `fov` over the
 * SHORTER side of the frame, placed so the flat sheet (`sheetWidth` wide, `sheetHeight` tall, at z = 0) exactly fills the frame:
 * distance = (shorter side of the sheet / 2) / tan(fov / 2).
 */
export function sheetCamera(sheetWidth: number, sheetHeight: number, fov: number): CameraValue {
  const t = Math.tan((Math.min(179, Math.max(1, fov)) * Math.PI) / 360);
  const dist = Math.min(sheetWidth, sheetHeight) / 2 / t;
  return { kind: 'camera', projection: 'perspective', fov, orthoSize: 2, position: [0, 0, -dist], target: [0, 0, 0], roll: 0, shift: [0, 0] };
}

export interface SheetDraw {
  src: ImageValue;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

export interface SheetOptions {
  lit: boolean;
  /** Line list x0 y0 z0 x1 y1 z1 per segment, drawn over everything in amber. */
  lines?: Float32Array | null;
}

/** Draws the sheet through `camera` into a new picture of `size` (transparent ground). The caller returns the image from its render. */
export function drawSheet(gpu: NodeGpu, size: { width: number; height: number; unit: number }, camera: CameraValue, sheet: SheetDraw, opts: SheetOptions): ImageValue {
  const device = gpu.device;
  const out = gpu.alloc(size.width, size.height, size.unit);
  const pipes = pipesFor(device, out.texture.format);
  const usage = GPUTextureUsage.RENDER_ATTACHMENT;
  const msaa = gpu.scratchTexture({ width: out.width, height: out.height, format: out.texture.format, usage, sampleCount: SAMPLES, label: 'mesh-warp-3d msaa' });
  const depth = gpu.scratchTexture({ width: out.width, height: out.height, format: DEPTH_FORMAT, usage, sampleCount: SAMPLES, label: 'mesh-warp-3d depth' });
  const temp: GPUBuffer[] = [];
  try {
    const b = cameraBasis(camera);
    const short = Math.min(out.width, out.height);
    const ortho = camera.projection === 'orthographic';
    const tanH = Math.tan((Math.min(179, Math.max(1, camera.fov)) * Math.PI) / 360);
    const half = Math.max(0.001, camera.orthoSize) / 2;
    const u = new Float32Array([
      ...b.position, ortho ? 0 : 1,
      ...b.right, tanH,
      ...b.up, half,
      ...b.forward, 0,
      short / out.width, short / out.height, camera.shift[0] * 2, camera.shift[1] * 2,
      NEAR, FAR, opts.lit ? 1 : 0, 0,
    ]);
    const ub = gpu.scratch(u.byteLength, GPUBufferUsage.UNIFORM, 'mesh-warp-3d uniforms');
    temp.push(ub);
    device.queue.writeBuffer(ub, 0, u as unknown as BufferSource);

    const n = sheet.positions.length / 3;
    const vtx = new Float32Array(n * 8);
    for (let i = 0; i < n; i++) {
      vtx.set(sheet.positions.subarray(i * 3, i * 3 + 3), i * 8);
      vtx.set(sheet.normals.subarray(i * 3, i * 3 + 3), i * 8 + 3);
      vtx.set(sheet.uvs.subarray(i * 2, i * 2 + 2), i * 8 + 6);
    }
    const vb = gpu.scratch(vtx.byteLength, GPUBufferUsage.VERTEX, 'mesh-warp-3d vertices');
    const ib = gpu.scratch(sheet.indices.byteLength, GPUBufferUsage.INDEX, 'mesh-warp-3d indices');
    temp.push(vb, ib);
    device.queue.writeBuffer(vb, 0, vtx as unknown as BufferSource);
    device.queue.writeBuffer(ib, 0, sheet.indices as unknown as BufferSource);

    const enc = device.createCommandEncoder({ label: 'mesh-warp-3d' });
    const rp = enc.beginRenderPass({
      colorAttachments: [{ view: gpu.view(msaa), resolveTarget: gpu.view(out.texture), loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 0] }],
      depthStencilAttachment: { view: gpu.view(depth), depthLoadOp: 'clear', depthStoreOp: 'discard', depthClearValue: 1 },
    });
    rp.setPipeline(pipes.tri);
    rp.setBindGroup(0, device.createBindGroup({ layout: pipes.tri.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: ub } }, { binding: 1, resource: pipes.linear }, { binding: 2, resource: gpu.view(sheet.src.texture) }] }));
    rp.setVertexBuffer(0, vb, 0, vtx.byteLength);
    rp.setIndexBuffer(ib, 'uint32', 0, sheet.indices.byteLength);
    rp.drawIndexed(sheet.indices.length);

    const lines = opts.lines;
    if (lines && lines.length >= 6) {
      const segs = lines.length / 6;
      const v = new Float32Array(segs * 2 * 7);
      for (let i = 0; i < segs; i++) {
        v.set([lines[i * 6], lines[i * 6 + 1], lines[i * 6 + 2], 1, 0.82, 0.29, 1], i * 14);
        v.set([lines[i * 6 + 3], lines[i * 6 + 4], lines[i * 6 + 5], 1, 0.82, 0.29, 1], i * 14 + 7);
      }
      const lb = gpu.scratch(v.byteLength, GPUBufferUsage.VERTEX, 'mesh-warp-3d lines');
      temp.push(lb);
      device.queue.writeBuffer(lb, 0, v as unknown as BufferSource);
      rp.setPipeline(pipes.line);
      rp.setBindGroup(0, device.createBindGroup({ layout: pipes.line.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: ub } }] }));
      rp.setVertexBuffer(0, lb, 0, v.byteLength);
      rp.draw(segs * 2);
    }
    rp.end();
    device.queue.submit([enc.finish()]);
  } finally {
    gpu.releaseScratchTexture(msaa);
    gpu.releaseScratchTexture(depth);
    for (const x of temp) gpu.releaseScratch(x);
  }
  return out;
}
