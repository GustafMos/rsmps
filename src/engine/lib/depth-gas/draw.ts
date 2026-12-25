/**
 * The picture of Depth Fire & Smoke: one ray per pixel of a smaller picture through the gas (compute), a faint beam at half that again, then a
 * full-screen pass that puts them on the node's picture.
 *
 * The body is not left to the grid, whose cells are far too coarse for a face: where a ray meets the surface of the depth picture itself
 * (with a little billowing of its own) it is shaded there, at picture resolution, and the gas's own density just round it is thinned so it
 * does not veil it. `keepShape` sets how much. The surface is found by halving the step, so nothing is grainy.
 */
import type { NodeGpu } from '../../types';
import { SMOKE_LIGHT_WGSL } from '../smoke-light';
import { FLAME_WGSL, GAS_LAMP_WGSL, lampBuffer, lampData, SHADOW_SIGMA, type GasLit, type Lamps } from './light';
import { BOX_WGSL, type GasTextures } from './sim';

export interface GasView {
  /** Camera in the gas's space. */
  pos: readonly number[];
  right: readonly number[];
  up: readonly number[];
  fwd: readonly number[];
  ortho: boolean;
  fovTan: number;
  /** Half the short side of an orthographic picture, gas units. */
  orthoHalf: number;
  shift: readonly number[];
  aspect: number;
  lamps: Lamps;
  ambient: number;
  shadows: number;
  amount: number;
  keepShape: number;
  smoke: readonly number[];
  fromPic: boolean;
  background: 'studio' | 'black' | 'none';
  beam: number;
  flame: number[][];
  fire: number;
  time: number;
  seed: number;
  /** Rays take at most this many steps. */
  steps: number;
}

export interface GasBodyPictures {
  /** r = front z, g = back z, b = inside, a = how hollow the surface is (-1..1, + ridge). */
  body: GPUTexture;
  /** xyz = the front surface's normal (x right, y up, z away). */
  normal: GPUTexture;
  ignite: GPUTexture;
  picture: GPUTexture | null;
}

const HEADER = /* wgsl */ `
struct U {
  lo: vec3f, h: f32,
  n: vec3u, steps: u32,
  pos: vec3f, ortho: f32,
  right: vec3f, fovTan: f32,
  up: vec3f, orthoHalf: f32,
  fwd: vec3f, aspect: f32,
  lampAt: array<vec4f, 4>,
  lampSpace: vec4f,
  shift: vec2f, ambient: f32, shadows: f32,
  smoke: vec3f, amount: f32,
  keep: f32, fromPic: f32, background: f32, beam: f32,
  fA: vec4f, fB: vec4f, fC: vec4f, fD: vec4f,
  fire: f32, time: f32, seed: f32, pad: f32,
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(3) var<storage, read> lights: array<vec4f>;
@group(0) @binding(4) var lightTex: texture_3d<f32>;
@group(0) @binding(5) var S: texture_3d<f32>;
${BOX_WGSL}
${GAS_LAMP_WGSL}
fn tc(p: vec3f) -> vec3f { return (p - u.lo) / (vec3f(u.n) * u.h); }
struct Ray { o: vec3f, d: vec3f }
fn rayAt(px: vec2f, size: vec2f) -> Ray {
  let short = min(size.x, size.y);
  let q = (px - size * 0.5) / (short * 0.5);
  let uf = vec2f(q.x, -q.y) - u.shift * 2.0;
  let side = u.right * uf.x + u.up * uf.y;
  if (u.ortho > 0.5) { return Ray(u.pos + side * u.orthoHalf, u.fwd); }
  return Ray(u.pos, normalize(u.fwd + side * u.fovTan));
}
fn boxHit(r: Ray) -> vec2f {
  let inv = 1.0 / select(r.d, vec3f(1e-6), abs(r.d) < vec3f(1e-6));
  let a = (u.lo - r.o) * inv;
  let b = (u.lo + vec3f(u.n) * u.h - r.o) * inv;
  let near = max(max(min(a.x, b.x), min(a.y, b.y)), min(a.z, b.z));
  let far = min(min(max(a.x, b.x), max(a.y, b.y)), max(a.z, b.z));
  return vec2f(max(near, 0.0), far);
}
/** How far along the ray the floor is; a huge number when it never gets there. */
fn floorHit(r: Ray) -> f32 {
  if (r.d.y > -1e-4 || r.o.y <= FLOOR) { return 1e9; }
  return (FLOOR - r.o.y) / r.d.y;
}
fn lightAt(p: vec3f) -> vec3f { return textureSampleLevel(lightTex, smp, tc(p), 0.0).rgb; }
`;

