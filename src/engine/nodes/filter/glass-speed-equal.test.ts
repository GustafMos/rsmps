/** Values that are the same for the whole picture are worked out once per pixel, and rays that cannot meet the glass are not walked. The picture must stay byte for byte the same (old shader kept here). */
import { describe, expect, it } from 'vitest';
import { defineNode } from '../../define';
import { wander } from '../../lib/shake';
import { colorSources } from '../../lib/color-source';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';
import node, { GLASS_SHAPES, glassRotation } from './glass.node';

const REFERENCE = /* wgsl */ `
fn sdBox(p: vec3f, b: vec3f) -> f32 {
  let q = abs(p) - b;
  return length(max(q, vec3f(0.0))) + min(max(q.x, max(q.y, q.z)), 0.0);
}
// one strip: a shallow wedge (thicker at one edge), so its faces are not parallel and it throws the picture aside like a
// thin prism instead of only nudging it like a window pane. An exact distance (a convex shape cut from planes).
fn strip(p: vec3f, half: f32) -> f32 {
  let c = cos(u.detail);
  let s = sin(u.detail);
  let q = vec2f(p.x * c - p.z * s, p.x * s + p.z * c);
  // the two faces lean toward each other: normals (-+slope, +-1) normalised
  // The lean is an angle of its own (the Wedge setting), not a share of the thickness: tied to the thickness it grew
  // with the number of strips until almost every ray was trapped inside and came out as coloured noise.
  // The strip is never thinner than a fifth of its thickness at the thin edge.
  let slope = min(u.wedge, 0.8 * u.thick / half);
  let inv = 1.0 / sqrt(1.0 + slope * slope);
  let front = (q.y - u.thick - slope * q.x) * inv;
  let back = (-q.y - u.thick - slope * q.x) * inv;
  let m = max(max(abs(q.x) - half, abs(p.y) - 1.0), max(front, back));
  return m;
}
fn rot2(p: vec2f, a: f32) -> vec2f { let c = cos(a); let s = sin(a); return vec2f(p.x * c - p.y * s, p.x * s + p.y * c); }
// distance from a point (in the glass's own space, about -1..1) to its surface; negative inside
fn shape(p: vec3f) -> f32 {
  let k = i32(u.shape);
  let n = max(1.0, u.count);
  if (k == 0) {
    // Flat strips side by side, each turned on its long axis. A point can be nearest to the strip NEXT to the one whose
    // slot it is in (the strips are turned, so they reach over the slot lines): measure to this strip and both neighbours.
    // Only whole strips exist, so the pane ends on a strip, never part-way through one.
    let pitch = 2.0 / n;
    let slot = clamp(floor((p.x + 1.0) / pitch), 0.0, n - 1.0);
    var d = 1.0e9;
    for (var j = -2; j <= 2; j++) {
      let idx = slot + f32(j);
      if (idx < 0.0 || idx > n - 1.0) { continue; }
      // wide enough to reach into its neighbours whatever its angle: the strips fuse into ONE piece of glass with a
      // stepped face, so light never has to cross a thin air gap between two strips (that was the sparkle at the joints)
      d = min(d, strip(vec3f(p.x + 1.0 - (idx + 0.5) * pitch, p.y, p.z), pitch * 0.52 / max(cos(u.detail), 0.35)));
    }
    return d;
  }
  if (k == 1) {
    // Reeded glass: a pane with a flat back and a front of gentle ridges. (Whole round rods looked right from the
    // front only: toward the edge of a rod the light is bent past all reason and comes out as noise.)
    let pitch = 2.0 / n;
    let c = (fract((p.x + 1.0) / pitch) - 0.5) * pitch;
    let depth = pitch * 0.22;
    let front = p.z - u.thick - depth * (cos(c / pitch * TAU) - 1.0) * 0.5 - depth;
    // the ridge is at most this steep, which is what keeps the distance from being overestimated
    return max(max(front * 0.82, -p.z - u.thick), max(abs(p.x) - 1.0, abs(p.y) - 1.0));
  }
  if (k == 2) {
    // triangular prism lying along y
    let q = vec2f(abs(p.x), p.z);
    let tri = max(q.x * 0.8660254 + q.y * 0.5, -q.y) - 0.4;
    return max(tri, abs(p.y) - 1.0);
  }
  if (k == 3) { return length(p) - 0.8; }
  if (k == 4) { return sdBox(p, vec3f(0.6)) - 0.02; }
  if (k == 5) { let q = abs(p); return (q.x + q.y + q.z - 0.9) * 0.57735; }
  if (k == 6) { let q = abs(p * vec3f(1.0, 0.45, 1.0)); return (q.x + q.y + q.z - 0.5) * 0.4; }
  if (k == 7) {
    // two bowls of glass back to back
    let r = 1.6;
    let off = r - u.thick * 1.5 - 0.05;
    return max(length(p - vec3f(0.0, 0.0, off)) - r, length(p + vec3f(0.0, 0.0, off)) - r);
  }
  if (k == 8) { let q = vec2f(length(p.xy) - 0.62, p.z); return length(q) - 0.22; }
  if (k == 9) { return max(length(p.xz) - 0.45, abs(p.y) - 1.0); }
  if (k == 10) {
    let q = abs(p);
    return max(max(q.x * 0.8660254 + q.z * 0.5, q.z) - 0.45, q.y - 1.0);
  }
  if (k == 11) { return sdBox(p, vec3f(1.0, 1.0, u.thick)); }
  if (k == 12) {
    // a pane whose front ripples
    let ripple = 0.5 * u.thick * sin(p.x * n * 1.5708 + sin(p.y * 2.0) * u.detail * 2.0);
    return max(sdBox(p, vec3f(1.0, 1.0, u.thick * 2.0)), p.z - u.thick - ripple) * 0.6;
  }
  // pyramid: the top half of a diamond
  let q = abs(p - vec3f(0.0, -0.35, 0.0));
  return max((q.x + q.y + q.z - 1.0) * 0.57735, -(p.y + 0.35));
}
fn toGlass(p: vec3f) -> vec3f {
  let q = p - u.pos;
  return vec3f(dot(q, u.r0), dot(q, u.r1), dot(q, u.r2)) / u.scale;
}
fn map(p: vec3f) -> f32 { return shape(toGlass(p)) * u.scale; }
fn normalAt(p: vec3f) -> vec3f {
  let e = vec2f(1.0, -1.0) * 0.0015;
  return normalize(e.xyy * map(p + e.xyy) + e.yyx * map(p + e.yyx) + e.yxy * map(p + e.yxy) + e.xxx * map(p + e.xxx));
}
// where a ray that left the glass lands on the picture, as a picture position
fn landing(q: vec3f, d: vec3f, aspect: f32) -> vec2f {
  var hit = q.xy;
  if (d.z < -0.02) { hit = q.xy + d.xy * ((-u.back - q.z) / d.z); }
  let s = hit * u.cam / (u.cam + u.back);
  var st = vec2f(s.x / aspect, -s.y) * 0.5 + 0.5;
  st = 1.0 - abs(1.0 - fract(st * 0.5) * 2.0);
  return st;
}
// through the glass with one bending strength; returns where on the picture it lands
fn through(p0: vec3f, rd: vec3f, n0: vec3f, ior: f32, aspect: f32) -> vec2f {
  var d = refract(rd, n0, 1.0 / ior);
  if (dot(d, d) < 0.5) { d = rd; }
  var p = p0 - n0 * 0.004;
  // glass thinner than the step in (a knife edge): there is no inside to walk, the ray goes straight on
  if (map(p) > 0.0) { return landing(p0, rd, aspect); }
  // up to two inside bounces: a ray that cannot get out (total reflection) is mirrored back in
  for (var b = 0; b < 2; b++) {
    var t = 0.0;
    for (var i = 0; i < 40; i++) {
      let dist = -map(p + d * t);
      if (dist < 0.0012) { break; }
      t += max(dist, 0.004);
      if (t > 6.0) { break; }
    }
    p = p + d * t;
    // step back inside a hair before reading the slope: right on an edge the slope is undefined and gives noise
    let n = -normalAt(p - d * 0.002);
    let o = refract(d, n, ior);
    if (dot(o, o) > 0.5) { return landing(p + o * 0.004, o, aspect); }
    d = reflect(d, n);
    p = p + d * 0.006;
  }
  // still trapped after two bounces (a ray that came in through an edge): where it ends up is anybody's guess and
  // differs from pixel to pixel, so show what lies straight behind instead of noise
  return landing(p0, rd, aspect);
}
// one ray through the point px of the frame (pixels, need not be a pixel centre)
fn shade(px: vec2f) -> vec4f {
  let aspect = u.size.x / u.size.y;
  let uv = px / u.size;
  let src0 = textureSampleLevel(src, smp, uv, 0.0);
  let s = (uv - 0.5) * vec2f(aspect, -1.0) * 2.0;
  let ro = vec3f(0.0, 0.0, u.cam);
  let rd = normalize(vec3f(s, -u.cam));
  var t = max(0.0, u.cam - u.reach);
  var hit = false;
  var near = 1.0e9;
  for (var i = 0; i < 64; i++) {
    let dist = map(ro + rd * t);
    near = min(near, dist);
    if (dist < 0.0012) { hit = true; break; }
    t += dist;
    if (t > u.cam + u.reach) { break; }
  }
  if (!hit) { return src0; }
  let p = ro + rd * t;
  var n = normalAt(p);
  if (u.frost > 0.0) {
    // frosted: the surface points every which way on a small scale
    let j = vec3f(hash21(px), hash21(px + 17.0), hash21(px + 41.0)) - 0.5;
    n = normalize(n + j * u.frost);
  }
  let r = unpremul(textureSampleLevel(src, smp, through(p, rd, n, u.ior - u.disp, aspect), 0.0));
  let g = unpremul(textureSampleLevel(src, smp, through(p, rd, n, u.ior, aspect), 0.0));
  let b = unpremul(textureSampleLevel(src, smp, through(p, rd, n, u.ior + u.disp, aspect), 0.0));
  var col = vec3f(r.r, g.g, b.b) * tint_at(uv).rgb;
  // mirror: more at grazing angles; it shows the picture as if it surrounded the glass
  let cosi = clamp(dot(-rd, n), 0.0, 1.0);
  let f0 = pow((u.ior - 1.0) / (u.ior + 1.0), 2.0);
  let fres = (f0 + (1.0 - f0) * pow(1.0 - cosi, 5.0)) * u.mirror;
  let rr = reflect(rd, n);
  var ruv = vec2f(rr.x / aspect, -rr.y) * 0.5 + 0.5;
  ruv = 1.0 - abs(1.0 - fract(ruv * 0.5) * 2.0);
  let refl = unpremul(textureSampleLevel(src, smp, ruv, 0.0)).rgb;
  col = mix(col, refl, clamp(fres, 0.0, 1.0));
  // the glint of a lamp up and to the left of the camera
  let lamp = normalize(vec3f(-0.5, 0.7, 0.6));
  col += u.glint * pow(max(dot(rr, lamp), 0.0), 48.0);
  let a = max(max(r.a, g.a), b.a);
  return premul(vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), max(a, src0.a)));
}
// Several rays per pixel, spread over the pixel. At an edge of the glass neighbouring rays take very different paths;
// one ray per pixel shows that as a jagged, sparkling line, the average of several as a clean one.
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let n = i32(u.rays);
  if (n <= 1) { return shade(px); }
  var acc = vec4f(0.0);
  for (var j = 0; j < n; j++) {
    for (var i = 0; i < n; i++) {
      // a slightly turned grid, so no row of samples lines up with a vertical or horizontal edge
      let o = (vec2f(f32(i), f32(j)) + 0.5) / f32(n) - 0.5;
      acc += shade(px + vec2f(o.x + o.y * 0.25, o.y - o.x * 0.25));
    }
  }
  return acc / f32(n * n);
}`;

