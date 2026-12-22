/**
 * Smoke from a depth map: the particles of the Depth Smoke node, simulated and drawn on the GPU.
 *
 * A grid gas cannot hold a face, so the smoke is particles born ON the surface of the depth map, at picture resolution. Young particles sit on the
 * surface (they are the face and its expressions); old ones are carried off by rise, wind and a divergence-free curl field, fading and growing.
 *
 * SPACE: scene units are picture HEIGHTS. x right, y up, z AWAY from the camera; 0 is the middle of the isolated depth range. The depth map is seen
 * by a virtual camera EYE heights in front of z = 0, so a pixel unprojects along its own ray: Turn 0 shows exactly the picture's framing.
 *
 * PARTICLES: one slot per particle (32 bytes), updated in place by one compute dispatch per step. life <= 0 means empty. A slot's picture point is
 * fixed (a low-discrepancy sequence, so the whole surface is covered evenly), with other points tried when it is outside the range or the mask.
 *
 * BIRTHS ARE A SCHEDULE, NOT A COUNTER (as in lib/rain-depth/sim.ts): slot i is born on fixed steps, k times per cycle of M steps, so the state at
 * any step depends only on the last `warm` steps. Scrubbing rebuilds what playing made (with a still depth map); with Loop on M is the loop.
 */
import { settleGpu } from '../../gpu/gpu';
import type { NodeGpu } from '../../types';

export const PARTICLE_BYTES = 32;
export const SMOKE_DETAIL = { phone: 150_000, normal: 400_000, high: 1_000_000 } as const;
/** Distance of the camera that saw the depth map, in picture heights. */
export const EYE = 2;
/** The longest life of a particle, times the Life setting. */
const LONGEST = 1.7;
const MAX_WARM = 4000;
const FREE_CYCLE = 65536;
const SLICES = 16;
const STRIDE = 256;
const STEP_BYTES = 80;
const MAX_RUNS = 4;
/** Radians a second the curl field drifts. */
const CHURN = 0.7;

export interface SmokeSim {
  count: number;
  near: number;
  far: number;
  relief: number;
  thickness: number;
  rise: number;
  swirl: number;
  life: number;
  wind: number;
  /** Degrees: 0 right, 90 away from the camera. */
  windDir: number;
  seed: number;
}

export interface SmokeClock {
  frame: number;
  fps: number;
  /** Time scale, 0.05..1. */
  speed: number;
  /** Frames of the loop; 0 = no loop. */
  loopFrames: number;
}

export interface SmokePlan {
  sub: number;
  dt: number;
  M: number;
  warm: number;
  step: number;
}

export function smokePlan(s: Pick<SmokeSim, 'life'>, c: SmokeClock): SmokePlan {
  const speed = Math.min(1, Math.max(0.05, c.speed));
  const sub = Math.max(1, Math.ceil((speed * 30) / c.fps - 1e-6));
  const dt = speed / (c.fps * sub);
  const M = c.loopFrames > 0 ? Math.max(1, Math.round(c.loopFrames)) * sub : FREE_CYCLE;
  const k = Math.max(1, Math.round(M / Math.max(1, (s.life * LONGEST) / dt)));
  const warm = Math.min(MAX_WARM, Math.ceil(M / k) + 1);
  const frame = c.loopFrames > 0 ? ((c.frame % c.loopFrames) + c.loopFrames) % c.loopFrames : c.frame;
  return { sub, dt, M, warm, step: Math.round(frame * sub) };
}

const COMMON = /* wgsl */ `
struct Part { pos: vec4f, life: f32, nrm: u32, col: u32, cav: f32 }  // pos = x, y, z, age
fn hashU(v: u32) -> u32 {
  var s = v * 747796405u + 2891336453u;
  s = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (s >> 22u) ^ s;
}
fn rnd(a: u32, b: u32) -> f32 { return f32(hashU(a ^ hashU(b)) >> 8u) / 16777216.0; }
`;

