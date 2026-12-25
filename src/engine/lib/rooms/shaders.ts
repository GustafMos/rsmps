/**
 * The shaders of the Nested Rooms. Render pipelines only (a live page runs them on WebGL2). Everything moving turns a whole number
 * of times per loop (`wave` / `run`), so the picture loops.
 */
const COMMON = /* wgsl */ `
struct Scene {
  viewProj: mat4x4f,
  level: vec4f,   // where this room stands: offset, scale
  size: vec4f,    // W, H, D, ambient light
  ap: vec4f,      // the screen on the back wall: middle x, y, z of its glow, loop phase 0..1
  apS: vec4f,     // screen width, height, loop seconds
  spill: vec4f,
  key: vec4f,
  keyCol: vec4f,
  eye: vec4f,
  fog: vec4f,
  shadA: mat4x4f, // four soft shadows: x, z, width, strength
  shadB: mat4x4f, // two more
}
struct Obj {
  model: mat4x4f,
  pic: vec4f,  // has a picture, unlit, pixel size, how it is drawn (see PIC)
  tint: vec4f, // colour without a picture; glass strength / screen aspect
  crop: vec4f, // part of the picture used: scale x, y; flipped (width over height of the screen); how solid, 1 = fully
}
@group(0) @binding(0) var<uniform> s: Scene;
@group(0) @binding(1) var<uniform> o: Obj;
const TAU: f32 = 6.28318530718;

fn h21(q: vec2f) -> f32 { var p = fract(q * vec2f(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
fn vn(p: vec2f) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2f(1.0, 0.0)), f.x), mix(h21(i + vec2f(0.0, 1.0)), h21(i + 1.0), f.x), f.y);
}
fn fbm(p: vec2f) -> f32 { return 0.55 * vn(p) + 0.3 * vn(p * 2.13) + 0.15 * vn(p * 4.7); }
fn ss(a: f32, b: f32, x: f32) -> f32 { let t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
fn md(x: f32, y: f32) -> f32 { return x - y * floor(x / y); }
/** \`rate\` radians a second as an angle that comes round with the loop. */
fn wave(rate: f32) -> f32 { return s.ap.w * TAU * round(rate * s.apS.z / TAU); }
/** \`rate\` repeats a second as a shift that comes round with the loop. */
fn run(rate: f32) -> f32 { return fract(s.ap.w * round(rate * s.apS.z)); }
/** A slow wander of noise: round a circle as long as the straight drift would be. */
fn drift(rate: vec2f) -> vec2f {
  let r = length(rate) * s.apS.z / TAU;
  let a = s.ap.w * TAU;
  return r * vec2f(sin(a), 1.0 - cos(a));
}
fn shadow(i: i32) -> vec4f { if (i < 4) { return s.shadA[i]; } return s.shadB[i - 4]; }

/** Light shared by walls, pictures and figures: corner shade, one key light, the glow of the next room. */
fn light(c: vec3f, p: vec3f, n: vec3f) -> vec3f {
  var L = s.key.xyz - p; let d2 = dot(L, L); L *= inverseSqrt(d2);
  let key = max(dot(n, L) * 0.7 + 0.3, 0.0) / (1.0 + d2 * 0.07);
  let lit = vec3f(s.size.w) + s.keyCol.xyz * key;
  let ax = 1.0 - abs(n.x); let ay = 1.0 - abs(n.y); let az = 1.0 - abs(n.z);
  var ao = (1.0 - 0.42 * ax * (1.0 - ss(0.0, 0.9, s.size.x * 0.5 - abs(p.x))))
    * (1.0 - 0.45 * ay * (1.0 - ss(0.0, 0.8, min(p.y, s.size.y - p.y))))
    * (1.0 - 0.42 * az * (1.0 - ss(0.0, 1.0, p.z + s.size.z)));
  let S = s.ap.xyz - p; let sd = length(S); let sn = S / max(sd, 0.001);
  let front = ss(-0.02, 0.5, -sn.z);
  let sp = front * max(dot(n, sn) * 0.8 + 0.2, 0.0) / (1.0 + sd * sd * 0.55);
  // the pool of light the screen throws on the floor
  let fz = p.z + s.size.z;
  let pool = step(0.5, n.y) * step(p.y, 0.06) * ss(s.apS.x * 0.5 + fz * 0.45, s.apS.x * 0.15, abs(p.x - s.ap.x)) * exp(-fz * 0.55) * step(0.0, fz);
  for (var i = 0; i < 6; i++) {
    let sh = shadow(i);
    if (sh.w <= 0.0) { continue; }
    let q = (p.xz - sh.xy) / vec2f(sh.z, sh.z * 0.55);
    ao *= 1.0 - exp(-dot(q, q) * 1.6) * sh.w * (1.0 - ss(0.02, 0.35, p.y)) * step(0.5, n.y);
  }
  return c * lit * ao + s.spill.xyz * (sp * 0.55 + pool * 0.6) * (0.35 + c * 0.65);
}
`;

