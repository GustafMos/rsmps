/**
 * Flower Net, the shaders. Everything is drawn in "page units" (a page about 900 high, 390 wide on a phone). Render
 * pipelines only, no vertex or storage buffers, so a live web page runs them (WebGL2).
 */

/** Every uniform block starts with: page width, page height, canvas pixels per unit, seconds that loop. */
const HEAD = /* wgsl */ `
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
fn pix(res: vec4f, p: vec2f, z: f32) -> vec4f { return vec4f(p.x / res.x * 2.0 - 1.0, 1.0 - p.y / res.y * 2.0, z, 1.0); }
fn corner(vi: u32) -> vec2f { return vec2f(f32(vi & 1u), f32(vi >> 1u)); }
`;

const FULL = /* wgsl */ `
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.5, 1.0);
}
`;

/** The flat bright ground; a new colour sweeps over it in a wobbling wave from the bud that opened. */
export const BG = HEAD + FULL + /* wgsl */ `
struct U { res: vec4f, base: vec4f, wave: vec4f, c: vec4f, t: vec4f }
@group(0) @binding(0) var<uniform> u: U;
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = pos.xy / u.res.z;
  let d = p - u.c.xy;
  let a = atan2(d.y, d.x);
  let m = max(u.res.x, u.res.y);
  let wob = (sin(a * 5.0 + u.res.w) * 0.5 + sin(a * 9.0 - 2.0 * u.res.w) * 0.3) * min(u.c.z * 0.12, 38.0);
  let r = length(d) + wob;
  var c = mix(u.base.rgb, u.wave.rgb, smoothstep(u.c.z + 1.5, u.c.z - 1.5, r));
  let ring = smoothstep(34.0, 0.0, abs(r - u.c.z - 26.0)) * (1.0 - smoothstep(m * 0.5, m * 1.1, u.c.z)) * step(1.0, u.c.z);
  c = mix(c, vec3f(1.0), ring * 0.34);
  // wet light: big soft swells under the skin
  let q = p / m;
  let s = sin(q.x * 7.0 + sin(q.y * 5.0 + u.t.x) * 1.6) * sin(q.y * 8.0 - u.t.x + sin(q.x * 4.0) * 1.3);
  c += smoothstep(0.45, 1.0, s) * 0.055;
  c -= smoothstep(0.55, 1.0, -s) * 0.035;
  c += (1.0 - smoothstep(0.0, 0.9, length((p - u.res.xy * vec2f(0.5, 0.45)) / u.res.xy))) * 0.07;
  return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)), 1.0);
}
`;

export const MAX_CORDS = 96;
export const CORD_SEG = 26;

/** Striped cords: one strip each along a bent curve, with a swelling where a bead runs. */
export const CORD = HEAD + /* wgsl */ `
struct U {
  res: vec4f, ground: vec4f,
  p: array<vec4f, ${MAX_CORDS}>, // from, bend point
  q: array<vec4f, ${MAX_CORDS}>, // to, half width, fade to ground
  s: array<vec4f, ${MAX_CORDS}>, // depth from, depth to, swing, bead place
  ca: array<vec4f, ${MAX_CORDS}>,
  cb: array<vec4f, ${MAX_CORDS}>,
}
@group(0) @binding(0) var<uniform> u: U;
struct V { @builtin(position) pos: vec4f, @location(0) s: f32, @location(1) along: f32, @location(2) fade: f32, @location(3) a: vec3f, @location(4) b: vec3f }
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) n: u32) -> V {
  var o: V;
  let p = u.p[n]; let q = u.q[n]; let s = u.s[n];
  let t = f32(vi >> 1u) / ${CORD_SEG}.0;
  let side = f32(vi & 1u) * 2.0 - 1.0;
  let k = 1.0 - t;
  let dir = q.xy - p.xy;
  let len = max(length(dir), 1.0);
  let nrm = vec2f(-dir.y, dir.x) / len;
  var at = p.xy * k * k + p.zw * 2.0 * k * t + q.xy * t * t + nrm * sin(t * 3.14159) * s.z;
  var tg = (p.zw - p.xy) * k + (q.xy - p.zw) * t;
  tg = tg / max(length(tg), 0.001);
  let e = (t - s.w) * 7.0;
  let w = q.z * (0.75 + 0.55 * pow(abs(t * 2.0 - 1.0), 2.2)) * (1.0 + 0.8 * exp(-e * e));
  at += vec2f(-tg.y, tg.x) * w * side;
  o.pos = pix(u.res, at, mix(s.x, s.y, t));
  o.s = side;
  o.along = t * (len + abs(p.z - p.x) * 0.2 + abs(p.w - p.y) * 0.2);
  o.fade = q.w;
  o.a = u.ca[n].rgb;
  o.b = u.cb[n].rgb;
  return o;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let s = v.s;
  let h = sqrt(max(1.0 - s * s, 0.0));
  let st = fract(v.along / 34.0 + s * 0.3 - u.res.w * 2.0 / 6.28318);
  var c = mix(v.a, v.b, smoothstep(0.46, 0.54, st) - smoothstep(0.96, 1.0, st));
  c *= 0.55 + 0.55 * h;
  c += pow(max(1.0 - abs(s + 0.42), 0.0), 9.0) * 0.55;
  c = mix(c, u.ground.rgb, v.fade);
  let a = clamp((1.0 - abs(s)) * 7.0, 0.0, 1.0);
  if (a < 0.02) { discard; }
  return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)) * a, a);
}
`;

