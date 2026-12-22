/**
 * The pictures of a Physical material, baked once at the Material node: number settings painted by pictures (three packs of three),
 * opacity into the alpha of the colour picture, and height + normal map into one normal picture. Only the passes that are needed.
 * Every result has a full mip chain (`gpu.mipped`), which the renderers read with gradients (lib/gen-phys-maps.ts).
 */
import type { ImageValue, NodeGpu } from '../types';

/** The settings each pack carries, in r, g, b. Alpha is always 1 (both renderers divide by it). */
export const PHYS_PACKS = {
  packA: ['roughness', 'metallic', 'transmission'],
  packB: ['coat', 'coatRoughness', 'subsurface'],
  packC: ['sheen', 'anisotropy', 'specularLevel'],
} as const;
export type PackName = keyof typeof PHYS_PACKS;

const MAX_SIZE = 2048;
const sizeOf = (images: readonly ImageValue[]) => ({
  width: Math.min(MAX_SIZE, Math.max(...images.map((i) => i.width))),
  height: Math.min(MAX_SIZE, Math.max(...images.map((i) => i.height))),
  unit: 1,
});

/** One pack: a wired channel reads its picture's brightness (0 = `lo`, 1 = `hi`), an unwired one holds the slider's value. */
export function bakePack(gpu: NodeGpu, keys: readonly string[], maps: Record<string, ImageValue>, values: Record<string, number>, range: (key: string) => [number, number]): ImageValue {
  const textures: Record<string, ImageValue> = {};
  const uniforms: Record<string, number[]> = {};
  const channels = keys.map((key, k) => {
    const map = maps[key];
    if (!map) {
      uniforms[`v${k}`] = [values[key]];
      return `u.v${k}`;
    }
    textures[`m${k}`] = map;
    const [lo, hi] = range(key);
    uniforms[`r${k}`] = [lo, hi];
    return `mix(u.r${k}.x, u.r${k}.y, clamp(luma(textureSampleLevel(m${k}, smp, uv, 0.0).rgb), 0.0, 1.0))`;
  });
  const flat = Object.fromEntries(Object.entries(uniforms).map(([n, v]) => [n, v.length === 1 ? v[0] : v]));
  return gpu.mipped(gpu.pass({
    label: 'material pack', size: sizeOf(Object.values(textures)), format: 'rgba8unorm', textures, uniforms: flat,
    wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(${channels.join(', ')}, 1.0); }`,
  }));
}

/** The colour picture (or white) with the opacity picture in its alpha (premultiplied, as every picture). */
export function bakeOpacity(gpu: NodeGpu, color: ImageValue | null, opacity: ImageValue, range: [number, number]): ImageValue {
  const textures: Record<string, ImageValue> = { op: opacity, ...(color ? { col: color } : {}) };
  return gpu.mipped(gpu.pass({
    label: 'material opacity', size: sizeOf(Object.values(textures)), textures, uniforms: { r: range },
    wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let a = mix(u.r.x, u.r.y, clamp(luma(textureSampleLevel(op, smp, uv, 0.0).rgb), 0.0, 1.0));
  return ${color ? 'textureSampleLevel(col, smp, uv, 0.0)' : 'vec4f(1.0)'} * a;
}`,
  }));
}

/** How far the surface moves at each place, scene units in r: `level` where the height is mid grey, `bump` from black to white. */
export function bakeRelief(gpu: NodeGpu, height: ImageValue, bump: number, level: number): ImageValue {
  return gpu.mipped(gpu.pass({
    label: 'material relief', size: sizeOf([height]), format: 'rgba16float', textures: { ht: height }, uniforms: { k: [bump, level] },
    wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  return vec4f(u.k.y + (luma(textureSampleLevel(ht, smp, uv, 0.0).rgb) - 0.5) * u.k.x, 0.0, 0.0, 1.0);
}`,
  }));
}

/**
 * Normal map and height picture as ONE tangent space normal picture (x right, y up). Slope = height difference x `bump` over the real
 * length of a texel: the picture is `tile` scene units wide and high on the surface. The edges wrap. The mip chain averages the
 * vectors without making them unit length again, so their shortening says how rough the area is.
 */
export function bakeNormal(gpu: NodeGpu, normal: ImageValue | null, height: ImageValue | null, bump: number, tile: number): ImageValue {
  const textures: Record<string, ImageValue> = { ...(normal ? { nm: normal } : {}), ...(height ? { ht: height } : {}) };
  const size = sizeOf(Object.values(textures));
  return gpu.mipped(gpu.pass({
    label: 'material normal', size, format: 'rgba16float', textures,
    uniforms: { k: [(bump * size.width) / (2 * tile), (bump * size.height) / (2 * tile)] },
    wgsl: `${height ? 'fn hAt(uv: vec2f) -> f32 { return luma(textureSampleLevel(ht, smp, fract(uv), 0.0).rgb); }' : ''}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  // the surface as two slopes: how much it rises to the right and upward
  var s = vec2f(0.0);
  ${normal ? `let c = textureSampleLevel(nm, smp, uv, 0.0);
  let m = c.rgb / max(c.a, 1e-4) * 2.0 - 1.0;
  if (c.a > 1e-3) { s = -m.xy / max(m.z, 0.1); }` : ''}
  ${height ? `let d = 1.0 / u.size;
  s += vec2f((hAt(uv + vec2f(d.x, 0.0)) - hAt(uv - vec2f(d.x, 0.0))) * u.k.x, (hAt(uv - vec2f(0.0, d.y)) - hAt(uv + vec2f(0.0, d.y))) * u.k.y);` : ''}
  return vec4f(normalize(vec3f(-s, 1.0)) * 0.5 + 0.5, 1.0);
}`,
  }));
}
