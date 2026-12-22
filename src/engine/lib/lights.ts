/**
 * Lamps of a 3D Scene (the 3D Light node, `ModelPart.light`): the list both renderers read, and the WGSL both share.
 *
 * The lights buffer (storage, vec4s) holds fires AND lamps: a header (x = how many lights, y = 1 when the first fire casts shadows,
 * z = side of a shadow cube face, w = how many of them are lamps), then LIGHT_VEC4 vec4 per light:
 *   0  position, reach            2  direction it shines, size          4  right axis of an area light, first shadow layer (-1 casts none,
 *                                                                              -2 casts shadows but has no layer here)
 *   1  linear colour, kind        3  cos inner, cos outer, half width, half height
 * Fires come first (kind 0, written on the graphics card from the flames, only vec4 0 and 1), then lamps (kind 1 point, 2 spot, 3 area, 4 sun).
 * A sun has no place: only its direction, colour and size (softness) count. With a shadow layer the 3D Scene writes its orthographic shadow
 * camera into vec4 0 (eye, half width), 3 (depth range) and 4 (right axis), see `packSunShadow`.
 *
 * The 3D Scene (both renderers) and Relight read this one list with the one `LAMP_WGSL`, so a lamp lights them equally strongly.
 */
import type { ModelPart } from '../types';
// No imports of other lib code here: both renderers read this module's constants while they are being loaded.

export type LightSpec = NonNullable<ModelPart['light']>;

/** At most this many fires light one 3D Scene (the biggest first). */
export const MAX_FIRE_LIGHTS = 8;
/** At most this many lights in all: fires first, the lamps fill the rest (brightest and farthest reaching first). */
export const MAX_LIGHTS = 24;
/** At most this many lamps cast shadows (the first of the list that have Shadows on). */
export const MAX_SHADOW_LAMPS = 4;
export const LIGHT_VEC4 = 5;
export const LIGHT_FLOATS = 4 * (1 + LIGHT_VEC4 * MAX_LIGHTS);

export const LIGHT_KIND = { point: 1, spot: 2, area: 3, sun: 4 } as const;
/** A sun has no reach: this stands for "everywhere". */
export const SUN_REACH = 1e6;
/** Tangent of a sun's half angle per unit of its Size (softness). */
export const SUN_TAN = 0.25;
/** Scales the glow of "Light in the air" (3D Scene and Relight). */
export const AIR_GAIN = 0.1;

const lum = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** The lamps of these parts in the scene's space (each part's matrix applied), brightest times reach first, at most `max`. */
export function lampsOf(parts: readonly ModelPart[], max = MAX_LIGHTS): LightSpec[] {
  const out: LightSpec[] = [];
  for (const q of parts) {
    const l = q.light;
    const m = q.matrix;
    if (!l || m.length !== 16) continue;
    const turn = (v: readonly number[]): [number, number, number] => {
      const r = [0, 1, 2].map((i) => m[i] * v[0] + m[4 + i] * v[1] + m[8 + i] * v[2]);
      const n = Math.hypot(r[0], r[1], r[2]) || 1;
      return [r[0] / n, r[1] / n, r[2] / n];
    };
    const sun = l.kind === 'sun';
    const s = Math.hypot(m[0], m[1], m[2]) || 1; // a model's scale is uniform
    const pos = [0, 1, 2].map((i) => m[i] * l.pos[0] + m[4 + i] * l.pos[1] + m[8 + i] * l.pos[2] + m[12 + i]) as [number, number, number];
    // a sun's softness is an angle: scaling the model does not change it
    const lamp: LightSpec = { ...l, pos, dir: turn(l.dir), right: turn(l.right), up: turn(l.up), size: l.size * (sun ? 1 : s), width: l.width * s, height: l.height * s, reach: sun ? SUN_REACH : l.reach * s };
    if (lum(lamp.color) > 0 && lamp.reach > 0 && pos.every(Number.isFinite)) out.push(lamp);
  }
  // Array.sort is stable: equal lamps keep their wiring order
  return out.sort((a, b) => lum(b.color) * b.reach - lum(a.color) * a.reach).slice(0, Math.max(0, max));
}

/** Which of the lamps get a shadow cube: the first MAX_SHADOW_LAMPS with Shadows on (their indices). */
export const shadowLamps = (lamps: readonly LightSpec[]): number[] => lamps.map((l, i) => (l.shadows ? i : -1)).filter((i) => i >= 0).slice(0, MAX_SHADOW_LAMPS);

