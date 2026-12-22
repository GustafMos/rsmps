/**
 * Lamps of a 3D Scene (the 3D Light node, `ModelPart.light`): the list both renderers read, and the WGSL both share.
 *
 * The lights buffer (storage, vec4s) holds fires AND lamps: a header (x = how many lights, y = 1 when the first fire casts shadows,
 * z = side of a shadow cube face, w = how many of them are lamps), then LIGHT_VEC4 vec4 per light:
 *   0  position, reach            2  direction it shines, size          4  right axis of an area light, first layer of its shadow cube (-1 none)
 *   1  linear colour, kind        3  cos inner, cos outer, half width, half height
 * Fires come first (kind 0, written on the graphics card from the flames, only vec4 0 and 1), then lamps (kind 1 point, 2 spot, 3 area).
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

export const LIGHT_KIND = { point: 1, spot: 2, area: 3 } as const;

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
    const s = Math.hypot(m[0], m[1], m[2]) || 1; // a model's scale is uniform
    const pos = [0, 1, 2].map((i) => m[i] * l.pos[0] + m[4 + i] * l.pos[1] + m[8 + i] * l.pos[2] + m[12 + i]) as [number, number, number];
    const lamp: LightSpec = { ...l, pos, dir: turn(l.dir), right: turn(l.right), up: turn(l.up), size: l.size * s, width: l.width * s, height: l.height * s, reach: l.reach * s };
    if (lum(lamp.color) > 0 && lamp.reach > 0 && pos.every(Number.isFinite)) out.push(lamp);
  }
  // Array.sort is stable: equal lamps keep their wiring order
  return out.sort((a, b) => lum(b.color) * b.reach - lum(a.color) * a.reach).slice(0, Math.max(0, max));
}

/** Which of the lamps get a shadow cube: the first MAX_SHADOW_LAMPS with Shadows on (their indices). */
export const shadowLamps = (lamps: readonly LightSpec[]): number[] => lamps.map((l, i) => (l.shadows ? i : -1)).filter((i) => i >= 0).slice(0, MAX_SHADOW_LAMPS);

/** Write the lamps into a lights buffer after `fires` fire slots. `cubeBase` = the first free cube layer (null = no lamp shadows). Sets the header counts. */
export function packLamps(out: Float32Array, lamps: readonly LightSpec[], fires: number, cubeBase: number | null): void {
  out[0] = fires + lamps.length;
  out[3] = lamps.length;
  const shadowed = cubeBase === null ? [] : shadowLamps(lamps);
  lamps.forEach((l, i) => {
    const at = 4 * (1 + LIGHT_VEC4 * (fires + i));
    const cube = shadowed.indexOf(i);
    out.set([
      ...l.pos, l.reach,
      ...l.color, LIGHT_KIND[l.kind],
      ...l.dir, l.size,
      l.coneCos[0], l.coneCos[1], l.width / 2, l.height / 2,
      ...l.right, cube < 0 ? -1 : cubeBase! + cube * 6,
    ], at);
  });
}

/** Every number of the lamps (a changed lamp starts a new traced picture). */
export const lampsKey = (lamps: readonly LightSpec[]): string =>
  lamps.map((l) => [l.kind, ...l.pos, ...l.dir, ...l.right, ...l.color, l.reach, ...l.coneCos, l.size, l.width, l.height, l.shadows ? 1 : 0].join(',')).join(';');

/** What both shaders need of a lamp: how it falls off and where its cone ends. `lights` is each shader's own binding. */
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
`;