const MARCH = /* wgsl */ `${HEADER}
@group(0) @binding(2) var rep: sampler;
@group(0) @binding(6) var noiseTex: texture_3d<f32>;
@group(0) @binding(7) var softTex: texture_3d<f32>;
@group(0) @binding(8) var glowTex: texture_3d<f32>;
@group(0) @binding(9) var bodyTex: texture_2d<f32>;
@group(0) @binding(10) var normalTex: texture_2d<f32>;
@group(0) @binding(11) var igniteTex: texture_2d<f32>;
@group(0) @binding(12) var picTex: texture_2d<f32>;
@group(0) @binding(13) var out: texture_storage_2d<rgba16float, write>;
${SMOKE_LIGHT_WGSL}
${FLAME_WGSL}

fn noise(p: vec3f) -> vec4f { return textureSampleLevel(noiseTex, rep, p / 32.0, 0.0); }
/** Small billows: the offset that makes a smooth surface look like cotton, and in w how far out this spot bulges (-1..1). */
fn billow(p: vec3f) -> vec4f {
  let drift = vec3f(0.0, -u.time * 0.55, u.time * 0.2) + u.seed * 0.37;
  let a = noise(p * 30.0 + drift);
  let b = noise(p * 71.0 + drift * 1.9 + 11.0);
  let off = (a.rgb - 0.5) * 0.018 + (b.rgb - 0.5) * 0.008;
  // puffs: round bulges with sharp creases between them
  let puff = (1.0 - abs(2.0 * a.a - 1.0)) * 0.65 + (1.0 - abs(2.0 * b.a - 1.0)) * 0.35;
  return vec4f(off, (puff - 0.62) * 2.0);
}
/** Over 0 inside the body, with its billows. */
fn bodyAt(p: vec3f) -> f32 {
  let w = billow(p);
  let q = p + w.xyz;
  let uv = uvOf(q, u.aspect);
  let b = textureSampleLevel(bodyTex, smp, uv, 0.0);
  // the outline counts from further out than the gas's own, so it can fade out softly
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.3) { return -1.0; }
  return min(min(q.z - b.r, b.g - q.z) + w.w * 0.004, (b.b - 0.2) * 0.12);
}
/** The flames' light at p, held to a soft limit so it stays the flames' colour. */
fn glowAt(p: vec3f) -> vec3f {
  let g = textureSampleLevel(glowTex, smp, tc(p), 0.0).rgb;
  return g / (1.0 + 1.6 * max(g.r, max(g.g, g.b)));
}
fn skyAt(p: vec3f) -> f32 {
  return exp(-1.3 * textureSampleLevel(softTex, smp, tc(p), 0.0).g);
}
/** Extra shade from the smoke just toward the strongest lamp, finer than the light's grid: crisp billow edges. */
fn nearShade(p: vec3f, L: vec3f) -> f32 {
  let a = textureSampleLevel(S, smp, tc(p + L * u.h * 1.5), 0.0).r;
  let b = textureSampleLevel(S, smp, tc(p + L * u.h * 3.5), 0.0).r;
  let c = textureSampleLevel(S, smp, tc(p + L * u.h * 7.0), 0.0).r;
  return exp(-(a * 1.5 + b * 2.5 + c * 4.0) * u.h * ${SHADOW_SIGMA.toFixed(1)} * 0.9 * u.shadows);
}
/** The colour of the body where the ray meets it, and how much of the ray it takes. */
fn surface(p: vec3f, rd: vec3f, L: vec3f, phase: f32) -> vec4f {
  let w = billow(p);
  let q = p + w.xyz;
  let uv = uvOf(q, u.aspect);
  let b = textureSampleLevel(bodyTex, smp, uv, 0.0);
  // the way out of the surface: the picture's own normal on the front, the shape's slope round the sides and behind
  let e = u.h * 1.5;
  let gx = bodyAt(p + vec3f(e, 0.0, 0.0)) - bodyAt(p - vec3f(e, 0.0, 0.0));
  let gy = bodyAt(p + vec3f(0.0, e, 0.0)) - bodyAt(p - vec3f(0.0, e, 0.0));
  let gz = bodyAt(p + vec3f(0.0, 0.0, e)) - bodyAt(p - vec3f(0.0, 0.0, e));
  let slope = -vec3f(gx, gy, gz);
  // flat places (a step in depth, the middle of a billow) have no slope: toward the eye then
  var n = select(-rd, slope / max(length(slope), 1e-6), length(slope) > 1e-5);
  let front = smoothstep(0.06, 0.015, abs(q.z - b.r)) * smoothstep(0.6, 0.95, b.b);
  let own = textureSampleLevel(normalTex, smp, uv, 0.0).xyz;
  n = normalize(mix(n, own, front) - rd * 0.02);
  // the billows' own little faces
  let e2 = 0.011;
  let bx = billow(p + vec3f(e2, 0.0, 0.0)).w - billow(p - vec3f(e2, 0.0, 0.0)).w;
  let by = billow(p + vec3f(0.0, e2, 0.0)).w - billow(p - vec3f(0.0, e2, 0.0)).w;
  n = normalize(n - vec3f(bx, by, 0.0) * 0.3);
  let lit = lightAt(p + n * u.h * 3.0 + L * u.h * 2.0);
  let wrap = clamp((dot(n, L) + 0.15) / 1.15, 0.0, 1.0);
  let shape = mix(1.0, wrap * wrap * 1.6 + 0.02, min(1.2 * u.keep, 1.0));
  let cav = clamp(b.a, -0.7, 0.45) * front;
  let cotton = 1.0 + 0.16 * w.w;
  var base = u.smoke;
  if (u.fromPic > 0.5) {
    let t = textureSampleLevel(picTex, smp, uvOf(p, u.aspect), 0.0);
    base = t.rgb / max(t.a, 0.004);
  }
  let sky = u.ambient * skyAt(p + n * 0.05) * (1.0 + 0.6 * n.y);
  var c = base * (lit * (shape * phase) + vec3f(sky)) * (1.0 + cav) * cotton;
  // light from behind wraps the outline in a bright edge
  let edge = pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 2.5) * smoothstep(0.25, 0.9, dot(rd, L));
  c += base * lit * edge * 2.2;
  if (u.fire > 0.0) {
    c += base * glowAt(p + n * 0.02) * (2.4 * (1.0 + 0.6 * cav));
    // the burning skin itself: dark cracks and glowing patches that creep upward
    let ig = textureSampleLevel(igniteTex, smp, uv, 0.0).r;
    if (ig > 0.01) {
      let f = noise(p * 38.0 + vec3f(0.0, -u.time * 9.0, 3.0));
      let g = noise(p * 90.0 + vec3f(5.0, -u.time * 17.0, 0.0));
      let hot = ig * smoothstep(0.5, 0.8, f.r * 0.65 + g.g * 0.35);
      c = c * (1.0 - 0.8 * ig) + flameColor(hot * 0.75) * hot * 1.2;
    }
  }
  // the outline is soft, like cotton
  let cover = smoothstep(0.2, 0.85, b.b);
  return vec4f(c, clamp(u.amount * 1.1, 0.0, 1.0) * mix(0.55, 1.0, u.keep) * cover);
}
/** The dark floor: the lamps' pool with the smoke's shadow on it. */
fn floorAt(p: vec3f) -> vec3f {
  var sum = vec3f(0.0);
  let size = vec3f(u.n) * u.h;
  for (var i = 0u; i < min(u32(lights[0].x), 4u); i++) {
    let bare = lampBare(i, p);
    if (max(bare.r, max(bare.g, bare.b)) < 0.004) { continue; }
    let way = toLamp(i, p);
    var t = 0.01;
    var len = 0.03;
    var tau = 0.0;
    for (var k = 0; k < 12; k++) {
      let q = (p + way.xyz * (t + len * 0.5) - u.lo) / size;
      if (all(q >= vec3f(0.0)) && all(q <= vec3f(1.0))) { tau += textureSampleLevel(S, smp, q, 0.0).r * len; }
      t += len;
      len *= 1.17;
    }
    sum += bare * (exp(-tau * ${SHADOW_SIGMA.toFixed(1)} * 0.8 * u.shadows) * max(way.y, 0.0));
  }
  var c = sum * 0.6 + vec3f(0.005);
  if (u.fire > 0.0) {
    let q = vec3f(p.x, FLOOR + 0.04, p.z);
    if (all(tc(q) >= vec3f(0.0)) && all(tc(q) <= vec3f(1.0))) { c += textureSampleLevel(glowTex, smp, tc(q), 0.0).rgb * 0.35; }
  }
  // a fine grain, so the floor reads as a floor
  c *= 0.9 + 0.2 * noise(p * 60.0).r;
  return c * smoothstep(3.2, 0.7, length(vec2f(p.x, p.z * 0.8)));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let size = vec2f(textureDimensions(out));
  if (any(gid.xy >= textureDimensions(out))) { return; }
  let ray = rayAt(vec2f(gid.xy) + 0.5, size);
  let floorT = floorHit(ray);
  var hit = boxHit(ray);
  hit.y = min(hit.y, floorT);
  var col = vec3f(0.0);
  var tr = 1.0;
  // the strongest lamp (the first): the way to it, for shape and shade, and how smoke throws its light on
  let mid = (hit.x + max(hit.y, hit.x)) * 0.5;
  let L = toLamp(0u, ray.o + ray.d * mid).xyz;
  let phase = 1.0 + 0.45 * (smokePhase(dot(ray.d, L)) - 1.0);
  if (hit.y > hit.x) {
    let ds = u.h * 0.75;
    // a fixed dither per pixel
    let seed = (gid.x * 1973u + gid.y * 9277u) ^ 0x5bd1e995u;
    let jit = f32(((seed * (seed * seed * 15731u + 789221u) + 1376312589u) >> 8u) & 1023u) / 1024.0;
    var t = hit.x + ds * jit;
    var before = -1.0;
    var beforeT = t;
    var shaded = false;
    for (var i = 0u; i < u.steps; i++) {
      if (t >= hit.y || tr < 0.012) { break; }
      let p = ray.o + ray.d * t;
      // the body (looked for once: what is past its front surface is hidden)
      var sd = -1.0;
      var b = vec4f(0.0);
      let uv = uvOf(p, u.aspect);
      b = textureSampleLevel(bodyTex, smp, uv, 0.0);
      let close = b.b > 0.02 && p.z > b.r - 0.07 && p.z < b.g + 0.05;
      if (close && !shaded) {
        sd = bodyAt(p);
        if (sd > 0.0) {
          var lo = beforeT;
          var hi = t;
          if (before <= 0.0) {
            for (var k = 0; k < 5; k++) {
              let m = (lo + hi) * 0.5;
              if (bodyAt(ray.o + ray.d * m) > 0.0) { hi = m; } else { lo = m; }
            }
          }
          let s = surface(ray.o + ray.d * hi, ray.d, L, min(phase, 2.0));
          col += tr * s.a * s.rgb;
          tr *= 1.0 - s.a;
          shaded = true;
        }
      }
      before = sd;
      beforeT = t;
      // short steps while the surface may be near, so a grazing ray does not skip its outline by chance
      let pace = select(ds, ds * 0.6, close && !shaded && sd > -0.035);
      if (textureSampleLevel(softTex, smp, tc(p), 0.0).r < 0.012) {
        // nothing round here: a longer stride, shorter near the body so its surface is not passed by
        t += select(ds * 4.0, pace, close);
        continue;
      }
      // the gas, looked up a little aside so its edges curl finer than the grid
      let wn = noise(p * 22.0 + vec3f(0.0, -u.time * 0.9, u.seed * 0.11)).rgb - 0.5;
      let wf = noise(p * 57.0 + vec3f(3.0, -u.time * 2.3, 1.0)).rgb - 0.5;
      let q = p + wn * 0.022 + wf * 0.01;
      let g = textureSampleLevel(S, smp, tc(q), 0.0);
      var dens = g.r;
      // round the surface and inside the body the grid gives way to the picture's own shape
      if (b.b > 0.02) {
        let near = smoothstep(-0.28, -0.12, p.z - b.r) * smoothstep(-0.06, 0.0, b.g - p.z) * smoothstep(0.02, 0.6, b.b);
        dens *= 1.0 - near * u.keep * 0.95;
      }
      // thin air stays clear, smoke gets a firm edge
      dens = smoothstep(0.05, 0.75, dens) * max(dens, 0.35);
      let sig = dens * u.amount * 55.0;
      var light = vec3f(0.0);
      var a = 0.0;
      if (sig > 0.02) {
        a = 1.0 - exp(-sig * ds);
        var lit = lightAt(q);
        if (a > 0.01) { lit *= mix(1.0, nearShade(q, L) * 1.25, 0.75); }
        let sky = u.ambient * skyAt(p);
        light = u.smoke * (lit * phase + vec3f(sky));
        // smoke in and just over flames is sooty
        if (u.fire > 0.0) { light = light * (1.0 - 0.7 * smoothstep(0.03, 0.35, g.g)) + u.smoke * glowAt(p) * 2.4; }
        col += tr * (1.0 - pow(1.0 - a, pace / ds)) * light;
      }
      if (u.fire > 0.0) {
        // flames: their own light, torn upward
        let fq = p + vec3f(wn.x * 0.03, wf.y * 0.03 - 0.01, wn.z * 0.03);
        let heat = textureSampleLevel(S, smp, tc(fq), 0.0).g;
        var x = flameHeat(heat);
        if (x > 0.0) {
          // tongues: tall thin shapes that race upward
          let lick = noise(p * vec3f(44.0, 17.0, 44.0) + vec3f(0.0, -u.time * 20.0, 0.0)).g * 0.7 + noise(p * vec3f(95.0, 40.0, 95.0) + vec3f(7.0, -u.time * 47.0, 0.0)).r * 0.3;
          x = clamp(x * (0.15 + 2.2 * smoothstep(0.3, 0.72, lick)), 0.0, 1.0);
          col += tr * flameColor(x * 0.85) * (pow(x, 1.3) * 21.0 * pace);
          tr *= exp(-x * 7.0 * pace);
        }
      }
      // the gas of a short step counts for that much less
      a = 1.0 - pow(1.0 - a, pace / ds);
      tr *= 1.0 - a;
      t += pace;
    }
  }
  var alpha = 1.0 - tr;
  if (u.background < 0.5) {
    var bg = vec3f(0.0);
    if (floorT < 1e8) { bg = floorAt(ray.o + ray.d * floorT); }
    col += tr * bg;
    alpha = 1.0;
  } else if (u.background < 1.5) {
    alpha = 1.0;
  }
  textureStore(out, gid.xy, vec4f(col, alpha));
}
`;

