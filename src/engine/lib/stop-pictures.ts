/**
 * Picture stops for color lists (Gradient, Color Cycle).
 *
 * A stop in a color list is a color, or a picture. The "+" on a stop (inspector) sets the stop's 5th number to 1, which makes the node show a
 * picture socket for it (`stop1` .. `stop4`, the socket number is the stop's place in the list). The stop is a picture while that socket has a
 * wire; unwired it falls back to its own color. A stop's 4th number is its opacity (missing = full, so old files load unchanged).
 *
 * `stopPlan` turns the stops + wired pictures into the textures and WGSL one pass needs: `stopAt(i, uv)` is the straight sRGBA of stop i at `uv`,
 * `stopBlend(a, b, f, px)` blends two of them through the chosen "Blend through" mode.
 */
import type { InputDef, ImageValue } from '../types';

export const STOP_PICTURE_MAX = 4;

type Stops = readonly (readonly number[])[] | null | undefined;

/** Does this stop ask for a picture socket? */
export const isPictureStop = (stop: readonly number[] | undefined): boolean => !!stop && stop[4] === 1;

/** The `stop1`..`stop4` picture inputs: shown only while their stop is a picture stop (or wired). */
export function stopPictureInputs(listParam: string, extraVisible?: (p: Record<string, unknown>) => boolean): Record<string, InputDef> {
  const out: Record<string, InputDef> = {};
  for (let i = 0; i < STOP_PICTURE_MAX; i++) {
    out[`stop${i + 1}`] = {
      type: 'image',
      label: `Stop ${i + 1} picture`,
      visibleIf: (p) => (!extraVisible || extraVisible(p)) && isPictureStop((p[listParam] as number[][] | undefined)?.[i]),
    };
  }
  return out;
}

export const BLEND_THROUGH_MODES = ['mix', 'hue', 'lightness', 'saturation', 'grain'] as const;

/** The "Blend through" setting, the same on every node that has color stops. */
export const BLEND_THROUGH_PARAM = {
  type: 'enum' as const,
  default: 'mix',
  label: 'Blend through',
  options: [
    { value: 'mix', label: 'Mix' },
    { value: 'hue', label: 'Hue, around the wheel' },
    { value: 'lightness', label: 'Lightness' },
    { value: 'saturation', label: 'Saturation' },
    { value: 'grain', label: 'Grainy dissolve' },
  ],
  hint: 'How one stop turns into the next. Mix = a plain crossfade. Hue = the color travels around the color wheel. Lightness / Saturation = that one smoothly, the rest switches over in the middle. Grainy dissolve = scattered dots switch over, the same dots every frame.',
};

export interface StopPlan {
  textures: Record<string, ImageValue | null>;
  /** `stopAt` and `stopBlend` (needs the palette texture `pal`, `u.palN` and `u.blendMode`). */
  wgsl: string;
  /** Stops (1-based) that are pictures right now. */
  wired: number[];
  /** Stops (1-based) that asked for a picture but have no wire yet. */
  waiting: number[];
  /** Stops past the limit that asked for a picture (they stay plain colors). */
  over: number[];
}

