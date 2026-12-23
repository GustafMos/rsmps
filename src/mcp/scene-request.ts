/**
 * The `make_scene` request: its shape, its checks (every problem at once, each with its place) and "change": a new request merged into a
 * saved one. PURE. What a part turns into is scene-build.ts, the stage around the parts is scene-stage.ts.
 */
import { lookProblem } from './scene-variants';
import { hexRgb } from '../engine/lib/array-palette';
import { parseActions } from '../engine/lib/action-sequence';
import { CLIP_LIST } from '../engine/lib/anim-library';
import { CLOUD_LOOKS, type CloudLook } from '../engine/lib/environment/clouds';
import type { Look } from './looks';
import { checkWear, type IvyDef, type Wear } from './scene-wear';

export type V3 = [number, number, number];
export type View = 'front' | 'threeQuarter' | 'side' | 'top';

export interface VaryDef {
  /** 0..1 shade, size and height; turn in degrees. */
  color?: number;
  size?: number;
  turn?: number;
  height?: number;
  /** By part name: colors, or looks (a list with any entry that is not "#rrggbb"). */
  colors?: Record<string, (string | Record<string, unknown>)[]>;
}
export const VARY_KEYS = ['color', 'size', 'turn', 'height', 'colors'] as const;

export interface Copies {
  /** [x, y, z, turn, size]; turn is degrees about the upright or [x, y, z]. */
  list?: (number | number[])[][];
  scatter?: number;
  area?: [number, number];
  gap?: number;
  seed?: number;
  /** One number for everything, or each kind of difference on its own. */
  vary?: number | VaryDef;
  row?: number;
  step?: number[];
  /** A line of [x, y, z] the copies stand along, turned with it: one `every` so far, or `count` of them end to end. */
  along?: V3[];
  every?: number;
  count?: number;
  grid?: [number, number];
  ring?: number;
  radius?: number;
  steepest?: number;
  lowest?: number;
  highest?: number;
  lean?: number;
  sink?: number;
}

export interface PathDef {
  points: number[][];
  ease?: 'linear' | 'in' | 'out' | 'inout' | 'gravity';
  smooth?: number;
  closed?: boolean;
  mode?: 'once' | 'bounce';
  laps?: number;
  wheelbase?: number;
  friction?: number;
  up?: 'world' | 'path';
  /** With "unit" and gravity: "real" speed, or a part of it (0.4 = slow motion). */
  speed?: 'real' | number;
  /** Start speed, in the caller's unit per second. */
  push?: number;
  /** Seconds: it waits until `start`, and has coasted to a stop by `end`. */
  start?: number;
  end?: number;
  /** Turns added on the way: [fraction of the clip or "1.5s", {pitch, roll, yaw, lift}]. */
  poses?: [number | string, { pitch?: number; roll?: number; yaw?: number; lift?: number }][];
  /** Keep the last pose to the end (else the moves come back to zero just after it). */
  hold?: boolean;
}

/** A shape pressed into land, in the caller's unit: it stands where its recipe says, its origin at `at`, its y = 0 at the sea level. */
export interface TerrainStamp {
  recipe: string;
  at?: [number, number];
  turn?: number;
  use?: 'raise' | 'press';
  blend?: number;
}

export interface TerrainDef {
  start: string;
  steps?: [string, Record<string, unknown>?][];
  stamps?: TerrainStamp[];
  /** A number: the y of flat ground. A list: pads pressed in after the steps. */
  level?: number | TerrainStamp[];
  [setting: string]: unknown;
}

export interface PartDef {
  recipe?: string;
  look?: Look;
  /** Worn edges, rust, dirt and the like laid over the look (scene-wear.ts). */
  wear?: Wear;
  /** Ivy that climbs on this part. */
  ivy?: boolean | IvyDef;
  shading?: 'smooth' | 'flat' | 'auto' | 'angle';
  /** Recipe parts: radius of the rounding on hard edges (absent: a tiny one), or false for dead sharp. */
  edges?: number | false;
  node?: string;
  params?: Record<string, unknown>;
  terrain?: TerrainDef;
  width?: number;
  height?: number;
  colors?: string;
  parts?: Record<string, PartDef>;
  use?: string | string[];
  at?: number[];
  /** Another part ("shade", "lamp.shade"): the middle of this part goes on the middle of that one; `at` is then an offset. */
  center?: string;
  turn?: number | number[];
  size?: number;
  /** Turns per clip about x, y, z, or one axis that may tick: {turns, axis, steps (a turn), overshoot 0..1}. */
  spin?: number[] | { turns: number; axis?: 'x' | 'y' | 'z'; steps?: number; overshoot?: number };
  copies?: Copies;
  path?: PathDef;
  /** 0..1: inside a group that has a path, this part hangs on springs (dips, pitches, leans). */
  springs?: number;
  roll?: number;
  rollAxis?: 'x' | 'y' | 'z';
  on?: string;
  floats?: boolean;
  /** A wet ground or street: how wet 0..1, or with how much of it is puddles, how big they are and which pattern. */
  wet?: number | { amount?: number; puddles?: number; puddleSize?: number; seed?: number };
  hide?: boolean;
  /** A person who walks a path and acts (scene-person.ts). */
  person?: PersonDef;
  /** A figure of stars that rises out of a person (the Spirit node). */
  spirit?: SpiritDef;
}
export interface SpiritDef {
  of: string;
  /** "float" (standing, arms a little open), another move of Animation, or "same" as the body lies. */
  pose?: string;
  start?: number;
  rise?: number;
  seconds?: number;
  color?: string;
  stars?: number;
  /** Times the usual star. */
  size?: number;
  twinkle?: number;
  drift?: number;
  ghosts?: number;
  fade?: number;
}
export const SPIRIT_KEYS = ['of', 'pose', 'start', 'rise', 'seconds', 'color', 'stars', 'size', 'twinkle', 'drift', 'ghosts', 'fade'] as const;

