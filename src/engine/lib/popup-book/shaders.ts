/**
 * Pop-up Book, the shaders: printed art (cut-outs with their white border), the pages, the paper in the window light with
 * soft shadows, and the step down from the larger picture it is drawn in. Render pipelines only, no vertex buffers.
 */

const HEAD = /* wgsl */ `
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
`;

const FULL = /* wgsl */ `
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.5, 1.0);
}
`;

const SDF = /* wgsl */ `
const TAU = 6.2831853;
fn dots(px: vec2f, step: f32) -> f32 {
  let row = floor(px.y / (step * 0.87));
  let q = vec2f(px.x - (row % 2.0) * step * 0.5, px.y - row * step * 0.87);
  let d = length(vec2f((fract(q.x / step + 0.5) - 0.5) * step, q.y - step * 0.43));
  return 1.0 - smoothstep(step * 0.17 - 0.7, step * 0.17 + 0.7, d);
}
fn box(p: vec2f, c: vec2f, h: vec2f, r: f32) -> f32 {
  let q = abs(p - c) - h + r;
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
}
fn oval(p: vec2f, c: vec2f, r: vec2f) -> f32 { return (length((p - c) / r) - 1.0) * min(r.x, r.y); }
fn seg(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let pa = p - a; let ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
fn tri(p: vec2f, a: vec2f, b: vec2f, c: vec2f) -> f32 {
  let d = min(min(seg(p, a, b), seg(p, b, c)), seg(p, c, a));
  let s1 = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  let s2 = (c.x - b.x) * (p.y - b.y) - (c.y - b.y) * (p.x - b.x);
  let s3 = (a.x - c.x) * (p.y - c.y) - (a.y - c.y) * (p.x - c.x);
  return select(d, -d, (s1 >= 0.0 && s2 >= 0.0 && s3 >= 0.0) || (s1 <= 0.0 && s2 <= 0.0 && s3 <= 0.0));
}
fn starD(p: vec2f, r: f32, n: f32, inner: f32) -> f32 {
  let a = atan2(p.x, -p.y);
  let k = a / TAU * n;
  let f = abs(fract(k) - 0.5) * 2.0;
  return length(p) - r * mix(inner, 1.0, f);
}
`;

