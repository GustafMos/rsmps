/**
 * Simulate Points: the compute shaders. One birth pass and one integrate pass per step; no atomics, no Math.random: every random number
 * comes from a hash of (born index, seed, salt), so the same settings and the same number of steps give the same numbers.
 *
 * Per slot (point) state, each a vec4f in a storage buffer:
 *   pos  = x y z, size (0 = dead: Draw Points skips it)
 *   vel  = vx vy vz, age in seconds (<= 0 only for a point born inside the step about to run: it is stepped only for the part of the step it lived)
 *   col  = straight rgba shown
 *   meta = life (seconds; 0 = slot empty), start size, start alpha, 0
 */

export const UNIFORM_STRIDE = 512;
export const UNIFORM_BYTES = 272;

const HEAD = /* wgsl */ `
struct U {
  a: vec4f,  // dt, time, floorOn, floorY
  b: vec4f,  // bounce, friction, gravity, drag
  c: vec4f,  // wind xyz, swirl strength
  d: vec4f,  // swirl frequency, swirl change per second, vortex strength, vortex x
  e: vec4f,  // vortex z, attract x, y, z
  f: vec4f,  // attract strength, fade out, rate, life
  g: vec4f,  // life spread, start speed, random speed, own size
  h: vec4f,  // own colour
  i: vec4f,  // fountain centre x, y, z, radius
  q: vec4u,  // max slots, emitter points, birth from, birth to
  r: vec4u,  // seed, mode (0 start, 1 rate), flags (1 colour from emitter, 2 size from emitter, 4 normals), periodic: slot offset
  s: vec4f,  // picture solid: cell size (scene units), thickness, grip, leave at the frame edge (1/0)
  t: vec4f,  // picture solid: grid width, height (cells), half width, half height (scene units)
  v: vec4f,  // pull into shape: strength 0..1, spring stiffness (per second); periodic fountain: where the swirls are on their circle (x, y)
  w: vec4u,  // pull into shape: points in the shape, texture width; periodic fountain: slots per point (0 = ring), this loop's one
  x: vec4f,  // slow down on picture: grid width, height (cells), half width, half height (scene units)
  y: vec4f,  // slow down on picture: cell size (scene units), hold 0..1, how far below to look for a bright contour, 0
};
@group(0) @binding(0) var<uniform> P: U;
@group(0) @binding(1) var<storage, read_write> pos: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> vel: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> col: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> mt: array<vec4f>;

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn rnd(h: u32, salt: u32) -> f32 { return f32(pcg(h + salt * 0x9e3779b9u) >> 8u) / 16777216.0; }

fn slotIndex(gid: vec3u, nwg: vec3u) -> u32 { return gid.y * (nwg.x * 64u) + gid.x; }
`;

