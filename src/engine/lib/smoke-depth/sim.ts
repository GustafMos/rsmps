/**
 * Smoke from a depth map: the particles of the Depth Smoke node, simulated and drawn on the GPU.
 *
 * A grid gas cannot hold a face, so the smoke is particles born ON the surface of the depth map, at picture resolution. Young particles sit on the
 * surface (they are the face and its expressions); old ones are carried off by rise, wind and a divergence-free curl field, fading and growing.
 *
 * SPACE: scene units are picture HEIGHTS. x right, y up, z AWAY from the camera; 0 is the middle of the isolated depth range. The depth map is seen
 * by a virtual camera EYE heights in front of z = 0, so a pixel unprojects along its own ray: Turn 0 shows exactly the picture's framing.
 *
 * SHAPE: the depth map only shows the front. With Back = Rounded a back is guessed: `shape` textures hold how thick the thing is at each point
 * (round across its width, closed at the silhouette) and a heavily blurred front, so the back is smooth and repeats no face. Births go to the
 * front surface, the back shell and, sparsely, between them.
 *
 * THE JOIN: side on, front and back meet at the outline. Near it (`ba` of the shape texture: the way out) every normal turns outward, so the light
 * runs round as on a ball, and most births meant for the back and the inside go into a side wall from the front's edge to the back's, so there
 * is no gap. How soft a particle is drawn is its own number (packed with the normal), not guessed from the normal.
 *
 * LIGHT: the particles are first splatted into an opacity map seen from the light (8 slices in two textures), so each one knows how much smoke
 * is between it and the light. They are then added up without sorting: colour weighted toward the near side, opacity from the total density
 * (`SMOKE_RESOLVE`).
 *
 * FILL is what sprite smoke costs, so it is bounded: a sprite ends where its falloff does, and the old wide wisps are thinned (fewer, each
 * denser), capped in size and summed into a quarter-size target that is added onto the half-size one before the resolve.
 *
 * PARTICLES: one slot per particle (32 bytes), updated in place by one compute dispatch per step. life <= 0 means empty. A slot's picture point is
 * fixed (a low-discrepancy sequence, so the whole surface is covered evenly), with other points tried when it is outside the range or the mask.
 *
 * BIRTHS ARE A SCHEDULE, NOT A COUNTER (as in lib/rain-depth/sim.ts): slot i is born on fixed steps, k times per cycle of M steps, so the state at
 * any step depends only on the last `warm` steps. Scrubbing rebuilds what playing made (with a still depth map); with Loop on M is the loop.
 */
import { settleGpu } from '../../gpu/gpu';
import { LAMP_WGSL, LIGHT_FLOATS, packLamps, type LightSpec } from '../lights';
import { SMOKE_LIGHT_WGSL } from '../smoke-light';
import type { NodeGpu } from '../../types';
import { displayHue, lampPoint, strongestLamp, type LampSpace } from './lamps';

export const PARTICLE_BYTES = 32;
export const SMOKE_DETAIL = { phone: 100_000, normal: 400_000, high: 1_000_000 } as const;
/** Distance of the camera that saw the depth map, in picture heights. */
export const EYE = 2;
/** The longest life of a particle, times the Life setting. */
const LONGEST = 1.7;
const MAX_WARM = 4000;
const FREE_CYCLE = 65536;
const SLICES = 16;
const STRIDE = 256;
const STEP_BYTES = 80;
const MAX_RUNS = 4;
/** Radians a second the curl field drifts. */
const CHURN = 0.7;
/** The most "Detail" moves the surface, as a share of the depth range that smokes. */
export const DETAIL_MOST = 0.14;
/** Fine relief smaller than about this (depth units) is not boosted: one and a half 8-bit levels. */
export const DETAIL_CORE = 1.5 / 255;

export interface SmokeSim {
  count: number;
  near: number;
  far: number;
  relief: number;
  thickness: number;
  rise: number;
  swirl: number;
  life: number;
  wind: number;
  /** Degrees: 0 right, 90 away from the camera. */
  windDir: number;
  seed: number;
  /** A guessed, closed back (needs the shape texture). */
  rounded: boolean;
  /** "Detail": how much the fine relief (the detail texture) is added again. 0 = the depth as it is. */
  boost: number;
}

export interface SmokeClock {
  frame: number;
  fps: number;
  /** Time scale, 0.05..1. */
  speed: number;
  /** Frames of the loop; 0 = no loop. */
  loopFrames: number;
}

export interface SmokePlan {
  sub: number;
  dt: number;
  M: number;
  warm: number;
  step: number;
}

export function smokePlan(s: Pick<SmokeSim, 'life'>, c: SmokeClock): SmokePlan {
  const speed = Math.min(1, Math.max(0.05, c.speed));
  const sub = Math.max(1, Math.ceil((speed * 30) / c.fps - 1e-6));
  const dt = speed / (c.fps * sub);
  const M = c.loopFrames > 0 ? Math.max(1, Math.round(c.loopFrames)) * sub : FREE_CYCLE;
  const k = Math.max(1, Math.round(M / Math.max(1, (s.life * LONGEST) / dt)));
  const warm = Math.min(MAX_WARM, Math.ceil(M / k) + 1);
  const frame = c.loopFrames > 0 ? ((c.frame % c.loopFrames) + c.loopFrames) % c.loopFrames : c.frame;
  return { sub, dt, M, warm, step: Math.round(frame * sub) };
}

const COMMON = /* wgsl */ `
struct Part { pos: vec4f, life: f32, nrm: u32, col: u32, cav: f32 }  // pos = x, y, z, age
fn hashU(v: u32) -> u32 {
  var s = v * 747796405u + 2891336453u;
  s = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (s >> 22u) ^ s;
}
fn rnd(a: u32, b: u32) -> f32 { return f32(hashU(a ^ hashU(b)) >> 8u) / 16777216.0; }
`;

