/**
 * Shared helpers of the Terrain nodes (TerrainValue in types.ts): making a terrain in one GPU pass, resampling, the shaded preview every
 * terrain node shows in the viewer, the Detail (resolution) setting and the WGSL noise the generators use.
 *
 * A terrain is an rgba16float square texture with the height SPLIT over `.r` (rounded to half float) and `.g` (the remainder), so the full
 * height is `r + g` with about 22 bits (0 = lowest ground, 1 = tallest peak at default settings). Write it with `tsplit`, read it with `th`.
 * Row 0 is the far (north) edge. Generators place features in WORLD coordinates (the default tile is 0..1), so a terrain looks the same at
 * every Detail and any window of the world can be made again with `remake` (see TerrainValue in types.ts); a higher Detail only adds finer layers.
 *
 * Who frees what: a texture a terrain node RETURNS belongs to the engine (recycled with the node's render scope unless retained). A texture
 * made by `remake` is acquired in the CALLER's scope and belongs to the caller: free it with `gpu.recycle({ texture })` when done (or wrap the
 * work in `gpu.scoped()` and retain what must stay). A remake closure captures only the gpu facade (long-lived), never the render ctx.
 */
import type { ImageValue, ParamSchema, PassTextures, TerrainRegion, TerrainValue, UniformValue } from '../types';

/** The minimum a terrain helper needs from a node's ctx. */
export interface TerrainGpu {
  pass(o: { label?: string; size: { width: number; height: number; unit?: number }; textures?: PassTextures; uniforms?: Record<string, UniformValue>; wgsl: string; format?: 'rgba8unorm' | 'rgba16float' }): ImageValue;
  recycle(image: { texture: GPUTexture }): void;
  readonly device?: GPUDevice;
}
interface Ctx {
  gpu: TerrainGpu;
  wants?(output: string): boolean;
}

/** The world window of a terrain without a region: the default tile. */
export const DEFAULT_REGION: TerrainRegion = { x: 0, y: 0, extent: 1 };
export const regionOf = (t: { region?: TerrainRegion }): TerrainRegion => t.region ?? DEFAULT_REGION;
export const sameRegion = (a: TerrainRegion, b: TerrainRegion): boolean => a.x === b.x && a.y === b.y && a.extent === b.extent;

/**
 * The window to ask `remake` for so that a texture of `size` texels has its FIRST and LAST texel centres exactly ON the edges of `region`
 * (vertex-aligned). Two neighbouring chunks asked this way share their touching edge column exactly. Used for exports ("tiles share their
 * edge row") and for checking seams. Needs size >= 2.
 */
export function vertexRegion(region: TerrainRegion, size: number): TerrainRegion {
  const d = region.extent / (size - 1);
  return { x: region.x - d / 2, y: region.y - d / 2, extent: region.extent + d };
}

/** WGSL for terrainPass: world position of a texel of the window being made (uniform rg = x, y, extent), and the same as a 0..1 position in the node's own window (rg0). */
const TERRAIN_WORLD_WGSL = /* wgsl */ `
// world position of a texel of the window being made (uniform rg = x, y, extent), and the same as a 0..1 position in the node's own window (rg0)
fn tworld(uv: vec2f) -> vec2f { return u.rg.xy + uv * u.rg.z; }
fn fuv(uv: vec2f) -> vec2f { return (tworld(uv) - u.rg0.xy) / u.rg0.z; }
`;

/**
 * WGSL for the split height: `tsplit(h)` -> (r, g) to store as `vec4f(tsplit(h), 0, 0)`, and `th(sample)` -> the full height of a texel sample
 * (sample first, then add: linear filtering keeps it right). Also usable in compute shaders.
 */
export const TERRAIN_SPLIT_WGSL = /* wgsl */ `
fn tsplit(h: f32) -> vec2f {
  let c = clamp(h, -60000.0, 60000.0);
  // round to the nearest half float by arithmetic (a pack / unpack pair can be folded away by a shader compiler). The step is taken a hair
  // too coarse near a power of two, so the result is always exactly a half float.
  let ulp = exp2(floor(log2(max(abs(c), 0.00006104)) + 0.002) - 10.0);
  let r = round(c / ulp) * ulp;
  return vec2f(r, c - r);
}
fn th(t: vec4f) -> f32 { return t.r + t.g; }
`;

