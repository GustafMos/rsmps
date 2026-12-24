/**
 * Rain on a depth map: the drops of the Rain node, simulated and drawn on the GPU.
 *
 * SPACE: x, y are 0..1 of the picture (y down); z is nearness 0..1 in the same units as the depth map (1 = nearest). Velocities are in picture
 * HEIGHTS per second. The depth map D(x, y) is a heightfield seen from the camera: at a pixel, a drop with z <= D is behind what is there.
 *
 * DROPS: one slot per drop (two vec4f), updated in place by one compute dispatch per step. kind: 0 none, 1 falling, 2 sliding, 3 splash.
 *
 * BIRTHS ARE A SCHEDULE, NOT A COUNTER: slot i is born on fixed steps (evenly spread over a cycle of M steps, more often for near drops,
 * which fall faster), and a birth overwrites everything about the slot. So the state at any step depends only on the last `warm` steps:
 * scrubbing rebuilds exactly what playing made (with a still depth map), and with Loop on M is the loop, so the rain repeats seamlessly.
 *
 * LANDING: a falling drop that goes from free space into the surface, from above, within `thick` of its own depth, lands: it splashes or
 * slides along the outline (downhill = gravity on the tangent of the depth edge) until nothing is under it, then falls again.
 */
import { settleGpu } from '../../gpu/gpu';
import type { NodeGpu } from '../../types';

export const DROP_BYTES = 32;
/** Steps a rebuild may take at most (very slow motion). */
const MAX_WARM = 4000;
/** Loop-off cycle of the birth schedule, in steps. */
const FREE_CYCLE = 65536;
const SLICES = 32;
/** The least a thin drop's alpha falls to with its width, in the fine look (detail above 0). */
const MIN_ALPHA = 0.4;
const STRIDE = 256;
const MAX_RUNS = 4;

export interface RainSim {
  /** Drops born per second of rain time. */
  amount: number;
  wind: number;
  gravity: number;
  splash: number;
  grip: number;
  zFar: number;
  zNear: number;
  thick: number;
  seed: number;
  maxDrops: number;
}

export interface RainClock {
  frame: number;
  fps: number;
  /** Time scale, 0.05..1. */
  speed: number;
  /** Frames of the loop; 0 = no loop. */
  loopFrames: number;
}

const nearScale = (z: number) => 0.35 + 1.25 * z;
/** Seconds a slot of nearness z keeps its drop: the fall through the picture plus time to run off a thing and reach the floor. */
export const cycleSeconds = (z: number, gravity: number) => 1.2 / (1.7 * nearScale(z) * Math.sqrt(gravity)) + 1.4 / Math.sqrt(gravity);

export interface RainPlan {
  sub: number;
  dt: number;
  /** Cycle of the birth schedule in steps. */
  M: number;
  /** Steps from empty that give the full state. */
  warm: number;
  /** Slots in use. */
  drops: number;
  /** The step the asked frame shows. */
  step: number;
}

export function rainPlan(s: RainSim, c: RainClock): RainPlan {
  const speed = Math.min(1, Math.max(0.05, c.speed));
  const sub = Math.max(1, Math.ceil((speed * 60) / c.fps - 1e-6));
  const dt = speed / (c.fps * sub);
  const lo = Math.min(s.zFar, s.zNear);
  const hi = Math.max(s.zFar, s.zNear);
  let mean = 0;
  for (let i = 0; i < 16; i++) mean += cycleSeconds(lo + ((hi - lo) * (i + 0.5)) / 16, s.gravity) / 16;
  const M = c.loopFrames > 0 ? Math.max(1, Math.round(c.loopFrames)) * sub : FREE_CYCLE;
  const k = Math.max(1, Math.round(M / Math.max(1, cycleSeconds(lo, s.gravity) / dt)));
  const warm = Math.min(MAX_WARM, Math.ceil(M / k) + 1);
  const drops = Math.max(0, Math.min(Math.floor(s.maxDrops), Math.round(s.amount * mean)));
  const frame = c.loopFrames > 0 ? ((c.frame % c.loopFrames) + c.loopFrames) % c.loopFrames : c.frame;
  return { sub, dt, M, warm, drops, step: Math.round(frame * sub) };
}