const BIRTH_BASE = HEAD + /* wgsl */ `
@group(0) @binding(5) var<storage, read> emP: array<vec4f>;
@group(0) @binding(6) var<storage, read> emN: array<vec4f>;
@group(0) @binding(7) var<storage, read> emC: array<vec4f>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let s = slotIndex(gid, nwg);
  let M = P.q.x;
  if (s >= M) { return; }
  let a = P.q.z;
  let b = P.q.w;
  if (b <= a) { return; }
  // the newest born index that lands in this slot (slots are a ring: the oldest point is overwritten when more are born than fit)
  let d = (((b - 1u) % M) + M - s) % M;
  if (d >= b - a) { return; }
  let k = b - 1u - d;
  let h = pcg(k ^ pcg(P.r.x + 0x68bc21ebu));
  var born = 0.0;
  if (P.r.y == 1u) { born = f32(k) / max(P.f.z, 1e-6); }
  var age = min(0.0, P.a.y - born);
  age = max(age, -P.a.x * 0.999);

  var p: vec3f;
  var n = vec3f(0.0, 1.0, 0.0);
  var c = P.h;
  var sz = P.g.w;
  let flags = P.r.z;
  if (P.q.y == 0u) {
    let ang = 6.2831853 * rnd(h, 1u);
    let rad = P.i.w * sqrt(rnd(h, 2u));
    p = vec3f(P.i.x + rad * cos(ang), P.i.y, P.i.z + rad * sin(ang));
  } else {
    var e = pcg(h + 77u) % P.q.y;
    if (P.r.y == 0u) { e = k % P.q.y; }
    let ep = emP[e];
    p = ep.xyz;
    if ((flags & 4u) != 0u) {
      let nn = emN[e].xyz;
      if (dot(nn, nn) > 1e-8) { n = normalize(nn); }
    }
    if ((flags & 1u) != 0u) { c = emC[e]; }
    if ((flags & 2u) != 0u) { sz = ep.w; }
  }
  // a random direction (inside a ball) for the random part of the start speed
  let z = 2.0 * rnd(h, 3u) - 1.0;
  let phi = 6.2831853 * rnd(h, 4u);
  let rr = sqrt(max(0.0, 1.0 - z * z));
  let dir = vec3f(rr * cos(phi), z, rr * sin(phi)) * pow(rnd(h, 5u), 0.3333333);
  let v = n * P.g.y + dir * P.g.z;
  let life = max(0.02, P.f.w * (1.0 + P.g.x * (2.0 * rnd(h, 6u) - 1.0)));
  pos[s] = vec4f(p, max(sz, 1e-6));
  vel[s] = vec4f(v, age);
  col[s] = c;
  mt[s] = vec4f(life, max(sz, 1e-6), c.a, 0.0);
}
`;
export const BIRTH = BIRTH_BASE;
/**
 * Births of a periodic fountain: [a, b) number the points within the loop (their random numbers repeat each loop). Which slot such a point
 * takes: with w.z > 0 (there are slots enough) point k has w.z slots of its own, one per loop it can stay alive for, and takes number w.w
 * of them this loop, so it keeps its place in the drawing order; with w.z = 0 the slots are the usual ring, r.w further on. The point's
 * number is kept in mt.w (the picture wall's rest distance must not depend on which slot it landed in).
 * Separate text so the plain birth shader, and every old project, stays exactly as it was.
 */
export const BIRTH_LOOP = BIRTH_BASE
  .replace(
    /let d = [^\n]*\n\s*if \(d >= b - a\) \{ return; \}\n\s*let k = b - 1u - d;/,
    `var k: u32;
  if (P.w.z > 0u) {
    if (s % P.w.z != P.w.w) { return; }
    k = s / P.w.z;
    if (k < a || k >= b) { return; }
  } else {
    let d = (((b - 1u + P.r.w) % M) + M - s) % M;
    if (d >= b - a) { return; }
    k = b - 1u - d;
  }`,
  )
  .replace('mt[s] = vec4f(life, max(sz, 1e-6), c.a, 0.0);', 'mt[s] = vec4f(life, max(sz, 1e-6), c.a, f32(k + 1u));');

const SWIRL = /* wgsl */ `  if (P.c.w != 0.0) {
    let q = p * P.d.x + vec3f(0.0, -t * P.d.y, t * P.d.y * 0.6);
    acc += curlNoise(q) * (P.c.w * P.d.x);
  }
`;
// periodic fountain: the swirls change by moving once round a circle per loop, at the same pace, instead of drifting off for ever. The place
// on the circle is worked out per step on the processor, so this costs the graphics card nothing extra.
const SWIRL_LOOP = /* wgsl */ `  if (P.c.w != 0.0) {
    let q = p * P.d.x + vec3f(P.v.z, P.v.w, -0.6 * P.v.w);
    acc += curlNoise(q) * (P.c.w * P.d.x);
  }
`;

