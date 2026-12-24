/**
 * Particle Reveal's drawing: a picture gathers out of drifting particles (or soft cloud) and dissolves again.
 *
 * One render pass: a full-screen triangle draws the solid picture (in soft noisy patches), then one instanced quad per grid cell draws the
 * particles over it (premultiplied "over", in a fixed scattered order, so nothing pops). Everything is a pure function of the amount, the
 * settings and the loop phase: no state. Positions are in units of the picture's long side, centred, with a simple perspective (no camera).
 */
import type { ImageValue, NodeGpu } from '../types';

/** Most particles drawn, and most on a light device. */
export const MAX_PARTICLES = 60000;
export const MAX_PARTICLES_LIGHT = 20000;
/** A cell at Particle size 1 is the long side divided by this. */
export const CELLS_PER_LONG_SIDE = 220;

export interface ParticleGrid {
  cols: number;
  rows: number;
  /** Cell side in picture pixels. */
  cell: number;
  count: number;
}

/** The grid of square cells the particles sit on; cells are made bigger until the count fits. Pure. */
export function particleGrid(width: number, height: number, size: number, light: boolean): ParticleGrid {
  const max = light ? MAX_PARTICLES_LIGHT : MAX_PARTICLES;
  let cell = (Math.max(width, height) / CELLS_PER_LONG_SIDE) * Math.max(0.25, size);
  cell = Math.max(cell, Math.sqrt((width * height) / max));
  let cols = Math.max(1, Math.ceil(width / cell - 1e-6));
  let rows = Math.max(1, Math.ceil(height / cell - 1e-6));
  while (cols * rows > max) {
    cell *= 1.01;
    cols = Math.max(1, Math.ceil(width / cell - 1e-6));
    rows = Math.max(1, Math.ceil(height / cell - 1e-6));
  }
  return { cols, rows, cell, count: cols * rows };
}

/** A step through 0..count-1 that visits every cell once, far from its neighbours (the draw order). Pure. */
export function scatterStride(count: number): number {
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  let s = 7919;
  while (gcd(s, count) !== 1) s += 2;
  return s % Math.max(1, count) || 1;
}

/** Part of the From picture that shows when it is fitted to the picture's size (filled, centred crop). */
export function fillScale(to: { width: number; height: number }, from: { width: number; height: number }): [number, number] {
  const a = to.width / to.height;
  const b = from.width / from.height;
  return b > a ? [a / b, 1] : [1, b / a];
}

export interface ParticleSettings {
  amount: number;
  look: 'cloud' | 'discs';
  size: number;
  spread: number;
  swirl: number;
  nearFirst: number;
  order: number;
  seed: number;
  /** Loop turns (phase times drift): whole turns come back to the same picture. */
  turns: number;
  light: boolean;
}