export const MAX_BALLS = 128;

/** Glass beads and knots; a bead may carry a picture. */
export const BALL = HEAD + /* wgsl */ `
struct U {
  res: vec4f, ground: vec4f, atlas: vec4f, // columns, rows
  p: array<vec4f, ${MAX_BALLS}>, // middle, depth, radius
  c: array<vec4f, ${MAX_BALLS}>, // colour, picture cell or -1
  f: array<vec4f, ${MAX_BALLS}>, // fade
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(3) var pics: texture_2d<f32>;
struct V { @builtin(position) pos: vec4f, @location(0) v: vec2f, @location(1) c: vec4f, @location(2) f: f32, @location(3) lod: f32 }
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) n: u32) -> V {
  var o: V;
  let p = u.p[n];
  o.v = corner(vi) * 2.0 - 1.0;
  o.c = u.c[n];
  o.f = u.f[n].x;
  o.lod = max(0.0, log2(320.0 * 0.45 / max(1.0, p.w * u.res.z * 2.0)));
  o.pos = pix(u.res, p.xy + o.v * p.w, p.z);
  return o;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let r = length(v.v);
  if (r > 1.0) { discard; }
  let n = vec3f(v.v, sqrt(max(1.0 - r * r, 0.0)));
  var c = v.c.rgb;
  if (v.c.w > -0.5) {
    let i = floor(v.c.w + 0.5);
    let uv = clamp(v.v / (1.0 + n.z * 0.55) * vec2f(0.34, 0.6) + 0.5, vec2f(0.015), vec2f(0.985));
    let f = textureSampleLevel(pics, smp, (vec2f(i % u.atlas.x, floor(i / u.atlas.x)) + uv) / u.atlas.xy, v.lod).rgb;
    c = mix(f, c, smoothstep(0.76, 0.8, r));
  }
  let l = normalize(vec3f(-0.45, -0.6, 0.66));
  c *= 0.66 + 0.48 * (dot(n, l) * 0.5 + 0.5);
  c += pow(max(dot(reflect(-l, n), vec3f(0.0, 0.0, 1.0)), 0.0), 26.0) * 0.8;
  c += pow(1.0 - n.z, 3.0) * u.ground.rgb * 0.55;
  c = mix(c, u.ground.rgb, v.f);
  let a = clamp((1.0 - r) * 14.0, 0.0, 1.0);
  return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)) * a, a);
}
`;

export const PETAL_NU = 9;
export const PETAL_NV = 18;

