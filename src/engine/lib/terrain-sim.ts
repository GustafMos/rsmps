/**
 * Terrain simulations on the GPU (compute shaders, f32 buffers): rain erosion (water flowing downhill carries soil from steep fast
 * streams and drops it where the water slows) and crumbling (slopes steeper than a limit slide down until they are no steeper).
 *
 * Heights are simulated in CELL units: a terrain height of 1 is size / 4 cells tall, which is the steepness Terrain 3D draws at its
 * default Width (6) and Height (1.5). So a slope in the simulation is the slope the user sees, at every Detail.
 *
 * The result is written straight into a new rgba16float terrain texture. Same input and settings = same result (no randomness).
 */
import type { TerrainValue } from '../types';
import { TERRAIN_SPLIT_WGSL } from './terrain';

interface SimGpu {
  readonly device: GPUDevice;
  alloc(width: number, height: number, unit: number, format?: 'rgba8unorm' | 'rgba16float'): { texture: GPUTexture };
  scratch(size: number, usage: number, label?: string, opts?: { clear?: boolean }): GPUBuffer;
  releaseScratch(buffer: GPUBuffer): void;
  view(texture: GPUTexture): GPUTextureView;
  computePipeline(label: string, code: string, entryPoint?: string): GPUComputePipeline;
  recycle(image: { texture: GPUTexture }): void;
}

/** Masks a simulation makes, packed one per channel of one rgba16float texture (`names[0]` in r, ... values 0..1, a = 1). */
export interface PackedMasks {
  texture: GPUTexture;
  names: string[];
}
/** What one run of a simulation makes. */
export interface SimResult {
  terrain: TerrainValue;
  masks?: PackedMasks;
}

/** The largest square (cells per side) one run can hold: four f32 vec4 buffers must each fit a storage binding. 2048 on a default device. */
export function maxSimSide(gpu: { device: GPUDevice }): number {
  const bytes = Math.min(gpu.device.limits.maxStorageBufferBindingSize, gpu.device.limits.maxBufferSize);
  return Math.min(2048, 2 ** Math.floor(Math.log2(Math.sqrt(bytes / 16))));
}

/* Uniforms: one block shared by every kernel. */
const U_FLOATS = 20;
const HEADER = /* wgsl */ `${TERRAIN_SPLIT_WGSL}
struct U {
  n: f32, scale: f32, dt: f32, rain: f32,
  capacity: f32, erode: f32, deposit: f32, evaporate: f32,
  pipe: f32, talus: f32, slide: f32, minTilt: f32,
  depthLimit: f32, pad0: f32, pad1: f32, pad2: f32,
  kFlow: f32, kWear: f32, kDeposit: f32, masks: f32,
};
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var terr: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> stA: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> stB: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> fl: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> ve: array<vec4f>;
@group(0) @binding(6) var outTex: texture_storage_2d<rgba16float, write>;
@group(0) @binding(7) var maskTex: texture_storage_2d<rgba16float, write>;

fn touch() {
  // every kernel declares the same bindings so one bind group layout fits all of them
  var k = arrayLength(&stA) + arrayLength(&stB) + arrayLength(&fl) + arrayLength(&ve);
  k += textureDimensions(terr).x + textureDimensions(outTex).x + textureDimensions(maskTex).x;
  if (k == 0u) { stA[0] = vec4f(u.n); }
}
fn N() -> i32 { return i32(u.n); }
fn idx(x: i32, y: i32) -> u32 { let n = N(); return u32(clamp(y, 0, n - 1) * n + clamp(x, 0, n - 1)); }
fn inside(x: i32, y: i32) -> bool { return x >= 0 && y >= 0 && x < N() && y < N(); }
`;

const K_INIT = /* wgsl */ `
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  touch();
  let x = i32(g.x); let y = i32(g.y);
  if (!inside(x, y)) { return; }
  let h = th(textureLoad(terr, vec2i(x, y), 0)) * u.scale;
  let i = idx(x, y);
  stA[i] = vec4f(h, 0.0, 0.0, 0.0);
  fl[i] = vec4f(0.0);
  ve[i] = vec4f(0.0);
}`;