/** The lamps' cones faintly seen in the air (Studio only). */
const BEAM = /* wgsl */ `${HEADER}
@group(0) @binding(13) var out: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let size = vec2f(textureDimensions(out));
  if (any(gid.xy >= textureDimensions(out))) { return; }
  let ray = rayAt(vec2f(gid.xy) + 0.5, size);
  let end = min(floorHit(ray), length(u.pos) + 1.4);
  let start = max(length(u.pos) - 1.4, 0.0);
  let ds = (end - start) / 24.0;
  let seed = gid.x * 1973u + gid.y * 9277u;
  let jit = f32(((seed * (seed * seed * 15731u + 789221u) + 1376312589u) >> 8u) & 1023u) / 1024.0;
  var sum = vec3f(0.0);
  for (var i = 0; i < 24; i++) {
    if (ds <= 0.0) { break; }
    let p = ray.o + ray.d * (start + (f32(i) + jit) * ds);
    let inbox = all(tc(p) >= vec3f(0.0)) && all(tc(p) <= vec3f(1.0));
    var got = vec3f(0.0);
    for (var k = 0u; k < min(u32(lights[0].x), 4u); k++) {
      if (lampAt(k).kind != 4u) { got += lampBare(k, p); }
    }
    if (inbox) {
      // the light's own volume knows the smoke's shadow
      var bare = vec3f(0.0);
      for (var k = 0u; k < min(u32(lights[0].x), 4u); k++) { bare += lampBare(k, p); }
      let lit = lightAt(p);
      got *= clamp(max(lit.r, max(lit.g, lit.b)) / max(max(bare.r, max(bare.g, bare.b)), 1e-4), 0.0, 1.0);
    }
    // most of the dust is near the stage
    sum += got * ds * exp(-2.0 * dot(p, p));
  }
  textureStore(out, gid.xy, vec4f(sum * (0.18 * u.beam), 1.0));
}
`;

