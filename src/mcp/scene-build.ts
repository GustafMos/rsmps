/**
 * make_scene's parts as nodes: a 3D Modeler per shape (in the caller's unit), the terrain nodes for land, any model node, Group 3D for
 * groups and placing, Model Array for copies, 3D Path + Follow Path for moving things. Next to the nodes it keeps the same parts on the
 * CPU (the engine's own matrices and Model Array's own placing), so sizes, framing and warnings are exact without a GPU. Land and model
 * nodes cannot be made on the CPU: `measure` evaluates them, and without graphics their size is taken as asked and said so.
 */
import type { Keyed } from './scene-keys';
import { defaultParams } from '../engine/engine';
import { toParsedModel, type EditMesh } from '../engine/lib/mesh-edit';
import { RIDE_DEFAULTS, ridePoseAt, type RideParams } from '../engine/lib/ride';
import { pointsPath } from '../engine/lib/path-shapes';
import { pathTangentAt } from '../engine/lib/path';
import { upOnPath } from '../engine/lib/path-follow';
import { fract } from '../engine/lib/num';
import { applyPoint, movePart, partsBox } from '../engine/lib/place-parts';
import { hexRgb } from '../engine/lib/array-palette';
import { buildRecipe } from '../engine/lib/recipe';
import { spinPhase } from '../engine/lib/gen-common';
import { groupMatrix, type GroupParams } from '../engine/nodes/mesh3d/group-3d.node';
import type { ModelPart, MotionValue, PathValue, Vec3 } from '../engine/types';
import { arrayNode } from './scene-copies';
import { personPart } from './scene-person';
import { landContent, nodeContent } from './scene-nature';
import { lookParams, type Look } from './looks';
import { hexOfRgb, presetLook, type Pattern, type PresetLook } from './scene-preset';
import { findPreset } from '../engine/presets';
import { ivyDef, ivyNodes, wearChain, type IvyDef, type WearBuild } from './scene-wear';
import { didYouMean, styleOf, UNITS, vec, type LampDef, type PartDef, type SpiritDef, type PathDef, type SceneInput, type V3 } from './scene-request';
import { humanize, type SpecNode, type ToolCtx } from './tools';

export type Measure = (nodes: SpecNode[], wires: string[], ids: string[]) => Promise<Map<string, ModelPart[]> | null>;

export const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export const r4 = (n: number): number => Number(n.toPrecision(5)) || 0;
const MAP_KEYS = ['colorMap', 'normalMap', 'roughnessMap', 'emissionMap'] as const;

export interface Ride {
  /** Follow Path node id. */
  id: string;
  /** 3D Path node id. */
  pathId: string;
  path: PathDef;
  value: PathValue;
  /** The Follow Path's settings. */
  params: RideParams;
  seconds: number;
  /** Parts of the group frame -> top frame: the matrix that places the path holder's parent frame. */
  frame: number[];
}

export interface Built {
  name: string;
  /** The node whose 3D Model output is this part, placed. */
  out: string;
  /** In the parent's frame, at the start of the clip. */
  parts: ModelPart[];
  /** Everywhere it goes during the clip. */
  sweep: ModelPart[];
  /** Copies asked for and placed. */
  asked: number;
  placed: number;
  hidden: boolean;
  floats: boolean;
  estimated: boolean;
  /** Land with a sea level: copies `on` it stay above this height. */
  shore: number | null;
  /** How high it stands above its `on` part (the part's own at.y), in the caller's unit. */
  raised: number;
  on?: string;
  /** The Model Array, when it is what comes out (copies that float each on their own go through it). */
  array?: SpecNode;
  /** Where its middle is in the parent's frame: the middle in its own axes, placed (a tilted shade keeps it on its axis). */
  centre: V3;
  /** Its own frame to the parent's frame. */
  matrix: number[];
  kids?: Map<string, Built>;
}

export interface LampSlot {
  name: string;
  /** Cumulative size from the holder's local unit to the top frame. */
  size: number;
  /** The Group 3D that brings a lamp made in scene units back into the holder's frame: its Size is filled once the scale is known. */
  group: SpecNode;
  /** The lamp node, filled once the scale is known. */
  node: SpecNode;
}

export interface Build {
  ctx: ToolCtx;
  input: SceneInput;
  /** Settings that change over time (the input holds their first values). */
  keyed?: Keyed | null;
  nodes: SpecNode[];
  wires: string[];
  ids: Set<string>;
  errors: string[];
  warnings: string[];
  measure: Measure;
  lamps: LampSlot[];
  spirits: { name: string; def: SpiritDef }[];
  /** What a spirit needs of each person, by the person's name. */
  people: Map<string, PersonMade>;
  /** The request's lamps with `center` worked out. */
  lights: Record<string, LampDef>;
  /** Circles of parts already told about. */
  circles: Set<string>;
  rides: Map<string, Ride>;
  /** Node ids that must stay as they are (a person's body parts keep their bone names). */
  keep: Set<string>;
  /** For the overlap check: every Follow Path by node id, each shape node's own parts, each Model Array's places, each part's out node. */
  followers: Map<string, { value: PathValue; params: RideParams }>;
  local: Map<string, ModelPart[]>;
  copies: Map<string, { shape: number; matrix: number[] }[]>;
  /** Every 3D Modeler's id -> the part names it is drawn under (its own and its groups'), for copies' Color choices. */
  names: Map<string, Set<string>>;
  outs: Map<string, { name: string; turns: boolean }>;
  materials: Map<string, string>;
  /** Puddles over preset looks and on plain wet grounds, sized when the scale is known. */
  puddles: Puddles[];
  pools: { params: Record<string, unknown>; size: number }[];
  /** Material presets: their Size and relief are written once the size of the world is known. */
  presets: { params: Record<string, unknown>; pattern: Pattern }[];
  /** Settings of the Materials that carry the grain picture: their Texture scale is set once the size of the world is known. */
  grained: Record<string, unknown>[];
  /** Settings of the groups that carry a Speckle (grain on land): its size is set at the same time. */
  speckled: Record<string, unknown>[];
  /** Every recipe shape node: how much its part is resized, and whether many of it are drawn (for `roundEnough`). */
  recipes: { node: SpecNode; size: number; copies: boolean; edges?: number | false }[];
  /** Lengths of wear and ivy, written once the scale of the scene is known. */
  wearSizes: WearBuild['wearSizes'];
  /** The Group 3D pairs that take a part into scene units for its ivy and the ivy back again. */
  ivies: { to: SpecNode; back: SpecNode; size: number }[];
}

