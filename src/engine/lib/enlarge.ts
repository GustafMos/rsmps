/** Shared enlarging shaders (Render Scale, Image Out). Each defines `fn enlarge(uv: vec2f) -> vec4f` over the texture `src`. */
export type EnlargeMode = 'sharp' | 'smooth' | 'soft';

export const ENLARGE_OPTIONS: readonly { value: EnlargeMode; label: string }[] = [
  { value: 'sharp', label: 'Sharp pixels' },
  { value: 'smooth', label: 'Smooth' },
  { value: 'soft', label: 'Soft' },
];

export function enlargeMode(v: unknown): EnlargeMode {
  return v === 'smooth' || v === 'soft' ? v : 'sharp';
}

/** WGSL for each filter: `fn enlarge(uv: vec2f) -> vec4f` over the texture `src`. All three are one pass, whatever the size. */
export const ENLARGE: Record<string, string> = {
  // Exactly what the viewer's canvas does when it enlarges a proxy frame at zoom < 100 % (CSS image-rendering: auto = bilinear, texel-centre aligned).
  smooth: /* wgsl */ `
fn enlarge(uv: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0); }`,
  // What the viewer shows at zoom >= 100 % (image-rendering: pixelated).
  sharp: /* wgsl */ `
fn enlarge(uv: vec2f) -> vec4f { return textureSampleLevel(src, smpNearest, uv, 0.0); }`,
  // Catmull-Rom, 16 taps. Premultiplied: overshoot is clamped to [0, alpha].
  soft: /* wgsl */ `
fn crWeights(t: f32) -> vec4f {
  let t2 = t * t;
  let t3 = t2 * t;
  return vec4f(-0.5 * t3 + t2 - 0.5 * t, 1.5 * t3 - 2.5 * t2 + 1.0, -1.5 * t3 + 2.0 * t2 + 0.5 * t, 0.5 * t3 - 0.5 * t2);
}
fn enlarge(uv: vec2f) -> vec4f {
  let dims = vec2f(textureDimensions(src));
  let p = uv * dims - 0.5;
  let f = fract(p);
  let i = vec2i(floor(p));
  let wx = crWeights(f.x);
  let wy = crWeights(f.y);
  let hi = vec2i(dims) - vec2i(1);
  var acc = vec4f(0.0);
  for (var j = 0; j < 4; j++) {
    for (var k = 0; k < 4; k++) {
      let c = clamp(i + vec2i(k - 1, j - 1), vec2i(0), hi);
      acc += textureLoad(src, c, 0) * (wx[k] * wy[j]);
    }
  }
  let a = clamp(acc.a, 0.0, 1.0);
  return vec4f(clamp(acc.rgb, vec3f(0.0), vec3f(a)), a);
}`,
};

/** The Image Out upscale pass. Needs uniforms `scale` (whole number) and `srcSize` (source pixels); the pass is `scale` times as big, or a little bigger (padding to even sizes, left clear). */
export function upscaleWgsl(mode: EnlargeMode): string {
  if (mode === 'sharp') {
    return `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = vec2i(floor(px / u.scale));
  if (p.x >= i32(u.srcSize.x) || p.y >= i32(u.srcSize.y)) { return vec4f(0.0); }
  return textureLoad(src, p, 0);
}`;
  }
  return `${ENLARGE[mode]}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = px / (u.srcSize * u.scale);
  if (q.x >= 1.0 || q.y >= 1.0) { return vec4f(0.0); }
  return enlarge(q);
}`;
}
