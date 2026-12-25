/**
 * The shaders of the TV Wall. Render pipelines only (a live page runs them on WebGL2). Colours are worked in display space and
 * the screens are the lights. Everything that moves turns a whole number of times per loop: the angles come in ready.
 */

/** Scene pipelines: one layout (frame uniform, object uniform, sampler, four pictures). */
const SCENE = /* wgsl */ `
struct Frame {
  viewProj: mat4x4f,
  cam: vec4f,    // where the camera is; w: -1 draws the mirror image
  look: vec4f,   // room dim, shop light, sign lit, loop phase
  size: vec4f,   // picture size in pixels, floor reflection on, frame of the loop
  ang: vec4f,    // loop angles: wobble, roll shake, scan bar, lamp
  seq: vec4f,    // loop counters at 7, 24, 19 a second, dust wrap
  drift: vec4f,  // dust angles x and z, twinkle angle
  tint: vec4f,   // room colour
  signAt: vec4f, // sign place and width
}
struct Obj {
  model: mat4x4f,
  lp: array<vec4f, 7>, // the seven lights: place and area
  li: array<vec4f, 2>, // which pixel of the light strip each is
  up: vec4f,     // local up x, y, half height as it stands, how much it is dimmed
  scr: vec4f,    // width over height, lying on its side, seed, shows a letter
  cov: vec4f,    // cover scale x, y, mip level, brightness
  fx: vec4f,     // tear, roll, hover, title shown
  pic: vec4f,    // has a picture, hue turn, title bitmap width, height
  paper: vec4f,  // letter screen colour
  glyph: vec4f,  // letter bitmap width, height in screen units of 256 x 192
}
@group(0) @binding(0) var<uniform> f: Frame;
@group(0) @binding(1) var<uniform> o: Obj;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var t0: texture_2d<f32>;
@group(0) @binding(4) var t1: texture_2d<f32>;
@group(0) @binding(5) var t2: texture_2d<f32>;
@group(0) @binding(6) var t3: texture_2d<f32>; // the light strip

// the shop, seen in reflections: a ceiling tube, a street window on the left, a warm lamp on the right
fn env(r: vec3f) -> vec3f {
  var c = mix(vec3f(0.012, 0.012, 0.018), vec3f(0.055, 0.056, 0.075), smoothstep(-0.3, 0.8, r.y));
  let tube = (1.0 - smoothstep(0.02, 0.09, abs(r.y - 0.62 + 0.08 * r.x))) * (1.0 - smoothstep(0.3, 0.9, abs(r.x + 0.1)));
  c += vec3f(0.75, 0.82, 0.95) * tube * step(-0.2, r.z);
  let win = (1.0 - smoothstep(0.08, 0.16, abs(r.x + 0.78))) * (1.0 - smoothstep(0.22, 0.34, abs(r.y - 0.12)));
  c += vec3f(0.16, 0.24, 0.42) * win * (1.0 - 0.6 * (1.0 - smoothstep(0.0, 0.015, abs(r.y - 0.12))));
  c += vec3f(0.5, 0.24, 0.08) * smoothstep(0.55, 1.0, dot(r, normalize(vec3f(0.9, 0.25, 0.3)))) * 0.7;
  return c;
}
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(41.3, 289.1))) * 43758.5453); }
fn hash2(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.5453); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p); var q = fract(p); q = q * q * (3.0 - 2.0 * q);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), q.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + 1.0), q.x), q.y);
}
`;

