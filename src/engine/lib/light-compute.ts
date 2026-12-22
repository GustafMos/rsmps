/**
 * One compute pass that reads a packed light set (lib/lights.ts): `gpu.pass` has no storage buffers. The shader declares, in this order,
 * binding 0 `var<uniform> u`, binding 1 `var<storage, read> lamps: array<vec4f>`, then the textures read, then the textures written;
 * every one of them must be used (the layout is automatic). Workgroup size 8 x 8 over `size`.
 */
import type { NodeGpu } from '../types';

export interface LightComputeSpec {
  label: string;
  code: string;
  uniforms: Float32Array<ArrayBuffer>;
  lamps: Float32Array<ArrayBuffer>;
  textures: readonly { texture: GPUTexture }[];
  outputs: readonly { texture: GPUTexture }[];
  size: { width: number; height: number };
}

export function lightCompute(gpu: NodeGpu, s: LightComputeSpec): void {
  const device = gpu.device;
  const pipeline = gpu.computePipeline(s.label, s.code);
  const ubo = gpu.scratch(s.uniforms.byteLength, GPUBufferUsage.UNIFORM, `${s.label} uniforms`);
  const lamps = gpu.scratch(s.lamps.byteLength, GPUBufferUsage.STORAGE, `${s.label} lamps`);
  device.queue.writeBuffer(ubo, 0, s.uniforms);
  device.queue.writeBuffer(lamps, 0, s.lamps);
  const views = [...s.textures, ...s.outputs].map((t) => gpu.view(t.texture));
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: ubo, size: s.uniforms.byteLength } },
      { binding: 1, resource: { buffer: lamps, size: s.lamps.byteLength } },
      ...views.map((v, i) => ({ binding: 2 + i, resource: v })),
    ],
  });
  const enc = device.createCommandEncoder({ label: s.label });
  const pass = enc.beginComputePass({ label: s.label });
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, group);
  pass.dispatchWorkgroups(Math.ceil(s.size.width / 8), Math.ceil(s.size.height / 8));
  pass.end();
  device.queue.submit([enc.finish()]);
  gpu.releaseScratch(ubo);
  gpu.releaseScratch(lamps);
}