const STEP_BODY = HEAD + /* wgsl */ `
//@DECL
//@SHAPEDECL
//@SLOWDECL
fn h3(i: vec3i) -> f32 {
  let u = vec3u(bitcast<vec3u>(i));
  return f32(pcg((u.x * 73856093u) ^ (u.y * 19349663u) ^ (u.z * 83492791u) ^ (P.r.x * 2654435761u)) >> 8u) / 16777216.0;
}
fn vnoise(p: vec3f) -> f32 {
  let i = vec3i(floor(p));
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  let x00 = mix(h3(i), h3(i + vec3i(1, 0, 0)), w.x);
  let x10 = mix(h3(i + vec3i(0, 1, 0)), h3(i + vec3i(1, 1, 0)), w.x);
  let x01 = mix(h3(i + vec3i(0, 0, 1)), h3(i + vec3i(1, 0, 1)), w.x);
  let x11 = mix(h3(i + vec3i(0, 1, 1)), h3(i + vec3i(1, 1, 1)), w.x);
  return mix(mix(x00, x10, w.y), mix(x01, x11, w.y), w.z);
}
// divergence free swirl: the curl of three noise fields
fn curlNoise(p: vec3f) -> vec3f {
  let e = 0.15;
  let A = vec3f(31.4, 7.7, 17.1);
  let B = vec3f(5.3, 41.9, 23.3);
  let dx = vec3f(e, 0.0, 0.0);
  let dy = vec3f(0.0, e, 0.0);
  let dz = vec3f(0.0, 0.0, e);
  let dFz_dy = vnoise(p + B + dy) - vnoise(p + B - dy);
  let dFy_dz = vnoise(p + A + dz) - vnoise(p + A - dz);
  let dFx_dz = vnoise(p + dz) - vnoise(p - dz);
  let dFz_dx = vnoise(p + B + dx) - vnoise(p + B - dx);
  let dFy_dx = vnoise(p + A + dx) - vnoise(p + A - dx);
  let dFx_dy = vnoise(p + dy) - vnoise(p - dy);
  return vec3f(dFz_dy - dFy_dz, dFx_dz - dFz_dx, dFy_dx - dFx_dy) / (2.0 * e);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let s = slotIndex(gid, nwg);
  if (s >= P.q.x) { return; }
  let m = mt[s];
  if (m.x <= 0.0) { return; }
  var pv = pos[s];
  var vv = vel[s];
  let age0 = vv.w;
  var dt = P.a.x;
  var age = age0 + dt;
  if (age0 <= 0.0) {
    // born during this step: only the part of the step after its birth
    dt = max(dt + age0, 1e-6);
    age = dt;
  }
  if (age >= m.x) {
    pos[s] = vec4f(pv.xyz, 0.0);
    col[s] = vec4f(col[s].rgb, 0.0);
    mt[s] = vec4f(0.0, m.yzw);
    vel[s] = vec4f(vv.xyz, age);
    return;
  }
  var p = pv.xyz;
  var v = vv.xyz;
  let t = P.a.y;
  var acc = vec3f(0.0, -P.b.z, 0.0) + P.c.xyz;
//@SWIRL
  if (P.d.z != 0.0) {
    let r = vec2f(p.x - P.d.w, p.z - P.e.x);
    let dist = length(r);
    let tang = vec2f(-r.y, r.x) / max(dist, 1e-3);
    let fall = dist / (1.0 + dist * dist);
    acc += vec3f(tang.x, 0.0, tang.y) * (P.d.z * fall * 2.0);
  }
  if (P.f.x != 0.0) {
    let to = vec3f(P.e.y, P.e.z, P.e.w) - p;
    let d2 = dot(to, to);
    acc += to * (P.f.x / (0.25 + d2) / sqrt(0.25 + d2));
  }
  //@SHAPE
  //@FLAT
  v += acc * dt;
  v *= exp(-P.b.w * dt);
  //@SLOW
  //@SHAPEDAMP
  p += v * dt;
  //@SOLID
  if (P.a.z > 0.5 && p.y < P.a.w) {
    p.y = P.a.w;
    if (v.y < 0.0) {
      v.y = -v.y * P.b.x;
      if (v.y < 2.0 * P.b.z * P.a.x) { v.y = 0.0; }
      let f = clamp(P.b.y, 0.0, 1.0);
      v.x *= 1.0 - f;
      v.z *= 1.0 - f;
    }
  }
  var alpha = m.z;
  if (P.f.y > 0.5) {
    let u = age / m.x;
    alpha *= clamp((1.0 - u) * 3.0, 0.0, 1.0);
  }
  pos[s] = vec4f(p, m.y);
  vel[s] = vec4f(v, age);
  col[s] = vec4f(col[s].rgb, alpha);
}
`;