const COMMON = /* wgsl */ `
struct Drop { pos: vec4f, vel: vec4f }  // pos = x, y, z, age | vel = vx, vy, kind, life
fn hashU(v: u32) -> u32 {
  var s = v * 747796405u + 2891336453u;
  s = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (s >> 22u) ^ s;
}
fn rnd(a: u32, b: u32) -> f32 { return f32(hashU(a ^ hashU(b)) >> 8u) / 16777216.0; }
`;

const STEP = /* wgsl */ `${COMMON}
struct U {
  t: u32, n: u32, m: u32, seed: u32,
  dt: f32, wind: f32, grav: f32, splash: f32,
  grip: f32, zFar: f32, zNear: f32, thick: f32,
  aspect: f32, pad0: f32, pad1: f32, pad2: f32,
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read_write> drops: array<Drop>;
@group(0) @binding(2) var depthTex: texture_2d<f32>;   // r = depth, g = softened depth

fn texel() -> vec2f { return 1.0 / vec2f(textureDimensions(depthTex)); }
fn at(p: vec2f) -> vec2f {
  let d = vec2i(textureDimensions(depthTex));
  let c = clamp(vec2i(floor(p * vec2f(d))), vec2i(0), d - 1);
  return textureLoad(depthTex, c, 0).rg;
}
fn D(p: vec2f) -> f32 { return at(p).r; }

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) nw: vec3u) {
  let i = id.x + id.y * nw.x * 64u;
  if (i >= u.n) { return; }
  var d = drops[i];
  let px = texel();
  let z0 = mix(min(u.zFar, u.zNear), max(u.zFar, u.zNear), rnd(i, u.seed + 11u));
  let sg = sqrt(u.grav);
  // the schedule: k births spread evenly over the cycle of m steps
  let cyc = 1.2 / (1.7 * (0.35 + 1.25 * z0) * sg) + 1.4 / sg;
  let k = max(1u, u32(round(f32(u.m) / max(1.0, cyc / u.dt))));
  let off = hashU(i ^ hashU(u.seed + 5u)) % u.m;
  let ph = (u.t + u.m - off) % u.m;
  if ((ph * k) % u.m < k) {
    let r = hashU(i * 31u + u.t * 7919u + u.seed);
    let s = 0.35 + 1.25 * z0;
    let vt = 1.7 * s * sg;
    // wider than the picture on the side the wind comes from
    let drift = u.wind * 0.9 * 1.1 / (1.7 * sg) / u.aspect;
    let x = mix(-max(drift, 0.0) - 0.02, 1.02 - min(drift, 0.0), rnd(r, 1u));
    let y = -0.04 - rnd(r, 2u) * vt * u.dt - rnd(r, 3u) * 0.04;
    d = Drop(vec4f(x, y, z0, 0.0), vec4f(u.wind * 0.9 * s, vt * (0.9 + 0.2 * rnd(r, 4u)), 1.0, 0.0));
  }
  let kind = d.vel.z;
  if (kind < 0.5) { drops[i] = d; return; }
  var p = d.pos.xy;
  var z = d.pos.z;
  var v = d.vel.xy;
  let s = 0.35 + 1.25 * z;
  let g = u.grav;
  d.pos.w += u.dt;

  if (kind < 1.5) {
    let vt = 1.7 * s * sg;
    v.y = min(vt, v.y + 5.0 * g * s * u.dt);
    v.x += (u.wind * 0.9 * s - v.x) * min(1.0, 4.0 * u.dt);
    let mv = vec2f(v.x * u.dt / u.aspect, v.y * u.dt);
    // never move more than about a texel and a half at once, so a thin rim is not stepped over
    let dims = vec2f(textureDimensions(depthTex));
    let n = clamp(u32(ceil(max(abs(mv.x) * dims.x, abs(mv.y) * dims.y) / 1.5)), 1u, 64u);
    var prev = p;
    var wasFree = D(p) < z;
    var landed = false;
    for (var j = 1u; j <= n; j++) {
      let q = p + mv * (f32(j) / f32(n));
      let dq = D(q);
      let free = dq < z;
      if (!free && wasFree && q.y > 0.0 && q.y < 1.0 && mv.y > 0.0) {
        // from above, and a thing at about the drop's own depth (much nearer = the drop is behind it)
        let deep = D(q + vec2f(0.0, 4.0 * px.y));
        if (D(q - vec2f(0.0, 3.0 * px.y)) < z && dq - z <= u.thick && deep - z <= u.thick) {
          landed = true;
          let zs = clamp(max(z, deep), 0.0, 1.0);
          let r = hashU(i * 17u + u.t * 131u + u.seed);
          // ground that keeps coming nearer below: water stays where it fell and is soon gone (no run-off to draw)
          let floorHere = D(q + vec2f(0.0, 12.0 * px.y)) - deep > 0.01;
          if (floorHere && rnd(r, 6u) < 0.7) {
            d = Drop(vec4f(prev, zs, 0.0), vec4f(v.x * 0.15, 0.0, 3.0, 0.12 + 0.18 * rnd(r, 2u)));
          } else if (rnd(r, 1u) < u.splash) {
            d = Drop(vec4f(prev, zs, 0.0), vec4f(v.x * 0.15, 0.0, 3.0, 0.14 + 0.2 * rnd(r, 2u)));
          } else {
            let dir = select(-1.0, 1.0, rnd(r, 3u) < 0.5);
            let out = dir * (0.15 + 0.4 * rnd(r, 4u)) * s + v.x * 0.3;
            d = Drop(vec4f(prev, zs, 0.0), vec4f(out, 0.0, 2.0, 0.8 + 1.4 * rnd(r, 5u)));
            if (floorHere) { d.vel.x *= 0.2; d.vel.w = 0.1 + 0.3 * rnd(r, 5u); }
          }
          break;
        }
      }
      wasFree = free;
      prev = q;
    }
    if (!landed) {
      p += mv;
      d.pos = vec4f(p, z, d.pos.w);
      d.vel = vec4f(v, 1.0, d.vel.w);
    }
  } else if (kind < 2.5) {
    let dims = vec2f(textureDimensions(depthTex));
    let ex = vec2f(3.0 * px.x, 0.0);
    let ey = vec2f(0.0, 3.0 * px.y);
    let gr = vec2f((at(p + ex).g - at(p - ex).g) / (2.0 * ex.x * u.aspect), (at(p + ey).g - at(p - ey).g) / (2.0 * ey.y));
    var nrm = vec2f(0.0, -1.0);
    if (length(gr) > 0.05) { nrm = -normalize(gr); }
    if (nrm.y < 0.0) { v += vec2f(-nrm.x * nrm.y, nrm.x * nrm.x) * 5.0 * g * s * u.dt; }
    v.x += u.wind * s * 0.5 * u.dt;
    v *= exp(-u.grip * 4.0 * u.dt);
    var q = p + vec2f(v.x * u.dt / u.aspect, v.y * u.dt);
    var on = false;
    if (D(q) > z + 0.04) {
      // the surface rises: step up onto it, or bounce off a wall
      for (var j = 1u; j <= 8u; j++) {
        let c = q - vec2f(0.0, f32(j) * px.y);
        if (D(c) <= z + 0.04) { q = c; on = true; break; }
      }
      if (!on) { v.x = -v.x * 0.3; q = p; on = true; }
    } else {
      let reach = 3 + i32(ceil(abs(v.x) * u.dt * dims.y * 2.5));
      for (var j = 0; j <= reach; j++) {
        if (D(q + vec2f(0.0, f32(j) * px.y)) >= z - 0.04) { q.y += f32(j - 1) * px.y; on = true; break; }
      }
    }
    if (on) {
      let under = D(q + vec2f(0.0, 2.0 * px.y));
      if (abs(under - z) < u.thick * 0.5) { z = under; }
      d.pos = vec4f(q, z, d.pos.w);
      d.vel = vec4f(v, 2.0, d.vel.w);
      if (d.pos.w > d.vel.w) { d.vel.z = 0.0; }
    } else {
      // nothing under it: it falls again (the curtain off a rim)
      d.pos = vec4f(q, z, d.pos.w);
      d.vel = vec4f(v.x, max(v.y, 0.0), 1.0, -1.0);   // -1 = water that ran off a thing
    }
  } else {
    if (d.pos.w > d.vel.w) { d.vel.z = 0.0; }
  }
  if (d.pos.y > 1.05 || d.pos.x < -1.0 || d.pos.x > 2.0) { d.vel.z = 0.0; }
  drops[i] = d;
}
`;