/** The nodes of a built person, and how they were put in their place. */
export interface PersonMade {
  body: string;
  parts: string;
  motion: string | null;
  figure: Record<string, unknown>;
  /** The Group 3D settings that take the person's metres into the caller's unit and place. */
  place: Record<string, number>;
  /** Metres to the caller's unit, the size 1 = 1.75 m, and when the last move starts. */
  unit: number;
  k: number;
  last: number;
  height: number;
}

export function newBuild(ctx: ToolCtx, input: SceneInput, measure: Measure, reserved: string[]): Build {
  return { ctx, input, nodes: [], wires: [], ids: new Set(reserved), errors: [], warnings: [], measure, lamps: [], spirits: [], people: new Map(), lights: { ...(input.lights ?? {}) }, circles: new Set(), rides: new Map(), keep: new Set(), followers: new Map(), local: new Map(), copies: new Map(), names: new Map(), outs: new Map(), materials: new Map(), presets: [], puddles: [], pools: [], grained: [], speckled: [], recipes: [], wearSizes: [], ivies: [] };
}

export function newId(b: Build, want: string): string {
  const base = want.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 40) || 'part';
  let id = base;
  for (let i = 2; b.ids.has(id); i++) id = `${base}${i}`;
  b.ids.add(id);
  return id;
}

export function addNode(b: Build, id: string, type: string, params: Record<string, unknown> = {}): SpecNode {
  const node: SpecNode = { id: newId(b, id), type, params };
  b.nodes.push(node);
  return node;
}

export const GROUP_BASE: GroupParams = { moveX: 0, moveY: 0, moveZ: 0, rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0, spinSteps: 0, spinOvershoot: 0, objectScale: 1, pivot: 'origin', atX: 0, atY: 0, atZ: 0, rollRadius: 0, rollAxis: 'x', distance: 0 };
const PHASE0 = spinPhase({ phase: 0, seconds: 0, loopSeconds: 1, frame: 0, loopFrames: 1 } as never, {} as never);

export const groupMoved = (parts: readonly ModelPart[], p: Partial<GroupParams>, motion: MotionValue | null = null, pivot: readonly number[] = [0, 0, 0]): ModelPart[] => {
  const m = groupMatrix({ ...GROUP_BASE, ...p }, pivot, PHASE0, motion);
  return parts.map((q) => movePart(q, m));
};

/** A plain box as model parts (an estimate for what cannot be made here). */
export async function boxParts(w: number, h: number, d: number, y = 0): Promise<ModelPart[]> {
  const { mesh } = await buildRecipe(`box ${Math.max(w, 1e-6)} ${Math.max(h, 1e-6)} ${Math.max(d, 1e-6)} | at 0 ${y + h / 2} 0`);
  return [meshPart(mesh)];
}
const meshPart = (mesh: EditMesh): ModelPart => ({ mesh: toParsedModel(mesh, { smooth: 0, flat: true }), matrix: [...IDENTITY] });

/** The nodes of one preset's puddles (puddleNodes), and what was asked. */
export interface Puddles {
  pattern: Pattern;
  ground: Record<string, unknown>;
  places: Record<string, unknown>;
  mask: Record<string, unknown>;
  water: Record<string, unknown>;
  puddles: number;
  /** Laid stones: the water fills the joints first. */
  joints: boolean;
  /** How far across one puddle is, in the caller's unit. */
  size?: number;
}

/** The Material node of a look (shared between parts with the same settings), with picture maps wired from extra nodes. */
export function material(b: Build, look: Look | undefined, at: string, base?: Look, wet?: PartDef['wet']): string | null {
  let wanted: Look | undefined = look ?? base;
  const maps: [string, string][] = [];
  if (wanted && typeof wanted === 'object') {
    const rest = { ...wanted } as Record<string, unknown>;
    for (const k of MAP_KEYS) {
      if (typeof rest[k] === 'string') maps.push([k, rest[k] as string]);
      delete rest[k];
    }
    if (typeof rest.material === 'string') {
      b.errors.push(`${at}.look.material: a look is named with "base", as in {"base": ${JSON.stringify(rest.material)}}`);
      return null;
    }
    if (rest.material && typeof rest.material === 'object') Object.assign(rest, rest.material as object);
    delete rest.material;
    wanted = rest;
  }
  let grain = styleOf(b.input)?.grain ?? 0;
  if (wanted && typeof wanted === 'object' && 'grain' in wanted) {
    const { grain: asked, ...rest } = wanted as Record<string, unknown>;
    if (typeof asked !== 'number' || !(asked >= 0 && asked <= 1)) b.errors.push(`${at}.look.grain: 0 to 1`);
    else grain = asked;
    wanted = rest;
  }
  const got = lookParams(wanted);
  if ('error' in got) {
    b.errors.push(`${at}.look: ${got.error}`);
    return null;
  }
  if (got.preset) return presetMaterial(b, got.preset, got.params, at, maps.length > 0, wet);
  if (wet !== undefined) return wetMaterial(b, got, maps, typeof wet === 'number' ? { amount: wet } : wet);
  // "grain": a small speckled picture, nearest and box-mapped, unless the look has a colour picture of its own
  if (grain > 0 && !maps.some(([k]) => k === 'colorMap')) {
    maps.push(['colorMap', grainPicture(b, r4(grain))]);
    if (got.params.mapScale === undefined) b.grained.push(got.params = { ...got.params });
  }
  const key = JSON.stringify([got.params, maps]);
  let id = b.materials.get(key);
  if (!id) {
    id = addNode(b, got.name.toLowerCase().replace(/ /g, '_'), 'material', got.params).id;
    b.materials.set(key, id);
    for (const [k, from] of maps) b.wires.push(`${from.includes('.') ? from : `${from}.image`} -> ${id}.${k}`);
  }
  return id;
}

/** The preset node of a look, shared between parts with the same settings. It takes no pictures: its own are inside it. */
function presetMaterial(b: Build, preset: string, words: Record<string, unknown>, at: string, maps: boolean, wet: PartDef['wet']): string {
  const warn = (w: string) => b.warnings.includes(w) || b.warnings.push(w);
  const made = presetLook(preset, words);
  for (const w of made.warnings) warn(`${at}.look: ${w}`);
  if (maps) warn(`${at}.look: the ${preset} preset takes no picture maps; use a plain look for those`);
  let water = wet === undefined ? null : typeof wet === 'number' ? { amount: wet } : wet;
  let rough = 0.03;
  // wet asphalt's own puddles follow every stone and come out speckled: here they are laid over it, soft-edged
  // (an amount out of the preset's range is left to be said by the builder)
  const own = made.params.Puddles;
  if (preset === 'wet-asphalt' && !(typeof own === 'number' && Math.abs(own) > 0.5)) {
    water = { amount: 0.6, puddles: Math.min(1, Math.max(0, 0.5 + (typeof own === 'number' ? own : 0))), ...(typeof made.params['Puddle shape'] === 'number' ? { seed: made.params['Puddle shape'] as number } : {}), ...water };
    if (typeof made.params['Puddle roughness'] === 'number') rough = made.params['Puddle roughness'] as number;
    delete made.params['Puddle shape'];
    made.params.Puddles = -0.5;
  }
  if (water) wetPreset(made, preset, water);
  const puddles = water ? Math.min(1, Math.max(0, water.puddles ?? 0.5)) : 0;
  const key = JSON.stringify([made.params, made.pattern, puddles && [puddles, water!.puddleSize, water!.seed, rough]]);
  let id = b.materials.get(key);
  if (!id) {
    const node = addNode(b, preset.replace(/-/g, '_'), `preset:${preset}`, made.params);
    b.presets.push({ params: made.params, pattern: made.pattern });
    id = puddles ? puddleNodes(b, node.id, made, { puddles, puddleSize: water!.puddleSize, seed: water!.seed, rough }) : node.id;
    b.materials.set(key, id);
  }
  return id;
}

