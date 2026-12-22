/**
 * make_scene's parts as nodes: a 3D Modeler per shape (in the caller's unit), the terrain nodes for land, any model node, Group 3D for
 * groups and placing, Model Array for copies, 3D Path + Follow Path for moving things. Next to the nodes it keeps the same parts on the
 * CPU (the engine's own matrices and Model Array's own placing), so sizes, framing and warnings are exact without a GPU. Land and model
 * nodes cannot be made on the CPU: `measure` evaluates them, and without graphics their size is taken as asked and said so.
 */
import { defaultParams } from '../engine/engine';
import { toParsedModel, type EditMesh } from '../engine/lib/mesh-edit';
import { RIDE_DEFAULTS, ridePoseAt, type RideParams } from '../engine/lib/ride';
import { pointsPath } from '../engine/lib/path-shapes';
import { applyPoint, movePart, partsBox } from '../engine/lib/place-parts';
import { buildRecipe } from '../engine/lib/recipe';
import { spinPhase } from '../engine/lib/gen-common';
import { groupMatrix, type GroupParams } from '../engine/nodes/mesh3d/group-3d.node';
import type { ModelPart, MotionValue, PathValue, Vec3 } from '../engine/types';
import { arrayNode } from './scene-copies';
import { landContent, nodeContent } from './scene-nature';
import { lookParams, type Look } from './looks';
import { didYouMean, UNITS, vec, type LampDef, type PartDef, type PathDef, type SceneInput, type V3 } from './scene-request';
import type { SpecNode, ToolCtx } from './tools';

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
  nodes: SpecNode[];
  wires: string[];
  ids: Set<string>;
  errors: string[];
  warnings: string[];
  measure: Measure;
  lamps: LampSlot[];
  /** The request's lamps with `center` worked out. */
  lights: Record<string, LampDef>;
  /** Circles of parts already told about. */
  circles: Set<string>;
  rides: Map<string, Ride>;
  /** For the overlap check: every Follow Path by node id, each shape node's own parts, each Model Array's places, each part's out node. */
  followers: Map<string, { value: PathValue; params: RideParams }>;
  local: Map<string, ModelPart[]>;
  copies: Map<string, { shape: number; matrix: number[] }[]>;
  outs: Map<string, { name: string; turns: boolean }>;
  materials: Map<string, string>;
  /** Every recipe shape node: how much its part is resized, and whether many of it are drawn (for `roundEnough`). */
  recipes: { node: SpecNode; size: number; copies: boolean; edges?: number | false }[];
}