const STEP = /* wgsl */ `${COMMON}
const STRANDS = 1800u;
struct U {
  t: u32, n: u32, m: u32, seed: u32,
  dt: f32, windX: f32, windZ: f32, rise: f32,
  swirl: f32, life: f32, thick: f32, relief: f32,
  near: f32, far: f32, eye: f32, aspect: f32,
  phase: f32, fromPic: f32, rounded: f32, boost: f32,
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read_write> parts: array<Part>;
@group(0) @binding(2) var depthTex: texture_2d<f32>;   // r = depth, g = smoothed depth, b = mask, a = depth of the neighbourhood
@group(0) @binding(3) var picTex: texture_2d<f32>;
@group(0) @binding(4) var shapeTex: texture_2d<f32>;   // r = half thickness (picture heights), g = the front, heavily smoothed, ba = way out at the outline
                                                      // (the corner texel's b is instead the most that half thickness may be)
@group(0) @binding(5) var shapeSmp: sampler;
@group(0) @binding(6) var detailTex: texture_2d<f32>;  // r = fine relief: depth minus its surroundings (nose +, eye sockets -), 0 at the outline

/**
 * What "Detail" adds to the depth at a picture point, in depth units: a soft limit, so nothing spikes. Which points smoke does not change.
 * Relief of less than about one 8-bit level is cored away first (d³ / (d² + k²), a soft knee): it is the steps of an 8-bit depth picture or
 * video, which boosted show as rings on anything round. The steps are the same size whatever Nearest and Farthest are, so the knee is too.
 */
fn lift(uv: vec2f) -> f32 {
  if (u.boost <= 0.0) { return 0.0; }
  let most = ${DETAIL_MOST.toFixed(2)} * max(u.near - u.far, 0.01);
  let d = textureSampleLevel(detailTex, shapeSmp, uv, 0.0).r;
  let k = ${DETAIL_CORE.toFixed(6)};
  return most * tanh(u.boost * d * d * d / (d * d + k * k) / most);
}
/** The smoothed depth with "Detail" in it: what particles are born on and lit by. */
fn surf(uv: vec2f) -> f32 { return at(uv).g + lift(uv); }

/** Depth of the guessed back at a picture point, in scene units (without the floor that keeps it behind the front). */
fn backZ(uv: vec2f, most: f32) -> vec2f {
  let sh = textureSampleLevel(shapeTex, shapeSmp, uv, 0.0);
  // wide hips and shoulders are not as deep as they are wide: a soft limit, so no crease where it sets in
  let k = 0.3 * most;
  let near = max(k - abs(sh.r - most), 0.0) / max(k, 1e-5);
  let deep = min((min(sh.r, most) - near * near * k * 0.25) * u.thick * 4.2, 0.5);
  return vec2f(((u.near + u.far) * 0.5 - sh.g) * u.relief + deep, deep);
}

fn at(uv: vec2f) -> vec4f {
  let d = vec2i(textureDimensions(depthTex));
  return textureLoad(depthTex, clamp(vec2i(floor(uv * vec2f(d))), vec2i(0), d - 1), 0);
}
/** Slope of the smoothed depth along one axis; a jump (another thing) on one side is left out. */
fn slope(c: f32, lo: f32, hi: f32, step: f32) -> f32 {
  let a = c - lo;
  let b = hi - c;
  if (abs(a) > 0.09) { return select(b / step, 0.0, abs(b) > 0.09); }
  if (abs(b) > 0.09) { return a / step; }
  return (a + b) / (2.0 * step);
}

/** A divergence-free swirl (ABC flow), two sizes; q turns with the loop. */
fn curl(p: vec3f, ph: f32) -> vec3f {
  let o = vec3f(cos(ph), sin(ph), cos(ph + 2.1));
  let a = p * 11.0 + o * 1.6 + vec3f(1.3, 4.1, 2.7);
  let b = vec3f(p.y, p.z, p.x) * 27.0 - o.yzx * 2.3 + vec3f(5.2, 0.4, 3.3);
  let c = vec3f(p.z, p.x, p.y) * 5.0 + o.zxy + vec3f(2.2, 0.9, 5.1);
  return (sin(a.zxy) + cos(a.yzx)) * 0.55 + (sin(b.zxy) + cos(b.yzx)) * 0.2 + (sin(c.zxy) + cos(c.yzx)) * 0.5;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) nw: vec3u) {
  let i = id.x + id.y * nw.x * 64u;
  if (i >= u.n) { return; }
  var d = parts[i];
  // most particles are short lived (the skin), the others live to drift away
  let pick = rnd(i, u.seed + 11u);
  let r1 = rnd(i, u.seed + 12u);
  let want = u.life * select(0.5 + 1.2 * r1 * r1, 0.1 + 0.3 * r1, pick < 0.55);
  let k = max(1u, u32(round(f32(u.m) * u.dt / max(u.dt, want))));
  let off = hashU(i ^ hashU(u.seed + 5u)) % u.m;
  let ph = (u.t + u.m - off) % u.m;
  if ((ph * k) % u.m < k) {
    let r = hashU(i * 31u + u.t * 7919u + u.seed);
    d.life = 0.0;
    let jit = (vec2f(rnd(r, 1u), rnd(r, 2u)) - 0.5) * (1.5 / sqrt(f32(u.n)));
    // wisps: many of the long lived ones leave from a few shared points, so they trail behind each other as threads
    let strand = pick > 0.75;
    let who = select(i, i % STRANDS, strand);
    for (var c = 0u; c < 8u; c++) {
      // first choice: the R2 sequence in whole numbers (even cover, exact for a million slots). Refused points go somewhere random,
      // never to a shifted place in the sequence: that would print a shifted copy of the outline into the smoke.
      let q = who + u.seed * 977u;
      var spot = vec2f(f32((q * 3242174889u) >> 8u), f32((q * 2447445415u) >> 8u)) / 16777216.0;
      if (c > 0u) { spot = vec2f(rnd(who, u.seed + 31u + c * 2u), rnd(who, u.seed + 32u + c * 2u)); }
      let uv = fract(spot + jit * select(1.0, 0.15, strand));
      let s = at(uv);
      let near = s.g;
      // outside the range, masked away, or a half-way value on the edge of a thing
      if (near < u.far || near > u.near || s.b < 0.5 || abs(s.r - s.g) > 0.06) { continue; }
      let e = max(vec2f(1.0) / vec2f(textureDimensions(depthTex)), vec2f(0.004 / u.aspect, 0.004));
      let front = near + lift(uv);
      let dx = slope(front, surf(uv - vec2f(e.x, 0.0)), surf(uv + vec2f(e.x, 0.0)), e.x) / u.aspect;
      let dy = -slope(front, surf(uv - vec2f(0.0, e.y)), surf(uv + vec2f(0.0, e.y)), e.y);
      // the shading relief is a little deeper than the true one, so small features (a nose, lips) read
      let nrm = normalize(vec3f(-dx * u.relief * 1.7, -dy * u.relief * 1.7, -1.0));
      let mid = (u.near + u.far) * 0.5;
      var z = (mid - front) * u.relief;
      var face = nrm;
      var cav = clamp((front - s.a) * 9.0, -0.6, 0.5);
      // how much wider than the face's puffs: what is behind is made of fewer, wider soft ones (small ones would speckle)
      var soft = 0.0;
      if (u.rounded > 0.5) {
        // 60% on the front, 25% on the back, 15% between; near the outline most of the last two close the side
        let part = rnd(i, u.seed + 13u);
        let ba = textureSampleLevel(shapeTex, shapeSmp, uv, 0.0).ba;
        let edge = min(length(ba), 1.0);
        let out3 = vec3f(ba.x, -ba.y, 0.0) / max(length(ba), 1e-4);
        // toward the outline every side turns outward, so front, side and back are lit as one round surface
        if (part < 0.6) {
          face = normalize(mix(nrm, out3, smoothstep(0.45, 1.0, edge)));
          cav *= 1.0 - smoothstep(0.45, 1.0, edge);
        } else {
          let most = textureLoad(shapeTex, vec2i(0), 0).b;
          let b = backZ(uv, most);
          let back = max(b.x, z + b.y * 0.45);
          if (rnd(r, 5u) < smoothstep(0.35, 0.75, edge)) {
            // the side wall: the whole way from the front's edge to the back's, turning as it goes
            let t = rnd(r, 4u);
            z = mix(z, back, t) + (rnd(r, 6u) - 0.5) * 0.02;
            face = normalize(out3 + vec3f(0.0, 0.0, 1.2 * t - 0.6));
            soft = 0.55;
          } else if (part < 0.85) {
            let e2 = vec2f(0.02 / u.aspect, 0.02);
            let bx = (backZ(uv + vec2f(e2.x, 0.0), most).x - backZ(uv - vec2f(e2.x, 0.0), most).x) / (2.0 * e2.x * u.aspect);
            let by = -(backZ(uv + vec2f(0.0, e2.y), most).x - backZ(uv - vec2f(0.0, e2.y), most).x) / (2.0 * e2.y);
            // a soft shell, a little deep inward
            let inward = rnd(r, 4u);
            z = back - inward * inward * b.y * 0.3;
            soft = 0.34;
            face = normalize(mix(normalize(vec3f(-bx, -by, 1.0)), out3, smoothstep(0.1, 1.0, edge)));
          } else {
            z = mix(z, back, 0.2 + 0.8 * rnd(r, 4u));
            face = out3 * smoothstep(0.1, 0.75, edge);   // inside: a side of its own only near the outline
            soft = 0.8;
          }
          cav = 0.0;
        }
      } else if (rnd(r, 3u) < u.thick * 0.6) {
        // open: a share of births a little behind the surface, so a side view is not paper thin
        z += rnd(r, 4u) * u.thick * 0.22;
      }
      let flat2 = vec2f((uv.x - 0.5) * u.aspect, 0.5 - uv.y) * ((u.eye + z) / u.eye);
      var col = vec4f(1.0);
      if (u.fromPic > 0.5) {
        let dims = vec2i(textureDimensions(picTex));
        let t = textureLoad(picTex, clamp(vec2i(floor(uv * vec2f(dims))), vec2i(0), dims - 1), 0);
        col = vec4f(t.rgb / max(t.a, 0.004), 1.0);
      }
      d.pos = vec4f(flat2, z, 0.0);
      d.life = f32(u.m) * u.dt / f32(k);
      d.nrm = pack4x8snorm(vec4f(face, soft * 0.5 + select(0.0, 0.5, strand)));   // w: how soft, and over 0.45 a thread
      d.col = pack4x8unorm(col);
      d.cav = cav;
      break;
    }
  }
  if (d.life <= 0.0) { parts[i] = d; return; }
  let age = d.pos.w + u.dt;
  if (age >= d.life) {
    d.life = 0.0;
  } else {
    var p = d.pos.xyz;
    let lift = smoothstep(0.0, 0.7, age);
    var v = vec3f(u.windX, 0.0, u.windZ) * 0.45 * smoothstep(0.0, 0.3, age);
    v.y += u.rise * 0.15 * lift;
    // young smoke hardly swirls toward or away from the camera: that would smear the relief into double outlines seen from the side
    // (in the first moments it would move a point by under a pixel: not worked out)
    if (age > 0.08) { v += curl(p, u.phase) * vec3f(1.0, 1.0, 0.2 + 0.8 * smoothstep(0.3, 1.1, age)) * u.swirl * (0.014 + 0.16 * smoothstep(0.05, 0.9, age)); }
    p += v * u.dt;
    d.pos = vec4f(p, age);
  }
  parts[i] = d;
}
`;