const STEP = /* wgsl */ `${COMMON}
const STRANDS = 1800u;
struct U {
  t: u32, n: u32, m: u32, seed: u32,
  dt: f32, windX: f32, windZ: f32, rise: f32,
  swirl: f32, life: f32, thick: f32, relief: f32,
  near: f32, far: f32, eye: f32, aspect: f32,
  phase: f32, fromPic: f32, pad0: f32, pad1: f32,
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read_write> parts: array<Part>;
@group(0) @binding(2) var depthTex: texture_2d<f32>;   // r = depth, g = smoothed depth, b = mask, a = depth of the neighbourhood
@group(0) @binding(3) var picTex: texture_2d<f32>;

fn at(uv: vec2f) -> vec4f {
  let d = vec2i(textureDimensions(depthTex));
  return textureLoad(depthTex, clamp(vec2i(floor(uv * vec2f(d))), vec2i(0), d - 1), 0);
}
/** Slope of the smoothed depth along one axis; a jump (another thing) on one side is left out. */
fn slope(c: f32, lo: f32, hi: f32, step: f32) -> f32 {
  let a = c - lo;
  let b = hi - c;
  if (abs(a) > 0.09) { return select(b / step, 0.0, abs(b) > 0.09); }
  if (abs(b) > 0.09) { return a / step; }
  return (a + b) / (2.0 * step);
}

/** A divergence-free swirl (ABC flow), two sizes; q turns with the loop. */
fn curl(p: vec3f, ph: f32) -> vec3f {
  let o = vec3f(cos(ph), sin(ph), cos(ph + 2.1));
  let a = p * 11.0 + o * 1.6 + vec3f(1.3, 4.1, 2.7);
  let b = vec3f(p.y, p.z, p.x) * 27.0 - o.yzx * 2.3 + vec3f(5.2, 0.4, 3.3);
  let c = vec3f(p.z, p.x, p.y) * 5.0 + o.zxy + vec3f(2.2, 0.9, 5.1);
  return (sin(a.zxy) + cos(a.yzx)) * 0.55 + (sin(b.zxy) + cos(b.yzx)) * 0.2 + (sin(c.zxy) + cos(c.yzx)) * 0.5;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) nw: vec3u) {
  let i = id.x + id.y * nw.x * 64u;
  if (i >= u.n) { return; }
  var d = parts[i];
  // most particles are short lived (the skin), the others live to drift away
  let pick = rnd(i, u.seed + 11u);
  let r1 = rnd(i, u.seed + 12u);
  let want = u.life * select(0.5 + 1.2 * r1 * r1, 0.1 + 0.3 * r1, pick < 0.55);
  let k = max(1u, u32(round(f32(u.m) * u.dt / max(u.dt, want))));
  let off = hashU(i ^ hashU(u.seed + 5u)) % u.m;
  let ph = (u.t + u.m - off) % u.m;
  if ((ph * k) % u.m < k) {
    let r = hashU(i * 31u + u.t * 7919u + u.seed);
    d.life = 0.0;
    let jit = (vec2f(rnd(r, 1u), rnd(r, 2u)) - 0.5) * (1.5 / sqrt(f32(u.n)));
    // wisps: many of the long lived ones leave from a few shared points, so they trail behind each other as threads
    let strand = pick > 0.75;
    let who = select(i, i % STRANDS, strand);
    for (var c = 0u; c < 8u; c++) {
      // first choice: the R2 sequence in whole numbers (even cover, exact for a million slots). Refused points go somewhere random,
      // never to a shifted place in the sequence: that would print a shifted copy of the outline into the smoke.
      let q = who + u.seed * 977u;
      var spot = vec2f(f32((q * 3242174889u) >> 8u), f32((q * 2447445415u) >> 8u)) / 16777216.0;
      if (c > 0u) { spot = vec2f(rnd(who, u.seed + 31u + c * 2u), rnd(who, u.seed + 32u + c * 2u)); }
      let uv = fract(spot + jit * select(1.0, 0.15, strand));
      let s = at(uv);
      let near = s.g;
      // outside the range, masked away, or a half-way value on the edge of a thing
      if (near < u.far || near > u.near || s.b < 0.5 || abs(s.r - s.g) > 0.06) { continue; }
      let e = max(vec2f(1.0) / vec2f(textureDimensions(depthTex)), vec2f(0.004 / u.aspect, 0.004));
      let dx = slope(near, at(uv - vec2f(e.x, 0.0)).g, at(uv + vec2f(e.x, 0.0)).g, e.x) / u.aspect;
      let dy = -slope(near, at(uv - vec2f(0.0, e.y)).g, at(uv + vec2f(0.0, e.y)).g, e.y);
      // the shading relief is a little deeper than the true one, so small features (a nose, lips) read
      let nrm = normalize(vec3f(-dx * u.relief * 1.7, -dy * u.relief * 1.7, -1.0));
      let mid = (u.near + u.far) * 0.5;
      var z = (mid - near) * u.relief;
      // a share of births a little behind the surface, so a side view is not paper thin
      if (rnd(r, 3u) < u.thick * 0.6) { let h = rnd(r, 4u); z += h * u.thick * 0.22; }
      let flat2 = vec2f((uv.x - 0.5) * u.aspect, 0.5 - uv.y) * ((u.eye + z) / u.eye);
      var col = vec4f(1.0);
      if (u.fromPic > 0.5) {
        let dims = vec2i(textureDimensions(picTex));
        let t = textureLoad(picTex, clamp(vec2i(floor(uv * vec2f(dims))), vec2i(0), dims - 1), 0);
        col = vec4f(t.rgb / max(t.a, 0.004), 1.0);
      }
      d.pos = vec4f(flat2, z, 0.0);
      d.life = f32(u.m) * u.dt / f32(k);
      d.nrm = pack4x8snorm(vec4f(nrm, select(0.0, 1.0, strand)));
      d.col = pack4x8unorm(col);
      d.cav = clamp((near - s.a) * 9.0, -0.6, 0.5);
      break;
    }
  }
  if (d.life <= 0.0) { parts[i] = d; return; }
  let age = d.pos.w + u.dt;
  if (age >= d.life) {
    d.life = 0.0;
  } else {
    var p = d.pos.xyz;
    let lift = smoothstep(0.0, 0.7, age);
    var v = vec3f(u.windX, 0.0, u.windZ) * 0.45 * smoothstep(0.0, 0.3, age);
    v.y += u.rise * 0.15 * lift;
    // young smoke hardly swirls toward or away from the camera: that would smear the relief into double outlines seen from the side
    v += curl(p, u.phase) * vec3f(1.0, 1.0, 0.2 + 0.8 * smoothstep(0.3, 1.1, age)) * u.swirl * (0.014 + 0.16 * smoothstep(0.05, 0.9, age));
    p += v * u.dt;
    d.pos = vec4f(p, age);
  }
  parts[i] = d;
}
`;