/* Erosion step 1: rain, then how much water leaves this cell toward each neighbour (left, right, up, down). Edges let water drain away. */
const K_FLUX = /* wgsl */ `
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  touch();
  let x = i32(g.x); let y = i32(g.y);
  if (!inside(x, y)) { return; }
  let i = idx(x, y);
  // rain falls evenly, so it raises this cell and its neighbours alike: only the depth here needs it
  let c = stA[i];
  let w = c.y + u.rain * u.dt;
  let H = c.x + c.y;
  // a neighbour outside the land is a drain at the height of this cell's ground
  let hl = select(c.x, stA[idx(x - 1, y)].x + stA[idx(x - 1, y)].y, inside(x - 1, y));
  let hr = select(c.x, stA[idx(x + 1, y)].x + stA[idx(x + 1, y)].y, inside(x + 1, y));
  let ht = select(c.x, stA[idx(x, y - 1)].x + stA[idx(x, y - 1)].y, inside(x, y - 1));
  let hb = select(c.x, stA[idx(x, y + 1)].x + stA[idx(x, y + 1)].y, inside(x, y + 1));
  var f = max(vec4f(0.0), fl[i] + u.dt * u.pipe * (vec4f(H) - vec4f(hl, hr, ht, hb)));
  let total = f.x + f.y + f.z + f.w;
  if (total > 0.0) { f *= min(1.0, w / (total * u.dt)); }
  fl[i] = f;
}`;

/* Erosion step 2: move the water, find its speed, and let fast water on a slope pick up soil while slow water drops it. Writes stB. */
const K_WATER = /* wgsl */ `
fn fin(x: i32, y: i32, k: i32) -> f32 {
  if (!inside(x, y)) { return 0.0; }
  return fl[idx(x, y)][k];
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  touch();
  let x = i32(g.x); let y = i32(g.y);
  if (!inside(x, y)) { return; }
  let i = idx(x, y);
  let c = stA[i];
  let f = fl[i];
  // inflow: the left neighbour's flow to the right, the right neighbour's flow to the left, ...
  let inL = fin(x - 1, y, 1); let inR = fin(x + 1, y, 0); let inT = fin(x, y - 1, 3); let inB = fin(x, y + 1, 2);
  let dv = u.dt * ((inL + inR + inT + inB) - (f.x + f.y + f.z + f.w));
  let w = max(0.0, c.y + u.rain * u.dt + dv);
  let mean = max(0.5 * (c.y + w), 0.0005);
  var v = vec2f(0.5 * (inL - f.x + f.y - inR), 0.5 * (inT - f.z + f.w - inB)) / mean;
  let sp = length(v);
  if (sp > 4.0) { v *= 4.0 / sp; }
  // slope of the ground
  let gx = 0.5 * (stA[idx(x + 1, y)].x - stA[idx(x - 1, y)].x);
  let gy = 0.5 * (stA[idx(x, y + 1)].x - stA[idx(x, y - 1)].x);
  let g2 = gx * gx + gy * gy;
  let tilt = max(sqrt(g2 / (1.0 + g2)), u.minTilt);
  // shallow sheets of water carry little: full strength from depthLimit on
  let depthK = clamp(w / u.depthLimit, 0.0, 1.0);
  let cap = u.capacity * tilt * length(v) * depthK;
  var h = c.x; var s = c.z;
  // the three masks (Flow, Wear, Deposit) are summed over the rounds inside this kernel: .z / .w of the speed, .w of the state
  var wear = 0.0; var dep = 0.0;
  if (cap > s) {
    let d = min(u.erode * (cap - s), 0.05);
    h -= d; s += d; wear = d;
  } else {
    let d = u.deposit * (s - cap);
    h += d; s -= d; dep = d;
  }
  stB[i] = vec4f(h, w, s, c.w + dep);
  let prev = ve[i];
  ve[i] = vec4f(v, prev.z + length(v) * w, prev.w + wear);
}`;

