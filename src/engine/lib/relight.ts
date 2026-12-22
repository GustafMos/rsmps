/**
 * The GPU passes of the Relight node: a picture plus its depth map, lit by a set of 3D lights (lib/lights.ts).
 *
 * The depth map becomes a 2.5D surface seen by the camera: a pixel's distance along the camera's forward axis is
 * `focus + relief * (0.5 - depth)` (focus = camera to target, depth white = near). The lights and the camera are in the same world
 * as the 3D nodes, and the lamps are the 3D Scene's own list and WGSL (lib/lights.ts), so one Light lights a 3D Scene and a video alike.
 *
 *   snap    the depth's own size: the in-between values along an outline (antialiasing, a linear resize) are a surface that does not
 *           exist, so each goes to the nearer side. Everything after reads this, the full-size pixel included.
 *   prep    work size: depth, smoothed without crossing edges (r), snapped only (g)
 *   geo     world normal (rgb) and distance minus focus (a; the offset keeps 16 bit floats fine-grained)
 *   light   compute: diffuse light with screen-space shadows, the highlights and the glow in the air (three textures)
 *   blur    two passes (step 1, then 2) guided by depth and normal, to remove the shadow jitter grain
 *   final   full size: upsample guided by depth, then add the light to the picture in linear light
 * Noise depends only on the pixel position, never on time. Nothing is read back.
 */
import type { CameraValue, ImageValue, MaskValue, NodeGpu } from '../types';
import { cameraBasis } from './gen-camera';
import { lightCompute } from './light-compute';
import { AIR_GAIN, LAMP_EXTRA_WGSL, LAMP_WGSL, LIGHT_FLOATS, packLamps, type LightSpec } from './lights';

export const RELIGHT_LONG = 960;
export const RELIGHT_LONG_FINAL = 1920;
const SHADOW_STEPS = 24;

/**
 * The lamp of "Relight this", of the template and the built-in one while no Light is wired: warm, from the upper left, in front (the
 * 3D Light's settings, so the wired lamp looks exactly like the built-in one).
 */
export const VIDEO_LAMP = { posX: -1.05, posY: 0.95, posZ: -1.3, brightness: 4, reach: 20, size: 0.35, color: [1, 0.86, 0.66, 1] } as const;

/** The camera of a 3D Camera node at its defaults, so the same Light lands the same on a 3D Scene and on a video. */
export const RELIGHT_CAMERA: CameraValue = {
  kind: 'camera', projection: 'perspective', fov: 40, orthoSize: 3, position: [0, 0, -4.5], target: [0, 0, 0], roll: 0, shift: [0, 0],
};

export interface RelightSpec {
  /** The picture to light, or null: a plain grey stand-in of `size`. */
  picture: ImageValue | null;
  /** White = near, or null: a made-up ball on a wall. */
  depth: ImageValue | null;
  mask: MaskValue | null;
  size: { width: number; height: number; unit: number };
  camera: CameraValue;
  lamps: readonly LightSpec[];
  final: boolean;
  relief: number;
  smooth: number;
  detail: number;
  round: number;
  thickness: number;
  shadows: boolean;
  keep: number;
  haze: number;
  shininess: number;
  wantPass: boolean;
  /** The depth is an exact render (the picture's own depth layer): it is the distance along the ray, not along the camera's forward axis. */
  ray: boolean;
}

/** A 3x3 of depth values further apart than this is an outline: its in-between values are snapped to one side. */
const SNAP_STEP = 0.08;