export interface PersonDef {
  /** Bone name -> a recipe part (or group), modeled on a standing 1.75 m figure in metres, arms hanging, facing +z. */
  parts?: Record<string, PartDef>;
  /** Colours of the ready boxy body. */
  clothes?: { coat?: string; trousers?: string; boots?: string; skin?: string; hair?: string; hat?: string; scarf?: string };
  height?: number;
  /** [seconds, move] or [seconds, move, {blend, speed}]. */
  actions?: (number | string | { blend?: number; speed?: number })[][];
  hurt?: number;
  hand?: 'none' | 'belly' | 'side' | 'chest';
  handSide?: 'left' | 'right';
  seed?: number;
  /** Drops that fall from a part of the body and stain the ground (Drip Trail). */
  drips?: DripsDef;
  /** Prints where the feet stood (Footprints). */
  footprints?: boolean | { color?: string; size?: number; drag?: boolean };
}
export interface DripsDef {
  from?: (typeof DRIP_FROM)[number];
  color?: string;
  every?: number;
  start?: number;
  stop?: number;
  /** How many times as often at the end. */
  grow?: number;
  drop?: number;
  stain?: number;
  spread?: number;
  soak?: number;
  pool?: number;
  seed?: number;
}
export const DRIP_FROM = ['belly', 'chest', 'hips', 'head', 'leftHand', 'rightHand', 'leftFoot', 'rightFoot'] as const;
export const DRIP_KEYS = ['from', 'color', 'every', 'start', 'stop', 'grow', 'drop', 'stain', 'spread', 'soak', 'pool', 'seed'] as const;
export const PERSON_KEYS = ['parts', 'clothes', 'height', 'actions', 'hurt', 'hand', 'handSide', 'seed', 'drips', 'footprints'] as const;
export const CLOTHES_KEYS = ['coat', 'trousers', 'boots', 'skin', 'hair', 'hat', 'scarf'] as const;

/** The actions as Action Sequence's text. */
export const actionText = (actions: PersonDef['actions']): string =>
  (actions ?? [[0, 'walk']]).map(([at, move, more]) => `${at} ${move}${more && typeof more === 'object' ? Object.entries(more).map(([k, v]) => ` ${k}=${v}`).join('') : ''}`).join('\n');

export interface LampDef {
  kind?: 'point' | 'spot' | 'area';
  /** With `center`, an offset from that middle (may be left out). */
  at: number[];
  center?: string;
  aim?: number[];
  color?: string;
  brightness?: number;
  reach?: number;
  cone?: number;
  size?: number;
  width?: number;
  height?: number;
  flicker?: number;
  shadows?: boolean;
  in?: string;
}

export type Ease = 'smooth' | 'linear' | 'in' | 'out';
export const EASES: Ease[] = ['smooth', 'linear', 'in', 'out'];
/** A move with its own seconds and pace. */
export interface MoveDef {
  points?: number[][];
  from?: number;
  to?: number;
  ease?: Ease;
}
/** Where a camera looks over time: [seconds, a point or a part's name]. */
export interface AimKeys {
  keys: [number, number[] | string][];
}
export interface CameraDef {
  from?: number[];
  to?: number[] | string | AimKeys;
  lens?: number;
  move?: number[][] | MoveDef;
  /** Toward the target over the move's time, in your units. */
  push?: number;
  follow?: string;
  focus?: number[] | string;
  blur?: number;
  /** The lens opening of a full-frame camera (2.8, 8): depth of field in true size. Wins over blur; needs unit. */
  fstop?: number;
}

export interface StyleDef {
  look: 'psx';
  /** Lines of the picture (240). */
  lines?: number;
  /** Bits of red, green and blue (5). */
  bits?: number;
  dither?: number;
  wobble?: number;
  warp?: number;
  /** Blocky speckle on every look (0 = none). */
  grain?: number;
}
export const STYLE_KEYS = ['look', 'lines', 'bits', 'dither', 'wobble', 'warp', 'grain'] as const;
export const styleOf = (input: SceneInput): Required<StyleDef> | null => {
  const s = typeof input.style === 'string' ? { look: input.style } : input.style;
  return s ? { lines: 240, bits: 5, dither: 1, wobble: 0.5, warp: 0.4, grain: 0.35, ...s } : null;
};

export const UNITS: Record<string, number> = { mm: 1000, cm: 100, m: 1, in: 39.3701, ft: 3.28084 };