/**
 * Standing water on a preset, out of nodes to be seen on the graph: a soft Texture Noise through Levels is the mask of a Mix Material
 * between the ground and water. Its sizes are written when the scene's scale is known (scene-stage.ts, sizePuddles).
 */
function puddleNodes(b: Build, ground: string, made: PresetLook, wet: { puddles: number; puddleSize?: number; seed?: number; rough: number }): string {
  const seed = Math.round(wet.seed ?? 3);
  const places = addNode(b, `${ground}_places`, 'texture-noise', { kind: 'soft', scale: 6, detail: 2, seed, size: '1024', colorA: [1, 1, 1, 1], colorB: [0, 0, 0, 1] });
  const mask = addNode(b, `${ground}_shore`, 'levels', { inBlack: 0.6, inWhite: 0.66 });
  const water = addNode(b, `${ground}_water`, 'material', { model: 'pbr', baseColor: '#16181c', roughness: r4(Math.min(0.2, Math.max(0.03, wet.rough))), mapScale: 0.2 });
  // between laid stones the water runs into the joints first; on a ground of small grain that would only speckle
  const joints = !!findPreset('material', made.pattern.preset)?.nodes.some((n) => n.type === 'texture-tiles');
  const mixed = addNode(b, `wet_${ground}`, 'mix-material', { heightBlend: 0, mirrors: true, ...(joints ? { fill: 1 } : {}) });
  // the mask on the water's colour too (white in the puddles) gives the water a tile of its own, wider than the ground's
  b.wires.push(`${places.id}.image -> ${mask.id}.image`, `${mask.id}.image -> ${water.id}.colorMap`, `${ground}.material -> ${mixed.id}.a`, `${water.id}.material -> ${mixed.id}.b`, `${mask.id}.image -> ${mixed.id}.mask`);
  b.puddles.push({ pattern: made.pattern, ground: made.params, places: places.params!, mask: mask.params!, water: water.params!, puddles: wet.puddles, size: wet.puddleSize, joints });
  return mixed.id;
}

/** Wet on a preset: darker and glossier where it has the settings (the puddles are laid over it). */
function wetPreset(made: PresetLook, preset: string, wet: { amount?: number }): void {
  const amount = Math.min(1, Math.max(0, wet.amount ?? 0.8));
  const def = findPreset('material', preset)!;
  for (const s of def.show) {
    const usual = def.nodes.find((n) => n.id === s.node)?.params?.[s.param];
    const given = made.params[s.label] ?? usual;
    if (s.param === 'baseColor') made.params[s.label] = hexDark(typeof given === 'string' ? given : hexOfRgb(given as number[]), 1 - 0.45 * amount);
    else if (s.param === 'roughness' && typeof given === 'number') made.params[s.label] = r4(given + (Math.min(given, 0.3) - given) * amount);
  }
}

/** From this long a piece is "big": 6 m, or 10 units where no unit is given. */
const BIG_M = 6;
const BIG_UNITS = 10;

function longSide(mesh: EditMesh): number {
  const box = partsBox([meshPart(mesh)]);
  return box ? Math.max(...[0, 1, 2].map((i) => box.max[i] - box.min[i])) : 0;
}

/** The grain a look asks for (its own, else the style's), when it has no colour picture of its own. */
export function grainAsked(b: Build, look: Look | undefined): number {
  const own = look && typeof look === 'object' ? (look as Record<string, unknown>) : {};
  if (typeof own.colorMap === 'string') return 0;
  const grain = own.grain ?? styleOf(b.input)?.grain ?? 0;
  return typeof grain === 'number' && grain > 0 && grain <= 1 ? r4(grain) : 0;
}

/** The same look with no grain picture. */
export const ungrained = (look: Look | undefined): Look | undefined => (look && typeof look === 'object' ? { ...(look as object), grain: 0 } : { ...(look ? { base: look } : { base: 'matte' }), grain: 0 }) as Look;

/** A 256 x 256 speckle, one picture per strength, shared by every look that asks for it. */
function grainPicture(b: Build, grain: number): string {
  const key = `grain ${grain}`;
  let id = b.materials.get(key);
  if (!id) {
    const dark = r4(1 - 0.7 * grain);
    const noise = addNode(b, 'grain_noise', 'noise', { scale: 1, octaves: 1, seed: 7, colorA: [dark, dark, dark, 1], colorB: [1, 1, 1, 1] }).id;
    id = addNode(b, 'grain_tile', 'resize', { mode: 'exact', width: 256, height: 256, filter: 'nearest' }).id;
    b.wires.push(`${noise}.image -> ${id}.image`);
    b.materials.set(key, id);
  }
  return id;
}

const hexDark = (color: unknown, by: number): unknown => (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? `#${[1, 3, 5].map((i) => Math.round(parseInt(color.slice(i, i + 2), 16) * by).toString(16).padStart(2, '0')).join('')}` : color);

/**
 * A wet ground, out of nodes to be seen on the graph: a Noise makes the low places; one Levels turns it into the Roughness map (puddles
 * are smooth as a mirror, the rest as wet stone is), another darkens the colour in the puddles. The ground's own look is darker and
 * glossier, and a matte look becomes plastic so it can shine. The 3D Scene's Reflections then mirrors in it.
 */