/**
 * Where one drop (or splash bead) is in the picture: head, dir, len, rad, alpha in picture pixels. Both draws (flat, and draw3d.ts) use this
 * text inside their vertex shader, with `d`, `kind`, `part`, `ii` and `u.size / widthPx / shutter / grav / detail` in scope.
 * `detail` 0 = a splash is three round beads and run-off is round, as before the setting; 1 = fine thin spray.
 *
 * A scaled-down preview makes drops narrower than a pixel: they are drawn about a pixel wide (the floor on `rad`), and their alpha follows the
 * width only down to MIN_ALPHA, so thin rain does not vanish. (With detail 0 the alpha follows the width all the way, so projects saved
 * before these settings are drawn exactly as they were at every size.)
 */
export const DROP_SHAPE = /* wgsl */ `  let z = d.pos.z;
  let s = 0.35 + 1.25 * z;
  let w = max(u.widthPx * s, 0.05);
  var head = d.pos.xy * u.size;
  var dir = vec2f(0.0, 1.0);
  var len = 0.0;
  var rad = max(w * 0.5, 0.6);
  var alpha = clamp(w / 1.2, select(0.0, ${MIN_ALPHA}, u.detail > 0.0), 1.0);
  if (kind < 1.5) {
    let vp = d.vel.xy * u.size.y;
    let sp = length(vp);
    if (sp > 0.001) { dir = vp / sp; }
    len = sp * u.shutter;
    alpha *= mix(0.3, 0.8, z);
    if (d.vel.w < 0.0) { rad = max(w * 0.65, 0.8); len *= 1.5; alpha = min(1.0, alpha * 1.8); }
  } else if (kind < 2.5) {
    let vp = d.vel.xy * u.size.y;
    let sp = length(vp);
    if (sp > 0.001) { dir = vp / sp; }
    len = min(sp * u.shutter, w * 3.0);
    rad = max(w * 0.85, 1.0);
    alpha = min(1.0, alpha * 1.3) * clamp((d.vel.w - d.pos.w) * 5.0, 0.0, 1.0);
    if (u.detail > 0.0) {
      // water running over a thing: a thin trickle, not a row of beads
      rad = mix(rad, max(w * 0.34, 0.5), u.detail);
      alpha *= 1.0 - 0.5 * u.detail;
    }
  } else if (u.detail <= 0.0) {
    // a splash: three beads thrown up and out from where the drop hit
    let t = d.pos.w;
    let r = hashU(ii * 13u + part);
    let v0 = vec2f((rnd(r, 1u) - 0.5) * 0.9 + d.vel.x, -(0.25 + 0.55 * rnd(r, 2u))) * s;
    head += (v0 * t + vec2f(0.0, 0.5 * 4.0 * u.grav * s * t * t)) * u.size.y;
    let vp = (v0 + vec2f(0.0, 4.0 * u.grav * s * t)) * u.size.y;
    let sp = length(vp);
    if (sp > 0.001) { dir = vp / sp; }
    len = min(sp * u.shutter * 0.6, w * 4.0);
    rad = max(w * 0.6, 0.8);
    alpha *= clamp(1.0 - t / d.vel.w, 0.0, 1.0);
  } else {
    // a splash: a small crown of five thin droplets, each a streak along its own flight (part 3 is the ring's place)
    let k = u.detail;
    let n = select(part, part - 1u, part > 3u);
    let t = d.pos.w;
    let r = hashU(ii * 13u + part);
    // every landing another crown, not the same one again for this slot
    let q = hashU(r ^ bitcast<u32>(d.vel.w));
    let side = (f32(n) + rnd(q, 1u)) / 5.0 - 0.5;                    // one in each fifth of the fan
    let lift = rnd(q, 2u);
    // most are slow and stay by the landing point, a few fly out
    let v0 = mix(
      vec2f((rnd(r, 1u) - 0.5) * 0.9 + d.vel.x, -(0.25 + 0.55 * rnd(r, 2u))),
      vec2f(side * (0.25 + 0.65 * rnd(q, 3u)) + d.vel.x * 0.6, -(0.16 + 0.55 * lift * lift)),
      k,
    ) * s;
    head += (v0 * t + vec2f(0.0, 0.5 * 4.0 * u.grav * s * t * t)) * u.size.y;
    let vp = (v0 + vec2f(0.0, 4.0 * u.grav * s * t)) * u.size.y;
    let sp = length(vp);
    if (sp > 0.001) { dir = vp / sp; }
    len = mix(min(sp * u.shutter * 0.6, w * 4.0), min(sp * u.shutter * (0.35 + 0.4 * rnd(q, 4u)), w * 5.0), k);
    rad = mix(max(w * 0.6, 0.8), max(w * (0.2 + 0.2 * rnd(q, 5u)), 0.5), k);
    let life = d.vel.w * mix(1.0, 0.45 + 0.55 * rnd(q, 6u), k);
    let fade = clamp(1.0 - t / life, 0.0, 1.0);
    alpha *= fade * mix(1.0, mix(0.55, 1.0, z) * (0.65 + 0.35 * rnd(q, 7u)), k);
    if (part >= 3u) { alpha *= k; }
  }
`;

