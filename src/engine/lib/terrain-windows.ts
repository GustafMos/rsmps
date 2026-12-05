/**
 * Seamless simulations: run a simulation (erosion, crumble, snow, glacier, ...) on a FIXED GLOBAL GRID of overlapping windows and blend
 * them, so any chunk computes the same value at the same world point and two neighbouring chunks join without a seam.
 *
 * Why: a simulation cannot be cut at a chunk edge, because each side would see different land. Here every window has the same size W (world
 * units) and starts at k * W / 2 for all integers k (both axes). Each window is simulated on its own over `input.remake(window, n)`. The result
 * at a point p is the sum, over the (at most 2 x 2) windows that cover p, of tent(p) * window result(p), with
 * tent = product over both axes of (1 - |2 (p - centre) / W|). The weights add up to 1 everywhere. Two chunks that ask for the same world
 * point use the same windows, so they get the same value (the simulation is deterministic).
 *
 * The blend is done on the GPU, one accumulate pass per window (and one more for the masks). The running sum is kept in rgba16float with the
 * height split (r + g, see lib/terrain.ts), which holds about 22 bits, so no big f32 buffer is needed (a 4096 or 8192 result could not be
 * bound as one). Cost: about 4 to 9 window runs for a request of one window's size.
 *
 * Callers (the simulation nodes) use it when their "Seamless edges" setting is on, and ALWAYS when the request is bigger than one run can
 * hold (`maxSimSide`), which is also how 4096 / 8192 builds stay within memory: only one window of at most 2048 cells is alive at a time.
 *
 * Window density: texels per world unit = request.size / request.region.extent (= d). A window is W world units wide with round(d * W)
 * texels; when that exceeds `maxSide` the window is halved (W / 2, / 4, ...) until it fits. Chunks asked at the same density therefore
 * share one grid. Chunks asked at different densities use different grids (their results agree in shape, not texel by texel).
 */
import type { TerrainRegion, TerrainValue } from '../types';
import { regionOf, remakeTerrain, sameRegion, terrainTex, TERRAIN_SPLIT_WGSL, type TerrainGpu } from './terrain';
import type { PackedMasks, SimResult } from './terrain-sim';

/** What `simulateSeamless` needs from the gpu: the node gpu facade has it all. */
export type WindowGpu = TerrainGpu;

export interface SeamlessRequest {
  /** The world window the caller wants. */
  region: TerrainRegion;
  /** Texels per side of the result. */
  size: number;
}

export interface SeamlessOptions {
  /** Window size W in world units (default 1). Windows start every W / 2. */
  window?: number;
  /** Most texels per side of one window run (default 2048; pass `maxSimSide(gpu)`). Windows are halved until they fit. */
  maxSide?: number;
}

/** The window one simulation run is given: where it is in the world and how many texels per side. */
export interface SeamlessWindow {
  region: TerrainRegion;
  size: number;
}

/**
 * The windows a request needs: size of one window in world units (`window`), its texels per side (`size`) and every window region
 * (all of them touch the request; their tent weight is above zero somewhere in it).
 */
export function windowGrid(request: SeamlessRequest, opts: SeamlessOptions = {}): { window: number; size: number; windows: TerrainRegion[] } {
  const maxSide = opts.maxSide ?? 2048;
  const d = request.size / request.region.extent;
  let w = opts.window ?? 1;
  while (Math.round(d * w) > maxSide && w > 1e-6) w /= 2;
  const size = Math.max(8, Math.round(d * w));
  const h = w / 2;
  const { x, y, extent } = request.region;
  // window k covers [k h, k h + w]; it matters when that overlaps (x, x + extent) by more than a point
  const first = (a: number) => Math.floor(a / h - 2 + 1e-9) + 1;
  const last = (a: number) => Math.ceil((a + extent) / h - 1e-9) - 1;
  const windows: TerrainRegion[] = [];
  for (let j = first(y); j <= last(y); j++) {
    for (let i = first(x); i <= last(x); i++) windows.push({ x: i * h, y: j * h, extent: w });
  }
  return { window: w, size, windows };
}