/** What both the light map and the picture know about a particle: how big it is and how much smoke it is. */
const LOOK = /* wgsl */ `
const THREAD = 0.45;   // packed normal's w over this: a thread
/** young: small and dense; old: large and thin */
fn growth(age: f32, s: f32) -> f32 { return 1.0 + 4.0 * smoothstep(0.15, 1.6, age) + 1.0 * s * smoothstep(0.3, 1.0, age); }
fn fade(age: f32, s: f32, strand: bool) -> f32 {
  var a = smoothstep(0.0, 0.05, age + 0.02) * pow(1.0 - s, 0.8);
  // the threads show once they have left the surface
  if (strand) { a *= mix(0.04, 1.6, smoothstep(0.1, 0.55, age)); }
  return a;
}
`;

/** The opacity map: particle density seen from the light, split into 8 slices along the light. */
const SHADE = /* wgsl */ `${COMMON}${LOOK}
struct S {
  center: vec3f, mass: f32,      // mass = optical depth x area of one particle, in scene units
  right: vec3f, halfX: f32,
  up: vec3f, halfY: f32,
  fwd: vec3f, halfZ: f32,        // fwd = the way the light travels
  radius: f32, stride: u32, size: f32, pad0: f32,
}
@group(0) @binding(0) var<uniform> u: S;
@group(0) @binding(1) var<storage, read> parts: array<Part>;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) local: vec2f,
  @location(1) @interpolate(flat) w0: vec4f,
  @location(2) @interpolate(flat) w1: vec4f,
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> Out {
  var o: Out;
  o.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  let d = parts[ii * u.stride];
  if (d.life <= 0.0) { return o; }
  let age = d.pos.w;
  let s = clamp(age / d.life, 0.0, 1.0);
  // nearly gone: casts no shadow worth drawing
  let thick = fade(age, s, unpack4x8snorm(d.nrm).w > THREAD);
  if (thick < 0.05) { return o; }
  // the large ones cover most texels: every second one, twice as dense
  var twice = 1.0;
  if (growth(age, s) > 2.0) {
    if ((ii & 1u) != 0u) { return o; }
    twice = 2.0;
  }
  let rel = d.pos.xyz - u.center;
  let x = dot(rel, u.right);
  let y = dot(rel, u.up);
  let slice = clamp(dot(rel, u.fwd) / u.halfZ * 0.5 + 0.5, 0.0, 1.0) * 7.0;
  // never smaller than a texel and a half, or the map sparkles
  let texel = vec2f(2.0 * u.halfX, 2.0 * u.halfY) / u.size;
  let rad = max(vec2f(u.radius * growth(age, s)) / texel, vec2f(1.6));
  let mass = u.mass * f32(u.stride) * twice * thick;
  // the integral of exp(-3 l^2) over the quad is about rad.x * rad.y * pi / 3 texels
  let v = mass / (texel.x * texel.y * rad.x * rad.y * 1.0);
  let near0 = max(vec4f(0.0), 1.0 - abs(vec4f(slice) - vec4f(0.0, 1.0, 2.0, 3.0)));
  let near1 = max(vec4f(0.0), 1.0 - abs(vec4f(slice) - vec4f(4.0, 5.0, 6.0, 7.0)));
  o.w0 = near0 * v;
  o.w1 = near1 * v;
  let corner = vec2f(f32(vi & 1u), f32(vi >> 1u)) * 2.0 - 1.0;
  o.clip = vec4f(x / u.halfX + corner.x * rad.x * 2.0 / u.size, y / u.halfY + corner.y * rad.y * 2.0 / u.size, 0.0, 1.0);
  o.local = corner;
  return o;
}

struct Slices { @location(0) a: vec4f, @location(1) b: vec4f }
@fragment
fn fs(in: Out) -> Slices {
  let g = max(0.0, exp(-3.0 * dot(in.local, in.local)) - 0.0498);
  return Slices(in.w0 * g, in.w1 * g);
}
`;

