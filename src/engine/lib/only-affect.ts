/**
 * "Only affect": the section every picture effect gets from the kernel. It limits what the effect changes to some colour channels,
 * a brightness range (of the ORIGINAL picture), or a mask, and mixes the result with the original. Nodes implement none of it:
 * `Registry.register` adds the settings and the mask socket, `Engine.applyOnlyAffect` blends after `render()`.
 *
 * Setting ids are saved in projects: never rename them.
 */
import type { AnyNodeDef, InputDef, ParamDef } from '../types';

export const ONLY_GROUP = 'Only affect';
/** Setting ids the kernel adds besides `mix` (which stays where it was, now shown in the same section). */
export const ONLY_KEYS = ['onlyR', 'onlyG', 'onlyB', 'onlyA', 'onlyFrom', 'onlyTo', 'onlySoft', 'onlyInvert'] as const;
/** Everything the kernel adds to a node that takes Only affect (settings, plus `mask` as an input). */
export const ONLY_AFFECT_PARAM_KEYS: readonly string[] = [...ONLY_KEYS, 'mix'];

/** Categories whose picture effects take Only affect without asking (a node with `maskable: true` takes it in any category). */
export const ONLY_CATEGORIES: readonly string[] = ['color', 'filter', 'stylize', 'pixel', 'transform', 'time', 'layers'];

/** Does the node (as declared, before the kernel adds anything) get the Only affect section? */
export function takesOnlyAffect(def: Pick<AnyNodeDef, 'maskable' | 'limitable' | 'category' | 'inputs' | 'outputs' | 'params' | 'usesPrevious' | 'feedback'>): boolean {
  if (def.limitable === false) return false;
  if ('mask' in def.inputs || 'mix' in def.params) return false; // keeps its own
  if (def.maskable) return true;
  if (!ONLY_CATEGORIES.includes(def.category)) return false;
  if (def.usesPrevious || def.feedback) return false;
  // a plain picture effect: ONE `image` input (not a stack of wires) and an `image` output
  const image = (def.inputs as Record<string, InputDef>).image;
  if (!image || image.type !== 'image' || image.multi) return false;
  return Object.values(def.outputs as Record<string, { type: string }>).some((o) => o.type === 'image');
}

const RARE = { wire: 'rare', group: ONLY_GROUP } as const;

/** The settings added to a node, in the order they show in the section. */
export function onlyAffectParams(): Record<string, ParamDef> {
  return {
    onlyR: { type: 'bool', default: true, label: 'Red', ...RARE },
    onlyG: { type: 'bool', default: true, label: 'Green', ...RARE },
    onlyB: { type: 'bool', default: true, label: 'Blue', ...RARE },
    onlyA: { type: 'bool', default: true, label: 'Alpha', ...RARE },
    onlyFrom: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Brightness from', hint: '0 to 1 = everything. 0 to 0.3 = only the shadows. 0.7 to 1 = only the highlights.', ...RARE },
    onlyTo: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Brightness to', hint: '0 to 1 = everything. 0 to 0.3 = only the shadows.', ...RARE },
    onlySoft: { type: 'number', default: 0.05, min: 0, max: 0.5, step: 0.01, label: 'Softness', hint: 'How gently the edge of the brightness range fades.', ...RARE },
    onlyInvert: { type: 'bool', default: false, label: 'Invert', hint: 'Flip what is affected: the brightness range and the mask.', ...RARE },
    mix: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Mix', group: ONLY_GROUP },
  } as Record<string, ParamDef>;
}

/** The Mask socket added to a node. On a node that newly gets Only affect it stays out of sight until wired, opened (Show all inputs) or reached by a dragged wire. */
export function onlyAffectMaskInput(hidden: boolean): InputDef {
  if (!hidden) return { type: 'mask', label: 'Mask' };
  return {
    type: 'mask',
    label: 'Mask',
    visibleIf: (p) => p.__expanded === true || p.__advanced === true || (Array.isArray(p.__pinned) && (p.__pinned as string[]).includes('mask')),
  };
}

export interface OnlyAffect {
  r: boolean;
  g: boolean;
  b: boolean;
  a: boolean;
  from: number;
  to: number;
  soft: number;
  invert: boolean;
  mix: number;
}

const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const flag = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);

