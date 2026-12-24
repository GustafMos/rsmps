/**
 * The Endless Road's shaders. One uniform block for the frame, one for the thing drawn. Everything stays inside what a WebGL2
 * device can do, so a live web page runs them.
 */
export const GLOBAL_FLOATS = 16 + 4 * 24;

export const HEAD = /* wgsl */ `
struct G {
  vp: mat4x4f,
  eye: vec4f,     // w: the loop as an angle
  bend: vec4f,    // driven, sideways bend, hill height, road drop
  hill: vec4f,    // hill wave, thermal, night, brake
  fog: vec4f,     // colour, fog near
  sun: vec4f,     // sun light colour, fog far
  amb: vec4f,     // shade colour, tan of half the view's height
  top: vec4f,     // sky top, stars
  hor: vec4f,     // horizon, clouds
  cloudC: vec4f,  // cloud colour, cloud drift
  ridgeC: vec4f,  // hills colour, hills height
  sunC: vec4f,    // sun disc colour, sun size
  sunP: vec4f,    // sun place, turn of the hills, metres after which the road repeats
  camR: vec4f,    // camera right, aspect
  camU: vec4f,    // camera up, picture shift x
  camF: vec4f,    // camera forward, picture shift y
  a1: vec4f, a2: vec4f, a3: vec4f, a4: vec4f,   // ground of this stretch: two field colours, road, lines; w: kind, night
  b1: vec4f, b2: vec4f, b3: vec4f, b4: vec4f,   // and of the next
  edge: vec4f,    // where the next ground starts, dash length, stripe length, kerb length
}
@group(0) @binding(0) var<uniform> g: G;
fn h21(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(41.3, 289.1))) * 43758.5); }
fn bend(w: vec3f) -> vec3f {
  let d = max(0.0, -w.z - 4.0);
  let k = g.hill.x;
  let a = (g.bend.x + d) * k;
  return vec3f(w.x + g.bend.y * d * d, w.y + g.bend.z * (sin(a) - sin(g.bend.x * k) - cos(g.bend.x * k) * k * d) - g.bend.w * d * d, w.z);
}
fn thermal(c: vec3f) -> vec3f {
  let l = dot(c, vec3f(0.3, 0.59, 0.11));
  var t = mix(vec3f(0.28, 0.0, 0.04), vec3f(0.92, 0.07, 0.02), smoothstep(0.04, 0.36, l));
  t = mix(t, vec3f(1.0, 0.5, 0.0), smoothstep(0.36, 0.58, l));
  return mix(t, vec3f(1.0, 0.93, 0.08), smoothstep(0.56, 0.86, l));
}
fn finish(c: vec3f, dist: f32) -> vec3f {
  let o = mix(c, thermal(c), g.hill.y);
  return mix(o, g.fog.rgb, smoothstep(g.fog.w, g.sun.w, dist));
}
fn clip(p: vec3f) -> vec4f { return g.vp * vec4f(p, 1.0); }
`;