export function newBuild(ctx: ToolCtx, input: SceneInput, measure: Measure, reserved: string[]): Build {
  return { ctx, input, nodes: [], wires: [], ids: new Set(reserved), errors: [], warnings: [], measure, lamps: [], lights: { ...(input.lights ?? {}) }, circles: new Set(), rides: new Map(), followers: new Map(), local: new Map(), copies: new Map(), outs: new Map(), materials: new Map(), recipes: [] };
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

export const GROUP_BASE: GroupParams = { moveX: 0, moveY: 0, moveZ: 0, rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0, objectScale: 1, pivot: 'origin', atX: 0, atY: 0, atZ: 0, rollRadius: 0, rollAxis: 'x', distance: 0 };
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

/** The Material node of a look (shared between parts with the same settings), with picture maps wired from extra nodes. */
export function material(b: Build, look: Look | undefined, at: string, base?: Look): string | null {
  let wanted: Look | undefined = look ?? base;
  const maps: [string, string][] = [];
  if (wanted && typeof wanted === 'object') {
    const rest = { ...wanted } as Record<string, unknown>;
    for (const k of MAP_KEYS) {
      if (typeof rest[k] === 'string') maps.push([k, rest[k] as string]);
      delete rest[k];
    }
    if (rest.material && typeof rest.material === 'object') Object.assign(rest, rest.material as object);
    delete rest.material;
    wanted = rest;
  }
  const got = lookParams(wanted);
  if ('error' in got) {
    b.errors.push(`${at}.look: ${got.error}`);
    return null;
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

export interface Content {
  out: string;
  parts: ModelPart[];
  estimated: boolean;
  shore: number | null;
  asked: number;
  placed: number;
  kids?: Map<string, Built>;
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
  let surface: Built | null = null;
  if (def.on) surface = await placed(b, level, def.on);

  let [ax, ay, az] = (def.at ?? [0, 0, 0]) as V3;
  const centred = def.center === undefined ? null : await centreOf(b, def.center, `${at}.center`, async (first) => (first !== name && first in level.defs ? placed(b, level, first) : null), Object.keys(level.defs).filter((n) => n !== name));
  if (def.center !== undefined && !centred) return null;
  const turn = turnOf(def.turn);
  const size = def.size && def.node === undefined ? def.size : 1;
  const arrayed = !!def.copies || !!def.on;

  // a path: its points are in the parent's frame
  let ride = level.ride;
  let ownRide: Ride | null = null;
  if (def.path) ownRide = ride = makeRide(b, name, def.path);
  const inner: Level = { ...level, size: level.size * size, pathScale: ownRide ? size : level.pathScale * size, ride };

  let c = await content(b, inner, name, def, at);
  if (!c) return null;
  const hidden = def.hide === true;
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

  const spin = (def.spin ?? [0, 0, 0]) as V3;
  const move: V3 = arrayed ? [0, 0, 0] : [ax, ay, az];
  const rot: V3 = arrayed ? [0, 0, 0] : turn;
  const grow = arrayed ? 1 : size;
  let sweep = parts;
  const needs = !hidden && (move.some((v) => v) || rot.some((v) => v) || grow !== 1 || spin.some((v) => v) || !!ownRide);
  let matrix = [...IDENTITY];
  if (needs) {
    const p: Partial<GroupParams> = { moveX: r4(move[0]), moveY: r4(move[1]), moveZ: r4(move[2]), rotX: rot[0], rotY: rot[1], rotZ: rot[2], objectScale: r4(grow), spinX: spin[0], spinY: spin[1], spinZ: spin[2] };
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

  const built: Built = { name, out, parts, sweep, asked, placed: placedCount, hidden, floats: def.floats === true, estimated: c.estimated, shore: c.shore, raised: def.on ? ay : 0, on: def.on, matrix, centre: arrayed ? midOf(parts) : (applyPoint(matrix, own) as V3), kids: c.kids, ...(array && array.id === out ? { array } : {}) };
  level.done.set(name, built);
  b.outs.set(built.out, { name, turns: !!def.roll || spin.some((v) => v) });
  return built;
}

/** The clock of the scene at this point of the clip (0..1). */
export const clockAt = (phase: number, seconds: number) => ({ phase, seconds: phase * seconds, loopSeconds: seconds, loop: false, loopFrames: Math.round(seconds * 24) });

/** Where a ride is at this point of the clip (0..1), the way Follow Path works it out. */
export function ridePose(ride: Ride, phase: number): MotionValue {
  const pose = ridePoseAt(ride.value, ride.params, clockAt(Math.min(0.9999, phase), ride.seconds));
  return { kind: 'motion', pos: pose.pos, rot: pose.rot };
}

export const pathText = (points: number[][]): string => points.map((p) => p.map(r4).join(', ')).join('\n');

/** The Follow Path settings of a path of the request (in the path's own unit). */
export function rideParams(d: PathDef, unit: string | undefined): RideParams {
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
    poses: (d.poses ?? []).map(([when, e]) => `${when} ${e.pitch ?? 0} ${e.roll ?? 0} ${e.yaw ?? 0} ${e.lift ?? 0}`).join('\n'),
  };
}

/** Only what differs from a new Follow Path (ease and mode are always written). */
export const rideNodeParams = (p: RideParams): Record<string, unknown> => ({
  mode: p.mode,
  ease: p.ease,
  laps: p.laps,
  ...Object.fromEntries(Object.entries(p).filter(([k, v]) => !['mode', 'ease', 'laps', 'start', 'arrive', 'face', 'bank', 'suspension'].includes(k) && v !== RIDE_DEFAULTS[k as keyof RideParams])),
});

function makeRide(b: Build, name: string, d: PathDef): Ride {
  const path = addNode(b, `${name}_path`, 'path-3d', { shape: 'points', points: pathText(d.points), smooth: d.smooth ?? 1, closed: d.closed === true });
  const params = rideParams(d, b.input.unit);
  const ride = addNode(b, `${name}_ride`, 'follow-path', rideNodeParams(params));
  b.wires.push(`${path.id}.path -> ${ride.id}.path`);
  const value = pointsPath(d.points as Vec3[], d.closed === true, d.smooth ?? 1);
  const r: Ride = { id: ride.id, pathId: path.id, path: d, value, params, seconds: b.input.seconds ?? 4, frame: [...IDENTITY] };
  b.rides.set(name, r);
  b.followers.set(ride.id, r);
  return r;
}

/** The shapes copies choose from: each part named by `use` (several), else the part's own content. */
function shapesOfUse(level: Level, def: PartDef, parts: ModelPart[]): { out: string; parts: ModelPart[] }[] {
  const names = [def.use ?? []].flat();
  if (names.length < 2 || def.look !== undefined) return [{ out: '', parts }];
  return names.map((n) => level.contents.get(n)!).filter(Boolean);
}

/** The content of a part before it is placed: a shape, land, a model node, a group, or another part's content. */
async function content(b: Build, level: Level, name: string, def: PartDef, at: string): Promise<Content | null> {
  const made = await contentOf(b, level, name, def, at);
  if (made) level.contents.set(name, made);
  // a shape, land or model node: its own parts (groups and arrays are walked)
  const node = made && b.nodes.find((n) => n.id === made.out);
  if (node && node.type !== 'group-3d' && node.type !== 'model-array') b.local.set(node.id, made!.parts);
  return made;
}

async function contentOf(b: Build, level: Level, name: string, def: PartDef, at: string): Promise<Content | null> {
  const one = { estimated: false, shore: null, asked: 1, placed: 1 };
  if (def.recipe !== undefined) {
    let mesh: EditMesh;
    try {
      mesh = (await buildRecipe(String(def.recipe))).mesh;
    } catch (e) {
      b.errors.push(`${at}.recipe: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
    if (!mesh.f.length) {
      b.errors.push(`${at}.recipe: makes no faces`);
      return null;
    }
    const shading = def.shading ?? (/(^|[\n|;(]\s*)ground\b/.test(def.recipe) ? 'flat' : 'angle');
    const node = addNode(b, name, 'modeler-3d', { startShape: 'recipe', recipe: def.recipe, shading, objectScale: 1, rotX: 0, rotY: 0, rotZ: 0 });
    const mat = material(b, def.look, at);
    if (mat) b.wires.push(`${mat}.material -> ${node.id}.material`);
    b.recipes.push({ node, size: level.size, copies: !!def.copies || !!def.on, edges: def.edges });
    return { ...one, out: node.id, parts: [meshPart(mesh)] };
  }
  if (def.use !== undefined) return useContent(b, level, name, def, at);
  if (def.parts) {
    const inner: Level = { ...level, defs: def.parts, path: `${at}.parts`, done: new Map(), contents: new Map() };
    const kids: Built[] = [];
    for (const n of Object.keys(def.parts)) {
      const k = await placed(b, inner, n);
      if (k && !k.hidden) kids.push(k);
    }
    if (!kids.length) {
      b.errors.push(`${at}.parts: nothing to show in this group`);
      return null;
    }
    const node = addNode(b, name, 'group-3d');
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
    if (def.look !== undefined) {
      // another look: the shape is made again with it
      const c = await inChain(b, level, n, source, `${at}.use`, () => content(b, level, `${name}_${n}`, { ...source, look: def.look }, at));
      if (c) found.push(c);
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