/**
 * The light of Light nodes on a particle (in place of the node's own one light). The opacity map is built for ONE lamp, the strongest at the
 * smoke's middle (`u.shadowLamp`): that one is shadowed by the smoke, the others are not.
 */
const LAMPS = /* wgsl */ `
@group(0) @binding(5) var<storage, read> lights: array<vec4f>;
${LAMP_WGSL}
/** The same as \`lampPoint\` in lamps.ts. */
fn lampPoint(p: vec3f) -> vec3f {
  if (u.lampScale > 0.0) { return p * u.lampScale; }
  let z = p.z * u.lampHeight + u.lampZ;
  let k = ${EYE.toFixed(1)} / max(${EYE.toFixed(1)} + p.z, 0.2) * u.lampHeight * max(u.lampDist + z, 0.05) / u.lampDist;
  return vec3f(p.xy * k, z);
}
/** \`tau\` = smoke between the point and the shadowed lamp, \`n\` = the surface's own side (zero inside the smoke). */
fn fromLamps(p: vec3f, n: vec3f, cav: f32, old: f32, tau: f32, toEye: vec3f) -> vec3f {
  let wp = lampPoint(p);
  var sum = vec3f(0.0);
  for (var i = 0u; i < u32(lights[0].x); i++) {
    let l = lampAt(i);
    let got = lampIn(l, wp);
    // a lamp inside the smoke must not burn it out
    let at = min(got.at, 2.5 / max(max(l.col.r, max(l.col.g, l.col.b)), 1e-6));
    if (at <= 1e-5) { continue; }
    var surface = 0.45;
    if (dot(n, n) > 0.25) {
      let wrap = clamp((dot(normalize(n), got.L) + got.wrap + 0.25) / (1.25 + got.wrap), 0.0, 1.0);
      surface = mix(0.3, wrap * wrap * 1.55, 0.82);
    }
    let t = select(0.0, tau, i == u.shadowLamp);
    let direct = exp(-t) * through(dot(-got.L, toEye));
    sum += l.col * (at * (min(direct * mix(surface * (1.0 + cav), 0.5, old), 1.7) + 0.1 * exp(-0.2 * t)));
  }
  return sum;
}
`;

const drawCode = (lamps: boolean) => /* wgsl */ `${COMMON}${LOOK}${SMOKE_LIGHT_WGSL}
struct V {
  size: vec2f, alpha: f32, ortho: f32,
  camPos: vec3f, fovTan: f32,
  camRight: vec3f, orthoHalf: f32,
  camUp: vec3f, unit: f32,
  camFwd: vec3f, ambient: f32,
  shift: vec2f, radius: f32, fromPic: f32,
  light: vec3f, sigma: f32,
  lightColor: vec3f, glow: f32,
  smoke: vec3f, midZ: f32,
  center: vec3f, halfX: f32,
  lRight: vec3f, halfY: f32,
  lUp: vec3f, halfZ: f32,
  lampHeight: f32, lampZ: f32, lampDist: f32, lampScale: f32,
  shadowLamp: u32, pad3: u32, pad4: u32, pad5: u32,
  bigAt: f32, cap: f32, part: u32, pad6: u32,
}
@group(0) @binding(0) var<uniform> u: V;
@group(0) @binding(1) var<storage, read> parts: array<Part>;
@group(0) @binding(2) var shadeA: texture_2d<f32>;
@group(0) @binding(3) var shadeB: texture_2d<f32>;
@group(0) @binding(4) var smp: sampler;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) local: vec2f,
  @location(1) @interpolate(flat) color: vec4f,   // radiance, density at the middle
  @location(2) @interpolate(flat) weight: f32,    // the near side counts for more in the colour
}

/** Optical depth of the smoke between this point and the light. */
fn toLight(p: vec3f) -> f32 {
  let rel = p - u.center;
  let uv = vec2f(dot(rel, u.lRight) / u.halfX, -dot(rel, u.lUp) / u.halfY) * 0.5 + 0.5;
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return 0.0; }
  let slice = clamp(dot(rel, -u.light) / u.halfZ * 0.5 + 0.5, 0.0, 1.0) * 7.0 - 0.45;
  let a = textureSampleLevel(shadeA, smp, uv, 0.0);
  let b = textureSampleLevel(shadeB, smp, uv, 0.0);
  // the slices in front count whole, the point's own slice in part
  return dot(a, clamp(vec4f(slice) - vec4f(0.0, 1.0, 2.0, 3.0), vec4f(0.0), vec4f(1.0))) + dot(b, clamp(vec4f(slice) - vec4f(4.0, 5.0, 6.0, 7.0), vec4f(0.0), vec4f(1.0)));
}

/** The shared phase rule, with "Glow through" scaling only what it adds over evenly lit smoke (u.glow = setting / its default). */
fn through(c: f32) -> f32 { return 1.0 + u.glow * (smokePhase(c) - 1.0); }
${lamps ? LAMPS : ''}
@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> Out {
  var o: Out;
  o.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  let d = parts[ii];
  if (d.life <= 0.0) { return o; }
  let age = d.pos.w;
  let s = clamp(age / d.life, 0.0, 1.0);
  let world = d.pos.xyz * u.unit + vec3f(0.0, 0.0, u.midZ);
  let rel = world - u.camPos;
  let vz = dot(rel, u.camFwd);
  let short = min(u.size.x, u.size.y);
  var k = u.orthoHalf;
  var toEye = -u.camFwd;
  if (u.ortho < 0.5) {
    if (vz < 0.05 * u.unit) { return o; }
    k = vz * u.fovTan;
    toEye = normalize(-rel);
  }
  let uf = vec2f(dot(rel, u.camRight), dot(rel, u.camUp)) / k + u.shift * 2.0;
  let center = u.size * 0.5 + vec2f(uf.x, -uf.y) * short * 0.5;
  let grow = growth(age, s);
  let packed = unpack4x8snorm(d.nrm);
  let n = packed.xyz;
  // the face is made of small puffs; what is inside and behind of wide soft ones (fewer of them there, so small ones would speckle)
  let sided = smoothstep(0.1, 0.9, length(n));
  let strand = packed.w > THREAD;
  let wide = 1.0 + 3.0 * (packed.w - select(0.0, 0.5, strand));
  let want = u.radius * u.unit * grow * short * 0.5 / k;
  let rad = max(want, 0.8);
  // half the side of the sprite, in pixels of the half-size target
  let full = rad * wide * ${REACH.toFixed(2)};
  let size = min(full, u.cap);
  // large sprites go to the quarter-size target, small ones to the half-size one: the other pass leaves them out
  if ((size >= u.bigAt) != (u.part == 1u)) { return o; }
  // large sprites lie many deep: draw a share of them, each that much denser (the share fades at its edge, so none pops)
  let q = clamp(grow * wide / ${THIN_FROM.toFixed(2)}, 1.0, ${THIN_MOST.toFixed(1)});
  var kept = 1.0;
  if (q > 1.0) { kept = clamp((1.0 / q - rnd(ii, 977u)) * 10.0 + 0.5, 0.0, 1.0); }
  let shrink = want / rad;
  // a capped sprite keeps its amount of smoke
  let squeezed = full / size;
  let a = u.alpha * shrink * shrink * squeezed * squeezed / pow(grow, 1.5) * fade(age, s, strand) / (wide * wide) * q * kept;
  if (a < ${FAINTEST}) { return o; }
  var surface = 0.45;
  if (sided > 0.0) {
    let wrap = clamp((dot(normalize(n), u.light) + 0.25) / 1.25, 0.0, 1.0);
    surface = mix(0.45, mix(0.3, wrap * wrap * 1.55, 0.82), sided);
  }
  let old = smoothstep(0.2, 1.2, age);
  let tau = toLight(d.pos.xyz) * u.sigma;
${lamps ? '' : `  // the light that comes straight through, and a little that finds its way round
  let direct = exp(-tau) * through(dot(-u.light, toEye));
  let round = 0.1 * exp(-0.2 * tau);