/* Erosion step 3: the soil in the water travels with it (read where it came from), and some water evaporates. Reads stA, writes stB. */
const K_CARRY = /* wgsl */ `
fn sed(p: vec2f) -> f32 {
  let q = clamp(p, vec2f(0.0), vec2f(u.n - 1.0));
  let b = vec2i(floor(q)); let t = q - floor(q);
  let a00 = stA[idx(b.x, b.y)].z; let a10 = stA[idx(b.x + 1, b.y)].z;
  let a01 = stA[idx(b.x, b.y + 1)].z; let a11 = stA[idx(b.x + 1, b.y + 1)].z;
  return mix(mix(a00, a10, t.x), mix(a01, a11, t.x), t.y);
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  touch();
  let x = i32(g.x); let y = i32(g.y);
  if (!inside(x, y)) { return; }
  let i = idx(x, y);
  let c = stA[i];
  let v = ve[i].xy;
  let s = sed(vec2f(f32(x), f32(y)) - v * u.dt);
  // a lone spike or pit (sharper than talus against its neighbours' average) is evened out: wet soil does not stand in needles
  let mean = 0.25 * (stA[idx(x - 1, y)].x + stA[idx(x + 1, y)].x + stA[idx(x, y - 1)].x + stA[idx(x, y + 1)].x);
  let dev = c.x - mean;
  let h = c.x - sign(dev) * max(0.0, abs(dev) - u.talus) * u.slide;
  stB[i] = vec4f(h, c.y * (1.0 - u.evaporate * u.dt), s, c.w);
}`;

/* Crumbling step 1: how much ground slides from this cell to each of its eight neighbours (orthogonal in fl, diagonal in ve). */
const K_SLIDE = /* wgsl */ `
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  touch();
  let x = i32(g.x); let y = i32(g.y);
  if (!inside(x, y)) { return; }
  let i = idx(x, y);
  let h = stA[i].x;
  let d0 = vec4f(h) - vec4f(stA[idx(x - 1, y)].x, stA[idx(x + 1, y)].x, stA[idx(x, y - 1)].x, stA[idx(x, y + 1)].x);
  let d1 = vec4f(h) - vec4f(stA[idx(x - 1, y - 1)].x, stA[idx(x + 1, y - 1)].x, stA[idx(x - 1, y + 1)].x, stA[idx(x + 1, y + 1)].x);
  // only the part above the steepest allowed slope moves
  let e0 = max(vec4f(0.0), d0 - vec4f(u.talus));
  let e1 = max(vec4f(0.0), d1 - vec4f(u.talus * 1.41421356));
  let total = dot(e0, vec4f(1.0)) + dot(e1, vec4f(1.0));
  var k = 0.0;
  if (total > 0.0) {
    let biggest = max(max(max(d0.x, d0.y), max(d0.z, d0.w)), max(max(d1.x, d1.y), max(d1.z, d1.w)));
    // moving half of the excess keeps it stable; slide = how much of that per step
    k = u.slide * 0.5 * max(0.0, biggest - u.talus) / total;
  }
  fl[i] = e0 * k;
  ve[i] = e1 * k;
}`;

/* Crumbling step 2: apply what slid out and what slid in. Reads stA, writes stB. */
const K_SETTLE = /* wgsl */ `
fn o0(x: i32, y: i32, k: i32) -> f32 { if (!inside(x, y)) { return 0.0; } return fl[idx(x, y)][k]; }
fn o1(x: i32, y: i32, k: i32) -> f32 { if (!inside(x, y)) { return 0.0; } return ve[idx(x, y)][k]; }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  touch();
  let x = i32(g.x); let y = i32(g.y);
  if (!inside(x, y)) { return; }
  let i = idx(x, y);
  let c = stA[i];
  let out = dot(fl[i], vec4f(1.0)) + dot(ve[i], vec4f(1.0));
  // the left neighbour's slide to its right reaches here, and so on
  let inn = o0(x - 1, y, 1) + o0(x + 1, y, 0) + o0(x, y - 1, 3) + o0(x, y + 1, 2)
    + o1(x - 1, y - 1, 3) + o1(x + 1, y - 1, 2) + o1(x - 1, y + 1, 1) + o1(x + 1, y + 1, 0);
  stB[i] = vec4f(c.x - out + inn, c.y, c.z, c.w);
}`;