/** `from` = the depth map as wired (or the picture's own). Run twice: a resized outline can be two texels wide. */
const SNAP = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = vec2i(px);
  let hi = vec2i(textureDimensions(src)) - 1;
  let c = clamp(textureLoad(src, clamp(p, vec2i(0), hi), 0).r, 0.0, 1.0);
  var mn = c;
  var mx = c;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let v = clamp(textureLoad(src, clamp(p + vec2i(i, j), vec2i(0), hi), 0).r, 0.0, 1.0);
      mn = min(mn, v);
      mx = max(mx, v);
    }
  }
  var d = c;
  if (mx - mn > ${SNAP_STEP}) { d = select(mn, mx, mx - c < c - mn); }
  return vec4f(d, d, d, 1.0);
}`;

/** Depth and picture of the stand-in: a ball in front of a wall. */
const DEMO = /* wgsl */ `
fn demoDepth(uv: vec2f, size: vec2f) -> f32 {
  let p = (uv - 0.5) * size / min(size.x, size.y);
  let r = length(p - vec2f(0.0, 0.04)) / 0.3;
  if (r < 1.0) { return 0.5 + 0.3 * sqrt(1.0 - r * r); }
  return 0.2;
}
`;

/** Camera geometry shared by the fragment pass and the compute pass: they read `eye`, `camR`, `camU`, `camF` and `lens`. */
const GEOM = (u: string) => /* wgsl */ `
fn screenOf(px: vec2f, sz: vec2f) -> vec2f {
  let s = (px - 0.5 * sz) / (0.5 * min(sz.x, sz.y));
  return vec2f(s.x, -s.y) - 2.0 * ${u}.lens.xy;
}
fn worldAt(px: vec2f, sz: vec2f, z: f32) -> vec3f {
  let s = screenOf(px, sz);
  let spread = select(${u}.eye.w * z, ${u}.camU.w, ${u}.camR.w > 0.5);
  return ${u}.eye.xyz + ${u}.camF.xyz * z + (${u}.camR.xyz * s.x + ${u}.camU.xyz * s.y) * spread;
}
`;

const PREP_SMOOTH = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let t = u.spread / u.size;
  let c = textureSampleLevel(src, smpNearest, uv, 0.0);
  var sum = 0.0;
  var w = 0.0;
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let v = textureSampleLevel(src, smpNearest, uv + t * vec2f(f32(i), f32(j)), 0.0).r;
      let dv = (v - c.r) / 0.04;
      let k = exp(-dv * dv - f32(i * i + j * j) * 0.2);
      sum += v * k;
      w += k;
    }
  }
  return vec4f(sum / w, c.g, 0.0, 1.0);
}`;

const GEO = /* wgsl */ `
${GEOM('u')}
/** Distance along the forward axis, minus the focus. */
fn zAt(px: vec2f) -> f32 {
  let off = u.relief * (0.5 - textureSampleLevel(dp, smpNearest, px / u.size, 0.0).r);
  if (u.ray < 0.5 || u.camR.w > 0.5) { return off; }
  return (u.camF.w + off) / length(vec3f(screenOf(px, u.size) * u.eye.w, 1.0)) - u.camF.w;
}
fn pointAt(px: vec2f) -> vec3f { return worldAt(px, u.size, u.camF.w + zAt(px)); }
fn lum(px: vec2f) -> f32 { return luma(unpremul(textureSampleLevel(pic, smp, px / u.size, 0.0)).rgb); }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let st = u.step;
  let lo = vec2f(0.5);
  let hi = u.size - vec2f(0.5);
  let z = zAt(px);
  let c = pointAt(px);
  let r = pointAt(clamp(px + vec2f(st, 0.0), lo, hi)); let l = pointAt(clamp(px - vec2f(st, 0.0), lo, hi));
  let d = pointAt(clamp(px + vec2f(0.0, st), lo, hi)); let t = pointAt(clamp(px - vec2f(0.0, st), lo, hi));
  // the nearer neighbour on each axis, so a silhouette does not tilt the surface
  var dx = r - c;
  if (px.x + st > hi.x || (px.x - st >= lo.x && length(c - l) < length(r - c))) { dx = c - l; }
  var dy = d - c;
  if (px.y + st > hi.y || (px.y - st >= lo.y && length(c - t) < length(d - c))) { dy = c - t; }
  let view = normalize(c - select(u.eye.xyz, c - u.camF.xyz, u.camR.w > 0.5));
  var n = cross(dx, dy);
  if (length(n) < 1e-10) { n = -view; }
  n = normalize(n);
  if (dot(n, view) > 0.0) { n = -n; }
  // rounded silhouettes: where the surface drops away beside this pixel, lean the normal outward, so a light behind rims it
  var band = 0.0;
  if (u.roundEdge > 0.0) {
    let reach = max(3.0, 0.02 * min(u.size.x, u.size.y));
    var out2 = vec2f(0.0);
    var hits = 0.0;
    for (var i = 0; i < 24; i++) {
      let a = f32(i % 12) * 0.5235988;
      let o = vec2f(cos(a), sin(a));
      let q = px + o * reach * select(1.0, 0.45, i >= 12);
      if (q.x < 0.0 || q.y < 0.0 || q.x > u.size.x || q.y > u.size.y) { continue; }
      let k = smoothstep(0.12, 0.35, zAt(q) - z);
      out2 += o * k;
      hits += k;
    }
    if (hits > 0.0 && length(out2) > 1e-4) {
      let o = normalize(out2);
      let rim = normalize(u.camR.xyz * o.x - u.camU.xyz * o.y + u.camF.xyz * 1.3);
      band = smoothstep(0.0, 10.0, hits) * u.roundEdge;
      if (band > 0.0) { n = rim; }
    }
  }
  // the picture's brightness as fine relief (not across an outline: there the brightness jumps because the thing ends)
  var step_ = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) { step_ = max(step_, abs(zAt(clamp(px + vec2f(f32(i), f32(j)) * st * 2.0, lo, hi)) - z)); }
  }
  let gx = clamp(lum(px + vec2f(st, 0.0)) - lum(px - vec2f(st, 0.0)), -0.3, 0.3);
  let gy = clamp(lum(px + vec2f(0.0, st)) - lum(px - vec2f(0.0, st)), -0.3, 0.3);
  n = normalize(n - u.detail * 3.0 * (1.0 - smoothstep(0.08, 0.16, step_)) * (u.camR.xyz * gx - u.camU.xyz * gy));
  // the length says how much of an outline this is: 1 = none of it, 2 = all of it
  return vec4f(n * (1.0 + band), z);
}`;

