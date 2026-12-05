/**
 * Rivers: where rain would run downhill and gather, on the GPU (compute shaders, deterministic).
 *
 * 1. Pits are filled from the edges inwards (a few hundred cheap rounds), so water finds its way to the edge of the land.
 * 2. Every cell sends one drop of rain downhill along the steepest way, adding 1 to every cell it passes (integer atomics, so the
 *    sum does not depend on the order). The count at a cell = how much land drains through it.
 * 3. Cells that drain more than a threshold are river; the result is a `line` texture (0 = no river, 0.2..1 = small to big river).
 *
 * The flow grid is at most 512 wide; the final carving pass (in the node) runs at the terrain's own size.
 * Heights are in CELL units (a terrain height of 1 is grid / 4 cells), the same convention as terrain-sim.ts.
 */
import type { TerrainValue } from '../types';
import { TERRAIN_SPLIT_WGSL } from './terrain';

interface RiverGpu {
  readonly device: GPUDevice;
  alloc(width: number, height: number, unit: number, format?: 'rgba8unorm' | 'rgba16float'): { texture: GPUTexture };
  scratch(size: number, usage: number, label?: string, opts?: { clear?: boolean }): GPUBuffer;
  releaseScratch(buffer: GPUBuffer): void;
  view(texture: GPUTexture): GPUTextureView;
  computePipeline(label: string, code: string, entryPoint?: string): GPUComputePipeline;
}

const HEADER = /* wgsl */ `
struct U { n: f32, f: f32, scale: f32, meander: f32, seed: f32, thr: f32, ratio: f32, eps: f32 };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var terr: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> wa: array<f32>;
@group(0) @binding(3) var<storage, read_write> wb: array<f32>;
@group(0) @binding(4) var<storage, read_write> acc: array<atomic<u32>>;
@group(0) @binding(5) var<storage, read_write> hh: array<f32>;
@group(0) @binding(6) var outTex: texture_storage_2d<rgba16float, write>;

fn touch() {
  // every kernel declares the same bindings so one bind group layout fits all of them
  var k = arrayLength(&wa) + arrayLength(&wb) + arrayLength(&acc) + arrayLength(&hh);
  k += textureDimensions(terr).x + textureDimensions(outTex).x;
  if (k == 0u) { wa[0] = u.n; atomicAdd(&acc[0], 0u); hh[0] = 0.0; wb[0] = 0.0; }
}
fn N() -> i32 { return i32(u.n); }
fn idx(x: i32, y: i32) -> u32 { let n = N(); return u32(clamp(y, 0, n - 1) * n + clamp(x, 0, n - 1)); }
fn inside(x: i32, y: i32) -> bool { return x >= 0 && y >= 0 && x < N() && y < N(); }
fn edge(x: i32, y: i32) -> bool { return x == 0 || y == 0 || x == N() - 1 || y == N() - 1; }
fn h21(p: vec2f) -> f32 {
  var p3 = fract(vec3f(p.xyx) * 0.1031 + u.seed * 0.0173);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2f(1.0, 0.0)), w.x), mix(h21(i + vec2f(0.0, 1.0)), h21(i + vec2f(1.0, 1.0)), w.x), w.y) * 2.0 - 1.0;
}
`;

const HELPERS = /* wgsl */ `
fn ground(x: i32, y: i32) -> f32 {
  let c = clamp(vec2i(i32((f32(x) + 0.5) * u.f), i32((f32(y) + 0.5) * u.f)), vec2i(0), vec2i(textureDimensions(terr)) - 1);
  return th(textureLoad(terr, c, 0)) * u.scale;
}
// how much the ground rises and falls within 6 cells: 0 on flat land
fn range6(x: i32, y: i32) -> f32 {
  var lo = 1.0e9; var hi = -1.0e9;
  for (var k = -2; k <= 2; k++) {
    for (var j = -2; j <= 2; j++) {
      let g = ground(x + j * 3, y + k * 3);
      lo = min(lo, g); hi = max(hi, g);
    }
  }
  return hi - lo;
}
fn relief(x: i32, y: i32) -> f32 { return clamp(range6(x, y) * 4.0, 0.0, 1.0); }
`;

/* The ground (plus a little low-frequency wobble so rivers wind on flat land). Interior cells start "flooded" high; edges drain. */
const K_INIT = /* wgsl */ `
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  touch();
  let x = i32(g.x); let y = i32(g.y);
  if (!inside(x, y)) { return; }
  let p = vec2f(f32(x), f32(y));
  let src = vec2i(i32((f32(x) + 0.5) * u.f), i32((f32(y) + 0.5) * u.f));
  var h = th(textureLoad(terr, src, 0)) * u.scale;
  // the wobble only matters where there is some relief: dead flat land stays dead flat (no water runs there)
  h += u.meander * 4.0 * relief(x, y) * (vnoise(p / 22.0) + 0.5 * vnoise(p / 9.0 + 7.0));
  let i = idx(x, y);
  hh[i] = h;
  wa[i] = select(h + 100000.0, h, edge(x, y));
  wb[i] = wa[i];
}`;

/* Pit filling, one round: the water level of a cell is the lower of itself and its lowest neighbour plus a hair, but never below the ground. */
const K_FILL = /* wgsl */ `
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  touch();
  let x = i32(g.x); let y = i32(g.y);
  if (!inside(x, y)) { return; }
  let i = idx(x, y);
  if (edge(x, y)) { wb[i] = wa[i]; return; }
  var m = 1.0e9;
  for (var dy = -1; dy <= 1; dy++) {
    for (var dx = -1; dx <= 1; dx++) {
      if (dx == 0 && dy == 0) { continue; }
      m = min(m, wa[idx(x + dx, y + dy)]);
    }
  }
  // a little per-cell variation in the hair makes the water in a filled basin wander instead of running in straight lines
  wb[i] = max(hh[i], min(wa[i], m + u.eps * (0.3 + 3.0 * h21(vec2f(f32(x), f32(y)) + 91.0))));
}`;