export const DRAW_COMMON = COMMON;

/**
 * A ring spreading where a drop hit water or ground, only where the surface faces up (it keeps coming nearer below). Shared by both draws,
 * with `d`, `o` (returned when there is no ring here), `u.size / widthPx / rings` and `depthTex` in scope. Gives head, grow (radius in
 * pixels), ringAlpha, and the depth texel `at` of the landing point.
 */
export const RING_SHAPE = /* wgsl */ `    let w = max(u.widthPx * (0.35 + 1.25 * d.pos.z), 0.05);
    let head = d.pos.xy * u.size;
    let t = d.pos.w;
    let dims = vec2f(textureDimensions(depthTex));
    let at = vec2i(clamp(d.pos.xy * dims, vec2f(0.0), dims - 1.0));
    let below = min(at.y + 12, i32(dims.y) - 1);
    if (textureLoad(depthTex, vec2i(at.x, below), 0).r - textureLoad(depthTex, at, 0).r < 0.008) { return o; }
    let grow = (2.0 + 9.0 * t / d.vel.w) * w;
    let ringAlpha = u.rings * clamp(w / 1.2, ${MIN_ALPHA}, 1.0) * clamp(1.0 - t / d.vel.w, 0.0, 1.0);
`;

/** Vertices per drop: three quads; a fourth for the ring; six (the ring's place and two more droplets) for fine splashes. */
export const rainVertices = (look: RainLook) => ((look.detail ?? 0) > 0 ? 36 : (look.rings ?? 0) > 0 ? 24 : 18);

