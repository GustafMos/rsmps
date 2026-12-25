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
@group(0) @binding(14) var flowTex: texture_3d<f32>;
${SMOKE_LIGHT_WGSL}
${FLAME_WGSL}

fn noise(p: vec3f) -> vec4f { return textureSampleLevel(noiseTex, rep, p / 32.0, 0.0); }
/**
 * Cotton: round puffs with creases between them. xy = a small sideways shift, z = how much finer the creases are here (unused), w = how far this
 * spot bulges out (0 crease .. 1 top).
 */
fn billow(p: vec3f) -> vec4f {
  let drift = vec3f(0.0, -u.time * 0.28, u.time * 0.1) + u.seed * 0.37;
  let a = noise(p * 19.0 + drift);
  let b = noise(p * 43.0 + drift * 1.7 + 11.0);
  let off = (a.rgb - 0.5) * 0.007 + (b.rgb - 0.5) * 0.004;
  // (value noise keeps near its middle: stretched, and folded so the tops are round and the creases narrow)
  let big = clamp(abs(a.a - 0.5) * 3.2, 0.0, 1.0);
  let fine = clamp(abs(b.a - 0.5) * 3.2, 0.0, 1.0);
  return vec4f(off, sqrt(big) * 0.68 + sqrt(fine) * 0.32);
}
/** A point as the body is read for it: shifted by the billows, which stand out past the outline, less on the middle of the front. */
struct Warp { q: vec3f, out1: f32, w: f32, near: f32 }
fn warped(p: vec3f) -> Warp {
  let w = billow(p);
  let n = textureSampleLevel(normalTex, smp, uvOf(p, u.aspect), 0.0);
  let amp = 0.024 * (1.7 - u.keep) * (0.5 + 0.5 * n.a);
  let out1 = (w.w - 0.45) * amp;
  let way = n.xy / max(length(n.xy), 0.3);
  return Warp(p + w.xyz - vec3f(way * (out1 * n.a), 0.0), out1, w.w, n.a);
}
/** Over 0 inside the body. */
fn bodyAt(p: vec3f) -> f32 {
  let k = warped(p);
  let q = k.q;
  let uv = uvOf(q, u.aspect);
  let b = textureSampleLevel(bodyTex, smp, uv, 0.0);
  // the outline counts from further out than the gas's own, so it can fade out softly
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.3) { return -1.0; }
  return min(min(q.z - b.r + k.out1, b.g - q.z + k.out1), (b.b - 0.2) * 0.12);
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
/** Smoke gathered at the foot of the body, where it meets the floor: how thick at p. */
fn footAt(p: vec3f) -> f32 {
  let low = (p.y - FLOOR) / 0.11;
  if (low >= 1.0) { return 0.0; }
  // the body's outline a little over the floor, spread wider the lower it gets
  let q = vec3f(p.x, FLOOR + 0.1, p.z);
  let uv = uvOf(q, u.aspect);
  let wide = 0.04 * (1.0 - low) / u.aspect;
  let mid = textureSampleLevel(bodyTex, smp, uv, 0.0);
  let l = textureSampleLevel(bodyTex, smp, uv - vec2f(wide, 0.0), 0.0);
  let r = textureSampleLevel(bodyTex, smp, uv + vec2f(wide, 0.0), 0.0);
  var got = 0.0;
  for (var i = 0; i < 3; i++) {
    var b = mid;
    if (i == 1) { b = l; }
    if (i == 2) { b = r; }
    got += smoothstep(0.05, 0.8, b.b) * smoothstep(-0.13, -0.02, p.z - b.r) * smoothstep(-0.12, 0.02, b.g - p.z);
  }
  return got / 3.0 * (1.0 - low * low);
}
/** The colour of the body where the ray meets it, and how much of the ray it takes. */
fn surface(p: vec3f, rd: vec3f, L: vec3f, phase: f32) -> vec4f {
  let k0 = warped(p);
  let q = k0.q;
  let uv = uvOf(q, u.aspect);
  let b = textureSampleLevel(bodyTex, smp, uv, 0.0);
  let own = textureSampleLevel(normalTex, smp, uv, 0.0);
  let front = smoothstep(0.08, 0.025, abs(q.z - b.r + k0.out1)) * smoothstep(0.3, 0.9, b.b) * smoothstep(-0.2, 0.3, rd.z);
  var n = own.xyz;
  if (front < 0.99) {
    // round the sides and behind: outward, turning from facing the front to facing the back
    let way = own.xy / max(length(own.xy), 0.35);
    let side = vec3f(way * (0.3 + own.a), mix(-0.8, 0.8, smoothstep(b.r, max(b.g, b.r + 0.02), q.z)));
    n = normalize(mix(normalize(side), own.xyz, front));
  }
  // the puffs' own round sides
  let e2 = 0.008;
  let k = vec2f(1.0, -1.0);
  let h0 = billow(p + k.xyy * e2).w;
  let h1 = billow(p + k.yyx * e2).w;
  let h2 = billow(p + k.yxy * e2).w;
  let h3 = billow(p + k.xxx * e2).w;
  var tilt = (k.xyy * h0 + k.yyx * h1 + k.yxy * h2 + k.xxx * h3) * (0.024 * (1.7 - u.keep) * (0.5 + 0.5 * own.a) / (4.0 * e2));
  tilt -= n * dot(tilt, n);
  n = normalize(n - tilt / (1.0 + 0.5 * length(tilt)));
  let lit = lightAt(p + n * u.h * 4.0 + L * u.h * 4.0);
  let wrap = clamp((dot(n, L) + 0.45) / 1.45, 0.0, 1.0);
  let shape = mix(1.0, pow(wrap, 1.7) * 1.55 + 0.04, min(1.2 * u.keep, 1.0));
  let cav = clamp(b.a, -0.7, 0.12) * front;
  // soft creases between the puffs
  let cotton = mix(0.68, 1.1, smoothstep(0.05, 0.75, k0.w));
  var base = u.smoke;
  if (u.fromPic > 0.5) {
    let t = textureSampleLevel(picTex, smp, uvOf(p, u.aspect), 0.0);
    base = t.rgb / max(t.a, 0.004);
  }
  let sky = u.ambient * skyAt(p + n * 0.05) * (1.0 + 0.6 * n.y);
  var c = base * (lit * (shape * phase) + vec3f(sky)) * (1.0 + cav) * cotton;
  // light from behind wraps the outline in a bright edge
  let behind = smoothstep(0.2, 0.9, dot(rd, L));
  let rim = max(pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 2.0), own.a * own.a * 0.8) * behind;
  c += base * (lit * 0.6 + lampBare(0u, p) * 0.4) * rim * (1.3 + 0.5 * k0.w);
  if (u.fire > 0.0) {
    // lit orange mostly from below, where the flames are
    let ig = textureSampleLevel(igniteTex, smp, uv, 0.0).r;
    c += base * glowAt(p + n * 0.02 - vec3f(0.0, 0.05, 0.0)) * (2.2 * (1.0 + 0.6 * cav) * (0.4 + 0.6 * cotton));
    // where it burns: the same cotton turned to charcoal, its puffs lit from under by the flames, a few dim embers in the creases
    if (ig > 0.01) {
      let grey = dot(base * (lit * (shape * phase) + vec3f(sky)) * (1.0 + cav) * cotton, vec3f(0.3, 0.55, 0.15));
      let under = clamp(0.35 - 0.9 * n.y + 0.35 * dot(n, -rd), 0.0, 1.0);
      let fed = glowAt(p + n * 0.02 - vec3f(0.0, 0.05, 0.0));
      let f = noise(p * 38.0 + vec3f(0.0, -u.time * 0.9, 3.0));
      let ember = (1.0 - smoothstep(0.12, 0.42, k0.w)) * smoothstep(0.55, 0.75, f.b);
      // (charcoal: grey where the lamp has it, the undersides and sides of the puffs orange from the flames)
      let puffLit = smoothstep(0.2, 0.9, k0.w);
      let burnt = vec3f(grey * 0.15 + 0.055 * cotton * cotton * (0.6 + 0.6 * puffLit)) + fed * (under * under * (0.25 + 1.4 * puffLit * puffLit)) + flameColor(0.04) * ember * 0.35;
      c = mix(c, burnt, ig);
    }
  }
  // the outline is soft, like cotton: judged over a few points round the hit, and thinner still where the billows alone reach out
  let e3 = 0.0045;
  let round4 = textureSampleLevel(bodyTex, smp, uv + vec2f(e3 / u.aspect, e3), 0.0).b + textureSampleLevel(bodyTex, smp, uv - vec2f(e3 / u.aspect, e3), 0.0).b
    + textureSampleLevel(bodyTex, smp, uv + vec2f(e3 / u.aspect, -e3), 0.0).b + textureSampleLevel(bodyTex, smp, uv - vec2f(e3 / u.aspect, -e3), 0.0).b;
  let plain = textureSampleLevel(bodyTex, smp, uvOf(p, u.aspect), 0.0).b;
  // (where it meets the floor it gives way to the smoke gathered there)
  let foot = smoothstep(0.0, 0.085, p.y - FLOOR + (k0.w - 0.5) * 0.04);
  let cover = smoothstep(0.2, 0.92, mix(b.b, round4 * 0.25, 0.6)) * mix(0.15, 1.0, smoothstep(0.05, 0.55, plain)) * foot;
  var solid = clamp(u.amount * 1.1, 0.0, 1.0) * mix(0.55, 1.0, u.keep) * cover;
  // what burns is never more see-through than what does not: down to the floor too
  if (u.fire > 0.0) {
    let ig = textureSampleLevel(igniteTex, smp, uv, 0.0).r;
    solid = max(solid, ig * smoothstep(0.3, 0.8, b.b));
  }
  return vec4f(c, solid);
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
  var c = sum * 0.95 + vec3f(0.004);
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
  // the flames' own light, kept apart so it can be held under white
  var fl = vec3f(0.0);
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
      let low = p.y < FLOOR + 0.11;
      if (!low && textureSampleLevel(softTex, smp, tc(p), 0.0).r < 0.012) {
        // nothing round here: a longer stride, shorter near the body so its surface is not passed by
        t += select(ds * 4.0, pace, close);
        continue;
      }
      // the gas, looked up a little aside so its edges curl finer than the grid
      let na = noise(p * 22.0 + vec3f(0.0, -u.time * 0.9, u.seed * 0.11));
      let nb = noise(p * 57.0 + vec3f(3.0, -u.time * 2.3, 1.0));
      let wn = na.rgb - 0.5;
      let wf = nb.rgb - 0.5;
      let q = p + wn * 0.022 + wf * 0.01;
      let g = textureSampleLevel(S, smp, tc(q), 0.0);
      var dens = g.r;
      // round the surface and inside the body the grid gives way to the picture's own shape
      if (b.b > 0.02) {
        let near = smoothstep(-0.28, -0.12, p.z - b.r) * smoothstep(-0.06, 0.0, b.g - p.z) * smoothstep(0.35, 0.85, b.b);
        dens *= 1.0 - near * u.keep * 0.95;
      }
      // thin air stays clear, smoke gets a firm edge
      // (bitten into round lumps: most where it is thin)
      let lumps = clamp(abs(na.a - 0.5) * 2.4 + abs(nb.a - 0.5) * 1.2, 0.0, 1.0);
      dens = max(dens - (1.0 - lumps) * 0.22, 0.0);
      dens = smoothstep(0.07, 0.42, dens) * max(dens, 0.5);
      if (low) { dens = max(dens, footAt(q) * smoothstep(0.12, 0.75, lumps + 0.25) * 0.75); }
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
        if (u.fire > 0.0) {
          // (lit from under it, where the flames are)
          let gl = glowAt(p - vec3f(0.0, 0.07, 0.0));
          let soot = max(smoothstep(0.02, 0.3, g.g), smoothstep(0.01, 0.22, gl.r) * min(u.fire * 1.3, 1.0));
          light = light * (1.0 - 0.82 * soot) + u.smoke * gl * (gl * 2.4 + mix(1.2, 0.85, u.fire));
        }
        col += tr * (1.0 - pow(1.0 - a, pace / ds)) * light;
      }
      if (u.fire > 0.0 && g.g > 0.015) {
        // flames: thin bright sheets along a band of the gas's own heat, the lookup bent by noise that runs up with the flow
        let flow = textureSampleLevel(flowTex, smp, tc(p), 0.0).xyz;
        // higher up and cooler: torn further
        let loose = clamp((1.0 - smoothstep(0.15, 0.9, g.g)) * 0.6 + (p.y + 0.2) * 0.9, 0.0, 1.0);
        let base = (p - flow * 0.045) * vec3f(1.0, 0.4, 1.0);
        let w1 = noise(base * 14.0 + vec3f(0.0, -u.time * 5.4, u.seed * 0.13));
        let w2 = noise(base * 31.0 + w1.gbr * 1.6 + vec3f(7.0, -u.time * 11.5, 3.0));
        let w3 = noise(base * 67.0 + w2.brg * 1.6 + vec3f(1.0, -u.time * 25.0, 9.0));
        let off = ((w1.rgb - 0.5) * 1.5 + (w2.rgb - 0.5) * 0.8 + (w3.rgb - 0.5) * 0.35) * (0.028 + 0.07 * loose);
        let f = textureSampleLevel(S, smp, tc(p + off * vec3f(1.0, 0.7, 1.0)), 0.0);
        // eaten into: gaps, forks and pieces that break off
        let torn = (w1.a - 0.5) * 0.9 + (w2.a - 0.5) * 0.9 + (w3.a - 0.5) * 0.5;
        let heat = f.g * max(1.0 + torn * (1.2 + 1.4 * loose), 0.0);
        let root = smoothstep(0.04, 0.45, f.b);
        // bright where the torn heat crosses the band, faint inside it: thin sheets, their edges forking
        let band = smoothstep(0.18, 0.27, heat) * (1.0 - smoothstep(0.34, 0.7, heat));
        let e = band + 0.05 * smoothstep(0.5, 0.8, heat) + 0.22 * root * smoothstep(0.3, 0.55, heat) * smoothstep(-0.1, 0.25, torn);
        if (e > 0.002) {
          // pale yellow at the root, orange in the body, red at the thin tips
          let x = clamp(0.12 + 0.62 * smoothstep(0.18, 0.62, heat) + 0.3 * root - 0.14 * loose, 0.0, 0.84);
          fl += flameColor(x) * (tr * e * (0.5 + 2.2 * x * x) * 86.0 * pace);
          tr *= exp(-e * 2.2 * pace);
        }
      }
      // the gas of a short step counts for that much less
      a = 1.0 - pow(1.0 - a, pace / ds);
      tr *= 1.0 - a;
      t += pace;
    }
  }
  var alpha = 1.0 - tr;
  let hottest = max(fl.r, max(fl.g, fl.b));
  col += fl / (1.0 + 0.55 * hottest);
  alpha = max(alpha, min(hottest, 1.0));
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
  let ds = max(end - start, 0.0) / 24.0;
  let seed = gid.x * 1973u + gid.y * 9277u;
  let jit = f32(((seed * (seed * seed * 15731u + 789221u) + 1376312589u) >> 8u) & 1023u) / 1024.0;
  // (no leaving the loop early and no lamp read inside a branch: Mesa 25's software Vulkan crashes on a buffer read that a whole group of
  // pixels has left. A ray with nothing in front of the floor has ds = 0 and adds nothing.)
  let count = min(u32(lights[0].x), 4u);
  var sum = vec3f(0.0);
  for (var i = 0; i < 24; i++) {
    let p = ray.o + ray.d * (start + (f32(i) + jit) * ds);
    var got = vec3f(0.0);
    var bare = vec3f(0.0);
    for (var k = 0u; k < count; k++) {
      let one = lampBare(k, p);
      bare += one;
      got += select(one, vec3f(0.0), lampAt(k).kind == 4u);
    }
    // the light's own volume knows the smoke's shadow
    let lit = lightAt(p);
    if (all(tc(p) >= vec3f(0.0)) && all(tc(p) <= vec3f(1.0))) {
      got *= clamp(max(lit.r, max(lit.g, lit.b)) / max(max(bare.r, max(bare.g, bare.b)), 1e-4), 0.0, 1.0);
    }
    // most of the dust is near the stage; light coming toward the camera shows far more (the glow behind a back-lit figure)
    let toward = max(dot(ray.d, toLamp(0u, p).xyz), 0.0);
    sum += got * ds * exp(-1.6 * dot(p, p)) * (1.0 + 2.5 * pow(toward, 6.0));
  }
  textureStore(out, gid.xy, vec4f(sum * (0.2 * u.beam), 1.0));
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
      { binding: 14, resource: view(t.flow) },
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