const LIGHT = /* wgsl */ `
struct U { size: vec4f, eye: vec4f, camR: vec4f, camU: vec4f, camF: vec4f, lens: vec4f, opt: vec4f };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> lights: array<vec4f>;
@group(0) @binding(2) var geo: texture_2d<f32>;
@group(0) @binding(3) var roundTex: texture_2d<f32>;
@group(0) @binding(4) var litTex: texture_storage_2d<rgba16float, write>;
@group(0) @binding(5) var specTex: texture_storage_2d<rgba16float, write>;
@group(0) @binding(6) var airTex: texture_storage_2d<rgba16float, write>;
${LAMP_WGSL}
${LAMP_EXTRA_WGSL}
${GEOM('u')}
fn lum3(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
/** A fine, even noise that a small blur removes well. */
fn grain(px: vec2f) -> f32 { return fract(52.9829189 * fract(dot(px, vec2f(0.06711056, 0.00583715)))); }

/** Is the way from p toward the light free of the depth surface? (rays that leave the picture are lit) */
fn visible(p: vec3f, ray: vec4f, offset: f32, origin: vec2f, originZ: f32) -> f32 {
  let sz = u.size.xy;
  let near = max(4.0, 0.025 * min(sz.x, sz.y));
  let reach = min(ray.w, max(u.opt.w * 1.5, 3.0));
  // going away from the camera: a picture's backdrop is a thin sheet, a lamp behind it is not hidden by it
  let away = dot(ray.xyz, u.camF.xyz) > 0.0;
  for (var k = 0; k < ${SHADOW_STEPS}; k++) {
    let s = (f32(k) + offset) / ${SHADOW_STEPS}.0;
    let q = p + ray.xyz * (reach * s * (0.35 + 0.65 * s));
    let v = q - u.eye.xyz;
    let z = dot(v, u.camF.xyz);
    if (z < 0.05) { break; }
    let spread = select(u.eye.w * z, u.camU.w, u.camR.w > 0.5);
    let sc = vec2f(dot(v, u.camR.xyz), dot(v, u.camU.xyz)) / spread + 2.0 * u.lens.xy;
    let px = vec2f(sc.x, -sc.y) * 0.5 * min(sz.x, sz.y) + 0.5 * sz;
    if (px.x < 0.0 || px.y < 0.0 || px.x >= sz.x || px.y >= sz.y) { break; }
    let behind = z - (textureLoad(geo, vec2i(px), 0).a + u.camF.w);
    // right beside the start, a surface at about the start's own depth is the same surface: else a rounded edge would shade its own rim
    if (away && (z - behind) - originZ > 0.25) { continue; }
    if (behind > 0.04 && behind < u.opt.x && (length(px - origin) > near || behind - (z - originZ) > 0.25)) { return 0.0; }
  }
  return 1.0;
}

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let sz = u.size.xy;
  if (f32(id.x) >= sz.x || f32(id.y) >= sz.y) { return; }
  let px = vec2f(id.xy) + 0.5;
  let g = textureLoad(geo, vec2i(id.xy), 0);
  let n = g.rgb;
  let round = textureLoad(roundTex, vec2i(id.xy), 0).rgb;
  let band = max(length(round) - 1.0, 0.0);
  let edge = normalize(round);
  let p = worldAt(px, sz, u.camF.w + g.a);
  let o = select(u.eye.xyz, p - u.camF.xyz * (u.camF.w + g.a), u.camR.w > 0.5);
  let far = length(p - o);
  let dir = (p - o) / max(far, 1e-4);
  let start = p + n * 0.03;
  let rays = u32(u.opt.z);
  var diffuse = vec3f(0.0);
  var spec = vec3f(0.0);
  var air = vec3f(0.0);
  for (var i = 0u; i < u32(lights[0].x); i++) {
    let l = lampAt(i);
    let turn = f32(i) * 5.588238;
    let noise = grain(px + turn);
    if (u.lens.z > 0.0) { air += lampGlow(l, o, dir, far); }
    // what arrives, exactly as the 3D Scene counts it
    let a = lampIn(l, p);
    // rounded outlines only ever catch more light (the rim of a lamp behind): they never shade one, so no dark line round things
    let own = max((dot(n, a.L) + a.wrap) / (1.0 + a.wrap), 0.0);
    let nl = max(own, band * max((dot(edge, a.L) + a.wrap) / (1.0 + a.wrap), 0.0));
    if (nl <= 0.0 || a.at <= 1e-5) { continue; }
    // what the rounded outline adds for a lamp behind: the thing's own bulk does not shade its rim
    let rim = max(nl - own, 0.0) * smoothstep(0.0, 0.3, dot(a.L, u.camF.xyz));
    var vis = 1.0;
    // cube -1 = this lamp casts none
    if (u.opt.y > 0.5 && l.cube < -1.5) {
      var seen = 0.0;
      for (var r = 0u; r < rays; r++) {
        let xi = vec2f(fract(grain(px.yx + turn + 17.0) + f32(r) / f32(rays)), fract(noise + f32(r) * 0.618034));
        seen += visible(start, lampRay(l, start, xi), fract(noise + f32(r) * 0.381966), px, u.camF.w + g.a);
      }
      vis = seen / f32(rays);
    }
    diffuse += l.col * (a.at * ((nl - rim) * vis + rim));
    spec += l.col * (a.at * vis * pow(max(dot(n, normalize(a.L - dir)), 0.0), 48.0) * select(1.0, 0.0, dot(n, a.L) <= 0.0));
  }
  textureStore(litTex, vec2i(id.xy), vec4f(diffuse, 1.0));
  textureStore(specTex, vec2i(id.xy), vec4f(spec, 1.0));
  textureStore(airTex, vec2i(id.xy), vec4f(air * u.lens.z * ${AIR_GAIN}, 1.0));
}
`;