`}  // ambient comes mostly from above, so eye sockets, nose and lips still read with the light behind
  var sky = 1.0;
  if (sided > 0.0) { sky = 1.0 + 0.9 * clamp(normalize(n).y, -0.7, 0.7) * sided; }
  let amb = u.ambient * mix((1.0 + 1.8 * d.cav) * sky, 1.0, old);
  // the glow is capped: a surface turned to a light behind it would otherwise outshine everything from the far side
  ${
    lamps
      ? 'let lit = fromLamps(d.pos.xyz, n, d.cav, old, tau, toEye) + vec3f(max(amb, 0.0));'
      : 'let lit = u.lightColor * (min(direct * mix(surface * (1.0 + d.cav), 0.5, old), 1.7) + round) + vec3f(max(amb, 0.0));'
  }
  let base = select(u.smoke, unpack4x8unorm(d.col).rgb * 1.15, u.fromPic > 0.5);
  o.color = vec4f(base * lit, a);
  let mid = dot(vec3f(0.0, 0.0, u.midZ) - u.camPos, u.camFwd);
  o.weight = exp(clamp((mid - vz) / (0.055 * u.unit), -7.0, 7.0));
  let corner = vec2f(f32(vi & 1u), f32(vi >> 1u)) * 2.0 - 1.0;
  let pos = center + corner * size;
  o.clip = vec4f(pos.x / u.size.x * 2.0 - 1.0, 1.0 - pos.y / u.size.y * 2.0, 0.0, 1.0);
  o.local = corner;
  return o;
}

struct Sums { @location(0) light: vec4f, @location(1) cover: vec4f }
@fragment
fn fs(in: Out) -> Sums {
  let r2 = dot(in.local, in.local);
  if (r2 >= 1.0) { discard; }
  // close to a soft Gaussian with the same amount of smoke, but it ends: nothing is shaded for next to nothing
  let a = in.color.a * (1.0 - r2) * (1.0 - r2);
  return Sums(vec4f(in.color.rgb, 1.0) * (a * in.weight), vec4f(a, 0.0, 0.0, 0.0));
}
`;

/** Adds the quarter-size sums of the large sprites onto the half-size ones. */
const ADD = /* wgsl */ `
@group(0) @binding(0) var sumsQ: texture_2d<f32>;
@group(0) @binding(1) var coverQ: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
struct Out { @builtin(position) clip: vec4f, @location(0) uv: vec2f }
@vertex
fn vs(@builtin(vertex_index) vi: u32) -> Out {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return Out(vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0), p);
}
struct Sums { @location(0) light: vec4f, @location(1) cover: vec4f }
@fragment
fn fs(in: Out) -> Sums {
  return Sums(textureSampleLevel(sumsQ, smp, in.uv, 0.0), textureSampleLevel(coverQ, smp, in.uv, 0.0));
}
`;

/**
 * The last step, as a full-screen pass over the two sums (`sums`, `cover`): opacity from how much smoke there is, colour the weighted mean.
 * A small tent filter softens the half-size sums. Premultiplied out.
 */
export const SMOKE_RESOLVE = /* wgsl */ `
fn smokeResolve(uv: vec2f) -> vec4f {
  let t = 0.9 / vec2f(textureDimensions(cover));
  var c = textureSampleLevel(sums, smp, uv, 0.0) * 2.0;
  var d = textureSampleLevel(cover, smp, uv, 0.0).r * 2.0;
  for (var i = 0; i < 4; i++) {
    let o = uv + vec2f(f32(i & 1) * 2.0 - 1.0, f32(i >> 1) * 2.0 - 1.0) * t;
    c += textureSampleLevel(sums, smp, o, 0.0) * 0.5;
    d += textureSampleLevel(cover, smp, o, 0.0).r * 0.5;
  }
  c *= 0.25;
  d *= 0.25;
  let a = 1.0 - exp(-2.6 * d);
  var rgb = c.rgb / max(c.a, 1e-6);
  // a soft shoulder, so the glow does not clip flat. It goes by the strongest channel and brings all three down together, so a
  // strong coloured lamp keeps its hue (channel by channel, blue turns cyan and red yellow); the very brightest pales a little
  let top = max(rgb.r, max(rgb.g, rgb.b));
  if (top > 0.75) {
    let to = 0.75 + 0.25 * (1.0 - exp(-(top - 0.75) * 2.5));
    rgb = mix(rgb * (to / top), vec3f(to), 0.15 * (1.0 - exp(-max(top - 1.0, 0.0) * 0.3)));
  }
  return vec4f(rgb * a, a);
}`;

