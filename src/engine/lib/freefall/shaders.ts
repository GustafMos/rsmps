/**
 * The Free Fall's shaders: sky, the small flying things, the hanging pictures (which break apart) and the flailing figure.
 * Render pipelines only, no vertex buffers, one sampler per texture: a live web page runs them translated.
 */

const HEAD = /* wgsl */ `
struct G { vp: mat4x4f, eye: vec4f, fog: vec4f, right: vec4f, up: vec4f }
`;

/** fog with distance, and the thermal camera for a hot sky */
const FINISH = /* wgsl */ `
fn finish(col: vec3f, world: vec3f) -> vec3f {
  var c = col;
  if (u.g.eye.w > 0.001) {
    let l = clamp(dot(c, vec3f(0.35, 0.5, 0.15)) * 1.15, 0.0, 1.0);
    var t = mix(vec3f(0.35, 0.0, 0.12), vec3f(0.85, 0.02, 0.02), smoothstep(0.0, 0.35, l));
    t = mix(t, vec3f(1.0, 0.45, 0.0), smoothstep(0.35, 0.65, l));
    t = mix(t, vec3f(1.0, 0.95, 0.1), smoothstep(0.65, 0.95, l));
    c = mix(c, t, u.g.eye.w);
  }
  return mix(c, u.g.fog.rgb, smoothstep(17.0, 52.0, distance(world, u.g.eye.xyz)));
}
`;

export const SKY = /* wgsl */ `
struct U { res: vec4f, vp: vec4f, deep: vec4f, mid: vec4f, out_: vec4f, more: vec4f }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
fn hash(n: f32) -> f32 { return fract(sin(n * 127.1) * 43758.5453); }
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let aspect = u.res.z;
  let uv = vec2f(pos.x / u.res.x, 1.0 - pos.y / u.res.y);
  let p = (uv - u.vp.xy) * vec2f(aspect, 1.0);
  let r = length(p) / max(1.0, aspect * 0.85);
  let a = atan2(p.y, p.x) / 6.2831853 + 0.5;
  let D = u.vp.z;
  let phase = u.vp.w;
  var c = mix(u.deep.rgb, u.mid.rgb, smoothstep(0.0, 0.42, r));
  c = mix(c, u.out_.rgb, smoothstep(0.34, 1.15, r));
  // rays running out of the deep
  let ray = hash(floor(a * 38.0));
  let run = fract(r * 1.3 - D * u.res.w * (1.0 + floor(ray * 3.0)) + ray * 7.0);
  c += step(0.86, ray) * smoothstep(0.0, 0.5, run) * smoothstep(1.0, 0.5, run) * smoothstep(0.12, 0.7, r) * 0.045;
  if (u.deep.w > 0.001 && u.more.x > 0.5) { // stars streaming up with the fall, in two layers, and a purple cloud
    for (var i = 0; i < 2; i++) {
      let k = f32(i);
      let g = vec2f(a * (26.0 + k * 19.0), log(r + 0.02) * (9.0 + k * 5.0) - D * (0.35 + k * 0.3));
      let s = hash(dot(floor(g), vec2f(1.0, 57.0)) + k * 9.0);
      c += u.deep.w * step(0.93, s) * smoothstep(0.16, 0.0, length(fract(g) - 0.5)) * vec3f(0.9, 0.92, 1.0) * smoothstep(0.02, 0.2, r);
    }
    c += u.deep.w * vec3f(0.22, 0.05, 0.3) * smoothstep(0.5, 0.0, abs(sin((a - 0.5) * 12.566 + log(r + 0.1) * 3.0) - r)) * 0.35;
  } else if (u.deep.w > 0.001) { // stars
    let q = p * 46.0;
    let cell = floor(q);
    let h = hash(dot(cell, vec2f(1.0, 57.0)));
    let d = length(fract(q) - 0.5 - (vec2f(hash(h * 7.0), hash(h * 13.0)) - 0.5) * 0.6);
    c += u.deep.w * step(0.9, h) * smoothstep(0.16, 0.0, d) * (0.5 + 0.5 * sin(phase * 6.2831853 * (1.0 + floor(h * 40.0 % 3.0)) + h * 30.0));
  }
  if (u.mid.w > 0.001 && u.more.x > 0.5) { // a full world: bars of colour wound into a spiral with a bright middle
    let sp = sin((a - 0.5) * 6.2831853 * 5.0 + log(r + 0.02) * 11.0 - u.more.y * 1.4 - D * 0.5);
    let bar = 0.5 + 0.5 * cos(6.2831853 * (floor(fract(a - 0.5 + log(r + 0.02) * 0.35 - D * 0.04) * 14.0) / 7.0 + vec3f(0.0, 0.33, 0.67)));
    var t = mix(vec3f(0.08, 0.02, 0.3), bar, smoothstep(-0.1, 0.1, sp));
    t = mix(vec3f(1.0), t, smoothstep(0.0, 0.13, r)) * (0.86 + 0.14 * sin(uv.y * 900.0));
    c = mix(c, t, min(u.mid.w / 0.55, 1.0));
  } else if (u.mid.w > 0.001) { // the spiral tunnel
    let sp = sin((a - 0.5) * 6.2831853 * 5.0 + log(r + 0.02) * 11.0 - phase * 6.2831853 - D * u.out_.w);
    let bow = 0.5 + 0.5 * cos(6.2831853 * (r * 1.6 + vec3f(0.0, 0.33, 0.67)) - phase * 6.2831853);
    c = mix(c, bow, u.mid.w * smoothstep(0.1, 0.55, sp) * smoothstep(0.03, 0.4, r) * 0.8);
  }
  return vec4f(c, 1.0);
}
`;

