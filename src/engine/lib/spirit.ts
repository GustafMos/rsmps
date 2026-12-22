/**
 * A figure of little stars that rises out of a body (node `spirit`). The stars sit evenly on the surface of a shape; everything about
 * them is a function of their number and the time. They are drawn as additive sprites and laid over the picture so that light can never
 * pass white.
 */
import type { CameraValue, ImageValue, ModelValue, NodeGpu, Vec3 } from '../types';
import { cameraBasis } from './gen-camera';
import { chance } from './flat-mesh';
import { cameraRays } from './node-camera';

export interface SpiritSettings {
  start: number;
  rise: number;
  seconds: number;
  color: number[];
  stars: number;
  size: number;
  twinkle: number;
  drift: number;
  ghosts: number;
  fade: number;
  glow: number;
  seed: number;
}

/** Points spread evenly by area over a model's surface, in the scene. */
export interface Shape {
  points: Float32Array;
  centre: Vec3;
  /** Unit vector from its feet to its head. */
  up: Vec3;
  height: number;
}

const place = (m: readonly number[], p: ArrayLike<number>, i: number): Vec3 => [0, 1, 2].map((r) => m[r] * p[i * 3] + m[4 + r] * p[i * 3 + 1] + m[8 + r] * p[i * 3 + 2] + m[12 + r]) as Vec3;
const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const middle = (list: Vec3[]): Vec3 => [0, 1, 2].map((r) => list.reduce((n, p) => n + p[r], 0) / list.length) as Vec3;

export function shapeOf(model: ModelValue, count: number, seed: number): Shape {
  const tris: Vec3[][] = [];
  const sums: number[] = [];
  let total = 0;
  const heads: Vec3[] = [];
  for (const q of model.parts) {
    if (!q.mesh.triangleCount) continue;
    const { positions, indices } = q.mesh;
    const own: Vec3[] = [];
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const t = [place(q.matrix, positions, indices[i]), place(q.matrix, positions, indices[i + 1]), place(q.matrix, positions, indices[i + 2])];
      const e = [0, 1, 2].map((r) => t[1][r] - t[0][r]), f = [0, 1, 2].map((r) => t[2][r] - t[0][r]);
      total += 0.5 * Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]);
      tris.push(t);
      sums.push(total);
      own.push(...t);
    }
    if (q.name === 'head') heads.push(middle(own));
  }
  const n = tris.length ? Math.max(1, Math.round(count)) : 0;
  const points = new Float32Array(n * 3);
  const list: Vec3[] = [];
  let at = 0;
  const shift = chance(seed, 5);
  for (let i = 0; i < n; i++) {
    // golden-ratio steps along the area, so the stars never clump
    const want = ((i + shift) / n) * total;
    while (at < tris.length - 1 && sums[at] < want) at++;
    let u = (shift + i * 0.7548776662) % 1, v = (shift + i * 0.569840291) % 1;
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const [a, b, c] = tris[at];
    const p = [0, 1, 2].map((r) => a[r] + (b[r] - a[r]) * u + (c[r] - a[r]) * v) as Vec3;
    points.set(p, i * 3);
    list.push(p);
  }
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of list) for (let r = 0; r < 3; r++) (lo[r] = Math.min(lo[r], p[r])), (hi[r] = Math.max(hi[r], p[r]));
  const centre = list.length ? (lo.map((v, r) => (v + hi[r]) / 2) as Vec3) : ([0, 0, 0] as Vec3);
  const body = model.parts.find((q) => q.body)?.body;
  // feet to head: the part called head, else the body's neck over its hips, else upright
  const up: Vec3 = heads.length
    ? norm([0, 1, 2].map((r) => heads[0][r] - centre[r]) as Vec3)
    : body
      ? norm([0, 1, 2].map((r) => body.neck[r] - body.hips[r]) as Vec3)
      : [0, 1, 0];
  const height = list.length ? Math.max(...[0, 1, 2].map((r) => hi[r] - lo[r])) : 0;
  return { points, centre, up, height };
}