const K_FINISH = /* wgsl */ `
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  touch();
  let x = i32(g.x); let y = i32(g.y);
  if (!inside(x, y)) { return; }
  let i = idx(x, y);
  let c = stA[i];
  // soil still in the water settles where it is
  textureStore(outTex, vec2i(x, y), vec4f(tsplit((c.x + c.z) / u.scale), 0.0, 0.0));
  if (u.masks > 0.5) {
    // squash the sums to 0..1 (no extra pass to find the largest): 1 - exp(-k * sum)
    let m = ve[i];
    textureStore(maskTex, vec2i(x, y), vec4f(1.0 - exp(-u.kFlow * m.z), 1.0 - exp(-u.kWear * m.w), 1.0 - exp(-u.kDeposit * c.w), 1.0));
  }
}`;

export interface ErosionSettings {
  /** Erosion rounds (each moves water about one cell). */
  steps: number;
  /** Rain per round (cell units). */
  rain: number;
  /** How much soil fast water can carry. */
  capacity: number;
  /** How quickly water picks soil up / puts it down. */
  erode: number;
  deposit: number;
  evaporate: number;
}

export interface CrumbleSettings {
  steps: number;
  /** Steepest slope that stays, as rise over run. */
  slope: number;
  /** Share of the excess that moves per round, 0..1. */
  slide: number;
}

export interface ErosionSettings {
  /** Erosion rounds (each moves water about one cell). */
  steps: number;
  /** Rain per round (cell units). */
  rain: number;
  /** How much soil fast water can carry. */
  capacity: number;
  /** How quickly water picks soil up / puts it down. */
  erode: number;
  deposit: number;
  evaporate: number;
}

export interface CrumbleSettings {
  steps: number;
  /** Steepest slope that stays, as rise over run. */
  slope: number;
  /** Share of the excess that moves per round, 0..1. */
  slide: number;
}

type Kernel = 'init' | 'flux' | 'water' | 'carry' | 'slide' | 'settle' | 'finish';
const CODE: Record<Kernel, string> = { init: K_INIT, flux: K_FLUX, water: K_WATER, carry: K_CARRY, slide: K_SLIDE, settle: K_SETTLE, finish: K_FINISH };

/** Runs a list of kernels over the terrain and returns the new terrain. `plan` gets `step(kernel, swap)`; swap = read stB, write stA. */
function simulate(gpu: SimGpu, src: TerrainValue, uniforms: number[], plan: (step: (k: Kernel, swapped: boolean) => void) => { swapped: boolean }, maskNames?: string[]): SimResult {
  const n = src.size;
  if (n > maxSimSide(gpu)) throw new Error(`terrain simulation: ${n} cells per side is more than one run can hold (use the window grid: lib/terrain-windows.ts)`);
  const device = gpu.device;
  const cells = n * n * 16;
  const usage = GPUBufferUsage.STORAGE;
  const uni = gpu.scratch(U_FLOATS * 4, GPUBufferUsage.UNIFORM, 'terrain-sim-u');
  const a = gpu.scratch(cells, usage, 'terrain-sim-a');
  const b = gpu.scratch(cells, usage, 'terrain-sim-b');
  const f = gpu.scratch(cells, usage, 'terrain-sim-flow');
  const v = gpu.scratch(cells, usage, 'terrain-sim-vel');
  const out = gpu.alloc(n, n, 1, 'rgba16float').texture;
  // the masks are only written when asked for: otherwise the kernel's mask binding is a 1 x 1 texture that is never written
  const maskImg = gpu.alloc(maskNames ? n : 1, maskNames ? n : 1, 1, 'rgba16float');
  const data = new Float32Array(U_FLOATS);
  data.set(uniforms.slice(0, U_FLOATS));
  data[19] = maskNames ? 1 : 0;
  device.queue.writeBuffer(uni, 0, data);
  const pipes = new Map<Kernel, GPUComputePipeline>();
  const pipe = (k: Kernel) => {
    let p = pipes.get(k);
    if (!p) pipes.set(k, (p = gpu.computePipeline(`terrain-sim-${k}`, HEADER + CODE[k])));
    return p;
  };
  const groups = new Map<string, GPUBindGroup>();
  const group = (k: Kernel, swapped: boolean) => {
    const key = `${k}${swapped}`;
    let g = groups.get(key);
    if (!g) {
      g = device.createBindGroup({
        layout: pipe(k).getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: uni } },
          { binding: 1, resource: gpu.view(src.texture) },
          { binding: 2, resource: { buffer: swapped ? b : a, size: cells } },
          { binding: 3, resource: { buffer: swapped ? a : b, size: cells } },
          { binding: 4, resource: { buffer: f, size: cells } },
          { binding: 5, resource: { buffer: v, size: cells } },
          { binding: 6, resource: gpu.view(out) },
          { binding: 7, resource: gpu.view(maskImg.texture) },
        ],
      });
      groups.set(key, g);
    }
    return g;
  };
  const enc = device.createCommandEncoder({ label: 'terrain-sim' });
  const pass = enc.beginComputePass({ label: 'terrain-sim' });
  const wg = Math.ceil(n / 8);
  const step = (k: Kernel, swapped: boolean) => {
    pass.setPipeline(pipe(k));
    pass.setBindGroup(0, group(k, swapped));
    pass.dispatchWorkgroups(wg, wg);
  };
  step('init', false);
  const end = plan(step);
  step('finish', end.swapped);
  pass.end();
  device.queue.submit([enc.finish()]);
  for (const buf of [uni, a, b, f, v]) gpu.releaseScratch(buf);
  const terrain: TerrainValue = { kind: 'terrain', texture: out, size: n, region: src.region };
  if (src.place) terrain.place = src.place;
  if (maskNames) return { terrain, masks: { texture: maskImg.texture, names: maskNames } };
  gpu.recycle(maskImg);
  return { terrain };
}