/** How many small things one draw holds. */
export const BATCH = 128;

export const SPRITES = /* wgsl */ `
${HEAD}
struct U { g: G, s: array<vec4f, ${BATCH * 3}> }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@group(0) @binding(3) var cloud: texture_2d<f32>;
@group(0) @binding(4) var treeA: texture_2d<f32>;
@group(0) @binding(5) var treeB: texture_2d<f32>;
@group(0) @binding(6) var thing: texture_2d<f32>;
${FINISH}
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) world: vec3f, @location(2) @interpolate(flat) col: vec4f, @location(3) @interpolate(flat) kind: f32 }
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> V {
  var corner = array<vec2f, 6>(vec2f(-0.5, -0.5), vec2f(0.5, -0.5), vec2f(-0.5, 0.5), vec2f(-0.5, 0.5), vec2f(0.5, -0.5), vec2f(0.5, 0.5));
  let q = corner[vi];
  let a = u.s[ii * 3u];
  let b = u.s[ii * 3u + 1u];
  let c = u.s[ii * 3u + 2u];
  let kind = a.w;
  let cs = cos(b.z);
  let sn = sin(b.z);
  var world = a.xyz;
  var lit = 1.0;
  if (kind == 4.0) { // a tumbling flake of foil
    let k = c.w;
    let x = q.x * b.x;
    let y = q.y * b.y * cos(k);
    let z = q.y * b.y * sin(k);
    world += vec3f(x * cs - y * sn, x * sn + y * cs, z);
    lit = 0.72 + 0.5 * abs(cos(k * 1.3 + b.z));
  } else if (kind == 6.0) { // foil, lying flat in the wind and rocking (c: two packed colours, the sheen's place, the rocking)
    let x = q.x * b.x * cs - q.y * b.y * sn;
    let y = q.x * b.x * sn + q.y * b.y * cs;
    world += vec3f(x * (0.35 + 0.65 * abs(c.w)), y * 0.35 * c.w, y);
  } else if (kind == 5.0) { // a streak along the fall
    let side = normalize(cross(vec3f(0.0, 1.0, 0.0), a.xyz - u.g.eye.xyz));
    world += side * q.x * b.x + vec3f(0.0, q.y * b.y, 0.0);
  } else {
    let x = q.x * b.x;
    let y = q.y * b.y;
    world += u.g.right.xyz * (x * cs - y * sn) + u.g.up.xyz * (x * sn + y * cs);
  }
  var o: V;
  o.pos = u.g.vp * vec4f(world, 1.0);
  o.uv = vec2f(q.x + 0.5, 0.5 - q.y);
  o.world = world;
  o.col = vec4f(c.rgb * lit, b.w);
  o.kind = kind;
  return o;
}
fn unpack(v: f32) -> vec3f { return vec3f(floor(v / 65536.0), floor(v / 256.0) % 256.0, v % 256.0) / 255.0; }
@fragment fn fs(i: V) -> @location(0) vec4f {
  // only the picture this one shows is read (the clouds cover much of the picture)
  let step = max(length(dpdx(i.uv)), length(dpdy(i.uv)));
  var t = vec4f(1.0);
  if (i.kind == 0.0) { t = textureSampleLevel(cloud, smp, i.uv, log2(step * f32(textureDimensions(cloud).x))); }
  else if (i.kind == 1.0) { t = textureSampleLevel(treeA, smp, i.uv, log2(step * f32(textureDimensions(treeA).x))); }
  else if (i.kind == 2.0) { t = textureSampleLevel(treeB, smp, i.uv, log2(step * f32(textureDimensions(treeB).x))); }
  else if (i.kind == 3.0) { t = textureSampleLevel(thing, smp, i.uv, log2(step * f32(textureDimensions(thing).x))); }
  else if (i.kind == 5.0) { t = vec4f(sin(i.uv.x * 3.14159) * sin(i.uv.y * 3.14159)); }
  let alpha = t.a * i.col.a;
  if (alpha < 0.003) { discard; }
  var tone = i.col.rgb;
  if (i.kind == 6.0) {
    let g = 0.5 + 0.5 * sin((i.uv.x + 1.0 - i.uv.y) * 5.0 + i.col.z);
    tone = mix(unpack(i.col.x), unpack(i.col.y), g * g) + pow(g, 14.0) * 0.6;
  }
  let c = finish(t.rgb / max(t.a, 0.001) * tone, i.world);
  return vec4f(c * alpha, alpha);
}
`;