const SOLID_DECL = /* wgsl */ `
@group(0) @binding(8) var fieldTex: texture_2d<f32>;
fn fieldAt(c: vec2i) -> f32 {
  return textureLoad(fieldTex, clamp(c, vec2i(0), vec2i(P.t.xy) - 1), 0).r;
}
// signed distance to the picture's shape (scene units, negative inside) at a spot of the picture plane, bilinear
fn solidDist(xy: vec2f) -> f32 {
  let g = vec2f((xy.x + P.t.z) / P.s.x, (P.t.w - xy.y) / P.s.x) - 0.5;
  let fl = floor(g);
  let i = vec2i(fl);
  let f = g - fl;
  let a = mix(fieldAt(i), fieldAt(i + vec2i(1, 0)), f.x);
  let b = mix(fieldAt(i + vec2i(0, 1)), fieldAt(i + vec2i(1, 1)), f.x);
  return mix(a, b, f.y);
}`;

// the picture is a wall standing in the z = 0 plane: points are kept in that plane, pushed out of the shape along the field's slope,
// lose the speed into it, and slow down along it by Grip (per 1/60 s, so frame rate does not change it)
const SOLID_FLAT = /* wgsl */ `
  acc.z = 0.0;
  v.z = 0.0;
  p.z = 0.0;`;
const SOLID_STEP = /* wgsl */ `
  {
    let rest = P.s.y * (0.4 + 1.2 * rnd(pcg(s + 12345u), 9u));
    let dd = solidDist(p.xy);
    if (dd < rest) {
      let e = P.s.x;
      let gr = vec2f(solidDist(p.xy + vec2f(e, 0.0)) - solidDist(p.xy - vec2f(e, 0.0)), solidDist(p.xy + vec2f(0.0, e)) - solidDist(p.xy - vec2f(0.0, e)));
      let gl = length(gr);
      if (gl > 1e-6) {
        let n = vec3f(gr / gl, 0.0);
        p += n * (rest - dd);
        let vn = dot(v, n);
        var tang = v - n * vn;
        tang *= exp(log(max(1.0 - P.s.z, 1e-6)) * dt * 60.0);
        v = tang + n * max(vn, 0.0);
      }
    }
    if (P.s.w > 0.5 && (p.y < -P.t.w || abs(p.x) > P.t.z)) {
      pos[s] = vec4f(p, 0.0);
      col[s] = vec4f(col[s].rgb, 0.0);
      mt[s] = vec4f(0.0, m.yzw);
      vel[s] = vec4f(v, age);
      return;
    }
  }`;

const SLOW_DECL = /* wgsl */ `
@group(0) @binding(10) var slowTex: texture_2d<f32>;
fn slowCell(c: vec2i) -> f32 {
  if (c.x < 0 || c.y < 0 || c.x >= i32(P.x.x) || c.y >= i32(P.x.y)) { return 0.0; }
  return textureLoad(slowTex, c, 0).r;
}
// brightness 0..1 of the picture at a spot of the picture plane (0 outside its frame), bilinear
fn slowAt(xy: vec2f) -> f32 {
  let g = vec2f((xy.x + P.x.z) / P.y.x, (P.x.w - xy.y) / P.y.x) - 0.5;
  let fl = floor(g);
  let i = vec2i(fl);
  let f = g - fl;
  let a = mix(slowCell(i), slowCell(i + vec2i(1, 0)), f.x);
  let b = mix(slowCell(i + vec2i(0, 1)), slowCell(i + vec2i(1, 1)), f.x);
  return mix(a, b, f.y);
}`;
// extra drag where the picture is bright, and where it gets brighter just below (along gravity): a bright contour holds points the most
const SLOW_STEP = /* wgsl */ `
  {
    let here = slowAt(p.xy);
    let below = slowAt(p.xy + vec2f(0.0, -sign(P.b.z) * P.y.z));
    let edge = clamp((below - here) * 2.0, 0.0, 1.0);
    let hold = max(here, edge) * P.y.y;
    v *= exp(-hold * 14.0 * dt);
    if (P.s.w > 0.5 && (p.y < -P.x.w || abs(p.x) > P.x.z)) {
      pos[s] = vec4f(p, 0.0);
      col[s] = vec4f(col[s].rgb, 0.0);
      mt[s] = vec4f(0.0, m.yzw);
      vel[s] = vec4f(v, age);
      return;
    }
  }`;