export interface SceneInput {
  name?: string;
  /** What the caller's numbers are, so that paths can run at real speed. */
  unit?: keyof typeof UNITS;
  parts: Record<string, PartDef>;
  water?: 'rain' | 'pour';
  jelly?: boolean;
  view?: View;
  light?: string;
  raytraced?: boolean;
  picture?: 'none' | 'quick' | 'good';
  picture_size?: number;
  times?: number[];
  seconds?: number;
  fps?: number;
  size?: string;
  lights?: Record<string, LampDef>;
  /** `disc` = degrees across of the drawn sun (sky "backdrop"). Light settings also take {keys} (scene-keys.ts). */
  sun?: { from?: [number, number]; strength?: number; color?: string; disc?: number };
  ambient?: number;
  sky?: string | { sky?: string; brightness?: number; turn?: number; clouds?: CloudLook; cover?: number; wind?: number };
  backdrop?: string | [string, string];
  sea?: { y?: number; waves?: number; color?: string; ripples?: number; wind?: number; calm?: boolean; choppy?: boolean };
  haze?: number | { amount?: number; color?: string; from?: number };
  weather?: 'rain' | 'snow' | { type?: 'rain' | 'snow'; amount?: number; size?: number; angle?: number; splashes?: number | boolean; wind?: number; swirl?: number };
  camera?: CameraDef;
  /** Several cameras, shown one after another. */
  cameras?: Record<string, CameraDef>;
  /** [seconds, camera name]; without it the clip is split evenly. */
  cuts?: [number, string][];
  finish?: { bloom?: number; grain?: number; exposure?: number; motionBlur?: number };
  /** A whole look: "psx" = an early 3D console. */
  style?: 'psx' | StyleDef;
  nodes?: { id: string; type: string; params?: Record<string, unknown> }[];
  wires?: string[];
  save_to?: string;
  change?: string;
  /** Every part stays its own node (no joining of shapes of one look): part names and pivots, grain that follows a turned piece. */
  separate?: boolean;
}

export const MAX_PARTS_IN_ALL = 400;
export const MAX_LAMPS = 24;
export const MAX_REQUEST = 512 * 1024;

export const TOP_KEYS = ['name', 'unit', 'parts', 'water', 'jelly', 'view', 'light', 'raytraced', 'picture', 'picture_size', 'times', 'seconds', 'fps', 'size', 'lights', 'sun', 'ambient', 'sky', 'backdrop', 'sea', 'haze', 'weather', 'camera', 'cameras', 'cuts', 'finish', 'style', 'nodes', 'wires', 'save_to', 'change', 'separate'] as const;
export const PART_KEYS = ['recipe', 'look', 'wear', 'ivy', 'shading', 'edges', 'node', 'params', 'terrain', 'width', 'height', 'colors', 'parts', 'use', 'at', 'center', 'turn', 'size', 'spin', 'copies', 'path', 'springs', 'roll', 'rollAxis', 'on', 'floats', 'hide', 'wet', 'person', 'spirit'] as const;
export const COPY_KEYS = ['list', 'scatter', 'area', 'gap', 'seed', 'vary', 'row', 'step', 'grid', 'ring', 'radius', 'steepest', 'lowest', 'highest', 'lean', 'sink', 'along', 'every', 'count'] as const;
export const STAMP_KEYS = ['recipe', 'at', 'turn', 'use', 'blend'] as const;
export const PATH_KEYS = ['points', 'ease', 'smooth', 'closed', 'mode', 'laps', 'wheelbase', 'friction', 'up', 'speed', 'push', 'start', 'end', 'poses', 'hold'] as const;
export const LAMP_KEYS = ['kind', 'at', 'center', 'aim', 'color', 'brightness', 'reach', 'cone', 'size', 'width', 'height', 'flicker', 'shadows', 'in'] as const;
export const CAMERA_KEYS = ['from', 'to', 'lens', 'move', 'push', 'follow', 'focus', 'blur', 'fstop'] as const;
export const MOVE_KEYS = ['points', 'from', 'to', 'ease'] as const;
export const MAX_CAMERAS = 8;

/** Old requests (name, parts of recipe + look, and the handful of options there were) are built the old way. */
export function isPlain(input: SceneInput): boolean {
  const old = ['name', 'parts', 'water', 'jelly', 'view', 'light', 'raytraced', 'picture', 'save_to'];
  if (Object.keys(input).some((k) => !old.includes(k))) return false;
  const parts = Object.values(input.parts ?? {});
  return parts.length <= 16 && parts.every((p) => !!p && typeof p === 'object' && Object.keys(p).every((k) => k === 'recipe' || k === 'look' || k === 'edges') && !(p.look && typeof p.look === 'object' && 'grain' in p.look));
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

const COPY_FORMS = ['list', 'scatter', 'row', 'grid', 'ring', 'along'];

/**
 * Deep merge for "change": objects merge, null removes, anything else (lists too) replaces. A look with a new "base" is a new look
 * (none of the old one's words stay with it), words for a look that was a name go on that name, and copies laid out another way drop the
 * old layout.
 */
export function mergeChange(base: unknown, patch: unknown, key?: string): unknown {
  if (!isObj(patch)) return patch;
  let old: Record<string, unknown> = isObj(base) ? base : {};
  // "wear": "rust" then {"amount": 0.3} keeps the word
  if (key === 'wear' && typeof base === 'string' && patch.kind === undefined) old = { kind: base };
  if (key === 'look') {
    if (typeof base === 'string') old = { base };
    if (patch.base !== undefined && patch.base !== null && patch.base !== old.base) old = {};
  }
  if (key === 'copies' && COPY_FORMS.some((f) => patch[f] != null && old[f] === undefined)) old = Object.fromEntries(Object.entries(old).filter(([k]) => !COPY_FORMS.includes(k)));
  // "every" and "count" say the same thing two ways: the new one wins
  if (key === 'copies' && patch.every != null) delete (old = { ...old }).count;
  if (key === 'copies' && patch.count != null) delete (old = { ...old }).every;
  const out: Record<string, unknown> = { ...old };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete out[k];
    else out[k] = mergeChange(out[k], v, k);
  }
  return out;
}

export const vec = (v: unknown, n = 3): v is number[] => Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x));