export const CABINET = SCENE + /* wgsl */ `
struct V { @builtin(position) pos: vec4f, @location(0) w: vec3f, @location(1) n: vec3f, @location(2) c: vec3f, @location(3) l: vec3f, @location(4) @interpolate(flat) m: f32 }
@vertex fn vs(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) c: vec3f, @location(3) m: f32) -> V {
  var v: V;
  let w = o.model * vec4f(p, 1.0);
  v.w = w.xyz; v.n = normalize((o.model * vec4f(n, 0.0)).xyz); v.c = c; v.m = m; v.l = p;
  v.pos = f.viewProj * vec4f(w.x, w.y * f.cam.w, w.z, 1.0);
  return v;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let m = i32(v.m + 0.5);
  let V3 = normalize(vec3f(f.cam.x, f.cam.y * f.cam.w, f.cam.z) - v.w);
  var N = normalize(v.n);
  if (dot(N, V3) < 0.0) { N = -N; }
  var alb = v.c; var rough = 0.5; var spec = 0.25;
  var q = v.l.xy * 46.0; q.x += 0.5 * (floor(q.y) - 2.0 * floor(floor(q.y) * 0.5));
  let aa = fwidth(q.x);
  if (m == 0) { rough = 0.45; spec = 0.22; alb *= 0.96 + 0.08 * noise(v.l.xy * 260.0); }
  else if (m == 1) { rough = 0.16; spec = 0.6; }
  else if (m == 2) { rough = 0.7; spec = 0.05; }
  else if (m == 3) { // punched grille
    let hole = 1.0 - smoothstep(0.34 - aa, 0.34 + aa, length(fract(q) - 0.5));
    alb *= mix(1.0 - hole * 0.85, 0.62, smoothstep(0.35, 0.8, aa)); rough = 0.4; spec = 0.3;
  }
  else if (m == 4) { rough = 0.1; spec = 1.3; }
  else if (m == 6) {
    let k = noise(vec2f(v.l.x * 5.0 + v.l.z * 3.0, v.l.y * 46.0 + v.l.z * 40.0 + noise(v.l.xy * 5.0) * 4.0));
    alb *= 0.62 + 0.62 * k; alb *= 0.93 + 0.14 * noise(v.l.xy * vec2f(9.0, 240.0)); rough = 0.14; spec = 0.45;
  }
  else if (m == 7) { alb *= 0.9 + 0.16 * noise(vec2f(v.l.x * 14.0, v.l.y * 420.0)); rough = 0.26; spec = 0.55; }
  else if (m == 8) {
    let s = smoothstep(0.3, 0.5, abs(fract(v.l.z * 22.0) - 0.5)) * step(v.l.z, -0.36) * step(0.6, abs(N.y) + abs(N.x));
    alb *= 1.0 - 0.65 * s; rough = 0.55; spec = 0.15;
  }
  else if (m == 9) { rough = 0.35; spec = 0.25; }

  // dim shop light: cool key from above left, warm rim from behind right
  let K = normalize(vec3f(-0.45, 0.75, 0.55)); let B = normalize(vec3f(0.8, 0.35, -0.5));
  let base = f.look.y;
  let kd = max(0.0, dot(N, K));
  var col = alb * (base * (vec3f(0.075, 0.08, 0.11) + vec3f(0.2, 0.22, 0.3) * kd + vec3f(0.5, 0.26, 0.12) * max(0.0, dot(N, B)))) * f.tint.rgb;
  col += alb * vec3f(0.035, 0.03, 0.028) * (1.0 - N.y * 0.5);
  let pw = mix(90.0, 8.0, rough);
  col += vec3f(0.45, 0.5, 0.65) * spec * pow(max(0.0, dot(N, normalize(K + V3))), pw) * base;
  col += vec3f(1.0, 0.55, 0.25) * spec * pow(max(0.0, dot(N, normalize(B + V3))), pw) * base * 0.6;
  let R = reflect(-V3, N);
  let fr = 0.04 + 0.96 * pow(max(0.0, 1.0 - max(0.0, dot(N, V3))), 4.0);
  col += env(R) * (spec * 0.45 + fr * 0.35) * (1.0 - rough * 0.8);
  if (m == 4) { col += env(R) * alb * 0.9 + alb * 0.06; }

  // the neighbouring pictures as soft area lights
  for (var i = 0; i < 7; i++) {
    let D = o.lp[i].xyz - v.w; let d2 = dot(D, D); let L = D * inverseSqrt(d2 + 1e-5);
    let area = o.lp[i].w;
    var front = 1.0;
    if (i > 0) { front = 0.22 + 0.78 * smoothstep(-0.35, 0.6, -L.z); }
    let nl = max(0.0, (dot(N, L) + 0.35) / 1.35);
    let att = area / (d2 * 2.4 + area * 0.5);
    let light = textureLoad(t3, vec2i(i32(o.li[i / 4][i % 4]), 0), 0).rgb * 4.0;
    var diffuse = 1.05;
    if (i == 0) { diffuse = 0.75; }
    col += light * (alb * 0.85 + 0.012) * nl * att * front * diffuse;
    col += light * spec * pow(max(0.0, dot(R, L)), mix(40.0, 6.0, rough)) * att * front * 1.3;
  }
  if (m == 5) { col = v.c * (1.15 + 0.1 * sin(f.ang.w + v.w.x * 7.0)); }
  else { col *= mix(0.38, 1.0, smoothstep(-0.01, 0.16, dot(v.l.xy, o.up.xy) + o.up.z)); } // contact shadow
  return vec4f(col * (1.0 - o.up.w), 1.0);
}
`;