function wetMaterial(b: Build, got: { name: string; params: Record<string, unknown> }, maps: [string, string][], wet: { amount?: number; puddles?: number; puddleSize?: number; seed?: number }): string {
  const amount = Math.min(1, Math.max(0, wet.amount ?? 0.8));
  const puddles = Math.min(1, Math.max(0, wet.puddles ?? 0.5));
  const seed = Math.round(wet.seed ?? 3);
  const key = JSON.stringify([got.params, maps, amount, puddles, wet.puddleSize, seed]);
  const have = b.materials.get(key);
  if (have) return have;
  const dull = got.params.model === 'matte' || got.params.model === 'clay' || got.params.model === 'soft';
  const rough = typeof got.params.roughness === 'number' && !dull ? got.params.roughness : 0.8;
  const params = {
    ...got.params,
    model: dull ? 'plastic' : got.params.model,
    baseColor: hexDark(got.params.baseColor, 1 - 0.45 * amount),
    roughness: r4(rough + (0.3 - rough) * amount),
    mapScale: 0.22,
  };
  const id = addNode(b, `wet_${got.name.toLowerCase().replace(/ /g, '_')}`, 'material', params).id;
  b.materials.set(key, id);
  for (const [k, from] of maps) b.wires.push(`${from.includes('.') ? from : `${from}.image`} -> ${id}.${k}`);
  const noise = addNode(b, `${id}_places`, 'noise', { scale: 230, octaves: 3, seed });
  const places = noise.id;
  if (wet.puddleSize !== undefined) b.pools.push({ params: noise.params!, size: wet.puddleSize });
  // the noise lies around the middle grey: below the edge is water
  const edge = r4(0.27 + 0.24 * puddles);
  const map = (name: string, outBlack: number) => {
    const n = addNode(b, `${id}_${name}`, 'levels', { inBlack: edge, inWhite: r4(edge + 0.18), outBlack, outWhite: name === 'gloss' ? 0.5 : 1 }).id;
    b.wires.push(`${places}.image -> ${n}.image`);
    return n;
  };
  if (puddles > 0) {
    b.wires.push(`${map('gloss', 0.02)}.image -> ${id}.roughnessMap`);
    if (!maps.some(([k]) => k === 'colorMap')) b.wires.push(`${map('dark', r4(1 - 0.4 * amount))}.image -> ${id}.colorMap`);
  }
  return id;
}

export interface Content {
  out: string;
  parts: ModelPart[];
  estimated: boolean;
  shore: number | null;
  asked: number;
  placed: number;
  kids?: Map<string, Built>;
  /** A big piece with grain: it gets a group of its own that carries the Speckle. */
  speckle?: number;
}

interface Level {
  defs: Record<string, PartDef>;
  path: string;
  done: Map<string, Built>;
  contents: Map<string, Content>;
  /** The parts being built, outermost first, shared by all levels (to catch a part that uses itself). */
  busy: Map<PartDef, string>;
  /** Size from this level's frame to the top frame. */
  size: number;
  /** Size from this level's frame to the nearest path holder's parent frame (roll distance). */
  pathScale: number;
  ride: Ride | null;
}

/** Parts beside each other on their own level (a person's body parts): no lamps, `size` = how much they are resized. */
export async function buildLevel(b: Build, defs: Record<string, PartDef>, path: string, size: number): Promise<Built[]> {
  const level: Level = { defs, path, done: new Map(), contents: new Map(), busy: new Map(), size, pathScale: size, ride: null };
  const out: Built[] = [];
  for (const name of Object.keys(defs)) {
    const built = await placed(b, level, name);
    if (built && !built.hidden) out.push(built);
  }
  return out;
}

export async function buildParts(b: Build, defs: Record<string, PartDef>): Promise<Built[]> {
  const top: Level = { defs, path: 'parts', done: new Map(), contents: new Map(), busy: new Map(), size: 1, pathScale: 1, ride: null };
  const out: Built[] = [];
  for (const name of Object.keys(defs)) {
    const built = await placed(b, top, name);
    if (built) out.push(built);
  }
  // lamps of their own stand by the parts
  for (const [name, l] of Object.entries(b.lights)) {
    if (l.in || !l.center) continue;
    const c = await centreOf(b, l.center, `lights.${name}.center`, async (first) => (first in defs ? placed(b, top, first) : null), Object.keys(defs));
    if (c) b.lights[name] = { ...l, at: offset(c, l.at) };
  }
  return out;
}

const offset = (c: V3, by: number[] | undefined): V3 => c.map((v, i) => r4(v + (by?.[i] ?? 0))) as V3;

/** The middle of the part a dotted name points at, in the frame the first word is looked up in. */
async function centreOf(b: Build, ref: string, at: string, first: (name: string) => Promise<Built | null | undefined>, known: string[]): Promise<V3 | null> {
  const [head, ...rest] = String(ref).split('.');
  let found = await first(head);
  const chain: Built[] = [];
  for (const word of rest) {
    if (!found) break;
    chain.push(found);
    found = found.kids?.get(word) ?? null;
  }
  if (!found) {
    b.errors.push(`${at}: there is no part "${ref}" here.${didYouMean(head, known)}`);
    return null;
  }
  return chain.reduceRight((p, g) => applyPoint(g.matrix, p) as V3, found.centre);
}

const midOf = (parts: readonly ModelPart[]): V3 => {
  const box = partsBox(parts);
  return box ? (box.min.map((v, i) => (v + box.max[i]) / 2) as V3) : [0, 0, 0];
};

/** The Group 3D spin settings of a request's spin. Whole turns go per clip; part turns (a clock's second hand) per second. */
function spinOf(given: PartDef['spin'], seconds: number): { spin: V3; extra: Partial<GroupParams> & Record<string, unknown> } {
  if (!given || Array.isArray(given)) return { spin: (given ?? [0, 0, 0]) as V3, extra: {} };
  const axis = given.axis ?? 'y';
  const whole = Number.isInteger(given.turns);
  const value = whole ? given.turns : r4(given.turns / Math.max(1e-3, seconds));
  const key = `spin${axis.toUpperCase()}`;
  return {
    spin: (['x', 'y', 'z'] as const).map((a) => (a === axis ? value : 0)) as V3,
    extra: { ...(whole ? {} : { [`${key}Rate`]: 'second' }), ...(given.steps ? { spinSteps: given.steps } : {}), ...(given.overshoot ? { spinOvershoot: given.overshoot } : {}) },
  };
}

const turnOf = (t: PartDef['turn']): V3 => (typeof t === 'number' ? [0, t, 0] : vec(t) ? (t as V3) : [0, 0, 0]);

async function placed(b: Build, level: Level, name: string): Promise<Built | null> {
  const have = level.done.get(name);
  if (have) return have;
  const def = level.defs[name];
  const at = `${level.path}.${name}`;
  return inChain(b, level, name, def, at, () => place(b, level, name, def, at));
}