/** A bud: twelve petals that are one glass eyeball when shut and twelve screens when open. */
export const PETAL = HEAD + /* wgsl */ `
struct U {
  res: vec4f, c: vec4f, // middle, radius, open
  d: vec4f,            // depth, depth per unit, spin, seed
  e: vec4f,            // flatness, dim, blink, highlight
  key: vec4f,          // colour, face picture cell
  ground: vec4f,
  look: vec4f,         // where the eye looks, atlas columns, rows
  pet: array<vec4f, 12>, // base, tip (from the middle)
  wid: array<vec4f, 12>, // width, picture cell
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(3) var pics: texture_2d<f32>;
struct V {
  @builtin(position) pos: vec4f, @location(0) n: vec3f, @location(1) closed: vec2f, @location(2) open: vec2f,
  @location(3) wsk: vec3f, @location(4) o: f32, @location(5) front: f32,
}
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) k: u32) -> V {
  var o: V;
  let w = f32(vi % ${PETAL_NU + 1}u) / ${PETAL_NU}.0 * 2.0 - 1.0;
  let s = f32(vi / ${PETAL_NU + 1}u) / ${PETAL_NV}.0;
  let fk = f32(k);
  let uR = u.c.z;
  let th = (fk + 0.5) / 12.0 * 6.28318 + u.d.z;
  let ph = (1.0 - s) * 3.14159;
  let thw = th + w * 3.14159 / 12.0;
  let cn = vec3f(sin(ph) * cos(thw), sin(ph) * sin(thw), cos(ph));
  let closed = cn * uR;
  let base = u.pet[k].xy; let tip = u.pet[k].zw;
  var dir = tip - base; let len = length(dir); dir = dir / max(len, 1.0);
  let side = vec2f(-dir.y, dir.x);
  let stag = fract(fk * 0.618 + u.d.w) * 0.22;
  let m = clamp(u.c.w * (1.0 + stag) - stag, min(u.c.w * 0.6, 0.0), 1.25);
  let wid = u.wid[k].x;
  let hw = wid * 0.5 * pow(max(sin(3.14159 * (0.13 + 0.83 * s)), 0.0), 0.5) * (1.0 - 0.12 * s * s);
  let t = u.res.w;
  let wave = sin(t * 2.0 + fk * 1.9 + s * 3.0) * 0.5 + 0.5;
  let op = mix(base, tip, s) + side * w * hw + side * sin(t + fk * 2.1) * len * 0.045 * s * s;
  let cup = (s * s * 0.34 + w * w * 0.2 - 0.34) * len * u.e.x + wave * s * s * len * 0.09;
  var p = mix(closed, vec3f(op, cup), m);
  p.z += sin(clamp(m, 0.0, 1.0) * 3.14159) * (uR * 0.6 + len * 0.55) * s;
  let persp = 1.0 / (1.0 - clamp(p.z, -600.0, 600.0) / 1600.0);
  let on = normalize(vec3f(-side * w * 0.55 - dir * (s - 0.35) * 0.8, 1.0));
  o.n = normalize(mix(cn, on, clamp(m, 0.0, 1.0)));
  o.closed = closed.xy / max(uR, 1.0);
  o.front = cn.z;
  // the picture on this petal stays upright on screen
  let mid = (base + tip) * 0.5;
  let ext = max(max(abs(dir.x) * len + abs(side.x) * wid, (abs(dir.y) * len + abs(side.y) * wid) * 1.6), 1.0);
  o.open = (op - mid) / vec2f(ext, ext * 0.5625) + 0.5;
  o.wsk = vec3f(w, s, fk);
  o.o = clamp(m, 0.0, 1.0);
  o.pos = pix(u.res, u.c.xy + p.xy * persp, clamp(u.d.x - p.z * u.d.y, 0.001, 0.999));
  return o;
}
fn cell(i: f32, uv: vec2f) -> vec2f {
  return (vec2f(i % u.look.z, floor(i / u.look.z)) + clamp(uv, vec2f(0.015), vec2f(0.985))) / u.look.zw;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let w = v.wsk.x; let s = v.wsk.y;
  let k = u32(v.wsk.z + 0.5);
  let key = u.key.rgb;
  let n = normalize(v.n);
  // shut: an eyeball marble with the picture on it, lids in the project's colour
  let skin = mix(key, key * vec3f(0.78, 0.62, 0.8), (f32(k % 2u)) * 0.55);
  let q = v.closed - u.look.xy * 0.16;
  let rr = length(q);
  let eye = textureSample(pics, smp, cell(u.key.w, q * vec2f(0.36, 0.62) + 0.5)).rgb;
  let film = textureSample(pics, smp, cell(u.wid[k].y, v.open)).rgb;
  let fr = step(0.0, v.front);
  let iris = smoothstep(0.86, 0.82, rr) * fr;
  let blink = u.e.z;
  let lid = step(1.02 - blink * 1.12, abs(v.closed.y));
  var shutC = mix(skin, eye, iris * (1.0 - lid));
  shutC = mix(shutC, vec3f(1.0, 0.97, 0.93), smoothstep(0.055, 0.0, abs(rr - 0.87)) * fr * (1.0 - lid));
  shutC *= 1.0 - smoothstep(0.8, 1.0, abs(w)) * 0.22 * (1.0 - iris * (1.0 - lid));
  shutC = mix(shutC, key * 0.94, lid * step(rr, 0.9) * fr);
  shutC = mix(shutC, vec3f(0.17, 0.04, 0.13), smoothstep(0.05, 0.02, abs(abs(v.closed.y) - (1.02 - blink * 1.12))) * step(rr, 0.9) * fr * step(0.05, blink));
  // open: every petal is a screen
  let edge = max(abs(w), max((s - 0.9) * 10.0, (0.07 - s) * 14.0));
  let rim = mix(key, vec3f(1.0), smoothstep(0.93, 1.0, edge) * 0.7);
  var openC = mix(film, rim, smoothstep(0.83, 0.87, edge));
  openC *= 0.82 + 0.18 * smoothstep(0.0, 0.5, s);
  var c = mix(shutC, openC, smoothstep(0.12, 0.6, v.o));
  let l = normalize(vec3f(-0.45, -0.6, 0.66));
  let dif = dot(n, l) * 0.5 + 0.5;
  c *= mix(mix(0.62, 1.14, dif), mix(0.9, 1.06, dif), v.o);
  let spec = pow(max(dot(reflect(-l, n), vec3f(0.0, 0.0, 1.0)), 0.0), 38.0);
  let spec2 = pow(max(dot(reflect(-normalize(vec3f(0.6, 0.5, 0.62)), n), vec3f(0.0, 0.0, 1.0)), 0.0), 12.0);
  c += spec * mix(0.95, 0.22, v.o) + spec2 * mix(0.16, 0.05, v.o) + u.e.w * 0.08;
  c += pow(1.0 - abs(n.z), 3.0) * u.ground.rgb * mix(0.75, 0.15, v.o);
  c = mix(c, u.ground.rgb, u.e.y);
  // soft outer edge of an open petal
  let a = mix(1.0, clamp((1.0 - abs(w)) / max(fwidth(w), 0.001), 0.0, 1.0), smoothstep(0.3, 0.8, v.o));
  if (a < 0.02) { discard; }
  return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)) * a, a);
}
`;