const reference = defineNode({
  ...node,
  id: 'glass-reference',
  render(ctx: any) {
    const p = ctx.params;
    const src = ctx.in.image;
    if (!src) return { image: src };
    const time = ctx.time;
    const ph = time.phase;
    const TAU = Math.PI * 2;
    const loop = time.loop ? time.loopSeconds : 0;
    const deg = Math.PI / 180;
    const sw = p.sway * deg;
    const w = (k: number) => wander(time.seconds, p.swaySpeed, 0.45, p.seed + k, loop);
    const rot = glassRotation(
      p.tilt * deg + ph * TAU * Math.round(p.spinTilt) + sw * w(1),
      p.turn * deg + ph * TAU * Math.round(p.spinTurn) + sw * w(2),
      p.roll * deg + ph * TAU * Math.round(p.spinRoll) + sw * 0.5 * w(3),
    );
    const aspect = src.width / src.height;
    const pos = p.position as number[];
    const scale = Math.max(0.02, p.size);
    const cs = colorSources(ctx, ['tint']);
    const image = ctx.gpu.pass({
      label: 'ref-glass',
      size: src,
      textures: { src, ...cs.textures },
      uniforms: {
        ...cs.uniforms,
        shape: GLASS_SHAPES[p.shape as string]?.id ?? 0,
        scale,
        pos: [(pos[0] - 0.5) * 2 * aspect + p.drift * 2 * w(4), -(pos[1] - 0.5) * 2 + p.drift * 2 * w(5), 0],
        // the matrix turns the glass; its transpose (these rows used as columns) brings a point into the glass's space
        r0: [rot[0][0], rot[1][0], rot[2][0]],
        r1: [rot[0][1], rot[1][1], rot[2][1]],
        r2: [rot[0][2], rot[1][2], rot[2][2]],
        count: p.count,
        detail: p.detail * deg,
        thick: p.thickness,
        wedge: Math.tan((Math.max(0, p.wedge) * Math.PI) / 180),
        ior: Math.max(1.0001, p.ior),
        disp: Math.min(p.dispersion, Math.max(0, p.ior - 1.0001)),
        back: p.distance,
        cam: 4,
        reach: scale * 1.9 + 0.2,
        rays: p.quality === 'fast' ? 1 : p.quality === 'best' ? 3 : 2,
        mirror: p.mirror,
        glint: p.glint,
        frost: p.frost * 0.6,
      },
      wgsl: cs.wgsl + REFERENCE,
    });
    return { image };
  },
} as never);