/** Resolution of a generated terrain (texels per side). */
export const TERRAIN_DETAIL_PARAM = {
  detail: {
    type: 'enum',
    default: '512',
    label: 'Detail',
    group: 'Quality',
    hint: 'How finely the land is made. More detail gives sharper small rocks and gullies but is slower. On a phone, Low or Medium. Ultra (4096) and Huge (8192) need a lot of graphics memory and time (Huge: minutes, about 1 GB); a device that cannot hold them makes the largest size it can.',
    options: [
      { value: '256', label: 'Low' },
      { value: '512', label: 'Medium' },
      { value: '1024', label: 'High' },
      { value: '2048', label: 'Very high' },
      { value: '4096', label: 'Ultra' },
      { value: '8192', label: 'Huge' },
    ],
  },
} satisfies ParamSchema;

/**
 * `heavy` for a generator with TERRAIN_DETAIL_PARAM: a High quality render uses Ultra (4096), never less than the project has
 * (a Huge land stays Huge). Detail only makes the same land sharper; it never changes the design. Generators are one GPU pass, so no live warning.
 */
export const TERRAIN_HEAVY = {
  best: (p: { detail?: unknown }): { detail?: string } => (terrainSize(p.detail) < 4096 ? { detail: '4096' } : {}),
};

/** Live warning of a terrain simulation (it runs again on every edit): Seamless edges cost about 4 to 9 times more. Null when off. */
export const terrainSeamlessWarning = (p: { seamless?: unknown }): string | null =>
  p.seamless === true ? 'Seamless edges make this several times slower. Turn them off while live.' : null;

/** Texels per side for a Detail setting. */
export const terrainSize = (detail: unknown): number => {
  const n = Number(detail);
  return n === 256 || n === 512 || n === 1024 || n === 2048 || n === 4096 || n === 8192 ? n : 512;
};

/** Like `terrainSize`, but never bigger than the device's largest texture (Ultra / Huge on a small device make the largest size it can). */
export const terrainSizeOn = (gpu: { device?: GPUDevice }, detail: unknown): number => {
  const max = gpu.device?.limits.maxTextureDimension2D ?? 8192;
  let n = terrainSize(detail);
  while (n > max && n > 256) n /= 2;
  return n;
};

/** How many noise layers a generator stacks at this resolution: each layer halves the feature size, down to about 3 texels. */
export const terrainLayers = (size: number): number => Math.max(4, Math.round(Math.log2(size)) - 2);

/** Pan of the land (Move X / Move Y, in tiles). Also gives the node one bundled Move socket. */
export const TERRAIN_MOVE_PARAMS = {
  moveX: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 2, label: 'Move X', group: 'Place', hint: 'Slides the land sideways, in tiles (1 = one whole tile).' },
  moveY: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 2, label: 'Move Y', group: 'Place', hint: 'Slides the land toward or away from you, in tiles.' },
} satisfies ParamSchema;

/** The seed every generator has. */
export const TERRAIN_SEED_PARAM = {
  seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Another number gives a different landscape of the same kind.' },
} satisfies ParamSchema;

/** The terrain output plus the hidden shaded picture the viewer shows. Spread into a terrain node's `outputs`. */
export const TERRAIN_OUTPUTS = {
  terrain: { type: 'terrain', label: 'Terrain' },
  preview: { type: 'image', label: 'Preview', visibleIf: () => false },
} as const;

/** Spread into a terrain node's definition next to TERRAIN_OUTPUTS: the viewer shows the shaded preview. */
export const TERRAIN_PREVIEW = { optionalOutputs: ['preview'], previewOutput: 'preview' } as const;

export interface TerrainPassOptions {
  label: string;
  size: number;
  /** Defines `fn height(uv: vec2f, px: vec2f) -> f32`. Also available: `tworld(uv)` (world position of this texel), `fuv(uv)`, `th`, `tsplit`, the noise. */
  wgsl: string;
  /** Other textures; they show the node's OWN region (a picture, a mask). In a remade window sample them at `fuv(uv)`, not `uv`. */
  textures?: PassTextures;
  /** Plain values, or a function of the size and window actually being made (use it for anything that depends on texel size). */
  uniforms?: Record<string, UniformValue> | ((size: number, region: TerrainRegion) => Record<string, UniformValue>);
  /** GENERATORS: the world window this node shows (e.g. {x: moveX, y: moveY, extent: 1}). `height` then reads world coordinates with `tworld(uv)`. */
  region?: TerrainRegion;
  /** MODIFIERS: terrain inputs, bound as textures under these names (sampled at `uv`). Their `remake` is used to make this pass over any window. */
  terrains?: Record<string, TerrainValue>;
  /** Neighbourhood modifiers: how many texels (at the size being made) the pass reads around a texel. A remake then makes the input over a window grown by it and crops. */
  reach?: number | ((size: number, region: TerrainRegion) => number);
  /** The terrain this one is made from: its `place` (where Terrain 3D's Land output drew it) is kept. Default: the first of `terrains`. */
  from?: TerrainValue;
}