/** The framed picture in the middle of an open flower. */
export const SCREEN = HEAD + /* wgsl */ `
struct U { res: vec4f, c: vec4f, d: vec4f, key: vec4f, crop: vec4f } // middle, half size; rim, depth, corner, zoom; colour; picture crop, lean
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(3) var pic: texture_2d<f32>;
struct V { @builtin(position) pos: vec4f, @location(0) p: vec2f }
@vertex fn vs(@builtin(vertex_index) vi: u32) -> V {
  var o: V;
  o.p = (corner(vi) * 2.0 - 1.0) * (u.c.zw + u.d.x + 9.0);
  o.pos = pix(u.res, u.c.xy + o.p, u.d.y);
  return o;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let half = u.c.zw;
  let rimW = u.d.x; let rad = u.d.z;
  let wob = sin(atan2(v.p.y, v.p.x) * 7.0 + u.res.w * 2.0) * min(rimW * 0.22, 3.0);
  let qb = abs(v.p) - half + rad;
  let d = length(max(qb, vec2f(0.0))) + min(max(qb.x, qb.y), 0.0) - rad;
  let outer = d - rimW - wob;
  let a = clamp(0.5 - outer * u.res.z, 0.0, 1.0);
  let sh = (1.0 - smoothstep(0.0, 8.0, outer)) * 0.22;
  let st = v.p / half * 0.5 / u.d.w * u.crop.xy + 0.5 - u.crop.zw;
  var c = textureSample(pic, smp, st).rgb;
  c *= 1.0 - smoothstep(-26.0, 0.0, d) * 0.28;
  let g = (v.p + half * vec2f(0.55, 0.62)) / half.y;
  c += smoothstep(0.5, 0.0, length(g * vec2f(1.0, 2.2))) * 0.1;
  let t = clamp(d / max(rimW, 1.0), 0.0, 1.0);
  let rim = u.key.rgb * (0.82 + 0.36 * sin(t * 3.14159)) + pow(max(sin(t * 3.14159), 0.0), 8.0) * 0.35;
  c = mix(c, rim, smoothstep(-0.8, 0.8, d));
  return mix(vec4f(0.0, 0.0, 0.0, sh), vec4f(clamp(c, vec3f(0.0), vec3f(1.0)), 1.0), a) * u.key.w;
}
`;

export const LABEL_SEG = 24;