/** One a-trous pass: a 5x5 with `gap` texels between the taps. */
const BLUR = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = vec2i(px);
  let hi = vec2i(u.size) - 1;
  let c = textureLoad(geo, p, 0);
  var sum = vec4f(0.0);
  var w = 0.0;
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let q = clamp(p + vec2i(i, j) * i32(u.gap), vec2i(0), hi);
      let g = textureLoad(geo, q, 0);
      let dz = (g.a - c.a) / (0.08 * u.gap);
      let k = exp(-dz * dz - f32(i * i + j * j) * 0.18) * pow(max(dot(normalize(g.rgb), normalize(c.rgb)), 0.0), 16.0) + select(0.0, 1e-4, i == 0 && j == 0);
      sum += textureLoad(lit, q, 0) * k;
      w += k;
    }
  }
  return sum / w;
}`;

/** `pass`: the added light alone on black; else the picture with the light on it. */
const finalWgsl = (pass: boolean, demo: boolean, hasDepth: boolean, hasMask: boolean) => /* wgsl */ `
${DEMO}
/**
 * Straight up to 0.8 (the same light as on a 3D Scene), then a soft shoulder that never reaches past 1. The shoulder goes by the
 * strongest channel so a coloured light keeps its hue; a quarter of the per-channel result lets very strong light still pale a little.
 */
