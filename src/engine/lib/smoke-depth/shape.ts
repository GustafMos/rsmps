/**
 * Shader text both depth smoke nodes share (moved out of smoke-from-depth.node.ts unchanged): the made-up head and shoulders shown with no depth
 * wired, the "Detail" relief passes and the guessed rounded back.
 */

/** The helpers of the made-up bust, declared before the function that uses BUST_BODY. */
export const BUST_FNS = /* wgsl */ `fn blob(p: vec2f, c: vec2f, r: vec2f) -> f32 { let q = (p - c) / r; return exp(-dot(q, q)); }
fn dome(p: vec2f, c: vec2f, r: vec2f, base: f32, rise: f32) -> f32 {
  let q = (p - c) / r;
  let d = 1.0 - dot(q, q);
  return select(0.0, base + rise * sqrt(max(d, 0.0)), d > 0.0);
}
`;
/** The body of `fn dp(uv)` for the made-up bust (needs u.size). White is near. */
export const BUST_BODY = /* wgsl */ `let asp = u.size.x / u.size.y;
  let p = (uv - 0.5) * vec2f(asp, 1.0) / min(1.0, asp * 1.25);
  var h = dome(p, vec2f(0.0, 0.53), vec2f(0.4, 0.33), 0.45, 0.22);
  h = max(h, dome(p, vec2f(0.0, 0.15), vec2f(0.085, 0.17), 0.5, 0.14));
  var face = dome(p, vec2f(0.0, -0.1), vec2f(0.175, 0.235), 0.56, 0.3);
  if (face > 0.0) {
    face += 0.085 * blob(p, vec2f(0.0, -0.065), vec2f(0.022, 0.04)) + 0.045 * blob(p, vec2f(0.0, -0.11), vec2f(0.015, 0.06));
    face -= 0.07 * (blob(p, vec2f(-0.062, -0.125), vec2f(0.033, 0.022)) + blob(p, vec2f(0.062, -0.125), vec2f(0.033, 0.022)));
    face += 0.028 * (blob(p, vec2f(-0.062, -0.125), vec2f(0.015, 0.01)) + blob(p, vec2f(0.062, -0.125), vec2f(0.015, 0.01)));
    face += 0.025 * (blob(p, vec2f(-0.06, -0.162), vec2f(0.045, 0.014)) + blob(p, vec2f(0.06, -0.162), vec2f(0.045, 0.014)));
    face += 0.03 * blob(p, vec2f(0.0, 0.005), vec2f(0.045, 0.012)) - 0.035 * blob(p, vec2f(0.0, 0.022), vec2f(0.05, 0.007)) + 0.028 * blob(p, vec2f(0.0, 0.038), vec2f(0.038, 0.011));
  }
  return max(h, face);`;

/** Share of the last frame's fine relief kept where it has hardly changed: depth models flicker, and "Detail" would show it. */
export const DETAIL_HOLD = 0.75;

/**
 * "Detail": the fine relief, kept apart so it can be added again (sim.ts `lift`). Two passes at half the depth grid: a blur along x, then along
 * y, that only takes in points that smoke and are about as deep, so nothing leaks over the outline. r of the second = depth minus that smooth
 * base, faded out near the outline (there the blur sees one side only), and blended with the last frame's where it has hardly changed.
 */