describe('glass: same bytes as before', () => {
  it('every shape, default and extreme turns, tiny and huge, all edge qualities', async () => {
    const t = await harness([reference]);
    const hash = (x: number, y: number) => ((Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 3) >>> 0;
    const image = t.fromFn(128, 72, (x, y) => [hash(x, y) & 255, (y * 255) / 72, (x * 255) / 128, x < 20 ? (y * 7) & 255 : 255]);
    const problems: string[] = [];
    const check = async (params: Record<string, unknown>) => {
      const got = await t.pixels((await t.run('glass', params, { image })).image as ImageValue);
      const want = await t.pixels((await t.run('glass-reference', params, { image })).image as ImageValue);
      let max = 0;
      for (let k = 0; k < want.data.length; k++) max = Math.max(max, Math.abs(got.data[k] - want.data[k]));
      if (max > 0 || got.data.length !== want.data.length) problems.push(`${JSON.stringify(params)}: max diff ${max}`);
    };
    for (const shape of Object.keys(GLASS_SHAPES)) {
      await check({ shape, sway: 0, drift: 0 });
      await check({ shape, size: 0.3, tilt: 90, turn: 47, roll: -133, position: [0.2, 0.7], quality: 'fast', frost: 0.4 });
      await check({ shape, size: 2.6, tilt: -35, turn: 88, ior: 2.4, dispersion: 0.3, thickness: 0.6, quality: 'fast' });
      await check({ shape, size: 0.05, quality: 'fast' });
    }
    for (const p of [{ count: 40, detail: 80, wedge: 40 }, { count: 1, detail: -75, wedge: 0, thickness: 0.01 }, { quality: 'best' }]) await check(p);
    expect(problems).toEqual([]);
  }, 600000);
});
