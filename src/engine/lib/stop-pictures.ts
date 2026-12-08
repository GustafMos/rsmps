/**
 * Picture stops for color lists (Gradient, Color Cycle, and any node that opts in later).
 *
 * Every stop of the list can take a wire: a picture (or a color) wired into stop N makes that stop use it, otherwise the stop is its own color.
 * The wire ends on the stop's own row on the node (the socket is named `stop<N>`, N = the stop's place in the list, 1-based). There is no switch to
 * flip first. Old files carry a picture flag (a 5th number on the stop) that is simply ignored now: the wire is what counts.
 * A stop's 4th number is its opacity (missing = full, so old files load unchanged).
 *
 * To opt in a node: declare `...stopPictureInputs('<list param>')` among its inputs, give the list param `stopSockets: STOP_SOCKETS`, and render with
 * `stopPlan(colors, ctx.in, ctx.gpu, size, params.pictureFit)` (give the node `pictureFit: { ...PICTURE_FIT_PARAM }`, add `plan.wgsl` and `plan.textures` to the pass, call `plan.release()` after it).
 *
 * `stopPlan` resamples every wired picture into one layer of a texture array at the output size, so ANY number of picture stops costs one
 * binding (limit: STOP_PICTURE_MAX). In the WGSL, `stopAt(i, uv)` is the straight sRGBA of stop i at `uv`, `stopBlend(a, b, f, px)` blends two of
 * them through the chosen "Blend through" mode.
 */
import type { Edge, InputDef, ImageValue, NodeGpu } from '../types';

/** How many stops of one list can be pictures. One picture costs one layer of a texture array (output size, 4 bytes a pixel). */
export const STOP_PICTURE_MAX = 32;

/** The `stopSockets` setting of a palette param: one input dot per stop row, named `<prefix><N>`. */
export const STOP_SOCKETS = { prefix: 'stop', max: STOP_PICTURE_MAX } as const;

type Stops = readonly (readonly number[])[] | null | undefined;

/** Port name of stop `i` (0-based): `stop1` is the first stop. */
export const stopPort = (i: number, prefix: string = STOP_SOCKETS.prefix): string => `${prefix}${i + 1}`;

/** The stop index (0-based) of a port such as `stop3`, or -1. */
export function stopIndexOfPort(port: string, prefix: string = STOP_SOCKETS.prefix): number {
  if (!port.startsWith(prefix)) return -1;
  const rest = port.slice(prefix.length);
  return /^[1-9]\d*$/.test(rest) ? Number(rest) - 1 : -1;
}

/**
 * Move the wires of a color list with its stops. `map[newIndex]` = the stop's old index (null = a new stop with no wire). A stop that is gone loses its
 * wire; a wire on a stop that moved goes with it. Only wires into `<prefix><N>` of `nodeId` change; the others come back as they were.
 */
export function remapStopEdges(edges: readonly Edge[], nodeId: string, map: readonly (number | null)[], prefix: string = STOP_SOCKETS.prefix): Edge[] {
  const to = new Map<number, number>();
  map.forEach((old, i) => { if (old !== null && !to.has(old)) to.set(old, i); });
  const out: Edge[] = [];
  for (const e of edges) {
    const k = e.to.node === nodeId ? stopIndexOfPort(e.to.port, prefix) : -1;
    if (k < 0) { out.push(e); continue; }
    const now = to.get(k);
    if (now === undefined) continue;
    out.push(now === k ? e : { ...e, to: { ...e.to, port: stopPort(now, prefix) } });
  }
  return out;
}

/**
 * The picture inputs `stop1` .. `stop32` of a list param. They have no row of their own on the node: each one is the dot on its stop's row.
 * (`visibleIf` is permanently false so listings that hide unused sockets never offer them; wired ones are still honored.)
 */
export function stopPictureInputs(listParam: string): Record<string, InputDef> {
  const out: Record<string, InputDef> = {};
  for (let i = 0; i < STOP_PICTURE_MAX; i++) out[stopPort(i)] = { type: 'image', label: `Color ${i + 1}`, stopOf: listParam, visibleIf: () => false };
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

export const PICTURE_FIT_MODES = ['stretch', 'fit', 'fill'] as const;
export type PictureFit = (typeof PICTURE_FIT_MODES)[number];

/** The "Picture fit" setting, the same on every node that has color stops: what a picture of another shape does inside the frame. */
export const PICTURE_FIT_PARAM = {
  type: 'enum' as const,
  default: 'stretch',
  label: 'Picture fit',
  advanced: true,
  options: [
    { value: 'stretch', label: 'Stretch to the frame' },
    { value: 'fill', label: 'Fill the frame (crop the spill)' },
    { value: 'fit', label: 'Fit inside (clear borders)' },
  ],
  hint: 'What a picture stop does when its shape differs from the frame. Stretch = bent to match. Fill = keeps its shape, covers the frame, the overflow is cut off. Fit inside = keeps its shape and shows all of it; the strips it does not reach are see-through (not the stop color).',
};

export interface StopPlan {
  textures: Record<string, { texture: GPUTexture }>;
  /** `stopAt` and `stopBlend` (needs the palette texture `pal`, `u.palN` and `u.blendMode`). */
  wgsl: string;
  /** Stops (1-based) that are pictures right now (they have a wire). */
  wired: number[];
  /** Hand the picture array back. Call it right after the pass that used `textures` (queued work that reads it is safe). */
  release(): void;
}

export function stopPlan(colors: Stops, inputs: Record<string, unknown>, gpu: NodeGpu, size: { width: number; height: number }, fit: string = 'stretch'): StopPlan {
  const wired: number[] = [];
  const pics: ImageValue[] = [];
  let pick = '';
  (colors ?? []).forEach((_, i) => {
    if (i >= STOP_PICTURE_MAX) return;
    const pic = inputs[stopPort(i)] as ImageValue | null | undefined;
    if (!pic) return;
    wired.push(i + 1);
    pick += `  if (i == ${i}) { c = unpremul(textureSampleLevel(stopArr, smp, uv, ${pics.length}, 0.0)); }\n`;
    pics.push(pic);
  });
  const arr = pics.length ? gpu.stack(pics, size.width, size.height, (PICTURE_FIT_MODES as readonly string[]).includes(fit) ? (fit as PictureFit) : 'stretch') : null;
  const textures: StopPlan['textures'] = arr ? { stopArr: { texture: arr } } : {};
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
  return { textures, wgsl, wired, release: () => { if (arr) gpu.releaseScratchTexture(arr); } };
}

/**
 * For a node summary: how many stops are pictures, and the limit when the list is longer than it. `wired` is the second argument of `summary`
 * (the set of wired input ports). Empty when nothing needs saying.
 */
export function stopSummaryNote(colors: Stops, wired?: ReadonlySet<string>): string {
  const n = (colors ?? []).length;
  let pics = 0;
  for (let i = 0; i < Math.min(n, STOP_PICTURE_MAX); i++) if (wired?.has(stopPort(i))) pics++;
  const parts: string[] = [];
  if (pics) parts.push(`${pics} picture${pics === 1 ? '' : 's'}`);
  if (n > STOP_PICTURE_MAX) parts.push(`only the first ${STOP_PICTURE_MAX} stops can take a picture`);
  return parts.join(' · ');
}