export const GLASS = SCENE + /* wgsl */ `
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) w: vec3f, @location(2) n: vec3f }
@vertex fn vs(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f) -> V {
  var v: V;
  let w = o.model * vec4f(p, 1.0);
  v.uv = uv; v.w = w.xyz; v.n = normalize((o.model * vec4f(n, 0.0)).xyz);
  v.pos = f.viewProj * vec4f(w.x, w.y * f.cam.w, w.z, 1.0);
  return v;
}
fn hue(c: vec3f, a: f32) -> vec3f {
  let k = vec3f(0.57735);
  return c * cos(a) + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - cos(a));
}
fn pick(uv: vec2f, lod: f32) -> vec3f {
  let c = textureSampleLevel(t0, smp, uv, lod).rgb;
  return clamp(hue(c, o.pic.y), vec3f(0.0), vec3f(1.0));
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  // picture coordinates, upright even when the set lies on its side (y up)
  var u = v.uv;
  if (o.scr.y > 0.5) { u = vec2f(1.0 - u.y, u.x); }
  let c = u * 2.0 - 1.0;
  let asp = o.scr.x; let seed = o.scr.z;
  // the glass mask
  let q = vec2f(abs(c.x) * asp, abs(c.y)); let bb = vec2f(asp, 1.0) - 0.13;
  let edge = length(max(q - bb, vec2f(0.0))) - 0.13;
  let ea = max(fwidth(edge), 0.002);
  let inside = 1.0 - smoothstep(-ea, ea, edge);
  let wc = c * (1.0 + vec2f(0.028, 0.04) * (c.yx * c.yx));
  var t = wc * 0.5 + 0.5;
  let tear = o.fx.x; let roll = o.fx.y;
  // sync wobble and tearing
  let line = floor(t.y * 90.0);
  t.x += sin(t.y * 9.0 + f.ang.x + seed) * 0.0012 + step(0.996, hash2(vec2f(f.seq.x, seed))) * sin(t.y * 40.0) * 0.004;
  t.x += tear * (hash2(vec2f(line, f.seq.y + seed)) - 0.5) * 0.16 * step(0.35, hash2(vec2f(floor(t.y * 11.0), f.seq.z + seed)));
  var ry = fract(t.y + roll);
  var bar = 1.0;
  if (roll > 0.001) { bar = smoothstep(0.0, 0.05, ry) * (1.0 - smoothstep(0.93, 1.0, ry)); t.x += (1.0 - ry) * 0.015 * sin(f.ang.y); }
  t.y = ry;
  var col: vec3f;
  if (o.scr.w > 0.5) {
    let s = clamp(t, vec2f(0.0), vec2f(1.0));
    let px = vec2f(s.x * 256.0, (1.0 - s.y) * 192.0);
    let k = clamp((length(px - vec2f(128.0, 96.0)) - 20.0) / 150.0, 0.0, 1.0);
    col = mix(o.paper.rgb, vec3f(1.0 - k), mix(0.14, 0.38, k));
    let g = (px - vec2f(128.0, 96.0)) / o.glyph.xy + 0.5;
    var a = textureSampleLevel(t1, smp, g, 0.0).a;
    if (g.x < 0.0 || g.x > 1.0 || g.y < 0.0 || g.y > 1.0) { a = 0.0; }
    col = mix(col, vec3f(1.0, 0.973, 0.925), a);
  } else if (o.pic.x > 0.5) {
    let s = clamp((t - 0.5) * o.cov.xy + 0.5, vec2f(0.006), vec2f(0.994));
    let uv = vec2f(s.x, 1.0 - s.y);
    let lod = o.cov.z;
    col = pick(uv, lod);
    let ca = 0.0022 * c.x;
    col.r = pick(uv + vec2f(ca, 0.0), lod).r;
    col.b = pick(uv - vec2f(ca, 0.0), lod).b;
    let bl = pick(uv, lod + 3.0);
    col += bl * bl * 0.14;
    col = col / (1.0 + 0.22 * max(0.0, dot(col, vec3f(0.3, 0.55, 0.15)) - 0.55) * 2.0); // hold back blown highlights
    col = col * col * (3.0 - 2.0 * col) * 0.35 + col * 0.65; // tube contrast
    col *= vec3f(1.02, 1.0, 1.06);
  } else {
    col = vec3f(0.035, 0.04, 0.055);
  }
  col *= bar;
  let sn = hash2(floor(u * vec2f(150.0, 110.0)) + fract(f.size.w * 0.433) * 91.0);
  col = mix(col, vec3f(sn) * 0.8, clamp(tear * 0.75, 0.0, 1.0));
  col += (sn - 0.5) * 0.035;
  // scanlines and aperture grille in the tube's own space, faded out before they can alias
  let sy = t.y * 210.0; let fy = fwidth(u.y * 210.0);
  col *= 1.0 - 0.3 * (1.0 - smoothstep(0.25, 0.7, fy)) * (0.5 + 0.5 * cos(sy * 6.2832));
  let sx = u.x * asp * 165.0; let fx = fwidth(sx);
  let g = 1.0 - smoothstep(0.22, 0.55, fx);
  let tri = 0.5 + 0.5 * cos((sx - vec3f(0.0, 0.333, 0.666)) * 6.2832);
  col *= mix(vec3f(1.0), tri * 1.05 + 0.5, g * 0.62);
  col *= 1.0 + 0.05 * sin(t.y * 6.0 - f.ang.z + seed);
  // on screen display: title and volume, green
  if (o.fx.w > 0.01 && o.scr.w < 0.5) {
    let p = vec2f((u.x - 0.06) / 0.88, (u.y - 0.06) / 0.17);
    let at = vec2f(p.x * 384.0 + 4.0, (1.0 - p.y) * 56.0 - 17.0 + o.pic.w * 0.5) / max(o.pic.zw, vec2f(1.0));
    var a = textureSampleLevel(t2, smp, at, 0.0).a;
    if (at.x > 1.0 || at.y < 0.0 || at.y > 1.0) { a = 0.0; }
    if (p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0) {
      let n = floor(p.x * 24.0);
      var bars = 0.0;
      if (p.y < 0.3) { bars = step(0.25, fract(p.x * 24.0)) * step(n, 4.0 + o.fx.z * 14.0) * 0.95; }
      let al = max(step(0.42, p.y) * a, bars) * o.fx.w;
      col = mix(col, vec3f(0.35, 1.0, 0.42), al);
      col *= 1.0 - o.fx.w * (1.0 - al) * 0.72 * smoothstep(0.0, 0.03, min(p.x, 1.0 - p.x));
    }
  }
  col *= o.cov.w * (1.0 - 0.34 * dot(c * c, c * c) * 0.6 - 0.16 * dot(c, c) * 0.5);
  // the glass in front: room reflection, neighbours' glow, a soft highlight
  let V3 = normalize(vec3f(f.cam.x, f.cam.y * f.cam.w, f.cam.z) - v.w); let N = normalize(v.n);
  let R = reflect(-V3, N);
  let fr = 0.05 + 0.95 * pow(max(0.0, 1.0 - max(0.0, dot(N, V3))), 3.0);
  col += env(R) * (0.16 + fr * 0.6);
  var glow = vec3f(0.0);
  for (var i = 1; i < 4; i++) { glow += textureLoad(t3, vec2i(i32(o.li[0][i]), 0), 0).rgb * 4.0; }
  col += glow * 0.33 * (0.035 + 0.09 * smoothstep(0.1, 1.2, dot(c, c)));
  col += vec3f(0.05, 0.058, 0.075) * (1.0 - smoothstep(0.0, 0.55, length(c - vec2f(-0.55, 0.62))));
  col += vec3f(0.008, 0.01, 0.012);
  if (inside < 0.01) { discard; }
  return vec4f(col * inside * (1.0 - o.up.w), inside);
}
`;