export const ROOM = COMMON + /* wgsl */ `
struct V {
  @builtin(position) pos: vec4f,
  @location(0) p: vec3f,
  @location(1) n: vec3f,
  @location(2) uv: vec2f,
  @location(3) a: vec3f,
  @location(4) b: vec3f,
  @location(5) k: vec2f,
}
@vertex fn vs(@location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f, @location(3) a: vec3f, @location(4) b: vec3f, @location(5) k: vec2f) -> V {
  let p = (o.model * vec4f(position, 1.0)).xyz;
  var v: V;
  v.pos = s.viewProj * vec4f(s.level.xyz + p * s.level.w, 1.0);
  v.p = p;
  v.n = (o.model * vec4f(normal, 0.0)).xyz;
  v.uv = uv; v.a = a; v.b = b; v.k = k;
  return v;
}
@fragment fn fs(v: V, @builtin(front_facing) facing: bool) -> @location(0) vec4f {
  let k = i32(v.k.x + 0.5); let sz = v.k.y; let u = v.uv; let p = v.p;
  var n = normalize(v.n); if (!facing) { n = -n; }
  let vA = v.a; let vB = v.b;
  var c = vA; var emis = 0.0;
  if (k == 1) { let q = floor(u / sz); c = select(vB, vA, md(q.x + q.y, 2.0) < 0.5); }
  else if (k == 2) { c = select(vB, vA, fract(u.x / sz) < 0.5); }
  else if (k == 3) {
    let q = p.xz - vec2f(0.0, -s.size.z * 0.55);
    c = select(vB, vA, fract(length(q) / sz - atan2(q.y, q.x) / TAU * 2.0 - run(0.12)) < 0.5);
    c *= 0.9 + 0.18 * vn(u * 38.0);
  }
  else if (k == 4) { let q = fract(u / sz); c = mix(vB, vA * (0.93 + 0.12 * h21(floor(u / sz))), step(0.035, q.x) * step(0.035, q.y)); }
  else if (k == 5) { c = mix(vA, vB, ss(0.35, 0.7, vn(u * sz))) * (0.82 + 0.3 * vn(u * 55.0)); }
  else if (k == 6) {
    let w = sin(u.x * 5.0 + wave(1.6) + vn(u * 2.0) * 4.0) * sin(u.y * 7.0 - wave(1.3) + vn(u * 3.0 + drift(vec2f(0.3, 0.0))) * 3.0);
    c = mix(vA, vB, ss(0.25, 0.95, abs(w))); n = normalize(n + vec3f(w * 0.2, 0.0, w * 0.2));
  }
  else if (k == 7) {
    c = vA * (0.8 + 0.35 * vn(u * 40.0));
    let dash = step(abs(p.x), 0.07) * step(fract(p.z / 1.1 + run(0.9)), 0.55);
    let edge = step(abs(abs(p.x) - s.size.x * 0.36), 0.05);
    c = mix(c, vB, max(dash, edge));
  }
  else if (k == 8) {
    let cl = ss(0.45, 0.82, fbm(vec2f(u.x * 0.7 * sz, u.y * 1.5 * sz) + drift(vec2f(0.03, 0.0))));
    c = mix(mix(vA, vA * 0.72 + 0.3, 1.0 - clamp(p.y / s.size.y, 0.0, 1.0)), vB, cl); emis = 0.75;
  }
  else if (k == 9) {
    let g = u * 14.0; let i = floor(g); let h = h21(i);
    let st = step(0.93, h) * ss(0.22, 0.02, length(fract(g) - 0.5 - (vec2f(h21(i + 3.0), h21(i + 7.0)) - 0.5) * 0.5));
    c = vA + vB * st * (0.6 + 0.6 * sin(wave(2.0) + h * 90.0)) + vB * 0.05 * fbm(u * 1.3); emis = 1.0;
  }
  else if (k == 10) {
    let q = u * sz; let e = 0.04; let h0 = fbm(q);
    var g = vec2f(fbm(q + vec2f(e, 0.0)) - h0, fbm(q + vec2f(0.0, e)) - h0) / e;
    let q2 = q * 3.1; let h1 = vn(q2);
    g += 0.35 * vec2f(vn(q2 + vec2f(e, 0.0)) - h1, vn(q2 + vec2f(0.0, e)) - h1) / e;
    var t = vec3f(1.0, 0.0, 0.0); if (abs(n.y) < 0.5) { t = normalize(cross(vec3f(0.0, 1.0, 0.0), n)); }
    let bt = cross(n, t);
    n = normalize(n + (t * g.x + bt * g.y) * 0.75);
    let R = reflect(-normalize(s.eye.xyz - p), n);
    let sp = pow(max(dot(R, normalize(s.key.xyz - p)), 0.0), 9.0);
    let sp2 = pow(max(dot(R, normalize(vec3f(-0.7, 0.4, 0.3))), 0.0), 14.0);
    c = mix(vB, vA, ss(-0.5, 0.8, R.y + R.x * 0.5));
    c += vec3f(1.0, 0.9, 0.6) * sp * 0.9 + vec3f(1.0, 0.15, 0.05) * sp2 * 0.9; emis = 0.55;
  }
  else if (k == 11) {
    let q = vec2f(u.x + u.y, u.x - u.y) / sz; let f = fract(q) - 0.5;
    var t = vec3f(1.0, 0.0, 0.0); if (abs(n.x) > 0.5) { t = vec3f(0.0, 0.0, 1.0); }
    let bt = cross(n, t); let g = vec2f(f.x + f.y, f.x - f.y);
    n = normalize(n + (t * g.x + bt * g.y) * 0.9);
    c = vA * (0.6 + 0.4 * ss(0.5, 0.4, max(abs(f.x), abs(f.y))));
    c = mix(c, vB, ss(0.1, 0.05, length(vec2f(0.5) - abs(f))));
  }
  else if (k == 12) {
    let pl = floor(u.x / sz); let gr = vn(vec2f(u.x * 26.0 + pl * 7.0, u.y * 2.2 + vn(u * 3.0) * 2.0));
    c = mix(vA, vB, gr) * (0.85 + 0.25 * h21(vec2f(pl, 1.0))) * (0.55 + 0.45 * step(0.04, fract(u.x / sz)));
  }
  else if (k == 13) { emis = 1.0; c = vA * (0.94 + 0.06 * sin(wave(7.0) + u.x * 3.0)); }
  else if (k == 14) {
    let R = reflect(-normalize(s.eye.xyz - p), n);
    let band = sin(R.y * 7.0 + vn(R.xz * 3.0 + p.xy) * 2.0);
    c = mix(vA, vB, ss(-0.3, 0.5, band)); c += pow(max(dot(R, normalize(s.key.xyz - p)), 0.0), 24.0); emis = 0.7;
  }
  else if (k == 15) { c = mix(vA, vB, fbm(u * sz)) * (0.65 + 0.7 * vn(u * vec2f(60.0, 23.0))); }
  else if (k == 16) {
    let h = fbm(u * 1.7); let g = u * 1.4; let i = floor(g);
    let f = fract(g) - 0.5 - (vec2f(h21(i), h21(i + 5.0)) - 0.5) * 0.4;
    let r = 0.12 + 0.22 * h21(i + 9.0); let d = length(f);
    let cr = step(0.35, h21(i + 2.0)) * (ss(r, r * 0.6, d) * -0.35 + ss(0.06, 0.0, abs(d - r)) * 0.4 * sign(f.y));
    c = vA * (0.7 + 0.5 * h + cr);
  }
  else if (k == 17) { let g = abs(fract(u / sz) - 0.5); let l = ss(0.47, 0.49, max(g.x, g.y)); c = mix(vA, vB, l); emis = l * 0.9; }
  else if (k == 18) { c = select(vB, vA, fract(atan2(u.y, u.x) / TAU * sz + run(0.02)) < 0.5); emis = 0.7; }
  else if (k == 19) {
    let q = floor(u / sz); let h = h21(q);
    c = mix(vA, vB, step(0.82, h)) * (0.85 + 0.15 * step(0.12, fract(u.x / sz)) * step(0.12, fract(u.y / sz)));
    if (h > 0.97) { c = vec3f(1.0, 0.85, 0.1); emis = step(0.0, sin(wave(3.0) + h * 400.0)); }
  }
  else if (k == 20) { c = select(vB, vA, fract(u.y / sz) < 0.5); }
  else if (k == 21) { c = mix(vA, vB, vn(u * sz * 9.0)) * (0.75 + 0.5 * vn(u * 70.0)); }
  else if (k == 22) { c = mix(vA, vB, ss(0.3, 0.75, fbm(u * 0.6 * sz + drift(vec2f(0.08, -0.05))))); emis = 0.6; }
  return vec4f(mix(light(c, p, n), c, emis), 1.0) * o.crop.w;
}
`;