export const SKY = HEAD + /* wgsl */ `
struct V { @builtin(position) pos: vec4f, @location(0) ndc: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  return V(vec4f(p, 1.0, 1.0), p);
}
// (whole numbers: a phone's sine is too rough and drew the hills as stairs)
fn h11(p: f32) -> f32 {
  var h = bitcast<u32>(i32(p)) * 1597334673u;
  h = (h ^ (h >> 16u)) * 2246822519u;
  return f32((h ^ (h >> 13u)) >> 8u) / 16777216.0;
}
fn n1(x: f32) -> f32 { let i = floor(x); var f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h11(i), h11(i + 1.0), f); }
fn ridgeAt(az: f32, h: f32) -> f32 { return h * (0.35 + n1(az * 7.0) * 0.8 + n1(az * 23.0 + 4.0) * 0.28) * (0.45 + 0.55 * smoothstep(0.05, 0.5, abs(az))) - 0.03; }
fn n2(p: vec2f) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2f(1.0, 0.0)), f.x), mix(h21(i + vec2f(0.0, 1.0)), h21(i + vec2f(1.0, 1.0)), f.x), f.y);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let q0 = v.ndc - vec2f(g.camU.w, g.camF.w);
  let d = normalize(g.camF.xyz + g.camR.xyz * (q0.x * g.amb.w * g.camR.w) + g.camU.xyz * (q0.y * g.amb.w));
  let el = d.y;
  let az = atan2(d.x, -d.z);
  let t = clamp(el * 2.3, 0.0, 1.0);
  let mid = mix(g.hor.rgb, g.top.rgb, 0.42);
  var c = select(mix(mid, g.top.rgb, (t - 0.35) / 0.65), mix(g.hor.rgb, mid, t / 0.35), t < 0.35);
  let size = g.sunC.w;
  let sd = vec2f((az - g.sunP.x) * cos(el), el - g.sunP.y);
  if (size > 0.001) {
    let r = length(sd);
    c += g.sunC.rgb * pow(max(0.0, 1.0 - r / (size * 4.5)), 2.0) * 0.5;
    var disc = smoothstep(size, size - 0.004, r);
    let stripe = step(0.28, fract(sd.y / size * 4.2));
    disc *= mix(1.0, stripe, step(sd.y, -0.1 * size));
    c = mix(c, g.sunC.rgb, disc);
  }
  if (g.top.w > 0.0 && el > 0.02) {
    let gr = vec2f(az * 90.0, el * 110.0);
    let id = floor(gr); let h = h21(id);
    let s = step(0.955, h) * smoothstep(0.42, 0.0, length(fract(gr) - 0.5)) * (0.6 + 0.4 * sin(g.eye.w * 3.0 + h * 90.0));
    c += vec3f(s) * g.top.w * smoothstep(0.02, 0.2, el);
  }
  if (g.hor.w > 0.0 && el > 0.0) {
    let q = vec2f(az * 2.2 + g.cloudC.w, el * 11.0);
    let n = n2(q * vec2f(1.6, 0.9)) * 0.55 + n2(q * 3.7 + 7.0) * 0.3 + n2(q * 9.1) * 0.15;
    let m = smoothstep(0.52, 0.78, n) * smoothstep(0.01, 0.08, el) * smoothstep(0.55, 0.15, el);
    c = mix(c, g.cloudC.rgb, clamp(m * g.hor.w, 0.0, 0.92));
  }
  let a2 = az + g.sunP.z;
  let soft = max(0.002, fwidth(el));
  let far = ridgeAt(a2 + 3.0, g.ridgeC.w * 1.45) + 0.006;
  c = mix(c, mix(g.ridgeC.rgb, g.hor.rgb, 0.55), smoothstep(far + soft, far - soft, el));
  let near = ridgeAt(a2, g.ridgeC.w);
  c = mix(c, mix(g.ridgeC.rgb, g.fog.rgb, smoothstep(near, -0.02, el)), smoothstep(near + soft, near - soft, el));
  c += (h21(v.pos.xy) - 0.5) / 160.0;
  return vec4f(c, 1.0);
}
`;

