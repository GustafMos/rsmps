/**
 * Nature simulations on the GPU (compute shaders, f32 buffers): snow (falls above a line, slides off steep slopes, gathers in hollows),
 * glaciers (ice builds up above a line, flows downhill and grinds U-shaped valleys), coastlines (waves wear the land into beaches and
 * cliffs next to the sea) and lakes (every hollow fills up to the lowest point of its rim).
 *
 * Same conventions as terrain-sim.ts: heights are simulated in CELL units (a terrain height of 1 is size / 4 cells at the default tile
 * width; in a window it is density / 4, so the slope is the slope the user sees at every Detail), the result is written split (r + g),
 * and the same input and settings always give the same result (no randomness). Every step is one compute dispatch over all cells; there
 * are no CPU loops over cells. A run holds four f32 vec4 buffers, so it needs `src.size <= maxSimSide`; bigger requests go through the
 * window grid (lib/terrain-windows.ts `simulateOver`), exactly like Erosion and Crumble.
 *
 * Each run returns a `SimResult`: the new terrain plus packed masks (one per channel, 0..1) for the window grid to blend.
 */
import type { MaskValue, TerrainValue } from '../types';
import { TERRAIN_SPLIT_WGSL, terrainTex } from './terrain';
import type { PackedMasks, SimResult } from './terrain-sim';

interface SimGpu {
  readonly device: GPUDevice;
  alloc(width: number, height: number, unit: number, format?: 'rgba8unorm' | 'rgba16float'): { texture: GPUTexture };
  scratch(size: number, usage: number, label?: string, opts?: { clear?: boolean }): GPUBuffer;
  releaseScratch(buffer: GPUBuffer): void;
  view(texture: GPUTexture): GPUTextureView;
  computePipeline(label: string, code: string, entryPoint?: string): GPUComputePipeline;
  recycle(image: { texture: GPUTexture }): void;
}

const N_PARAMS = 24;
/** Shared by every kernel: one uniform block (n, scale, masks flag and 24 settings P(0..23)) and the same eight bindings. */
const HEADER = /* wgsl */ `${TERRAIN_SPLIT_WGSL}
struct U { n: f32, scale: f32, masks: f32, pad: f32, p: array<vec4f, 6> };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var terr: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> stA: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> stB: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> fl: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> ve: array<vec4f>;
@group(0) @binding(6) var outTex: texture_storage_2d<rgba16float, write>;
@group(0) @binding(7) var maskTex: texture_storage_2d<rgba16float, write>;

fn P(i: u32) -> f32 { return u.p[i >> 2u][i & 3u]; }
fn touch() {
  // every kernel declares the same bindings so one bind group layout fits all of them
  var k = arrayLength(&stA) + arrayLength(&stB) + arrayLength(&fl) + arrayLength(&ve);
  k += textureDimensions(terr).x + textureDimensions(outTex).x + textureDimensions(maskTex).x;
  if (k == 0u) { stA[0] = vec4f(u.n); }
}
fn N() -> i32 { return i32(u.n); }
fn idx(x: i32, y: i32) -> u32 { let n = N(); return u32(clamp(y, 0, n - 1) * n + clamp(x, 0, n - 1)); }
fn inside(x: i32, y: i32) -> bool { return x >= 0 && y >= 0 && x < N() && y < N(); }
// ground height of the input terrain in cells (edge texels continue outward)
fn gH(x: i32, y: i32) -> f32 { return th(textureLoad(terr, vec2i(clamp(x, 0, N() - 1), clamp(y, 0, N() - 1)), 0)) * u.scale; }
fn grad(x: i32, y: i32) -> vec2f { return vec2f(0.5 * (gH(x + 1, y) - gH(x - 1, y)), 0.5 * (gH(x, y + 1) - gH(x, y - 1))); }
`;

const BODY = (code: string) => `@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  touch();
  let x = i32(g.x); let y = i32(g.y);
  if (!inside(x, y)) { return; }
  let i = idx(x, y);
${code}
}`;

/** One kernel: `code` runs per cell (x, y, i are defined); `lines`: one thread per row / column instead (`t` is the line, 64 per group). */
type Kernels = Record<string, { wgsl: string; lines?: boolean }>;
const cell = (code: string, extra = '') => ({ wgsl: `${extra}\n${BODY(code)}` });
const line = (code: string, extra = '') => ({
  wgsl: `${extra}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g: vec3u) {
  touch();
  let t = i32(g.x);
  if (t >= N()) { return; }
${code}
}`,
  lines: true,
});

