/**
 * The light of Depth Fire & Smoke, as volumes rebuilt every picture (compute only, nothing kept from frame to frame):
 *   light   half grid: what the lamps send to each cell, through the smoke between (20 growing steps toward each lamp, two octaves, so
 *           shadows are deep but not dead black)
 *   soft    1/8 grid: r = is there anything here (dilated, to skip empty space), g = blurred density (soft shade from the surroundings)
 *   glow    1/4 grid, only with Fire: the flames' light, spread through the smoke in six passes
 */
import type { NodeGpu } from '../../types';
import { LAMP_WGSL, LIGHT_FLOATS, packLamps, type LightSpec } from '../lights';
import type { LampSpace } from '../smoke-depth/lamps';
import { EYE } from '../smoke-depth/sim';
import type { GasRun, GasTextures } from './sim';

export const MAX_LAMPS = 4;
/** Light a density of 1 takes away per picture height. */
export const SHADOW_SIGMA = 16;

export interface Lamps {
  /** In the lamps' own world (`lampSpace`); the node's own light is given in the gas's space with `space.scale` 1. */
  list: readonly LightSpec[];
  space: LampSpace;
}

/** A lamp as the gas sees it: where it stands (w = 1), or for a sun the way toward it (w = 0). */
export function lampInGas(l: LightSpec, s: LampSpace): [number, number, number, number] {
  if (l.kind === 'sun') return [-l.dir[0], -l.dir[1], -l.dir[2], 0];
  if (s.scale > 0) return [l.pos[0] / s.scale, l.pos[1] / s.scale, l.pos[2] / s.scale, 1];
  // the inverse of lampPoint
  const z = (l.pos[2] - s.z) / s.height;
  const k = ((EYE / Math.max(EYE + z, 0.2)) * s.height * Math.max(s.dist + l.pos[2], 0.05)) / s.dist;
  return [l.pos[0] / k, l.pos[1] / k, z, 1];
}

/** The lamps buffer and the uniform floats every shader that reads lamps shares: `at` (4 vec4), then the lamp space. */
export function lampData(lamps: Lamps): { buffer: Float32Array; uniform: number[] } {
  const buffer = new Float32Array(LIGHT_FLOATS);
  const list = lamps.list.slice(0, MAX_LAMPS);
  packLamps(buffer, list, 0, null);
  const at = [0, 1, 2, 3].flatMap((i) => (list[i] ? lampInGas(list[i], lamps.space) : [0, 1, 0, 0]));
  const s = lamps.space;
  return { buffer, uniform: [...at, s.height, s.z, s.dist, s.scale] };
}

/** WGSL for shaders with `u.lampAt` / `u.lampSpace` and a `lights` storage binding. */
export const GAS_LAMP_WGSL = /* wgsl */ `
${LAMP_WGSL}
/** The same as \`lampPoint\` in smoke-depth/lamps.ts. */
fn lampPoint(p: vec3f) -> vec3f {
  let s = u.lampSpace;
  if (s.w > 0.0) { return p * s.w; }
  let z = p.z * s.x + s.y;
  let k = ${EYE.toFixed(1)} / max(${EYE.toFixed(1)} + p.z, 0.2) * s.x * max(s.z + z, 0.05) / s.z;
  return vec3f(p.xy * k, z);
}
/** Way from the point p toward lamp i (gas space) and how far it is. */
fn toLamp(i: u32, p: vec3f) -> vec4f {
  let a = u.lampAt[i];
  if (a.w < 0.5) { return vec4f(normalize(a.xyz), 4.0); }
  let to = a.xyz - p;
  let d = max(length(to), 1e-4);
  return vec4f(to / d, d);
}
/** What lamp i sends to p with nothing in the way. */
fn lampBare(i: u32, p: vec3f) -> vec3f {
  let l = lampAt(i);
  let got = lampIn(l, lampPoint(p));
  // a lamp inside the smoke must not burn it out
  return l.col * min(got.at, 2.5 / max(max(l.col.r, max(l.col.g, l.col.b)), 1e-6));
}
`;

const HEADER = /* wgsl */ `
struct U {
  lo: vec3f, h: f32,
  n: vec3u, spread: u32,
  lampAt: array<vec4f, 4>,
  lampSpace: vec4f,
  shadows: f32, pad0: f32, pad1: f32, pad2: f32,
  fA: vec4f, fB: vec4f, fC: vec4f, fD: vec4f,
}
@group(0) @binding(0) var<uniform> u: U;
`;