/**
 * One fragment pass that makes a terrain. `wgsl` defines `fn height(uv: vec2f, px: vec2f) -> f32`; the prelude, TERRAIN_NOISE_WGSL and
 * the given textures / uniforms are available as in ctx.gpu.pass. The height is written split (`tsplit`).
 *
 * The result carries `region` (the options' region, else the first terrain input's, else the default tile) and `remake`, which runs this
 * same pass over any other window and size: generators evaluate `height` at that window's world coordinates; modifiers remake their
 * `terrains` first. Pass the terrain inputs through `terrains` (not `textures`) for that to work.
 */
export function terrainPass(ctx: Ctx, o: TerrainPassOptions): TerrainValue {
  const gpu = ctx.gpu; // the long-lived handle: the closure below must never keep `ctx`
  const own = o.region ?? (o.terrains ? regionOf(Object.values(o.terrains)[0]) : DEFAULT_REGION);
  const terrain = makePass(gpu, o, own, own, o.size, true);
  terrain.region = own;
  const place = (o.from ?? (o.terrains ? Object.values(o.terrains)[0] : undefined))?.place;
  if (place) terrain.place = place;
  terrain.remake = (region, size) => {
    const t = makeOver(gpu, o, own, region, size);
    t.region = region;
    t.remake = (r2, s2) => makeOver(gpu, o, own, r2, s2); // asking again goes back to the node's own passes
    return t;
  };
  return terrain;
}

/** One pass of `o` over `region` at `size`; `direct` uses the inputs' own textures (no remake of them). */
function makePass(gpu: TerrainGpu, o: TerrainPassOptions, own: TerrainRegion, region: TerrainRegion, size: number, direct: boolean): TerrainValue {
  const textures: PassTextures = { ...o.textures };
  const made: TerrainValue[] = [];
  if (o.terrains) {
    for (const [name, t] of Object.entries(o.terrains)) {
      let use = t;
      if (!direct && !(t.size === size && sameRegion(regionOf(t), region))) {
        use = remakeTerrain(gpu, t, region, size);
        made.push(use);
      }
      textures[name] = terrainTex(use);
    }
  }
  const extra = typeof o.uniforms === 'function' ? o.uniforms(size, region) : o.uniforms;
  const img = gpu.pass({
    label: o.label,
    size: { width: size, height: size, unit: 1 },
    format: 'rgba16float',
    textures,
    uniforms: { ...extra, rg: [region.x, region.y, region.extent], rg0: [own.x, own.y, own.extent] },
    wgsl: `${TERRAIN_SPLIT_WGSL}${TERRAIN_WORLD_WGSL}${TERRAIN_NOISE_WGSL}
${o.wgsl}
fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(tsplit(height(uv, px)), 0.0, 0.0); }`,
  });
  for (const m of made) gpu.recycle(m);
  return { kind: 'terrain', texture: img.texture, size };
}

/** `makePass` over any window, with the apron for neighbourhood passes. The result is the caller's to free. */
function makeOver(gpu: TerrainGpu, o: TerrainPassOptions, own: TerrainRegion, region: TerrainRegion, size: number): TerrainValue {
  const k = Math.ceil(typeof o.reach === 'function' ? o.reach(size, region) : (o.reach ?? 0));
  if (k <= 0) return makePass(gpu, o, own, region, size, false);
  const d = region.extent / size;
  const big = { x: region.x - k * d, y: region.y - k * d, extent: region.extent + 2 * k * d };
  const bigT = makePass(gpu, o, own, big, size + 2 * k, false);
  const out = cropTerrain(gpu, bigT, k, size);
  gpu.recycle(bigT);
  return out;
}

