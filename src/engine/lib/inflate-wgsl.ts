/**
 * Shaders of Inflated Text. Fragment passes only (they also run on a WebGL2 device): a ray march through the letters' distance fields,
 * mirrored in a made-up studio hung with rings of stills, colour panels, softboxes, a black horizon and black flags.
 */

/** The stills: 8 cells of 16:9 (16 when more than 8 pictures are wired), one under the other, with smaller copies side by side. */
export const STILL_W = 384;
export const STILL_H = 216;
export const STILLS = 8;
export const MAX_STILLS = 16;

/** Cells of the stills atlas for this many wired pictures: 8, or 16 when there are more. Pure. */
export const stillCells = (count: number): number => (count > STILLS ? MAX_STILLS : STILLS);
export const STILL_LEVELS = 6;
export const PYRAMID_W = 756;

/** Data texture: 5 texels wide; letters, then drops, then dents, one row each. */
export const ROW_DROPS = 24;
export const MAX_DROPS = 16;
export const ROW_DENTS = 40;
export const MAX_DENTS = 8;
export const DATA_ROWS = 48;

/** Level 0 of the stills atlas from the wired pictures (`s0..`), or made-up colour compositions when there is none. */
export function stillsWgsl(count: number): string {
  const pick = Array.from({ length: count }, (_, i) => `if (k == ${i}) { return cover(s${i}, uv); }`).join('\n  ');
  const sources = count
    ? `
fn cover(t: texture_2d<f32>, uv: vec2f) -> vec3f {
  let d = vec2f(textureDimensions(t));
  let k = (d.x / d.y) / (16.0 / 9.0);
  var q = uv - 0.5;
  if (k > 1.0) { q.x /= k; } else { q.y *= k; }
  q += 0.5;
  let step = vec2f(1.0 / ${STILL_W}.0, 1.0 / ${STILL_H}.0) * 0.25 * vec2f(min(1.0, 1.0 / k), min(1.0, k));
  var c = vec4f(0.0);
  for (var i = 0; i < 4; i++) {
    let o = vec2f(f32(i & 1) * 2.0 - 1.0, f32(i >> 1) * 2.0 - 1.0) * step;
    c += textureSampleLevel(t, smp, q + o, 0.0);
  }
  c *= 0.25;
  return c.rgb + (1.0 - c.a) * vec3f(0.92);
}
fn still(k: i32, uv: vec2f) -> vec3f {
  ${pick}
  return vec3f(0.5);
}`
    : `
// eight made-up stills: bold shapes in strong colours
fn disc(p: vec2f, c: vec2f, r: f32) -> f32 { return 1.0 - smoothstep(r - 0.012, r + 0.012, length(p - c)); }
fn still(k: i32, uv: vec2f) -> vec3f {
  let p = vec2f(uv.x * 1.7778, uv.y);
  var c = vec3f(0.0);
  switch k {
    case 0: {
      c = mix(vec3f(1.0, 0.3, 0.03), vec3f(1.0, 0.68, 0.0), smoothstep(0.0, 0.9, uv.y));
      c = mix(c, vec3f(1.0, 0.93, 0.7), disc(p, vec2f(1.15, 0.5), 0.2));
    }
    case 1: {
      c = vec3f(1.0, 0.24, 0.58);
      c = mix(c, vec3f(0.99, 0.9, 0.86), disc(p, vec2f(0.6, 0.45), 0.34));
      c = mix(c, vec3f(0.05, 0.02, 0.08), step(0.82, uv.y));
    }
    case 2: {
      c = vec3f(0.03, 0.03, 0.09);
      c = mix(c, vec3f(0.12, 0.36, 1.0), disc(p, vec2f(0.9, 1.3), 1.0));
      c = mix(c, vec3f(1.0, 0.55, 0.1), disc(p, vec2f(1.42, 0.28), 0.14));
    }
    case 3: {
      c = vec3f(0.96, 0.92, 0.84);
      c = mix(c, vec3f(0.92, 0.09, 0.05), disc(p, vec2f(0.9, 1.0), 0.72));
    }
    case 4: {
      c = select(vec3f(0.0, 0.78, 0.36), vec3f(0.05, 0.22, 0.8), uv.x > 0.55);
      c = mix(c, vec3f(1.0, 0.82, 0.05), disc(p, vec2f(0.98, 0.5), 0.27));
    }
    case 5: {
      let w = uv.y + 0.08 * sin(p.x * 3.0);
      c = vec3f(1.0, 0.66, 0.02);
      if (w < 0.32) { c = vec3f(0.42, 0.06, 0.55); }
      if (w > 0.72) { c = vec3f(0.04, 0.03, 0.04); }
    }
    case 6: {
      c = vec3f(0.55, 0.82, 1.0);
      c = mix(c, vec3f(0.04, 0.04, 0.05), step(abs(p.x - 0.55), 0.24) * step(0.3, uv.y));
      c = mix(c, vec3f(1.0, 0.4, 0.02), step(0.7, uv.y));
    }
    default: {
      c = vec3f(0.98, 0.97, 0.93);
      c = mix(c, vec3f(0.02, 0.6, 0.62), step(uv.x + uv.y * 0.3, 0.62));
    }
  }
  return c;
}`;
  return (
    sources +
    `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let cell = i32(px.y) / ${STILL_H};
  let q = vec2f(px.x / ${STILL_W}.0, fract(px.y / ${STILL_H}.0));
  var c = still(cell % ${count || STILLS}, q);
  let l = dot(c, vec3f(0.3, 0.6, 0.1));
  c = clamp(mix(vec3f(l), c, 1.3) * 1.1 + 0.035, vec3f(0.0), vec3f(1.0));
  return vec4f(c, 1.0);
}`
  );
}