/** One shape of the box it is cut in: the signed distance (below 0 inside) and the printed colour. */
export const ART = HEAD + FULL + SDF + /* wgsl */ `
struct U { size: vec4f, kind: vec4f, a: vec4f, b: vec4f, c: vec4f } // width, height, border; shape, mask, picture shape, has picture
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(3) var pic: texture_2d<f32>;

struct S { d: f32, c: vec3f }
fn put(s: S, d: f32, c: vec3f) -> S {
  var o = s;
  o.c = mix(o.c, c, clamp(0.5 - d, 0.0, 1.0));
  o.d = min(o.d, d);
  return o;
}
fn shapeAt(p: vec2f, W: f32, H: f32) -> S {
  var s = S(1e5, u.a.rgb);
  let k = i32(u.kind.x + 0.5);
  let A = u.a.rgb; let B = u.b.rgb; let C = u.c.rgb;
  let uv = p / vec2f(W, H);
  if (k == 0) { // sunburst: a half oval of rays
    let d = max(oval(p, vec2f(W * 0.5, H), vec2f(W * 0.5 - 4.0, H - 4.0)), p.y - H + 2.0);
    let a = atan2(H - p.y, p.x - W * 0.5) / 3.14159265;
    s = put(s, d, select(A, B, (i32(floor(a * 17.0)) & 1) == 0));
  } else if (k == 1) { // mountains with snow
    var peaks = array<vec3f, 5>(vec3f(0.02, 0.2, 0.45), vec3f(0.2, 0.4, 0.06), vec3f(0.43, 0.25, 0.34), vec3f(0.66, 0.42, 0.0), vec3f(0.88, 0.28, 0.3));
    for (var i = 0; i < 5; i++) {
      let pk = peaks[i];
      let px = pk.x * W + 40.0 * W / 900.0; let top = pk.z * H + 14.0; let base = H - 6.0; let hw = pk.y * W * 0.55;
      let d = tri(p, vec2f(px - hw, base), vec2f(px, top), vec2f(px + hw, base));
      let cap = top + (base - top) * 0.3 + (abs(fract((p.x - px) / (hw * 0.3)) - 0.5) * 2.0 - 0.5) * 30.0;
      s = put(s, d, select(A, B, p.y < cap));
    }
  } else if (k == 2) { // three rows of hills
    for (var i = 0; i < 3; i++) {
      let fi = f32(i);
      let m = 3.0 + fi;
      let cell = floor(uv.x * m);
      let f = fract(uv.x * m);
      let top = H * (0.08 + fi * 0.28) + (f32((i32(cell) * 7 + i * 3) % 5)) * H * 0.045;
      let y = mix(top + H * 0.3, top - H * 0.02, sin(f * 3.14159265));
      var col = A; if (i == 1) { col = B; } else if (i == 2) { col = C; }
      s = put(s, max(y - p.y, max(p.y - H + 2.0, abs(p.x - W * 0.5) - W * 0.5 + 2.0)), col);
    }
  } else if (k == 3) { // wave
    let f = fract(uv.x * 8.0);
    let y = H * (0.5 - 0.35 * sin(f * 3.14159265) * (1.0 - f * 0.4));
    s = put(s, max(y - p.y, max(p.y - H + 2.0, abs(p.x - W * 0.5) - W * 0.5 + 2.0)), A);
  } else if (k == 4) { // pagoda
    let q = p * vec2f(300.0 / W, 420.0 / H);
    s = put(s, box(q, vec2f(150.0, 36.0), vec2f(6.0, 30.0), 2.0), vec3f(1.0, 0.82, 0.25));
    for (var i = 0; i < 3; i++) {
      let y = 60.0 + f32(i) * 112.0; let hw = 76.0 + f32(i) * 30.0;
      s = put(s, box(q, vec2f(150.0, y + 78.0), vec2f(hw * 0.55, 38.0), 2.0), B);
      s = put(s, box(q, vec2f(150.0, y + 86.0), vec2f(15.0, 26.0), 14.0), vec3f(0.2, 0.1, 0.18));
      let t = clamp((q.y - y) / 40.0, 0.0, 1.0);
      let half = mix(hw * 0.4, hw + 34.0, t * t);
      let sag = max(0.0, 1.0 - pow((q.x - 150.0) / (hw + 34.0), 2.0)) * 26.0;
      s = put(s, max(abs(q.x - 150.0) - half, max(y - q.y, q.y - (y + 36.0 + sag))), A);
    }
  } else if (k == 5) { // cloud
    var b = array<vec3f, 5>(vec3f(0.17, 0.68, 0.16), vec3f(0.33, 0.48, 0.22), vec3f(0.54, 0.38, 0.28), vec3f(0.74, 0.52, 0.22), vec3f(0.86, 0.7, 0.14));
    var d = box(p, vec2f(W * 0.5, H * 0.78), vec2f(W * 0.35, H * 0.18), 4.0);
    for (var i = 0; i < 5; i++) { d = min(d, length(p - b[i].xy * vec2f(W, H)) - b[i].z * W * 0.62); }
    s = put(s, max(d, p.y - H * 0.96), A);
  } else if (k == 6) { // star
    s = put(s, starD(p - vec2f(W, H) * 0.5, W * 0.46, 5.0, 0.46), A);
  } else if (k == 7) { // flame
    let q = (p - vec2f(W * 0.5, H * 0.97)) / vec2f(W, H);
    var d1 = oval(p, vec2f(W * 0.5, H * 0.72), vec2f(W * 0.36, H * 0.26));
    d1 = min(d1, tri(p, vec2f(W * 0.17, H * 0.66), vec2f(W * 0.6, H * 0.04), vec2f(W * 0.82, H * 0.66)));
    d1 = min(d1, tri(p, vec2f(W * 0.15, H * 0.7), vec2f(W * 0.22, H * 0.3), vec2f(W * 0.55, H * 0.6)));
    s = put(s, d1, A);
    var d2 = oval(p, vec2f(W * 0.5, H * 0.8), vec2f(W * 0.21, H * 0.17));
    d2 = min(d2, tri(p, vec2f(W * 0.3, H * 0.76), vec2f(W * 0.55, H * 0.4), vec2f(W * 0.69, H * 0.77)));
    s = put(s, d2, B);
  } else if (k == 8) { // tree
    s = put(s, box(p, vec2f(W * 0.5, H * 0.8), vec2f(W * 0.055, H * 0.18), 2.0), vec3f(0.48, 0.23, 0.12));
    for (var i = 0; i < 3; i++) {
      let y = H * (0.02 + f32(i) * 0.19); let hw = W * (0.28 + f32(i) * 0.1);
      s = put(s, tri(p, vec2f(W * 0.5, y), vec2f(W * 0.5 + hw, y + H * 0.32), vec2f(W * 0.5 - hw, y + H * 0.32)), A);
    }
  } else if (k == 9) { // moon
    let c = vec2f(W, H) * 0.5;
    s = put(s, length(p - c) - W * 0.48, A);
    var cr = array<vec3f, 5>(vec3f(0.31, 0.31, 0.1), vec3f(0.68, 0.45, 0.14), vec3f(0.4, 0.69, 0.08), vec3f(0.71, 0.76, 0.057), vec3f(0.56, 0.19, 0.043));
    for (var i = 0; i < 5; i++) { s.c = mix(s.c, B, clamp(0.5 - (length(p - cr[i].xy * W) - cr[i].z * W), 0.0, 1.0)); }
  } else if (k == 10) { // disc
    s = put(s, length(p - vec2f(W, H) * 0.5) - min(W, H) * 0.47, A);
  } else if (k == 11) { // a sun of many points
    let c = p - vec2f(W, H) * 0.5;
    s = put(s, starD(c, W * 0.48, 16.0, 0.66), A);
    s = put(s, length(c) - W * 0.3, mix(A, vec3f(1.0, 0.95, 0.4), 0.75));
  } else if (k == 12) { // heart
    let q = (p - vec2f(W * 0.5, H * 0.5)) / W;
    let d = min(min(length(q - vec2f(-0.2, -0.12)) - 0.25, length(q - vec2f(0.2, -0.12)) - 0.25), tri(q, vec2f(-0.43, 0.0), vec2f(0.43, 0.0), vec2f(0.0, 0.42)));
    s = put(s, d * W, A);
  } else if (k == 16) { // a pull tab with an arrow towards the reader
    let q = p * vec2f(260.0 / W, 190.0 / H);
    s = put(s, box(q, vec2f(130.0, 68.0), vec2f(124.0, 118.0), 46.0), A);
    s = put(s, min(box(q, vec2f(130.0, 51.0), vec2f(24.0, 29.0), 1.0), tri(q, vec2f(64.0, 80.0), vec2f(196.0, 80.0), vec2f(130.0, 162.0))), vec3f(0.165, 0.063, 0.19));
  } else if (k == 17) { // a gate: a round-topped frame with a hole to see through
    let top = oval(p, vec2f(W * 0.5, H * 0.4), vec2f(W * 0.5 - 2.0, H * 0.4 - 2.0));
    let outer = max(min(top, box(p, vec2f(W * 0.5, H * 0.7), vec2f(W * 0.5 - 2.0, H * 0.3), 0.0)), p.y - H + 2.0);
    let r = u.kind.z;
    let hole = min(oval(p, vec2f(W * 0.5, H * 0.64), vec2f(W * 0.5 * r, H * 0.62 * r)), box(p, vec2f(W * 0.5, H * 0.86), vec2f(W * 0.5 * r, H * 0.22), 0.0));
    s = put(s, max(outer, -hole), A);
  } else if (k == 18) { // a paper wheel: a rim, six light rays, three stars and a pin in the middle
    let q = (p - vec2f(W, H) * 0.5) * 520.0 / min(W, H);
    let e = min(W, H) / 520.0;
    s = put(s, (length(q) - 252.0) * e, vec3f(1.0, 0.98, 0.94));
    let turn = atan2(q.y, q.x) / TAU + 1.0;
    s = put(s, (length(q) - 236.0) * e, select(B, A, (i32(floor(turn * 12.0)) & 1) == 1));
    var at = array<vec2f, 3>(vec2f(-150.0, 140.0), vec2f(-20.0, 180.0), vec2f(110.0, 140.0));
    for (var i = 0; i < 3; i++) { s = put(s, starD(q - at[i], 26.0, 5.0, 0.45) * e, vec3f(1.0)); }
    s = put(s, (length(q) - 26.0) * e, C);
  } else if (k == 19) { // three arms winding outwards on a dark disc
    let q = (p - vec2f(W, H) * 0.5) * 600.0 / min(W, H);
    let e = min(W, H) / 600.0;
    let r = length(q);
    s = put(s, (r - 296.0) * e, vec3f(0.094, 0.035, 0.247));
    let arm = 46.5; // from one arm to the next
    let along = (r - 8.0) / arm - atan2(q.y, q.x) / TAU * 3.0;
    let n = i32(floor(along + 0.5));
    let d = max(abs(along - floor(along + 0.5)) * arm - 17.0, r - 292.0);
    let which = ((n % 3) + 3) % 3;
    var col = A; if (which == 1) { col = B; } else if (which == 2) { col = C; }
    s = put(s, d * e, col);
  } else if (k == 13) { // striped band
    var col = A; if (uv.y > 0.667) { col = C; } else if (uv.y > 0.333) { col = B; }
    s = put(s, box(p, vec2f(W, H) * 0.5, vec2f(W * 0.5 - 1.0, H * 0.5 - 1.0), 0.0), col);
  }
  return s;
}
fn maskAt(p: vec2f, W: f32, H: f32, i: f32) -> f32 {
  let m = i32(u.kind.y + 0.5);
  let c = vec2f(W, H) * 0.5;
  let h = c - i;
  if (m == 1) { let r = min(h.x, h.y * 2.0); return max(min(oval(p, vec2f(c.x, i + r), vec2f(h.x, r)), box(p, vec2f(c.x, (i + r + H - i) * 0.5), vec2f(h.x, (H - 2.0 * i - r) * 0.5), 0.0)), p.y - (H - i)); }
  if (m == 2) { return oval(p, c, h); }
  if (m == 3) { return starD(p - c, min(h.x, h.y), 14.0, 0.86); }
  if (m == 4) { let q = p - c; return box(p, c, h - 8.0, 14.0) - 8.0 * abs(sin(q.x / 22.0)) * step(abs(q.x), h.x - 12.0) - 8.0 * abs(sin(q.y / 22.0)) * step(abs(q.y), h.y - 12.0); }
  if (m == 5) { // a carriage: a tall round-topped side with one window
    let r = W * 0.42;
    if (i < 3.0) { return box(p, vec2f(c.x, c.y + r * 0.5), vec2f(h.x, H * 0.5 - i + r * 0.5), r); }
    return box(p, vec2f(c.x, H * 0.36), vec2f(c.x - W * 0.08, H * 0.305), W * 0.38);
  }
  return box(p, c, h, 18.0);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let W = u.size.x; let H = u.size.y; let b = u.size.z;
  let inner = vec2f(W, H) - 2.0 * (b + 2.0);
  let p = pos.xy - (b + 2.0);
  let k = i32(u.kind.x + 0.5);
  var col: vec3f;
  var d: f32;
  if (k == 14) { // a picture as a die-cut sticker: the white edge follows its own outline
    let uv = p / inner;
    let t = textureSample(pic, smp, uv);
    let within = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    let a0 = t.a * within;
    var a = a0;
    for (var i = 0; i < 16; i++) {
      let an = f32(i) / 16.0 * TAU;
      let q = (p + vec2f(cos(an), sin(an)) * b) / inner;
      let w2 = step(0.0, q.x) * step(q.x, 1.0) * step(0.0, q.y) * step(q.y, 1.0);
      a = max(a, textureSampleLevel(pic, smp, q, 0.0).a * w2);
    }
    let c = mix(vec3f(1.0, 0.98, 0.94), t.rgb / max(t.a, 0.001), a0);
    return vec4f(c, step(0.4, a));
  }
  if (k == 15) { // a picture glued on a coloured mat
    let carriage = i32(u.kind.y + 0.5) == 5;
    var c = p - inner * 0.5;
    if (carriage) { c.y += inner.y * 0.14; }
    let pad = min(inner.x, inner.y) * 0.07;
    let box2 = select(inner, inner * vec2f(0.84, 0.61), carriage);
    let asp = box2.x / box2.y;
    var q = c / box2;
    if (u.kind.z > asp) { q.x *= asp / u.kind.z; } else { q.y *= u.kind.z / asp; }
    let t = textureSample(pic, smp, q * 1.04 + 0.5);
    d = maskAt(p, inner.x, inner.y, 2.0);
    let dIn = maskAt(p, inner.x, inner.y, pad);
    var mat = u.a.rgb * (1.0 - 0.07 * dots(p, 11.0));
    if (carriage && abs(c.x) < inner.x * 0.41 && p.y > inner.y * 0.7 && fract((p.y / inner.y - 0.7) / 0.067) < 0.32) { mat = vec3f(1.0, 0.965, 0.88); }
    col = mix(mat, mix(u.b.rgb, t.rgb + u.b.rgb * (1.0 - t.a), u.kind.w), clamp(0.5 - dIn, 0.0, 1.0));
  } else {
    let s = shapeAt(p, inner.x, inner.y);
    d = s.d;
    col = s.c * (1.0 - 0.07 * dots(p, 11.0));
  }
  col = mix(vec3f(1.0, 0.98, 0.94), col, clamp(0.5 - d, 0.0, 1.0));
  return vec4f(col, step(d, b));
}
`;