export const SIGN = SCENE + /* wgsl */ `
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  var q = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  let p = q[i];
  let w = vec3f(f.signAt.x + (p.x - 0.5) * f.signAt.w, f.signAt.y + (p.y - 0.5) * f.signAt.w * 180.0 / 1024.0, f.signAt.z);
  var v: V;
  v.uv = vec2f(p.x, 1.0 - p.y);
  v.pos = f.viewProj * vec4f(w.x, w.y * f.cam.w, w.z, 1.0);
  return v;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let t = textureSampleLevel(t0, smp, v.uv, 0.0); // tube core, near glow, wide glow
  let ink = o.paper.rgb;
  let off = (ink * 0.12 + 0.07) * t.r;
  let on = mix(ink, vec3f(1.0, 0.9, 0.92), smoothstep(0.5, 1.0, t.r) * 0.85) * t.r + ink * (t.g * 0.75 + t.b * 0.55);
  let lit = f.look.z;
  return vec4f(mix(off, on, lit) * (1.0 - f.look.x), t.r * 0.9 * (1.0 - lit));
}
`;

/** Floor and wall: the frame, then what the room knows. `t0` is the light map, `t1` the mirror image. */
const ROOM = SCENE.replace(/struct Obj \{[\s\S]*?\n\}/, 'struct Obj { feet: array<vec4f, 14>, info: vec4f }');

export const FLOOR = ROOM + /* wgsl */ `
struct V { @builtin(position) pos: vec4f, @location(0) w: vec3f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  var q = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let w = vec3f(q[i].x * 20.0, -0.001, 5.0 - q[i].y * 12.0);
  var v: V;
  v.w = w;
  v.pos = f.viewProj * vec4f(w, 1.0);
  return v;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let light = textureSampleLevel(t0, smp, vec2f(v.w.x / 16.0 + 0.5, (v.w.z + 4.0) / 10.0), 0.0).rgb;
  // linoleum tiles, black and dark oxblood, laid a little unevenly
  let q = v.w.xz * 1.55 + vec2f(0.13, 0.4);
  let id = floor(q); let fr2 = fract(q);
  let chk = (id.x + id.y) - 2.0 * floor((id.x + id.y) * 0.5);
  var alb = mix(vec3f(0.05, 0.047, 0.052), vec3f(0.2, 0.15, 0.135), chk) * f.tint.rgb;
  alb *= 0.85 + 0.3 * hash(id);
  alb *= 0.93 + 0.14 * hash(floor(v.w.xz * 46.0));
  let fw = fwidth(q);
  let grout = max(1.0 - smoothstep(0.0, fw.x * 1.5 + 0.012, min(fr2.x, 1.0 - fr2.x)), 1.0 - smoothstep(0.0, fw.y * 1.5 + 0.012, min(fr2.y, 1.0 - fr2.y)));
  alb *= 1.0 - grout * 0.55;
  var ao = 1.0;
  let n = i32(o.info.x);
  for (var i = 0; i < 14; i++) {
    if (i >= n) { break; }
    let d = abs(v.w.xz - o.feet[i].xy) - o.feet[i].zw;
    let sd = length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0);
    ao *= 0.12 + 0.88 * smoothstep(-0.04, 0.3, sd);
  }
  var col = alb * (light * 3.2 + vec3f(0.08, 0.09, 0.13)) * ao + light * 0.07 * ao;
  // blurred, stretched reflection
  if (f.size.z > 0.5) {
    let dist = clamp(v.w.z, 0.0, 4.0);
    let lod = 0.5 + dist * 0.55 + grout * 1.5;
    let ru = v.pos.xy / f.size.xy + vec2f((hash(id) - 0.5) * 0.006, 0.0);
    var r = vec3f(0.0);
    let st = 0.0035 + 0.0045 * dist;
    for (var i = -2; i <= 2; i++) { r += textureSampleLevel(t1, smp, ru + vec2f(0.0, f32(i) * st), lod).rgb * (0.3 - 0.07 * abs(f32(i))); }
    let V3 = normalize(f.cam.xyz - v.w);
    let k = 0.16 + 0.84 * pow(max(0.0, 1.0 - max(0.0, V3.y)), 3.0);
    col += r * (k * 1.2 + 0.12) * (1.0 - grout * 0.55) * (1.0 / (1.0 + dist * 0.2)) * (1.05 - 0.15 * chk);
  }
  col *= 1.0 - smoothstep(3.5, 9.0, length(v.w.xz * vec2f(0.8, 1.0)));
  return vec4f(col * (1.0 - f.look.x), 1.0);
}
`;