const DRAW = /* wgsl */ `${COMMON}
struct V { size: vec2f, widthPx: f32, shutter: f32, color: vec4f, opacity: f32, grav: f32, rings: f32, detail: f32 }
@group(0) @binding(0) var<uniform> u: V;
@group(0) @binding(1) var<storage, read> drops: array<Drop>;
@group(0) @binding(2) var depthTex: texture_2d<f32>;
@group(0) @binding(3) var smp: sampler;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) local: vec2f,                          // along the streak (0 = tail, len = head), across
  @location(1) @interpolate(flat) shape: vec3f,       // len, radius, alpha
  @location(2) @interpolate(flat) z: f32,
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> Out {
  var o: Out;
  o.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  let d = drops[ii];
  let kind = d.vel.z;
  let part = vi / 6u;
  if (kind < 0.5 || (part > 0u && kind < 2.5) || (part == 3u && u.rings <= 0.0) || (part > 3u && u.detail <= 0.0)) { return o; }
  let corner = array<vec2f, 6>(vec2f(0, -1), vec2f(1, -1), vec2f(0, 1), vec2f(0, 1), vec2f(1, -1), vec2f(1, 1))[vi % 6u];
  if (part == 3u) {
${RING_SHAPE}    let q = head + vec2f(corner.x * 2.0 - 1.0, corner.y * 0.34) * (grow + 2.0);
    o.clip = vec4f(q.x / u.size.x * 2.0 - 1.0, 1.0 - q.y / u.size.y * 2.0, 0.0, 1.0);
    o.local = vec2f(q.x - head.x, (q.y - head.y) / 0.34);
    o.shape = vec3f(-1.0, grow, ringAlpha);
    o.z = d.pos.z + 0.02;
    return o;
  }
${DROP_SHAPE}  let along = select(-len - rad - 1.0, rad + 1.0, corner.x > 0.5);
  let across = corner.y * (rad + 1.0);
  let pos = head + dir * along + vec2f(-dir.y, dir.x) * across;
  o.clip = vec4f(pos.x / u.size.x * 2.0 - 1.0, 1.0 - pos.y / u.size.y * 2.0, 0.0, 1.0);
  o.local = vec2f(along + len, across);
  o.shape = vec3f(len, rad, alpha);
  o.z = z;
  return o;
}

@fragment
fn fs(in: Out) -> @location(0) vec4f {
  let len = in.shape.x;
  let rad = in.shape.y;
  let cx = clamp(in.local.x, 0.0, max(len, 0.0));
  let dist = length(vec2f(in.local.x - cx, in.local.y));
  var a = clamp(rad - dist + 0.5, 0.0, 1.0) * in.shape.z;
  if (len < 0.0) { a = clamp(1.4 - abs(dist - rad), 0.0, 1.0) * in.shape.z; }
  if (len > 1.0) { a *= mix(0.2, 1.0, cx / len); }
  // hidden behind whatever in the depth map is nearer than the drop
  let D = textureSampleLevel(depthTex, smp, in.clip.xy / u.size, 0.0).r;
  a *= 1.0 - smoothstep(0.0, 0.02, D - in.z - 0.015);
  a *= u.opacity * u.color.a;
  return vec4f(u.color.rgb * a, a);
}
`;