export interface GasSums {
  march: GPUTexture;
  beam: GPUTexture | null;
}

/** Draw into scratch textures of `width` x `height` (give them back with `releaseScratchTexture`). */
export function drawGas(gpu: NodeGpu, t: GasTextures, lit: GasLit, body: GasBodyPictures, width: number, height: number, v: GasView): GasSums {
  const device = gpu.device;
  const usage = GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING;
  const march = gpu.scratchTexture({ width, height, format: 'rgba16float', usage, label: 'depth gas march' });
  const beam = v.background === 'studio' && v.beam > 0 ? gpu.scratchTexture({ width: Math.max(8, width >> 1), height: Math.max(8, height >> 1), format: 'rgba16float', usage, label: 'depth gas beam' }) : null;
  const lamps = lampData(v.lamps);
  const raw = new ArrayBuffer(320);
  const f = new Float32Array(raw);
  const u = new Uint32Array(raw);
  const [nx, ny, nz] = t.box.n;
  f.set([...t.box.lo, t.box.size[1] / ny], 0);
  u.set([nx, ny, nz, v.steps], 4);
  f.set([...v.pos, v.ortho ? 1 : 0, ...v.right, v.fovTan, ...v.up, v.orthoHalf, ...v.fwd, v.aspect], 8);
  f.set(lamps.uniform, 24);
  f.set([v.shift[0], v.shift[1], v.ambient, v.shadows, v.smoke[0], v.smoke[1], v.smoke[2], v.amount, v.keepShape, v.fromPic ? 1 : 0, v.background === 'studio' ? 0 : v.background === 'black' ? 1 : 2, v.beam], 44);
  v.flame.forEach((c, i) => f.set([c[0], c[1], c[2], 1], 56 + i * 4));
  f.set([v.fire, v.time, v.seed % 97, 0], 72);
  const ubo = gpu.scratch(raw.byteLength, GPUBufferUsage.UNIFORM, 'depth gas draw');
  device.queue.writeBuffer(ubo, 0, raw);
  const lampBuf = lampBuffer(gpu, lamps.buffer);
  const smp = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const rep = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat' });
  const view = (x: GPUTexture) => gpu.view(x);
  const enc = device.createCommandEncoder({ label: 'depth gas draw' });
  const pass = enc.beginComputePass({ label: 'depth gas draw' });
  const shared: GPUBindGroupEntry[] = [
    { binding: 0, resource: { buffer: ubo, size: raw.byteLength } },
    { binding: 1, resource: smp },
    { binding: 3, resource: { buffer: lampBuf } },
    { binding: 4, resource: view(lit.light) },
    { binding: 5, resource: view(t.gas) },
  ];
  // an automatic layout only has what the shader reads: the beam never looks at the gas itself
  const go = (label: string, code: string, more: GPUBindGroupEntry[], into: GPUTexture, common = shared) => {
    const pipe = gpu.computePipeline(label, code);
    pass.setPipeline(pipe);
    pass.setBindGroup(0, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [...common, ...more] }));
    pass.dispatchWorkgroups(Math.ceil(into.width / 8), Math.ceil(into.height / 8));
  };
  // with no fire the glow is never read; the soft volume stands in
  go(
    'depth-gas-march',
    MARCH,
    [
      { binding: 2, resource: rep },
      { binding: 6, resource: view(t.noise) },
      { binding: 7, resource: view(lit.soft) },
      { binding: 8, resource: view(lit.glow ?? lit.soft) },
      { binding: 9, resource: view(body.body) },
      { binding: 10, resource: view(body.normal) },
      { binding: 11, resource: view(body.ignite) },
      { binding: 12, resource: view(body.picture ?? body.body) },
      { binding: 13, resource: view(march) },
    ],
    march,
  );
  if (beam) go('depth-gas-beam', BEAM, [{ binding: 13, resource: view(beam) }], beam, shared.filter((e) => e.binding !== 5));
  pass.end();
  device.queue.submit([enc.finish()]);
  gpu.releaseScratch(ubo);
  gpu.releaseScratch(lampBuf);
  return { march, beam };
}