const SHAPE_DECL = /* wgsl */ `
@group(0) @binding(9) var shapeTex: texture_2d<f32>;`;
// a spring toward this slot's own point of the shape (slot mod the shape's point count), critically damped; gravity fades out as the pull grows
const SHAPE_FORCE = /* wgsl */ `
  let pull = P.v.x;
  if (pull > 0.0 && P.w.x > 0u) {
    let ti = s % P.w.x;
    let tt = textureLoad(shapeTex, vec2i(i32(ti % P.w.y), i32(ti / P.w.y)), 0).xyz;
    acc.y += P.b.z * pull;
    acc += (tt - p) * (pull * P.v.y * P.v.y);
  }`;
const SHAPE_DAMP = /* wgsl */ `
  if (pull > 0.0) { v *= exp(-2.0 * P.v.y * pull * dt); }`;
/** The integrate step for this combination of a picture wall, a shape to be pulled into and a picture to slow down on. */
export function stepCode(solid: boolean, shape: boolean, slow: boolean, loop = false): string {
  let b = STEP_BODY.replace('//@SWIRL\n', loop ? SWIRL_LOOP : SWIRL);
  b = b.replace('//@DECL', solid ? SOLID_DECL : '').replace('//@FLAT', solid ? SOLID_FLAT : '').replace('//@SOLID', solid ? SOLID_STEP : '');
  b = b.replace('//@SLOWDECL', slow ? SLOW_DECL : '').replace('//@SLOW', slow ? SLOW_STEP : '');
  // periodic: the rest distance on the wall goes with the point's number in the loop, not with the slot it happens to use
  if (loop) b = b.replace('rnd(pcg(s + 12345u), 9u)', 'rnd(pcg(select(s, u32(m.w) - 1u, m.w > 0.5) + 12345u), 9u)');
  return shape ? b.replace('//@SHAPEDECL', SHAPE_DECL).replace('//@SHAPEDAMP', SHAPE_DAMP).replace('//@SHAPE', SHAPE_FORCE) : b.replace('//@SHAPEDECL', '').replace('//@SHAPEDAMP', '').replace('//@SHAPE', '');
}
export const STEP = stepCode(false, false, false);
/** The step with a shape to be pulled into (the shape texture at binding 9). */
export const STEP_SHAPE = stepCode(false, true, false);
export const STEP_SOLID_SHAPE = stepCode(true, true, false);
/** The step with the picture as a solid wall (bindings as STEP plus the field texture at 8). */
export const STEP_SOLID = stepCode(true, false, false);

/** Packs pos + col into 3 u32 per slot (half floats for position and size, 8 bit colour) for the cache. */
export const PACK = /* wgsl */ `
@group(0) @binding(0) var<uniform> N: vec4u;
@group(0) @binding(1) var<storage, read> pos: array<vec4f>;
@group(0) @binding(2) var<storage, read> col: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> out: array<u32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let s = gid.y * (nwg.x * 64u) + gid.x;
  if (s >= N.x) { return; }
  let p = pos[s];
  out[s * 3u] = pack2x16float(p.xy);
  out[s * 3u + 1u] = pack2x16float(vec2f(p.z, p.w));
  out[s * 3u + 2u] = pack4x8unorm(col[s]);
}
`;

export const UNPACK = /* wgsl */ `
@group(0) @binding(0) var<uniform> N: vec4u;
@group(0) @binding(1) var<storage, read_write> pos: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> col: array<vec4f>;
@group(0) @binding(3) var<storage, read> src: array<u32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let s = gid.y * (nwg.x * 64u) + gid.x;
  if (s >= N.x) { return; }
  let a = unpack2x16float(src[s * 3u]);
  let b = unpack2x16float(src[s * 3u + 1u]);
  pos[s] = vec4f(a.x, a.y, b.x, b.y);
  col[s] = unpack4x8unorm(src[s * 3u + 2u]);
}
`;