/** One node's rain, kept between frames. */
export class RainRun {
  buffer: GPUBuffer;
  private readonly uni: GPUBuffer;
  private cur: number | null = null;
  private drops = 0;
  private built = '';
  private soft = '';
  private depthSig = '';
  private queue: Promise<unknown> = Promise.resolve();
  private gone = false;
  lastUse = 0;
  /** What the wired-camera drawing keeps of a live picture (backdrop.ts), let go with the run. */
  backdrop: { dispose(): void } | null = null;
  /** Its depth of the picture before, for calm edges (silhouette.ts). */
  edges: { dispose(): void } | null = null;
  /** Steps taken since the last rebuild from empty (tests). */
  stepped = 0;

  constructor(
    private readonly gpu: NodeGpu,
    readonly capacity: number,
  ) {
    this.buffer = gpu.createBuffer({ label: 'rain drops', size: Math.max(1, capacity) * DROP_BYTES, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC }, 'rain');
    this.uni = gpu.createBuffer({ label: 'rain step uniforms', size: SLICES * STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }, 'rain');
  }

  get count(): number {
    return this.drops;
  }

  /** Bring the rain to the asked frame against this depth texture, then run `then` before anyone else touches the drops. */
  ensure<T>(s: RainSim, c: RainClock, depth: GPUTexture, aspect: number, depthSig: string, then: () => T): Promise<T> {
    const job = this.queue.then(async () => {
      await this.advance(s, c, depth, aspect, depthSig);
      return then();
    });
    this.queue = job.catch(() => undefined);
    return job;
  }