/** The same for clouds alone: they cover much of the picture, so nothing else is asked for each point of them. */
export const CLOUDS = `${SPRITES.slice(0, SPRITES.indexOf('fn unpack'))}
@fragment fn fs(i: V) -> @location(0) vec4f {
  let t = textureSample(cloud, smp, i.uv);
  let alpha = t.a * i.col.a;
  if (alpha < 0.01) { discard; }
  return vec4f(finish(t.rgb / max(t.a, 0.001) * i.col.rgb, i.world) * alpha, alpha);
}
`;

/** Cells of a picture that fly apart. */
export const SHARDS = [8, 6] as const;

export const SCREEN = /* wgsl */ `
${HEAD}
struct U { g: G, m0: vec4f, m1: vec4f, m2: vec4f, size: vec4f, hit: vec4f, crop: vec4f, more: vec4f }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@group(0) @binding(3) var pic: texture_2d<f32>;
${FINISH}
fn hash2(p: vec2f) -> vec2f { return fract(sin(vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)))) * 43758.5453); }
/* a corner of the net, pushed about inside the picture so the shards are not squares */
fn corner(c: vec2f, n: vec2f) -> vec2f {
  let inner = step(vec2f(0.5), c) * step(c, n - 0.5);
  return (c + (hash2(c + u.more.y) - 0.5) * 0.7 * inner) / n;
}
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) world: vec3f, @location(2) fade: f32, @location(3) bary: vec3f }
fn turn(v: vec3f, k: vec3f, a: f32) -> vec3f { return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a)); }
fn bent(uv: vec2f) -> vec3f { return vec3f((uv.x - 0.5) * u.size.x, (uv.y - 0.5) * u.size.y, -u.size.z * (2.0 * uv.x - 1.0) * (2.0 * uv.x - 1.0)); }
/* each cell is two triangles, and each flies on its own */
@vertex fn vs(@builtin(vertex_index) vi: u32) -> V {
  let n = vec2f(${SHARDS[0]}.0, ${SHARDS[1]}.0);
  var at = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(0.0, 1.0), vec2f(0.0, 1.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0));
  let cell = vec2f(f32((vi / 6u) % ${SHARDS[0]}u), f32((vi / 6u) / ${SHARDS[0]}u));
  let uv = corner(cell + at[vi % 6u], n);
  var p = bent(uv);
  var fade = u.more.x;
  var bary = vec3f(1.0);
  let tri = (vi % 6u) / 3u * 3u;
  let h = hash2(cell + u.more.y + 17.0 + f32(tri) * 2.3);
  let h2 = hash2(cell + u.more.y + 41.0 + f32(tri) * 1.7);
  let t = max(u.size.w - h.x * 0.06, 0.0);
  if (t > 0.0) {
    let c = bent((corner(cell + at[tri], n) + corner(cell + at[tri + 1u], n) + corner(cell + at[tri + 2u], n)) / 3.0);
    let axis = normalize(vec3f(h.x, h2.x, h.y) * 2.0 - 1.0 + 0.001);
    let away = c.xy - u.hit.xy;
    let dist = length(away);
    let k = (1.0 - exp(-t * 2.6)) / 2.6;
    let push = normalize(away + 0.001) * k * (5.0 + h.y * 9.0) / (1.0 + dist * 0.45);
    let lift = k * (2.0 + h2.y * 10.0) / (1.0 + dist * 0.25) + t * t * (1.5 + h.x * 4.0);
    p = c + turn(p - c, axis, t * (4.0 + h.y * 9.0)) + vec3f(push, lift);
    fade *= 1.0 - smoothstep(1.2, 2.1, t);
    bary = vec3f(f32(vi % 3u == 0u), f32(vi % 3u == 1u), f32(vi % 3u == 2u));
  }
  let world = vec3f(dot(u.m0, vec4f(p, 1.0)), dot(u.m1, vec4f(p, 1.0)), dot(u.m2, vec4f(p, 1.0)));
  var o: V;
  o.pos = u.g.vp * vec4f(world, 1.0);
  o.uv = uv;
  o.world = world;
  o.fade = fade;
  o.bary = bary;
  return o;
}
@fragment fn fs(i: V) -> @location(0) vec4f {
  let st = vec2f(i.uv.x, 1.0 - i.uv.y);
  let t = textureSample(pic, smp, u.crop.xy + st * u.crop.zw);
  var c = t.rgb + vec3f(0.06, 0.05, 0.09) * (1.0 - t.a);
  let e = min(min(i.uv.x, 1.0 - i.uv.x) * u.size.x, min(i.uv.y, 1.0 - i.uv.y) * u.size.y);
  c = mix(vec3f(1.0, 0.97, 0.9), c, smoothstep(0.07, 0.085, e));
  c *= 1.0 - abs(i.uv.x * 2.0 - 1.0) * 0.16 * min(u.size.z * 2.5, 1.0) + (i.uv.y - 0.5) * 0.1;
  let g = fract((i.uv.x * 0.7 + i.uv.y * 0.35) * 0.55 - u.more.w);
  c += smoothstep(0.06, 0.0, abs(g - 0.5)) * 0.09;
  if (u.size.w > 0.0) { c = mix(vec3f(1.0), c, smoothstep(0.0, 0.06, min(i.bary.x, min(i.bary.y, i.bary.z)))); }
  c = finish(c * u.hit.z, i.world);
  // a picture that comes right at the lens melts away
  let alpha = i.fade * mix(1.0, smoothstep(1.5, 6.0, distance(i.world, u.g.eye.xyz)), u.more.z);
  return vec4f(c * alpha, alpha);
}
`;

