/**
 * Shared helpers of the Terrain nodes (TerrainValue in types.ts): making a terrain in one GPU pass, resampling, the shaded preview every
 * terrain node shows in the viewer, the Detail (resolution) setting and the WGSL noise the generators use.
 *
 * A terrain is an rgba16float square texture with the height in `.r` (0 = lowest ground, 1 = tallest peak at default settings).
 * Row 0 is the far (north) edge. Generators place features in tile coordinates 0..1, so a terrain looks the same at every Detail;
 * a higher Detail only adds finer layers on top.
 */
import type { ImageValue, ParamSchema, PassTextures, TerrainValue, UniformValue } from '../types';

/** The minimum a terrain helper needs from a node's ctx. */
interface Ctx {
  gpu: {
    pass(o: { label?: string; size: { width: number; height: number; unit?: number }; textures?: PassTextures; uniforms?: Record<string, UniformValue>; wgsl: string; format?: 'rgba8unorm' | 'rgba16float' }): ImageValue;
    recycle(image: { texture: GPUTexture }): void;
  };
  wants?(output: string): boolean;
}

/** Resolution of a generated terrain (texels per side). */
export const TERRAIN_DETAIL_PARAM = {
  detail: {
    type: 'enum',
    default: '512',
    label: 'Detail',
    group: 'Quality',
    hint: 'How finely the land is made. More detail gives sharper small rocks and gullies but is slower. On a phone, Low or Medium.',
    options: [
      { value: '256', label: 'Low' },
      { value: '512', label: 'Medium' },
      { value: '1024', label: 'High' },
      { value: '2048', label: 'Very high' },
    ],
  },
} satisfies ParamSchema;

/** Texels per side for a Detail setting. */
export const terrainSize = (detail: unknown): number => {
  const n = Number(detail);
  return n === 256 || n === 512 || n === 1024 || n === 2048 ? n : 512;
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

/**
 * One fragment pass that makes a terrain. `wgsl` defines `fn height(uv: vec2f, px: vec2f) -> f32`; the prelude, TERRAIN_NOISE_WGSL and
 * the given textures / uniforms are available as in ctx.gpu.pass.
 */
export function terrainPass(ctx: Ctx, o: { label: string; size: number; wgsl: string; textures?: PassTextures; uniforms?: Record<string, UniformValue>; from?: TerrainValue }): TerrainValue {
  const img = ctx.gpu.pass({
    label: o.label,
    size: { width: o.size, height: o.size, unit: 1 },
    format: 'rgba16float',
    textures: o.textures,
    uniforms: o.uniforms,
    wgsl: `${TERRAIN_NOISE_WGSL}
${o.wgsl}
fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(height(uv, px), 0.0, 0.0, 0.0); }`,
  });
  const out: TerrainValue = { kind: 'terrain', texture: img.texture, size: o.size };
  if (o.from?.place) out.place = o.from.place;
  return out;
}

/** The terrain as a pass texture. */
export const terrainTex = (t: TerrainValue): { texture: GPUTexture } => ({ texture: t.texture });

/** Bilinear resample to another resolution (the same terrain when the size already matches). */
export function resampleTerrain(ctx: Ctx, t: TerrainValue, size: number): TerrainValue {
  if (t.size === size) return t;
  return terrainPass(ctx, {
    label: 'terrain-resample',
    from: t,
    size,
    textures: { src: terrainTex(t) },
    wgsl: 'fn height(uv: vec2f, px: vec2f) -> f32 { return textureSampleLevel(src, smp, uv, 0.0).r; }',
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
    wgsl: /* wgsl */ `
fn hgt(uv: vec2f) -> f32 { return textureSampleLevel(src, smp, uv, 0.0).r; }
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

/** Soft blur of a terrain in float precision (two passes), `radius` in texels of the terrain. Returns the terrain itself for radius ~0. */
export function blurTerrain(ctx: Ctx, t: TerrainValue, radius: number): TerrainValue {
  if (radius <= 0.3) return t;
  let out = t;
  for (const dir of [[1, 0], [0, 1]] as const) {
    const prev = out;
    out = terrainPass(ctx, {
      label: 'terrain-blur',
      from: t,
      size: t.size,
      textures: { src: terrainTex(prev) },
      uniforms: { step: [dir[0] / t.size, dir[1] / t.size], radius },
      wgsl: /* wgsl */ `
fn height(uv: vec2f, px: vec2f) -> f32 {
  let n = 12;
  var sum = 0.0; var wsum = 0.0;
  for (var i = -n; i <= n; i++) {
    let x = f32(i) / f32(n) * u.radius * 2.0;
    let k = x / max(u.radius, 0.001);
    let w = exp(-0.5 * k * k);
    sum += textureSampleLevel(src, smp, clamp(uv + u.step * x, vec2f(0.0), vec2f(1.0)), 0.0).r * w;
    wsum += w;
  }
  return sum / wsum;
}`,
    });
    if (prev !== t) ctx.gpu.recycle({ texture: prev.texture });
  }
  return out;
}
