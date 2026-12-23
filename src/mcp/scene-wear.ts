/**
 * make_scene's "wear" and "ivy" on a part, as real nodes and wires so the scene stays editable: wear is Wear Masks into the Where of
 * Mix Materials laid over the part's look, ivy is a Climbing Plant on that part. Widths are real metres (or the caller's own numbers)
 * and are written once the scale of the scene is known.
 */
import { MAX_LAYERS } from '../engine/lib/mat-mix';
import { MAX_TERMS } from '../engine/lib/surface-mask';
import { LOOKS, lookParams, type Look } from './looks';
import { didYouMean, type PartDef } from './scene-request';
import { lookProblem } from './scene-variants';

export const WEAR_WORDS = ['worn edges', 'rust', 'dirt', 'moss', 'snow', 'grime', 'damp'] as const;
export type WearWord = (typeof WEAR_WORDS)[number];
export const WHERE_WORDS = ['edges', 'corners', 'top', 'low', 'under'] as const;
export type Place = (typeof WHERE_WORDS)[number];
export const WEAR_KEYS = ['kind', 'amount', 'width', 'look', 'where', 'breakup', 'streaks', 'height', 'seed'] as const;
export const IVY_KEYS = ['growth', 'plants', 'reach', 'leaf', 'where', 'seed'] as const;

export interface WearDef {
  kind: WearWord;
  amount?: number;
  width?: number;
  look?: Look;
  where?: Place | Place[];
  breakup?: number;
  streaks?: number;
  height?: number;
  seed?: number;
}
export type Wear = WearWord | WearDef | (WearWord | WearDef)[];
export interface IvyDef {
  growth?: number;
  plants?: number;
  reach?: number;
  leaf?: number;
  where?: Place | Place[];
  seed?: number;
}

/** A length: `m` in real metres (a default), else in the caller's unit (asked for). */
interface Len {
  v: number;
  m: boolean;
}
const metres = (v: number): Len => ({ v, m: true });

interface Mask {
  where: Place;
  /** How far it really reaches (not used by top). */
  width: Len;
  strength: number;
  breakup: number;
  streaks: number;
  /** Size of the patches. */
  size: Len;
  softness: number;
  seed: number;
  up?: 'world';
}

interface Layer {
  look: Look;
  /** The second is wired into the first's "Only within", and so on: all of them at once. */
  masks: Mask[];
  raise: Len;
}

/** How far each place reaches when nothing else is said, in metres. */
const WIDTHS: Record<Place, number> = { edges: 0.015, corners: 0.05, top: 0.1, low: 0.25, under: 0.3 };
const PATCH: Record<Place, number> = { edges: 0.05, corners: 0.05, top: 0.3, low: 0.08, under: 0.08 };

const mask = (where: Place, more: Partial<Omit<Mask, 'where'>> = {}): Mask => ({
  where,
  width: metres(WIDTHS[where]),
  strength: 0.5,
  breakup: 0.6,
  streaks: 0,
  size: metres(PATCH[where]),
  softness: 0.15,
  seed: 1,
  ...more,
});

const paint = (color: string, roughness: number, more: Record<string, unknown> = {}): Look => ({ base: 'plastic', color, roughness, specular: 0.3, ...more });
const RUST = paint('#3f1d0e', 0.85);
/** What shows where the paint has gone and not yet rusted. */
const PRIMER = paint('#69625a', 0.55);

interface Under {
  metal: boolean;
  /** The part's own colour, when its look says one. */
  color: string | null;
}