export const GROUND = HEAD + /* wgsl */ `
struct V { @builtin(position) pos: vec4f, @location(0) p: vec2f, @location(1) d: f32, @location(2) rel: f32 }
@vertex fn vs(@location(0) a: vec3f) -> V {
  let w = bend(a);
  let c = clip(w);
  return V(c, vec2f(a.x, g.bend.x - a.z), c.w, -a.z);
}
fn band(x: f32, c: f32, w: f32, f: f32) -> f32 { return smoothstep(w + f, w - f, abs(x - c)); }
fn land(p: vec2f, rel: f32, fw: vec2f, g1: vec4f, g2: vec4f, roadC: vec4f, lineC: vec4f) -> vec3f {
  let x = p.x; let s = p.y - floor(p.y / g.sunP.w) * g.sunP.w; let ax = abs(x);
  let kind = g1.w; let night = g2.w;
  var road = roadC.rgb;
  var line = lineC.rgb;
  var c: vec3f;
  if (kind < 0.5 || kind > 2.5) {
    c = mix(g1.rgb, g2.rgb, step(0.5, fract(s / g.edge.z + h21(vec2f(floor(x / 11.0), 0.0)) * 0.5)));
    c *= 0.93 + 0.14 * h21(floor(vec2f(x, s) / 3.0));
  } else if (kind < 1.5) {
    let n = (x + 7.5) / 15.0;
    let k = floor(n - floor(n / 5.0) * 5.0);
    if (k < 0.5) { c = vec3f(0.95, 0.69, 0.05); } else if (k < 1.5) { c = vec3f(0.08, 0.2, 0.66); } else if (k < 2.5) { c = vec3f(0.3, 0.62, 0.18); } else if (k < 3.5) { c = vec3f(0.68, 0.09, 0.09); } else { c = vec3f(0.95, 0.94, 0.9); }
    road = c * 0.82; line = vec3f(1.0);
  } else {
    let q = vec2f(x, s) / 13.0; let id = floor(q); let f = fract(q) - 0.5;
    let h = h21(id); let o = (vec2f(h21(id + 7.0), h21(id + 3.0)) - 0.5) * 0.4;
    let r = length(f - o); let big = 0.12 + 0.22 * h;
    c = g1.rgb * (0.9 + 0.2 * h21(floor(vec2f(x, s))));
    c = mix(c, g1.rgb * 0.55, smoothstep(big, big - 0.05, r) * step(0.25, h));
    c = mix(c, g2.rgb * 1.35, smoothstep(0.04, 0.0, abs(r - big - 0.01)) * step(0.25, h));
  }
  let fx = fw.x * 0.8;
  let shoulder = band(ax, 0.0, 8.6, fx); let asphalt = band(ax, 0.0, 7.3, fx);
  c = mix(c, mix(road, c, 0.45) * 1.12, shoulder);
  var a = road * (0.94 + 0.12 * h21(floor(vec2f(x * 3.0, s * 1.5))));
  if (kind > 0.5 && kind < 1.5) { a = c * 0.8; }
  a *= 1.0 + 0.07 * band(ax, 2.6, 0.9, fx);
  c = mix(c, a, asphalt);
  // far away the dashes melt into their average instead of flickering
  let q = fract(s / g.edge.y);
  let dash = mix(step(q, 0.5), 0.5, smoothstep(g.edge.y * 0.2, g.edge.y * 0.6, fw.y));
  var l = band(ax, 2.35, 0.09, fx) * dash + band(ax, 6.85, 0.14, fx);
  if (kind > 2.5) {
    l = band(x, 0.0, 0.45, fx) * step(fract(s / (g.edge.y * 2.0)), 0.55) + band(ax, 6.6, 0.2, fx) + band((x + 0.6) - floor((x + 0.6) / 1.2) * 1.2 - 0.6, 0.0, 0.3, fx) * step(ax, 6.0) * step(fract(s / (g.edge.z * 8.0)), 0.047);
  }
  c = mix(c, line, clamp(l, 0.0, 1.0));
  let kerb = band(ax, 7.55, 0.25, fx);
  let stripe = mix(step(0.5, fract(s / g.edge.w)), 0.5, smoothstep(g.edge.w * 0.2, g.edge.w * 0.6, fw.y));
  c = mix(c, mix(vec3f(0.92), line, stripe), kerb * 0.8);
  let lit = c * min(g.amb.rgb + g.sun.rgb * 0.55, vec3f(1.08));
  let glow = c * (1.0 + clamp(l, 0.0, 1.0) * 0.3);
  c = mix(lit * 1.05, glow * 0.85, night * 0.65);
  c += night * vec3f(1.0, 0.9, 0.65) * 0.09 * smoothstep(40.0, 4.0, rel) * smoothstep(6.0, 0.0, ax);
  return c;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let fw = fwidth(v.p);
  let k = smoothstep(g.edge.x - 14.0, g.edge.x + 14.0, v.p.y + sin(v.p.x * 0.09) * 9.0);
  let a = land(v.p, v.rel, fw, g.a1, g.a2, g.a3, g.a4);
  let b = land(v.p, v.rel, fw, g.b1, g.b2, g.b3, g.b4);
  return vec4f(finish(mix(a, b, k), v.d), 1.0);
}
`;

const SOLID_V = /* wgsl */ `
struct V { @builtin(position) pos: vec4f, @location(0) col: vec3f, @location(1) world: vec3f, @location(2) d: f32, @location(3) glow: f32 }
fn placed(p: vec3f, a: vec4f, b: vec4f, c: vec4f) -> vec3f { let q = vec4f(p, 1.0); return vec3f(dot(a, q), dot(b, q), dot(c, q)); }
fn facing(w: vec3f) -> vec3f {
  let n = normalize(cross(dpdx(w), dpdy(w)));
  return select(-n, n, dot(n, g.eye.xyz - w) > 0.0);
}
const SUNDIR = vec3f(0.4040, 0.8081, 0.4546);
`;

