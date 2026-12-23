/**
 * "Contact shading" of the 3D Scene's normal picture: a soft darkening where things meet, from a picture of the scene's face normals and
 * distances (`geom`: rgb = world normal toward the camera, a = distance, 0 = take no part: sky, glass, unlit things, catchers).
 * Three small passes: how closed in each point is, at contact and five times as broad (half size), a blur that stays on one surface, and the picture darkened by it. The reach
 * is in scene units, and what is farther than that from a point does not darken it, so a near thing leaves no halo on the wall behind.
 * Only the colour changes, never the alpha.
 */
import type { NodeGpu } from '../types';
import type { CameraValue, ImageValue } from '../types';
import { cameraUniforms, FRAME_WGSL, RAY_WGSL } from './gen-3d';

/** The broad shade reaches this many times as far as the contact one. */
const OCCLUDE_WGSL = /* wgsl */ `
const WIDE: f32 = 5.0;
${RAY_WGSL}
${FRAME_WGSL}
fn geomAt(q: vec2f, full: vec2f) -> vec4f { return textureLoad(G, vec2i(clamp(q, vec2f(0.0), full - 1.0)), 0); }
fn posAt(q: vec2f, full: vec2f, d: f32) -> vec3f {
  var ro = vec3f(0.0); var rd = vec3f(0.0, 0.0, 1.0);
  let ok = rayAt((floor(q) + 0.5) / full * u.size, &ro, &rd);
  return ro + rd * d;
}
// how much of what lies within reach (scene units) closes this point in, 0..1, looking no farther than most pixels
fn closedIn(q: vec2f, full: vec2f, p: vec3f, n: vec3f, d: f32, reach: f32, most: f32, turn: f32, sky: f32) -> f32 {
  let r = min(reach / max(pixAt(d), 1e-9), most * min(full.x, full.y));
  if (r < 2.0) { return 0.0; }
  // what stands out less than this from the face (sills, bars, trim on a wall, the steps of a rounded distance) shades nothing
  let low = max(d * 0.0015, reach * 0.2);
  var sum = 0.0;
  for (var k = 0; k < 32; k++) {
    let fk = f32(k) + 0.5;
    let th = fk * 2.399963 + turn;
    let s = floor(q + vec2f(cos(th), sin(th)) * max(pow(fk / 32.0, 0.8) * r, 1.5));
    // what is outside the frame is unknown, not a wall
    if (s.x < 0.0 || s.y < 0.0 || s.x >= full.x || s.y >= full.y) { continue; }
    let gs = geomAt(s, full);
    if (gs.a <= 0.0) { continue; }
    let v = posAt(s, full, gs.a) - p;
    let l = length(v);
    if (l < 1e-6) { continue; }
    let h = dot(n, v);
    // (the last number keeps the flat facets of a round side, seen by its smooth normal, from shading each other in stripes)
    sum += max(h / l - 0.09, 0.0) * smoothstep(low, low * 2.0, h) * max(1.0 - l * l / (reach * reach), 0.0)
      // the broad shade is mostly the sky being hidden, so what hangs overhead or stands on the floor counts and what is below does not
      * mix(1.0, 0.05 + 2.7 * max(v.y / l, 0.0), sky);
  }
  return clamp(sum / 32.0 * 5.0, 0.0, 1.0);
}
// r = the tight darkening where things touch, b = the broad soft one (under and between things), g = distance
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let full = vec2f(textureDimensions(G));
  let q = floor(uv * full);
  let g = geomAt(q, full);
  if (g.a <= 0.0) { return vec4f(0.0); }
  let p = posAt(q, full, g.a);
  let n = normalize(g.rgb);
  // a turn that repeats every 4x4 pixels, which the blur then averages away
  let turn = fract(52.9829189 * fract(dot(floor(px), vec2f(0.06711056, 0.00583715)))) * 6.2831853;
  // Firm contact (a): once more close by, where lower things count. The two above are already at their most over a wide patch around a
  // big thing, so this is what draws the line where it stands: a round bottomed cup or a ball curves away and would seem to float
  var firm = 0.0;
  if (u.firm > 0.5) { firm = closedIn(q, full, p, n, g.a, u.reach * 0.6, 0.06, turn + 2.6, 0.0); }
  return vec4f(closedIn(q, full, p, n, g.a, u.reach, 0.1, turn, 0.0), g.a, closedIn(q, full, p, n, g.a, u.reach * WIDE, 0.3, turn + 1.3, 1.0), firm);
}
`;