interface RunOptions {
  /** Cells per terrain height unit (density / 4). */
  scale: number;
  /** Up to 24 settings, read in WGSL as P(0) ... */
  p: number[];
  kernels: Kernels;
  /** Runs the steps. `step(name, swapped)`: swapped = read stB, write stA (kernels are written "read stA, write stB" or in place). */
  plan(step: (kernel: string, swapped: boolean) => void): { swapped: boolean };
  maskNames?: string[];
}

/** Runs the kernels `init` ... `finish` over a terrain. `init` and `finish` always exist; `finish` writes `outTex` (and `maskTex` when `u.masks > 0.5`). */
function run(gpu: SimGpu, src: TerrainValue, o: RunOptions): SimResult {
  const n = src.size;
  const device = gpu.device;
  const cells = n * n * 16;
  const usage = GPUBufferUsage.STORAGE;
  const uni = gpu.scratch((4 + N_PARAMS) * 4, GPUBufferUsage.UNIFORM, 'terrain-nature-u');
  const a = gpu.scratch(cells, usage, 'terrain-nature-a');
  const b = gpu.scratch(cells, usage, 'terrain-nature-b');
  const f = gpu.scratch(cells, usage, 'terrain-nature-c');
  const v = gpu.scratch(cells, usage, 'terrain-nature-d');
  const out = gpu.alloc(n, n, 1, 'rgba16float').texture;
  const maskImg = gpu.alloc(o.maskNames ? n : 1, o.maskNames ? n : 1, 1, 'rgba16float');
  const data = new Float32Array(4 + N_PARAMS);
  data[0] = n;
  data[1] = o.scale;
  data[2] = o.maskNames ? 1 : 0;
  data.set(o.p.slice(0, N_PARAMS), 4);
  device.queue.writeBuffer(uni, 0, data);
  const pipes = new Map<string, GPUComputePipeline>();
  const pipe = (k: string) => {
    let p = pipes.get(k);
    if (!p) pipes.set(k, (p = gpu.computePipeline(`terrain-nature-${k}`, HEADER + o.kernels[k].wgsl)));
    return p;
  };
  const groups = new Map<string, GPUBindGroup>();
  const group = (k: string, swapped: boolean) => {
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
  const enc = device.createCommandEncoder({ label: 'terrain-nature' });
  const pass = enc.beginComputePass({ label: 'terrain-nature' });
  const wg = Math.ceil(n / 8);
  const step = (k: string, swapped: boolean) => {
    pass.setPipeline(pipe(k));
    pass.setBindGroup(0, group(k, swapped));
    if (o.kernels[k].lines) pass.dispatchWorkgroups(Math.ceil(n / 64), 1);
    else pass.dispatchWorkgroups(wg, wg);
  };
  step('init', false);
  const end = o.plan(step);
  step('finish', end.swapped);
  pass.end();
  device.queue.submit([enc.finish()]);
  for (const buf of [uni, a, b, f, v]) gpu.releaseScratch(buf);
  const terrain: TerrainValue = { kind: 'terrain', texture: out, size: n, region: src.region };
  if (src.place) terrain.place = src.place;
  if (o.maskNames) return { terrain, masks: { texture: maskImg.texture, names: o.maskNames } };
  gpu.recycle(maskImg);
  return { terrain };
}

/** Rounds the number of steps for a size: the same distance of land at every Detail (512 is the reference). */
export const stepsFor = (base: number, size: number, extent = 1): number => Math.max(1, Math.round(base * Math.max(0.5, size / extent / 512)));

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Snow                                                                                                                           */
/* ------------------------------------------------------------------------------------------------------------------------------ */

export interface SnowSettings {
  /** Height (terrain units) where snow starts; it is thin there and full above `line + band`. */
  line: number;
  band: number;
  /** Snow depth at full cover, in terrain height units. */
  depth: number;
  /** Direction toward the sun in the picture (x right, y toward the viewer), unit length. */
  sun: [number, number];
  /** 0..1: how much less snow stays on steep slopes. */
  flatBias: number;
  /** 0..1: how much more snow on the side away from the sun. */
  shade: number;
  /** Steepest slope (rise over run) the snow stays on. */
  hold: number;
  steps: number;
}

export const SNOW_MASKS = ['snow'];

const SNOW: Kernels = {
  // fresh snow on every cell above the line: more on flat ground and on the side away from the sun
  init: cell(`
  let h = gH(x, y);
  let gr = grad(x, y);
  let slope = length(gr);
  let hn = h / u.scale;
  let up = smoothstep(P(0) - P(1), P(0) + P(1), hn);
  let boost = 1.0 + 0.8 * clamp((hn - P(0)) / max(0.05, 1.0 - P(0)), 0.0, 1.0);
  let flat = 1.0 - P(7) * smoothstep(0.3, 1.3, slope);
  // the ground rises toward the sun: that slope faces away from it and stays in the shade
  let shade = clamp(1.0 + P(8) * dot(gr, vec2f(P(3), P(4))) / (slope + 0.4), 0.25, 1.8);
  stA[i] = vec4f(h, P(2) * up * boost * flat * shade, 0.0, 0.0);
  fl[i] = vec4f(0.0);
  ve[i] = vec4f(0.0);`),
  // how much snow leaves this cell toward each of its eight neighbours: only the part that makes the snow surface steeper than it holds
  slide: cell(`
  let c = stA[i];
  let t = c.x + c.y;
  let ts = vec4f(stA[idx(x - 1, y)].x + stA[idx(x - 1, y)].y, stA[idx(x + 1, y)].x + stA[idx(x + 1, y)].y, stA[idx(x, y - 1)].x + stA[idx(x, y - 1)].y, stA[idx(x, y + 1)].x + stA[idx(x, y + 1)].y);
  let td = vec4f(stA[idx(x - 1, y - 1)].x + stA[idx(x - 1, y - 1)].y, stA[idx(x + 1, y - 1)].x + stA[idx(x + 1, y - 1)].y, stA[idx(x - 1, y + 1)].x + stA[idx(x - 1, y + 1)].y, stA[idx(x + 1, y + 1)].x + stA[idx(x + 1, y + 1)].y);
  let d0 = vec4f(t) - ts;
  let d1 = vec4f(t) - td;
  let e0 = max(vec4f(0.0), d0 - vec4f(P(5)));
  let e1 = max(vec4f(0.0), d1 - vec4f(P(5) * 1.41421356));
  let total = dot(e0, vec4f(1.0)) + dot(e1, vec4f(1.0));
  var k = 0.0;
  if (total > 0.0) {
    let biggest = max(max(max(d0.x, d0.y), max(d0.z, d0.w)), max(max(d1.x, d1.y), max(d1.z, d1.w)));
    k = P(6) * 0.5 * max(0.0, biggest - P(5)) / total;
    // no more snow leaves than there is
    k = k * min(1.0, c.y / max(k * total, 1e-9));
  }
  fl[i] = e0 * k;
  ve[i] = e1 * k;`, `
fn o0(x: i32, y: i32, k: i32) -> f32 { if (!inside(x, y)) { return 0.0; } return fl[idx(x, y)][k]; }
fn o1(x: i32, y: i32, k: i32) -> f32 { if (!inside(x, y)) { return 0.0; } return ve[idx(x, y)][k]; }`),
  settle: cell(`
  let c = stA[i];
  let out = dot(fl[i], vec4f(1.0)) + dot(ve[i], vec4f(1.0));
  let inn = o0(x - 1, y, 1) + o0(x + 1, y, 0) + o0(x, y - 1, 3) + o0(x, y + 1, 2)
    + o1(x - 1, y - 1, 3) + o1(x + 1, y - 1, 2) + o1(x - 1, y + 1, 1) + o1(x + 1, y + 1, 0);
  stB[i] = vec4f(c.x, max(0.0, c.y - out + inn), 0.0, 0.0);`, `
fn o0(x: i32, y: i32, k: i32) -> f32 { if (!inside(x, y)) { return 0.0; } return fl[idx(x, y)][k]; }
fn o1(x: i32, y: i32, k: i32) -> f32 { if (!inside(x, y)) { return 0.0; } return ve[idx(x, y)][k]; }`),
  // snow settles smoothly: a little of every cell's snow is shared with its neighbours (no stair steps), in hollows too
  soften: cell(`
  let c = stA[i];
  let m = 0.25 * (stA[idx(x - 1, y)].y + stA[idx(x + 1, y)].y + stA[idx(x, y - 1)].y + stA[idx(x, y + 1)].y);
  stB[i] = vec4f(c.x, mix(c.y, m, 0.35), 0.0, 0.0);`),
  finish: cell(`
  let c = stA[i];
  textureStore(outTex, vec2i(x, y), vec4f(tsplit((c.x + c.y) / u.scale), 0.0, 0.0));
  if (u.masks > 0.5) { textureStore(maskTex, vec2i(x, y), vec4f(1.0 - exp(-c.y / P(9)), 0.0, 0.0, 1.0)); }`),
};

/** Snow on a terrain; `masks` also returns Snow (depth, 0..1). Needs src.size <= maxSimSide. */
export function snowTerrain(gpu: SimGpu, src: TerrainValue, extent: number, s: SnowSettings, masks: boolean): SimResult {
  const scale = src.size / extent / 4;
  const p = [s.line, s.band, s.depth * scale, s.sun[0], s.sun[1], s.hold, 0.5, s.flatBias, s.shade * 0.6, Math.max(0.05, s.depth * scale * 0.35)];
  return run(gpu, src, {
    scale,
    p,
    kernels: SNOW,
    maskNames: masks ? SNOW_MASKS : undefined,
    plan: (step) => {
      let swapped = false;
      for (let i = 0; i < s.steps; i++) {
        step('slide', swapped);
        step('settle', swapped);
        swapped = !swapped;
      }
      for (let i = 0; i < 3; i++) {
        step('soften', swapped);
        swapped = !swapped;
      }
      return { swapped };
    },
  });
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Glacier                                                                                                                        */
/* ------------------------------------------------------------------------------------------------------------------------------ */

export interface GlacierSettings {
  /** Height (terrain units) above which ice builds up; below it the ice melts. */
  line: number;
  /** Ice added per round above the line, in terrain height units. */
  snowfall: number;
  /** 0..1: how fast the ice grinds the ground away. */
  grind: number;
  /** Keep the ice on the land (else the land is returned without it). */
  keepIce: boolean;
  steps: number;
}

export const GLACIER_MASKS = ['ice'];

const FLOW_HELPERS = `
fn surf(x: i32, y: i32, own: f32) -> f32 {
  // outside the land the ice drains away: the neighbour is as low as this cell's bed
  if (!inside(x, y)) { return own; }
  let c = stA[idx(x, y)];
  return c.x + c.y;
}
fn o0(x: i32, y: i32, k: i32) -> f32 { if (!inside(x, y)) { return 0.0; } return fl[idx(x, y)][k]; }
fn o1(x: i32, y: i32, k: i32) -> f32 { if (!inside(x, y)) { return 0.0; } return ve[idx(x, y)][k]; }`;

const GLACIER: Kernels = {
  init: cell(`
  let h = gH(x, y);
  let hn = h / u.scale;
  // start with some ice above the line, so the flow has something to carry from the first round
  stA[i] = vec4f(h, P(8) * clamp((hn - P(0)) / 0.3, 0.0, 1.0), 0.0, 0.0);
  fl[i] = vec4f(0.0);
  ve[i] = vec4f(0.0);`),
  // shallow-ice step: thicker ice on a steeper surface slides faster (speed ~ thickness squared * slope); it moves toward its lower neighbours
  flux: cell(`
  let c = stA[i];
  let s = c.x + c.y;
  let sl = vec4f(surf(x - 1, y, c.x), surf(x + 1, y, c.x), surf(x, y - 1, c.x), surf(x, y + 1, c.x));
  let sd = vec4f(surf(x - 1, y - 1, c.x), surf(x + 1, y - 1, c.x), surf(x - 1, y + 1, c.x), surf(x + 1, y + 1, c.x));
  let d0 = max(vec4f(0.0), vec4f(s) - sl);
  let d1 = max(vec4f(0.0), (vec4f(s) - sd) * 0.70710678);
  let total = dot(d0, vec4f(1.0)) + dot(d1, vec4f(1.0));
  var o0v = vec4f(0.0); var o1v = vec4f(0.0);
  if (total > 0.0 && c.y > 0.0) {
    let slope = max(max(max(d0.x, d0.y), max(d0.z, d0.w)), max(max(d1.x, d1.y), max(d1.z, d1.w)));
    let r = c.y / P(2);
    let frac = min(0.9, P(3) * r * r * slope);
    // never move more than would level it with its lowest neighbour (keeps the flow from sloshing)
    let amount = min(c.y * frac, 0.4 * slope * 1.41421356);
    o0v = d0 * (amount / total);
    o1v = d1 * (amount / total);
  }
  fl[i] = o0v;
  ve[i] = o1v;`, FLOW_HELPERS),
  // move the ice, add snowfall above the line and melt below it, grind the bed under fast thick ice and smooth it under any ice
  apply: cell(`
  let c = stA[i];
  let out = dot(fl[i], vec4f(1.0)) + dot(ve[i], vec4f(1.0));
  let inn = o0(x - 1, y, 1) + o0(x + 1, y, 0) + o0(x, y - 1, 3) + o0(x, y + 1, 2)
    + o1(x - 1, y - 1, 3) + o1(x + 1, y - 1, 2) + o1(x - 1, y + 1, 1) + o1(x + 1, y + 1, 0);
  let hn = (c.x + c.y) / u.scale;
  let f = clamp((hn - P(0)) / 0.15, -1.0, 1.0);
  let acc = select(P(1) * 3.0 * f, P(1) * f, f > 0.0);
  let ice = max(0.0, c.y - out + inn + acc);
  // ice grinds where it moves; a floor under ice relaxes toward its neighbours' mean (valley floors turn flat and the walls steep)
  let cover = clamp(ice / P(2), 0.0, 1.0);
  let bm = 0.25 * (stA[idx(x - 1, y)].x + stA[idx(x + 1, y)].x + stA[idx(x, y - 1)].x + stA[idx(x, y + 1)].x);
  var bed = c.x - P(4) * out * cover;
  bed = bed + P(5) * cover * (bm - bed);
  stB[i] = vec4f(bed, ice, 0.0, 0.0);`, FLOW_HELPERS),
  finish: cell(`
  let c = stA[i];
  let top = c.x + select(0.0, c.y, P(7) > 0.5);
  textureStore(outTex, vec2i(x, y), vec4f(tsplit(top / u.scale), 0.0, 0.0));
  if (u.masks > 0.5) { textureStore(maskTex, vec2i(x, y), vec4f(1.0 - exp(-c.y / P(6)), 0.0, 0.0, 1.0)); }`),
};

/** A glacier on a terrain; `masks` also returns Ice (thickness, 0..1). Needs src.size <= maxSimSide. */
export function glacierTerrain(gpu: SimGpu, src: TerrainValue, extent: number, s: GlacierSettings, masks: boolean): SimResult {
  const scale = src.size / extent / 4;
  // reference ice thickness 0.04 of the land's height: below it the ice is thin and slow, above it flows freely
  const i0 = 0.04 * scale;
  const p = [s.line, s.snowfall * scale, i0, 0.5, 0.01 + 0.1 * s.grind, 0.004 + 0.03 * s.grind, i0 * 0.8, s.keepIce ? 1 : 0, 0.05 * scale];
  return run(gpu, src, {
    scale,
    p,
    kernels: GLACIER,
    maskNames: masks ? GLACIER_MASKS : undefined,
    plan: (step) => {
      let swapped = false;
      for (let i = 0; i < s.steps; i++) {
        step('flux', swapped);
        step('apply', swapped);
        swapped = !swapped;
      }
      return { swapped };
    },
  });
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Coastline                                                                                                                      */
/* ------------------------------------------------------------------------------------------------------------------------------ */

export interface CoastSettings {
  /** Sea level, terrain height units. */
  sea: number;
  /** Width of the beach, in cells at this density (a share of the tile times density). */
  beachWidth: number;
  /** Steepness of the beach and of the cliff face, rise over run. */
  beachSlope: number;
  cliffSlope: number;
  /** 0..1: how far the waves have worn the shore. */
  waves: number;
  /** How deep the sea floor goes a little way out, and how far out it takes to get there (terrain units, cells). */
  shelfDepth: number;
  shelfLen: number;
}

export const COAST_MASKS = ['sea', 'beach'];

const COAST: Kernels = {
  // channels: x = height, y = distance to the sea (0 in the sea), z = distance to dry land (0 on land)
  init: cell(`
  let h = gH(x, y);
  let sea = P(0);
  stA[i] = vec4f(h, select(1e4, 0.0, h < sea), select(0.0, 1e4, h < sea), 0.0);
  fl[i] = vec4f(0.0);
  ve[i] = vec4f(0.0);`),
  // spread the distances one cell further per round (chamfer, eight neighbours)
  dist: cell(`
  let c = stA[i];
  var ds = c.y; var dl = c.z;
  for (var j = -1; j <= 1; j++) {
    for (var k = -1; k <= 1; k++) {
      if (j == 0 && k == 0) { continue; }
      let nb = stA[idx(x + k, y + j)];
      let len = select(1.0, 1.41421356, j != 0 && k != 0);
      ds = min(ds, nb.y + len);
      dl = min(dl, nb.z + len);
    }
  }
  stB[i] = vec4f(c.x, ds, dl, 0.0);`),
  // waves: land near the sea is cut down to a gentle beach (steeper cliff beyond the beach where the land is high); the sea floor goes smooth
  shape: cell(`
  let c = stA[i];
  let sea = P(0);
  var h = c.x;
  if (h >= sea) {
    let w = P(1);
    let cap = sea + P(2) * min(c.y, w) + P(3) * max(0.0, c.y - w);
    // soft minimum, so the cut has no crease
    let k = 1.5;
    let m = -k * log(exp(-(h - sea) / k) + exp(-(cap - sea) / k)) + sea;
    h = mix(h, m, P(4));
  } else {
    let floor = sea - P(5) * (1.0 - exp(-c.z / P(6)));
    h = mix(h, min(h, floor), P(4));
  }
  stB[i] = vec4f(h, c.y, c.z, 0.0);`),
  // rounds off the shore: smoothing that is strong at the water and fades with distance (sea floor included)
  soften: cell(`
  let c = stA[i];
  var m = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var k = -1; k <= 1; k++) {
      if (j == 0 && k == 0) { continue; }
      m += stA[idx(x + k, y + j)].x;
    }
  }
  m = m / 8.0;
  let near = exp(-min(c.y, c.z) / (P(1) + 6.0));
  stB[i] = vec4f(mix(c.x, m, 0.5 * P(4) * near), c.y, c.z, 0.0);`),
  finish: cell(`
  let c = stA[i];
  textureStore(outTex, vec2i(x, y), vec4f(tsplit(c.x / u.scale), 0.0, 0.0));
  if (u.masks > 0.5) {
    let e = c.x - P(0);
    let sea = 1.0 - smoothstep(-0.5, 0.5, e);
    let top = P(2) * P(1) + 0.6;
    let beach = (1.0 - smoothstep(0.6 * top, top, e)) * (1.0 - sea) * (1.0 - smoothstep(P(1), 1.6 * P(1) + 2.0, c.y));
    textureStore(maskTex, vec2i(x, y), vec4f(sea, beach, 0.0, 1.0));
  }`),
};

/** A coast on a terrain; `masks` also returns Sea (1 below the sea level) and Beach. Needs src.size <= maxSimSide. */
export function coastTerrain(gpu: SimGpu, src: TerrainValue, extent: number, s: CoastSettings, masks: boolean): SimResult {
  const scale = src.size / extent / 4;
  const dens = src.size / extent;
  const reach = Math.ceil(s.beachWidth * 2.2 + s.shelfLen * 2 + 12);
  const p = [s.sea * scale, s.beachWidth, s.beachSlope, s.cliffSlope, s.waves, s.shelfDepth * scale, Math.max(2, s.shelfLen)];
  void dens;
  return run(gpu, src, {
    scale,
    p,
    kernels: COAST,
    maskNames: masks ? COAST_MASKS : undefined,
    plan: (step) => {
      let swapped = false;
      for (let i = 0; i < reach; i++) {
        step('dist', swapped);
        swapped = !swapped;
      }
      // shape reads the distances and writes the new heights next to them
      step('shape', swapped);
      swapped = !swapped;
      for (let i = 0; i < 10; i++) {
        step('soften', swapped);
        swapped = !swapped;
      }
      return { swapped };
    },
  });
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Lakes                                                                                                                          */
/* ------------------------------------------------------------------------------------------------------------------------------ */

export interface LakeSettings {
  /** 0..1: how far up to the rim the lakes are filled. */
  fill: number;
  /** Lakes whose deepest point is shallower than this (terrain height units) are left dry. */
  smallest: number;
  /** Rounds of the sweeps (each is four passes over the land). */
  rounds: number;
}

export const LAKE_MASKS = ['lakes'];

/**
 * Planchon-Darboux fill by sweeps: W is the water level of every cell, it starts as "very high" (and as the ground itself on the edge, where
 * water can leave) and is only ever lowered to max(ground, lowest neighbour + a hair). Sweeping a row or a column from one end to the other
 * carries the news from the edge across the whole land in one dispatch (one thread per line), which is why it converges in a few rounds
 * where relaxing one cell step at a time would need as many rounds as the land is wide. W never drops below the true fill level.
 */
const sweep = (kind: 'level' | 'deep', dir: 'l' | 'r' | 'u' | 'd') => {
  const horiz = dir === 'l' || dir === 'r';
  const fwd = dir === 'l' || dir === 'u';
  const cellAt = horiz ? 'let x = k; let y = t;' : 'let x = t; let y = k;';
  const body =
    kind === 'level'
      ? `
    var m = stA[i].y;
    for (var j = -1; j <= 1; j++) {
      for (var q = -1; q <= 1; q++) {
        if ((j == 0 && q == 0) || !inside(x + q, y + j)) { continue; }
        m = min(m, stA[idx(x + q, y + j)].y + P(0));
      }
    }
    stA[i].y = max(stA[i].x, m);`
      : `
    if (stA[i].w > 0.0) {
      var m = stA[i].z;
      for (var j = -1; j <= 1; j++) {
        for (var q = -1; q <= 1; q++) {
          if ((j == 0 && q == 0) || !inside(x + q, y + j)) { continue; }
          let nb = stA[idx(x + q, y + j)];
          if (nb.w > 0.0) { m = max(m, nb.z); }
        }
      }
      stA[i].z = m;
    }`;
  return line(`
  for (var s = 0; s < N(); s++) {
    let k = ${fwd ? 's' : 'N() - 1 - s'};
    ${cellAt}
    let i = idx(x, y);${body}
  }`);
};

const LAKES: Kernels = {
  // x = ground, y = water level (starts very high; on the edge it is the ground: water leaves there), z = deepest point of the lake, w = depth
  init: cell(`
  let h = gH(x, y);
  let edge = x == 0 || y == 0 || x == N() - 1 || y == N() - 1;
  stA[i] = vec4f(h, select(1e6, h, edge), 0.0, 0.0);
  fl[i] = vec4f(0.0);
  ve[i] = vec4f(0.0);`),
  relax: cell(`
  var m = stA[i].y;
  for (var j = -1; j <= 1; j++) {
    for (var k = -1; k <= 1; k++) {
      if ((j == 0 && k == 0) || !inside(x + k, y + j)) { continue; }
      m = min(m, stA[idx(x + k, y + j)].y + P(0));
    }
  }
  stA[i].y = max(stA[i].x, m);`),
  lvl_l: sweep('level', 'l'),
  lvl_r: sweep('level', 'r'),
  lvl_u: sweep('level', 'u'),
  lvl_d: sweep('level', 'd'),
  // the depth of the water here, and the deepest point of each lake (carried across it by sweeps)
  depth: cell(`
  let c = stA[i];
  let d = max(0.0, c.y - c.x);
  let wet = select(0.0, 1.0, d > 0.002);
  stA[i] = vec4f(c.x, c.y, d * wet, wet);`),
  deep_l: sweep('deep', 'l'),
  deep_r: sweep('deep', 'r'),
  deep_u: sweep('deep', 'u'),
  deep_d: sweep('deep', 'd'),
  finish: cell(`
  let c = stA[i];
  // water stands between the lake's lowest point and its rim: fill = 1 is up to the rim
  let level = c.y - (1.0 - P(2)) * c.z;
  let wet = c.w > 0.0 && c.z >= P(1);
  let d = select(0.0, max(0.0, level - c.x), wet);
  textureStore(outTex, vec2i(x, y), vec4f(tsplit((c.x + d) / u.scale), 0.0, 0.0));
  if (u.masks > 0.5) { textureStore(maskTex, vec2i(x, y), vec4f(1.0 - exp(-d / P(3)), 0.0, 0.0, 1.0)); }`),
};

/**
 * Lakes on a terrain. The result terrain is the LAKE SURFACE (land with every lake filled flat to its water level); `masks` also returns
 * Lakes (depth, 0..1). The land itself is not touched. Needs src.size <= maxSimSide.
 */
export function lakesTerrain(gpu: SimGpu, src: TerrainValue, extent: number, s: LakeSettings, masks: boolean): SimResult {
  const scale = src.size / extent / 4;
  const p = [0.0006, s.smallest * scale, s.fill, Math.max(0.05, 0.012 * scale)];
  return run(gpu, src, {
    scale,
    p,
    kernels: LAKES,
    maskNames: masks ? LAKE_MASKS : undefined,
    plan: (step) => {
      for (let r = 0; r < s.rounds; r++) {
        for (const k of ['lvl_l', 'lvl_r', 'lvl_u', 'lvl_d']) step(k, false);
      }
      for (let r = 0; r < 4; r++) step('relax', false);
      step('depth', false);
      for (let r = 0; r < Math.max(2, Math.ceil(s.rounds / 2)); r++) {
        for (const k of ['deep_l', 'deep_r', 'deep_u', 'deep_d']) step(k, false);
      }
      return { swapped: false };
    },
  });
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Shared by the four nodes                                                                                                       */
/* ------------------------------------------------------------------------------------------------------------------------------ */

/** One mask of the packed masks as a mask picture. */
export function natureMask(gpu: { passMask(o: never): MaskValue }, m: PackedMasks, name: string, size: number, label: string): MaskValue {
  const ch = 'rgba'[m.names.indexOf(name)];
  return gpu.passMask({
    label,
    size: { width: size, height: size, unit: 1 },
    textures: { m: { texture: m.texture } },
    wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { let v = textureSampleLevel(m, smp, uv, 0.0).${ch}; return vec4f(vec3f(v), 1.0); }`,
  } as never);
}

export interface PreviewLayer {
  /** Index of the mask in the packed masks. */
  mask: number;
  color: [number, number, number];
  /** Flat water: drawn without the relief, darker where deep. */
  water?: boolean;
}

interface PreviewGpu {
  pass(o: { label?: string; size: { width: number; height: number; unit?: number }; textures?: Record<string, { texture: GPUTexture }>; uniforms?: Record<string, number | number[]>; wgsl: string }): { texture: GPUTexture };
}

/**
 * The shaded-relief preview of a terrain (like terrainPreview) with up to two masks painted over it in plain colours, so snow looks like
 * snow, ice like ice and water like water at a glance.
 */
export function naturePreview(gpu: PreviewGpu, t: TerrainValue, masks: PackedMasks | undefined, layers: PreviewLayer[], maxSize = 512) {
  const size = Math.min(t.size, maxSize);
  const L = [layers[0], layers[1]];
  const col = (l?: PreviewLayer) => (l ? [...l.color, l.water ? 1 : 0] : [0, 0, 0, 0]);
  const textures: Record<string, { texture: GPUTexture }> = { src: terrainTex(t) };
  if (masks) textures.m = { texture: masks.texture };
  const chan = (l?: PreviewLayer) => (l && masks ? 'rgba'[l.mask] : null);
  const read = (l: PreviewLayer | undefined) => (chan(l) ? `textureSampleLevel(m, smp, uv, 0.0).${chan(l)}` : '0.0');
  return gpu.pass({
    label: 'terrain-nature-preview',
    size: { width: size, height: size, unit: 1 },
    textures,
    uniforms: { texel: 1 / size, c0: col(L[0]), c1: col(L[1]) },
    wgsl: /* wgsl */ `${TERRAIN_SPLIT_WGSL}
fn hgt(uv: vec2f) -> f32 { return th(textureSampleLevel(src, smp, uv, 0.0)); }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let e = u.texel;
  let h = hgt(uv);
  let dx = (hgt(uv + vec2f(e, 0.0)) - hgt(uv - vec2f(e, 0.0))) / (2.0 * e) * 0.25;
  let dy = (hgt(uv + vec2f(0.0, e)) - hgt(uv - vec2f(0.0, e))) / (2.0 * e) * 0.25;
  let n = normalize(vec3f(-dx, -dy, 1.0));
  let l = normalize(vec3f(-0.6, -0.7, 0.8));
  var shade = clamp(dot(n, l), 0.0, 1.0) * 0.85 + 0.22;
  let k = clamp(h, 0.0, 1.0);
  var col = mix(vec3f(0.20, 0.27, 0.17), vec3f(0.50, 0.46, 0.34), smoothstep(0.0, 0.55, k));
  col = mix(col, vec3f(0.62, 0.58, 0.52), smoothstep(0.45, 0.9, k));
  let m0 = ${read(L[0])};
  let m1 = ${read(L[1])};
  // water is flat and a little darker where the mask says it is deep
  let w0 = u.c0.w * m0 + u.c1.w * m1;
  shade = mix(shade, 0.95, clamp(w0, 0.0, 1.0));
  var water = u.c0.xyz;
  if (u.c0.w < 0.5) { col = mix(col, u.c0.xyz, m0); } else { col = mix(col, mix(u.c0.xyz * 1.5, u.c0.xyz * 0.7, m0), m0); }
  if (u.c1.w < 0.5) { col = mix(col, u.c1.xyz, m1); } else { col = mix(col, u.c1.xyz, m1); }
  return vec4f(clamp(col * shade, vec3f(0.0), vec3f(1.0)), 1.0);
}`,
  });
}