/** Runs `make` with the part on the chain; a part that is already on it closes a circle. */
async function inChain<T>(b: Build, level: Level, name: string, def: PartDef, at: string, make: () => Promise<T>): Promise<T | null> {
  if (level.busy.has(def)) {
    const names = [...level.busy.values()].slice([...level.busy.keys()].indexOf(def));
    // said once, however many ways lead into it
    const said = [...names].sort().join();
    if (!b.circles.has(said)) b.errors.push(`${at}: parts point at each other in a circle (use / on): ${[...names, name].join(' -> ')}`);
    b.circles.add(said);
    return null;
  }
  level.busy.set(def, name);
  try {
    return await make();
  } finally {
    // also when it failed: a part that could not be built is not a circle for the next one that names it
    level.busy.delete(def);
  }
}

async function place(b: Build, level: Level, name: string, def: PartDef, at: string): Promise<Built | null> {
  // a spirit is no model: the stage lays it over the picture
  if (def.spirit) {
    b.spirits.push({ name, def: def.spirit });
    return null;
  }
  let surface: Built | null = null;
  if (def.on) surface = await placed(b, level, def.on);
  if (def.person) {
    const person = await personPart(b, name, def, at, surface);
    if (person) level.done.set(name, person);
    return person;
  }

  let [ax, ay, az] = (def.at ?? [0, 0, 0]) as V3;
  const centred = def.center === undefined ? null : await centreOf(b, def.center, `${at}.center`, async (first) => (first !== name && first in level.defs ? placed(b, level, first) : null), Object.keys(level.defs).filter((n) => n !== name));
  if (def.center !== undefined && !centred) return null;
  const turn = turnOf(def.turn);
  const size = def.size && def.node === undefined ? def.size : 1;
  const arrayed = !!def.copies || !!def.on;

  // a path: its points are in the parent's frame
  let ride = level.ride;
  let ownRide: Ride | null = null;
  if (def.path) ownRide = ride = makeRide(b, name, def.path, def.path.wheelbase ? wheelsOf(b, def) : null);
  const inner: Level = { ...level, size: level.size * size, pathScale: ownRide ? size : level.pathScale * size, ride };

  let c = await content(b, inner, name, def, at);
  if (!c) return null;
  const hidden = def.hide === true;
  // the path is the ground, so the wheels' lowest point has to be at the thing's height 0
  if (ownRide?.params.wheelRadius) {
    const r = ownRide.params.wheelRadius;
    const boxes = [...(c.kids ?? [])].filter(([k]) => def.parts?.[k]?.roll).map(([, kid]) => partsBox(kid.parts)).filter((x): x is NonNullable<typeof x> => !!x);
    const low = boxes.length ? Math.min(...boxes.map((x) => x.min[1])) * size : 0;
    if (Math.abs(low) > r * 0.1) b.warnings.push(`${at}: the wheels' lowest point is at y ${r4(low / size)} in it, not 0: with "wheelbase" the path is the ground, so build it with the wheels standing on y 0`);
  }
  const lampsIn = Object.entries(b.lights).filter(([, l]) => l.in === name);
  for (const [lamp, l] of lampsIn) {
    if (!l.center) continue;
    // a part inside this one, or this one itself
    const ref = l.center === name ? '' : l.center.startsWith(`${name}.`) ? l.center.slice(name.length + 1) : l.center;
    const mine = ref ? await centreOf(b, ref, `lights.${lamp}.center`, async (first) => c!.kids?.get(first), [...(c.kids?.keys() ?? [])]) : midOf(c.parts);
    if (mine) b.lights[lamp] = { ...l, at: offset(mine, l.at) };
  }
  if (lampsIn.length) {
    const inputs = [c.out];
    for (const [lamp] of lampsIn) {
      const node = addNode(b, lamp, 'light-3d');
      const group = addNode(b, `${lamp}_unit`, 'group-3d');
      b.wires.push(`${node.id}.model -> ${group.id}.models`);
      b.lamps.push({ name: lamp, size: inner.size, group, node });
      inputs.push(group.id);
    }
    const g = addNode(b, `${name}_lit`, 'group-3d');
    for (const i of inputs) b.wires.push(`${i}.model -> ${g.id}.models`);
    c = { ...c, out: g.id };
  }

  let out = c.out;
  let parts = c.parts;
  const own = midOf(c.parts);
  if (centred) {
    if (arrayed) b.errors.push(`${at}.center: cannot be used with copies or on`);
    // its own middle, turned and sized, lands on the other's middle
    const turned = applyPoint(groupMatrix({ ...GROUP_BASE, rotX: turn[0], rotY: turn[1], rotZ: turn[2], objectScale: size }, [0, 0, 0], PHASE0, null), own);
    [ax, ay, az] = offset(centred.map((v, i) => v - turned[i]) as V3, def.at);
  }
  let asked = c.asked;
  let placedCount = c.placed;
  let array: SpecNode | undefined;

  // wheels and the like roll about their own middle, before they are copied or placed
  if (def.roll) {
    if (!ride) b.warnings.push(`${at}.roll: nothing around it has a path, so it does not roll`);
    else {
      const g = addNode(b, `${name}_roll`, 'group-3d', { pivot: 'middle', rollRadius: r4(def.roll * inner.pathScale), ...(def.rollAxis ? { rollAxis: def.rollAxis } : {}) });
      b.wires.push(`${out}.model -> ${g.id}.models`, `${ride.id}.distance -> ${g.id}.distance`);
      out = g.id;
    }
  }

  if (arrayed) {
    if (turn[0] || turn[2]) {
      const g = addNode(b, `${name}_tip`, 'group-3d', { rotX: turn[0], rotZ: turn[2] });
      b.wires.push(`${out}.model -> ${g.id}.models`);
      out = g.id;
      parts = groupMoved(parts, { rotX: turn[0], rotZ: turn[2] });
    }
    const shapes = shapesOfUse(level, def, parts);
    if (!hidden) {
      const a = arrayNode(b, name, def, at, shapes, surface, { at: [ax, ay, az], turn: turn[1], size });
      if (a) {
        if (shapes.length > 1) for (const s of shapes) b.wires.push(`${s.out}.model -> ${a.node.id}.model`);
        else b.wires.push(`${out}.model -> ${a.node.id}.model`);
        if (surface) b.wires.push(`${surface.out}.model -> ${a.node.id}.surface`);
        const colors = typeof def.copies?.vary === 'object' ? def.copies.vary.colors : undefined;
        if (colors) nameParts(b, a.node.id, Object.keys(colors), `${at}.copies.vary.colors`);
        out = a.node.id;
        array = a.node;
        parts = a.parts;
        asked = a.asked;
        placedCount = a.placed;
      }
    }
  }

  // parts on springs ride the body's motion, the rest of the group the wheels'
  const sprung = new Map<number, Built[]>();
  for (const [k, kid] of c.kids ?? []) {
    const s = def.parts?.[k]?.springs;
    if (!s || kid.hidden) continue;
    if (!ownRide || arrayed || hidden) {
      b.warnings.push(`${at}.parts.${k}.springs: works on a part directly inside a group that has a path`);
      continue;
    }
    sprung.set(s, [...(sprung.get(s) ?? []), kid]);
    b.wires = b.wires.filter((w) => !(w.startsWith(`${kid.out}.model -> `) && w.endsWith(`-> ${name}.models`)));
  }

  const { spin, extra: spinMore } = spinOf(def.spin, b.input.seconds ?? 4);
  const move: V3 = arrayed ? [0, 0, 0] : [ax, ay, az];
  const rot: V3 = arrayed ? [0, 0, 0] : turn;
  const grow = arrayed ? 1 : size;
  let sweep = parts;
  const needs = !hidden && (move.some((v) => v) || rot.some((v) => v) || grow !== 1 || spin.some((v) => v) || !!ownRide);
  let matrix = [...IDENTITY];
  if (needs) {
    const p: Partial<GroupParams> = { moveX: r4(move[0]), moveY: r4(move[1]), moveZ: r4(move[2]), rotX: rot[0], rotY: rot[1], rotZ: rot[2], objectScale: r4(grow), spinX: spin[0], spinY: spin[1], spinZ: spin[2], ...spinMore };
    const placing = Object.fromEntries(Object.entries(p).filter(([k, v]) => v !== (GROUP_BASE as unknown as Record<string, unknown>)[k]));
    const g = addNode(b, `${name}_place`, 'group-3d', placing);
    b.wires.push(`${out}.model -> ${g.id}.models`);
    out = g.id;
    const local = parts;
    if (ownRide) {
      b.wires.push(`${ownRide.id}.motion -> ${g.id}.motion`);
      if (sprung.size) {
        const all = addNode(b, `${name}_sprung`, 'group-3d');
        b.wires.push(`${g.id}.model -> ${all.id}.models`);
        for (const [springs, kids] of sprung) {
          const body = addNode(b, `${name}_body`, 'group-3d');
          for (const k of kids) b.wires.push(`${k.out}.model -> ${body.id}.models`);
          const soft = addNode(b, `${name}_springs`, 'follow-path', { ...rideNodeParams(ownRide.params), suspension: springs });
          b.followers.set(soft.id, { value: ownRide.value, params: { ...ownRide.params, suspension: springs } });
          const onIt = addNode(b, `${name}_body_place`, 'group-3d', placing);
          b.wires.push(`${ownRide.pathId}.path -> ${soft.id}.path`, `${soft.id}.body -> ${onIt.id}.motion`, `${body.id}.model -> ${onIt.id}.models`, `${onIt.id}.model -> ${all.id}.models`);
        }
        out = all.id;
      }
      const at0 = ridePose(ownRide, 0);
      parts = groupMoved(local, p, at0);
      matrix = groupMatrix({ ...GROUP_BASE, ...p }, [0, 0, 0], PHASE0, at0);
      sweep = Array.from({ length: 9 }, (_, i) => groupMoved(local, p, ridePose(ownRide!, i / 8))).flat();
    } else {
      sweep = parts = groupMoved(local, p);
      matrix = groupMatrix({ ...GROUP_BASE, ...p }, [0, 0, 0], PHASE0, null);
    }
  }

  const ivy = hidden ? null : ivyDef(def.ivy);
  if (ivy) {
    out = ivyOn(b, name, ivy, out, level.size, at);
    array = undefined;
  }

  const built: Built = { name, out, parts, sweep, asked, placed: placedCount, hidden, floats: def.floats === true, estimated: c.estimated, shore: c.shore, raised: def.on ? ay : 0, on: def.on, matrix, centre: arrayed ? midOf(parts) : (applyPoint(matrix, own) as V3), kids: c.kids, ...(array && array.id === out ? { array } : {}) };
  level.done.set(name, built);
  b.outs.set(built.out, { name, turns: !!def.roll || spin.some((v) => v) });
  return built;
}