/** How many layers of the shadow array a lamp takes: a sun one (orthographic), any other lamp the six faces of a cube. */
export const shadowLayerCount = (l: LightSpec, sunLayers = 1): number => (l.kind === 'sun' ? sunLayers : 6);

/** Write the lamps into a lights buffer after `fires` fire slots. `cubeBase` = the first free shadow layer (null = no layers: Relight and the tracer). Sets the header counts. */
export function packLamps(out: Float32Array, lamps: readonly LightSpec[], fires: number, cubeBase: number | null, sunLayers = 1): void {
  out[0] = fires + lamps.length;
  out[3] = lamps.length;
  const shadowed = cubeBase === null ? [] : shadowLamps(lamps);
  let layer = cubeBase ?? 0;
  lamps.forEach((l, i) => {
    const at = 4 * (1 + LIGHT_VEC4 * (fires + i));
    let cube = l.shadows ? -2 : -1;
    if (shadowed.includes(i)) {
      cube = layer;
      layer += shadowLayerCount(l, sunLayers);
    }
    out.set([
      ...l.pos, l.reach,
      ...l.color, LIGHT_KIND[l.kind],
      ...l.dir, l.size,
      l.coneCos[0], l.coneCos[1], l.width / 2, l.height / 2,
      ...l.right, cube,
    ], at);
  });
}

/** The orthographic camera of a sun's shadow layer: where it looks from, its axes (`up` = cross(dir, right)), half width and depth range. */
export interface SunShadow {
  eye: [number, number, number];
  right: [number, number, number];
  half: number;
  range: number;
}

/** Fit a sun shining along `dir` to the box `lo`..`hi` (the solid parts). */
export function fitSunShadow(dir: readonly number[], lo: readonly number[], hi: readonly number[]): SunShadow {
  const cross = (a: readonly number[], b: readonly number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (v: number[]) => {
    const n = Math.hypot(v[0], v[1], v[2]) || 1;
    return v.map((x) => x / n) as [number, number, number];
  };
  const right = norm(Math.abs(dir[1]) > 0.999 ? cross([0, 0, 1], dir) : cross([0, 1, 0], dir));
  const up = cross(dir, right);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) {
    [right, up, dir].forEach((a, k) => {
      const v = x * a[0] + y * a[1] + z * a[2];
      min[k] = Math.min(min[k], v);
      max[k] = Math.max(max[k], v);
    });
  }
  const half = (Math.max(max[0] - min[0], max[1] - min[1], 1e-3) / 2) * 1.04;
  const pad = 0.02 * half + 1e-3;
  const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2, z0 = min[2] - pad;
  const eye = [0, 1, 2].map((r) => right[r] * cx + up[r] * cy + dir[r] * z0) as [number, number, number];
  return { eye, right, half, range: max[2] - min[2] + 2 * pad };
}

/**
 * Write a sun's shadow camera over the fields a sun does not use (slot = its index among all lights). `tight` = its second layer: a
 * smaller square (half width), moved along the right and up axes from the same camera (the 3D Scene's sharp shadows).
 */
export function packSunShadow(out: Float32Array, slot: number, s: SunShadow, tight?: { half: number; x: number; y: number }): void {
  const at = 4 * (1 + LIGHT_VEC4 * slot);
  out.set([...s.eye, s.half], at);
  out.set([s.range, tight?.half ?? 0, tight?.x ?? 0, tight?.y ?? 0], at + 12);
  out.set(s.right, at + 16);
}

/** Every number of the lamps (a changed lamp starts a new traced picture). */
export const lampsKey = (lamps: readonly LightSpec[]): string =>
  lamps.map((l) => [l.kind, ...l.pos, ...l.dir, ...l.right, ...l.color, l.reach, ...l.coneCos, l.size, l.width, l.height, l.shadows ? 1 : 0].join(',')).join(';');

/** The six faces of the fire's depth cube: right, up and forward axes of face f (0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z). Shared by the cube pass and the lookup. */
export const FIRE_FACE_WGSL = /* wgsl */ `
fn fireFaceBasis(f: u32) -> mat3x3f {
  switch (f) {
    case 0u: { return mat3x3f(vec3f(0.0, 0.0, -1.0), vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0)); }
    case 1u: { return mat3x3f(vec3f(0.0, 0.0, 1.0), vec3f(0.0, 1.0, 0.0), vec3f(-1.0, 0.0, 0.0)); }
    case 2u: { return mat3x3f(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, -1.0), vec3f(0.0, 1.0, 0.0)); }
    case 3u: { return mat3x3f(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), vec3f(0.0, -1.0, 0.0)); }
    case 4u: { return mat3x3f(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, 1.0)); }
    default: { return mat3x3f(vec3f(-1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, -1.0)); }
  }
}
`;