export const SOLID = HEAD + SOLID_V + /* wgsl */ `
@vertex fn vs(@location(0) p: vec3f, @location(1) col: vec3f, @location(2) glow: f32, @location(3) a: vec4f, @location(4) b: vec4f, @location(5) c: vec4f) -> V {
  let w = placed(p, a, b, c);
  let q = clip(bend(w));
  return V(q, col, w, q.w, glow);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let n = facing(v.world);
  let l = max(dot(n, SUNDIR), 0.0);
  var c = v.col * (g.amb.rgb + g.sun.rgb * l + n.y * 0.08);
  let k = select(v.glow * g.hill.z, 1.0, v.glow > 1.5);
  c = mix(c, v.col * 1.25, k);
  return vec4f(finish(c, v.d * (1.0 - k * 0.45)), 1.0);
}
`;

export const PAINT = HEAD + SOLID_V + /* wgsl */ `
@vertex fn vs(@location(0) p: vec3f, @location(1) col: vec3f, @location(2) glow: f32, @location(3) a: vec4f, @location(4) b: vec4f, @location(5) c: vec4f) -> V {
  let w = placed(p, a, b, c);
  let q = clip(w);
  return V(q, col, w, q.w, glow);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let n = facing(v.world);
  let e = normalize(g.eye.xyz - v.world);
  let r = reflect(-e, n);
  let fr = pow(1.0 - max(dot(n, e), 0.0), 3.0);
  let l = max(dot(n, SUNDIR), 0.0);
  let f = v.glow;
  var c = v.col * (min(g.amb.rgb * 1.05 + g.sun.rgb * l * 0.75, vec3f(1.15)) + 0.16);
  var env = mix(vec3f(0.08, 0.05, 0.1), g.hor.rgb, smoothstep(-0.12, 0.02, r.y));
  env = mix(env, g.top.rgb, smoothstep(0.05, 0.7, r.y));
  env += vec3f(1.0) * smoothstep(0.05, 0.0, abs(r.y - 0.16)) * 0.55;
  var gl = 0.0;
  if (f > 4.5) { gl = 0.6; } else if (f > 3.5) { gl = 0.55; } else if (f > 0.5 && f < 1.5) { gl = 0.12; }
  c = mix(c, env, clamp(gl + fr * 0.5 * step(0.5, f), 0.0, 0.85));
  if (f > 0.5) { c += vec3f(1.0) * pow(max(dot(r, SUNDIR), 0.0), 40.0) * 0.5; }
  let night = g.hill.z; let brake = g.hill.w;
  if (f > 1.5 && f < 2.5) { c = v.col * (0.75 + night * 0.2 + brake * 0.9) + vec3f(brake * 0.35, brake * 0.12, 0.0); }
  if (f > 2.5 && f < 3.5) { c = mix(v.col, vec3f(1.0, 0.97, 0.85), 0.4 + night * 0.6); }
  c = mix(c, thermal(c), g.hill.y * 0.25);
  return vec4f(c, 1.0);
}
`;

/** A picture on a screen, a sign or the number plate: a strip of six quads placed by three matrix rows. */
export const PICTURE = HEAD + /* wgsl */ `
struct D { m0: vec4f, m1: vec4f, m2: vec4f, rect: vec4f, rect2: vec4f, p: vec4f }  // p: wipe, bent, fogged, brighten
@group(0) @binding(1) var<uniform> u: D;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var map: texture_2d<f32>;
@group(0) @binding(4) var map2: texture_2d<f32>;
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) d: f32 }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  var corner = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  let c = corner[i % 6u];
  let t = vec2f((f32(i / 6u) + c.x) / 6.0, c.y);
  let q = vec4f(t.x - 0.5, t.y - 0.5, 0.0, 1.0);
  var w = vec3f(dot(u.m0, q), dot(u.m1, q), dot(u.m2, q));
  if (u.p.y > 0.5) { w = bend(w); }
  let o = clip(w);
  return V(o, vec2f(t.x, 1.0 - t.y), o.w);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let one = textureSample(map, smp, u.rect.xy + v.uv * u.rect.zw);
  let two = textureSample(map2, smp, u.rect2.xy + v.uv * u.rect2.zw);
  let e = step(1.0 - u.p.x * 1.3, v.uv.x * 0.8 + v.uv.y * 0.3 + 0.06 * sin((1.0 - v.uv.y) * 24.0));
  var o = mix(one.rgb, two.rgb, e * step(0.001, u.p.x)) * u.p.w;
  if (u.p.z > 0.5) {
    o = mix(o, thermal(o), g.hill.y * 0.55);
    o = mix(o, g.fog.rgb, smoothstep(g.fog.w * 1.6, g.sun.w * 1.15, v.d) * 0.92);
  }
  return vec4f(o, 1.0);
}
`;