/** The full-screen step: smooth the half-size march a little, add the beam, a soft shoulder that keeps the hue. */
export const resolveWgsl = (beam: boolean, seeThrough: boolean): string => /* wgsl */ `
${SMOKE_LIGHT_WGSL}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let t = 1.0 / vec2f(textureDimensions(march));
  let c = textureSampleLevel(march, smp, uv, 0.0);
  // the pixel and its neighbours, the ones like it counting more: the dither goes, edges stay
  var sum = c;
  var w = 1.0;
  for (var i = 0; i < 4; i++) {
    let v = textureSampleLevel(march, smp, uv + vec2f(f32(i & 1) - 0.5, f32(i >> 1) - 0.5) * t * 1.8, 0.0);
    let d = v.rgb - c.rgb;
    let k = 0.7 * exp(-dot(d, d) * 18.0);
    sum += v * k;
    w += k;
  }
  let s = sum / w;
  var rgb = s.rgb;
  ${
    beam
      ? `let bt = 1.0 / vec2f(textureDimensions(beam));
  var air = vec3f(0.0);
  for (var i = 0; i < 4; i++) { air += textureSampleLevel(beam, smp, uv + vec2f(f32(i & 1) - 0.5, f32(i >> 1) - 0.5) * bt * 1.5, 0.0).rgb; }
  rgb += air * 0.25;`
      : ''
  }
  let top = max(rgb.r, max(rgb.g, rgb.b));
  if (top > 0.72) {
    let to = 0.72 + 0.28 * (1.0 - exp(-(top - 0.72) * 2.2));
    rgb = mix(rgb * (to / top), vec3f(to), 0.2 * (1.0 - exp(-max(top - 1.0, 0.0) * 0.4)));
  }
  ${seeThrough ? 'let a = clamp(s.a, 0.0, 1.0); return vec4f(min(rgb, vec3f(a)), a);' : 'return vec4f(rgb, 1.0);'}
}`;
