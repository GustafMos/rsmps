/**
 * Falling snow (node `snow-3d`): flakes in a box of the world that stands in front of the camera. Every flake is a pure function of its
 * number and the time (no simulation, no memory), so export and scrubbing agree. The box follows the camera but the flakes do not: a
 * flake keeps its place in the world and only comes round from the other side when it leaves the box. One instanced draw.
 */
import type { CameraValue, ImageValue, NodeGpu } from '../types';
import { cameraBasis } from './gen-camera';
import { cameraRays } from './node-camera';

export interface SnowLook {
  count: number;
  /** Diameter in scene units. */
  size: number;
  /** Scene units per second. */
  fall: number;
  wind: number;
  swirl: number;
  seed: number;
  /** Side of the box. */
  box: number;
  hard: boolean;
  color: number[];
  opacity: number;
}

const DRAW = /* wgsl */ `
struct U {
  pos: vec3f, t: f32,
  right: vec3f, ortho: f32,
  up: vec3f, tanHalf: f32,
  fwd: vec3f, time: f32,
  shift: vec2f, size: vec2f,
  flake: f32, fall: f32, wind: f32, swirl: f32,
  seed: f32, box: f32, hard: f32, opacity: f32,
  hasDepth: f32,
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var depthTex: texture_2d<f32>;

fn hash(n: u32) -> f32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return f32((x >> 22u) ^ x) / 4294967295.0;
}

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) local: vec2f,                          // pixels from the flake's middle
  @location(1) @interpolate(flat) shape: vec4f,       // radius, alpha, distance from the camera, brightness
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> Out {
  var o: Out;
  o.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  let k = ii * 8u + u32(u.seed) * 7919u;
  let base = vec3f(hash(k), hash(k + 1u), hash(k + 2u)) * u.box;
  let own = hash(k + 3u);
  let vel = vec3f(u.wind, -u.fall * (0.7 + 0.6 * own), u.wind * 0.3);
  let ph = hash(k + 4u) * 6.2831853;
  let fq = 0.6 + 1.2 * hash(k + 5u);
  let sway = vec3f(sin(u.time * fq + ph), 0.25 * sin(u.time * fq * 1.7 + ph * 2.0), cos(u.time * fq * 0.8 + ph)) * u.swirl * 0.25;
  let center = u.pos + u.fwd * u.box * 0.5;
  let p = center + (fract((base + vel * u.time + sway - center) / u.box + 0.5) - 0.5) * u.box;
  let r = p - u.pos;
  let v = vec3f(dot(r, u.right), dot(r, u.up), dot(r, u.fwd));
  if (v.z < 0.05) { return o; }
  let w = select(v.z, 1.0, u.ortho > 0.5);
  let short = min(u.size.x, u.size.y);
  let ndc = (v.xy / (u.tanHalf * w) + 2.0 * u.shift) * short / u.size;
  let px = (ndc * vec2f(0.5, -0.5) + 0.5) * u.size;
  var rad = u.flake * (0.6 + 0.8 * hash(k + 6u)) * 0.5 * short / (2.0 * u.tanHalf * w);
  var alpha = u.opacity;
  // flakes right at the lens fade away instead of covering the picture
  alpha *= smoothstep(0.1, 0.6 + u.box * 0.05, v.z) * (1.0 - smoothstep(0.8, 1.0, length(p - center) / (u.box * 0.5)) * 0.5);
  rad = min(rad, short * 0.03);
  var half = rad + 1.0;
  var at = px;
  if (u.hard > 0.5) {
    let side = max(1.0, round(rad * 2.0));
    alpha *= clamp(rad * 2.0, 0.3, 1.0);
    rad = side * 0.5;
    at = floor(px - rad + 0.5) + rad;
    half = rad;
  } else if (rad < 0.7) {
    alpha *= max(rad / 0.7, 0.3);
    rad = 0.7;
    half = rad + 1.0;
  }
  let corner = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1))[vi];
  let q = at + corner * half;
  o.clip = vec4f(q.x / u.size.x * 2.0 - 1.0, 1.0 - q.y / u.size.y * 2.0, 0.0, 1.0);
  o.local = corner * half;
  o.shape = vec4f(rad, alpha, select(length(r), v.z, u.ortho > 0.5), 0.75 + 0.25 * hash(k + 7u));
  return o;
}

@fragment
fn fs(in: Out) -> @location(0) vec4f {
  var a = in.shape.y;
  if (u.hard < 0.5) { a *= 1.0 - smoothstep(in.shape.x * 0.35, in.shape.x + 0.5, length(in.local)); }
  if (u.hasDepth > 0.5) {
    let dims = vec2f(textureDimensions(depthTex));
    let s = textureLoad(depthTex, vec2i(min(in.clip.xy / u.size * dims, dims - 1.0)), 0);
    if (s.a > 0.5 && in.shape.z > s.r) { discard; }
  }
  return vec4f(vec3f(in.shape.w) * a, a);
}
`;

const pipes = new WeakMap<GPUDevice, GPURenderPipeline>();

/** The flakes alone: rgb = brightness times coverage (premultiplied), a = coverage. `depth` is a 3D Scene's Depth (distance, alpha 0 = nothing). */
export function drawSnow(gpu: NodeGpu, size: { width: number; height: number; unit: number }, camera: CameraValue, depth: ImageValue | null, look: SnowLook, time: number): ImageValue {
  const device = gpu.device;
  const out = gpu.alloc(size.width, size.height, size.unit, 'rgba8unorm');
  let pipe = pipes.get(device);
  if (!pipe) {
    const module = device.createShaderModule({ label: 'snow', code: DRAW });
    const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
    pipes.set(device, (pipe = device.createRenderPipeline({ label: 'snow', layout: 'auto', vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm', blend: { color: over, alpha: over } }] } })));
  }
  const b = cameraBasis(camera);
  const rays = cameraRays(camera, size.width, size.height);
  const tanHalf = (Math.hypot(...(rays.up as [number, number, number])) * Math.min(size.width, size.height)) / size.height;
  const data = new Float32Array([
    ...b.position, 0,
    ...b.right, rays.ortho ? 1 : 0,
    ...b.up, tanHalf,
    ...b.forward, time,
    camera.shift[0], camera.shift[1], size.width, size.height,
    look.size, look.fall, look.wind, look.swirl,
    look.seed, Math.max(0.5, look.box), look.hard ? 1 : 0, look.opacity,
    depth ? 1 : 0, 0, 0, 0,
  ]);
  const buf = gpu.scratch(data.byteLength, GPUBufferUsage.UNIFORM, 'snow');
  device.queue.writeBuffer(buf, 0, data);
  const none = gpu.scratchTexture({ width: 1, height: 1, format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING, label: 'snow no depth' });
  const enc = device.createCommandEncoder({ label: 'snow' });
  const pass = enc.beginRenderPass({ colorAttachments: [{ view: gpu.view(out.texture), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
  if (look.count > 0) {
    pass.setPipeline(pipe);
    pass.setBindGroup(0, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: buf, size: data.byteLength } }, { binding: 1, resource: gpu.view(depth ? depth.texture : none) }] }));
    pass.draw(6, Math.round(look.count));
  }
  pass.end();
  device.queue.submit([enc.finish()]);
  return out;
}