/** One node's smoke, kept between frames. */
export class SmokeRun {
  buffer: GPUBuffer;
  private readonly uni: GPUBuffer;
  private cur: number | null = null;
  private built = '';
  private soft = '';
  private depthSig = '';
  private queue: Promise<unknown> = Promise.resolve();
  private gone = false;
  /** Pictures worked out from the depth map, kept while they cannot have changed (`keep`). */
  private readonly kept = new Map<string, { texture: GPUTexture; key: string; age: number }>();
  /** The frame the kept detail was worked out for (its smoothing over time only follows on). */
  detailFrame = -2;
  /** How many times each was worked out (tests). */
  readonly made: Record<string, number> = {};
  lastUse = 0;
  /** Steps taken since the last rebuild from empty (tests). */
  stepped = 0;

  constructor(
    private readonly gpu: NodeGpu,
    readonly count: number,
  ) {
    this.buffer = gpu.createBuffer({ label: 'depth smoke particles', size: count * PARTICLE_BYTES, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC }, 'smoke');
    this.uni = gpu.createBuffer({ label: 'depth smoke step uniforms', size: SLICES * STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }, 'smoke');
  }

  /**
   * The picture `make` gives, worked out only when it can differ from the kept one: `key` names everything it depends on, and `every` says how
   * often it is made anyway (1 = every render, 3 = every third one, 0 = never: the inputs are still).
   */
  keep(slot: string, key: string, every: number, make: (had: GPUTexture | null) => { texture: GPUTexture; width: number; height: number }, recycle: (made: { texture: GPUTexture }) => void): GPUTexture {
    const had = this.kept.get(slot);
    if (had && had.key === key && (every === 0 || ++had.age < every)) return had.texture;
    const made = make(had?.texture ?? null);
    const { width, height } = made;
    let texture = had?.texture;
    if (!texture || texture.width !== width || texture.height !== height) {
      if (texture) this.gpu.destroyTexture(texture);
      texture = this.gpu.createTexture({ label: `depth smoke ${slot}`, size: [width, height], format: made.texture.format, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC }, 'smoke');
    }
    const enc = this.gpu.device.createCommandEncoder({ label: 'depth smoke keep' });
    enc.copyTextureToTexture({ texture: made.texture }, { texture }, [width, height]);
    this.gpu.device.queue.submit([enc.finish()]);
    recycle(made);
    this.kept.set(slot, { texture, key, age: 0 });
    this.made[slot] = (this.made[slot] ?? 0) + 1;
    return texture;
  }

  /** A kept picture as it is now (tests). */
  peek(slot: string): GPUTexture | null {
    return this.kept.get(slot)?.texture ?? null;
  }

  /** Bring the smoke to the asked frame against this depth texture, then run `then` before anyone else touches the particles. */
  ensure<T>(s: SmokeSim, c: SmokeClock, depth: GPUTexture, detail: GPUTexture | null, shape: GPUTexture | null, pic: GPUTexture | null, aspect: number, depthSig: string, then: () => T): Promise<T> {
    const job = this.queue.then(async () => {
      await this.advance(s, c, depth, detail, shape, pic, aspect, depthSig);
      return then();
    });
    this.queue = job.catch(() => undefined);
    return job;
  }

  private async advance(s: SmokeSim, c: SmokeClock, depth: GPUTexture, detail: GPUTexture | null, shape: GPUTexture | null, pic: GPUTexture | null, aspect: number, depthSig: string): Promise<void> {
    const plan = smokePlan(s, c);
    const built = `${plan.M}|${plan.dt}|${plan.sub}|${aspect.toFixed(1)}|${s.seed}`;
    const soft = JSON.stringify([s.near, s.far, s.relief, s.thickness, s.rise, s.swirl, s.life, s.wind, s.windDir, s.rounded, s.boost, !!pic]);
    let delta = this.cur === null || built !== this.built ? null : plan.step - this.cur;
    if (delta !== null && c.loopFrames > 0) delta = ((delta % plan.M) + plan.M) % plan.M;
    // the same frame again with other settings or another depth map: start over. Playing on keeps the particles and uses the new ones.
    if (delta === 0 && (soft !== this.soft || depthSig !== this.depthSig)) delta = null;
    const device = this.gpu.device;
    let todo: number;
    if (delta === null || delta < 0 || delta > plan.warm) {
      const enc = device.createCommandEncoder({ label: 'depth smoke reset' });
      enc.clearBuffer(this.buffer);
      device.queue.submit([enc.finish()]);
      todo = plan.warm;
      this.stepped = 0;
    } else todo = delta;
    this.built = built;
    this.soft = soft;
    this.depthSig = depthSig;
    this.cur = plan.step;
    if (todo <= 0) return;
    this.stepped += todo;

    const pipeline = this.gpu.computePipeline('depth-smoke-step', STEP);
    const view = this.gpu.view(depth);
    const picView = this.gpu.view(pic ?? depth);
    const shapeView = this.gpu.view(shape ?? depth);
    const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    const detailView = this.gpu.view(detail ?? depth);
    const groups: GPUBindGroup[] = [];
    const wg = Math.ceil(this.count / 64);
    const gx = Math.min(wg, 65535);
    const gy = Math.ceil(wg / gx);
    const data = new ArrayBuffer(SLICES * STRIDE);
    const f = new Float32Array(data);
    const u = new Uint32Array(data);
    const rad = (s.windDir * Math.PI) / 180;
    const cycles = Math.max(1, Math.round((plan.M * plan.dt * CHURN) / (2 * Math.PI)));
    let at = plan.step - todo;
    while (todo > 0) {
      const n = Math.min(SLICES, todo);
      for (let j = 0; j < n; j++) {
        const o = (j * STRIDE) / 4;
        const t = (((at + j) % plan.M) + plan.M) % plan.M;
        u.set([t, this.count, plan.M, s.seed >>> 0], o);
        f.set([plan.dt, Math.cos(rad) * s.wind, Math.sin(rad) * s.wind, s.rise, s.swirl, s.life, s.thickness, s.relief, s.near, s.far, EYE, aspect, (2 * Math.PI * cycles * t) / plan.M, pic ? 1 : 0, s.rounded && shape ? 1 : 0, detail ? s.boost : 0], o + 4);
        groups[j] ??= device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: this.uni, offset: j * STRIDE, size: STEP_BYTES } },
            { binding: 1, resource: { buffer: this.buffer } },
            { binding: 2, resource: view },
            { binding: 3, resource: picView },
            { binding: 4, resource: shapeView },
            { binding: 5, resource: sampler },
            { binding: 6, resource: detailView },
          ],
        });
      }
      device.queue.writeBuffer(this.uni, 0, data, 0, n * STRIDE);
      const enc = device.createCommandEncoder({ label: 'depth smoke steps' });
      const pass = enc.beginComputePass({ label: 'depth smoke steps' });
      pass.setPipeline(pipeline);
      for (let j = 0; j < n; j++) {
        pass.setBindGroup(0, groups[j]);
        pass.dispatchWorkgroups(gx, gy);
      }
      pass.end();
      device.queue.submit([enc.finish()]);
      at += n;
      todo -= n;
      if (todo > 0) await settleGpu(device, device.queue.onSubmittedWorkDone());
    }
  }

  /** The particles as floats, 8 per slot: x, y, z, age, life, ... Slow: tests only. */
  async read(): Promise<Float32Array> {
    const bytes = this.count * PARTICLE_BYTES;
    const stage = this.gpu.createBuffer({ label: 'depth smoke read', size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }, 'smoke');
    try {
      const enc = this.gpu.device.createCommandEncoder({ label: 'depth smoke read' });
      enc.copyBufferToBuffer(this.buffer, 0, stage, 0, bytes);
      this.gpu.device.queue.submit([enc.finish()]);
      await settleGpu(this.gpu.device, stage.mapAsync(GPUMapMode.READ));
      const out = new Float32Array(stage.getMappedRange().slice(0));
      stage.unmap();
      return out;
    } finally {
      this.gpu.destroyBuffer(stage);
    }
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    this.gpu.destroyBuffer(this.buffer);
    this.gpu.destroyBuffer(this.uni);
    for (const k of this.kept.values()) this.gpu.destroyTexture(k.texture);
    this.kept.clear();
  }
}