/** How far two words are apart, for "did you mean". */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/** The `n` names closest to a word. */
export const nearest = (word: string, known: readonly string[], n = 3): string[] =>
  known.map((k) => ({ k, d: distance(word.toLowerCase(), k.toLowerCase()) })).sort((a, b) => a.d - b.d).slice(0, n).map((x) => x.k);

export function didYouMean(word: string, known: readonly string[]): string {
  const w = word.toLowerCase();
  const best = known.map((k) => ({ k, d: distance(w, k.toLowerCase()) })).sort((a, b) => a.d - b.d)[0];
  return best && best.d <= Math.max(2, w.length / 3) ? ` Did you mean "${best.k}"?` : ` Known: ${known.join(', ')}.`;
}

function checkSpirit(p: PartDef, here: string, top: boolean, parts: Record<string, PartDef>, unknown: (o: unknown, known: readonly string[], at: string) => void, errors: string[]): void {
  const d = p.spirit as SpiritDef;
  const at = `${here}.spirit`;
  if (!isObj(d)) return void errors.push(`${at}: must be an object ({"of": the person's name})`);
  unknown(d, SPIRIT_KEYS, at);
  if (!top || Object.keys(p).length > 1) errors.push(`${at}: a spirit is a top-level part of its own`);
  if (!parts[d.of]?.person) errors.push(`${at}.of: the name of a top-level person`);
  if (d.pose !== undefined && d.pose !== 'same' && !CLIP_LIST.some((c) => c.id === d.pose)) errors.push(`${at}.pose: "same" or a move.${didYouMean(String(d.pose), CLIP_LIST.map((c) => c.id))}`);
  for (const k of ['start', 'rise', 'seconds', 'stars', 'size', 'twinkle', 'drift', 'ghosts', 'fade'] as const) if (d[k] !== undefined && !(typeof d[k] === 'number' && (d[k] as number) >= 0)) errors.push(`${at}.${k}: a number of 0 or more`);
  if (d.color !== undefined && !/^#[0-9a-f]{6}$/i.test(String(d.color))) errors.push(`${at}.color: "#rrggbb"`);
}

function checkPerson(p: PartDef, here: string, top: boolean, unknown: (o: unknown, known: readonly string[], at: string) => void, errors: string[]): void {
  const d = p.person as PersonDef;
  const at = `${here}.person`;
  if (!isObj(d)) return void errors.push(`${at}: must be an object ({} is a ready person)`);
  unknown(d, PERSON_KEYS, at);
  if (d.drips !== undefined) {
    if (!isObj(d.drips)) errors.push(`${at}.drips: must be an object ({} drips from the belly)`);
    else {
      unknown(d.drips, DRIP_KEYS, `${at}.drips`);
      if (d.drips.from !== undefined && !(DRIP_FROM as readonly string[]).includes(String(d.drips.from))) errors.push(`${at}.drips.from: one of ${DRIP_FROM.join(', ')}`);
      for (const k of DRIP_KEYS) if (k !== 'from' && k !== 'color' && d.drips[k] !== undefined && !(typeof d.drips[k] === 'number' && (d.drips[k] as number) >= 0)) errors.push(`${at}.drips.${k}: a number of 0 or more`);
      if (d.drips.color !== undefined && !/^#[0-9a-f]{6}$/i.test(String(d.drips.color))) errors.push(`${at}.drips.color: "#rrggbb"`);
    }
  }
  if (d.footprints !== undefined && typeof d.footprints !== 'boolean') {
    if (!isObj(d.footprints)) errors.push(`${at}.footprints: true or {"color", "size", "drag"}`);
    else unknown(d.footprints, ['color', 'size', 'drag'], `${at}.footprints`);
  }
  if (!top) errors.push(`${at}: only a top-level part can be a person`);
  if (p.copies !== undefined || p.spin !== undefined || p.size !== undefined || p.center !== undefined || p.roll !== undefined) errors.push(`${at}: a person takes at, turn, path and on, not copies, spin, size, center or roll (size is "height")`);
  if (p.path !== undefined && p.at !== undefined) errors.push(`${at}: with a path, leave "at" out (the path says where)`);
  if (d.clothes !== undefined) {
    unknown(d.clothes, CLOTHES_KEYS, `${at}.clothes`);
    for (const [k, v] of Object.entries(d.clothes ?? {})) if (typeof v !== 'string' || !hexRgb(v)) errors.push(`${at}.clothes.${k}: a colour like "#3d4a3a"`);
  }
  if (d.height !== undefined && !(typeof d.height === 'number' && d.height > 0)) errors.push(`${at}.height: how tall, above 0`);
  if (d.hurt !== undefined && !(typeof d.hurt === 'number' && d.hurt >= 0 && d.hurt <= 1)) errors.push(`${at}.hurt: 0 to 1`);
  if (d.hand !== undefined && !['none', 'belly', 'side', 'chest'].includes(d.hand as string)) errors.push(`${at}.hand: none, belly, side or chest`);
  if (d.handSide !== undefined && d.handSide !== 'left' && d.handSide !== 'right') errors.push(`${at}.handSide: left or right`);
  if (d.actions !== undefined) {
    if (!(Array.isArray(d.actions) && d.actions.every((r) => Array.isArray(r) && typeof r[0] === 'number' && typeof r[1] === 'string'))) return void errors.push(`${at}.actions: [[0, "walk"], [9.5, "idle"], [12, "kneel-down", {"blend": 0.3, "speed": 1}], ...]`);
    const got = parseActions(actionText(d.actions), CLIP_LIST.map((c) => c.id).concat('idle'));
    if (typeof got === 'string') errors.push(`${at}.actions: ${got}`);
  }
}

/** Every problem of the request that can be seen without building it. */
export function checkRequest(input: SceneInput): string[] {
  const errors: string[] = [];
  const unknown = (o: unknown, known: readonly string[], at: string) => {
    if (!isObj(o)) return;
    for (const k of Object.keys(o)) if (!known.includes(k)) errors.push(`${at}: unknown word "${k}".${didYouMean(k, known)}`);
  };
  const size = JSON.stringify(input).length;
  if (size > MAX_REQUEST) return [`request: ${Math.round(size / 1024)} KB is over the 512 KB limit`];
  unknown(input, TOP_KEYS, 'request');
  if (input.separate !== undefined && typeof input.separate !== 'boolean') errors.push('separate: true or false');
  if (input.unit !== undefined && !(input.unit in UNITS)) errors.push(`unit: ${Object.keys(UNITS).join(', ')}`);
  if (!isObj(input.parts) || !Object.keys(input.parts).length) errors.push('parts: give at least one part as { name: { recipe, look } }');
  let count = 0;
  const lamps = Object.entries(input.lights ?? {});
  const walk = (parts: Record<string, PartDef>, at: string, ofPerson = false) => {
    const names = Object.keys(parts);
    for (const [name, part] of Object.entries(parts)) {
      const here = `${at}.${name}`;
      count++;
      if (ofPerson ? !/^[A-Za-z0-9_-]{1,30}(@[A-Za-z_]{1,20})?$/.test(name) : !/^[A-Za-z0-9_-]{1,30}$/.test(name)) errors.push(`${here}: a part name is letters, digits, "_" or "-" (30 at most)${ofPerson ? ', and may end in "@bone"' : ''}`);
      if (!isObj(part)) {
        errors.push(`${here}: must be an object`);
        continue;
      }
      const p = part as PartDef;
      unknown(p, PART_KEYS, here);
      checkWear(p, here, errors);
      if (p.spirit !== undefined) checkSpirit(p, here, at === 'parts', (input.parts ?? {}) as Record<string, PartDef>, unknown, errors);
      const kinds = (['recipe', 'node', 'terrain', 'parts', 'use', 'person', 'spirit'] as const).filter((k) => p[k] !== undefined);
      if (kinds.length !== 1) errors.push(`${here}: needs exactly one of recipe, node, terrain, parts, use, person, spirit (has ${kinds.join(', ') || 'none'})`);
      if (p.edges !== undefined && p.edges !== false && !(typeof p.edges === 'number' && p.edges > 0 && p.recipe !== undefined)) errors.push(`${here}.edges: on a recipe part, a radius above 0, or false`);
      if (p.at !== undefined && !vec(p.at)) errors.push(`${here}.at: must be [x, y, z]`);
      if (p.spin !== undefined && !vec(p.spin)) {
        const sp = p.spin as Record<string, unknown>;
        if (!isObj(sp) || !Number.isFinite(sp.turns)) errors.push(`${here}.spin: [x, y, z] turns per clip, or {"turns": 0.1, "axis": "y", "steps": 60}`);
        else {
          unknown(sp, ['turns', 'axis', 'steps', 'overshoot'], `${here}.spin`);
          if (sp.axis !== undefined && !['x', 'y', 'z'].includes(sp.axis as string)) errors.push(`${here}.spin.axis: x, y or z`);
          if (sp.steps !== undefined && !(Number.isInteger(sp.steps) && (sp.steps as number) >= 0 && (sp.steps as number) <= 3600)) errors.push(`${here}.spin.steps: whole jumps a turn, 0 (smooth) to 3600`);
          if (sp.overshoot !== undefined && !(typeof sp.overshoot === 'number' && sp.overshoot >= 0 && sp.overshoot <= 1)) errors.push(`${here}.spin.overshoot: 0 to 1`);
        }
      }
      if (p.center !== undefined && (typeof p.center !== 'string' || p.copies !== undefined || p.on !== undefined)) errors.push(`${here}.center: the name of a part beside it ("group.part" goes inside one); not with copies or on`);
      if (p.turn !== undefined && typeof p.turn !== 'number' && !vec(p.turn)) errors.push(`${here}.turn: degrees about the upright, or [x, y, z]`);
      if (p.size !== undefined && !(typeof p.size === 'number' && p.size > 0)) errors.push(`${here}.size: must be a number above 0`);
      if (p.node !== undefined && p.size === undefined) errors.push(`${here}: a node part needs "size" (its longest side in your unit)`);
      if (p.roll !== undefined && !(typeof p.roll === 'number' && p.roll > 0)) errors.push(`${here}.roll: the wheel's radius, above 0`);
      if (p.terrain !== undefined) {
        if (!isObj(p.terrain) || typeof p.terrain.start !== 'string') errors.push(`${here}.terrain: needs {"start": "island"|"mountains"|"hills"|..., "steps": [...]}`);
        if (!(typeof p.width === 'number' && p.width > 0)) errors.push(`${here}: terrain needs "width" (its side in your unit)`);
        if (!(typeof p.height === 'number' && p.height > 0)) errors.push(`${here}: terrain needs "height" (lowest to highest point in your unit)`);
      }
      for (const list of ['stamps', 'level'] as const) {
        const stamps = isObj(p.terrain) ? p.terrain[list] : undefined;
        if (stamps === undefined || (list === 'level' && typeof stamps === 'number')) continue;
        if (!Array.isArray(stamps)) {
          errors.push(`${here}.terrain.${list}: a list of {recipe, at, turn${list === 'stamps' ? ', use' : ''}, blend}`);
          continue;
        }
        (stamps as TerrainStamp[]).forEach((s, i) => {
          const where = `${here}.terrain.${list}.${i}`;
          unknown(s, STAMP_KEYS, where);
          if (typeof s?.recipe !== 'string') errors.push(`${where}.recipe: the shape to press in, as recipe text`);
          if (s?.at !== undefined && !vec(s.at, 2)) errors.push(`${where}.at: must be [x, z]`);
          if (s?.use !== undefined && s.use !== 'raise' && s.use !== 'press') errors.push(`${where}.use: raise or press`);
        });
      }
      if (p.copies !== undefined) {
        unknown(p.copies, COPY_KEYS, `${here}.copies`);
        const c = p.copies;
        const v = c?.vary;
        if (isObj(v)) {
          const here2 = `${here}.copies.vary`;
          unknown(v, VARY_KEYS, here2);
          const o = v as VaryDef;
          for (const k of ['color', 'size', 'height'] as const) if (o[k] !== undefined && !(typeof o[k] === 'number' && o[k]! >= 0 && o[k]! <= 1)) errors.push(`${here2}.${k}: 0 to 1`);
          if (o.turn !== undefined && !(typeof o.turn === 'number' && o.turn >= 0 && o.turn <= 180)) errors.push(`${here2}.turn: degrees either way, 0 to 180`);
          if (o.colors !== undefined && !(isObj(o.colors) && Object.values(o.colors).every((l) => Array.isArray(l) && l.length))) errors.push(`${here2}.colors: {"part name": ["#c0392b", "#f3d9b1"], ...} (or looks: ["glowing warm", "dark glass"])`);
          else for (const [name2, l] of Object.entries(o.colors ?? {})) for (const x of l as unknown[]) {
            const why = lookProblem(x);
            if (why) errors.push(`${here2}.colors: ${name2}: a colour as "#rrggbb", or a look; ${why}`);
          }
        } else if (v !== undefined && !(typeof v === 'number' && v >= 0 && v <= 1)) errors.push(`${here}.copies.vary: 0 to 1, or {${VARY_KEYS.join(', ')}}`);
        const forms = (['list', 'scatter', 'row', 'grid', 'ring', 'along'] as const).filter((k) => c?.[k] !== undefined);
        if (forms.length !== 1) errors.push(`${here}.copies: give one of list, scatter, row, grid, ring, along`);
        if (c?.along !== undefined) {
          if (!(Array.isArray(c.along) && c.along.length >= 2 && c.along.every((r) => vec(r)))) errors.push(`${here}.copies.along: two or more [x, y, z] the copies follow`);
          if ((c.every === undefined) === (c.count === undefined)) errors.push(`${here}.copies: "along" takes "every" (the distance between copies) or "count"`);
          if (c.every !== undefined && !(typeof c.every === 'number' && c.every > 0)) errors.push(`${here}.copies.every: a distance above 0`);
          if (c.count !== undefined && !(Number.isInteger(c.count) && c.count > 0)) errors.push(`${here}.copies.count: a whole number, 1 or more`);
        } else if (c?.every !== undefined || c?.count !== undefined) errors.push(`${here}.copies: "every" and "count" go with "along"`);
        if (c?.list !== undefined && !(Array.isArray(c.list) && c.list.length && c.list.every((r) => Array.isArray(r) && r.length >= 3 && r.length <= 5 && r.every((x, i) => Number.isFinite(x) || (i === 3 && vec(x)))))) errors.push(`${here}.copies.list: rows of [x, y, z] (turn, as degrees or [x, y, z], and size may follow)`);
        if (c?.grid !== undefined && !vec(c.grid, 2)) errors.push(`${here}.copies.grid: must be [count across, count away]`);
        if (c?.area !== undefined && !vec(c.area, 2)) errors.push(`${here}.copies.area: must be [width, depth]`);
        if ((c?.row !== undefined || c?.grid !== undefined) && !(Array.isArray(c.step) && c.step.length >= 2)) errors.push(`${here}.copies.step: the distance between copies ([x, y, z] for row, [x, z] for grid)`);
        if (c?.ring !== undefined && !(typeof c.radius === 'number')) errors.push(`${here}.copies.radius: a ring needs its radius`);
      }
      if (p.person !== undefined) checkPerson(p, here, at === 'parts', unknown, errors);
      if (isObj(p.person) && isObj(p.person.parts)) walk(p.person.parts as Record<string, PartDef>, `${here}.person.parts`, true);
      if (p.path !== undefined) {
        unknown(p.path, PATH_KEYS, `${here}.path`);
        if (!(Array.isArray(p.path?.points) && p.path.points.length >= 2 && p.path.points.every((r) => vec(r) || (p.person !== undefined && p.on !== undefined && vec(r, 2))))) errors.push(`${here}.path.points: two or more [x, y, z]${p.person !== undefined ? ' ([x, z] with "on")' : ''}`);
        const d = p.path ?? ({} as PathDef);
        if (d.speed !== undefined) {
          if (d.speed !== 'real' && !(typeof d.speed === 'number' && d.speed > 0)) errors.push(`${here}.path.speed: "real" or a number above 0 (0.4 = slow motion)`);
          if (input.unit === undefined || d.ease !== 'gravity' || (d.mode === 'bounce' && !d.closed)) errors.push(`${here}.path.speed: real speed needs "unit" at the top, "ease": "gravity", and a one-way or closed path`);
        }
        for (const k of ['push', 'start', 'end'] as const) if (d[k] !== undefined && !(typeof d[k] === 'number' && d[k]! >= 0)) errors.push(`${here}.path.${k}: a number, 0 or more`);
        if (d.poses !== undefined && !(Array.isArray(d.poses) && d.poses.every((r) => Array.isArray(r) && r.length === 2 && (typeof r[0] === 'number' || /^[0-9.]+s$/.test(String(r[0]))) && isObj(r[1]) && Object.entries(r[1]).every(([k, v]) => ['pitch', 'roll', 'yaw', 'lift'].includes(k) && Number.isFinite(v))))) errors.push(`${here}.path.poses: [[0.5 or "2s", {"pitch": 20, "roll": 0, "yaw": 0, "lift": 0}], ...]`);
      }
      if (p.path?.hold !== undefined && typeof p.path.hold !== 'boolean') errors.push(`${here}.path.hold: true or false`);
      if (p.springs !== undefined && !(typeof p.springs === 'number' && p.springs >= 0 && p.springs <= 1)) errors.push(`${here}.springs: 0 to 1`);
      if (p.on !== undefined && (typeof p.on !== 'string' || !(p.on in parts) || p.on === name)) errors.push(`${here}.on: "${String(p.on)}" is not another part beside this one.${didYouMean(String(p.on), names.filter((n) => n !== name))}`);
      for (const u of [p.use ?? []].flat()) if (!(u in parts) && !(u in (input.parts ?? {}))) errors.push(`${here}.use: there is no part "${u}".${didYouMean(u, [...names, ...Object.keys(input.parts ?? {})])}`);
      if (p.floats && at !== 'parts') errors.push(`${here}.floats: only a top-level part can float`);
      if (p.wet !== undefined) {
        const w = typeof p.wet === 'number' ? { amount: p.wet } : p.wet;
        if (p.recipe === undefined || !w || typeof w !== 'object' || Object.entries(w).some(([k, v]) => !['amount', 'puddles', 'puddleSize', 'seed'].includes(k) || typeof v !== 'number')) errors.push(`${here}.wet: on a recipe part (a ground or street), 0..1 or {"amount", "puddles", "puddleSize", "seed"}`);
      }
      if (p.floats && !input.sea) errors.push(`${here}.floats: needs "sea"`);
      if (isObj(p.parts)) walk(p.parts as Record<string, PartDef>, `${here}.parts`, ofPerson);
    }
  };
  if (isObj(input.parts)) walk(input.parts, 'parts');
  if (count > MAX_PARTS_IN_ALL) errors.push(`parts: ${count} parts, at most ${MAX_PARTS_IN_ALL} in all (use copies)`);
  if (lamps.length > MAX_LAMPS) errors.push(`lights: ${lamps.length} lamps, at most ${MAX_LAMPS}`);
  for (const [name, l] of lamps) {
    unknown(l, LAMP_KEYS, `lights.${name}`);
    if (l?.center !== undefined && typeof l.center !== 'string') errors.push(`lights.${name}.center: the name of a part`);
    if (!vec(l?.at) && !(l?.center !== undefined && l.at === undefined)) errors.push(`lights.${name}.at: must be [x, y, z] (or give "center": a part)`);
    if (l?.aim !== undefined && !vec(l.aim)) errors.push(`lights.${name}.aim: must be [x, y, z]`);
    if (l?.kind !== undefined && !['point', 'spot', 'area'].includes(l.kind)) errors.push(`lights.${name}.kind: point, spot or area`);
  }
  const checkCamera = (c: CameraDef, here: string) => {
    unknown(c, CAMERA_KEYS, here);
    if (c.from !== undefined && !vec(c.from)) errors.push(`${here}.from: must be [x, y, z]`);
    if (isObj(c.to)) {
      const keys = (c.to as AimKeys).keys;
      unknown(c.to, ['keys'], `${here}.to`);
      if (!Array.isArray(keys) || !keys.length) errors.push(`${here}.to: {"keys": [[seconds, [x, y, z] or a part name], ...]}`);
      else
        keys.forEach((k, i) => {
          if (!Array.isArray(k) || k.length !== 2 || !(typeof k[0] === 'number' && k[0] >= 0) || !(typeof k[1] === 'string' || vec(k[1]))) errors.push(`${here}.to.keys.${i}: [seconds, [x, y, z] or a part name]`);
          else if (typeof k[1] === 'string' && !(k[1] in (input.parts ?? {}))) errors.push(`${here}.to.keys.${i}: there is no top-level part "${k[1]}".${didYouMean(k[1], Object.keys(input.parts ?? {}))}`);
        });
      if (c.follow !== undefined) errors.push(`${here}: "to" with keys does not go with "follow" (name the part in a key to watch it)`);
    } else if (c.to !== undefined && typeof c.to !== 'string' && !vec(c.to)) errors.push(`${here}.to: [x, y, z], a part name or {"keys": [[seconds, either], ...]}`);
    const points = (m: unknown) => Array.isArray(m) && m.length > 0 && m.every((r) => vec(r));
    if (isObj(c.move)) {
      const m = c.move as MoveDef;
      unknown(m, MOVE_KEYS, `${here}.move`);
      if (m.points !== undefined && !points(m.points)) errors.push(`${here}.move.points: a list of [x, y, z]`);
      for (const k of ['from', 'to'] as const) if (m[k] !== undefined && !(typeof m[k] === 'number' && m[k]! >= 0)) errors.push(`${here}.move.${k}: seconds, 0 or more`);
      if (m.ease !== undefined && !EASES.includes(m.ease)) errors.push(`${here}.move.ease: ${EASES.join(', ')}`);
    } else if (c.move !== undefined && !points(c.move)) errors.push(`${here}.move: a list of [x, y, z] or {points, from, to, ease}`);
    if (c.push !== undefined && !Number.isFinite(c.push)) errors.push(`${here}.push: a number (toward the target, negative pulls back)`);
    for (const [k, v] of [['to', c.to], ['follow', c.follow], ['focus', c.focus]] as const) if (typeof v === 'string' && !(v in (input.parts ?? {}))) errors.push(`${here}.${k}: there is no top-level part "${v}".${didYouMean(v, Object.keys(input.parts ?? {}))}`);
  };
  if (input.camera) checkCamera(input.camera, 'camera');
  const stop = input.camera?.fstop;
  if (stop !== undefined) {
    if (!(typeof stop === 'number' && stop >= 0.7 && stop <= 64)) errors.push('camera.fstop: the lens opening, 0.7 to 64 (2.8 blurs a lot, 8 little)');
    if (!input.unit) errors.push('camera.fstop: needs "unit" (the size of the blur depends on the real distance)');
  }
  const shots = Object.entries(input.cameras ?? {});
  if (input.cameras !== undefined) {
    if (input.camera) errors.push('camera and cameras: give one of them');
    if (!isObj(input.cameras) || !shots.length || shots.length > MAX_CAMERAS) errors.push(`cameras: {name: {from, to, lens, move, push, follow}}, 1 to ${MAX_CAMERAS}`);
    for (const [name, c] of shots) {
      checkCamera(c ?? {}, `cameras.${name}`);
      if (c?.blur !== undefined || c?.focus !== undefined || c?.fstop !== undefined) errors.push(`cameras.${name}: focus, blur and fstop are for a single "camera"`);
    }
  }
  if (input.cuts !== undefined) {
    if (!input.cameras) errors.push('cuts: needs "cameras"');
    const ok = Array.isArray(input.cuts) && input.cuts.length > 0 && input.cuts.every((r) => Array.isArray(r) && r.length === 2 && typeof r[0] === 'number' && r[0] >= 0 && typeof r[1] === 'string');
    if (!ok) errors.push('cuts: [[seconds, camera name], ...]');
    else for (const [, name] of input.cuts) if (!(name in (input.cameras ?? {}))) errors.push(`cuts: there is no camera "${name}".${didYouMean(name, Object.keys(input.cameras ?? {}))}`);
  }
  if (input.sun?.color !== undefined && !/^#[0-9a-f]{6}$/i.test(String(input.sun.color))) errors.push('sun.color: "#rrggbb" or {"keys": [[seconds, "#rrggbb"], ...]}');
  if (input.sun?.disc !== undefined && !(typeof input.sun.disc === 'number' && input.sun.disc >= 0 && input.sun.disc <= 30)) errors.push('sun.disc: degrees across, 0 to 30 (0 = none)');
  if (isObj(input.sky)) {
    unknown(input.sky, ['sky', 'brightness', 'turn', 'clouds', 'cover', 'wind'], 'sky');
    if (input.sky.clouds !== undefined && !CLOUD_LOOKS.includes(input.sky.clouds)) errors.push(`sky.clouds: ${CLOUD_LOOKS.join(', ')}`);
  }
  const skyName = typeof input.sky === 'string' ? input.sky : input.sky?.sky;
  if (skyName === 'backdrop' && input.backdrop === undefined) errors.push('sky: "backdrop" needs "backdrop" colours');
  if (input.size !== undefined && !/^\d{2,4}x\d{2,4}$/.test(String(input.size))) errors.push('size: the picture size as "1280x800"');
  if (input.backdrop !== undefined && ![input.backdrop].flat().every((x) => typeof x === 'string' && /^#[0-9a-fA-F]{6}$/.test(x))) errors.push('backdrop: "#rrggbb" or ["#top", "#bottom"]');
  if (input.style !== undefined) {
    const s: unknown = input.style;
    if (isObj(s)) {
      unknown(s, STYLE_KEYS, 'style');
      if (s.lines !== undefined && !(typeof s.lines === 'number' && s.lines >= 60 && s.lines <= 1080)) errors.push('style.lines: 60 to 1080');
      if (s.bits !== undefined && !(Number.isInteger(s.bits) && (s.bits as number) >= 1 && (s.bits as number) <= 8)) errors.push('style.bits: 1 to 8');
      for (const k of ['dither', 'wobble', 'warp', 'grain'] as const) if (s[k] !== undefined && !(typeof s[k] === 'number' && (s[k] as number) >= 0 && (s[k] as number) <= 1)) errors.push(`style.${k}: 0 to 1`);
    }
    if (isObj(s) ? s.look !== 'psx' : s !== 'psx') errors.push('style: "psx" or {"look": "psx", "lines": 240, "bits": 5, "dither": 0..1, "wobble": 0..1, "warp": 0..1, "grain": 0..1}');
  }
  if (input.weather !== undefined) {
    const w = input.weather as unknown;
    if (isObj(w) ? w.type !== undefined && w.type !== 'rain' && w.type !== 'snow' : w !== 'rain' && w !== 'snow') errors.push('weather: "rain", "snow" or {"type": "rain"|"snow", "amount": 0..1, ...}');
  }
  return errors;
}