/** Two sets of stills cross-faded, for the change from one word to the next. */
export const FADE_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  return mix(textureLoad(a, vec2i(px), 0), textureLoad(b, vec2i(px), 0), u.t);
}`;

export const PYRAMID_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var x0 = 0;
  var w = ${STILL_W};
  var level = 0;
  let ix = i32(px.x);
  while (level < ${STILL_LEVELS - 1} && ix >= x0 + w) { x0 += w; w /= 2; level++; }
  if (ix >= x0 + w) { return vec4f(0.0); }
  let cell = i32(px.y) / ${STILL_H};
  let row = i32(px.y) - cell * ${STILL_H};
  let size = 1 << u32(level);
  let ch = ${STILL_H} / size;
  let at = vec2i(ix - x0, min(row, ch - 1)) * size + vec2i(0, cell * ${STILL_H});
  var sum = vec3f(0.0);
  if (size == 1) { return textureLoad(base, at, 0); }
  let n = size / 2;
  let dim = vec2f(textureDimensions(base));
  for (var j = 0; j < n; j++) {
    for (var i = 0; i < n; i++) {
      sum += textureSampleLevel(base, smp, vec2f(at + vec2i(i, j) * 2 + 1) / dim, 0.0).rgb;
    }
  }
  return vec4f(sum / f32(n * n), 1.0);
}`;

/* ------------------------------------------------------------------ a wired picture as a shape: jump flooding */

/** Which texels of the tile are inside the picture's shape, as seeds: xy = a seed inside, zw = a seed outside (-1 = none). */
export const SEED_WGSL = /* wgsl */ `
fn inside(q: vec2f) -> bool {
  if (q.x <= 0.0 || q.y <= 0.0 || q.x >= 1.0 || q.y >= 1.0) { return false; }
  let c = textureSampleLevel(pic, smp, q, 0.0);
  let corner = textureSampleLevel(pic, smp, vec2f(0.002), 0.0);
  if (c.a < 0.5) { return false; }
  // an opaque corner means there is no transparency to go by: the shape is what differs from the corner
  if (corner.a > 0.5) { return distance(c.rgb, corner.rgb) > 0.35; }
  return true;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = (uv - 0.5) / u.fit + 0.5;
  if (inside(q)) { return vec4f(px, -1.0, -1.0); }
  return vec4f(-1.0, -1.0, px);
}`;

export const FLOOD_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let at = vec2i(px);
  let dim = vec2i(textureDimensions(seeds));
  var best = vec4f(-1.0);
  var d = vec2f(1e12);
  let s = i32(u.hop);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let q = at + vec2i(x, y) * s;
      if (q.x < 0 || q.y < 0 || q.x >= dim.x || q.y >= dim.y) { continue; }
      let v = textureLoad(seeds, q, 0);
      if (v.x >= 0.0) { let e = v.xy - px; let l = dot(e, e); if (l < d.x) { d.x = l; best.x = v.x; best.y = v.y; } }
      if (v.z >= 0.0) { let e = v.zw - px; let l = dot(e, e); if (l < d.y) { d.y = l; best.z = v.z; best.w = v.w; } }
    }
  }
  return best;
}`;

export const DISTANCE_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let v = textureLoad(seeds, vec2i(px), 0);
  let n = f32(textureDimensions(seeds).x);
  // a texel is inside when its own inside seed is itself
  let within = v.x >= 0.0 && distance(v.xy, px) < 0.7;
  var d = 0.0;
  if (within) { d = -(select(n, distance(v.zw, px), v.z >= 0.0) - 0.5); }
  else { d = select(n, distance(v.xy, px), v.x >= 0.0) - 0.5; }
  return vec4f(d / n, 0.0, 0.0, 1.0);
}`;

/** One direction of the softening blur: two widths at once (r = small, g = large). */
export const BLUR_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let at = vec2i(px);
  let dim = vec2i(textureDimensions(src));
  let dir = vec2i(i32(u.axis.x), i32(u.axis.y));
  var a = 0.0; var b = 0.0; var wa = 0.0; var wb = 0.0;
  let R = i32(u.radius);
  for (var i = -R; i <= R; i++) {
    let c = textureLoad(src, clamp(at + dir * i, vec2i(0), dim - 1), 0);
    let near = exp(-f32(i * i) / 8.0);
    let far = exp(-f32(i * i) * 3.0 / f32(R * R));
    a += c.r * near; wa += near;
    b += select(c.g, c.r, u.first > 0.5) * far; wb += far;
  }
  return vec4f(a / wa, b / wb, 0.0, 1.0);
}`;

export const SOFTEN_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = textureLoad(src, vec2i(px), 0);
  let t = clamp(-c.r / (u.r * 0.7), 0.0, 1.0);
  return vec4f(mix(c.r, c.g, t * t * (3.0 - 2.0 * t)), 0.0, 0.0, 1.0);
}`;

