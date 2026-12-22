/**
 * "Contact shading" of the 3D Scene's normal picture: a soft darkening where things meet, from a picture of the scene's face normals and
 * distances (`geom`: rgb = world normal toward the camera, a = distance, 0 = take no part: sky, glass, unlit things, catchers).
 * Three small passes: how closed in each point is (half size), a blur that stays on one surface, and the picture darkened by it. The reach
 * is in scene units, and what is farther than that from a point does not darken it, so a near thing leaves no halo on the wall behind.
 * Only the colour changes, never the alpha.
 */
import type { NodeGpu } from '../types';
import type { CameraValue, ImageValue } from '../types';
import { cameraUniforms, FRAME_WGSL, RAY_WGSL } from './gen-3d';

const OCCLUDE_WGSL = /* wgsl */ `
${RAY_WGSL}
${FRAME_WGSL}
fn geomAt(q: vec2f, full: vec2f) -> vec4f { return textureLoad(G, vec2i(clamp(q, vec2f(0.0), full - 1.0)), 0); }
fn posAt(q: vec2f, full: vec2f, d: f32) -> vec3f {
  var ro = vec3f(0.0); var rd = vec3f(0.0, 0.0, 1.0);
  let ok = rayAt((floor(q) + 0.5) / full * u.size, &ro, &rd);
  return ro + rd * d;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let full = vec2f(textureDimensions(G));
  let q = floor(uv * full);
  let g = geomAt(q, full);
  if (g.a <= 0.0) { return vec4f(0.0); }
  let p = posAt(q, full, g.a);
  let n = normalize(g.rgb);
  let r = min(u.reach / max(pixAt(g.a), 1e-9), 0.1 * min(full.x, full.y));
  if (r < 2.0) { return vec4f(0.0, g.a, 0.0, 1.0); }
  // a turn that repeats every 4x4 pixels, which the blur then averages away
  let turn = fract(52.9829189 * fract(dot(floor(px), vec2f(0.06711056, 0.00583715)))) * 6.2831853;
  var sum = 0.0;
  for (var k = 0; k < 20; k++) {
    let fk = f32(k) + 0.5;
    let th = fk * 2.399963 + turn;
    let s = floor(q + vec2f(cos(th), sin(th)) * max(pow(fk / 20.0, 0.8) * r, 1.5));
    // what is outside the frame is unknown, not a wall
    if (s.x < 0.0 || s.y < 0.0 || s.x >= full.x || s.y >= full.y) { continue; }
    let gs = geomAt(s, full);
    if (gs.a <= 0.0) { continue; }
    let v = posAt(s, full, gs.a) - p;
    let l = length(v);
    if (l < 1e-6) { continue; }
    // the allowance covers the rounding of the stored distance
    // (the last number keeps the flat facets of a round side, seen by its smooth normal, from shading each other in stripes)
    sum += max((dot(n, v) - g.a * 0.0015) / l - 0.09, 0.0) * max(1.0 - l * l / (u.reach * u.reach), 0.0);
  }
  return vec4f(clamp(sum / 20.0 * 5.0, 0.0, 1.0), g.a, 0.0, 1.0);
}
`;

// r = closed in, g = distance: average the neighbours that lie on about the same surface
const BLUR_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let size = vec2i(textureDimensions(A));
  let at = vec2i(floor(uv * vec2f(size)));
  let c = textureLoad(A, at, 0);
  if (c.g <= 0.0) { return c; }
  var sum = 0.0; var w = 0.0;
  for (var y = -2; y <= 2; y++) {
    for (var x = -2; x <= 2; x++) {
      let s = textureLoad(A, clamp(at + vec2i(x, y), vec2i(0), size - 1), 0);
      if (s.g <= 0.0) { continue; }
      let k = exp(-abs(s.g - c.g) / (c.g * 0.01)) * (1.0 - 0.12 * f32(abs(x) + abs(y)));
      sum += s.r * k; w += k;
    }
  }
  return vec4f(sum / max(w, 1e-5), c.g, 0.0, 1.0);
}
`;

const APPLY_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = textureSampleLevel(src, smp, uv, 0.0);
  let d = textureLoad(G, vec2i(floor(uv * vec2f(textureDimensions(G)))), 0).a;
  if (d <= 0.0) { return c; }
  // the four nearest half size values, the ones on this pixel's surface first
  let size = vec2i(textureDimensions(A));
  let h = uv * vec2f(size) - 0.5;
  let base = vec2i(floor(h));
  let f = h - floor(h);
  var sum = 0.0; var w = 0.0;
  for (var y = 0; y < 2; y++) {
    for (var x = 0; x < 2; x++) {
      let s = textureLoad(A, clamp(base + vec2i(x, y), vec2i(0), size - 1), 0);
      if (s.g <= 0.0) { continue; }
      let k = (select(f.x, 1.0 - f.x, x == 0) * select(f.y, 1.0 - f.y, y == 0) + 0.001) * exp(-abs(s.g - d) / (d * 0.01));
      sum += s.r * k; w += k;
    }
  }
  if (w < 1e-6) { return c; }
  return vec4f(c.rgb * (1.0 - u.strength * sum / w), c.a);
}
`;

/** `image` darkened by `strength` (0..1) where the things in `geom` close in on each other within `reach` scene units. A new picture. */
export function contactShade(gpu: NodeGpu, image: ImageValue, geom: ImageValue, cam: CameraValue, strength: number, reach: number): ImageValue {
  const half = { width: Math.max(1, image.width >> 1), height: Math.max(1, image.height >> 1), unit: 1 };
  const raw = gpu.pass({ label: 'contact shading', size: half, format: 'rgba16float', textures: { G: geom }, uniforms: { ...cameraUniforms(cam, image.width, image.height), reach }, wgsl: OCCLUDE_WGSL });
  const soft = gpu.pass({ label: 'contact shading blur', size: half, format: 'rgba16float', textures: { A: raw }, wgsl: BLUR_WGSL });
  const out = gpu.pass({ label: 'contact shading apply', size: { width: image.width, height: image.height, unit: image.unit }, textures: { src: image, A: soft, G: geom }, uniforms: { strength }, wgsl: APPLY_WGSL });
  gpu.recycle(raw);
  gpu.recycle(soft);
  return out;
}