/**
 * Flat things with a picture: wall pictures, titles, figures, the big face. o.pic.w: 0 = a wall picture (tint until it is here),
 * 1 = a cut-out (nothing until it is here), 2 = the face (a hole where the screen is, cut to the room).
 */
export const PIC = COMMON + /* wgsl */ `
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var map: texture_2d<f32>;
struct V { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f }
/** A unit square, x -0.5..0.5 and y -0.5..0.5, uv up. */
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  var at = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  let q = at[i];
  let p = (o.model * vec4f(q - 0.5, 0.0, 1.0)).xyz;
  var v: V;
  v.pos = s.viewProj * vec4f(s.level.xyz + p * s.level.w, 1.0);
  v.p = p;
  v.n = normalize((o.model * vec4f(0.0, 0.0, 1.0, 0.0)).xyz);
  v.uv = q;
  return v;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  var uv = v.uv;
  if (o.crop.z > 0.5) { uv.x = 1.0 - uv.x; }
  uv = (uv - 0.5) * o.crop.xy + 0.5;
  if (o.pic.z > 0.0) { uv = (floor(uv * o.pic.z) + 0.5) / o.pic.z; }
  let got = textureSample(map, smp, vec2f(uv.x, 1.0 - uv.y));
  var t = vec4f(got.rgb / max(got.a, 0.001), got.a);
  // a wall picture comes up out of its plain colour (pic.x 0..1)
  if (o.pic.x < 1.0 && o.pic.w < 0.5) { t = vec4f(mix(o.tint.xyz, t.rgb, o.pic.x * step(0.42, t.a)), 1.0); }
  if (t.a < 0.42) { discard; }
  if (o.pic.w > 1.5) {
    let h = abs(v.p.xy - s.ap.xy) / (s.apS.xy * 0.5);
    if (pow(h.x, 2.3) + pow(h.y, 2.3) < 1.0 || abs(v.p.x) > s.size.x * 0.5 || v.p.y > s.size.y || v.p.y < 0.0) { discard; }
  }
  // (premultiplied: only the soft pipeline blends, and the cut edge stays where it is, so no halo)
  return vec4f(mix(light(t.rgb, v.p, normalize(v.n)) * 1.04, t.rgb, o.pic.y), 1.0) * o.crop.w;
}
`;