const DRAW = /* wgsl */ `${COMMON}
struct V {
  size: vec2f, alpha: f32, ortho: f32,
  camPos: vec3f, fovTan: f32,
  camRight: vec3f, orthoHalf: f32,
  camUp: vec3f, unit: f32,
  camFwd: vec3f, ambient: f32,
  shift: vec2f, radius: f32, fromPic: f32,
  light: vec3f, pad0: f32,
  lightColor: vec3f, pad1: f32,
  smoke: vec3f, pad2: f32,
}
@group(0) @binding(0) var<uniform> u: V;
@group(0) @binding(1) var<storage, read> parts: array<Part>;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) local: vec2f,
  @location(1) @interpolate(flat) color: vec4f,   // straight rgb, alpha at the middle
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> Out {
  var o: Out;
  o.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  let d = parts[ii];
  if (d.life <= 0.0) { return o; }
  let age = d.pos.w;
  let s = clamp(age / d.life, 0.0, 1.0);
  let rel = d.pos.xyz * u.unit - u.camPos;
  let vz = dot(rel, u.camFwd);
  let short = min(u.size.x, u.size.y);
  var k = u.orthoHalf;
  if (u.ortho < 0.5) {
    if (vz < 0.05 * u.unit) { return o; }
    k = vz * u.fovTan;
  }
  let uf = vec2f(dot(rel, u.camRight), dot(rel, u.camUp)) / k + u.shift * 2.0;
  let center = u.size * 0.5 + vec2f(uf.x, -uf.y) * short * 0.5;
  // young: small and dense; old: large and thin
  let grow = 1.0 + 4.0 * smoothstep(0.15, 1.6, age) + 1.0 * s * smoothstep(0.3, 1.0, age);
  let want = u.radius * u.unit * grow * short * 0.5 / k;
  let rad = max(want, 0.8);
  let shrink = want / rad;
  var a = u.alpha * shrink * shrink / pow(grow, 1.5) * smoothstep(0.0, 0.05, age + 0.02) * pow(1.0 - s, 0.8);
  let packed = unpack4x8snorm(d.nrm);
  let n = packed.xyz;
  // the threads show once they have left the surface
  if (packed.w > 0.5) { a *= mix(0.04, 1.6, smoothstep(0.1, 0.55, age)); }
  let wrap = clamp((dot(normalize(n), u.light) + 0.25) / 1.25, 0.0, 1.0);
  let surface = vec3f(u.ambient) + u.lightColor * wrap * wrap * 1.55;
  let flatLit = vec3f(u.ambient) + u.lightColor * 0.4;
  let old = smoothstep(0.2, 1.2, age);
  let base = select(u.smoke, unpack4x8unorm(d.col).rgb * 1.15, u.fromPic > 0.5);
  let lit = base * mix(surface * (1.0 + d.cav), flatLit, old);
  o.color = vec4f(min(lit, vec3f(1.0)), min(a, 0.9));
  let corner = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1))[vi % 6u];
  let pos = center + corner * rad * 1.7;
  o.clip = vec4f(pos.x / u.size.x * 2.0 - 1.0, 1.0 - pos.y / u.size.y * 2.0, 0.0, 1.0);
  o.local = corner * 1.7;
  return o;
}

@fragment
fn fs(in: Out) -> @location(0) vec4f {
  let r2 = dot(in.local, in.local);
  let a = in.color.a * max(0.0, exp(-1.6 * r2) - 0.0099);
  return vec4f(in.color.rgb * a, a);
}
`;