/** What every shader needs of a lamp: how it falls off, where its cone ends and what arrives at a point. `lights` is each shader's own binding. */
export const LAMP_WGSL = /* wgsl */ `
struct Lamp { pos: vec3<f32>, reach: f32, col: vec3<f32>, kind: u32, dir: vec3<f32>, size: f32, cone: vec2<f32>, half: vec2<f32>, right: vec3<f32>, cube: f32 }
fn lampAt(k: u32) -> Lamp {
  let b = 1u + k * ${LIGHT_VEC4}u;
  let a = lights[b]; let c = lights[b + 1u]; let d = lights[b + 2u]; let e = lights[b + 3u]; let f = lights[b + 4u];
  return Lamp(a.xyz, a.w, c.rgb, u32(c.w), d.xyz, d.w, e.xy, e.zw, f.xyz, f.w);
}
/** Inverse square with a soft floor \`s\` (the lamp is not a point) and a smooth cut at the reach. */
fn lampFall(d2: f32, reach: f32, s: f32) -> f32 {
  let q = d2 / (reach * reach);
  let cut = clamp(1.0 - q * q, 0.0, 1.0);
  return cut * cut / (d2 + s * s);
}
/** How much of a spot's cone the direction from the lamp \`out\` is in (1 for the other kinds). */
fn lampCone(l: Lamp, out_: vec3<f32>) -> f32 {
  if (l.kind != 2u) { return 1.0; }
  return smoothstep(l.cone.y, max(l.cone.x, l.cone.y + 1e-4), dot(out_, l.dir));
}
/** What lamp \`l\` sends to the point wp: toward it (L), how much of its colour arrives (at) and how far the light wraps round (area). */
struct LampIn { L: vec3<f32>, at: f32, wrap: f32 }
fn lampIn(l: Lamp, wp: vec3<f32>) -> LampIn {
  if (l.kind == 4u) { return LampIn(-l.dir, 1.0, 0.0); }
  var target_ = l.pos;
  var s = max(l.size, 0.02);
  if (l.kind == 3u) {
    // an area light lights its front side only; it is taken as a point between its middle and the nearest spot on it
    let rel = wp - l.pos;
    if (dot(rel, l.dir) <= 0.0) { return LampIn(-l.dir, 0.0, 0.0); }
    let up = cross(l.dir, l.right);
    let near = l.pos + l.right * clamp(dot(rel, l.right), -l.half.x, l.half.x) + up * clamp(dot(rel, up), -l.half.y, l.half.y);
    target_ = mix(l.pos, near, 0.5);
    s = sqrt(max(l.half.x * l.half.y, 1e-6));
  }
  let to = target_ - wp;
  let d2 = dot(to, to);
  let L = to * inverseSqrt(max(d2, 1e-6));
  var emit = lampCone(l, -L);
  var wrap = 0.0;
  if (l.kind == 3u) {
    emit = max(dot(-L, l.dir), 0.0);
    wrap = clamp(s * s / max(d2 + s * s, 1e-6), 0.0, 0.5);
  }
  return LampIn(L, lampFall(d2, l.reach, s) * emit, wrap);
}
`;