/* Every cell's rain follows the steepest way down and adds one to every cell on the way. */
const K_FLOW = /* wgsl */ `
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  touch();
  var x = i32(g.x); var y = i32(g.y);
  if (!inside(x, y)) { return; }
  for (var s = 0; s < 4096; s++) {
    let cur = wa[idx(x, y)];
    atomicAdd(&acc[idx(x, y)], 1u);
    if (edge(x, y)) { break; }
    var best = 0.0; var bx = x; var by = y;
    for (var dy = -1; dy <= 1; dy++) {
      for (var dx = -1; dx <= 1; dx++) {
        if (dx == 0 && dy == 0) { continue; }
        let d = (cur - wa[idx(x + dx, y + dy)]) / select(1.0, 1.41421356, dx != 0 && dy != 0);
        if (d > best) { best = d; bx = x + dx; by = y + dy; }
      }
    }
    if (bx == x && by == y) { break; }
    x = bx; y = by;
  }
}`;

/* The river line: 0 where little land drains through, 0.2 at the threshold growing to 1 for the biggest rivers. */
const K_FINISH = /* wgsl */ `
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  touch();
  let x = i32(g.x); let y = i32(g.y);
  if (!inside(x, y)) { return; }
  let a = f32(atomicLoad(&acc[idx(x, y)]));
  var s = 0.0;
  if (a >= u.thr && range6(x, y) > 0.15) { s = clamp(0.2 + 0.8 * log(a / u.thr) / log(u.ratio), 0.0, 1.0); }
  textureStore(outTex, vec2i(x, y), vec4f(s, 0.0, 0.0, 0.0));
}`;

export interface RiverSettings {
  /** How much land must drain through a cell (in cells of a 512 grid) for it to be a river. */
  threshold: number;
  /** Wobble that makes the rivers wind, 0..1. */
  meander: number;
  seed: number;
}

/** The river lines of a terrain as a square rgba16float texture (`.r` = 0 none, 0.2..1 small to big river). Its size is the flow grid. */
export function riverLines(gpu: RiverGpu, src: TerrainValue, s: RiverSettings): { texture: GPUTexture; size: number } {
  const m = Math.min(src.size, 512);
  const device = gpu.device;
  const cells = m * m;
  const buf = GPUBufferUsage.STORAGE;
  const uni = gpu.scratch(8 * 4, GPUBufferUsage.UNIFORM, 'terrain-rivers-u');
  const wa = gpu.scratch(cells * 4, buf, 'terrain-rivers-a');
  const wb = gpu.scratch(cells * 4, buf, 'terrain-rivers-b');
  const hh = gpu.scratch(cells * 4, buf, 'terrain-rivers-h');
  const acc = gpu.scratch(cells * 4, buf, 'terrain-rivers-acc', { clear: true });
  const out = gpu.alloc(m, m, 1, 'rgba16float').texture;
  const scale = m / 4;
  const area = (m / 512) ** 2;
  device.queue.writeBuffer(uni, 0, new Float32Array([m, src.size / m, scale, s.meander, s.seed * 1.37, Math.max(2, s.threshold * area), 64, 0.002]));
  const pipes = new Map<string, GPUComputePipeline>();
  const pipe = (k: string, code: string) => {
    let p = pipes.get(k);
    if (!p) pipes.set(k, (p = gpu.computePipeline(`terrain-rivers-${k}`, TERRAIN_SPLIT_WGSL + HEADER + HELPERS + code)));
    return p;
  };
  const groups = new Map<string, GPUBindGroup>();
  const group = (k: string, code: string, swapped: boolean) => {
    const key = `${k}${swapped}`;
    let g = groups.get(key);
    if (!g) {
      g = device.createBindGroup({
        layout: pipe(k, code).getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: uni } },
          { binding: 1, resource: gpu.view(src.texture) },
          { binding: 2, resource: { buffer: swapped ? wb : wa, size: cells * 4 } },
          { binding: 3, resource: { buffer: swapped ? wa : wb, size: cells * 4 } },
          { binding: 4, resource: { buffer: acc, size: cells * 4 } },
          { binding: 5, resource: { buffer: hh, size: cells * 4 } },
          { binding: 6, resource: gpu.view(out) },
        ],
      });
      groups.set(key, g);
    }
    return g;
  };
  const enc = device.createCommandEncoder({ label: 'terrain-rivers' });
  const pass = enc.beginComputePass({ label: 'terrain-rivers' });
  const wg = Math.ceil(m / 8);
  const step = (k: string, code: string, swapped = false) => {
    pass.setPipeline(pipe(k, code));
    pass.setBindGroup(0, group(k, code, swapped));
    pass.dispatchWorkgroups(wg, wg);
  };
  step('init', K_INIT);
  // an even number of rounds leaves the filled levels in `wa`
  const rounds = 2 * Math.ceil(m * 0.4);
  for (let i = 0; i < rounds; i += 2) {
    step('fill', K_FILL, false);
    step('fill', K_FILL, true);
  }
  step('flow', K_FLOW);
  step('finish', K_FINISH);
  pass.end();
  device.queue.submit([enc.finish()]);
  for (const b of [uni, wa, wb, hh, acc]) gpu.releaseScratch(b);
  return { texture: out, size: m };
}