/* ------------------------------------------------------------------ the picture */

/**
 * The letters as a solid, shared by all passes. The picture is made in one of two ways: every pixel marched (INFLATE_WGSL), or a
 * half-size pass of hits and normals (INFLATE_GEOMETRY_WGSL) and a full-size one that marches only near outlines and creases
 * (INFLATE_SHADE_WGSL), which draws the same picture for far less.
 */
/** Half-size texels: a miss is stored from here on; how far a near miss is told apart, and how near makes the pixels round it march. */
const MISS = 16;
const MISS_FROM = 8;
const CAP = 4;
const NEAR = 3;
/** How alike the normals round a pixel must be (cosine) for it to be smoothed instead of marched. */
const AGREE = 0.9;
/** Distance of the camera from the plane of the letters. */
const CAMERA = 9;

const SOLID = /* wgsl */ `
var<private> B: array<vec4f, 120>;
var<private> D: array<vec4f, 16>;
var<private> E: array<vec4f, 8>;
var<private> EP: array<f32, 8>;
var<private> act: array<i32, 24>;
var<private> nAct: i32;
var<private> loaded: bool;

fn smin(a: f32, b: f32, k: f32) -> f32 { let h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }

// cubic B-spline lookup: C2 smooth, so reflections never facet
fn field(uv: vec2f, tile: f32) -> f32 {
  let dim = vec2f(textureDimensions(atlas));
  let res = dim.x / u.grid.x;
  let origin = vec2f(tile % u.grid.x, floor(tile / u.grid.x)) * res;
  let st = origin + uv * res - 0.5;
  let i = floor(st); let f = st - i; let f2 = f * f; let f3 = f2 * f;
  let w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  let w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  let w3 = f3 / 6.0;
  let w2 = 1.0 - w0 - w1 - w3;
  let g0 = w0 + w1; let g1 = w2 + w3;
  let h0 = (i - 0.5 + w1 / g0) / dim; let h1 = (i + 1.5 + w3 / g1) / dim;
  return g0.y * (g0.x * textureSampleLevel(atlas, smp, vec2f(h0.x, h0.y), 0.0).r + g1.x * textureSampleLevel(atlas, smp, vec2f(h1.x, h0.y), 0.0).r)
       + g1.y * (g0.x * textureSampleLevel(atlas, smp, vec2f(h0.x, h1.y), 0.0).r + g1.x * textureSampleLevel(atlas, smp, vec2f(h1.x, h1.y), 0.0).r);
}

fn body(i: i32, p: vec3f) -> f32 {
  let t0 = B[i * 5]; let c0 = B[i * 5 + 1]; let c1 = B[i * 5 + 2]; let c2 = B[i * 5 + 3]; let hb = B[i * 5 + 4].xyz;
  let rel = p - t0.xyz;
  let q = vec3f(dot(c0.xyz, rel), dot(c1.xyz, rel), dot(c2.xyz, rel));
  let size = t0.w; let melt = u.melt;
  var shape = 10.0;
  if (melt < 0.999) {
    let bq = abs(q) - hb;
    let bd = length(max(bq, vec3f(0.0))) + min(max(bq.x, max(bq.y, bq.z)), 0.0);
    if (bd > 0.12) { shape = bd; }
    else {
      let uv = vec2f(q.x, -q.y) / size + vec2f(0.5, u.tileCentre);
      let c = clamp(uv, vec2f(0.008), vec2f(0.992));
      let d2 = field(c, c0.w) * size + length(uv - c) * size;
      let R = c1.w; let T = c2.w;
      // balloon: round tube cross-section, a little pillow where the shape is wide
      let wide = max(-d2 - R, 0.0);
      let w = vec2f(max(d2 + R, 0.0), max(abs(q.z) - 0.45 * (1.0 - exp(-wide * 2.4)), 0.0) * R / T);
      shape = (length(w) - R) * min(1.0, T / R);
      // the foil seam pinched round the outline
      let seam = length(max(vec2f(d2 - 0.002, abs(q.z) - 0.001), vec2f(0.0))) - 0.012 * u.seam;
      if (u.seam > 0.0) { shape = smin(shape, seam, 0.06); }
    }
  }
  // (a spring can overshoot a little below 0: the letters then stand out further than at rest)
  if (abs(melt) > 0.001) { shape = mix(shape, length(rel) - u.meltR, melt); }
  return shape;
}

fn map(p: vec3f) -> f32 {
  var d = 9.0;
  let k = 0.045 + max(u.melt, 0.0) * 0.42;
  for (var j = 0; j < nAct; j++) {
    let i = act[j];
    let far = length(p - B[i * 5].xyz) - (B[i * 5 + 4].w + u.melt * u.meltR + 0.06);
    if (far > d + k) { continue; }
    d = smin(d, body(i, p), k);
  }
  let nd = i32(u.counts.y);
  for (var i = 0; i < nd; i++) { d = smin(d, length(p - D[i].xyz) - D[i].w, 0.17); }
  if (u.pool.y > 0.001 && u.pool.z < 0.0) {
    // the puddle of the springy letters: mercury right across the bottom, its surface running; u.wave.x is seconds
    let t = u.wave.x;
    let top = u.pool.x + 0.030 * sin(p.x * 3.1 + t * 1.7) + 0.018 * sin(p.x * 7.3 - t * 2.6) + 0.012 * sin(p.x * 13.0 + t * 3.1);
    let v = vec2f(p.y - top, abs(p.z - 0.05 * sin(p.x * 4.2 - t * 1.1) * sin(p.y * 7.0 + t * 0.9)) - 0.02);
    let pool = length(max(v, vec2f(0.0))) + min(max(v.x, v.y), 0.0) - 0.16;
    d = smin(d, pool * 0.9, 0.22);
  } else if (u.pool.y > 0.001) {
    let top = u.pool.x + u.pool.y * (0.030 * sin(p.x * 3.1 + u.wave.x) + 0.018 * sin(p.x * 7.3 - u.wave.y) + 0.012 * sin(p.x * 13.0 + u.wave.x * 2.0));
    // a rounded puddle: flat top, soft ends, no corners
    let below = max(p.y - top, top - 0.2 - p.y);
    let swell = abs(p.z - 0.05 * sin(p.x * 4.2 - u.wave.x) * sin(p.y * 7.0 + u.wave.y)) - 0.02;
    let v = vec3f(max(abs(p.x) - u.pool.z * u.pool.y, 0.0), below, swell);
    let pool = length(max(v, vec3f(0.0))) + min(max(v.y, v.z), 0.0) - 0.16 * u.pool.y;
    d = smin(d, pool * 0.9, 0.22);
  }
  if (d < 0.3) {
    let ne = i32(u.counts.z);
    for (var i = 0; i < ne; i++) {
      let v = p - E[i].xyz; let r2 = dot(v, v);
      if (r2 < 0.5) { d += E[i].w * exp(-r2 * 22.0) + E[i].w * 0.22 * exp(-r2 * 9.0) * sin(sqrt(r2) * 30.0 - EP[i]); }
    }
    // a shiver that runs over the whole foil
    if (u.wob.x > 0.0005) { d += u.wob.x * sin(5.1 * p.x + u.wob.y * 11.0) * sin(4.7 * p.y - u.wob.y * 9.0) * sin(5.5 * p.z + u.wob.y * 7.0); }
  }
  return d;
}

fn normalAt(p: vec3f, e: f32) -> vec3f {
  var n = vec3f(0.0);
  for (var i = 0; i < 4; i++) {
    let k = vec3f(f32(((i + 3) >> 1u) & 1), f32((i >> 1u) & 1), f32(i & 1)) * 2.0 - 1.0;
    n += k * map(p + k * e);
  }
  return normalize(n);
}

fn growSpan(s: vec2f, ro: vec3f, rd: vec3f, c: vec3f, r: f32) -> vec2f {
  let oc = ro - c; let b = dot(oc, rd); var h = b * b - dot(oc, oc) + r * r;
  if (h <= 0.0) { return s; }
  h = sqrt(h);
  return vec2f(min(s.x, -b - h), max(s.y, -b + h));
}

// entry and exit of everything along a ray, and the list of letters it can meet
fn bounds(ro: vec3f, rd: vec3f) -> vec2f {
  var s = vec2f(1e3, -1e3);
  nAct = 0;
  let pad = 0.09 + max(u.melt, 0.0) * 0.42;
  let n = i32(u.counts.x);
  for (var i = 0; i < n; i++) {
    let t0 = B[i * 5]; let hb = B[i * 5 + 4];
    if (u.melt < 0.02) {
      let c0 = B[i * 5 + 1].xyz; let c1 = B[i * 5 + 2].xyz; let c2 = B[i * 5 + 3].xyz;
      let rel = ro - t0.xyz;
      let o = vec3f(dot(c0, rel), dot(c1, rel), dot(c2, rel));
      var v = vec3f(dot(c0, rd), dot(c1, rd), dot(c2, rd));
      v = select(v, vec3f(1e-6), abs(v) < vec3f(1e-6));
      let m = 1.0 / v; let q = m * o; let k = abs(m) * (hb.xyz + pad);
      let a3 = -q - k; let b3 = -q + k;
      let a = max(max(a3.x, a3.y), a3.z); let b = min(min(b3.x, b3.y), b3.z);
      if (a < b && b > 0.0) { s = vec2f(min(s.x, a), max(s.y, b)); act[nAct] = i; nAct++; }
    } else {
      let before = s;
      s = growSpan(s, ro, rd, t0.xyz, max(hb.w, u.meltR) + pad + 0.16);
      if (s.x != before.x || s.y != before.y || length(cross(t0.xyz - ro, rd)) < max(hb.w, u.meltR) + pad + 0.16) { act[nAct] = i; nAct++; }
    }
  }
  let nd = i32(u.counts.y);
  for (var i = 0; i < nd; i++) { s = growSpan(s, ro, rd, D[i].xyz, D[i].w + 0.12); }
  if (u.pool.y > 0.001 && rd.z < -0.05 && ro.y + rd.y * (ro.z / -rd.z) < u.pool.x + 0.5) {
    let a = (ro.z - 0.5) / -rd.z; let b = (ro.z + 0.5) / -rd.z;
    s = vec2f(min(s.x, a), max(s.y, b));
  }
  s.x = max(s.x, 0.0);
  return s;
}

// x = hit distance (-1 = missed), y = how close the ray came in pixels (no further than cap), z = where
fn march(ro: vec3f, rd: vec3f, s: vec2f, px: f32, cap: f32) -> vec3f {
  var t = s.x; var edge = cap; var tEdge = 0.0;
  let steps = i32(u.quality.x);
  for (var i = 0; i < steps; i++) {
    let d = map(ro + rd * t);
    let cov = d / (px * t);
    if (cov < edge) { edge = cov; tEdge = t; }
    if (d < px * t * 0.25) { return vec3f(t, edge, tEdge); }
    t += d * select(0.95, 0.86, i < 24);
    if (t > s.y) { return vec3f(-1.0, edge, tEdge); }
  }
  // grazing rays that run out of steps sit on the rim
  return vec3f(select(-1.0, tEdge, edge < 1.0), edge, tEdge);
}

// all the floor's shadow needs, when it mirrors nothing: where the letters and drops are and how large (most of a picture is floor)
fn loadFloor() {
  if (loaded) { return; }
  for (var i = 0; i < i32(u.counts.x); i++) { B[i * 5] = textureLoad(data, vec2i(0, i), 0); B[i * 5 + 4] = textureLoad(data, vec2i(4, i), 0); }
  for (var i = 0; i < i32(u.counts.y); i++) { D[i] = textureLoad(data, vec2i(0, ${ROW_DROPS} + i), 0); }
}

// the letters, drops and dents out of the data texture: only the pixels that walk a ray through them pay for it
fn load() {
  if (loaded) { return; }
  loaded = true;
  for (var i = 0; i < i32(u.counts.x); i++) { for (var j = 0; j < 5; j++) { B[i * 5 + j] = textureLoad(data, vec2i(j, i), 0); } }
  for (var i = 0; i < i32(u.counts.y); i++) { D[i] = textureLoad(data, vec2i(0, ${ROW_DROPS} + i), 0); }
  for (var i = 0; i < i32(u.counts.z); i++) { E[i] = textureLoad(data, vec2i(0, ${ROW_DENTS} + i), 0); EP[i] = textureLoad(data, vec2i(1, ${ROW_DENTS} + i), 0).x; }
}`;