/** One node's smoke, kept between frames. */
export class SmokeRun {
  buffer: GPUBuffer;
  private readonly uni: GPUBuffer;
  private cur: number | null = null;
  private built = '';
  private soft = '';
  private depthSig = '';
  private queue: Promise<unknown> = Promise.resolve();
  private gone = false;
  lastUse = 0;
  /** Steps taken since the last rebuild from empty (tests). */
  stepped = 0;

  constructor(
    private readonly gpu: NodeGpu,
    readonly count: number,
  ) {
    this.buffer = gpu.createBuffer({ label: 'depth smoke particles', size: count * PARTICLE_BYTES, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC }, 'smoke');
    this.uni = gpu.createBuffer({ label: 'depth smoke step uniforms', size: SLICES * STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }, 'smoke');
  }

  /** Bring the smoke to the asked frame against this depth texture, then run `then` before anyone else touches the particles. */
  ensure<T>(s: SmokeSim, c: SmokeClock, depth: GPUTexture, pic: GPUTexture | null, aspect: number, depthSig: string, then: () => T): Promise<T> {
    const job = this.queue.then(async () => {
      await this.advance(s, c, depth, pic, aspect, depthSig);
      return then();
    });
    this.queue = job.catch(() => undefined);
    return job;
  }

  private async advance(s: SmokeSim, c: SmokeClock, depth: GPUTexture, pic: GPUTexture | null, aspect: number, depthSig: string): Promise<void> {
    const plan = smokePlan(s, c);
    const built = `${plan.M}|${plan.dt}|${plan.sub}|${aspect.toFixed(1)}|${s.seed}`;
    const soft = JSON.stringify([s.near, s.far, s.relief, s.thickness, s.rise, s.swirl, s.life, s.wind, s.windDir, !!pic]);
    let delta = this.cur === null || built !== this.built ? null : plan.step - this.cur;
    if (delta !== null && c.loopFrames > 0) delta = ((delta % plan.M) + plan.M) % plan.M;
    // the same frame again with other settings or another depth map: start over. Playing on keeps the particles and uses the new ones.
    if (delta === 0 && (soft !== this.soft || depthSig !== this.depthSig)) delta = null;
    const device = this.gpu.device;
    let todo: number;
    if (delta === null || delta < 0 || delta > plan.warm) {
      const enc = device.createCommandEncoder({ label: 'depth smoke reset' });
      enc.clearBuffer(this.buffer);
      device.queue.submit([enc.finish()]);
      todo = plan.warm;
      this.stepped = 0;
    } else todo = delta;
    this.built = built;
    this.soft = soft;
    this.depthSig = depthSig;
    this.cur = plan.step;
    if (todo <= 0) return;
    this.stepped += todo;

    const pipeline = this.gpu.computePipeline('depth-smoke-step', STEP);
    const view = this.gpu.view(depth);
    const picView = this.gpu.view(pic ?? depth);
    const groups: GPUBindGroup[] = [];
    const wg = Math.ceil(this.count / 64);
    const gx = Math.min(wg, 65535);
    const gy = Math.ceil(wg / gx);
    const data = new ArrayBuffer(SLICES * STRIDE);
    const f = new Float32Array(data);
    const u = new Uint32Array(data);
    const rad = (s.windDir * Math.PI) / 180;
    const cycles = Math.max(1, Math.round((plan.M * plan.dt * CHURN) / (2 * Math.PI)));
    let at = plan.step - todo;
    while (todo > 0) {
      const n = Math.min(SLICES, todo);
      for (let j = 0; j < n; j++) {
        const o = (j * STRIDE) / 4;
        const t = (((at + j) % plan.M) + plan.M) % plan.M;
        u.set([t, this.count, plan.M, s.seed >>> 0], o);
        f.set([plan.dt, Math.cos(rad) * s.wind, Math.sin(rad) * s.wind, s.rise, s.swirl, s.life, s.thickness, s.relief, s.near, s.far, EYE, aspect, (2 * Math.PI * cycles * t) / plan.M, pic ? 1 : 0, 0, 0], o + 4);
        groups[j] ??= device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: this.uni, offset: j * STRIDE, size: STEP_BYTES } },
            { binding: 1, resource: { buffer: this.buffer } },
            { binding: 2, resource: view },
            { binding: 3, resource: picView },
          ],
        });
      }
      device.queue.writeBuffer(this.uni, 0, data, 0, n * STRIDE);
      const enc = device.createCommandEncoder({ label: 'depth smoke steps' });
      const pass = enc.beginComputePass({ label: 'depth smoke steps' });
      pass.setPipeline(pipeline);
      for (let j = 0; j < n; j++) {
        pass.setBindGroup(0, groups[j]);
        pass.dispatchWorkgroups(gx, gy);
      }
      pass.end();
      device.queue.submit([enc.finish()]);
      at += n;
      todo -= n;
      if (todo > 0) await settleGpu(device, device.queue.onSubmittedWorkDone());
    }
  }

  /** The particles as floats, 8 per slot: x, y, z, age, life, ... Slow: tests only. */
  async read(): Promise<Float32Array> {
    const bytes = this.count * PARTICLE_BYTES;
    const stage = this.gpu.createBuffer({ label: 'depth smoke read', size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }, 'smoke');
    try {
      const enc = this.gpu.device.createCommandEncoder({ label: 'depth smoke read' });
      enc.copyBufferToBuffer(this.buffer, 0, stage, 0, bytes);
      this.gpu.device.queue.submit([enc.finish()]);
      await settleGpu(this.gpu.device, stage.mapAsync(GPUMapMode.READ));
      const out = new Float32Array(stage.getMappedRange().slice(0));
      stage.unmap();
      return out;
    } finally {
      this.gpu.destroyBuffer(stage);
    }
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    this.gpu.destroyBuffer(this.buffer);
    this.gpu.destroyBuffer(this.uni);
  }
}