  private async advance(s: RainSim, c: RainClock, depth: GPUTexture, aspect: number, depthSig: string): Promise<void> {
    const plan = rainPlan({ ...s, maxDrops: Math.min(s.maxDrops, this.capacity) }, c);
    // what changes the schedule itself: the state so far means nothing
    const built = `${plan.M}|${plan.dt}|${plan.sub}|${aspect.toFixed(1)}|${s.seed}`;   // (aspect rounded: a smaller playback size keeps the drops)
    const soft = JSON.stringify([s.amount, s.wind, s.gravity, s.splash, s.grip, s.zFar, s.zNear, s.thick]);
    let delta = this.cur === null || built !== this.built ? null : plan.step - this.cur;
    if (delta !== null && c.loopFrames > 0) delta = ((delta % plan.M) + plan.M) % plan.M;
    // the same frame again with other settings or another depth map: start over. Playing on keeps the drops and uses the new ones.
    if (delta === 0 && (soft !== this.soft || depthSig !== this.depthSig)) delta = null;
    const device = this.gpu.device;
    let todo: number;
    if (delta === null || delta < 0 || delta > plan.warm) {
      const enc = device.createCommandEncoder({ label: 'rain reset' });
      enc.clearBuffer(this.buffer);
      device.queue.submit([enc.finish()]);
      todo = plan.warm;
      this.stepped = 0;
      this.drops = plan.drops;
    } else {
      todo = delta;
      if (plan.drops > this.drops) {
        const enc = device.createCommandEncoder({ label: 'rain grow' });
        enc.clearBuffer(this.buffer, this.drops * DROP_BYTES, (plan.drops - this.drops) * DROP_BYTES);
        device.queue.submit([enc.finish()]);
      }
      this.drops = plan.drops;
    }
    this.built = built;
    this.soft = soft;
    this.depthSig = depthSig;
    this.cur = plan.step;
    if (todo <= 0 || this.drops <= 0) return;
    this.stepped += todo;

    const pipeline = this.gpu.computePipeline('rain-step', STEP);
    const view = this.gpu.view(depth);
    const groups: GPUBindGroup[] = [];
    const wg = Math.ceil(this.drops / 64);
    const gx = Math.min(wg, 65535);
    const gy = Math.ceil(wg / gx);
    const data = new ArrayBuffer(SLICES * STRIDE);
    const f = new Float32Array(data);
    const u = new Uint32Array(data);
    let at = plan.step - todo;
    while (todo > 0) {
      const n = Math.min(SLICES, todo);
      for (let j = 0; j < n; j++) {
        const o = (j * STRIDE) / 4;
        u.set([(((at + j) % plan.M) + plan.M) % plan.M, this.drops, plan.M, s.seed >>> 0], o);
        f.set([plan.dt, s.wind, s.gravity, s.splash, s.grip, s.zFar, s.zNear, s.thick, aspect, 0, 0, 0], o + 4);
        groups[j] ??= device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: this.uni, offset: j * STRIDE, size: 64 } },
            { binding: 1, resource: { buffer: this.buffer } },
            { binding: 2, resource: view },
          ],
        });
      }
      device.queue.writeBuffer(this.uni, 0, data, 0, n * STRIDE);
      const enc = device.createCommandEncoder({ label: 'rain steps' });
      const pass = enc.beginComputePass({ label: 'rain steps' });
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

  /** The drops as floats, 8 per drop: x, y, z, age, vx, vy, kind, life. Slow: tests only. */
  async read(): Promise<Float32Array> {
    const bytes = Math.max(1, this.drops) * DROP_BYTES;
    const stage = this.gpu.createBuffer({ label: 'rain read', size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }, 'rain');
    try {
      const enc = this.gpu.device.createCommandEncoder({ label: 'rain read' });
      enc.copyBufferToBuffer(this.buffer, 0, stage, 0, bytes);
      this.gpu.device.queue.submit([enc.finish()]);
      await settleGpu(this.gpu.device, stage.mapAsync(GPUMapMode.READ));
      const out = new Float32Array(stage.getMappedRange().slice(0, this.drops * DROP_BYTES));
      stage.unmap();
      return out;
    } finally {
      this.gpu.destroyBuffer(stage);
    }
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    this.backdrop?.dispose();
    this.backdrop = null;
    this.edges?.dispose();
    this.edges = null;
    this.gpu.destroyBuffer(this.buffer);
    this.gpu.destroyBuffer(this.uni);
  }
}