/**
 * A Climbing Plant on a placed part, in the same scene: its sizes are in scene units, so the part is brought there for it and the
 * plant back (the way a lamp is), and the two come out as one.
 */
function ivyOn(b: Build, name: string, def: IvyDef, out: string, size: number, at: string): string {
  const to = addNode(b, `${name}_ivy_size`, 'group-3d');
  b.wires.push(`${out}.model -> ${to.id}.models`);
  const add = (id: string, type: string, params?: Record<string, unknown>) => addNode(b, id, type, params);
  const plant = ivyNodes(b, add, name, def, to.id, `${at}.ivy`);
  const back = addNode(b, `${name}_ivy_unit`, 'group-3d');
  b.wires.push(`${plant}.model -> ${back.id}.models`);
  const both = addNode(b, `${name}_with_ivy`, 'group-3d');
  b.wires.push(`${out}.model -> ${both.id}.models`, `${back.id}.model -> ${both.id}.models`);
  b.ivies.push({ to, back, size });
  return both.id;
}

/** The clock of the scene at this point of the clip (0..1). */
export const clockAt = (phase: number, seconds: number) => ({ phase, seconds: phase * seconds, loopSeconds: seconds, loop: false, loopFrames: Math.round(seconds * 24) });

/** Where a ride is at this point of the clip (0..1), the way Follow Path works it out. */
export function ridePose(ride: Ride, phase: number): MotionValue {
  const pose = ridePoseAt(ride.value, ride.params, clockAt(Math.min(0.9999, phase), ride.seconds));
  return { kind: 'motion', pos: pose.pos, rot: pose.rot };
}

export const pathText = (points: number[][]): string => points.map((p) => p.map(r4).join(', ')).join('\n');

/** How long the extra moves take to come back to zero after the last pose. */
const SETTLE = 0.3;

/** The extra moves as Follow Path's text. Unless `hold`, they end at zero (a whole turn is zero) shortly after the last pose. */
export function posesText(d: PathDef, seconds: number): string {
  const keys = (d.poses ?? []).map(([when, e]) => ({ when: String(when), at: typeof when === 'number' ? when * seconds : parseFloat(when), e: { pitch: e.pitch ?? 0, roll: e.roll ?? 0, yaw: e.yaw ?? 0, lift: e.lift ?? 0 } }));
  const last = [...keys].sort((a, c) => a.at - c.at).pop();
  if (last && !d.hold && last.at < seconds - 0.05) {
    const whole = (a: number) => Math.round(a / 360) * 360;
    const home = { pitch: whole(last.e.pitch), roll: whole(last.e.roll), yaw: whole(last.e.yaw), lift: 0 };
    if (home.pitch !== last.e.pitch || home.roll !== last.e.roll || home.yaw !== last.e.yaw || last.e.lift) keys.push({ when: `${r4(Math.min(seconds, last.at + SETTLE))}s`, at: 0, e: home });
  }
  return keys.map(({ when, e }) => `${when} ${e.pitch} ${e.roll} ${e.yaw} ${e.lift}`).join('\n');
}