const runs = new WeakMap<GPUDevice, Map<string, SmokeRun>>();
let useClock = 0;

/** The kept smoke of one node (by its path). */
export function smokeRun(gpu: NodeGpu, key: string, count: number): SmokeRun {
  let m = runs.get(gpu.device);
  if (!m) runs.set(gpu.device, (m = new Map()));
  let r = m.get(key);
  if (r && r.count !== count) {
    r.dispose();
    r = undefined;
  }
  if (!r) m.set(key, (r = new SmokeRun(gpu, count)));
  r.lastUse = ++useClock;
  while (m.size > MAX_RUNS) {
    let oldest: [string, SmokeRun] | null = null;
    for (const e of m) if (e[1] !== r && (!oldest || e[1].lastUse < oldest[1].lastUse)) oldest = e;
    if (!oldest) break;
    oldest[1].dispose();
    m.delete(oldest[0]);
  }
  return r;
}

export function clearSmokeRuns(device: GPUDevice): void {
  const m = runs.get(device);
  if (!m) return;
  for (const r of m.values()) r.dispose();
  m.clear();
}

/** The kept runs of a device (tests). */
export const smokeRunsOf = (device: GPUDevice): SmokeRun[] => [...(runs.get(device)?.values() ?? [])];

export interface SmokeView {
  camPos: readonly number[];
  camRight: readonly number[];
  camUp: readonly number[];
  camFwd: readonly number[];
  ortho: boolean;
  fovTan: number;
  orthoHalf: number;
  shift: readonly number[];
  /** Scene units per picture height. */
  unit: number;
  /** Toward the light (scene space). */
  light: readonly number[];
  lightColor: readonly number[];
  ambient: number;
  smoke: readonly number[];
  fromPic: boolean;
  amount: number;
}