const runs = new WeakMap<GPUDevice, Map<string, SmokeRun>>();
let useClock = 0;

/** The kept smoke of one node (by its path). */
export function smokeRun(gpu: NodeGpu, key: string, count: number): SmokeRun {
  let m = runs.get(gpu.device);
  if (!m) runs.set(gpu.device, (m = new Map()));
  let r = m.get(key);
  if (r && r.count !== count) {
    r.dispose();
    r = undefined;
  }
  if (!r) m.set(key, (r = new SmokeRun(gpu, count)));
  r.lastUse = ++useClock;
  while (m.size > MAX_RUNS) {
    let oldest: [string, SmokeRun] | null = null;
    for (const e of m) if (e[1] !== r && (!oldest || e[1].lastUse < oldest[1].lastUse)) oldest = e;
    if (!oldest) break;
    oldest[1].dispose();
    m.delete(oldest[0]);
  }
  return r;
}

export function clearSmokeRuns(device: GPUDevice): void {
  const m = runs.get(device);
  if (!m) return;
  for (const r of m.values()) r.dispose();
  m.clear();
}

/** The kept runs of a device (tests). */
export const smokeRunsOf = (device: GPUDevice): SmokeRun[] => [...(runs.get(device)?.values() ?? [])];

export interface SmokeView {
  camPos: readonly number[];
  camRight: readonly number[];
  camUp: readonly number[];
  camFwd: readonly number[];
  ortho: boolean;
  fovTan: number;
  orthoHalf: number;
  shift: readonly number[];
  /** Scene units per picture height, and the world depth of the middle of the depth range: where the camera sees the smoke. */
  unit: number;
  midZ: number;
  /** Toward the light (scene space). */
  light: readonly number[];
  lightColor: readonly number[];
  ambient: number;
  smoke: readonly number[];
  fromPic: boolean;
  amount: number;
  /** "Glow through", 0..1: how much of the forward scatter of lib/smoke-light.ts shows. */
  glow: number;
  /** Self-shadow strength ("Shadows"). */
  shadows: number;
  /** A box round the smoke (scene units per picture height), for the light map. */
  box: { center: readonly number[]; half: readonly number[] };
  /** Lamps of Light nodes, which then replace `light` and `lightColor` (an empty list: all are off), and where the smoke stands among them. */
  lamps?: { list: readonly LightSpec[]; space: LampSpace };
}

/** The "Glow through" setting that gives the shared phase rule as it is. */
export const GLOW_DEFAULT = 0.7;
/** Radius of a new particle, in picture heights. */
const RADIUS = 0.0068;
/** Half a new sprite's side, in its radii: where the falloff ends. */
const REACH = 1.31;
/** Sprites wider than this many young ones are thinned, down to one in THIN_MOST. */
const THIN_FROM = 1.5;
const THIN_MOST = 4;
/** Less density than this is not drawn. */
const FAINTEST = 0.0006;
/** Side of the light's opacity map (smaller for the Phone detail). */
export const SHADE_SIZE = 256;
/** A target this short or shorter has no quarter-size pass: everything is summed at its size. */
const SPLIT_FROM = 240;
/** Optical depth x area of all the smoke at Amount 1, in picture heights squared: what the light has to get through. */
const SHADE_MASS = 6;

export interface SmokeSums {
  sums: GPUTexture;
  cover: GPUTexture;
}

const drawPipes = new WeakMap<GPUDevice, { shade: GPURenderPipeline; draw: GPURenderPipeline; lamps: GPURenderPipeline; add: GPURenderPipeline }>();

function pipes(device: GPUDevice) {
  let p = drawPipes.get(device);
  if (p) return p;
  const add: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one' };
  const make = (label: string, code: string, formats: GPUTextureFormat[], topology: GPUPrimitiveTopology = 'triangle-strip') => {
    const module = device.createShaderModule({ label, code });
    return device.createRenderPipeline({
      label,
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: formats.map((format) => ({ format, blend: { color: add, alpha: add } })) },
      primitive: { topology },
    });
  };
  p = {
    shade: make('depth-smoke-shade', SHADE, ['rgba16float', 'rgba16float']),
    draw: make('depth-smoke-draw', drawCode(false), SUM_FORMATS),
    lamps: make('depth-smoke-draw-lamps', drawCode(true), SUM_FORMATS),
    add: make('depth-smoke-add', ADD, SUM_FORMATS, 'triangle-list'),
  };
  drawPipes.set(device, p);
  return p;
}
/** Sums of colour and weight, and of density alone (one channel is enough). */
const SUM_FORMATS: GPUTextureFormat[] = ['rgba16float', 'r16float'];

/**
 * Draw the particles: first their opacity as the light sees it, then the sums the picture is resolved from (see `SMOKE_RESOLVE`), `width` x
 * `height`: the small sprites at that size, the large ones at half of it and added on. Give the textures back with `releaseScratchTexture`.
 */