const smooth = (a: number, b: number, x: number): number => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Turns `v` by the share `k` of the shortest turn that takes the direction `of` onto `to` (both unit). */
function leaning(v: Vec3, of: Vec3, to: Vec3, k: number): Vec3 {
  const x: Vec3 = [of[1] * to[2] - of[2] * to[1], of[2] * to[0] - of[0] * to[2], of[0] * to[1] - of[1] * to[0]];
  const s = Math.hypot(x[0], x[1], x[2]);
  const angle = Math.atan2(s, of[0] * to[0] + of[1] * to[1] + of[2] * to[2]) * k;
  if (s < 1e-6 || Math.abs(angle) < 1e-6) return v;
  const a = [x[0] / s, x[1] / s, x[2] / s];
  const c = Math.cos(angle), n = Math.sin(angle);
  const d = (a[0] * v[0] + a[1] * v[1] + a[2] * v[2]) * (1 - c);
  return [
    v[0] * c + (a[1] * v[2] - a[2] * v[1]) * n + a[0] * d,
    v[1] * c + (a[2] * v[0] - a[0] * v[2]) * n + a[1] * d,
    v[2] * c + (a[0] * v[1] - a[1] * v[0]) * n + a[2] * d,
  ];
}

/** Numbers a sprite takes: x y z, radius (scene units), r g b, alpha, kind (0 star, 1 glow). */
export const SPRITE = 9;

/** The sprites of time `t`. `from` = the body it leaves (null: it starts where the shape stands). */
export function spiritSprites(shape: Shape, from: Shape | null, s: SpiritSettings, t: number): Float32Array {
  const n = shape.points.length / 3;
  const out: number[] = [];
  if (t <= s.start || !n) return new Float32Array(0);
  const starts = from && from.points.length ? from.centre : shape.centre;
  const lies: Vec3 = from && from.points.length ? from.up : shape.up;
  const end = s.start + s.seconds;
  const height = shape.height || 1;
  /** Where the figure's middle is, and how far it is still leaning, at time `at`. */
  const pose = (at: number) => {
    const u = Math.min(1, Math.max(0, (at - s.start) / Math.max(0.01, s.seconds)));
    const e = u * u * (3 - 2 * u);
    const hover = Math.max(0, at - end);
    const centre: Vec3 = [starts[0], starts[1] + s.rise * e + 0.02 * height * Math.sin(hover * 1.6) + 0.015 * height * hover, starts[2]];
    return { centre, lean: 1 - smooth(0, 0.7, u) };
  };
  const born = smooth(0, 0.8, t - s.start);
  const gone = s.fade > 0 ? Math.max(0, (t - end) / s.fade) : 0;
  const color = s.color;
  const push = (p: Vec3, radius: number, alpha: number, kind: number, white = 0) => {
    if (alpha > 0.004) out.push(p[0], p[1], p[2], radius, color[0] + (1 - color[0]) * white, color[1] + (1 - color[1]) * white, color[2] + (1 - color[2]) * white, alpha, kind);
  };
  const body = (at: number, i: number): Vec3 => {
    const q = pose(at);
    const rel: Vec3 = [shape.points[i * 3] - shape.centre[0], shape.points[i * 3 + 1] - shape.centre[1], shape.points[i * 3 + 2] - shape.centre[2]];
    const r = leaning(rel, shape.up, lies, q.lean);
    const ph = chance(s.seed + 3, i) * 6.283;
    const w = s.drift * 0.03 * height;
    return [q.centre[0] + r[0] + w * Math.sin(at * 1.3 + ph), q.centre[1] + r[1] + w * Math.sin(at * 0.9 + ph * 2), q.centre[2] + r[2] + w * Math.cos(at * 1.1 + ph)];
  };
  const moving = 1 - smooth(end - 0.4, end + 0.8, t);
  for (let g = 0; g <= Math.round(s.ghosts); g++) {
    const at = t - g * 0.3;
    if (at <= s.start) break;
    const faint = g ? 0.5 * Math.pow(0.65, g - 1) : 1;
    const low = g * 0.07 * height;
    // ghosts are thinner: fewer of the same stars
    const step = g ? 3 : 1;
    for (let i = g; i < n; i += step) {
      const lost = Math.min(1, Math.max(0, gone * 1.7 - chance(s.seed + 9, i) * 0.9));
      if (lost >= 1) continue;
      const p = body(at, i);
      p[1] += lost * lost * 0.6 * height - low;
      const phase = chance(s.seed + 1, i) * 6.283;
      const beat = 0.5 + 0.5 * Math.sin(t * (2.5 + 5 * chance(s.seed + 2, i)) + phase);
      const shine = 1 - s.twinkle * (1 - beat * beat);
      // a few stand out, the rest are dust
      const big = chance(s.seed + 4, i) < 0.12 ? 1.9 : 0.6 + 0.6 * chance(s.seed + 6, i);
      push(p, (s.size / 2) * big * (g ? 0.8 : 1), born * faint * shine * (1 - lost), 0, big > 1.5 ? 0.6 : 0.15);
    }
    if (s.glow > 0) {
      const stepGlow = Math.max(1, Math.floor(n / 90));
      for (let i = 0; i < n; i += stepGlow) {
        const p = body(at, i);
        p[1] -= low;
        push(p, 0.075 * height, born * faint * s.glow * 0.1 * Math.max(0, 1 - gone * 1.2), 1);
      }
    }
  }
  // stars that stay behind on the way up
  const trail = Math.round(n * 0.3);
  for (let j = 0; j < trail && moving > 0; j++) {
    const life = 1.4;
    const lag = ((chance(s.seed + 11, j) * life + t) % life);
    const at = t - lag;
    if (at <= s.start) continue;
    const i = Math.floor(chance(s.seed + 12, j) * n);
    const p = body(at, i);
    p[0] += (chance(s.seed + 13, j) - 0.5) * 0.25 * height * (lag / life);
    p[1] -= lag * 0.1 * height;
    p[2] += (chance(s.seed + 14, j) - 0.5) * 0.25 * height * (lag / life);
    push(p, (s.size / 2) * 0.55, born * moving * 0.7 * (1 - lag / life), 0);
  }
  return new Float32Array(out);
}