/** One printed page: its ground pattern, label cards glued on it and the words on those. */
export const PAGE = HEAD + FULL + SDF + /* wgsl */ `
struct U { paper: vec4f, label: vec4f, ink: vec4f, kind: vec4f, card0: vec4f, card1: vec4f, w0: vec4f, w1: vec4f, w2: vec4f }
// kind: ground, side (-1 left), the page's width and height in pixels
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(3) var t0: texture_2d<f32>;
@group(0) @binding(4) var t1: texture_2d<f32>;
@group(0) @binding(5) var t2: texture_2d<f32>;
fn word(t: texture_2d<f32>, r: vec4f, p: vec2f) -> f32 {
  let uv = (p - r.xy) / max(r.zw, vec2f(1.0));
  return textureSampleLevel(t, smp, uv, 0.0).a * step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0) * step(1.0, r.z);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = pos.xy;
  let W = u.kind.z; let H = u.kind.w;
  let left = u.kind.y < 0.0;
  let g = i32(u.kind.x + 0.5);
  var c = u.paper.rgb;
  if (g == 1) { c = mix(c, vec3f(1.0), 0.35 * dots(p, 34.0)); }
  if (g == 2) {
    for (var i = 0; i < 60; i++) {
      let at = vec2f(f32((i * 197 + select(0, 61, left)) % i32(W)), f32((i * 131) % i32(H)));
      c = mix(c, vec3f(1.0, 0.97, 0.84), clamp(0.5 - starD(p - at, select(17.0, 6.0, i % 9 != 0), 5.0, 0.45), 0.0, 1.0));
    }
  }
  if (g == 3) { let y = p.y - 40.0 - 13.0 * sin(p.x / 60.0 * 3.14159265); let d = abs(fract(y / 74.0 + 0.5) - 0.5) * 74.0; c = mix(c, vec3f(1.0), 0.24 * clamp(6.5 - d, 0.0, 1.0)); }
  if (g == 4) { let o = vec2f(select(0.0, W, left), H * 0.42); let a = atan2(p.y - o.y, p.x - o.x) / TAU * 24.0; if ((i32(floor(a + 48.0)) & 1) == 0) { c = mix(c, u.label.rgb, 0.45); } }
  if (g == 5) {
    let x = select(p.x, W - p.x, left);
    if (x < 190.0) { c = vec3f(0.29, 0.27, 0.35); }
    if (abs(x - 170.0) < 6.0) { c = vec3f(1.0); }
    if (x < 10.0 && fract((p.y - 20.0) / 130.0) < 0.54) { c = vec3f(1.0, 0.85, 0.18); }
  }
  if (g == 6) { if (((i32(floor(p.x / 90.0)) + i32(floor(p.y / 90.0))) & 1) == 1) { c = mix(c, u.label.rgb, 0.16); } }
  if (g == 7) { c = mix(c, u.ink.rgb, clamp(5.0 - abs(box(p, vec2f(W, H) * 0.5, vec2f(W, H) * 0.5 - 29.0, 22.0)), 0.0, 1.0)); }
  c *= 1.0 - 0.05 * dots(p, 13.0);
  // the label cards, with a shadow
  var cards = array<vec4f, 1>(u.card0);
  for (var i = 0; i < 1; i++) {
    let r = cards[i];
    if (r.z < 1.0) { continue; }
    let h = r.zw * 0.5;
    let sh = box(p, r.xy + h + vec2f(6.0, 9.0), h, 26.0);
    c *= 1.0 - 0.25 * clamp(0.5 - sh / 6.0, 0.0, 1.0);
    let d = box(p, r.xy + h, h, 26.0);
    c = mix(c, u.label.rgb * (1.0 - 0.07 * dots(p, 11.0)), clamp(0.5 - d, 0.0, 1.0));
  }
  if (u.card1.z >= 1.0) {
    let h = u.card1.zw * 0.5;
    c = mix(c, u.ink.rgb, clamp(0.5 - box(p, u.card1.xy + h, h, h.y), 0.0, 1.0));
  }
  c = mix(c, u.ink.rgb, max(word(t0, u.w0, p), word(t2, u.w2, p)));
  c = mix(c, u.label.rgb, word(t1, u.w1, p));
  // the gutter
  let gx = select(p.x, W - p.x, left) / W;
  c *= 1.0 - 0.35 * exp(-gx * 16.0);
  c *= 1.0 - 0.08 * smoothstep(0.93, 1.0, 1.0 - gx);
  return vec4f(c, 1.0);
}
`;

