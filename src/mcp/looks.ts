/**
 * Looks for `make_scene`: a word ("frosted glass", "red plastic") or { base: word, color, roughness, ...} becomes the settings of a
 * Material node. PURE. The settings are checked again by the graph builder, like any other node's.
 */

import { listPresets } from '../engine/presets';

type Params = Record<string, unknown>;

/** Words with a fixed colour of their own. */
export const LOOKS: Record<string, Params> = {
  'frosted glass': { model: 'glass', baseColor: '#ccebff', roughness: 0.45 },
  'clear glass': { model: 'glass', baseColor: '#f2f8ff', roughness: 0.02 },
  glass: { model: 'glass', baseColor: '#f2f8ff', roughness: 0.02 },
  'tinted glass': { model: 'glass', baseColor: '#5a8fbf', roughness: 0.05 },
  'brushed metal': { model: 'metal', baseColor: '#d9d9e0', roughness: 0.38 },
  metal: { model: 'metal', baseColor: '#d9d9e0', roughness: 0.2 },
  steel: { model: 'metal', baseColor: '#c4c8ce', roughness: 0.25 },
  chrome: { model: 'metal', baseColor: '#f2f2f7', roughness: 0.04 },
  gold: { model: 'metal', baseColor: '#ffc254', roughness: 0.2 },
  copper: { model: 'metal', baseColor: '#e58f66', roughness: 0.25 },
  'black plastic': { model: 'plastic', baseColor: '#0d0d10', roughness: 0.45 },
  plastic: { model: 'plastic', baseColor: '#e6e6e6', roughness: 0.35 },
  rubber: { model: 'plastic', baseColor: '#111113', roughness: 0.85, specular: 0.2 },
  'matte white': { model: 'matte', baseColor: '#e8e8e8' },
  matte: { model: 'matte', baseColor: '#e8e8e8' },
  clay: { model: 'clay', baseColor: '#b8734f' },
  wax: { model: 'soft', baseColor: '#ecd7a4', softGlow: '#ffb45a', softness: 0.7 },
  // the shader adds the surface's own lit colour to the light (0.4 + strength of it): a dim surface keeps the sum under 1, so no
  // channel clips and a lit thing keeps its hue instead of burning to yellow or white
  'warm light': { model: 'emissive', baseColor: '#332718', emissionColor: '#ffc978', emissionStrength: 0.55 },
  'lit window': { model: 'emissive', baseColor: '#302312', emissionColor: '#f5b060', emissionStrength: 0.55 },
};

export const COLORS: Record<string, string> = {
  white: '#ececec',
  black: '#0d0d10',
  grey: '#808080',
  gray: '#808080',
  red: '#c62828',
  orange: '#ef6c00',
  yellow: '#f9c80e',
  green: '#2e9e4f',
  blue: '#1e63d6',
  purple: '#7b3fb5',
  pink: '#ec6fa0',
  brown: '#7a4e2d',
};

/** "<colour> <kind>" words: the kind takes these settings and the colour. */
export const COLOR_KINDS = ['plastic', 'metal', 'matte', 'glass'] as const;

/** "glowing <colour>" and "neon <colour>": the colour is also its own light. */
const GLOWS: Record<string, number> = { glowing: 0.55, neon: 2.6 };

/** A fifth of a hex colour (anything else is passed on). */
const dim = (c: string): string => (/^#[0-9a-f]{6}$/i.test(c) ? `#${[1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) / 5).toString(16).padStart(2, '0')).join('')}` : c);

/** Words a caller reaches for when it wants light from a surface. */
const GLOW_WORDS = ['glow', 'glowing', 'glowstrength', 'emissive', 'emission', 'emit', 'brightness', 'light', 'shine', 'strength'];
const GLOW_HINT = /glow|emi|shin|light|neon/i;

export const lookWords = (): string => `a material preset name (list_presets: oak, brick, grip tape...), ${Object.keys(LOOKS).join(', ')}, "glowing|neon <colour>", or "<colour> ${COLOR_KINDS.join('|')}" with colour one of ${Object.keys(COLORS).join(', ')}`;

function fromWord(word: string): Params | null {
  const w = word.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (Object.prototype.hasOwnProperty.call(LOOKS, w)) return { ...LOOKS[w] };
  const [colour, kind, ...rest] = w.split(' ');
  if (!rest.length && Object.prototype.hasOwnProperty.call(GLOWS, colour) && Object.prototype.hasOwnProperty.call(COLORS, kind)) return { model: 'emissive', baseColor: COLORS[kind], emissionColor: COLORS[kind], emissionStrength: GLOWS[colour], ...(colour === 'glowing' ? { baseColor: dim(COLORS[kind]) } : {}) };
  if (!rest.length && Object.prototype.hasOwnProperty.call(COLORS, colour) && (COLOR_KINDS as readonly string[]).includes(kind)) return { ...LOOKS[kind], baseColor: COLORS[colour] };
  return null;
}

export type Look = string | Record<string, unknown>;

/** A material preset by its id or title ("grip tape", "grip-tape"). The words above come first, so old looks stay as they were. */
const presetWord = (word: string): string | null => {
  const w = word.toLowerCase().replace(/[_-]+/g, ' ').trim();
  return listPresets('material').find((p) => p.id.replace(/-/g, ' ') === w || p.title.toLowerCase() === w)?.id ?? null;
};
/** Material setting names, as the settings a preset shows. */
const PRESET_SETTING: Record<string, string> = { color: 'Color', baseColor: 'Color', roughness: 'Roughness', size: 'Size' };

/** The settings of a look and a short name for it (a Material's, or with `preset` that preset's), or what is wrong. */
export function lookParams(look: Look | undefined): { name: string; params: Params; preset?: string } | { error: string } {
  if (look === undefined) return { name: 'matte white', params: { ...LOOKS['matte white'] } };
  const unknown = (w: unknown) => ({ error: `unknown look ${JSON.stringify(w)}.${GLOW_HINT.test(String(w)) ? ' For something that shines: "glowing <colour>", or {"base": "glowing orange", "emissionStrength": 2}.' : ''} Known: ${lookWords()}` });
  if (typeof look === 'string') {
    const p = fromWord(look);
    if (p) return { name: look, params: p };
    const preset = presetWord(look);
    return preset ? { name: look, params: {}, preset } : unknown(look);
  }
  const { base, color, ...rest } = look;
  const glow = Object.keys(rest).find((k) => GLOW_WORDS.includes(k.toLowerCase()));
  if (glow) return { error: `"${glow}" is not a look setting: how strongly it shines is "emissionStrength" (with "emissionColor"), as in {"base": "glowing orange", "emissionStrength": 2}` };
  const word = typeof base === 'string' ? base : 'matte white';
  const p = fromWord(word);
  if (!p) {
    const preset = presetWord(word);
    if (!preset) return unknown(base);
    const values = Object.fromEntries(Object.entries({ ...rest, ...(color !== undefined ? { color } : {}) }).map(([k, v]) => [PRESET_SETTING[k] ?? k, v]));
    return { name: word, params: values, preset };
  }
  // a colour on something that shines is the colour of its light
  return { name: word, params: { ...p, ...(color !== undefined ? (p.model === 'emissive' ? { baseColor: typeof color === 'string' ? dim(color) : color, emissionColor: color } : { baseColor: color }) : {}), ...rest } };
}