/** Soft things laid over the rest: shadow (0), lamp beam (1), tail glow (2), exhaust puff (3), speed streak (4), tyre mark (5). */
export const SOFT = HEAD + /* wgsl */ `
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) col: vec4f, @location(2) kind: f32 }
@vertex fn vs(@builtin(vertex_index) i: u32, @location(0) a: vec4f, @location(1) b: vec4f, @location(2) col: vec4f) -> V {
  var corner = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  let c = corner[i % 6u];
  let q = c - 0.5;
  var w = a.xyz;
  if (a.w < 2.5 || a.w > 4.5) {
    // flat on the road, turned by b.z
    let f = vec2f(q.x * b.x, -q.y * b.y);
    w += vec3f(f.x * cos(b.z) + f.y * sin(b.z), 0.0, f.y * cos(b.z) - f.x * sin(b.z));
  } else if (a.w < 3.5) {
    w += (g.camR.xyz * q.x + g.camU.xyz * q.y) * b.x;
  } else {
    let along = vec3f(0.0, 0.0, b.y);
    let side = normalize(cross(along, g.eye.xyz - a.xyz));
    w += along * q.y + side * q.x * b.x;
  }
  return V(clip(w), c, col, a.w);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  var a = 1.0;
  let p = v.uv - 0.5;
  if (v.kind < 0.5) {
    let q = abs(p) * vec2f(3.0, 5.2);
    a = smoothstep(0.85, 0.0, length(max(q - vec2f(0.55, 1.6), vec2f(0.0))));
  } else if (v.kind < 1.5) {
    let y = v.uv.y; let x = abs(p.x) * 2.0;
    a = smoothstep(0.25 + y * 0.75, 0.0, x) * smoothstep(1.0, 0.25, y) * smoothstep(0.0, 0.1, y);
  } else if (v.kind < 2.5) {
    a = smoothstep(1.0, 0.0, length(p * 2.0));
    a = a * a;
  } else if (v.kind < 3.5) {
    a = smoothstep(0.5, 0.05, length(p));
  }
  let k = v.col.a * a;
  // lamps add light: no cover
  let cover = select(k, 0.0, (v.kind > 0.5 && v.kind < 2.5) || (v.kind > 3.5 && v.kind < 4.5));
  return vec4f(v.col.rgb * k, cover);
}
`;

/** Composes a road sign (mode 0: title, second line, year) or a number plate (mode 1) from painted words. */
export const SIGN = /* wgsl */ `
struct U { size: vec4f, r0: vec4f, r1: vec4f, r2: vec4f }  // size: width, height, mode, has year
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@group(0) @binding(3) var t0: texture_2d<f32>;
@group(0) @binding(4) var t1: texture_2d<f32>;
@group(0) @binding(5) var t2: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}
fn round_box(p: vec2f, c: vec2f, half: vec2f, r: f32) -> f32 {
  let q = abs(p - c) - half + r;
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
}
fn inside(p: vec2f, r: vec4f) -> vec2f { return (p - r.xy) / max(r.zw, vec2f(1.0)); }
fn ink(t: texture_2d<f32>, uv: vec2f) -> f32 {
  let a = textureSampleLevel(t, smp, uv, 0.0).a;
  return select(0.0, a, all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0)));
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = pos.xy;
  let size = u.size.xy;
  var c: vec3f;
  if (u.size.z < 0.5) {
    c = vec3f(0.059, 0.294, 0.671);
    let line = abs(round_box(p, size * 0.5, size * 0.5 - 14.0, 26.0)) - 4.5;
    c = mix(c, vec3f(1.0), clamp(0.5 - line, 0.0, 1.0));
    c = mix(c, vec3f(1.0), ink(t0, inside(p, u.r0)));
    c = mix(c, vec3f(1.0), ink(t1, inside(p, u.r1)));
    if (u.size.w > 0.5) {
      let badge = round_box(p, u.r2.xy + u.r2.zw * 0.5, u.r2.zw * 0.5 + vec2f(17.0, 6.0), 10.0);
      c = mix(c, vec3f(1.0, 0.839, 0.094), clamp(0.5 - badge, 0.0, 1.0));
      c = mix(c, vec3f(0.067), ink(t2, inside(p, u.r2)));
    }
  } else {
    c = select(vec3f(0.957, 0.957, 0.933), vec3f(0.106, 0.247, 0.62), p.x < 34.0);
    c = mix(c, vec3f(0.08), ink(t0, inside(p, u.r0)));
  }
  return vec4f(c, 1.0);
}
`;