/** The middle `size` x `size` texels of a terrain that has `margin` extra texels on every side (exact copy of the texels). */
export function cropTerrain(gpu: TerrainGpu, t: TerrainValue, margin: number, size: number): TerrainValue {
  const img = gpu.pass({
    label: 'terrain-crop',
    size: { width: size, height: size, unit: 1 },
    format: 'rgba16float',
    textures: { src: terrainTex(t) },
    uniforms: { off: margin, whole: t.size },
    wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(textureSampleLevel(src, smpNearest, (uv * u.size.x + vec2f(u.off)) / u.whole, 0.0).rg, 0.0, 0.0); }',
  });
  return { kind: 'terrain', texture: img.texture, size };
}

/** The terrain as a pass texture. */
export const terrainTex = (t: TerrainValue): { texture: GPUTexture } => ({ texture: t.texture });

/**
 * The land of `t` over another window at another size: `t.remake` when it has one, else its texture cropped / resampled to that window
 * (outside the texture the edge texels continue). The result is ALWAYS a new texture and the caller's to free (`gpu.recycle`).
 */
export function remakeTerrain(gpu: TerrainGpu, t: TerrainValue, region: TerrainRegion, size: number): TerrainValue {
  const own = regionOf(t);
  if (t.remake) return t.remake(region, size);
  const img = gpu.pass({
    label: 'terrain-window',
    size: { width: size, height: size, unit: 1 },
    format: 'rgba16float',
    textures: { src: terrainTex(t) },
    uniforms: { rg: [region.x, region.y, region.extent], rg0: [own.x, own.y, own.extent] },
    wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { let q = ((u.rg.xy + uv * u.rg.z) - u.rg0.xy) / u.rg0.z; return vec4f(textureSampleLevel(src, smp, clamp(q, vec2f(0.0), vec2f(1.0)), 0.0).rg, 0.0, 0.0); }',
  });
  return { kind: 'terrain', texture: img.texture, size, region };
}

/** Bilinear resample to another resolution (the same terrain when the size already matches). Keeps the window. */
export function resampleTerrain(ctx: Ctx, t: TerrainValue, size: number): TerrainValue {
  if (t.size === size) return t;
  return terrainPass(ctx, {
    label: 'terrain-resample',
    from: t,
    size,
    terrains: { src: t },
    wgsl: 'fn height(uv: vec2f, px: vec2f) -> f32 { return th(textureSampleLevel(src, smp, uv, 0.0)); }',
  });
}

/**
 * The shaded-relief picture of a terrain: seen from straight above, lit from the upper left, tinted from dark low ground to pale peaks,
 * so it reads as land at a glance. The steepness matches Terrain 3D at its default Width and Height.
 */
export function terrainPreview(ctx: Ctx, t: TerrainValue, maxSize = 512): ImageValue {
  const size = Math.min(t.size, maxSize);
  return ctx.gpu.pass({
    label: 'terrain-preview',
    size: { width: size, height: size, unit: 1 },
    textures: { src: terrainTex(t) },
    uniforms: { texel: 1 / size },
    wgsl: /* wgsl */ `${TERRAIN_SPLIT_WGSL}
fn hgt(uv: vec2f) -> f32 { return th(textureSampleLevel(src, smp, uv, 0.0)); }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let e = u.texel;
  let h = hgt(uv);
  // land is drawn 6 wide and 1.5 tall by default: a height step of 1 over the whole tile is a slope of 0.25
  let dx = (hgt(uv + vec2f(e, 0.0)) - hgt(uv - vec2f(e, 0.0))) / (2.0 * e) * 0.25;
  let dy = (hgt(uv + vec2f(0.0, e)) - hgt(uv - vec2f(0.0, e))) / (2.0 * e) * 0.25;
  let n = normalize(vec3f(-dx, -dy, 1.0));
  let l = normalize(vec3f(-0.6, -0.7, 0.8));
  let shade = clamp(dot(n, l), 0.0, 1.0) * 0.85 + 0.22;
  let k = clamp(h, 0.0, 1.0);
  var col = mix(vec3f(0.20, 0.27, 0.17), vec3f(0.50, 0.46, 0.34), smoothstep(0.0, 0.55, k));
  col = mix(col, vec3f(0.90, 0.89, 0.86), smoothstep(0.6, 0.95, k));
  return vec4f(clamp(col * shade, vec3f(0.0), vec3f(1.0)), 1.0);
}`,
  });
}

/** Adds the preview to a terrain node's outputs when the viewer asks for it. */
export function withPreview(ctx: Ctx, terrain: TerrainValue): { terrain: TerrainValue; preview?: ImageValue } {
  return ctx.wants?.('preview') ? { terrain, preview: terrainPreview(ctx, terrain) } : { terrain };
}