const SMOKING = /* wgsl */ `
fn smoking(uv: vec2f) -> vec2f {
  let s = textureSampleLevel(prepTex, smp, uv, 0.0);
  return vec2f(s.g, select(0.0, 1.0, s.g >= u.far && s.g <= u.near && s.b >= 0.5));
}
/** Texels between two of the 17 taps: they reach 6 % of the picture height to each side, a nose on a head that fills half of it. */
fn gap() -> f32 { return max(1.0, f32(textureDimensions(prepTex).y) * 0.004); }`;
export const BASE_X = /* wgsl */ `${SMOKING}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = smoking(uv);
  let range = max(u.near - u.far, 0.01) * 0.18;
  var sum = 0.0;
  var w = 0.0;
  var there = 0.0;
  var all = 0.0;
  for (var i = -8; i <= 8; i++) {
    let v = smoking(uv + vec2f(f32(i) * gap() / f32(textureDimensions(prepTex).x), 0.0));
    let near = exp(-f32(i * i) / 24.0);
    let dv = (v.x - c.x) / range;
    let k = near * exp(-dv * dv) * v.y;
    sum += v.x * k;
    w += k;
    there += near * v.y;
    all += near;
  }
  return vec4f(select(c.x, sum / w, w > 0.0), there / all, c.y, 1.0);
}`;
export const DETAIL = /* wgsl */ `${SMOKING}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = smoking(uv);
  if (c.y < 0.5) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let range = max(u.near - u.far, 0.01) * 0.18;
  var sum = 0.0;
  var w = 0.0;
  var there = 0.0;
  var all = 0.0;
  for (var i = -8; i <= 8; i++) {
    let v = textureSampleLevel(across, smp, uv + vec2f(0.0, f32(i) * gap() / f32(textureDimensions(prepTex).y)), 0.0);
    let near = exp(-f32(i * i) / 24.0);
    let dv = (v.r - c.x) / range;
    let k = near * exp(-dv * dv) * v.g * v.b;
    sum += v.r * k;
    w += k;
    there += near * v.g * v.b;
    all += near;
  }
  var d = select(0.0, c.x - sum / w, w > 0.0) * smoothstep(0.5, 0.92, there / all);
  if (u.hold > 0.0) {
    let was = textureLoad(before, vec2i(floor(uv * u.size)), 0).r;
    let moved = (d - was) / 0.05;
    d = mix(d, was, u.hold * exp(-moved * moved));
  }
  return vec4f(d, 0.0, 0.0, 1.0);
}`;

/**
 * How thick the isolated thing is at each point, from its outline: along the row and along the column, sqrt(to one edge x to the other) is the
 * half depth of a round body that wide. An edge of the frame is not an edge of the thing. r = half thickness (picture heights), g = the front,
 * b = inside.
 */
export const RUNS = /* wgsl */ `
fn inside(q: vec2i) -> bool {
  let s = textureLoad(prepTex, clamp(vec2i((vec2f(q) + 0.5) / u.size * vec2f(textureDimensions(prepTex))), vec2i(0), vec2i(textureDimensions(prepTex)) - 1), 0);
  return s.g >= u.far && s.g <= u.near && s.b >= 0.5;
}
fn outside(p: vec2i) -> bool { return any(p < vec2i(0)) || any(p >= vec2i(u.size)); }
/** Texels to the edge of the thing; -1 when it runs out of the frame. Far off it looks at every third texel, then steps back for the exact one. */
fn run(q: vec2i, dir: vec2i) -> f32 {
  var last = 0;
  var i = 1;
  while (i <= 96) {
    let p = q + dir * i;
    if (outside(p) || !inside(p)) {
      for (var j = last + 1; j <= i; j++) {
        let e = q + dir * j;
        if (outside(e)) { return -1.0; }
        if (!inside(e)) { return f32(j) - 0.5; }
      }
    }
    last = i;
    i += select(1, 3, i >= 8);
  }
  return 96.0;
}
fn half2(a: f32, b: f32) -> f32 {
  if (a < 0.0 && b < 0.0) { return 1e3; }
  let x = select(a, b, a < 0.0);
  let y = select(b, a, b < 0.0);
  return sqrt(x * y);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = vec2i(floor(uv * u.size));
  let c = textureSampleLevel(prepTex, smpNearest, uv, 0.0);
  if (!inside(q)) { return vec4f(0.0, c.g, 0.0, 1.0); }
  let across = half2(run(q, vec2i(-1, 0)), run(q, vec2i(1, 0))) / u.size.y;
  let down = half2(run(q, vec2i(0, -1)), run(q, vec2i(0, 1))) / u.size.y;
  // round both ways: a sphere of radius r gives r, and it curves in toward the top and the chin too
  let h = across * down * 1.4142 / max(sqrt(across * across + down * down), 1e-5);
  return vec4f(min(h, 0.22), c.g, 1.0, 1.0);
}`;