export const WALL = ROOM + /* wgsl */ `
struct V { @builtin(position) pos: vec4f, @location(0) w: vec3f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  var q = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let w = vec3f(q[i].x * 20.0, 7.9 + q[i].y * 8.0, -1.6);
  var v: V;
  v.w = w;
  v.pos = f.viewProj * vec4f(w, 1.0);
  return v;
}
fn box(p: vec2f, c: vec2f, h: vec2f, s: f32) -> f32 { let d = abs(p - c) - h; return 1.0 - smoothstep(-s, s, max(d.x, d.y)); }
@fragment fn fs(v: V) -> @location(0) vec4f {
  let light = textureSampleLevel(t0, smp, vec2f(v.w.x / 16.0 + 0.5, v.w.y / 9.0), 0.0).rgb;
  let p = v.w.xy;
  // painted brick
  var q = p * vec2f(2.3, 5.0); q.x += 0.5 * (floor(q.y) - 2.0 * floor(floor(q.y) * 0.5));
  let fq = fract(q); let id = floor(q);
  let m = smoothstep(0.0, 0.07, fq.y) * (1.0 - smoothstep(0.93, 1.0, fq.y)) * smoothstep(0.0, 0.035, fq.x) * (1.0 - smoothstep(0.965, 1.0, fq.x));
  var alb = mix(0.09, 0.14 + 0.09 * hash(id), m) * (0.9 + 0.2 * hash(floor(p * 60.0)));
  // shelves with boxes, barely seen, off to both sides
  var shelf = 0.0;
  let side = step(o.info.y, abs(p.x));
  for (var i = 0; i < 4; i++) {
    let fi = f32(i);
    let y = 0.7 + fi * 1.25;
    shelf += side * box(p, vec2f(p.x, y), vec2f(1.0, 0.045), 0.02);
    let cell = floor(p.x * 1.7 + fi * 0.37);
    let hh = 0.18 + 0.22 * hash(vec2f(cell, fi));
    let bx = box(vec2f(fract(p.x * 1.7 + fi * 0.37), p.y), vec2f(0.5, y + 0.045 + hh), vec2f(0.38, hh), 0.03) * side * step(0.28, hash(vec2f(cell + 7.0, fi)));
    alb = mix(alb, 0.05 + 0.09 * hash(vec2f(cell, fi + 3.0)), bx);
  }
  alb = mix(alb, 0.2, clamp(shelf, 0.0, 1.0));
  var col = vec3f(alb) * (light * 2.6 + vec3f(0.07, 0.085, 0.14) * (1.0 - smoothstep(0.0, 7.0, p.y))) * f.tint.rgb;
  // a fluorescent tube far back on the left and its wash
  let tp = vec2f(-o.info.y - 1.3, 3.9);
  let d = length((p - tp) * vec2f(1.0, 3.2));
  col += vec3f(1.0, 0.62, 0.3) * (box(p, tp, vec2f(0.75, 0.022), 0.015) * 1.1 + alb * 2.4 / (1.0 + d * d * 0.5) + 0.03 / (1.0 + d * d * 0.8));
  // the far window on the right, street light outside
  let wx = o.info.y + 1.6;
  let win = box(p, vec2f(wx, 2.6), vec2f(0.62, 0.95), 0.03);
  let bars = 1.0 - max(box(p, vec2f(wx, 2.6), vec2f(0.02, 1.0), 0.008), box(p, vec2f(wx, 2.75), vec2f(0.7, 0.022), 0.008));
  col += vec3f(0.05, 0.09, 0.19) * win * bars * (0.75 + 0.25 * hash(floor(p * vec2f(30.0, 8.0))));
  // what the neon throws on the bricks
  let s = (p - f.signAt.xy) * vec2f(0.55, 1.5);
  col += o.feet[0].xyz * f.look.z * (alb * 1.5 + 0.012) / (1.0 + dot(s, s) * 1.7);
  col *= 1.0 - smoothstep(3.0, 10.0, length((p - vec2f(0.0, 2.0)) * vec2f(0.85, 1.0)));
  col += (hash(v.pos.xy) - 0.5) / 255.0;
  return vec4f(col * (1.0 - f.look.x), 1.0);
}
`;