const runs = new WeakMap<GPUDevice, Map<string, RainRun>>();
let useClock = 0;

/** The kept rain of one node (by its path). */
export function rainRun(gpu: NodeGpu, key: string, capacity: number): RainRun {
  let m = runs.get(gpu.device);
  if (!m) runs.set(gpu.device, (m = new Map()));
  let r = m.get(key);
  if (r && r.capacity !== capacity) {
    r.dispose();
    r = undefined;
  }
  if (!r) m.set(key, (r = new RainRun(gpu, capacity)));
  r.lastUse = ++useClock;
  while (m.size > MAX_RUNS) {
    let oldest: [string, RainRun] | null = null;
    for (const e of m) if (e[1] !== r && (!oldest || e[1].lastUse < oldest[1].lastUse)) oldest = e;
    if (!oldest) break;
    oldest[1].dispose();
    m.delete(oldest[0]);
  }
  return r;
}

export function clearRainRuns(device: GPUDevice): void {
  const m = runs.get(device);
  if (!m) return;
  for (const r of m.values()) r.dispose();
  m.clear();
}

/** The kept runs of a device (tests read the drops). */
export const rainRunsOf = (device: GPUDevice): RainRun[] => [...(runs.get(device)?.values() ?? [])];

const drawPipes = new WeakMap<GPUDevice, GPURenderPipeline>();
const samplers = new WeakMap<GPUDevice, GPUSampler>();

export interface RainLook {
  widthPx: number;
  /** Seconds of motion the streak shows. */
  shutter: number;
  color: readonly number[];
  opacity: number;
  gravity: number;
  /** Rings where drops land on upward surfaces, 0..1. */
  rings?: number;
  /** Fine splashes and run-off, 0..1 (0 = round beads). */
  detail?: number;
}

/** Draw the drops into `target` (cleared first), premultiplied, in one instanced pass. */
export function drawRain(gpu: NodeGpu, run: RainRun, depth: GPUTexture, target: { texture: GPUTexture; width: number; height: number }, look: RainLook): void {
  const device = gpu.device;
  let pipe = drawPipes.get(device);
  if (!pipe) {
    const module = device.createShaderModule({ label: 'rain-draw', code: DRAW });
    const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
    pipe = device.createRenderPipeline({
      label: 'rain-draw',
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format: target.texture.format, blend: { color: over, alpha: over } }] },
    });
    drawPipes.set(device, pipe);
  }
  let smp = samplers.get(device);
  if (!smp) samplers.set(device, (smp = device.createSampler({ magFilter: 'linear', minFilter: 'linear' })));
  const data = new Float32Array([target.width, target.height, look.widthPx, look.shutter, look.color[0], look.color[1], look.color[2], look.color[3] ?? 1, look.opacity, look.gravity, look.rings ?? 0, look.detail ?? 0]);
  const ubo = gpu.scratch(data.byteLength, GPUBufferUsage.UNIFORM, 'rain draw');
  device.queue.writeBuffer(ubo, 0, data);
  const group = device.createBindGroup({
    layout: pipe.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: ubo, size: data.byteLength } },
      { binding: 1, resource: { buffer: run.buffer } },
      { binding: 2, resource: gpu.view(depth) },
      { binding: 3, resource: smp },
    ],
  });
  const enc = device.createCommandEncoder({ label: 'rain draw' });
  const rp = enc.beginRenderPass({ colorAttachments: [{ view: gpu.view(target.texture), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
  if (run.count > 0) {
    rp.setPipeline(pipe);
    rp.setBindGroup(0, group);
    rp.draw(rainVertices(look), run.count);
  }
  rp.end();
  device.queue.submit([enc.finish()]);
  gpu.releaseScratch(ubo);
}