const SHADER = /* wgsl */ `
struct U {
  size: vec2f, grid: vec2f,
  amount: f32, cell: f32, spread: f32, swirl: f32,
  nearFirst: f32, order: f32, seed: f32, discs: f32,
  loopc: vec2f, hasFrom: f32, hasDepth: f32,
  bscale: vec2f, count: f32, stride: f32,
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var toTex: texture_2d<f32>;
@group(0) @binding(3) var fromTex: texture_2d<f32>;
@group(0) @binding(4) var depthTex: texture_2d<f32>;

const TAU: f32 = 6.28318530718;

fn hash1(n: u32) -> u32 {
  var h = n * 747796405u + 2891336453u;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  return (h >> 22u) ^ h;
}
fn rnd4(i: u32) -> vec4f {
  let a = hash1(i * 4u + u32(u.seed) * 1299721u);
  let b = hash1(a + 1u); let c = hash1(b + 2u); let d = hash1(c + 3u);
  return vec4f(vec4u(a, b, c, d) >> vec4u(8u)) / 16777216.0;
}
fn lattice(p: vec2i) -> f32 {
  let h = hash1(bitcast<u32>(p.x) * 374761393u + hash1(bitcast<u32>(p.y)));
  return f32(h >> 8u) / 16777216.0;
}
fn noise(p: vec2f) -> f32 {
  let i = vec2i(floor(p));
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(lattice(i), lattice(i + vec2i(1, 0)), w.x), mix(lattice(i + vec2i(0, 1)), lattice(i + vec2i(1, 1)), w.x), w.y);
}
fn soft(p: vec2f) -> f32 { return noise(p) * 0.6 + noise(p * 2.13 + 7.7) * 0.28 + noise(p * 4.41 + 3.1) * 0.12; }
/** Divergence free flow: the noise's slope turned a quarter. */
fn curl(p: vec2f) -> vec2f {
  let e = 0.08;
  let dx = soft(p + vec2f(e, 0.0)) - soft(p - vec2f(e, 0.0));
  let dy = soft(p + vec2f(0.0, e)) - soft(p - vec2f(0.0, e));
  return vec2f(dy, -dx) / (2.0 * e);
}

fn depthAt(uv: vec2f) -> f32 {
  if (u.hasDepth < 0.5) { return 0.5; }
  return clamp(textureSampleLevel(depthTex, smp, uv, 0.0).r, 0.0, 1.0);
}

/** How solid a layer is at a place for a layer amount: 0 until about 0.55, everywhere 1 from about 0.92. */
fn solidAt(uv: vec2f, amount: f32) -> f32 {
  let t = clamp((amount - 0.55) / 0.37, 0.0, 1.0);
  if (t <= 0.0) { return 0.0; }
  if (t >= 1.0) { return 1.0; }
  let asp = u.size / max(u.size.x, u.size.y);
  var th = clamp((soft(uv * asp * 7.0 + vec2f(u.seed * 1.7, 3.0)) - 0.5) * 1.8 + 0.5, 0.0, 1.0);
  if (u.hasDepth > 0.5) {
    let d = depthAt(uv);
    let far = select(d, 1.0 - d, u.nearFirst >= 0.0);
    th = mix(th, far, 0.45 * abs(u.nearFirst));
  }
  let w = 0.5;
  return smoothstep(0.0, 1.0, (t * (1.0 + w) - th) / w);
}
fn crisp(t: texture_2d<f32>, uv: vec2f, tpp: vec2f) -> vec4f {
  let size = vec2f(textureDimensions(t));
  let p = uv * size;
  let seam = floor(p + 0.5);
  let q = seam + clamp((p - seam) / max(tpp, vec2f(0.0001)), vec2f(-0.5), vec2f(0.5));
  return textureSampleLevel(t, smp, q / size, 0.0);
}
fn toPix(uv: vec2f) -> vec4f { return textureSampleLevel(toTex, smp, uv, 0.0); }
fn fromPix(uv: vec2f) -> vec4f {
  let q = (uv - 0.5) * u.bscale + 0.5;
  return crisp(fromTex, q, vec2f(textureDimensions(fromTex)) * u.bscale / u.size);
}

@vertex fn vsFull(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn fsSolid(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / u.size;
  // the solid picture is whole before the particles over it start to go, so no thin dark line shows between the two
  var c = textureLoad(toTex, vec2i(pos.xy), 0) * smoothstep(0.0, 0.65, solidAt(uv, u.amount));
  if (u.hasFrom > 0.5) {
    let s = smoothstep(0.0, 0.65, solidAt(uv, 1.0 - u.amount));
    if (s > 0.0) { c += fromPix(uv) * s; }
  }
  return c;
}

struct V {
  @builtin(position) pos: vec4f,
  @location(0) q: vec2f,
  @location(1) col: vec4f,
  @location(2) @interpolate(flat) r: vec4f,
  @location(3) @interpolate(flat) look: vec4f, // radius in pixels, settledness, alpha, unused
}

@vertex fn vsPart(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> V {
  let n = u32(u.count);
  let i = (ii * u32(u.stride)) % n;
  let cols = u32(u.grid.x);
  let r = rnd4(i);
  let r2 = rnd4(i + 65537u);
  let jit = (r2.xy - 0.5) * select(0.6, 0.45, u.discs > 0.5);
  let homePx = (vec2f(f32(i % cols), f32(i / cols)) + 0.5 + jit) * u.cell;
  let uv = clamp(homePx / u.size, vec2f(0.0), vec2f(1.0));
  let longSide = max(u.size.x, u.size.y);
  let home = (homePx - u.size * 0.5) / longSide;
  let d = depthAt(uv);
  let nf = select(0.0, u.nearFirst, u.hasDepth > 0.5);
  let arrival = u.order * r.x + abs(nf) * select(d, 1.0 - d, nf >= 0.0);
  let total = 1.0 + u.order + abs(nf);
  let a = u.amount;
  let two = u.hasFrom > 0.5;
  // e: 1 = at home, 0 = as far away as it goes
  var k = clamp(a / 0.84 * total - arrival, 0.0, 1.0);
  var e = 1.0 - pow(1.0 - k, 3.0);
  if (two) {
    k = clamp((a - 0.1) / 0.8 * total - arrival, 0.0, 1.0);
    e = 1.0 - pow(max(sin(3.14159265 * k), 0.0), 1.2);
  }

  let flow = curl(home * 3.2 + u.loopc * 0.35 + vec2f(u.seed * 3.3, r.y * 0.35));
  let flow2 = curl(home * 6.5 - u.loopc.yx * 0.3 + vec2f(11.0 + u.seed, r.y * 0.6));
  var far = home * (1.0 + 0.5 * u.spread) + flow * 0.11 * u.swirl * u.spread + (r.xy - 0.5) * 0.2 * u.spread;
  let z = (r.z - 0.55) * u.spread;
  let persp = 1.0 / clamp(1.0 - z * 0.42, 0.5, 2.2);
  far *= persp;
  var p = mix(far, home, e);
  let loose = 1.0 - e;
  p += flow2 * loose * (0.012 + 0.07 * e) * u.swirl;
  // each particle circles a little, once per turn
  let turnA = atan2(u.loopc.y, u.loopc.x) + r.y * TAU;
  p += vec2f(cos(turnA), sin(turnA)) * loose * (0.004 + 0.012 * r2.z) * step(0.0001, length(u.loopc));

  // colour from a blurred level of the picture about the size of a cell
  let lod = max(0.0, log2(u.cell * 0.9));
  var col = textureSampleLevel(toTex, smp, uv, lod);
  if (two) {
    let q = (uv - 0.5) * u.bscale + 0.5;
    let tpp = f32(textureDimensions(fromTex).x) * u.bscale.x / u.size.x;
    let old = textureSampleLevel(fromTex, smp, q, max(0.0, log2(u.cell * 0.9 * tpp)));
    col = mix(old, col, smoothstep(0.28, 0.72, k + (r2.w - 0.5) * 0.25 * sin(3.14159265 * k)));
  }

  var diam: f32;
  if (u.discs > 0.5) {
    diam = 2.7 * mix(1.0, 0.4 + 0.5 * r.w + 1.8 * pow(r2.z, 10.0), loose);
  } else {
    diam = (3.9 + 3.0 * r.w * r.w) * (1.0 + loose * 0.55);
  }
  diam *= mix(persp, 1.0, e);
  // once the solid picture is nearly there the settled ones draw in, so nothing spills past its outline
  var near1 = smoothstep(0.72, 0.98, a);
  if (two) { near1 = max(near1, smoothstep(0.72, 0.98, 1.0 - a)); }
  diam *= 1.0 - 0.35 * near1 * e;
  let radius = min(diam * u.cell * 0.5, u.cell * 6.0);

  var alpha: f32;
  if (two) {
    alpha = smoothstep(0.0, 0.06, a) * (1.0 - smoothstep(0.94, 1.0, a));
  } else {
    // a thin drift of them is there from early on, before their turn to fly home
    alpha = max(smoothstep(0.0, 0.4, k), 0.3 * smoothstep(0.02, 0.3, a) * step(0.7, r2.y)) * (1.0 - smoothstep(0.93, 1.0, a));
  }
  alpha *= mix(select(0.6, 0.95, u.discs > 0.5), 1.0, e);

  var corner = array<vec2f, 4>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(1.0, 1.0));
  let c = corner[vi];
  let centre = p * longSide + u.size * 0.5;
  let at = centre + c * (radius + 1.0);
  var o: V;
  o.pos = vec4f(at.x / u.size.x * 2.0 - 1.0, 1.0 - at.y / u.size.y * 2.0, 0.0, 1.0);
  o.q = c * (radius + 1.0) / max(radius, 0.001);
  o.col = col;
  o.r = r2;
  o.look = vec4f(radius, e, alpha, 0.0);
  if (alpha * col.a < 0.004) { o.pos = vec4f(2.0, 2.0, 2.0, 1.0); }
  return o;
}

@fragment fn fsPart(i: V) -> @location(0) vec4f {
  let radius = i.look.x;
  let e = i.look.y;
  var a = i.look.z;
  var rgb = i.col.rgb;
  if (u.discs > 0.5) {
    let d = length(i.q);
    let aa = min(0.8 / radius, 1.0);
    a *= 1.0 - smoothstep(1.0 - aa, 1.0 + aa * 0.5, d);
    if (a < 0.004) { discard; }
    // a lit bead: a little light from above, a darker rim and a small soft glint, all gone as it settles
    let big = smoothstep(1.5, 5.0, radius) * (1.0 - 0.75 * e);
    let light = 1.0 + (-i.q.x * 0.07 - i.q.y * 0.13) * big;
    let rim = 1.0 - smoothstep(0.45, 1.0, d) * 0.28 * big;
    let h = i.q - vec2f(-0.33, -0.4);
    let spec = exp(-dot(h, h) * 11.0) * 0.22 * big;
    rgb = min(rgb * light * rim + vec3f(spec * i.col.a), vec3f(i.col.a));
  } else {
    let turn = i.r.x * TAU + atan2(u.loopc.y, u.loopc.x) * step(0.5, i.r.y) * step(0.0001, length(u.loopc)) * (1.0 - e);
    let s = vec2f(cos(turn) * i.q.x - sin(turn) * i.q.y, sin(turn) * i.q.x + cos(turn) * i.q.y);
    let at = s * 2.4 + i.r.zw * 37.0;
    let smoke = soft(at);
    // the noise pushes the edge in and out, so a puff is never a circle
    let rr = dot(i.q, i.q) * (1.0 + (soft(at * 1.3 + 9.0) - 0.5) * 2.2);
    if (rr >= 1.0) { discard; }
    let fall = (1.0 - rr) * (1.0 - rr) * (1.0 - smoothstep(0.7, 1.0, length(i.q)));
    a *= min(fall * mix(mix(0.2, 0.55, e), 1.6, smoothstep(0.25, 0.75, smoke)), 0.92);
    rgb = min(rgb * (1.0 - 0.07 * i.q.y * (1.0 - e)), vec3f(i.col.a));
  }
  // where the picture underneath is solid a particle has nothing left to do
  let uv = i.pos.xy / u.size;
  var under = 0.0;
  let s1 = solidAt(uv, u.amount);
  if (s1 > 0.0) { under = s1 * toPix(uv).a; }
  if (u.hasFrom > 0.5) {
    let s0 = solidAt(uv, 1.0 - u.amount);
    if (s0 > 0.0) { under += s0 * fromPix(uv).a; }
  }
  a *= 1.0 - smoothstep(0.7, 1.0, under);
  return vec4f(rgb * a, i.col.a * a);
}
`;