/** The Only affect settings of a node's resolved params (a missing value = the default, so old projects read as "everything"). */
export function readOnlyAffect(params: Record<string, unknown>): OnlyAffect {
  return {
    r: flag(params.onlyR, true),
    g: flag(params.onlyG, true),
    b: flag(params.onlyB, true),
    a: flag(params.onlyA, true),
    from: num(params.onlyFrom, 0),
    to: num(params.onlyTo, 1),
    soft: Math.max(0, num(params.onlySoft, 0.05)),
    invert: flag(params.onlyInvert, false),
    mix: num(params.mix, 1),
  };
}

export const allChannels = (o: OnlyAffect): boolean => o.r && o.g && o.b && o.a;
export const fullRange = (o: OnlyAffect): boolean => o.from <= 0 && o.to >= 1;
/** Nothing is limited: the kernel does no extra pass. */
export function onlyAffectIsOff(o: OnlyAffect, hasMask: boolean): boolean {
  return !hasMask && o.mix >= 1 && allChannels(o) && fullRange(o) && !o.invert;
}

/**
 * The WGSL function (`fx`) that blends picture `b` (the effect) over `a` (the original). `m` is bound when `hasMask`. Everything but the mask
 * is a uniform (see `onlyAffectUniforms`), so moving a setting never compiles a new shader.
 */
export function onlyAffectWgsl(hasMask: boolean): string {
  return `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let a = textureSampleLevel(ta, smpNearest, uv, 0.0);
  let b = textureSampleLevel(tb, smpNearest, uv, 0.0);
  let l = dot(a.rgb / max(a.a, 0.0001), vec3f(0.2126, 0.7152, 0.0722));
  let range = select(smoothstep(u.lo - u.soft, u.lo, l) * (1.0 - smoothstep(u.hi, u.hi + u.soft, l)), 1.0, u.full > 0.5);
  var sel = ${hasMask ? 'textureSampleLevel(m, smp, uv, 0.0).r' : '1.0'} * range;
  if (u.inv > 0.5) { sel = 1.0 - sel; }
  let k = u.mix * sel;
  if (u.all > 0.5) { return mix(a, b, k); }
  // Pictures are premultiplied: pick channels on straight colour, then premultiply with the resulting alpha, so "Red only" keeps soft edges clean.
  let ua = a.rgb / max(a.a, 0.0001);
  let ub = b.rgb / max(b.a, 0.0001);
  let ra = mix(a.a, b.a, k * u.cA);
  let rgb = vec3f(mix(ua.r, ub.r, k * u.cR), mix(ua.g, ub.g, k * u.cG), mix(ua.b, ub.b, k * u.cB));
  return vec4f(rgb * ra, ra);
}`;
}

/** The numbers the shader reads. */
export function onlyAffectUniforms(o: OnlyAffect): Record<string, number> {
  return { mix: o.mix, lo: o.from, hi: o.to, soft: Math.max(o.soft, 0.0001), full: fullRange(o) ? 1 : 0, inv: o.invert ? 1 : 0, all: allChannels(o) ? 1 : 0, cR: o.r ? 1 : 0, cG: o.g ? 1 : 0, cB: o.b ? 1 : 0, cA: o.a ? 1 : 0 };
}

const nameOf = { r: 'Red', g: 'Green', b: 'Blue', a: 'Alpha' } as const;
const trim = (v: number): string => String(Number(v.toFixed(2)));

/** The short plain line the node shows once something in Only affect is set ("Red only", "Shadows only (inverted)"); '' while nothing is. */
export function onlyAffectChip(params: Record<string, unknown>, maskWired = false): string {
  const o = readOnlyAffect(params);
  const parts: string[] = [];
  if (!allChannels(o)) {
    const on = (['r', 'g', 'b', 'a'] as const).filter((c) => o[c]);
    if (!on.length) parts.push('No channels');
    else if (on.length === 3 && !o.a) parts.push('Colour only, not alpha');
    else if (on.length === 3) parts.push(`Not ${nameOf[(['r', 'g', 'b', 'a'] as const).find((c) => !o[c])!].toLowerCase()}`);
    else parts.push(`${on.map((c, i) => (i ? nameOf[c].toLowerCase() : nameOf[c])).join(' + ')} only`);
  }
  if (!fullRange(o)) {
    if (o.from <= 0.001 && o.to < 0.5) parts.push('Shadows only');
    else if (o.to >= 0.999 && o.from > 0.5) parts.push('Highlights only');
    else parts.push(`Brightness ${trim(o.from)}-${trim(o.to)}`);
  }
  if (maskWired) parts.push('Masked');
  if (o.mix < 1) parts.push(`Mix ${Math.round(o.mix * 100)}%`);
  if (o.invert) return parts.length ? `${parts.join(' · ')} (inverted)` : 'Selection inverted';
  return parts.join(' · ');
}