const STUDIO = /* wgsl */ `/* ---- the studio ---- */
fn stillAt(cell: i32, uv: vec2f, level: i32) -> vec3f {
  let w = ${STILL_W} >> u32(level);
  let h = ${STILL_H} >> u32(level);
  var x0 = 0; var lw = ${STILL_W};
  for (var i = 0; i < level; i++) { x0 += lw; lw /= 2; }
  let q = clamp(uv * vec2f(f32(w), f32(h)), vec2f(0.5), vec2f(f32(w) - 0.5, f32(h) - 0.5));
  return textureSampleLevel(stills, smp, (vec2f(f32(x0), f32((cell % (i32(textureDimensions(stills).y) / ${STILL_H})) * ${STILL_H})) + q) / vec2f(textureDimensions(stills)), 0.0).rgb;
}
fn frameTex(cell: i32, uv: vec2f, lod: f32) -> vec3f {
  let l = clamp(lod, 0.0, ${STILL_LEVELS - 1}.0);
  let a = i32(floor(l));
  return mix(stillAt(cell, uv, a), stillAt(cell, uv, min(a + 1, ${STILL_LEVELS - 1})), fract(l));
}

// one ring of screens: el0..el1, n screens round, drifting
fn ring(col: vec3f, az: f32, el: f32, el0: f32, el1: f32, n: f32, drift: f32, seed: f32, fw: f32) -> vec3f {
  let m = smoothstep(el0 - fw, el0 + fw, el) * (1.0 - smoothstep(el1 - fw, el1 + fw, el));
  if (m <= 0.0) { return col; }
  let v = (az / 6.2831853 + drift + seed * 0.137) * n;
  let id = floor(v) - n * floor(floor(v) / n);
  let fx1 = fract(v);
  let w = 6.2831853 / n; let gx = fw / w; let pad = 0.045;
  let inx = smoothstep(pad - gx, pad + gx, fx1) * (1.0 - smoothstep(1.0 - pad - gx, 1.0 - pad + gx, fx1));
  var uv = vec2f((fx1 - pad) / (1.0 - 2.0 * pad), 1.0 - (el - el0) / (el1 - el0));
  let k = (w * (1.0 - 2.0 * pad)) / (el1 - el0) / 1.7778;
  if (k < 1.0) { uv.x = 0.5 + (uv.x - 0.5) * k; } else { uv.y = 0.5 + (uv.y - 0.5) / k; }
  let lod = max(0.0, log2(fw * 384.0 / w) - 0.3);
  let cell = i32(id) * 3 + i32(seed) * 7;
  var f = frameTex(cell, uv, lod);
  // some screens are pure colour panels: this is what tints the whole object
  if ((cell + i32(seed)) % 4 < 1) {
    let gel = select(u.gelB, u.gelA, cell % 3 < 2);
    let lum = dot(f, vec3f(0.3, 0.6, 0.1));
    f = mix(gel * (0.55 + 0.8 * lum) + vec3f(1.0) * smoothstep(0.65, 1.0, lum) * 0.5, f, 0.12);
  }
  return mix(col, f, m * inx);
}

fn studio(r: vec3f, fw: f32) -> vec3f {
  let az = atan2(r.x, r.z); let el = asin(clamp(r.y, -1.0, 1.0));
  // the sweep: white ceiling, pale floor
  var col = mix(vec3f(0.80, 0.80, 0.82), vec3f(1.04), smoothstep(-0.9, 0.5, el));
  // the walls between the screens and the floor, painted in the two panel colours
  let wash = u.wash;
  col = mix(col, u.gelA, wash * 0.93 * smoothstep(-0.6, -0.5, el) * (1.0 - smoothstep(0.55, 0.62, el)));
  col = mix(col, u.gelB, mix(0.75, 0.95, wash) * smoothstep(-0.55, -0.75, el) * (1.0 - smoothstep(-1.15, -1.4, el)));
  col = mix(col, u.gelB, wash * 0.8 * smoothstep(0.96, 1.0, el) * (1.0 - smoothstep(1.0, 1.06, el)));
  col = ring(col, az, el, 0.60, 0.98, 7.0, u.drift.x, 1.0, fw);
  col = ring(col, az, el, 0.035, 0.50, 6.0, u.drift.y, 2.0, fw);
  col = ring(col, az, el, -0.55, -0.085, 6.0, u.drift.z, 3.0, fw);
  // black horizon
  col = mix(col, vec3f(0.015), smoothstep(-0.085 - fw, -0.085 + fw, el) * (1.0 - smoothstep(0.035 - fw, 0.035 + fw, el)));
  // softboxes: two tall strips and one overhead
  let s1 = 1.0 - smoothstep(0.075 - fw, 0.075 + fw, abs(az - 0.78 - u.sway));
  let s2 = 1.0 - smoothstep(0.045 - fw, 0.045 + fw, abs(az + 1.05));
  col = mix(col, vec3f(1.25), max(s1, s2) * smoothstep(-0.6, -0.4, el) * (1.0 - smoothstep(0.95, 1.1, el)));
  col = mix(col, vec3f(1.18), smoothstep(1.03 - fw, 1.03 + fw, el));
  // black flags behind the object draw its outline on the white page
  let back = smoothstep(2.3 - fw, 2.3 + fw, abs(az)) * (1.0 - smoothstep(2.72 - fw, 2.72 + fw, abs(az)));
  col = mix(col, vec3f(0.03), back * (1.0 - smoothstep(0.8, 1.0, abs(el))));
  return col;
}`;