/** Blackbody-like ramp of the flame colours (lib/gas/render.ts `flameRamp`), in display values. Needs u.fA..fD. */
export const FLAME_WGSL = /* wgsl */ `
/** How hot a cell looks, 0..1. */
fn flameHeat(t: f32) -> f32 { return clamp((t - 0.22) / 1.0, 0.0, 1.0); }
fn flameColor(x: f32) -> vec3f {
  var c = mix(u.fA.rgb, u.fB.rgb, smoothstep(0.0, 0.4, x));
  c = mix(c, u.fC.rgb, smoothstep(0.3, 0.75, x));
  return mix(c, u.fD.rgb, smoothstep(0.7, 1.0, x));
}
`;

const SOFT1 = /* wgsl */ `${HEADER}
@group(0) @binding(1) var S: texture_3d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var out: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (any(gid >= textureDimensions(out))) { return; }
  var most = 0.0;
  var sum = 0.0;
  for (var i = 0; i < 64; i++) {
    let c = vec3f(f32(i & 3), f32((i >> 2) & 3), f32(i >> 4));
    let t = (vec3f(gid) * 8.0 + c * 2.0 + 1.0) / vec3f(u.n);
    let s = textureSampleLevel(S, smp, t, 0.0);
    most = max(most, max(s.r, max(s.g, s.b)));
    sum += s.r;
  }
  textureStore(out, gid, vec4f(most, sum / 64.0, 0.0, 0.0));
}
`;

const SOFT2 = /* wgsl */ `${HEADER}
@group(0) @binding(1) var A: texture_3d<f32>;
@group(0) @binding(2) var out: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let d = vec3i(textureDimensions(out));
  let c = vec3i(gid);
  if (any(c >= d)) { return; }
  var most = 0.0;
  var sum = 0.0;
  for (var i = 0; i < 27; i++) {
    let o = vec3i(i % 3, (i / 3) % 3, i / 9) - 1;
    most = max(most, textureLoad(A, clamp(c + o, vec3i(0), d - 1), 0).r);
    sum += textureLoad(A, clamp(c + o * 2, vec3i(0), d - 1), 0).g;
  }
  textureStore(out, c, vec4f(most, sum / 27.0, 0.0, 0.0));
}
`;

const LIGHT = /* wgsl */ `${HEADER}
@group(0) @binding(1) var S: texture_3d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var out: texture_storage_3d<rgba16float, write>;
@group(0) @binding(4) var<storage, read> lights: array<vec4f>;
${GAS_LAMP_WGSL}
/** Smoke between p and the lamp, as optical depth: 20 steps, each longer than the one before. */
fn thick(p: vec3f, way: vec4f) -> f32 {
  let size = vec3f(u.n) * u.h;
  var t = u.h * 1.2;
  var len = u.h * 1.3;
  var sum = 0.0;
  for (var k = 0; k < 20; k++) {
    let mid = t + len * 0.5;
    if (mid > way.w) { break; }
    let q = (p + way.xyz * mid - u.lo) / size;
    if (any(q < vec3f(0.0)) || any(q > vec3f(1.0))) { break; }
    sum += textureSampleLevel(S, smp, q, 0.0).r * len;
    if (sum * ${SHADOW_SIGMA.toFixed(1)} * u.shadows > 9.0) { break; }
    t += len;
    len *= 1.14;
  }
  return sum * ${SHADOW_SIGMA.toFixed(1)} * u.shadows;
}
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (any(gid >= textureDimensions(out))) { return; }
  let p = u.lo + (vec3f(gid) + 0.5) * u.h * 2.0;
  var sum = vec3f(0.0);
  for (var i = 0u; i < min(u32(lights[0].x), ${MAX_LAMPS}u); i++) {
    let bare = lampBare(i, p);
    if (max(bare.r, max(bare.g, bare.b)) < 0.004) { continue; }
    let tau = thick(p, toLamp(i, p));
    let through = exp(-tau);
    sum += bare * ((through + 0.22 * pow(through, 0.25)) / 1.22);
  }
  textureStore(out, gid, vec4f(sum, 1.0));
}
`;

const EMIT = /* wgsl */ `${HEADER}
@group(0) @binding(1) var S: texture_3d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var out: texture_storage_3d<rgba16float, write>;
${FLAME_WGSL}
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (any(gid >= textureDimensions(out))) { return; }
  var sum = vec3f(0.0);
  for (var i = 0; i < 8; i++) {
    let c = vec3f(f32(i & 1), f32((i >> 1) & 1), f32(i >> 2));
    let s = textureSampleLevel(S, smp, (vec3f(gid) * 4.0 + c * 2.0 + 1.0) / vec3f(u.n), 0.0);
    let x = flameHeat(s.g);
    sum += flameColor(x) * pow(x, 1.3);
  }
  textureStore(out, gid, vec4f(sum / 8.0, 1.0));
}
`;

