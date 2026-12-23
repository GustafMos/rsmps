/**
 * A material preset as a make_scene look: the look words (color, roughness, bump, size, scale) become that preset's own settings, and
 * its pattern comes out in real size. PURE. The settings are written by their labels, as a `preset:` node takes them.
 */
import type { NodePresetDef, PresetShow } from '../engine/presets';
import { findPreset } from '../engine/presets';
import { didYouMean } from './scene-request';

type Params = Record<string, unknown>;
type RGB = [number, number, number];

/**
 * Metres one copy of the pattern covers where the preset's own Size is not the real one (leather's 34 pebbles across 0.25 m are 7 mm
 * each, real grain is 1 to 2 mm; mossy brick's three bricks across 1.43 m are twice a brick).
 */
const REAL_SIZE: Record<string, number> = { leather: 0.06, 'mossy-brick': 0.72 };

export interface Pattern {
  preset: string;
  /** Times the real size. */
  scale: number;
  /** Width of one copy asked for, in the caller's unit. */
  size?: number;
  /** Times the usual relief. */
  bump: number;
}

export interface PresetLook {
  /** By setting label. */
  params: Params;
  pattern: Pattern;
  warnings: string[];
}

const fold = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const node = (d: NodePresetDef, id: string): Params => d.nodes.find((n) => n.id === id)?.params ?? {};
const usual = (d: NodePresetDef, s: PresetShow): unknown => node(d, s.node)[s.param];

const hexOf = (c: unknown): RGB | null => {
  if (typeof c === 'string') return /^#[0-9a-f]{6}$/i.test(c) ? ([1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255) as RGB) : null;
  return Array.isArray(c) && c.length >= 3 && c.every((x) => typeof x === 'number') ? (c.slice(0, 3) as RGB) : null;
};
export const hexOfRgb = (c: readonly number[]): string => `#${c.slice(0, 3).map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')}`;
const luma = (c: readonly number[]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** The setting the word "color" means: "Color", else a palette of colors, else the first surface color. */
const colorShowOf = (d: NodePresetDef): PresetShow | undefined =>
  d.show.find((s) => fold(s.label) === 'color') ?? d.show.find((s) => s.param === 'palette') ?? d.show.find((s) => s.param === 'baseColor');

const BUMP_WORDS = ['bump', 'bumpheight', 'bumpstrength', 'relief', 'depth'];

/** A look's words as the preset's settings; words it has no setting for are warnings. */
export function presetLook(id: string, words: Params): PresetLook {
  const d = findPreset('material', id)!;
  const params: Params = {};
  const pattern: Pattern = { preset: id, scale: 1, bump: 1 };
  const warnings: string[] = [];
  const labels = d.show.map((s) => s.label);
  const none = (word: string) => warnings.push(`the ${id} preset has no "${word}" (it takes: color, scale, ${labels.filter((l) => l !== 'Color').join(', ')})`);
  const number = (word: string, v: unknown, then: (n: number) => void) => (typeof v === 'number' && v >= 0 ? then(v) : void warnings.push(`look.${word}: a number of 0 or more`));
  for (const [word, v] of Object.entries(words)) {
    if (v === undefined) continue;
    const w = fold(word);
    const byLabel = d.show.find((s) => fold(s.label) === w);
    if (w === 'color' || w === 'basecolor') {
      const show = colorShowOf(d);
      const to = hexOf(v);
      if (!show) none(word);
      else if (!to) warnings.push('look.color: "#rrggbb"');
      else if (show.param === 'palette') {
        // every tone takes the color and keeps how light it is among the others
        const tones = (usual(d, show) as number[][]).map((t) => t.slice(0, 3));
        const mean = tones.reduce((s, t) => s + luma(t), 0) / tones.length || 1;
        params[show.label] = tones.map((t) => to.map((x) => Math.min(1, (x * luma(t)) / mean)));
      } else {
        params[show.label] = v;
        // wet asphalt's soaked road goes along with the dry one
        const other = id === 'wet-asphalt' ? d.show.find((s) => s.node === 'soaked' && s.param === 'baseColor') : undefined;
        if (other) {
          const by = luma(hexOf(usual(d, other))!) / Math.max(0.01, luma(hexOf(usual(d, show))!));
          params[other.label] = hexOfRgb(to.map((x) => x * by));
        }
      }
    } else if (w === 'size' || w === 'patternsize') number(word, v, (n) => (pattern.size = n));
    else if (w === 'scale' || w === 'patternscale') number(word, v, (n) => (pattern.scale = n || 1));
    else if (BUMP_WORDS.includes(w) && !byLabel) {
      if (d.show.some((s) => s.param === 'bumpHeight')) number(word, v, (n) => (pattern.bump = n));
      else none(word);
    } else {
      const show = byLabel ?? (w === 'roughness' ? d.show.find((s) => s.param === 'roughness') : undefined);
      if (show) params[show.label] = v;
      else {
        none(word);
        const near = didYouMean(word, labels);
        if (near.startsWith(' Did')) warnings[warnings.length - 1] += `.${near}`;
      }
    }
  }
  return { params, pattern, warnings };
}

/** How wide one copy of a preset's pictures is in the scene, as `sizePreset` left it. */
export function patternWidth(params: Params, pattern: Pattern): number {
  const d = findPreset('material', pattern.preset)!;
  const size = d.show.find((s) => s.node === 'size')!;
  return (params[size.label] as number | undefined) ?? (usual(d, size) as number);
}

/**
 * Writes Size and the relief into `params`. `perUnit` = scene units per unit of the caller, `perMetre` = per metre (null without
 * "unit": the preset's own size then counts in scene units). Relief keeps its proportion to the pattern.
 */
export function sizePreset(params: Params, pattern: Pattern, perUnit: number, perMetre: number | null): void {
  const d = findPreset('material', pattern.preset)!;
  const size = d.show.find((s) => s.node === 'size')!;
  const own = usual(d, size) as number;
  const real = (REAL_SIZE[d.id] ?? own) * (perMetre ?? 1) * pattern.scale;
  const within = (s: PresetShow, v: number, min: number, max: number) => Number(Math.min(s.max ?? max, Math.max(s.min ?? min, v)).toPrecision(3));
  // a setting given by its own label stays as given
  let width = typeof params[size.label] === 'number' ? (params[size.label] as number) : own;
  if (params[size.label] === undefined) {
    width = within(size, pattern.size !== undefined ? pattern.size * perUnit : real, 0.02, Math.max(4, own * 4));
    if (width !== Number(own.toPrecision(3))) params[size.label] = width;
  }
  const bump = d.show.find((s) => s.param === 'bumpHeight');
  if (!bump || params[bump.label] !== undefined) return;
  const usualBump = usual(d, bump) as number;
  const height = within(bump, usualBump * (width / own) * pattern.bump, 0, 0.2);
  if (height !== Number(usualBump.toPrecision(3))) params[bump.label] = height;
}