const picture = (find: string): string => /* wgsl */ `fn fx(uv: vec2f, pxy: vec2f) -> vec4f {
  let sc = vec2f(pxy.x - u.centre.x, u.centre.y - pxy.y) / u.focal;
  let ro = vec3f(0.0, 0.0, 9.0); let rd = normalize(vec3f(sc, -1.0));
  let px = 1.0 / u.focal;

  var alpha = 0.0; var hitT = -1.0;
  var p = ro; var n = -rd; var r = vec3f(0.0, 0.0, 1.0);
  var ao = 1.0;
${find}  var rr = r; var shade = 1.0;
  if (hitT > 0.0) {
    if (u.quality.y > 0.5) {                       // one bounce off the other balloons
      load();
      let s2 = bounds(p + n * 0.03, r);
      if (s2.y > s2.x) {
        var t2 = -1.0; var t = max(s2.x, 0.02); var near = 1.0;
        for (var i = 0; i < 32; i++) {
          let d = map(p + n * 0.02 + r * t);
          near = min(near, d / (px * hitT + t * 0.012));
          if (d < 0.003) { t2 = t; break; }
          t += max(d * 0.9, 0.01);
          if (t > s2.y || t > 3.0) { break; }
        }
        let blend = select(1.0 - clamp(near, 0.0, 1.0), 1.0, t2 > 0.0);
        if (blend > 0.01) {
          let q = p + n * 0.02 + r * select(t, t2, t2 > 0.0);
          let n2 = normalAt(q, 0.009);
          rr = normalize(mix(r, reflect(r, n2), blend));
          shade = 1.0 - 0.12 * blend;
        }
      }
    }
  }
  // sharpness falls off where the reflection turns fast (no sparkle), and with roughness
  let bend = max(length(fwidth(r)), length(fwidth(rr)) * 0.6);
  var graze = 0.0;
  if (hitT > 0.0) { graze = pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 3.0); }
  let fw = clamp(bend * 0.75 + graze * 0.09, 0.003, 0.3) + u.rough * u.rough * 0.7;

  var col = vec3f(0.0);
  if (hitT > 0.0) {
    let nv = clamp(dot(n, -rd), 0.0, 1.0); let fre = pow(1.0 - nv, 4.0);
    col = studio(rr, min(fw, 0.6)) * shade;
    col *= mix(vec3f(0.90, 0.91, 0.93), vec3f(1.0), fre);
    col *= 1.0 + 0.34 * u.rainbow * pow(1.0 - nv, 2.5) * cos(6.2831 * (nv * 1.7 + vec3f(0.0, 0.33, 0.67)));
    col *= mix(1.0, ao, 0.55);
    col *= u.tint;
    // soft highlight shoulder, never clipped white
    col = select(col, vec3f(0.86) + 0.14 * (1.0 - exp(-(col - 0.86) * 7.0)), col >= vec3f(0.86));
    col = clamp(col, vec3f(0.0), vec3f(1.0));
  }

  // floor: contact shadow, coloured bounce, faint reflection
  var under = vec4f(0.0);
  if (alpha < 1.0 && u.floorA > 0.001 && rd.y < -0.0001) {
    if (u.quality.z > 0.5) { load(); } else { loadFloor(); }
    let tf = (u.floorY - ro.y) / rd.y;
    let f = ro + rd * tf;
    if (tf > 0.0 && abs(f.z) < 2.0) {
      var sh = 0.0; var glow = 0.0; var tint = vec3f(0.0);
      for (var i = 0; i < i32(u.counts.x); i++) {
        let v = f - B[i * 5].xyz; let hb = B[i * 5 + 4].xyz;
        let h = max(B[i * 5].y - u.floorY - hb.y, 0.0);
        let wx = max(hb.x * 0.75, 0.2) + h * 0.22; let wz = 0.2 + h * 0.2;
        sh += exp(-(v.x * v.x / (wx * wx) + v.z * v.z / (wz * wz)) * 1.5) * 0.55 / (1.0 + h * 1.5);
        let g2 = exp(-((v.x - 0.25) * (v.x - 0.25) / (wx * wx * 2.2) + (v.z - 0.28) * (v.z - 0.28) / (wz * wz * 2.2)) * 1.5) / (1.0 + h);
        tint += select(u.gelB, u.gelA, (i & 1) == 0) * g2; glow += g2;
      }
      for (var i = 0; i < i32(u.counts.y); i++) {
        let v = f - D[i].xyz; let h = max(-v.y - D[i].w, 0.0); let w = D[i].w * (1.0 + h * 0.6);
        sh += exp(-(v.x * v.x + v.z * v.z) / (w * w) * 1.6) * 0.32 / (1.0 + h * 3.0);
      }
      sh = min(sh, 0.62);
      let ga = min(glow * 0.3, 0.3);
      var gc = vec3f(1.0);
      if (glow > 0.001) { gc = tint / glow; }
      under = vec4f(gc * ga, ga);
      under = under * (1.0 - sh) + vec4f(0.0, 0.0, 0.0, sh);
      if (u.quality.z > 0.5 && glow > 0.03) {
        let fr = vec3f(rd.x, -rd.y, rd.z);
        let s3 = bounds(f, fr);
        if (s3.y > s3.x) {
          var t = max(s3.x, 0.02); var th = -1.0;
          for (var i = 0; i < 28; i++) {
            let d = map(f + fr * t);
            if (d < 0.006) { th = t; break; }
            t += max(d, 0.01);
            if (t > s3.y) { break; }
          }
          if (th > 0.0) {
            let q = f + fr * th; let n2 = normalAt(q, 0.008);
            let c2 = clamp(studio(reflect(fr, n2), 0.03 + u.rough * u.rough * 0.7) * u.tint, vec3f(0.0), vec3f(1.0));
            let a2 = 0.30 * exp(-(q.y - u.floorY) * 2.2);
            under = vec4f(c2 * a2, a2) + under * (1.0 - a2);
          }
        }
      }
      under *= u.floorA * (1.0 - smoothstep(0.9, 1.9, abs(f.z)));
    }
  }
  var o = vec4f(col * alpha, alpha) + under * (1.0 - alpha);
  return o + u.back * (1.0 - o.a);
}`;