/** Radius of a new particle, in picture heights. */
const RADIUS = 0.0034;

const drawPipes = new WeakMap<GPUDevice, GPURenderPipeline>();

/** Draw the particles into `target` (cleared first), premultiplied, in one instanced pass. */
export function drawSmoke(gpu: NodeGpu, run: SmokeRun, target: { texture: GPUTexture; width: number; height: number }, v: SmokeView): void {
  const device = gpu.device;
  let pipe = drawPipes.get(device);
  if (!pipe) {
    const module = device.createShaderModule({ label: 'depth-smoke-draw', code: DRAW });
    const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
    pipe = device.createRenderPipeline({
      label: 'depth-smoke-draw',
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format: target.texture.format, blend: { color: over, alpha: over } }] },
    });
    drawPipes.set(device, pipe);
  }
  // as dense on a small picture as on a large one: about a quarter of the frame is covered, a couple of optical depths thick
  const radPx = RADIUS * target.height;
  const alpha = Math.min(0.85, (v.amount * 0.3 * target.width * target.height) / (run.count * radPx * radPx));
  const data = new Float32Array([
    target.width, target.height, alpha, v.ortho ? 1 : 0,
    v.camPos[0], v.camPos[1], v.camPos[2], v.fovTan,
    v.camRight[0], v.camRight[1], v.camRight[2], v.orthoHalf,
    v.camUp[0], v.camUp[1], v.camUp[2], v.unit,
    v.camFwd[0], v.camFwd[1], v.camFwd[2], v.ambient,
    v.shift[0], v.shift[1], RADIUS, v.fromPic ? 1 : 0,
    v.light[0], v.light[1], v.light[2], 0,
    v.lightColor[0], v.lightColor[1], v.lightColor[2], 0,
    v.smoke[0], v.smoke[1], v.smoke[2], 0,
  ]);
  const ubo = gpu.scratch(data.byteLength, GPUBufferUsage.UNIFORM, 'depth smoke draw');
  device.queue.writeBuffer(ubo, 0, data);
  const group = device.createBindGroup({
    layout: pipe.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: ubo, size: data.byteLength } },
      { binding: 1, resource: { buffer: run.buffer } },
    ],
  });
  const enc = device.createCommandEncoder({ label: 'depth smoke draw' });
  const rp = enc.beginRenderPass({ colorAttachments: [{ view: gpu.view(target.texture), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
  rp.setPipeline(pipe);
  rp.setBindGroup(0, group);
  rp.draw(6, run.count);
  rp.end();
  device.queue.submit([enc.finish()]);
  gpu.releaseScratch(ubo);
}