const SPREAD = /* wgsl */ `${HEADER}
@group(0) @binding(1) var F: texture_3d<f32>;
@group(0) @binding(2) var E: texture_3d<f32>;
@group(0) @binding(3) var out: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let d = vec3i(textureDimensions(out));
  let c = vec3i(gid);
  if (any(c >= d)) { return; }
  let k = i32(u.spread);
  var sum = vec3f(0.0);
  for (var i = 0; i < 6; i++) {
    var o = vec3i(0);
    o[i / 2] = select(-k, k, (i & 1) == 1);
    sum += textureLoad(F, clamp(c + o, vec3i(0), d - 1), 0).rgb;
  }
  textureStore(out, c, vec4f(textureLoad(E, c, 0).rgb * 1.6 + sum * (0.93 / 6.0), 1.0));
}
`;

export interface GasLit {
  light: GPUTexture;
  soft: GPUTexture;
  glow: GPUTexture | null;
}

/** The lamps in a scratch buffer (give it back with `releaseScratch`). */
export function lampBuffer(gpu: NodeGpu, data: Float32Array): GPUBuffer {
  const b = gpu.scratch(data.byteLength, GPUBufferUsage.STORAGE, 'depth gas lamps');
  gpu.device.queue.writeBuffer(b, 0, data as BufferSource);
  return b;
}

export function lightGas(gpu: NodeGpu, run: GasRun, t: GasTextures, lamps: Lamps, shadows: number, flame: number[][] | null): GasLit {
  const device = gpu.device;
  const [nx, ny, nz] = t.box.n;
  const over = (k: number) => [nx, ny, nz].map((v) => Math.max(1, Math.ceil(v / k)));
  const light = run.volume('light', over(2));
  const soft0 = run.volume('soft0', over(8));
  const soft = run.volume('soft', over(8));
  const glow = flame ? [run.volume('glowE', over(4)), run.volume('glowA', over(4)), run.volume('glowB', over(4))] : null;
  const data = lampData(lamps);
  const lampBuf = lampBuffer(gpu, data.buffer);
  const smp = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const uniform = (spread: number) => {
    const raw = new ArrayBuffer(192);
    const f = new Float32Array(raw);
    const u = new Uint32Array(raw);
    f.set([...t.box.lo, t.box.size[1] / ny], 0);
    u.set([nx, ny, nz, spread], 4);
    f.set(data.uniform, 8);
    f[28] = shadows;
    (flame ?? []).forEach((c, i) => f.set([c[0], c[1], c[2], 1], 32 + i * 4));
    const b = gpu.scratch(raw.byteLength, GPUBufferUsage.UNIFORM, 'depth gas light uniforms');
    device.queue.writeBuffer(b, 0, raw);
    return b;
  };
  const buffers: GPUBuffer[] = [lampBuf];
  const enc = device.createCommandEncoder({ label: 'depth gas light' });
  const pass = enc.beginComputePass({ label: 'depth gas light' });
  const go = (label: string, code: string, spread: number, entries: (GPUTexture | GPUSampler | GPUBuffer | null)[], into: GPUTexture, uses = true) => {
    const pipe = gpu.computePipeline(label, code);
    const ub = uniform(spread);
    buffers.push(ub);
    pass.setPipeline(pipe);
    pass.setBindGroup(
      0,
      device.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries: [...(uses ? [{ binding: 0, resource: { buffer: ub, size: 192 } }] : []), ...entries.flatMap((e, i) => (e === null ? [] : [{ binding: i + 1, resource: 'createView' in e ? gpu.view(e) : 'mapState' in e ? { buffer: e } : e }]))],
      }),
    );
    pass.dispatchWorkgroups(Math.ceil(into.width / 4), Math.ceil(into.height / 4), Math.ceil(into.depthOrArrayLayers / 4));
  };
  go('depth-gas-soft1', SOFT1, 0, [t.gas, smp, soft0], soft0);
  go('depth-gas-soft2', SOFT2, 0, [soft0, soft], soft, false);
  go('depth-gas-light', LIGHT, 0, [t.gas, smp, light, lampBuf], light);
  let spread: GPUTexture | null = null;
  if (glow) {
    const [E, A, B] = glow;
    go('depth-gas-glow-emit', EMIT, 0, [t.gas, smp, E], E);
    let from = E;
    let to = A;
    for (const k of [1, 2, 3, 3, 2, 1]) {
      go('depth-gas-glow-spread', SPREAD, k, [from, E, to], to);
      spread = to;
      from = to;
      to = to === A ? B : A;
    }
  }
  pass.end();
  device.queue.submit([enc.finish()]);
  for (const b of buffers) gpu.releaseScratch(b);
  return { light, soft, glow: spread };
}