/** Words on a strip of ink (or cream) that follows a curve. */
export const LABEL = HEAD + /* wgsl */ `
struct U { res: vec4f, a: vec4f, b: vec4f, s: vec4f, back: vec4f, ink: vec4f }
// a: from, bend; b: to, first and last place on the curve; s: half height, words width, words height, alpha
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(3) var words: texture_2d<f32>;
struct V { @builtin(position) pos: vec4f, @location(0) at: vec2f }
@vertex fn vs(@builtin(vertex_index) vi: u32) -> V {
  var o: V;
  let i = f32(vi >> 1u) / ${LABEL_SEG}.0;
  let side = f32(vi & 1u) * 2.0 - 1.0;
  let span = u.b.w - u.b.z;
  // the strip is rounded off past both ends
  let len = max(u.s.y, 1.0);
  let pad = u.s.x;
  let along = -pad + i * (len + 2.0 * pad);
  let t = u.b.z + span * along / len;
  let k = 1.0 - t;
  let p = u.a.xy * k * k + u.a.zw * 2.0 * k * t + u.b.xy * t * t;
  var tg = (u.a.zw - u.a.xy) * k + (u.b.xy - u.a.zw) * t;
  tg = tg / max(length(tg), 0.001);
  let n = vec2f(-tg.y, tg.x);
  let half = u.s.x + 1.0;
  o.pos = pix(u.res, p + n * side * half, 0.0);
  o.at = vec2f(along, side * half);
  return o;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let len = u.s.y;
  let d = length(vec2f(max(max(-v.at.x, v.at.x - len), 0.0), v.at.y)) - u.s.x;
  let a = clamp(0.5 - d * u.res.z, 0.0, 1.0);
  let uv = vec2f(v.at.x / max(len, 1.0), v.at.y / u.s.z + 0.5);
  let t = textureSampleLevel(words, smp, uv, 0.0).a * step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  let c = mix(u.back.rgb, u.ink.rgb, t);
  return vec4f(c, 1.0) * a * u.s.w;
}
`;

/** One picture into its cell of the sheet; without a picture, a made-up scene in the given colour. */
export const CELL = HEAD + /* wgsl */ `
struct U { rect: vec4f, crop: vec4f, tint: vec4f } // cell on the sheet, in 0..1; picture crop, made-up number
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(3) var pic: texture_2d<f32>;
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) vi: u32) -> V {
  var o: V;
  let c = corner(vi);
  o.uv = c;
  let p = u.rect.xy + c * u.rect.zw;
  o.pos = vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.5, 1.0);
  return o;
}
fn hill(x: f32, k: f32) -> f32 { return sin(x * 5.0 + k) * 0.5 + sin(x * 11.0 + k * 2.3) * 0.25 + sin(x * 23.0 + k * 4.1) * 0.08; }
@fragment fn fs(v: V) -> @location(0) vec4f {
  let t = textureSample(pic, smp, (v.uv - 0.5) * u.crop.xy + 0.5 + u.crop.zw);
  if (u.tint.w < 0.0) { return vec4f(t.rgb + (1.0 - t.a) * u.tint.rgb, 1.0); }
  // a made-up view: sky, sun, two ranges and a figure, in the project's colour
  let k = u.tint.w;
  let uv = v.uv;
  let key = u.tint.rgb;
  var c = mix(key * vec3f(0.5, 0.55, 0.8), mix(key, vec3f(1.0, 0.9, 0.75), 0.6), uv.y);
  let sun = vec2f(0.2 + fract(k * 0.37) * 0.6, 0.28 + fract(k * 0.71) * 0.18);
  let d = length((uv - sun) * vec2f(1.6, 1.0));
  c = mix(c, vec3f(1.0, 0.95, 0.8), exp(-d * 7.0) * 0.6);
  c = mix(c, vec3f(1.0, 0.97, 0.86), smoothstep(0.1, 0.094, d));
  let h1 = 0.62 + hill(uv.x, k) * 0.14;
  c = mix(c, key * 0.62, smoothstep(h1, h1 + 0.008, uv.y));
  let h2 = 0.78 + hill(uv.x, k + 3.0) * 0.1;
  c = mix(c, key * vec3f(0.25, 0.2, 0.35), smoothstep(h2, h2 + 0.008, uv.y));
  let fx = 0.3 + fract(k * 0.53) * 0.4;
  let q = (uv - vec2f(fx, 0.66)) * vec2f(1.6, 1.0);
  let body = min(length(q - vec2f(0.0, -0.08)) - 0.075, length(q * vec2f(1.4, 0.7) - vec2f(0.0, 0.07)) - 0.1);
  c = mix(c, vec3f(0.14, 0.05, 0.12), smoothstep(0.008, 0.0, body));
  return vec4f(c, 1.0);
}
`;

/** A line of the big name: the written word's cover in one colour. */
export const TITLE = HEAD + /* wgsl */ `
struct U { res: vec4f, box: vec4f, ink: vec4f }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(3) var word: texture_2d<f32>;
struct V { @builtin(position) pos: vec4f, @location(0) v: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  let c = vec2f(f32(i & 1u), f32(i >> 1u));
  var o: V;
  o.pos = pix(u.res, u.box.xy + c * u.box.zw, 0.5);
  o.v = c;
  return o;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let a = textureSample(word, smp, v.v).a * u.ink.a;
  return vec4f(u.ink.rgb * a, a);
}
`;