/**
 * Smooth the thickness a little; g = where the back starts: the front's far rim, smoothed a lot (so the back repeats no nose). ba = the way out
 * of the thing near its outline (x right, y down), 1 long at the outline and fading to nothing inside: where the front turns into the back.
 *
 * The corner texel's b instead holds the most the half thickness may be (`deepest`, worked out by that one fragment), so a body much wider than
 * the head does not get a much deeper back. It goes by the thickest point of each row the thing is in: the head (the top quarter of those rows)
 * or the narrower rows, whichever is more, and a third over that.
 */
export const SMOOTH = /* wgsl */ `
fn deepest() -> f32 {
  var rows: array<f32, 64>;
  var n = 0;
  for (var j = 0; j < 64; j++) {
    var most = 0.0;
    for (var i = 0; i < 64; i++) { most = max(most, textureSampleLevel(runs, smpNearest, (vec2f(f32(i), f32(j)) + 0.5) / 64.0, 0.0).r); }
    if (most * u.size.y > 1.5) { rows[n] = most; n++; }
  }
  if (n == 0) { return 1.0; }
  var head = 0.0;
  for (var i = 0; i < (n + 3) / 4; i++) { head = max(head, rows[i]); }
  // the row value a quarter of the rows are under
  var lo = 0.0;
  var hi = 0.22;
  for (var k = 0; k < 12; k++) {
    let mid = (lo + hi) * 0.5;
    var under = 0;
    for (var i = 0; i < n; i++) { if (rows[i] < mid) { under++; } }
    if (under * 4 < n) { lo = mid; } else { hi = mid; }
  }
  return 1.3 * max(head, hi);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let k = vec2f(u.size.y / u.size.x, 1.0);
  var h = 0.0;
  var hw = 0.0;
  var n = 0.0;
  var nw = 0.0;
  var out2 = vec2f(0.0);
  var all = 0.0;
  for (var i = 0; i < 64; i++) {
    let r = sqrt((f32(i) + 0.5) / 64.0);
    let a = f32(i) * 2.39996;
    let o = vec2f(cos(a), sin(a)) * r * k;
    let w = exp(-1.5 * r * r);
    h += textureSampleLevel(runs, smp, uv + o * 0.028, 0.0).r * w;
    hw += w;
    let s = textureSampleLevel(runs, smpNearest, uv + o * 0.16, 0.0);
    // the far rim of the front counts most: the back starts from there, not from the nose
    let fw = s.b * w * exp(-s.g * 14.0);
    n += s.g * fw;
    nw += fw;
    out2 -= vec2f(cos(a), sin(a)) * r * s.b * w;
    all += w;
  }
  let c = textureSampleLevel(runs, smpNearest, uv, 0.0);
  var o = out2 / all * 4.5;
  o /= max(1.0, length(o));
  if (px.x < 1.0 && px.y < 1.0) { o = vec2f(deepest(), 0.0); }
  return vec4f(h / hw, select(c.g, n / nw, nw > 0.0), o);
}`;

/**
 * r = depth, g = depth smoothed without crossing edges (the surface and its slope), b = the mask, a = the depth around (hollows are darker,
 * ridges lighter). With no depth wired: a made-up head and shoulders.
 */
export const prep = (hasDepth: boolean, hasMask: boolean) => /* wgsl */ `
${BUST_FNS}fn dp(uv: vec2f) -> f32 {
  ${
    hasDepth
      ? 'return textureSampleLevel(depthMap, smp, uv, 0.0).r;'
      : BUST_BODY
  }
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let t = 1.0 / u.size;
  let c = dp(uv);
  var sum = 0.0;
  var w = 0.0;
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let v = dp(uv + t * vec2f(f32(i), f32(j)) * 1.3);
      let dv = (v - c) / 0.035;
      let k = exp(-dv * dv - f32(i * i + j * j) * 0.2);
      sum += v * k;
      w += k;
    }
  }
  var around = c;
  var aw = 1.0;
  for (var i = 0; i < 16; i++) {
    let a = f32(i) * 2.39996;
    let v = dp(uv + vec2f(cos(a) * u.size.y / u.size.x, sin(a)) * select(0.022, 0.045, i % 2 == 1));
    if (abs(v - c) < 0.18) { around += v; aw += 1.0; }
  }
  return vec4f(c, sum / w, ${hasMask ? 'textureSampleLevel(onlyHere, smp, uv, 0.0).r' : '1.0'}, around / aw);
}`;