const shade = (hex: string, to: number, by: number): string => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - by) + to * by).toString(16).padStart(2, '0')).join('')}`;

/** Each word as layers, bottom first: a looked-after thing that has been used, not a wreck. */
const KINDS: Record<WearWord, (under: Under) => Layer[]> = {
  'worn edges': (u) => [{ look: u.metal ? { base: 'metal', color: '#c2c5cc', roughness: 0.32 } : paint(u.color ? shade(u.color, 215, 0.45) : '#b59b74', 0.7), masks: [mask('edges', { strength: 0.45, breakup: 0.5 })], raise: metres(-0.0012) }],
  // where rust really starts: the edges and seams near the ground, feathered and creeping, some way up the wheel arches
  rust: () => {
    // (one width for all of them, so that they are one shape rule: the strength says how high each comes)
    const low = (strength: number, seed: number) => mask('low', { width: metres(0.45), strength, breakup: 0.45, seed, softness: 0.3 });
    const edges = (strength: number, more: Partial<Mask> = {}) => mask('edges', { width: metres(0.08), strength, breakup: 0.8, size: metres(0.09), softness: 0.45, ...more });
    return [
      { look: PRIMER, masks: [edges(0.55), low(0.45, 1)], raise: metres(0) },
      { look: RUST, masks: [edges(0.47), low(0.45, 1)], raise: metres(-0.001) },
      { look: RUST, masks: [edges(0.42, { seed: 7, size: metres(0.13) }), low(0.85, 2)], raise: metres(-0.001) },
    ];
  },
  dirt: () => [
    { look: paint('#6e604c', 0.95, { specular: 0.1 }), masks: [mask('low', { strength: 0.5, breakup: 0.55, softness: 0.9 })], raise: metres(0) },
    { look: paint('#3d2f1f', 0.95, { specular: 0.1 }), masks: [mask('corners', { strength: 0.42, breakup: 0.7, softness: 0.9 })], raise: metres(0) },
  ],
  moss: () => [{ look: { base: 'matte', color: '#38501a', sheen: 0.6, sheenTint: [0.7, 0.9, 0.35, 1] }, masks: [mask('top', { up: 'world', strength: 0.52, breakup: 0.85, size: metres(0.25) })], raise: metres(0.012) }],
  snow: () => [{ look: paint('#e6ebf2', 0.6), masks: [mask('top', { up: 'world', strength: 0.75, breakup: 0.35, softness: 0.3 })], raise: metres(0.03) }],
  grime: () => [{ look: paint('#3f3529', 0.8), masks: [mask('under', { width: metres(0.4), strength: 0.5, breakup: 0.6, streaks: 0.8, softness: 0.55, size: metres(0.1) })], raise: metres(0) }],
  damp: (u) => [{ look: paint(u.color ? shade(u.color, 12, 0.4) : '#5a4c3a', 0.8), masks: [mask('low', { width: metres(0.45), strength: 0.5, breakup: 0.6, streaks: 0.3, softness: 0.6, size: metres(0.2) })], raise: metres(0) }],
};

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
/** `amount` 0.5 is the usual strength, 0 none of it, 1 all there is. */
const scaled = (strength: number, amount: number): number => (amount <= 0.5 ? strength * amount * 2 : strength + (1 - strength) * (amount - 0.5) * 2);

const listOf = (wear: Wear): WearDef[] => [wear].flat().map((w) => (typeof w === 'string' ? { kind: w } : w));

/** The layers of a part's wear, over a look. */
export function wearLayers(wear: Wear, under: Under): Layer[] {
  const out: Layer[] = [];
  for (const d of listOf(wear)) {
    let layers = KINDS[d.kind](under);
    if (d.where !== undefined) {
      // places of the caller's own choosing: the word's main material, all of them at once
      const places = [d.where].flat();
      const main = layers[d.kind === 'dirt' ? 0 : Math.min(layers.length - 1, d.kind === 'rust' ? 1 : 0)];
      const like = main.masks[0];
      layers = [{ ...main, masks: places.map((p) => main.masks.find((m) => m.where === p) ?? mask(p, { strength: like.strength, breakup: like.breakup, streaks: like.streaks, seed: like.seed })) }];
    }
    const amount = d.amount ?? 0.5;
    if (amount <= 0) continue;
    for (const l of layers) {
      out.push({
        look: d.look ?? l.look,
        raise: d.height !== undefined ? { v: d.height, m: false } : l.raise,
        masks: l.masks.map((m, i) => ({
          ...m,
          // the first mask says how much; the ones it is kept within stay as they are
          strength: i === 0 ? scaled(m.strength, amount) : m.strength,
          width: d.width !== undefined && i === 0 ? { v: d.width, m: false } : m.width,
          breakup: d.breakup ?? m.breakup,
          streaks: d.streaks ?? m.streaks,
          seed: d.seed !== undefined ? d.seed + m.seed - 1 : m.seed,
        })),
      });
    }
  }
  return out;
}

/** What `build` has to offer: kept narrow, so this file does not depend on it. */
export interface WearBuild {
  nodes: unknown[];
  wires: string[];
  warnings: string[];
  materials: Map<string, string>;
  wearSizes: { params: Record<string, unknown>; key: 'width' | 'breakupSize' | 'raise' | 'reach' | 'leafSize'; len: Len; at: string }[];
}
type AddNode = (id: string, type: string, params?: Record<string, unknown>) => { id: string; params?: Record<string, unknown> };

/** One Wear Mask (or a chain of them, each within the next), shared by all that ask for the same. */
function maskNodes(b: WearBuild, add: AddNode, masks: Mask[], at: string): string {
  let within: string | null = null;
  for (const m of [...masks].reverse()) {
    const key = `wear mask ${JSON.stringify([m, within])}`;
    let id = b.materials.get(key);
    if (!id) {
      const node = add(`${m.where}_mask`, 'wear-mask', {
        where: m.where,
        strength: Number(m.strength.toFixed(3)),
        breakup: m.breakup,
        softness: m.softness,
        seed: m.seed,
        ...(m.streaks ? { streaks: m.streaks } : {}),
        ...(m.up ? { up: m.up } : {}),
      });
      const params = (node.params ??= {});
      if (m.where !== 'top') b.wearSizes.push({ params, key: 'width', len: m.width, at });
      b.wearSizes.push({ params, key: 'breakupSize', len: m.size, at });
      id = node.id;
      b.materials.set(key, id);
      if (within) b.wires.push(`${within}.mask -> ${id}.within`);
    }
    within = id;
  }
  return within!;
}

/** What lies under the wear: bare metal or not, and its colour. */
export function underOf(look: Look | undefined): Under {
  const got = lookParams(look);
  if ('error' in got) return { metal: false, color: null };
  if (got.preset) return { metal: /steel|metal|iron|copper|brass|aluminium|chrome|gold/.test(got.preset), color: null };
  const color = got.params.baseColor;
  return { metal: got.params.model === 'metal' || Number(got.params.metallic ?? 0) > 0.5, color: typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : null };
}

/**
 * The Material of a part with its wear: `base` = the node of its look, `materialOf` makes the Material node of a layer's look.
 * Parts with the same look and the same wear share the chain, so their shapes can still be joined.
 */
export function wearChain(b: WearBuild, add: AddNode, base: string, wear: Wear, look: Look | undefined, materialOf: (look: Look) => string | null, at: string): string {
  const layers = wearLayers(wear, underOf(look));
  const reaches = new Set(layers.flatMap((l) => l.masks.map((m) => `${m.where}|${m.where === 'top' ? '' : JSON.stringify(m.width)}|${m.up ?? ''}`)));
  const warn = (text: string) => b.warnings.includes(text) || b.warnings.push(text);
  if (reaches.size > MAX_TERMS) warn(`${at}: more than ${MAX_TERMS} different places or widths on one part, the last are left out: use fewer words, or give them one "width"`);
  if (layers.length > MAX_LAYERS) warn(`${at}: ${layers.length} layers of wear, only the top ${MAX_LAYERS} are kept: use fewer words`);
  let out = base;
  for (const l of layers) {
    const over = materialOf(l.look);
    if (!over) continue;
    const where = maskNodes(b, add, l.masks, at);
    const key = `wear mix ${JSON.stringify([out, over, where, l.raise])}`;
    let id = b.materials.get(key);
    if (!id) {
      const node = add(`${over}_over`, 'mix-material');
      b.wearSizes.push({ params: (node.params ??= {}), key: 'raise', len: l.raise, at });
      id = node.id;
      b.materials.set(key, id);
      b.wires.push(`${out}.material -> ${id}.a`, `${over}.material -> ${id}.b`, `${where}.mask -> ${id}.where`);
    }
    out = id;
  }
  return out;
}

export const ivyDef = (ivy: PartDef['ivy']): IvyDef | null => (ivy === true ? {} : ivy || null);

/** The Climbing Plant of a part; its sizes and Where are filled like the wear's. `surface` = the node whose model it climbs. */
export function ivyNodes(b: WearBuild, add: AddNode, name: string, def: IvyDef, surface: string, at: string): string {
  const plant = add(`${name}_ivy`, 'climbing-plant', {
    plants: def.plants ?? 5,
    seed: def.seed ?? 1,
    ...(def.growth !== undefined ? { growth: def.growth } : {}),
  });
  const params = (plant.params ??= {});
  b.wearSizes.push({ params, key: 'reach', len: def.reach !== undefined ? { v: def.reach, m: false } : metres(1.5), at });
  b.wearSizes.push({ params, key: 'leafSize', len: def.leaf !== undefined ? { v: def.leaf, m: false } : metres(0.08), at });
  b.wires.push(`${surface}.model -> ${plant.id}.surface`);
  if (def.where !== undefined) {
    // for growth a place is wide: it has to hold whole stems
    const wide: Record<Place, number> = { edges: 0.25, corners: 0.3, top: 0.1, low: 0.6, under: 0.5 };
    const masks = [def.where].flat().map((p) => mask(p, { width: metres(wide[p]), strength: 0.7, breakup: 0.5, size: metres(0.3) }));
    b.wires.push(`${maskNodes(b, add, masks, at)}.mask -> ${plant.id}.where`);
  }
  return plant.id;
}

const RANGES: Record<'width' | 'breakupSize' | 'raise' | 'reach' | 'leafSize', [number, number]> = { width: [0.005, 5], breakupSize: [0.005, 2], raise: [-0.2, 0.2], reach: [0.1, 20], leafSize: [0.01, 1] };

/** Writes the sizes: `k` = scene units per unit of the caller, `metre` = the caller's units in a metre. */
export function sizeWear(b: WearBuild, k: number, metre: number): void {
  for (const s of b.wearSizes) {
    let v = s.len.v * (s.len.m ? metre : 1) * k;
    // near the ground and under ledges a Wear Mask reaches three times its Width
    if (s.key === 'width' && (s.params.where === 'low' || s.params.where === 'under')) v /= 3;
    const [lo, hi] = RANGES[s.key];
    const got = Number(Math.min(hi, Math.max(lo, v)).toPrecision(3)) || 0;
    // only what the caller asked for is worth a word
    if (!s.len.m && got !== Number(v.toPrecision(3))) {
      const text = `${s.at}: ${s.len.v} is ${v < lo ? 'too small' : 'too large'} for a scene of this size; clipped`;
      if (!b.warnings.includes(text)) b.warnings.push(text);
    }
    if (s.key !== 'raise' || got) s.params[s.key] = got;
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isPlace = (x: unknown): boolean => (WHERE_WORDS as readonly string[]).includes(x as string);

function checkWhere(where: unknown, at: string, errors: string[]): void {
  if (where === undefined) return;
  const list = [where].flat();
  if (!list.length || !list.every(isPlace)) errors.push(`${at}.where: ${WHERE_WORDS.join(', ')}, or a list of them (all at once)`);
}

/** Problems of a part's "wear" and "ivy", each with its place. */
export function checkWear(p: PartDef, here: string, errors: string[]): void {
  const fits = p.recipe !== undefined || p.parts !== undefined || p.use !== undefined;
  if (p.wear !== undefined) {
    const at = `${here}.wear`;
    if (!fits) errors.push(`${at}: on a recipe part, a group or a "use"`);
    const list = [p.wear as unknown].flat();
    if (!list.length) errors.push(`${at}: ${WEAR_WORDS.join(', ')}`);
    list.forEach((w, i) => {
      const one = list.length > 1 || Array.isArray(p.wear) ? `${at}.${i}` : at;
      const word = isObj(w) ? w.kind : w;
      if (typeof word !== 'string' || !(WEAR_WORDS as readonly string[]).includes(word)) {
        errors.push(`${one}: ${word === undefined ? 'needs "kind"' : `unknown word "${String(word)}"`}. One of ${WEAR_WORDS.join(', ')}.${typeof word === 'string' ? didYouMean(word, WEAR_WORDS).replace(/ Known:.*$/, '') : ''}`);
      }
      if (!isObj(w)) return;
      for (const k of Object.keys(w)) if (!(WEAR_KEYS as readonly string[]).includes(k)) errors.push(`${one}: unknown word "${k}".${didYouMean(k, WEAR_KEYS)}`);
      for (const k of ['amount', 'breakup', 'streaks'] as const) if (w[k] !== undefined && !(typeof w[k] === 'number' && w[k] === clamp01(w[k] as number))) errors.push(`${one}.${k}: 0 to 1`);
      if (w.width !== undefined && !(typeof w.width === 'number' && w.width > 0)) errors.push(`${one}.width: how far it reaches, above 0 (your unit)`);
      if (w.height !== undefined && !Number.isFinite(w.height)) errors.push(`${one}.height: how thick the edge is (your unit; below 0 = chipped away)`);
      if (w.seed !== undefined && !(Number.isInteger(w.seed) && (w.seed as number) >= 0 && (w.seed as number) <= 990)) errors.push(`${one}.seed: a whole number, 0 to 990`);
      checkWhere(w.where, one, errors);
      if (w.look !== undefined) {
        // a colour alone is no look, as everywhere else
        const why = typeof w.look === 'string' && w.look.startsWith('#') ? `give {"color": "${w.look}"} or a look word (${Object.keys(LOOKS)[0]}, ...)` : lookProblem(w.look);
        if (why) errors.push(`${one}.look: ${why}`);
      }
    });
  }
  if (p.ivy !== undefined && p.ivy !== false) {
    const at = `${here}.ivy`;
    if (p.person !== undefined || p.spirit !== undefined) errors.push(`${at}: not on a person or spirit`);
    if (p.ivy === true) return;
    if (!isObj(p.ivy)) return void errors.push(`${at}: true or {${IVY_KEYS.join(', ')}}`);
    const d = p.ivy as Record<string, unknown>;
    for (const k of Object.keys(d)) if (!(IVY_KEYS as readonly string[]).includes(k)) errors.push(`${at}: unknown word "${k}".${didYouMean(k, IVY_KEYS)}`);
    if (d.growth !== undefined && !(typeof d.growth === 'number' && d.growth === clamp01(d.growth))) errors.push(`${at}.growth: 0 to 1`);
    if (d.plants !== undefined && !(Number.isInteger(d.plants) && (d.plants as number) >= 1 && (d.plants as number) <= 40)) errors.push(`${at}.plants: 1 to 40`);
    for (const k of ['reach', 'leaf'] as const) if (d[k] !== undefined && !(typeof d[k] === 'number' && (d[k] as number) > 0)) errors.push(`${at}.${k}: a length above 0 (your unit)`);
    if (d.seed !== undefined && !(Number.isInteger(d.seed) && (d.seed as number) >= 0 && (d.seed as number) <= 9999)) errors.push(`${at}.seed: a whole number, 0 to 9999`);
    checkWhere(d.where, at, errors);
  }
}