/** Needs LAMP_WGSL: a shadow ray toward a point on the lamp, and the glow of a lamp in the air (Relight and the 3D Scene's "Light in the air"). */
export const LAMP_EXTRA_WGSL = /* wgsl */ `
/** The way from p to a point of the lamp picked by xi: direction (xyz) and distance (w). */
fn lampRay(l: Lamp, p: vec3<f32>, xi: vec2<f32>) -> vec4<f32> {
  let r = sqrt(xi.x);
  let a = 6.2831853 * xi.y;
  var axis = l.dir;
  if (l.kind == 1u || l.kind == 2u) { axis = normalize(p - l.pos + vec3<f32>(0.0, 1e-5, 0.0)); }
  let side = normalize(cross(axis, select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), abs(axis.y) > 0.9)));
  let other = cross(axis, side);
  let disc = (side * cos(a) + other * sin(a)) * r;
  if (l.kind == 4u) { return vec4<f32>(normalize(-l.dir + disc * (l.size * ${SUN_TAN})), 1e4); }
  var q = l.pos + disc * l.size;
  if (l.kind == 3u) { q = l.pos + l.right * ((xi.x * 2.0 - 1.0) * l.half.x) + cross(l.dir, l.right) * ((xi.y * 2.0 - 1.0) * l.half.y); }
  let to = q - p;
  let d = max(length(to), 1e-5);
  return vec4<f32>(to / d, d);
}
/** Inside the outer cone of a spot (the point v from the lamp)? */
fn inCone(l: Lamp, v: vec3<f32>) -> bool { return dot(v, l.dir) >= l.cone.y * length(v); }
fn glowWindow(d2: f32, reach: f32) -> f32 {
  let q = d2 / (reach * reach);
  let cut = clamp(1.0 - q * q, 0.0, 1.0);
  return cut * cut;
}
/**
 * The light a lamp makes visible in the air along o + dir * t for t in 0..far (a sun makes none). The glow is kept near the lamp (a bloom; a
 * spot's is long, so its beam shows): the integral of 1/d2 - 1/(d2 + R2), so a lamp near the camera does not veil the whole picture.
 */
fn lampGlow(l: Lamp, o: vec3<f32>, dir: vec3<f32>, far: f32) -> vec3<f32> {
  if (l.kind == 4u) { return vec3<f32>(0.0); }
  var s = max(l.size, 0.06);
  if (l.kind == 3u) { s = max(sqrt(l.half.x * l.half.y), 0.06); }
  var R = 0.9;
  if (l.kind == 2u) { R = max(l.reach * 0.3, 1.5); }
  let w = l.pos - o;
  let tc = dot(w, dir);
  let h = sqrt(max(dot(w, w) - tc * tc, 0.0) + s * s);
  if (l.kind != 2u) {
    let H = sqrt(h * h + R * R);
    let k = (atan((far - tc) / h) - atan(-tc / h)) / h - (atan((far - tc) / H) - atan(-tc / H)) / H;
    let nearest = o + dir * clamp(tc, 0.0, far) - l.pos;
    var m = k * glowWindow(dot(nearest, nearest), l.reach);
    if (l.kind == 3u) { m *= smoothstep(-0.2, 0.6, dot(nearest / max(length(nearest), 1e-4), l.dir)); }
    return l.col * max(m, 0.0);
  }
  // a spot: only the stretch of the ray inside its cone (one interval, the cone is convex)
  let c2 = l.cone.y * l.cone.y;
  let v0 = o - l.pos;
  let da = dot(dir, l.dir);
  let va = dot(v0, l.dir);
  let A = da * da - c2;
  let B = 2.0 * (da * va - c2 * dot(dir, v0));
  let C = va * va - c2 * dot(v0, v0);
  var cuts = array<f32, 4>(0.0, far, far, far);
  if (abs(A) > 1e-6) {
    let disc = B * B - 4.0 * A * C;
    if (disc > 0.0) {
      let q = sqrt(disc);
      let r0 = clamp((-B - q) / (2.0 * A), 0.0, far);
      let r1 = clamp((-B + q) / (2.0 * A), 0.0, far);
      cuts = array<f32, 4>(0.0, min(r0, r1), max(r0, r1), far);
    }
  } else if (abs(B) > 1e-6) {
    cuts = array<f32, 4>(0.0, clamp(-C / B, 0.0, far), far, far);
  }
  var sum = 0.0;
  for (var seg = 0; seg < 3; seg++) {
    let t0 = cuts[seg];
    let t1 = cuts[seg + 1];
    if (t1 - t0 < 1e-4 || !inCone(l, v0 + dir * ((t0 + t1) * 0.5))) { continue; }
    let a0 = atan((t0 - tc) / h);
    let a1 = atan((t1 - tc) / h);
    var part = 0.0;
    for (var i = 0; i < 24; i++) {
      let t = tc + h * tan(mix(a0, a1, (f32(i) + 0.5) / 24.0));
      let v = v0 + dir * t;
      let d2 = dot(v, v);
      part += lampCone(l, v / max(sqrt(d2), 1e-4)) * glowWindow(d2, l.reach) * R * R / (d2 + s * s + R * R);
    }
    sum += part * (a1 - a0) / (24.0 * h);
  }
  return l.col * sum;
}
`;