export const INFLATE_WGSL = `${SOLID}\n${STUDIO}\n${picture(`  load();
  let s = bounds(ro, rd);
  if (s.y > s.x) {
    let m = march(ro, rd, s, px, 1.0);
    if (m.x > 0.0) { alpha = 1.0; hitT = m.x; }
    else if (m.y < 1.0 && m.z > 0.0) { alpha = 1.0 - clamp(m.y, 0.0, 1.0); hitT = m.z; }
    if (hitT > 0.0) {
      p = ro + rd * hitT;
      n = normalAt(p, max(0.003, px * hitT * 1.1));
      if (dot(n, rd) > 0.0) { n = normalize(n - rd * (dot(n, rd) + 0.02)); }
      r = reflect(rd, n);
      ao = clamp(0.45 + 0.55 * map(p + n * 0.13) / 0.13, 0.0, 1.0);
    }
  }
`)}`;

export const INFLATE_GEOMETRY_WGSL = `${SOLID}\n// half size: where each ray hits and which way the surface faces there, for the full-size pass to smooth between.
// Hit: xyz = the normal, as long as 1 + the shade of its surroundings, w = distance from ${CAMERA}. Miss: w = ${MISS} + how close it came in full pixels.
fn fx(uv: vec2f, pxy: vec2f) -> vec4f {
  load();
  let sc = vec2f(pxy.x * 2.0 - u.centre.x, u.centre.y - pxy.y * 2.0) / u.focal;
  let ro = vec3f(0.0, 0.0, ${CAMERA}.0); let rd = normalize(vec3f(sc, -1.0));
  let px = 1.0 / u.focal;
  let s = bounds(ro, rd);
  if (s.y <= s.x) { return vec4f(0.0, 0.0, 0.0, ${MISS}.0 + ${CAP}.0); }
  let m = march(ro, rd, s, px, ${CAP}.0);
  if (m.x <= 0.0) { return vec4f(0.0, 0.0, 0.0, ${MISS}.0 + clamp(m.y, 0.0, ${CAP}.0)); }
  let p = ro + rd * m.x;
  var n = normalAt(p, max(0.003, px * m.x * 1.1));
  if (dot(n, rd) > 0.0) { n = normalize(n - rd * (dot(n, rd) + 0.02)); }
  let ao = clamp(0.45 + 0.55 * map(p + n * 0.13) / 0.13, 0.0, 1.0);
  return vec4f(n * (1.0 + ao), m.x - ${CAMERA}.0);
}`;