/** Accumulate one window into the running blend. `first`: nothing to add to yet. Output: split height (heights) or plain values (masks). */
function accumulate(gpu: WindowGpu, kind: 'height' | 'mask', prev: { texture: GPUTexture } | null, win: { texture: GPUTexture }, request: SeamlessRequest, window: TerrainRegion): { texture: GPUTexture } {
  const read = kind === 'height' ? 'th(s)' : 's';
  const out = (v: string) => (kind === 'height' ? `vec4f(tsplit(${v}), 0.0, 0.0)` : v);
  const zero = kind === 'height' ? '0.0' : 'vec4f(0.0)';
  const type = kind === 'height' ? 'f32' : 'vec4f';
  const textures: Record<string, { texture: GPUTexture }> = { win };
  if (prev) textures.prev = prev;
  const prevRead = prev ? (kind === 'height' ? 'th(textureSampleLevel(prev, smpNearest, uv, 0.0))' : 'textureSampleLevel(prev, smpNearest, uv, 0.0)') : zero;
  const img = gpu.pass({
    label: `terrain-window-${kind}`,
    size: { width: request.size, height: request.size, unit: 1 },
    format: 'rgba16float',
    textures,
    uniforms: { rg: [request.region.x, request.region.y, request.region.extent], win: [window.x, window.y, window.extent] },
    wgsl: `${TERRAIN_SPLIT_WGSL}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = u.rg.xy + uv * u.rg.z;
  let c = u.win.xy + vec2f(0.5 * u.win.z);
  let t = max(vec2f(0.0), vec2f(1.0) - abs(2.0 * (p - c) / u.win.z));
  let wt = t.x * t.y;
  var acc: ${type} = ${prevRead};
  if (wt > 0.0) {
    let q = clamp((p - u.win.xy) / u.win.z, vec2f(0.0), vec2f(1.0));
    let s = textureSampleLevel(win, smp, q, 0.0);
    acc = acc + wt * ${read};
  }
  return ${out('acc')};
}`,
  });
  return { texture: img.texture };
}

/**
 * Runs a simulation seamlessly over `request` (see the file header).
 *
 * - `input`: the land; each window is made with `remakeTerrain(input, window, n)`.
 * - `runWindow(src, win)`: one ordinary simulation run on `src` (`win.size` texels per side, the window `win.region` of the world). Return the new
 *   terrain and, if the simulation makes masks, the packed masks (up to 4, one per channel, values 0..1). It must not free `src`;
 *   it may return `src` itself when nothing changed. Make it depend on `src.size` only through texels (so a window of any size works).
 * - Result: the blended terrain (size `request.size`, region `request.region`; NO `remake`: the caller sets it) and the blended masks.
 *   Both belong to the caller (free with `gpu.recycle`). Every temporary is freed here.
 */
export function simulateSeamless(gpu: WindowGpu, input: TerrainValue, request: SeamlessRequest, opts: SeamlessOptions, runWindow: (src: TerrainValue, win: SeamlessWindow) => SimResult): SimResult {
  const grid = windowGrid(request, opts);
  let acc: { texture: GPUTexture } | null = null;
  let maskAcc: { texture: GPUTexture } | null = null;
  let maskNames: string[] | undefined;
  for (const region of grid.windows) {
    const src = remakeTerrain(gpu, input, region, grid.size);
    const res = runWindow(src, { region, size: grid.size });
    const nextAcc = accumulate(gpu, 'height', acc, terrainTex(res.terrain), request, region);
    if (acc) gpu.recycle(acc);
    acc = nextAcc;
    if (res.masks) {
      maskNames = res.masks.names;
      const nextMask = accumulate(gpu, 'mask', maskAcc, { texture: res.masks.texture }, request, region);
      if (maskAcc) gpu.recycle(maskAcc);
      maskAcc = nextMask;
      gpu.recycle({ texture: res.masks.texture });
    }
    if (res.terrain.texture !== src.texture) gpu.recycle(res.terrain);
    gpu.recycle(src);
  }
  if (!acc) throw new Error('simulateSeamless: the request touches no window');
  const terrain: TerrainValue = { kind: 'terrain', texture: acc.texture, size: request.size, region: request.region };
  if (input.place) terrain.place = input.place;
  const masks: PackedMasks | undefined = maskAcc && maskNames ? { texture: maskAcc.texture, names: maskNames } : undefined;
  return { terrain, masks };
}

/**
 * What a simulation node calls: one plain run when it can, the window grid when it must.
 * The grid is used when `seamless` is on, when the request is bigger than `maxSide` (more than one run can hold), or when the request is
 * not the node's own window and size (a remake for a tile or another resolution: tiles of one land must join, so they use the grid).
 * Otherwise `runWindow` runs once on the input (a copy of the window if it differs). Result belongs to the caller; temporaries are freed here.
 */
export function simulateOver(gpu: WindowGpu, input: TerrainValue, request: SeamlessRequest, o: { seamless: boolean; maxSide: number; window?: number }, runWindow: (src: TerrainValue, win: SeamlessWindow) => SimResult): SimResult {
  const same = request.size === input.size && sameRegion(request.region, regionOf(input));
  if (o.seamless || request.size > o.maxSide || !same) return simulateSeamless(gpu, input, request, { window: o.window, maxSide: o.maxSide }, runWindow);
  const res = runWindow(input, { region: request.region, size: request.size });
  return { ...res, terrain: { ...res.terrain, region: request.region } };
}