export const CUTOUT = /* wgsl */ `
${HEAD}
struct U { g: G, m0: vec4f, m1: vec4f, m2: vec4f, motion: vec4f, tint: vec4f, crop: vec4f, mouth: vec4f }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@group(0) @binding(3) var pic: texture_2d<f32>;
${FINISH}
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) world: vec3f }
/* motion: grid cells a side, flail, phase of the arms, alpha */
@vertex fn vs(@builtin(vertex_index) vi: u32) -> V {
  let n = u32(u.motion.x);
  var at = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(0.0, 1.0), vec2f(0.0, 1.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0));
  let uv = (vec2f(f32((vi / 6u) % n), f32((vi / 6u) / n)) + at[vi % 6u]) / f32(n);
  var p = vec3f(uv - 0.5, 0.0);
  let flail = u.motion.y;
  if (flail > 0.0) {
    let t = u.motion.z;
    let d = uv - vec2f(0.48, 0.54);
    let w = smoothstep(0.08, 0.55, length(d));
    let wob = sin(t + atan2(d.y, d.x) * 2.0 * 1.7) * w * flail;
    p.z += sin(t * 1.0 + uv.x * 7.0 + uv.y * 5.0) * w * 0.09 * flail - d.x * d.x * 0.35;
    p.x += -d.y * wob * 0.075 + sin(t * 3.0 + uv.y * 9.0) * w * 0.004 * flail;
    p.y += d.x * wob * 0.075;
  }
  let world = vec3f(dot(u.m0, vec4f(p, 1.0)), dot(u.m1, vec4f(p, 1.0)), dot(u.m2, vec4f(p, 1.0)));
  var o: V;
  o.pos = u.g.vp * vec4f(world, 1.0);
  o.uv = vec2f(uv.x, 1.0 - uv.y);
  o.world = world;
  return o;
}
@fragment fn fs(i: V) -> @location(0) vec4f {
  let uv = u.crop.xy + i.uv * u.crop.zw;
  let t = textureSample(pic, smp, uv);
  let off = textureSample(pic, smp, uv - vec2f(0.006, 0.009)).a;
  // (things that stand in the fall run out softly where their picture was cut off)
  let edge = smoothstep(0.0, 0.035, i.uv.x) * smoothstep(1.0, 0.965, i.uv.x) * smoothstep(1.0, 0.76, i.uv.y);
  let alpha = t.a * u.motion.w * mix(1.0, edge, u.mouth.w);
  if (alpha < 0.004 && u.mouth.x <= 0.0) { discard; }
  var c = t.rgb / max(t.a, 0.001) * 1.08;
  c += vec3f(1.0, 0.93, 0.75) * clamp(t.a - off, 0.0, 1.0) * 0.75 * step(0.001, u.motion.y);
  c = mix(c, u.tint.rgb, u.tint.a);
  c = finish(c, i.world);
  var a = alpha;
  if (u.mouth.x > 0.0) { // a face's mouth opening: a dark hole
    let hole = smoothstep(u.mouth.x, u.mouth.x * 0.55, length((vec2f(i.uv.x, 1.0 - i.uv.y) - u.mouth.yz) * vec2f(1.24, 1.0)));
    c = mix(c, vec3f(0.0), hole);
    a = max(a, hole * u.motion.w);
  }
  return vec4f(c * a, a);
}
`;