fn roll(x: vec3f) -> vec3f { return select(0.8 + 0.2 * (1.0 - exp(-(x - 0.8) / 0.2)), x, x <= vec3f(0.8)); }
fn shoulder(x: vec3f) -> vec3f {
  let m = max(x.r, max(x.g, x.b));
  if (m <= 0.8) { return x; }
  return mix(x * (roll(vec3f(m)).r / m), roll(x), 0.25);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let ld = vec2f(textureDimensions(lit));
  let d = ${hasDepth ? 'textureSampleLevel(depthMap, smpNearest, uv, 0.0).r' : 'demoDepth(uv, u.size)'};
  // joint upsample: the four low-size texels around, each counting by how close its depth is to this pixel's
  let at = uv * ld - 0.5;
  let base = floor(at);
  let f = at - base;
  var light = vec3f(0.0);
  var shine = vec3f(0.0);
  var air = vec3f(0.0);
  var w = 0.0;
  for (var k = 0; k < 4; k++) {
    let o = vec2f(f32(k & 1), f32(k >> 1u));
    let q = vec2i(clamp(base + o, vec2f(0.0), ld - 1.0));
    let dd = (d - textureLoad(prep, q, 0).g) / 0.03;
    let kw = mix(1.0 - f.x, f.x, o.x) * mix(1.0 - f.y, f.y, o.y) * exp(-dd * dd);
    light += textureLoad(lit, q, 0).rgb * kw;
    shine += textureLoad(gloss, q, 0).rgb * kw;
    air += textureLoad(airMap, q, 0).rgb * kw;
    w += kw;
  }
  if (w < 0.02) {
    // none of them is on this pixel's side of an edge: the closest in depth a little further out, never a mix of both sides
    var best = vec2i(clamp(base, vec2f(0.0), ld - 1.0));
    var off = 1e9;
    for (var j = -1; j <= 2; j++) {
      for (var i = -1; i <= 2; i++) {
        let q = vec2i(clamp(base + vec2f(f32(i), f32(j)), vec2f(0.0), ld - 1.0));
        let far = abs(d - textureLoad(prep, q, 0).g) + 0.002 * length(vec2f(f32(i), f32(j)) - f);
        if (far < off) { off = far; best = q; }
      }
    }
    light = textureLoad(lit, best, 0).rgb;
    shine = textureLoad(gloss, best, 0).rgb;
    air = textureLoad(airMap, best, 0).rgb;
    w = 1.0;
  }
  light /= w;
  air /= w;
  shine /= w;
  let c = ${demo ? 'vec4f(vec3f(0.6), 1.0)' : 'unpremul(textureSampleLevel(pic, smp, uv, 0.0))'};
  let lin = srgbToLinear(c.rgb);
  let add = lin * light + shine * u.shine * 0.6 + air;
  let only = ${hasMask ? 'textureSampleLevel(onlyHere, smp, uv, 0.0).r' : '1.0'};
  ${
    pass
      ? 'return vec4f(linearToSrgb(shoulder(add)) * only * c.a, c.a);'
      : `let kept = lin * u.keep;
  // the added light fills what room is left below white, so nothing clips
  let room = max(1.0 - kept, vec3f(1e-3));
  let res = kept + (1.0 - kept) * shoulder(add / room);
  return vec4f(mix(c.rgb, linearToSrgb(res), only) * c.a, c.a);`
  }
}`;

export function relight(gpu: NodeGpu, s: RelightSpec): { image: ImageValue; light: ImageValue | null } {
  const { width, height, unit } = s.size;
  const long = Math.max(width, height);
  const k = Math.min(1, (s.final ? RELIGHT_LONG_FINAL : RELIGHT_LONG) / long);
  const work = { width: Math.max(8, Math.round(width * k)), height: Math.max(8, Math.round(height * k)), unit: unit * k };
  const workLong = Math.max(work.width, work.height);
  const demo = !s.depth;

  // the depth with its outlines made sharp: what every pass below reads
  let snapped: ImageValue | null = null;
  if (s.depth) {
    const size = { width: s.depth.width, height: s.depth.height, unit: s.depth.unit };
    const once = gpu.pass({ label: 'relight snap', size, format: 'rgba16float', textures: { src: s.depth }, wgsl: SNAP });
    snapped = gpu.pass({ label: 'relight snap again', size, format: 'rgba16float', textures: { src: once }, wgsl: SNAP });
    gpu.recycle(once);
  }

  let prep = gpu.pass({
    label: 'relight prep',
    size: work,
    format: 'rgba16float',
    textures: snapped ? { depthMap: snapped } : {},
    wgsl: /* wgsl */ `${DEMO}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let d = ${snapped ? 'textureSampleLevel(depthMap, smpNearest, uv, 0.0).r' : 'demoDepth(uv, u.size)'};
  return vec4f(d, d, 0.0, 1.0);
}`,
  });
  if (s.smooth > 0) {
    const first = Math.max(0.5, s.smooth * 2 * (workLong / 960));
    for (const spread of [first, first * 2.5]) {
      const prev = prep;
      prep = gpu.pass({ label: 'relight smooth', size: work, format: 'rgba16float', textures: { src: prev }, uniforms: { spread }, wgsl: PREP_SMOOTH });
      gpu.recycle(prev);
    }
  }

  const cam = s.camera;
  const basis = cameraBasis(cam);
  const focus = Math.max(0.1, Math.hypot(cam.position[0] - cam.target[0], cam.position[1] - cam.target[1], cam.position[2] - cam.target[2]));
  const ortho = cam.projection === 'orthographic';
  const tanHalf = Math.tan((Math.min(150, Math.max(1, cam.fov)) * Math.PI) / 360);
  const eye = [...basis.position, tanHalf];
  const camR = [...basis.right, ortho ? 1 : 0];
  const camU = [...basis.up, Math.max(0.001, cam.orthoSize) / 2];
  const camF = [...basis.forward, focus];
  const lens = [cam.shift[0], cam.shift[1], s.haze, 0];

  const pictureGrey = s.picture ?? gpu.pass({ label: 'relight grey', size: work, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.6, 0.6, 0.6, 1.0); }' });
  const geoUniforms = { eye, camR, camU, camF, lens, relief: s.relief, detail: s.detail, step: Math.max(1, Math.round(workLong / 480)), ray: s.ray ? 1 : 0 };
  const normals = (label: string, roundEdge: number) =>
    gpu.pass({ label, size: work, format: 'rgba16float', textures: { dp: prep, pic: pictureGrey }, uniforms: { ...geoUniforms, roundEdge }, wgsl: GEO });
  const geo = normals('relight normals', 0);
  const rounded = s.round > 0 ? normals('relight round edges', s.round) : null;
  if (!s.picture) gpu.recycle(pictureGrey);

  const data = new Float32Array(LIGHT_FLOATS);
  packLamps(data, s.lamps, 0, null);
  const lit = gpu.alloc(work.width, work.height, work.unit, 'rgba16float');
  const gloss = gpu.alloc(work.width, work.height, work.unit, 'rgba16float');
  const air = gpu.alloc(work.width, work.height, work.unit, 'rgba16float');
  lightCompute(gpu, {
    label: 'relight light',
    code: LIGHT,
    uniforms: new Float32Array([work.width, work.height, 0, 0, ...eye, ...camR, ...camU, ...camF, ...lens, s.thickness, s.shadows ? 1 : 0, s.final ? 4 : 2, s.relief]),
    lamps: data,
    textures: [geo, rounded ?? geo],
    outputs: [lit, gloss, air],
    size: work,
  });
  // guided by the rounded normals where there are any, or the narrow rim of a lamp behind would be averaged away
  const guide = rounded ?? geo;
  const blur = (label: string, from: ImageValue): ImageValue => {
    const once = gpu.pass({ label, size: work, format: 'rgba16float', textures: { lit: from, geo: guide }, uniforms: { gap: 1 }, wgsl: BLUR });
    const twice = gpu.pass({ label: `${label} wide`, size: work, format: 'rgba16float', textures: { lit: once, geo: guide }, uniforms: { gap: 2 }, wgsl: BLUR });
    gpu.recycle(once);
    return twice;
  };
  const smoothed = blur('relight blur', lit);
  const shine = blur('relight blur shine', gloss);
  gpu.recycle(lit);
  gpu.recycle(gloss);
  gpu.recycle(geo);
  if (rounded) gpu.recycle(rounded);

  const textures: Record<string, ImageValue | MaskValue> = { lit: smoothed, gloss: shine, airMap: air, prep };
  if (snapped) textures.depthMap = snapped;
  if (s.picture) textures.pic = s.picture;
  if (s.mask) textures.onlyHere = s.mask;
  const uniforms = { keep: s.keep, shine: s.shininess };
  const image = gpu.pass({ label: 'relight', size: s.size, textures, uniforms, wgsl: finalWgsl(false, !s.picture, !demo, !!s.mask) });
  const light = s.wantPass ? gpu.pass({ label: 'relight light pass', size: s.size, textures, uniforms, wgsl: finalWgsl(true, !s.picture, !demo, !!s.mask) }) : null;
  gpu.recycle(smoothed);
  gpu.recycle(shine);
  gpu.recycle(air);
  gpu.recycle(prep);
  if (snapped) gpu.recycle(snapped);
  return { image, light };
}