export const MAX_VERTS = 320;

const SHEET = /* wgsl */ `
struct U {
  vp: mat4x4f, sun: mat4x4f,
  eye: vec4f,   // camera place, loop angle
  info: vec4f,  // kind, picture mix, shadow strength, 1 = its back is the colour below
  back: vec4f,  // back colour
  ink: vec4f,
  label: vec4f,
  fit: vec4f,   // picture crop: x y of the first, x y of the second
  pos: array<vec4f, ${MAX_VERTS}>, // place, u
  nor: array<vec4f, ${MAX_VERTS}>, // normal, v
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(3) var art: texture_2d<f32>;
@group(0) @binding(4) var shade: texture_2d<f32>;
@group(0) @binding(5) var picA: texture_2d<f32>;
@group(0) @binding(6) var picB: texture_2d<f32>;
@group(0) @binding(7) var words: texture_2d<f32>;
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) n: vec3f, @location(2) w: vec3f }
`;

/** Depth as seen from the window, packed into two bytes. */
export const CAST = HEAD + SHEET + /* wgsl */ `
@vertex fn vs(@builtin(vertex_index) vi: u32) -> V {
  var o: V;
  o.w = u.pos[vi].xyz;
  o.uv = vec2f(u.pos[vi].w, u.nor[vi].w);
  o.n = u.nor[vi].xyz;
  o.pos = u.sun * vec4f(o.w, 1.0);
  return o;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  if (textureSample(art, smp, v.uv).a < 0.5) { discard; }
  let z = v.pos.z * 255.0;
  return vec4f(floor(z) / 255.0, fract(z), 0.0, 1.0);
}
`;