export function drawSmoke(gpu: NodeGpu, run: SmokeRun, width: number, height: number, v: SmokeView): SmokeSums {
  const device = gpu.device;
  const pipe = pipes(device);
  const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
  const tex = (w: number, h: number, format: GPUTextureFormat = 'rgba16float') => gpu.scratchTexture({ width: w, height: h, format, usage, label: 'depth smoke' });
  const out: SmokeSums = { sums: tex(width, height), cover: tex(width, height, 'r16float') };
  const short = Math.min(width, height);
  const split = short > SPLIT_FROM;
  const quarter: SmokeSums | null = split ? { sums: tex(Math.ceil(width / 2), Math.ceil(height / 2)), cover: tex(Math.ceil(width / 2), Math.ceil(height / 2), 'r16float') } : null;
  const shadeSize = run.count <= SMOKE_DETAIL.phone ? (SHADE_SIZE * 3) / 4 : SHADE_SIZE;
  const shadeA = tex(shadeSize, shadeSize);
  const shadeB = tex(shadeSize, shadeSize);

  // the light's own frame: it looks along fwd = away from the light. With lamps: the strongest one at the smoke's middle.
  const lamps = v.lamps ?? null;
  const shadow = lamps?.list.length ? strongestLamp(lamps.list, lampPoint(lamps.space, v.box.center, EYE)) : null;
  const L = shadow ? shadow.toward : v.light;
  const fwd = [-L[0], -L[1], -L[2]];
  const flat = Math.hypot(fwd[0], fwd[2]);
  const right = flat > 1e-4 ? [-fwd[2] / flat, 0, fwd[0] / flat] : [1, 0, 0];
  const up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
  const h = v.box.half;
  const c = v.box.center;
  const reach = (a: readonly number[]) => Math.abs(a[0]) * h[0] + Math.abs(a[1]) * h[1] + Math.abs(a[2]) * h[2];
  const halfX = reach(right);
  const halfY = reach(up);
  const halfZ = reach(fwd);

  // half the particles are enough for the shadows
  const stride = run.count > 200_000 ? 2 : 1;
  const shade = new ArrayBuffer(80);
  const sf = new Float32Array(shade);
  const su = new Uint32Array(shade);
  sf.set([c[0], c[1], c[2], (v.amount * SHADE_MASS) / run.count, right[0], right[1], right[2], halfX, up[0], up[1], up[2], halfY, fwd[0], fwd[1], fwd[2], halfZ, RADIUS]);
  su[17] = stride;
  sf[18] = shadeSize;

  // as dense on a small picture as on a large one
  const radPx = RADIUS * height;
  const alpha = Math.min(0.9, (v.amount * 0.42 * width * height) / (run.count * radPx * radPx));
  const data = new Float32Array([
    width, height, alpha, v.ortho ? 1 : 0,
    v.camPos[0], v.camPos[1], v.camPos[2], v.fovTan,
    v.camRight[0], v.camRight[1], v.camRight[2], v.orthoHalf,
    v.camUp[0], v.camUp[1], v.camUp[2], v.unit,
    v.camFwd[0], v.camFwd[1], v.camFwd[2], v.ambient,
    v.shift[0], v.shift[1], RADIUS, v.fromPic ? 1 : 0,
    L[0], L[1], L[2], v.shadows,
    v.lightColor[0], v.lightColor[1], v.lightColor[2], v.glow / GLOW_DEFAULT,
    v.smoke[0], v.smoke[1], v.smoke[2], v.midZ,
    c[0], c[1], c[2], halfX,
    right[0], right[1], right[2], halfY,
    up[0], up[1], up[2], halfZ,
    lamps?.space.height ?? 0, lamps?.space.z ?? 0, lamps?.space.dist ?? 0, lamps?.space.scale ?? 0,
    0, 0, 0, 0,
    split ? Math.max(5, short / 60) : 1e9, short * 0.08, 0, 0,
  ]);
  const words = new Uint32Array(data.buffer);
  words[data.length - 8] = shadow?.index ?? 0;
  let lampBuf: GPUBuffer | null = null;
  if (lamps) {
    const packed = new Float32Array(LIGHT_FLOATS);
    packLamps(packed, lamps.list.map(displayHue), 0, null);
    lampBuf = gpu.scratch(packed.byteLength, GPUBufferUsage.STORAGE, 'depth smoke lamps');
    device.queue.writeBuffer(lampBuf, 0, packed);
  }
  const shadeUbo = gpu.scratch(shade.byteLength, GPUBufferUsage.UNIFORM, 'depth smoke shade');
  const ubo = gpu.scratch(data.byteLength, GPUBufferUsage.UNIFORM, 'depth smoke draw');
  device.queue.writeBuffer(shadeUbo, 0, shade);
  device.queue.writeBuffer(ubo, 0, data);
  // the same again for the pass of the large sprites
  let uboBig: GPUBuffer | null = null;
  if (quarter) {
    words[data.length - 2] = 1;
    uboBig = gpu.scratch(data.byteLength, GPUBufferUsage.UNIFORM, 'depth smoke draw large');
    device.queue.writeBuffer(uboBig, 0, data);
  }

  const enc = device.createCommandEncoder({ label: 'depth smoke draw' });
  const pass = (label: string, into: GPUTexture[], pipeline: GPURenderPipeline, entries: GPUBindGroupEntry[], vertices: number, instances: number, loadOp: GPULoadOp = 'clear') => {
    const rp = enc.beginRenderPass({ label, colorAttachments: into.map((t) => ({ view: gpu.view(t), loadOp, storeOp: 'store' as const, clearValue: [0, 0, 0, 0] })) });
    rp.setPipeline(pipeline);
    rp.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }));
    rp.draw(vertices, instances);
    rp.end();
  };
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const particles: GPUBindGroupEntry = { binding: 1, resource: { buffer: run.buffer } };
  pass('depth smoke shade', [shadeA, shadeB], pipe.shade, [{ binding: 0, resource: { buffer: shadeUbo, size: shade.byteLength } }, particles], 4, Math.floor(run.count / stride));
  const sums = (label: string, into: SmokeSums, uniforms: GPUBuffer) =>
    pass(
      label,
      [into.sums, into.cover],
      lamps ? pipe.lamps : pipe.draw,
      [
        { binding: 0, resource: { buffer: uniforms, size: data.byteLength } },
        particles,
        { binding: 2, resource: gpu.view(shadeA) },
        { binding: 3, resource: gpu.view(shadeB) },
        { binding: 4, resource: sampler },
        ...(lampBuf ? [{ binding: 5, resource: { buffer: lampBuf } }] : []),
      ],
      4,
      run.count,
    );
  sums('depth smoke sums', out, ubo);
  if (quarter) {
    sums('depth smoke large sums', quarter, uboBig!);
    pass('depth smoke add', [out.sums, out.cover], pipe.add, [{ binding: 0, resource: gpu.view(quarter.sums) }, { binding: 1, resource: gpu.view(quarter.cover) }, { binding: 2, resource: sampler }], 3, 1, 'load');
  }
  device.queue.submit([enc.finish()]);
  gpu.releaseScratch(shadeUbo);
  gpu.releaseScratch(ubo);
  if (lampBuf) gpu.releaseScratch(lampBuf);
  if (quarter) {
    gpu.releaseScratch(uboBig!);
    gpu.releaseScratchTexture(quarter.sums);
    gpu.releaseScratchTexture(quarter.cover);
  }
  gpu.releaseScratchTexture(shadeA);
  gpu.releaseScratchTexture(shadeB);
  return out;
}