export const INFLATE_SHADE_WGSL = `${SOLID}\n${STUDIO}\n${picture(`  // the half-size picture of the shapes round this pixel: 4 x 4 texels
  let g = pxy * 0.5 - 0.5; let i0 = floor(g); let f = g - i0; let f2 = f * f; let f3 = f2 * f;
  var wt: array<vec2f, 4>;
  wt[0] = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  wt[1] = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  wt[3] = f3 / 6.0;
  wt[2] = 1.0 - wt[0] - wt[1] - wt[3];
  let last = vec2i(textureDimensions(geo)) - 1;
  var ns: array<vec3f, 16>;
  var hits = 0; var close = false;
  var sum = vec3f(0.0); var sumT = 0.0; var sumAo = 0.0; var t0 = 100.0; var t1 = -100.0;
  // the four texels round the pixel first: if none of them is near the surface, neither is the pixel (most of the background)
  var far = true;
  for (var i = 0; i < 4; i++) {
    if (textureLoad(geo, clamp(vec2i(i0) + vec2i(i & 1, i >> 1u), vec2i(0), last), 0).w < ${MISS + NEAR}.0) { far = false; break; }
  }
  for (var j = 0; j < 4 && !far; j++) {
    for (var i = 0; i < 4; i++) {
      let v = textureLoad(geo, clamp(vec2i(i0) + vec2i(i - 1, j - 1), vec2i(0), last), 0);
      if (v.w < ${MISS_FROM}.0) {
        let len = length(v.xyz); let w = wt[i].x * wt[j].y;
        let nn = v.xyz / len;
        ns[hits] = nn; hits++;
        sum += w * nn; sumAo += w * (len - 1.0); sumT += w * v.w;
        t0 = min(t0, v.w); t1 = max(t1, v.w);
      } else if (v.w - ${MISS}.0 < ${NEAR}.0) { close = true; }
    }
  }
  // smooth inside one surface: all hit, at about one depth, facing about one way
  var smoothHere = hits == 16 && t1 - t0 < px * ${CAMERA}.0 * 20.0;
  if (smoothHere) {
    let mean = normalize(sum);
    for (var i = 0; i < 16; i++) { if (dot(ns[i], mean) < ${AGREE}) { smoothHere = false; break; } }
  }
  if (smoothHere) {
    alpha = 1.0; hitT = ${CAMERA}.0 + sumT;
    p = ro + rd * hitT;
    n = normalize(sum);
    if (dot(n, rd) > 0.0) { n = normalize(n - rd * (dot(n, rd) + 0.02)); }
    r = reflect(rd, n);
    ao = sumAo;
  } else if (hits > 0 || close) {
    load();
    let s = bounds(ro, rd);
    if (s.y > s.x) {
      let m = march(ro, rd, s, px, 1.0);
      if (m.x > 0.0) { alpha = 1.0; hitT = m.x; }
      else if (m.y < 1.0 && m.z > 0.0) { alpha = 1.0 - clamp(m.y, 0.0, 1.0); hitT = m.z; }
      if (hitT > 0.0) {
        p = ro + rd * hitT;
        n = normalAt(p, max(0.003, px * hitT * 1.1));
        if (dot(n, rd) > 0.0) { n = normalize(n - rd * (dot(n, rd) + 0.02)); }
        r = reflect(rd, n);
        ao = clamp(0.45 + 0.55 * map(p + n * 0.13) / 0.13, 0.0, 1.0);
      }
    }
  }
`)}`;

/**
 * Softens the letters' rim: where coverage changes across a pixel's neighbours, the pixel becomes a small weighted mean of them.
 * Everything inside a letter stays as sharp as it was drawn.
 */
export const RIM_WGSL = /* wgsl */ `
fn fx(uv: vec2f, pxy: vec2f) -> vec4f {
  let top = vec2i(textureDimensions(src)) - 1;
  let p = vec2i(pxy);
  let c = textureLoad(src, p, 0);
  var sum = c * 0.0; var weight = 0.0; var low = c.a; var high = c.a;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let v = textureLoad(src, clamp(p + vec2i(x, y), vec2i(0), top), 0);
      let w = select(1.0, 2.0, x == 0) * select(1.0, 2.0, y == 0);
      sum += v * w; weight += w;
      low = min(low, v.a); high = max(high, v.a);
    }
  }
  return mix(c, sum / weight, smoothstep(0.1, 0.5, high - low));
}`;