/** Cell units per terrain height unit: a height of 1 is n / 4 cells. */
const heightScale = (n: number) => n / 4;

/** The masks a rain erosion run can make, in channel order. */
export const EROSION_MASKS = ['flow', 'wear', 'deposit'];

/**
 * Rain erosion: gullies, river valleys and soft fans of soil at their feet. With `masks` it also returns Flow (where water ran), Wear (where
 * soil was taken away) and Deposit (where it piled up), 0..1, summed inside the same kernels (no extra pass). Needs src.size <= maxSimSide.
 */
export function erodeTerrainMasks(gpu: SimGpu, src: TerrainValue, s: ErosionSettings, masks: boolean): SimResult {
  if (s.steps <= 0) return { terrain: src };
  const n = src.size;
  // Squash constants: a cell where water ran / soil moved all the time ends near 1, dry or untouched ground near 0. They are per round, so a longer run does not wash everything out.
  const steps = s.steps;
  const kFlow = 2 / steps;
  const kWear = 2.5 / Math.sqrt(steps);
  const kDeposit = 30 / Math.sqrt(steps);
  return simulate(gpu, src, [n, heightScale(n), 0.25, s.rain, s.capacity, s.erode, s.deposit, s.evaporate, 1, 0.35, 0.5, 0.04, 0.2, 0, 0, 0, kFlow, kWear, kDeposit, 0], (step) => {
    // the state lives in A between rounds: flux (A), water (A -> B), carry (B -> A)
    for (let i = 0; i < s.steps; i++) {
      step('flux', false);
      step('water', false);
      step('carry', true);
    }
    return { swapped: false };
  }, masks ? EROSION_MASKS : undefined);
}

/** Rain erosion without masks (see `erodeTerrainMasks`). */
export function erodeTerrain(gpu: SimGpu, src: TerrainValue, s: ErosionSettings): TerrainValue {
  return erodeTerrainMasks(gpu, src, s, false).terrain;
}

/** Crumbling: slopes steeper than `slope` slide down into scree until they are no steeper. Needs src.size <= maxSimSide. */
export function crumbleTerrain(gpu: SimGpu, src: TerrainValue, s: CrumbleSettings): TerrainValue {
  if (s.steps <= 0) return src;
  const n = src.size;
  let swapped = false;
  return simulate(gpu, src, [n, heightScale(n), 1, 0, 0, 0, 0, 0, 0, s.slope, s.slide, 0, 1, 0, 0, 0, 0, 0, 0, 0], (step) => {
    for (let i = 0; i < s.steps; i++) {
      step('slide', swapped);
      step('settle', swapped);
      swapped = !swapped;
    }
    return { swapped };
  }).terrain;
}