export const PAPER = HEAD + SHEET + /* wgsl */ `
@vertex fn vs(@builtin(vertex_index) vi: u32) -> V {
  var o: V;
  o.w = u.pos[vi].xyz;
  o.uv = vec2f(u.pos[vi].w, u.nor[vi].w);
  o.n = u.nor[vi].xyz;
  o.pos = u.vp * vec4f(o.w, 1.0);
  return o;
}
fn lin(c: vec3f) -> vec3f { return pow(c, vec3f(2.2)); }
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.5453); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let s = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), s.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), s.x), s.y);
}
/** Window frame and leaves, falling from the upper left. */
fn light(w: vec3f) -> f32 {
  let q = w.xz + vec2f(w.y * 0.55, w.y * 0.8) + vec2f(sin(u.eye.w + w.z * 0.6), cos(u.eye.w + w.x * 0.5)) * 0.05;
  let c = cos(0.2); let s = sin(0.2);
  var l = vec2f(c * q.x + s * q.y, -s * q.x + c * q.y);
  l.x += 0.38 * l.y;
  let fx = fract((l.x - 0.2) / 3.75) * 3.75;
  let fy = fract((l.y - 0.9) / 4.3) * 4.3;
  let pane = smoothstep(-0.17, 0.17, min(fx, 3.15 - fx)) * smoothstep(-0.17, 0.17, min(fy, 3.7 - fy)) * step(abs(l.x), 7.6) * step(abs(l.y - 0.9), 8.6);
  var tufts = array<vec3f, 3>(vec3f(-4.6, 0.6, 2.4), vec3f(4.8, -2.4, 2.6), vec3f(-2.6, -4.6, 2.4));
  var leaf = 0.0;
  let sway = vec2f(sin(u.eye.w * 2.0 + q.y), cos(u.eye.w + q.x)) * 0.09;
  for (var i = 0; i < 3; i++) {
    let near = 1.0 - smoothstep(0.4, 1.1, length(q + sway - tufts[i].xy) / tufts[i].z);
    leaf = max(leaf, near * smoothstep(0.42, 0.62, noise((q + sway) * 2.6) * 0.65 + noise((q + sway) * 5.3) * 0.35));
  }
  return pane * (1.0 - leaf * 0.5);
}
fn shadow(w: vec3f, n: vec3f) -> f32 {
  let s = u.sun * vec4f(w + n * 0.03, 1.0);
  let uv = vec2f(s.x * 0.5 + 0.5, 0.5 - s.y * 0.5);
  let size = vec2f(textureDimensions(shade, 0));
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return 1.0; }
  var lit = 0.0;
  let at = uv * size - 0.5;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let p = clamp(vec2i(at + vec2f(f32(x), f32(y)) * 1.6 + 0.5), vec2i(0), vec2i(size) - 1);
      let t = textureLoad(shade, p, 0);
      let z = t.r + t.g / 255.0;
      lit += select(0.0, 1.0, s.z - 0.0022 <= z);
    }
  }
  return lit / 9.0;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let kind = i32(u.info.x + 0.5);
  var n = normalize(v.n);
  let view = normalize(u.eye.xyz - v.w);
  let behind = dot(n, view) < 0.0;
  if (behind) { n = -n; }
  let t = textureSample(art, smp, v.uv);
  let a = textureSample(picA, smp, (v.uv - vec2f(0.5, 0.405)) / vec2f(0.9, 0.764) * u.fit.xy + 0.5);
  let b = textureSample(picB, smp, (v.uv - vec2f(0.5, 0.405)) / vec2f(0.9, 0.764) * u.fit.zw + 0.5);
  let under = textureSample(picA, smp, vec2f(1.0 - v.uv.x, v.uv.y));
  let wd = textureSample(words, smp, (v.uv - vec2f(0.5, 0.905)) / vec2f(u.ink.w, 0.08) + 0.5).a * step(abs(v.uv.x - 0.5), u.ink.w * 0.5);
  var albedo = t.rgb;
  var lift = 0.13;
  if (kind == 0) {
    if (t.a < 0.5) { discard; }
    if (behind && u.info.w > 1.5) { albedo = under.rgb; } else if (behind && u.info.w > 0.5) { albedo = u.back.rgb; }
    albedo *= 0.965 + 0.07 * hash(floor(v.uv * vec2f(330.0, 430.0)));
  } else if (kind == 1) {
    // the moving picture's printed card: a frame, the living still, the name and a play button
    let px = v.uv * vec2f(640.0, 424.0);
    let c = px - vec2f(320.0, 212.0);
    let q = abs(c) - vec2f(298.0, 190.0);
    let outer = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - 22.0;
    if (outer > 0.0) { discard; }
    albedo = select(u.label.rgb, vec3f(1.0, 0.98, 0.94), outer > -7.0);
    let win = px - vec2f(320.0, 192.0);
    let rule = max(abs(win.x) - 302.0, abs(win.y) - 176.0);
    albedo = mix(albedo, u.ink.rgb, clamp(2.0 - abs(rule), 0.0, 1.0));
    let bead = vec2f(win.x, win.y);
    let onH = length(vec2f((fract(bead.x / 18.0) - 0.5) * 18.0, abs(bead.y) - 169.0));
    let onV = length(vec2f(abs(bead.x) - 295.0, (fract(bead.y / 18.0) - 0.5) * 18.0));
    albedo = mix(albedo, u.ink.rgb, clamp(3.5 - min(select(99.0, onH, abs(bead.x) < 292.0), select(99.0, onV, abs(bead.y) < 166.0)), 0.0, 1.0));
    let corner = length(abs(win) - vec2f(302.0, 176.0));
    albedo = mix(albedo, u.ink.rgb, clamp(14.0 - corner, 0.0, 1.0));
    if (abs(win.x) < 288.0 && abs(win.y) < 162.0) { albedo = mix(a.rgb, b.rgb, u.info.y); }
    let pc = win;
    albedo = mix(albedo, vec3f(1.0, 0.98, 0.94), clamp(34.0 - length(pc), 0.0, 1.0) * 0.93);
    let play = max(-pc.x - 10.0, abs(pc.y) * 1.7 + (pc.x + 10.0) - 29.0);
    albedo = mix(albedo, u.ink.rgb, clamp(0.5 - play, 0.0, 1.0));
    albedo = mix(albedo, u.ink.rgb, wd * step(355.0, px.y));
    if (behind) { albedo = u.label.rgb; }
  } else if (kind == 2) {
    albedo = u.back.rgb;
  } else if (kind == 3) {
    let y = fract(v.uv.y * 13.0);
    albedo = select(vec3f(1.0, 0.95, 0.86), select(vec3f(0.89, 0.78, 0.61), vec3f(0.79, 0.65, 0.47), fract(v.uv.y * 6.5) < 0.5), y < 0.36);
    lift = 0.2;
  } else {
    albedo = u.back.rgb;
  }
  let sunDir = normalize(vec3f(-3.6, 6.2, 4.6));
  let sh = mix(1.0, shadow(v.w, n), u.info.z);
  let sunC = lin(vec3f(1.0, 0.945, 0.84)) * 1.95 * max(dot(n, sunDir), 0.0) * sh;
  let hemi = mix(lin(vec3f(0.85, 0.65, 0.55)), lin(vec3f(0.956, 0.94, 1.0)), n.y * 0.5 + 0.5) * 1.35;
  let base = lin(albedo);
  var c = base * (sunC + hemi) * 0.3183 * 1.55;
  let l = light(v.w) * sh;
  if (kind == 4) {
    c *= 0.66 * mix(lin(vec3f(0.8, 0.77, 0.93)), vec3f(1.3, 1.4, 1.22), l * 0.4);
    c += vec3f(0.004, 0.003, 0.002) * l;
    c *= 0.97 + 0.06 * hash(floor(v.w.xz * 110.0));
    let q = v.w.xz * vec2f(0.34, 0.55);
    c *= 1.0 - 0.28 * exp(-dot(q, q) * 0.9);
  } else {
    c += base * lift;
    c *= mix(vec3f(0.84, 0.82, 0.92), vec3f(1.07, 1.03, 0.95), l);
  }
  return vec4f(pow(clamp(c, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
`;

/** The larger picture down to the asked size: four taps a pixel. */
export const DOWN = HEAD + FULL + /* wgsl */ `
struct U { step: vec4f }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(3) var src: texture_2d<f32>;
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy * u.step.xy;
  let o = u.step.xy * 0.25;
  return (textureSampleLevel(src, smp, uv + o, 0.0) + textureSampleLevel(src, smp, uv - o, 0.0) + textureSampleLevel(src, smp, uv + vec2f(o.x, -o.y), 0.0) + textureSampleLevel(src, smp, uv + vec2f(-o.x, o.y), 0.0)) * 0.25;
}
`;