/** The Follow Path settings of a path of the request (in the path's own unit). */
export function rideParams(d: PathDef, unit: string | undefined, seconds = 4): RideParams {
  const mode = d.mode ?? 'once';
  const ease = d.ease ?? 'linear';
  const perMetre = unit ? UNITS[unit] : 1;
  return {
    ...RIDE_DEFAULTS,
    mode,
    ease,
    laps: d.laps ?? 1,
    friction: d.friction ?? (ease === 'gravity' && mode === 'once' ? 0.35 : 0),
    wheelbase: d.wheelbase ?? 0,
    up: d.up === 'path' ? 'path' : 'world',
    ...(d.speed !== undefined ? { timing: 'real', speed: d.speed === 'real' ? 1 : d.speed } : {}),
    perMetre: r4(perMetre),
    push: d.push ?? 0,
    wait: d.start ?? 0,
    stopAt: d.end ?? 0,
    poses: posesText(d, seconds),
  };
}

/** Only what differs from a new Follow Path (ease and mode are always written). */
export const rideNodeParams = (p: RideParams): Record<string, unknown> => ({
  mode: p.mode,
  ease: p.ease,
  laps: p.laps,
  ...Object.fromEntries(Object.entries(p).filter(([k, v]) => !['mode', 'ease', 'laps', 'start', 'arrive', 'face', 'bank', 'suspension'].includes(k) && v !== RIDE_DEFAULTS[k as keyof RideParams])),
});

/** The wheels of a thing on a path (its parts that roll about x): their radius in the path's unit, and the parts they are on. */
function wheelsOf(b: Build, def: PartDef): { radius: number; parts: { name: string; def: PartDef }[] } | null {
  const found: { name: string; def: PartDef; radius: number }[] = [];
  const look = (d: PartDef, name: string, k: number) => {
    const size = d.size && d.node === undefined ? d.size : 1;
    if (d.roll && (d.rollAxis ?? 'x') === 'x' && !d.hide) found.push({ name, def: d, radius: d.roll * size * k });
    for (const [n, kid] of Object.entries(d.parts ?? {})) look(kid, `${name}.${n}`, k * size);
  };
  look(def, '', 1);
  return found.length ? { radius: r4(Math.max(...found.map((f) => f.radius))), parts: found } : null;
}

/** The tightest bend of a path that curves up under something riding it (a ramp's foot): its radius, or Infinity. */
export function tightestBend(value: PathValue, up: 'world' | 'path', step: number): number {
  if (!(value.length > 0) || !(step > 0)) return Infinity;
  let best = Infinity;
  const h = step / value.length;
  for (let i = 0; i <= 200; i++) {
    const t = i / 200;
    if (!value.closed && (t < h || t > 1 - h)) continue;
    const a = pathTangentAt(value, value.closed ? fract(t - h) : t - h);
    const c = pathTangentAt(value, value.closed ? fract(t + h) : t + h);
    const turn = c.map((v, k) => v - a[k]);
    const angle = Math.hypot(...turn);
    const tan = pathTangentAt(value, t);
    const n = up === 'path' ? upOnPath(value, t) : ([-tan[0] * tan[1], 1 - tan[1] * tan[1], -tan[2] * tan[1]] as Vec3);
    // only bends toward the side the wheels are on
    if (turn[0] * n[0] + turn[1] * n[1] + turn[2] * n[2] > angle * 0.5 * Math.hypot(...n) && angle > 1e-4) best = Math.min(best, (2 * step) / angle);
  }
  return best;
}

function makeRide(b: Build, name: string, d: PathDef, wheels: ReturnType<typeof wheelsOf>): Ride {
  const path = addNode(b, `${name}_path`, 'path-3d', { shape: 'points', points: pathText(d.points), smooth: d.smooth ?? 1, closed: d.closed === true });
  const params = { ...rideParams(d, b.input.unit, b.input.seconds ?? 4), ...(wheels ? { wheelRadius: wheels.radius } : {}) };
  const ride = addNode(b, `${name}_ride`, 'follow-path', rideNodeParams(params));
  b.wires.push(`${path.id}.path -> ${ride.id}.path`);
  const value = pointsPath(d.points as Vec3[], d.closed === true, d.smooth ?? 1);
  if (wheels) {
    const bend = tightestBend(value, params.up as 'world' | 'path', Math.min(value.length / 8, Math.max(wheels.radius * 0.25, value.length / 200)));
    if (bend < wheels.radius * 0.95) b.warnings.push(`${name}.path: it bends up more tightly (radius ${r4(bend)}) than the wheels (radius ${wheels.radius}): they will cut it there`);
  }
  const r: Ride = { id: ride.id, pathId: path.id, path: d, value, params, seconds: b.input.seconds ?? 4, frame: [...IDENTITY] };
  b.rides.set(name, r);
  b.followers.set(ride.id, r);
  return r;
}

/** Color choices go by part name: the 3D Modelers of the named parts get that name, so Model Array can tell them apart. */
function nameParts(b: Build, array: string, keys: string[], at: string): void {
  const under = modelersInto(b, array);
  const known = [...new Set(under.flatMap((id) => [...(b.names.get(id) ?? [])]))];
  const found = keys.map((key) => ({ key, ids: under.filter((id) => [...(b.names.get(id) ?? [])].some((n) => n.toLowerCase() === key.toLowerCase())) }));
  const wrong = found.filter((f) => !f.ids.length && f.key !== '*' && !hexRgb(f.key)).map((f) => f.key);
  if (wrong.length) b.errors.push(`${at}: no part is called ${wrong.join(', ')}. Parts of these copies: ${known.join(', ')} ("*" means every part).`);
  // the closest name wins: "walls" over the whole house
  for (const f of found.sort((x, y) => y.ids.length - x.ids.length)) {
    for (const node of b.nodes) if (f.ids.includes(node.id)) node.params = { ...node.params, partName: f.key };
  }
}

/** The shapes copies choose from: each part named by `use` (several), else the part's own content. */
function shapesOfUse(level: Level, def: PartDef, parts: ModelPart[]): { out: string; parts: ModelPart[] }[] {
  const names = [def.use ?? []].flat();
  if (names.length < 2 || def.look !== undefined || def.wear !== undefined) return [{ out: '', parts }];
  return names.map((n) => level.contents.get(n)!).filter(Boolean);
}