interface Pipes {
  solid: GPURenderPipeline;
  part: GPURenderPipeline;
  layout: GPUBindGroupLayout;
  linear: GPUSampler;
}
const pipes = new WeakMap<GPUDevice, Pipes>();

function getPipes(device: GPUDevice): Pipes {
  let p = pipes.get(device);
  if (p) return p;
  const module = device.createShaderModule({ label: 'particle-reveal', code: SHADER });
  const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: both, buffer: { type: 'uniform' } },
      { binding: 1, visibility: both, sampler: { type: 'filtering' } },
      { binding: 2, visibility: both, texture: { sampleType: 'float' } },
      { binding: 3, visibility: both, texture: { sampleType: 'float' } },
      { binding: 4, visibility: both, texture: { sampleType: 'float' } },
    ],
  });
  const pl = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
  const make = (label: string, vs: string, fs: string, topology: GPUPrimitiveTopology, blend?: GPUBlendState) =>
    device.createRenderPipeline({
      label,
      layout: pl,
      vertex: { module, entryPoint: vs },
      fragment: { module, entryPoint: fs, targets: [{ format: 'rgba8unorm', blend }] },
      primitive: { topology, cullMode: 'none' },
    });
  p = {
    layout,
    linear: device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' }),
    solid: make('particle-reveal solid', 'vsFull', 'fsSolid', 'triangle-list'),
    part: make('particle-reveal particles', 'vsPart', 'fsPart', 'triangle-strip', { color: over, alpha: over }),
  };
  pipes.set(device, p);
  return p;
}