const DRAW = /* wgsl */ `
struct U {
  pos: vec3f, tanHalf: f32,
  right: vec3f, ortho: f32,
  up: vec3f, through: f32,
  fwd: vec3f, hasDepth: f32,
  shift: vec2f, size: vec2f,
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var depthTex: texture_2d<f32>;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) q: vec2f,                              // -1..1 across the sprite
  @location(1) @interpolate(flat) color: vec4f,
  @location(2) @interpolate(flat) more: vec3f,        // kind, distance, radius in pixels
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @location(0) at: vec4f, @location(1) color: vec4f, @location(2) kind: f32) -> Out {
  var o: Out;
  o.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  let r = at.xyz - u.pos;
  let v = vec3f(dot(r, u.right), dot(r, u.up), dot(r, u.fwd));
  if (v.z < 0.05) { return o; }
  let w = select(v.z, 1.0, u.ortho > 0.5);
  let short = min(u.size.x, u.size.y);
  let px = ((v.xy / (u.tanHalf * w) + 2.0 * u.shift) * short / u.size * vec2f(0.5, -0.5) + 0.5) * u.size;
  var rad = at.w * short / (2.0 * u.tanHalf * w);
  var alpha = color.a;
  // a star never gets smaller than a few pixels, so single ones stay readable in a small picture
  let least = select(1.6, 1.0, kind > 0.5);
  if (rad < least) { alpha *= max(rad / least, 0.55); rad = least; }
  rad = min(rad, short * 0.12);
  let corner = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1))[vi];
  // stars sit on whole pixels, their middle on a pixel's middle
  let mid = select(floor(px) + 0.5, px, kind > 0.5);
  let reach = select(rad + 0.5, rad, kind > 0.5);
  let p = mid + corner * reach;
  o.clip = vec4f(p.x / u.size.x * 2.0 - 1.0, 1.0 - p.y / u.size.y * 2.0, 0.0, 1.0);
  o.q = corner * reach / rad;
  o.color = vec4f(color.rgb, alpha);
  o.more = vec3f(kind, select(length(r), v.z, u.ortho > 0.5), rad);
  return o;
}

@fragment
fn fs(in: Out) -> @location(0) vec4f {
  var a: f32;
  if (in.more.x > 0.5) {
    a = pow(max(0.0, 1.0 - dot(in.q, in.q)), 2.0);
  } else {
    // four points: a small core and thin rays up, down and to the sides
    let px = abs(in.q) * in.more.z;
    let core = clamp(1.25 - length(px) / max(in.more.z * 0.36, 0.9), 0.0, 1.0);
    let ray = max(clamp(1.0 - px.y, 0.0, 1.0) * max(0.0, 1.0 - abs(in.q.x)), clamp(1.0 - px.x, 0.0, 1.0) * max(0.0, 1.0 - abs(in.q.y)));
    a = max(core, ray);
  }
  if (u.hasDepth > 0.5) {
    let dims = vec2f(textureDimensions(depthTex));
    let s = textureLoad(depthTex, vec2i(min(in.clip.xy / u.size * dims, dims - 1.0)), 0);
    if (s.a > 0.5) { a *= 1.0 - smoothstep(u.through, u.through * 1.3 + 0.02, in.more.y - s.r); }
  }
  let l = a * in.color.a;
  return vec4f(in.color.rgb * l, l);
}
`;