export function stopPlan(colors: Stops, inputs: Record<string, unknown>): StopPlan {
  const textures: Record<string, ImageValue | null> = {};
  const wired: number[] = [];
  const waiting: number[] = [];
  const over: number[] = [];
  let pick = '';
  (colors ?? []).forEach((c, i) => {
    if (!isPictureStop(c)) return;
    if (i >= STOP_PICTURE_MAX) { over.push(i + 1); return; }
    const pic = inputs[`stop${i + 1}`] as ImageValue | null | undefined;
    if (pic) {
      wired.push(i + 1);
      textures[`stopPic${i + 1}`] = pic;
      pick += `  if (i == ${i}) { c = unpremul(textureSampleLevel(stopPic${i + 1}, smp, uv, 0.0)); }\n`;
    } else waiting.push(i + 1);
  });
  const wgsl = /* wgsl */ `
fn stopAt(i: i32, uv: vec2f) -> vec4f {
  let n = i32(u.palN);
  var c = textureLoad(pal, vec2i(clamp(i, 0, n - 1), 0), 0);
${pick}  return c;
}
fn st_hsl(c: vec3f) -> vec3f {
  let mx = max(c.r, max(c.g, c.b));
  let mn = min(c.r, min(c.g, c.b));
  let l = 0.5 * (mx + mn);
  let d = mx - mn;
  if (d < 1e-6) { return vec3f(0.0, 0.0, l); }
  let s = d / max(1.0 - abs(2.0 * l - 1.0), 1e-6);
  var h: f32;
  if (mx == c.r) { h = ((c.g - c.b) / d + 6.0) % 6.0; }
  else if (mx == c.g) { h = (c.b - c.r) / d + 2.0; }
  else { h = (c.r - c.g) / d + 4.0; }
  return vec3f(h / 6.0, s, l);
}
fn st_rgb(c: vec3f) -> vec3f {
  let ch = (1.0 - abs(2.0 * c.z - 1.0)) * c.y;
  let k = (vec3f(0.0, 8.0, 4.0) + fract(c.x) * 12.0) % 12.0;
  return clamp(vec3f(c.z) - 0.5 * ch * clamp(min(k - 3.0, 9.0 - k), vec3f(-1.0), vec3f(1.0)), vec3f(0.0), vec3f(1.0));
}
// a, b: straight rgba; f: 0 = a, 1 = b. Mode 0 mix, 1 hue, 2 lightness, 3 saturation, 4 grainy dissolve.
fn stopBlend(a: vec4f, b: vec4f, f: f32, px: vec2f) -> vec4f {
  let mode = i32(u.blendMode + 0.5);
  if (mode == 0) { return mix(a, b, f); }
  if (mode == 4) {
    if (hash21(floor(px) + vec2f(7.0, 13.0)) < f) { return b; }
    return a;
  }
  let ha = st_hsl(a.rgb);
  let hb = st_hsl(b.rgb);
  var hA = ha.x;
  var hB = hb.x;
  if (ha.y < 0.02) { hA = hB; }
  if (hb.y < 0.02) { hB = hA; }
  let dh = fract(hB - hA + 0.5) - 0.5;
  let sharp = smoothstep(0.35, 0.65, f);
  var h = hA + dh * sharp;
  var s = mix(ha.y, hb.y, sharp);
  var l = mix(ha.z, hb.z, sharp);
  if (mode == 1) { h = hA + dh * f; s = mix(ha.y, hb.y, f); l = mix(ha.z, hb.z, f); }
  else if (mode == 2) { l = mix(ha.z, hb.z, f); }
  else { s = mix(ha.y, hb.y, f); }
  return vec4f(st_rgb(vec3f(h, s, l)), mix(a.a, b.a, f));
}
`;
  return { textures, wgsl, wired, waiting, over };
}

/** Plain words for the node's summary when pictures are asked for but not (all) there. */
export function stopNote(plan: Pick<StopPlan, 'wired' | 'waiting' | 'over'>): string {
  if (plan.over.length) return `only the first ${STOP_PICTURE_MAX} stops can be pictures`;
  if (plan.waiting.length) return `wire a picture into Stop ${plan.waiting[0]}`;
  return '';
}

/** For a node summary: what is missing, from the stops and the set of wired inputs (`wired` is the second argument of `summary`). */
export function stopSummaryNote(colors: Stops, wired?: ReadonlySet<string>): string {
  const waiting: number[] = [];
  const over: number[] = [];
  (colors ?? []).forEach((c, i) => {
    if (!isPictureStop(c)) return;
    if (i >= STOP_PICTURE_MAX) over.push(i + 1);
    else if (wired && !wired.has(`stop${i + 1}`)) waiting.push(i + 1);
  });
  return stopNote({ wired: [], waiting, over });
}