/**
 * One frame strictly between the ends (the node hands back the exact pictures at 0 and 1 itself). Output is premultiplied, the size of the
 * picture, transparent where there is nothing.
 */
export function drawParticleReveal(gpu: NodeGpu, to: ImageValue, from: ImageValue | null, depth: ImageValue | null, s: ParticleSettings): ImageValue {
  const device = gpu.device;
  const pl = getPipes(device);
  const W = to.width;
  const H = to.height;
  const g = particleGrid(W, H, s.size, s.light);
  const toMip = gpu.mipped(to);
  const fromMip = from ? gpu.mipped(from) : null;
  const image = gpu.alloc(W, H, to.unit, 'rgba8unorm');
  const bscale = from ? fillScale(to, from) : ([1, 1] as [number, number]);
  const angle = s.turns * Math.PI * 2;
  // whole turns come back to exactly the same numbers
  const frac = s.turns - Math.floor(s.turns + 1e-9);
  const radius = s.turns === 0 ? 0 : 1;
  const a = Math.abs(frac) < 1e-7 ? 0 : angle - Math.floor(s.turns + 1e-9) * Math.PI * 2;
  const uni = new Float32Array([
    W, H, g.cols, g.rows,
    s.amount, g.cell, s.spread, s.swirl,
    s.nearFirst, s.order, s.seed, s.look === 'discs' ? 1 : 0,
    Math.cos(a) * radius, Math.sin(a) * radius, from ? 1 : 0, depth ? 1 : 0,
    bscale[0], bscale[1], g.count, scatterStride(g.count),
  ]);
  const ubo = gpu.scratch(uni.byteLength, GPUBufferUsage.UNIFORM, 'particle-reveal frame');
  device.queue.writeBuffer(ubo, 0, uni);
  try {
    const group = device.createBindGroup({
      layout: pl.layout,
      entries: [
        { binding: 0, resource: { buffer: ubo, size: uni.byteLength } },
        { binding: 1, resource: pl.linear },
        { binding: 2, resource: gpu.view(toMip.texture) },
        { binding: 3, resource: gpu.view((fromMip ?? toMip).texture) },
        { binding: 4, resource: gpu.view((depth ?? to).texture) },
      ],
    });
    const enc = device.createCommandEncoder({ label: 'particle-reveal' });
    const rp = enc.beginRenderPass({ colorAttachments: [{ view: gpu.view(image.texture), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
    rp.setBindGroup(0, group);
    rp.setPipeline(pl.solid);
    rp.draw(3);
    rp.setPipeline(pl.part);
    rp.draw(4, g.count);
    rp.end();
    device.queue.submit([enc.finish()]);
  } finally {
    gpu.releaseScratch(ubo);
    gpu.recycle(toMip);
    if (fromMip) gpu.recycle(fromMip);
  }
  return image;
}