/** The inside of a tall round wall round the fall, made of a picture and colour bars. */
export const TUNNEL = /* wgsl */ `
${HEAD}
struct U { g: G, at: vec4f }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var rep: sampler;
@group(0) @binding(3) var pic: texture_2d<f32>;
${FINISH}
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) world: vec3f }
/* at: how far fallen, alpha, the world's clock */
@vertex fn vs(@builtin(vertex_index) vi: u32) -> V {
  var at = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(0.0, 1.0), vec2f(0.0, 1.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0));
  let q = at[vi % 6u];
  let a = (f32(vi / 6u) + q.x) / 40.0;
  let world = vec3f(cos(a * 6.2831853) * 10.0, (q.y - 0.5) * 64.0, sin(a * 6.2831853) * 10.0);
  var o: V;
  o.pos = u.g.vp * vec4f(world, 1.0);
  o.uv = vec2f(a, q.y);
  o.world = world;
  return o;
}
@fragment fn fs(i: V) -> @location(0) vec4f {
  let d = u.at.x - i.world.y;
  let uv = vec2f(fract(i.uv.x * 5.0 + d * 0.035), fract(d / 7.0));
  let t = textureSample(pic, smp, abs(uv * 2.0 - 1.0) * 0.96 + 0.02);
  let bar = 0.5 + 0.5 * cos(6.2831853 * (floor(fract(i.uv.x * 2.0 + u.at.z * 0.03) * 16.0) / 8.0 + vec3f(0.0, 0.33, 0.67)));
  var c = select(bar, t.rgb, fract(d / 7.0) < 0.5);
  c *= 0.8 + 0.2 * step(0.35, fract(i.world.y * 3.0));
  let alpha = u.at.y * smoothstep(1.0, 4.0, distance(i.world, u.g.eye.xyz));
  return vec4f(finish(c, i.world) * alpha, alpha);
}
`;