/**
 * WGSL noise for the generators. All noise takes a `seed` offset so a Seed change gives a new landscape.
 *  - tnoise(p): smooth gradient noise, about -1..1.
 *  - tlayers(p, layers, gain): smooth noise in layers (each layer half the size), about -1..1.
 *  - tridges(p, layers, sharp): sharp crests (mountain ridges), 0..1; lower layers carve the higher ones only where the land is high,
 *    which gives eroded-looking valleys between sharp crests.
 *  - twarp(p, amount): bends coordinates with noise, so features wind naturally.
 */
export const TERRAIN_NOISE_WGSL = /* wgsl */ `
fn tgrad(i: vec2i, f: vec2f) -> f32 {
  let a = latticeHash2(i) * TAU;
  return dot(vec2f(cos(a), sin(a)), f);
}
fn tnoise(p: vec2f) -> f32 {
  let i = vec2i(floor(p)); let f = fract(p);
  let w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let a = tgrad(i, f);
  let b = tgrad(i + vec2i(1, 0), f - vec2f(1.0, 0.0));
  let c = tgrad(i + vec2i(0, 1), f - vec2f(0.0, 1.0));
  let d = tgrad(i + vec2i(1, 1), f - vec2f(1.0, 1.0));
  return mix(mix(a, b, w.x), mix(c, d, w.x), w.y) * 1.6;
}
fn trot(p: vec2f) -> vec2f { return vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y); }
fn tlayers(p0: vec2f, layers: i32, gain: f32) -> f32 {
  var p = p0; var sum = 0.0; var amp = 1.0; var norm = 0.0;
  for (var i = 0; i < layers; i++) {
    sum += tnoise(p + vec2f(f32(i) * 17.3, f32(i) * 9.1)) * amp;
    norm += amp; amp *= gain; p = trot(p) * 2.03;
  }
  return sum / norm;
}
fn tridges(p0: vec2f, layers: i32, sharp: f32) -> f32 {
  var p = p0; var sum = 0.0; var amp = 0.5; var norm = 0.0; var weight = 1.0;
  for (var i = 0; i < layers; i++) {
    var n = 1.0 - abs(tnoise(p + vec2f(f32(i) * 31.7, f32(i) * 7.9)));
    n = pow(clamp(n, 0.0, 1.0), sharp);
    n *= weight;
    weight = clamp(n * 1.8, 0.0, 1.0);
    sum += n * amp; norm += amp; amp *= 0.5; p = trot(p) * 2.03;
  }
  return sum / norm;
}
fn twarp(p: vec2f, amount: f32) -> vec2f {
  return p + amount * vec2f(tlayers(p * 0.5 + vec2f(5.2, 1.3), 3, 0.5), tlayers(p * 0.5 + vec2f(1.7, 9.2), 3, 0.5));
}
`;

/**
 * Soft blur of a terrain in float precision (two passes), `radius` in texels of the terrain. Returns the terrain itself for radius ~0.
 * The blur is a share of the window, so a remade window or size blurs the same distance of land.
 */
export function blurTerrain(ctx: Ctx, t: TerrainValue, radius: number): TerrainValue {
  if (radius <= 0.3) return t;
  const worldRadius = (radius * regionOf(t).extent) / t.size; // world units
  const px = (size: number, region: TerrainRegion) => (worldRadius * size) / region.extent;
  let out = t;
  for (const dir of [[1, 0], [0, 1]] as const) {
    const prev = out;
    out = terrainPass(ctx, {
      label: 'terrain-blur',
      from: t,
      size: t.size,
      terrains: { src: prev },
      reach: (size, region) => Math.ceil(2 * px(size, region)) + 1,
      uniforms: (size, region) => ({ step: [dir[0] / size, dir[1] / size], radius: px(size, region) }),
      wgsl: /* wgsl */ `
fn height(uv: vec2f, px: vec2f) -> f32 {
  let n = 12;
  var sum = 0.0; var wsum = 0.0;
  for (var i = -n; i <= n; i++) {
    let x = f32(i) / f32(n) * u.radius * 2.0;
    let k = x / max(u.radius, 0.001);
    let w = exp(-0.5 * k * k);
    sum += th(textureSampleLevel(src, smp, clamp(uv + u.step * x, vec2f(0.0), vec2f(1.0)), 0.0)) * w;
    wsum += w;
  }
  return sum / wsum;
}`,
    });
    if (prev !== t) ctx.gpu.recycle({ texture: prev.texture });
  }
  return out;
}