/** The 3D Modelers whose shapes reach a node's 3D Model output. */
export function modelersInto(b: Build, out: string, seen = new Set<string>()): string[] {
  if (seen.has(out)) return [];
  seen.add(out);
  if (b.nodes.find((n) => n.id === out)?.type === 'modeler-3d') return [out];
  return b.wires.flatMap((w) => {
    const [from, to] = w.split('->').map((s) => s.trim().split('.'));
    return to[0] === out && (to[1] === 'model' || to[1] === 'models') ? modelersInto(b, from[0], seen) : [];
  });
}

/** The content of a part before it is placed: a shape, land, a model node, a group, or another part's content. */
async function content(b: Build, level: Level, name: string, def: PartDef, at: string): Promise<Content | null> {
  const made = await contentOf(b, level, name, def, at);
  if (made) level.contents.set(name, made);
  if (made) for (const id of modelersInto(b, made.out)) b.names.set(id, (b.names.get(id) ?? new Set()).add(name));
  // a shape, land or model node: its own parts (groups and arrays are walked)
  const node = made && b.nodes.find((n) => n.id === made.out);
  if (node && node.type !== 'group-3d' && node.type !== 'model-array') b.local.set(node.id, made!.parts);
  if (made?.speckle) {
    const g = addNode(b, `${name}_grain`, 'group-3d', { speckle: made.speckle });
    b.speckled.push((g.params ??= {}));
    b.wires.push(`${made.out}.model -> ${g.id}.models`);
    made.out = g.id;
    delete made.speckle;
  }
  return made;
}

async function contentOf(b: Build, level: Level, name: string, def: PartDef, at: string): Promise<Content | null> {
  const one = { estimated: false, shore: null, asked: 1, placed: 1 };
  if (def.recipe !== undefined) {
    let mesh: EditMesh;
    try {
      mesh = (await buildRecipe(String(def.recipe))).mesh;
    } catch (e) {
      const said = e instanceof Error ? e.message : String(e);
      // too long for one recipe (20,000 characters, 200 lines): what to do instead
      const hint = /longer than|more than \d+ lines/.test(said) ? ` Part "${name}" holds too much for one recipe: write the repeated piece once as its own part and repeat it with "copies" or "use", or split it into "parts".` : '';
      b.errors.push(`${at}.recipe: ${said}.${hint}`);
      return null;
    }
    if (!mesh.f.length) {
      b.errors.push(`${at}.recipe: makes no faces`);
      return null;
    }
    const shading = def.shading ?? (/(^|[\n|;(]\s*)ground\b/.test(def.recipe) ? 'flat' : 'angle');
    const node = addNode(b, name, 'modeler-3d', { startShape: 'recipe', recipe: def.recipe, shading, objectScale: 1, rotX: 0, rotY: 0, rotZ: 0 });
    node.label = humanize(name);
    // a big single piece (ground, a road, a long wall) wears its grain as a Speckle: a picture there shows waves far off and
    // runs into streaks near the camera with Retro 3D's texture warp
    const big = !def.copies && !def.on && !def.hide && def.wet === undefined && longSide(mesh) >= (b.input.unit ? BIG_M * UNITS[b.input.unit] : BIG_UNITS);
    const grain = big ? grainAsked(b, def.look) : 0;
    let mat = material(b, grain ? ungrained(def.look) : def.look, at, undefined, def.wet);
    if (mat && def.wear !== undefined) {
      const add = (id: string, type: string, params?: Record<string, unknown>) => addNode(b, id, type, params);
      mat = wearChain(b, add, mat, def.wear, def.look, (look) => material(b, look, `${at}.wear`), `${at}.wear`);
    }
    if (mat) b.wires.push(`${mat}.material -> ${node.id}.material`);
    b.recipes.push({ node, size: level.size, copies: !!def.copies || !!def.on, edges: def.edges });
    return { ...one, out: node.id, parts: [meshPart(mesh)], ...(grain ? { speckle: grain } : {}) };
  }
  if (def.use !== undefined) return useContent(b, level, name, def, at);
  if (def.parts) {
    // a group's wear goes to its parts that have none of their own
    const defs = def.wear === undefined ? def.parts : Object.fromEntries(Object.entries(def.parts).map(([n, p]) => [n, p.wear === undefined && !p.person && !p.node && !p.terrain ? { ...p, wear: def.wear } : p]));
    const inner: Level = { ...level, defs, path: `${at}.parts`, done: new Map(), contents: new Map() };
    const kids: Built[] = [];
    for (const n of Object.keys(defs)) {
      const k = await placed(b, inner, n);
      if (k && !k.hidden) kids.push(k);
    }
    if (!kids.length) {
      b.errors.push(`${at}.parts: nothing to show in this group`);
      return null;
    }
    const node = addNode(b, name, 'group-3d');
    node.label = humanize(name);
    for (const k of kids) b.wires.push(`${k.out}.model -> ${node.id}.models`);
    return { ...one, out: node.id, parts: kids.flatMap((k) => k.parts), estimated: kids.some((k) => k.estimated), kids: inner.done };
  }
  if (def.terrain) return landContent(b, name, def, at);
  return nodeContent(b, name, def, at);
}

async function useContent(b: Build, level: Level, name: string, def: PartDef, at: string): Promise<Content | null> {
  const names = [def.use!].flat();
  const found: Content[] = [];
  for (const n of names) {
    const own = n in level.defs && level.defs[n] !== def;
    const defs = own ? level.defs : b.input.parts;
    const source = defs[n];
    if (def.look !== undefined || def.wear !== undefined) {
      // another look or wear: the shape is made again with it
      const c = await inChain(b, level, n, source, `${at}.use`, () => content(b, level, `${name}_${n}`, { ...source, ...(def.look !== undefined ? { look: def.look } : {}), ...(def.wear !== undefined ? { wear: def.wear } : {}) }, at));
      if (c) {
        for (const id of modelersInto(b, c.out)) b.names.get(id)?.add(n);
        found.push(c);
      }
      continue;
    }
    let c = own ? level.contents.get(n) : undefined;
    if (!c) {
      c = (await inChain(b, level, n, source, `${at}.use`, () => content(b, level, n, source, `parts.${n}`))) ?? undefined;
      if (!c) return null;
    }
    level.contents.set(n, c);
    found.push(c);
  }
  if (!found.length) return null;
  if (def.copies || def.on) for (const r of b.recipes) if (found.some((c) => c.out === r.node.id) && names.some((n) => b.input.parts[n]?.hide || level.defs[n]?.hide)) r.copies = true;
  if (found.length === 1) return { ...found[0], asked: 1, placed: 1 };
  // several shapes with copies: the array picks among them; without copies they are one group
  if (def.copies || def.on) return { ...found[0], out: found[0].out };
  const g = addNode(b, name, 'group-3d');
  for (const c of found) b.wires.push(`${c.out}.model -> ${g.id}.models`);
  return { ...found[0], out: g.id, parts: found.flatMap((c) => c.parts) };
}