export const DUST = ROOM + /* wgsl */ `
struct V { @builtin(position) pos: vec4f, @location(0) c: vec3f, @location(1) q: vec2f }
@vertex fn vs(@location(0) at: vec4f, @builtin(vertex_index) i: u32) -> V {
  var q = array<vec2f, 6>(vec2f(-0.5, -0.5), vec2f(0.5, -0.5), vec2f(0.5, 0.5), vec2f(-0.5, -0.5), vec2f(0.5, 0.5), vec2f(-0.5, 0.5));
  let seed = at.w;
  var p = at.xyz;
  p.x += sin(f.drift.x + seed * 40.0) * 0.35;
  p.y += fract(seed * 7.0 + f.seq.w) * 1.2 - 0.6;
  p.z += cos(f.drift.y + seed * 17.0) * 0.3;
  let l = textureSampleLevel(t0, smp, vec2f(p.x / 16.0 + 0.5, p.y / 9.0), 0.0).rgb;
  var v: V;
  v.c = (l * 1.6 + vec3f(0.04, 0.045, 0.06)) * (0.4 + 0.6 * sin(f.drift.z + seed * 90.0) * 0.5 + 0.3);
  v.q = q[i];
  let c = f.viewProj * vec4f(p, 1.0);
  let px = (0.012 + 0.022 * fract(seed * 13.0)) * o.info.z / max(c.w, 0.1);
  v.pos = vec4f(c.xy + q[i] * px * 2.0 / f.size.xy * c.w, c.z, c.w);
  return v;
}
@fragment fn fs(v: V) -> @location(0) vec4f { return vec4f(v.c * (1.0 - smoothstep(0.0, 0.5, length(v.q))) * (1.0 - f.look.x), 0.0); }
`;

