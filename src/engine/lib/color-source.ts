/**
 * Color settings that can also take a picture ("pictures and colors are interchangeable", docs/ENGINE.md).
 *
 * A node whose color param is declared `perPixel: true` gets the wired picture in `ctx.colorMaps[key]` (the kernel does NOT average it).
 * `colorSources` turns that into what the shader needs, so a node needs three small changes:
 *
 *   1. `perPixel: true` on the color param (`'new'` when projects were already saved with this setting, see `ColorParam.perPixel`).
 *   2. spread the result into the pass:  `const cs = colorSources(ctx, ['fill']);`
 *      `ctx.gpu.pass({ ..., uniforms: { ...cs.uniforms, other: 1 }, textures: { src, ...cs.textures }, wgsl: cs.wgsl + `...` })`
 *   3. in the shader replace `u.fill` by `fill_at(uv)`. It is the STRAIGHT (not premultiplied) sRGB color, exactly like `u.fill` was:
 *      the swatch when nothing is wired, else the picture under `uv`. The picture is stretched over the node's output frame
 *      (uv 0..1 of the output), sampled with `sampleCrisp` so an enlarged pixel-art picture stays sharp.
 *
 * Numbers live in uniforms, never in the WGSL text. The WGSL differs only by WHICH keys are wired (a bounded number of variants).
 * `fx(uv, px)` must run with the output frame, so `u.size` (always present) is the output size.
 */
import type { ImageValue } from '../types';

interface ColorSourceCtx {
  params: Record<string, unknown> | object;
  colorMaps: Record<string, ImageValue>;
}

export interface ColorSources {
  /** `cs_<key>: [r,g,b,a]` for every key that is NOT wired (the node's own swatch). */
  uniforms: Record<string, number[]>;
  /** `cs_<key>_map: picture` for every wired key; `null` otherwise (guard-free: `pass` accepts null textures). */
  textures: Record<string, ImageValue | null>;
  /** Defines `fn <key>_at(uv: vec2f) -> vec4f` for each key. */
  wgsl: string;
}

/** Is a picture wired into this color param (and the param declared `perPixel`)? */
export function wiredColor(ctx: { colorMaps: Record<string, ImageValue> }, key: string): boolean {
  return !!ctx.colorMaps?.[key];
}

/** Uniforms, textures and WGSL for the given color param keys. See the file comment for how to use them. */
export function colorSources(ctx: ColorSourceCtx, keys: string[]): ColorSources {
  const uniforms: Record<string, number[]> = {};
  const textures: Record<string, ImageValue | null> = {};
  let wgsl = '';
  for (const key of keys) {
    const map = ctx.colorMaps?.[key];
    if (map) {
      textures[`cs_${key}_map`] = map;
      wgsl += `
fn ${key}_at(uv: vec2f) -> vec4f {
  let tpp = vec2f(textureDimensions(cs_${key}_map)) / max(u.size, vec2f(1.0));
  return unpremul(sampleCrisp(cs_${key}_map, uv, tpp));
}`;
    } else {
      const c = (ctx.params as Record<string, number[]>)[key] ?? [0, 0, 0, 1];
      uniforms[`cs_${key}`] = [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0, c[3] ?? 1];
      wgsl += `
fn ${key}_at(uv: vec2f) -> vec4f { return u.cs_${key}; }`;
    }
  }
  return { uniforms, textures, wgsl };
}

/**
 * `colorSources` for a node that was given per pixel later, or whose shader reads the color in one place: only WIRED keys get textures and
 * WGSL, and `at(key, plain)` gives the expression to put in the shader: `plain` (the node's own uniform, exactly as before) when nothing is
 * wired, so the unwired shader text, uniforms and picture do not change at all.
 */
export function wiredColors(ctx: ColorSourceCtx, keys: string[]): { textures: ColorSources['textures']; wgsl: string; at(key: string, plain: string, uv?: string): string } {
  const wired = keys.filter((k) => ctx.colorMaps?.[k]);
  const cs = colorSources(ctx, wired);
  return { textures: cs.textures, wgsl: cs.wgsl, at: (key, plain, uv = 'uv') => (wired.includes(key) ? `${key}_at(${uv})` : plain) };
}