/** The glass of a screen, bulging over the front of the room behind it. tint.x = strength, tint.y = a shift of the rolling line. */
export const GLASS = COMMON + /* wgsl */ `
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  var at = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  let q = (vec2f(f32(i / 6u % 24u), f32(i / 144u)) + at[i % 6u]) / vec2f(24.0, 18.0);
  let c = q * 2.0 - 1.0;
  let bulge = min(s.size.x, s.size.y) * 0.035;
  let p = vec3f(c.x * s.size.x * 0.5, q.y * s.size.y, 0.001 + bulge * (1.0 - c.x * c.x) * (1.0 - c.y * c.y));
  var v: V;
  v.pos = s.viewProj * vec4f(s.level.xyz + p * s.level.w, 1.0);
  v.uv = q;
  return v;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let q = v.uv * 2.0 - 1.0; let k = o.tint.x;
  let edge = pow(max(abs(q.x), abs(q.y)), 5.0) * 0.6 + pow(length(q) / 1.414, 4.0) * 0.5;
  let scan = 0.5 + 0.5 * sin(v.uv.y * 420.0);
  let sheen = ss(0.16, 0.0, abs(q.x * 0.55 + q.y - 0.62)) * 0.13 + ss(0.05, 0.0, abs(q.x * 0.55 + q.y - 0.3)) * 0.07;
  let roll = ss(0.09, 0.0, abs(fract(v.uv.y * 0.7 - run(0.154) - o.tint.y) - 0.5)) * 0.04;
  let dark = (edge * 0.55 + scan * 0.09) * k;
  let glint = vec3f(0.85, 0.93, 1.0) * (sheen + roll) * k;
  let a = clamp(dark + sheen * k + roll * k, 0.0, 0.9);
  // the glint as it is, over what is behind darkened by the rest
  return vec4f(min(glint, vec3f(a)), a);
}
`;