/* The passes over a whole picture (lib/fall/gpu layout: one vec4 uniform block, two samplers, pictures from binding 3). */
const FULL = /* wgsl */ `
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

/** One pixel of the light strip: a screen's picture averaged, pushed a little more colourful and never quite out (stored / 4). */
export const LIGHT = FULL + /* wgsl */ `
struct U { a: vec4f, b: vec4f }  // a: gain, has picture, hue turn, mip level; b: own colour, fixed
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(3) var src: texture_2d<f32>;
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  var c = u.b.rgb;
  if (u.b.w < 0.5) {
    c = vec3f(0.25, 0.25, 0.3);
    if (u.a.y > 0.5) {
      var s = vec3f(0.0);
      for (var y = 0; y < 3; y++) { for (var x = 0; x < 3; x++) { s += textureSampleLevel(src, smp, (vec2f(f32(x), f32(y)) + 0.5) / 3.0, u.a.w).rgb; } }
      s /= 9.0;
      let k = vec3f(0.57735);
      s = clamp(s * cos(u.a.z) + cross(k, s) * sin(u.a.z) + k * dot(k, s) * (1.0 - cos(u.a.z)), vec3f(0.0), vec3f(1.0));
      let l = dot(s, vec3f(0.3, 0.55, 0.15));
      let gain = min(2.4, sqrt(0.36 / max(l, 0.03)));
      c = max(vec3f(0.0), l + (s - l) * 1.9) * gain;
    }
  }
  return vec4f(c * u.a.x / 4.0, 1.0);
}
`;

/** Every screen's spill on the floor (mode 0) and the back wall (mode 1). */
export const LIGHTMAP = FULL + /* wgsl */ `
struct U { info: vec4f, p: array<vec4f, 40> } // info: size x, y, mode, count
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(3) var lights: texture_2d<f32>;
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / u.info.xy;
  var x = vec3f((uv.x - 0.5) * 16.0, 0.0, -4.0 + uv.y * 10.0);
  if (u.info.z > 0.5) { x = vec3f((uv.x - 0.5) * 16.0, uv.y * 9.0, -1.55); }
  var sum = vec3f(0.0);
  let n = i32(u.info.w);
  for (var i = 0; i < 40; i++) {
    if (i >= n) { break; }
    let d = x - u.p[i].xyz;
    let c = textureLoad(lights, vec2i(i, 0), 0).rgb * 4.0;
    if (u.info.z < 0.5) {
      let fw = smoothstep(-0.25, 1.1, d.z);
      let h = u.p[i].y;
      sum += c * u.p[i].w * (0.05 + fw) * (0.35 + h * 0.45) / (d.x * d.x * 1.7 + d.z * d.z * 0.6 + h * h * 0.9 + 0.18);
    } else {
      sum += c * u.p[i].w / (dot(d.xy, d.xy) * 1.5 + d.z * d.z * 0.7 + 0.25) * 0.45;
    }
  }
  return vec4f(sum * 0.3, 1.0);
}
`;

/** Half the size, for the mirror image's softer versions. */
export const MIP = FULL + /* wgsl */ `
struct U { a: vec4f }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(3) var src: texture_2d<f32>;
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f { return textureSampleLevel(src, smp, pos.xy * u.a.xy, 0.0); }
`;

export const DOWN = FULL + /* wgsl */ `
struct U { a: vec4f, b: vec4f } // step x, y, cut; size of the target
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(3) var src: texture_2d<f32>;
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / u.b.xy;
  var w = array<f32, 5>(0.227, 0.195, 0.122, 0.054, 0.016);
  var c = vec3f(0.0);
  for (var i = -4; i <= 4; i++) {
    var s = textureSampleLevel(src, smp, uv + u.a.xy * f32(i), 0.0).rgb;
    s = max(s - u.a.z, vec3f(0.0)) / (1.0 - u.a.z);
    c += s * w[abs(i)];
  }
  return vec4f(c, 1.0);
}
`;

export const FINAL = FULL + /* wgsl */ `
struct U { a: vec4f } // width, height, bloom, grain seed
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(3) var scene: texture_2d<f32>;
@group(0) @binding(4) var near: texture_2d<f32>;
@group(0) @binding(5) var far: texture_2d<f32>;
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / u.a.xy;
  var c = textureSampleLevel(scene, smp, uv, 0.0).rgb;
  c += (textureSampleLevel(near, smp, uv, 0.0).rgb * 0.55 + textureSampleLevel(far, smp, uv, 0.0).rgb * 0.75) * u.a.z;
  c = mix(c, 1.0 - exp(-c * 1.9), smoothstep(0.55, 1.2, max(c.r, max(c.g, c.b))));
  c = pow(max(c, vec3f(0.0)), vec3f(0.94));
  let d = uv - 0.5;
  c *= 1.0 - 0.55 * pow(dot(d, d) * 1.9, 1.6);
  c += (fract(sin(dot(uv * vec2f(917.0, 531.0) + u.a.w, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.022;
  return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)), 1.0);
}
`;

/** The tube you sit in front of when a set is open, laid over the room as it arrives. */
export const TUBE = FULL + /* wgsl */ `
struct U {
  res: vec4f,   // size in pixels, one css pixel, how much of it shows
  box: vec4f,   // tube rect: x, y from the bottom, w, h
  cover: vec4f, // cover scale x, y, zoom, depth used
  sway: vec4f,  // parallax x, y, static, switched off
  body: vec4f,  // cabinet colour, text shade
  glow: vec4f,  // light colour, hue turn
  t: vec4f,     // wobble angle, frame, seconds counter at 24, has picture
  look: vec4f,  // how far the crop moves to the subject: x, y
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(3) var src: texture_2d<f32>;
@group(0) @binding(4) var deep: texture_2d<f32>;
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.5453); }
fn rbox(p: vec2f, h: vec2f, r: f32) -> f32 { let q = abs(p) - h + r; return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r; }
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let css = u.res.z;
  let px = vec2f(pos.x, u.res.y - pos.y);
  let h = u.box.zw * 0.5;
  let p = px - (u.box.xy + h);
  let rad = 26.0 * css;
  let sd = rbox(p, h, rad);
  var col: vec3f;
  if (sd > 0.0) {
    // the cabinet and the dark shop behind it
    let cab = rbox(p + vec2f(0.0, 7.0 * css), h + vec2f(17.0, 23.0) * css, rad + 14.0 * css);
    if (cab < 0.0) {
      let bev = smoothstep(-9.0 * css, 0.0, cab);
      let lit = dot(normalize(p / h + 1e-4), vec2f(-0.4, 0.9));
      col = u.body.rgb * (0.34 + 0.14 * (p.y / h.y)) + u.body.rgb * bev * max(0.0, lit) * 0.55 + vec3f(0.3, 0.34, 0.45) * bev * pow(max(0.0, lit), 6.0) * 0.5;
      col += u.glow.rgb * 0.5 * exp(-sd / (10.0 * css));
      col = mix(col, vec3f(0.01), 1.0 - smoothstep(0.0, 7.0 * css, sd));
      col += (hash(px) - 0.5) * 0.018;
    } else {
      col = vec3f(0.012, 0.012, 0.018) + u.glow.rgb * 0.22 * exp(-cab / (60.0 * css));
      col *= smoothstep(0.0, 26.0 * css, cab) * 0.5 + 0.5;
      col += (hash(px) - 0.5) * 0.012;
    }
    // the power light under the glass
    let led = length(p - vec2f(h.x - 26.0 * css, -h.y - 17.0 * css));
    col = mix(col, vec3f(0.35, 1.0, 0.5), 1.0 - smoothstep(2.5 * css, 4.0 * css, led));
    col += vec3f(0.1, 0.5, 0.2) * exp(-led / (7.0 * css)) * 0.5;
  } else {
    let c = p / h;
    let wc = c * (1.0 + vec2f(0.012, 0.018) * (c.yx * c.yx));
    var t = wc * 0.5 + 0.5;
    let line = floor(t.y * 80.0);
    let st = u.sway.z;
    t.x += sin(t.y * 9.0 + u.t.x) * 0.0006 + st * (hash(vec2f(line, u.t.z)) - 0.5) * 0.12;
    // cover crop, slow push and depth parallax
    let s = (t - 0.5) * u.cover.xy / u.cover.z + 0.5 + u.look.xy;
    var off = vec2f(0.0);
    if (u.cover.w > 0.5) {
      for (var i = 0; i < 3; i++) {
        let k = clamp(s - off, vec2f(0.0), vec2f(1.0));
        let at = vec2f(k.x, 1.0 - k.y);
        let e = vec2f(0.012, 0.0);
        let dp = (textureSampleLevel(deep, smp, at + e.xy, 0.0).r + textureSampleLevel(deep, smp, at - e.xy, 0.0).r + textureSampleLevel(deep, smp, at + e.yx, 0.0).r + textureSampleLevel(deep, smp, at - e.yx, 0.0).r) * 0.25;
        var k2 = 0.55;
        if (i == 0) { k2 = 1.0; }
        off = mix(off, u.sway.xy * (dp - 0.45), k2);
      }
    }
    let s1 = clamp(s - off, vec2f(0.001), vec2f(0.999));
    col = vec3f(0.02, 0.022, 0.03);
    if (u.t.w > 0.5) {
      col = textureSampleLevel(src, smp, vec2f(s1.x, 1.0 - s1.y), 0.0).rgb;
      let k = vec3f(0.57735);
      col = clamp(col * cos(u.glow.w) + cross(k, col) * sin(u.glow.w) + k * dot(k, col) * (1.0 - cos(u.glow.w)), vec3f(0.0), vec3f(1.0));
    }
    col = col * col * (3.0 - 2.0 * col) * 0.3 + col * 0.7;
    // ground for words laid over it: 1 left, 2 bottom, 3 everything, 4 top and bottom
    let shade = u.body.w;
    var g = 0.0;
    if (shade > 3.5) { g = smoothstep(0.0, 0.8, abs(c.y)) * 0.72 + 0.14; }
    else if (shade > 2.5) { g = 0.8; }
    else if (shade > 1.5) { g = (1.0 - smoothstep(-0.55, 0.45, c.y)) * 0.82 + smoothstep(0.35, 0.9, c.y) * 0.6; }
    else if (shade > 0.5) { g = (1.0 - smoothstep(-0.35, 0.85, c.x)) * 0.72 + 0.08; }
    col *= 1.0 - min(g, 1.0);
    let sn = hash(floor(px / (2.0 * css)) + fract(u.t.y * 0.433) * 91.0);
    col = mix(col, vec3f(sn) * 0.55, clamp(st, 0.0, 1.0));
    col += (sn - 0.5) * 0.03;
    col *= 0.9 + 0.16 * (0.5 + 0.5 * cos(px.y / (3.0 * css) * 6.2832));
    col *= 1.0 - 0.45 * dot(c * c, c * c) * 0.55 - 0.12 * dot(c, c) * 0.4;
    col += vec3f(0.035, 0.04, 0.055) * (1.0 - smoothstep(0.0, 0.9, length((c - vec2f(-0.7, 0.85)) * vec2f(1.0, 1.6))));
    // switching off: the picture folds to a line
    let off1 = u.sway.w;
    if (off1 > 0.0) {
      let k = max(0.004, 1.0 - off1 * 1.25);
      let lineV = 1.0 - smoothstep(k * 0.6, k, abs(c.y));
      let lineH = 1.0 - smoothstep(0.7, 1.0, abs(c.x) / max(0.001, 1.0 - max(0.0, off1 - 0.75) * 4.0));
      col = (col * (1.0 + off1 * 1.2) + off1 * off1 * 0.6) * lineV * lineH;
    }
    col *= smoothstep(0.0, 2.0 * css, -sd);
  }
  let a = u.res.w;
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)) * a, a);
}
`;

/** A painted word becomes a neon tube (r), then its near and wide glow (g, b) in two blurring passes. */
export const NEON = FULL + /* wgsl */ `
struct U { a: vec4f, b: vec4f } // a: pass, word width, height, scale onto the 1024 x 180 board
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(3) var src: texture_2d<f32>;
fn ink(p: vec2f) -> f32 {
  let at = (p - vec2f(512.0, 94.0)) / (u.a.yz * u.a.w) + 0.5;
  if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) { return 0.0; }
  return textureSampleLevel(src, smp, at, 0.0).a;
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = pos.xy;
  if (u.a.x < 0.5) {
    var hi = ink(p); var lo = hi;
    for (var i = 0; i < 16; i++) {
      let a = f32(i) * 0.3927;
      let v = ink(p + vec2f(cos(a), sin(a)) * 2.3);
      hi = max(hi, v); lo = min(lo, v);
    }
    return vec4f(hi - lo, 0.0, 0.0, 1.0);
  }
  var d = vec2f(1.0, 0.0);
  if (u.a.x > 1.5) { d = vec2f(0.0, 1.0); }
  let dims = vec2f(textureDimensions(src));
  var near = 0.0; var far = 0.0; var wn = 0.0; var wf = 0.0;
  for (var i = -24; i <= 24; i++) {
    let x = f32(i);
    let kn = exp(-x * x / 128.0);
    let kf = exp(-x * x * 9.0 / 1058.0);
    let n = textureSampleLevel(src, smp, (p + d * x) / dims, 0.0);
    let fr = textureSampleLevel(src, smp, (p + d * x * 3.0) / dims, 0.0);
    if (u.a.x < 1.5) { near += n.r * kn; far += fr.r * kf; } else { near += n.g * kn; far += fr.b * kf; }
    wn += kn; wf += kf;
  }
  var g = near / wn; var b = far / wf;
  if (u.a.x > 1.5) { g *= 1.7; b *= 2.4; }
  return vec4f(textureSampleLevel(src, smp, p / dims, 0.0).r, g, b, 1.0);
}
`;