const pipes = new WeakMap<GPUDevice, GPURenderPipeline>();

/** The sprites' light alone, added up (16 bit float, so it can pass 1 before it is laid over). */
export function drawSpirit(gpu: NodeGpu, size: { width: number; height: number; unit: number }, camera: CameraValue, depth: ImageValue | null, sprites: Float32Array, through: number): ImageValue {
  const device = gpu.device;
  const out = gpu.alloc(size.width, size.height, size.unit, 'rgba16float');
  let pipe = pipes.get(device);
  if (!pipe) {
    const module = device.createShaderModule({ label: 'spirit', code: DRAW });
    const add: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one' };
    pipes.set(
      device,
      (pipe = device.createRenderPipeline({
        label: 'spirit',
        layout: 'auto',
        vertex: {
          module,
          entryPoint: 'vs',
          buffers: [{ arrayStride: SPRITE * 4, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'float32x4' }, { shaderLocation: 2, offset: 32, format: 'float32' }] }],
        },
        fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba16float', blend: { color: add, alpha: add } }] },
      })),
    );
  }
  const b = cameraBasis(camera);
  const rays = cameraRays(camera, size.width, size.height);
  const tanHalf = (Math.hypot(...(rays.up as [number, number, number])) * Math.min(size.width, size.height)) / size.height;
  const data = new Float32Array([...b.position, tanHalf, ...b.right, rays.ortho ? 1 : 0, ...b.up, through, ...b.forward, depth ? 1 : 0, camera.shift[0], camera.shift[1], size.width, size.height]);
  const buf = gpu.scratch(data.byteLength, GPUBufferUsage.UNIFORM, 'spirit');
  device.queue.writeBuffer(buf, 0, data);
  const none = gpu.scratchTexture({ width: 1, height: 1, format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING, label: 'spirit no depth' });
  const count = sprites.length / SPRITE;
  const enc = device.createCommandEncoder({ label: 'spirit' });
  const inst = count ? gpu.scratch(sprites.byteLength, GPUBufferUsage.VERTEX, 'spirit sprites') : null;
  if (inst) device.queue.writeBuffer(inst, 0, sprites as Float32Array<ArrayBuffer>);
  const pass = enc.beginRenderPass({ colorAttachments: [{ view: gpu.view(out.texture), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
  if (inst) {
    pass.setPipeline(pipe);
    pass.setBindGroup(0, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: buf, size: data.byteLength } }, { binding: 1, resource: gpu.view(depth ? depth.texture : none) }] }));
    pass.setVertexBuffer(0, inst, 0, sprites.byteLength);
    pass.draw(6, count);
  }
  pass.end();
  device.queue.submit([enc.finish()]);
  return out;
}