/** The set you sit in front of: tint.xyz = its frame, crop.xy = width and height in room units, crop.z = picture aspect. */
export const SCREEN = COMMON + /* wgsl */ `
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var map: texture_2d<f32>;
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  var at = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  let q = at[i];
  let p = (o.model * vec4f(q - 0.5, 0.0, 1.0)).xyz;
  var v: V;
  v.pos = s.viewProj * vec4f(s.level.xyz + p * s.level.w, 1.0);
  v.uv = q;
  return v;
}
fn box(p: vec2f, b: vec2f, r: f32) -> f32 { let q = abs(p) - b + r; return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r; }
@fragment fn fs(v: V) -> @location(0) vec4f {
  let size = o.crop.xy;
  let p = (v.uv - 0.5) * size; let m = min(size.x, size.y);
  let inner = size * 0.5 - m * 0.045;
  let q = p / (inner * 2.0); let sa = inner.x / inner.y; let ta = o.crop.z;
  var k = vec2f(1.0, ta / sa); if (sa > ta) { k = vec2f(sa / ta, 1.0); }
  let uv = q * k + 0.5;
  let got = textureSample(map, smp, vec2f(uv.x, 1.0 - uv.y));
  let outer = box(p, size * 0.5, m * 0.09);
  if (outer > 0.0) { discard; }
  var c = o.tint.xyz * (1.05 - 0.3 * ss(-m * 0.03, 0.0, outer));
  if (box(p, inner, m * 0.07) < 0.0) {
    c = vec3f(0.02);
    if (uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) { c = select(vec3f(0.08), got.rgb, o.pic.x > 0.5); }
    c *= 0.94 + 0.06 * sin(v.uv.y * size.y * 260.0);
    c *= 1.0 - 0.25 * pow(length(q) * 1.5, 4.0);
    c += ss(0.12, 0.0, abs(q.x * 0.6 + q.y - 0.34)) * 0.05;
    c += o.pic.y * 0.12;
  }
  return vec4f(c, 1.0) * o.crop.w;
}
`;

/** The last pass: ripple and colour split just past the glass, speed streaks, vignette, grain. */
export const POST = /* wgsl */ `
struct U { a: vec4f, b: vec4f }  // rip, rip age, speed, aspect | vignette, grain, grain seed, streak shift
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@group(0) @binding(3) var map: texture_2d<f32>;
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  var v: V;
  v.pos = vec4f(p * 2.0 - 1.0, 0.0, 1.0);
  v.uv = vec2f(p.x, p.y);
  return v;
}
fn at(uv: vec2f) -> vec3f { return textureSampleLevel(map, smp, vec2f(uv.x, 1.0 - uv.y), 0.0).rgb; }
@fragment fn fs(v: V) -> @location(0) vec4f {
  let rip = u.a.x; let spd = u.a.z;
  let q = v.uv - 0.5; let a = q * vec2f(u.a.w, 1.0); let r = length(a); var uv = v.uv; let dir = q / max(length(q), 0.001);
  let front = u.a.y * 1.5; let w = sin((r - front) * 38.0) * exp(-pow((r - front) * 7.0, 2.0)) * rip;
  uv -= dir * w * 0.022;
  let ca = dir * (rip * 0.012 + spd * 0.006) * r;
  var c = vec3f(at(uv + ca).r, at(uv).g, at(uv - ca).b);
  if (spd > 0.06) {
    let k = smoothstep(0.06, 0.6, spd); var acc = c;
    for (var i = 1; i < 6; i++) { acc += at(vec2f(0.5) + (uv - 0.5) * (1.0 - f32(i) * 0.016 * spd * smoothstep(0.1, 0.6, r))); }
    c = mix(c, acc / 6.0, k);
    let an = atan2(a.y, a.x) * 60.0 / 6.2832;
    let st = step(0.88, fract(sin(floor(an) * 91.7) * 437.5)) * smoothstep(0.25, 0.7, r) * fract(sin(floor(an) * 13.1) * 71.3 + r * 1.5 - u.b.w);
    c += st * k * 0.22;
  }
  c *= 1.0 - 0.16 * u.b.x * pow(length(q) * 1.35, 3.0);
  c += (fract(sin(dot(v.uv * vec2f(913.0, 577.0) + u.b.z, vec2f(12.9898, 78.233))) * 43758.5) - 0.5) * 0.022 * u.b.y;
  return vec4f(c, 1.0);
}
`;