// r and b = closed in (tight, broad), g = distance: average the neighbours that lie on about the same surface; the broad one, being
// noisier and soft anyway, from farther out
const BLUR_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let size = vec2i(textureDimensions(A));
  let at = vec2i(floor(uv * vec2f(size)));
  let c = textureLoad(A, at, 0);
  if (c.g <= 0.0) { return c; }
  var near = 0.0; var nw = 0.0; var wide = 0.0; var ww = 0.0; var firm = 0.0;
  for (var y = -4; y <= 4; y++) {
    for (var x = -4; x <= 4; x++) {
      let s = textureLoad(A, clamp(at + vec2i(x, y), vec2i(0), size - 1), 0);
      if (s.g <= 0.0) { continue; }
      let same = exp(-abs(s.g - c.g) / (c.g * 0.01));
      if (abs(x) <= 2 && abs(y) <= 2) {
        let k = same * (1.0 - 0.12 * f32(abs(x) + abs(y)));
        near += s.r * k; firm += s.a * k; nw += k;
      }
      let kw = same * (1.0 - 0.1 * f32(abs(x) + abs(y)));
      wide += s.b * kw; ww += kw;
    }
  }
  return vec4f(near / max(nw, 1e-5), c.g, wide / max(ww, 1e-5), firm / max(nw, 1e-5));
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
  var sum = vec3f(0.0); var w = 0.0;
  for (var y = 0; y < 2; y++) {
    for (var x = 0; x < 2; x++) {
      let s = textureLoad(A, clamp(base + vec2i(x, y), vec2i(0), size - 1), 0);
      if (s.g <= 0.0) { continue; }
      let k = (select(f.x, 1.0 - f.x, x == 0) * select(f.y, 1.0 - f.y, y == 0) + 0.001) * exp(-abs(s.g - d) / (d * 0.01));
      sum += s.rba * k; w += k;
    }
  }
  if (w < 1e-6) { return c; }
  let ao = sum / w;
  // contact takes away more of the light from the sky and the lamps than the broad shade does
  let lit = (1.0 - u.strength * min(ao.x * 1.7, 1.0)) * (1.0 - u.strength * min(ao.y * 1.4, 1.0)) * (1.0 - u.strength * min(ao.z * 3.0, 1.0));
  return vec4f(c.rgb * lit, c.a);
}
`;

/** `image` darkened by `strength` (0..1) where the things in `geom` close in on each other within `reach` scene units. A new picture. */
export function contactShade(gpu: NodeGpu, image: ImageValue, geom: ImageValue, cam: CameraValue, strength: number, reach: number, firm = false): ImageValue {
  const half = { width: Math.max(1, image.width >> 1), height: Math.max(1, image.height >> 1), unit: 1 };
  const raw = gpu.pass({ label: 'contact shading', size: half, format: 'rgba16float', textures: { G: geom }, uniforms: { ...cameraUniforms(cam, image.width, image.height), reach, firm }, wgsl: OCCLUDE_WGSL });
  const soft = gpu.pass({ label: 'contact shading blur', size: half, format: 'rgba16float', textures: { A: raw }, wgsl: BLUR_WGSL });
  const out = gpu.pass({ label: 'contact shading apply', size: { width: image.width, height: image.height, unit: image.unit }, textures: { src: image, A: soft, G: geom }, uniforms: { strength }, wgsl: APPLY_WGSL });
  gpu.recycle(raw);
  gpu.recycle(soft);
  return out;
}
