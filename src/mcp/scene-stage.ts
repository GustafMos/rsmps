/**
 * make_scene's stage around the parts: the World group that takes the caller's unit to scene units and centres it, lamps, sea, sky,
 * 3D Scene, camera (still, moving, following), and the picture chain after it (backdrop, haze, depth of field, rain, finish).
 */
import { patternWidth, sizePreset } from './scene-preset';
import { sizeWear } from './scene-wear';
import { LOOKS, type CloudLook } from '../engine/lib/environment/clouds';
import { orbitPosition } from '../engine/lib/gen-camera';
import { rainParams } from '../engine/lib/liquid-setup';
import { pathPointAt } from '../engine/lib/path';
import { pointsPath } from '../engine/lib/path-shapes';
import { partsBox } from '../engine/lib/place-parts';
import type { ModelPart, Vec3 } from '../engine/types';
import { addNode, pathText, r4, rideNodeParams, ridePose, type Build, type Built, type Ride } from './scene-build';
import type { Keys } from './scene-keys';
import { styleOf, UNITS, type AimKeys, type CameraDef, type Ease, type MoveDef, type SceneInput, type SpiritDef, type V3, type View } from './scene-request';
import { realRun, RIDE_DEFAULTS, type RideParams } from '../engine/lib/ride';
import type { SpecNode } from './tools';

/** Longest side of what the camera frames, in scene units. */
export const FIT = 3;
const ANGLES: Record<View, { azimuth: number; elevation: number }> = {
  front: { azimuth: 0, elevation: 6 },
  threeQuarter: { azimuth: -28, elevation: 18 },
  side: { azimuth: -90, elevation: 6 },
  top: { azimuth: 0, elevation: 85 },
};

export interface Box {
  min: V3;
  max: V3;
}
export const mid = (b: Box): V3 => [0, 1, 2].map((i) => (b.min[i] + b.max[i]) / 2) as V3;
const longest = (b: Box): number => Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
const union = (boxes: Box[]): Box => ({
  min: [0, 1, 2].map((i) => Math.min(...boxes.map((b) => b.min[i]))) as V3,
  max: [0, 1, 2].map((i) => Math.max(...boxes.map((b) => b.max[i]))) as V3,
});
const boxOf = (parts: ModelPart[]): Box | null => partsBox(parts) as Box | null;

/** What the camera frames by itself: not hidden parts, and not ground (rooms, floors, landscapes) unless there is nothing else. */
export function framed(tops: Built[], input: SceneInput): Box {
  const seen = tops.filter((t) => !t.hidden).map((t) => ({ t, box: boxOf(t.sweep) })).filter((x): x is { t: Built; box: Box } => !!x.box);
  if (!seen.length) return { min: [-1, -1, -1], max: [1, 1, 1] };
  const sizes = seen.map((x) => longest(x.box)).sort((a, b) => a - b);
  const usual = sizes[Math.floor((sizes.length - 1) / 2)];
  const rest = seen.filter((x) => !(input.parts[x.t.name]?.terrain || longest(x.box) > usual * 4));
  return union((rest.length ? rest : seen).map((x) => x.box));
}

export interface World {
  k: number;
  c: V3;
}
export const toScene = (w: World, p: readonly number[]): V3 => [0, 1, 2].map((i) => r4((p[i] - w.c[i]) * w.k)) as V3;

export function worldOf(frame: Box): World {
  return { k: r4(FIT / Math.max(longest(frame), 1e-9)), c: mid(frame).map(r4) as V3 };
}

const worldParams = (w: World) => ({ objectScale: w.k, moveX: r4(-w.c[0] * w.k), moveY: r4(-w.c[1] * w.k), moveZ: r4(-w.c[2] * w.k) });

const hexRgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => r4(parseInt(hex.slice(i, i + 2), 16) / 255)) as [number, number, number];
const lighten = (hex: string, t: number): string => `#${hexRgb(hex).map((v) => Math.round((v + (1 - v) * t) * 255).toString(16).padStart(2, '0')).join('')}`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The sRGB value a Sky picture needs so that, after the 3D Scene's filmic tone map, the sky shows `shown`. */
function skyInput(shown: number): number {
  const t = shown <= 0.04045 ? shown / 12.92 : ((shown + 0.055) / 1.055) ** 2.4;
  const [a, b, c] = [2.51 - 2.43 * t, 0.03 - 0.59 * t, -0.14 * t];
  const x = clamp((-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a), 0, 1);
  return r4(x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055);
}

/** The Studio sky's walls, high and level (linear light, as in studioPanorama). */
const STUDIO_GREY = [0.1, 0.07];
const greyHex = (linear: number): string => {
  const v = Math.min(1, linear);
  const c = Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)).toString(16).padStart(2, '0');
  return `#${c}${c}${c}`;
};

/** The cloud colours of a look with the sky's top and low colour taken from the backdrop. */
function cloudInks(look: CloudLook, backdrop: string[]): Record<string, number[]> {
  const l = LOOKS[look];
  return { cloudColor: [...l.cloud, 1], shadowColor: [...l.shadow, 1], skyTop: [...hexRgb(backdrop[0]), 1], skyHorizon: [...hexRgb(backdrop[backdrop.length - 1]), 1] };
}

/** Colour stops of a 360 sky picture, zenith to nadir: the top colour overhead, the bottom colour at the horizon, darker below. */
export function skyStops(backdrop: string[]): [number, number, number][] {
  const top = hexRgb(backdrop[0]);
  const low = hexRgb(backdrop[backdrop.length - 1]);
  return Array.from({ length: 17 }, (_, i) => {
    // height above the horizon, 1 = straight up, -1 = straight down; most of the blend happens low, where a camera looks
    const h = 1 - i / 8;
    const c = h >= 0 ? low.map((v, k) => v + (top[k] - v) * h ** 0.5) : low.map((v) => v * (1 - 0.65 * Math.min(1, -h * 3)));
    return c.map(skyInput) as [number, number, number];
  });
}

/** Camera distance that keeps every corner of the box in the picture, seen from these angles. */
export function distanceFor(half: V3, azimuth: number, elevation: number, fov: number, aspect: number): number {
  const az = (azimuth * Math.PI) / 180;
  const el = (elevation * Math.PI) / 180;
  const f = [-Math.cos(el) * Math.sin(az), -Math.sin(el), Math.cos(el) * Math.cos(az)];
  const right = [Math.cos(az), 0, Math.sin(az)];
  const up = [-Math.sin(el) * Math.sin(az), Math.cos(el), Math.sin(el) * Math.cos(az)];
  const tanV = Math.tan((fov * Math.PI) / 360);
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  let d = 0.5;
  for (let c = 0; c < 8; c++) {
    const p = [c & 1 ? half[0] : -half[0], c & 2 ? half[1] : -half[1], c & 4 ? half[2] : -half[2]];
    d = Math.max(d, (Math.abs(dot(p, right)) / (tanV * aspect)) * 1.1 - dot(p, f), (Math.abs(dot(p, up)) / tanV) * 1.15 - dot(p, f));
  }
  return d;
}

export interface Stage {
  /** Node whose image the Output takes. */
  image: string;
  camera: { position: V3; target: V3; fov: number };
  world: World;
  sceneNode: string;
  /** The camera at a second of the clip, in scene units. */
  view: (seconds: number) => { position: V3; target: V3; fov: number };
  /** How far a part that moves has gone from its start by a second (still parts: nowhere). */
  moved: (name: string, seconds: number) => V3;
}

/** What the psx style switches on in the 3D Scene. Wobble 0.5 snaps to the picture's own lines, 1 to half as many. */
export function psxScene(s: { lines: number; wobble: number; warp: number }): Record<string, unknown> {
  return { pictureLines: Math.round(s.lines), vertexSnap: s.wobble > 0 ? Math.round(s.lines * (1.5 - s.wobble)) : 0, textureWarp: r4(s.warp), vertexLight: true, hardPixels: true };
}

/** Lamps: settings in scene units; `brightness` 1 lights a white surface at a third of `reach` like the default sun. */
export function lampParams(l: { kind?: string; at: number[]; aim?: number[]; color?: string; brightness?: number; reach?: number; cone?: number; size?: number; width?: number; height?: number; flicker?: number; shadows?: boolean }, toLamp: (p: number[]) => V3, f: number, extent: number): { params: Record<string, unknown>; clipped: boolean } {
  const kind = l.kind ?? 'point';
  const reach = clamp((l.reach ?? extent * 3) * f, 0.1, 100);
  const size = l.size !== undefined ? l.size * f : reach / 100;
  const width = (l.width ?? extent * 0.3) * f;
  const height = (l.height ?? extent * 0.2) * f;
  const soft = kind === 'area' ? Math.sqrt((width * height) / 4) : Math.max(size, 0.02);
  const want = (l.brightness ?? 1) * 0.65 * (((reach / 3) ** 2 + soft ** 2) / 0.9756);
  const pos = toLamp(l.at);
  const aim = toLamp(l.aim ?? [l.at[0], l.at[1] - 1 / Math.max(f, 1e-9), l.at[2]]);
  const clipped = pos.some((v) => Math.abs(v) > 20) || want > 50;
  return {
    clipped,
    params: {
      ...(kind === 'point' ? {} : { kind }),
      ...(l.color ? { color: l.color } : {}),
      brightness: r4(Math.min(50, want)),
      reach: r4(reach),
      posX: r4(clamp(pos[0], -20, 20)),
      posY: r4(clamp(pos[1], -20, 20)),
      posZ: r4(clamp(pos[2], -20, 20)),
      ...(kind === 'point' ? {} : { aimX: r4(clamp(aim[0], -20, 20)), aimY: r4(clamp(aim[1], -20, 20)), aimZ: r4(clamp(aim[2], -20, 20)) }),
      ...(kind === 'spot' ? { cone: l.cone ?? 50 } : {}),
      ...(kind === 'area' ? { width: r4(clamp(width, 0.01, 20)), height: r4(clamp(height, 0.01, 20)) } : { size: r4(clamp(size, 0, 2)) }),
      ...(l.flicker ? { flicker: l.flicker } : {}),
      ...(l.shadows === false ? { shadows: false } : {}),
    },
  };
}

/** A fleet floats each copy on its own: the Model Array places in scene units, its shapes scaled there by a Group 3D each. */
function floatCopies(b: Build, world: World, array: SpecNode): void {
  const into = `-> ${array.id}.model`;
  b.wires = b.wires.flatMap((w) => {
    if (!w.endsWith(into)) return [w];
    const from = w.slice(0, -into.length).trim();
    const g = addNode(b, `${from.split('.')[0]}_scaled`, 'group-3d', { objectScale: world.k });
    return [`${from} -> ${g.id}.models`, `${g.id}.model ${into}`];
  });
  const rows = JSON.parse(array.params!.list as string) as number[][];
  // x and z are centred like everything else; height 0 stays the waterline
  array.params = { ...array.params, list: JSON.stringify(rows.map(([x, y, z, ...rest]) => [r4((x - world.c[0]) * world.k), r4(y * world.k), r4((z - world.c[2]) * world.k), ...rest])) };
}

/** A ride's own timing along other points, `k` times as big: where it is, not how it turns. */
function retimed(like: RideParams, k: number): RideParams {
  return { ...RIDE_DEFAULTS, mode: like.mode, ease: like.ease, laps: like.laps, friction: like.friction, face: false, timing: like.timing, speed: like.speed, perMetre: r4(like.perMetre * k), push: r4(like.push * k), wait: like.wait, stopAt: like.stopAt, coast: like.coast ?? RIDE_DEFAULTS.coast };
}

/** A Motion along these scene points (a path and a Follow Path that does not turn anything). */
function followNodes(b: Build, id: string, points: V3[], smooth: number, closed: boolean, params: RideParams): { id: string; first: V3 } {
  const path = addNode(b, `${id}_path`, 'path-3d', { shape: 'points', points: pathText(points), smooth, closed });
  const follow = addNode(b, `${id}_target`, 'follow-path', { ...rideNodeParams(params), face: false });
  b.wires.push(`${path.id}.path -> ${follow.id}.path`);
  return { id: follow.id, first: points[0] };
}
type Followed = { id: string; first: V3; pos: (phase: number) => Vec3 };

/**
 * Values over the clip as one Keyframes node (keys of [seconds, value]), wired into the settings, so they can be edited by hand.
 */
function animate(b: Build, id: string, seconds: number, channels: { to: string | string[]; keys: [number, number][] }[], interp: 'smooth' | 'linear'): void {
  const params: Record<string, unknown> = { loop: 'never', channels: channels.length };
  channels.forEach((c, i) => {
    const keys: { t: number; v: number; interp: string }[] = [];
    for (const [at, v] of [...c.keys].sort((x, y) => x[0] - y[0])) {
      const key = { t: r4(clamp(at / seconds, 0, 1)), v: r4(v), interp };
      if (keys.length && key.t - keys[keys.length - 1].t < 0.001) keys.pop();
      keys.push(key);
    }
    params[i ? `curve${i + 1}` : 'curve'] = { keys };
  });
  const node = addNode(b, id, 'keyframes', params);
  channels.forEach((c, i) => {
    for (const to of [c.to].flat()) b.wires.push(`${node.id}.value${i ? i + 1 : ''} -> ${to}`);
  });
}

/** A colour that changes over the clip: a Keyframes Color node wired into the setting. */
function animateColor(b: Build, id: string, seconds: number, keys: Keys<string>, to: string[]): void {
  const pace = keys.map(([at], i) => ({ t: r4(clamp(at / seconds, 0, 1)), v: r4(i / Math.max(1, keys.length - 1)), interp: 'linear' }));
  const node = addNode(b, id, 'keyframes-color', { palette: keys.map(([, c]) => hexRgb(c)), pace: { keys: pace }, loop: 'never' });
  for (const t of to) b.wires.push(`${node.id}.color -> ${t}`);
}

/** One setting (or several that share it) over the clip, if it was given as keys. */
function animateOne(b: Build, id: string, seconds: number, keys: Keys<number> | undefined, to: string[], value: (v: number) => number = (v) => v): void {
  if (keys) animate(b, id, seconds, [{ to, keys: keys.map(([at, v]) => [at, value(v)]) }], 'smooth');
}

/** A gradient whose colours change over the clip: one Gradient per key, each faded in over the one before. Returns the image port. */
function gradients(b: Build, id: string, seconds: number, keys: Keys<string | string[]> | undefined, first: Record<string, unknown>, stops: (colours: string[]) => unknown, size: string | null): string {
  let image = '';
  for (const [i, [at, colours]] of (keys ?? [[0, '']]).entries()) {
    const g = addNode(b, i ? `${id}_${i + 1}` : id, 'gradient', i ? { colors: stops([colours].flat()) } : first).id;
    if (size) b.wires.push(`${size} -> ${g}.size`);
    if (!i) {
      image = `${g}.image`;
      continue;
    }
    const m = addNode(b, `${id}_fade_${i + 1}`, 'merge', { opacity: 0 }).id;
    b.wires.push(`${image} -> ${m}.background`, `${g}.image -> ${m}.foreground`);
    animate(b, `${id}_in_${i + 1}`, seconds, [{ to: [`${m}.opacity`], keys: [[keys![i - 1][0], 0], [at, 1]] }], 'smooth');
    image = `${m}.image`;
  }
  return image;
}

const EASED: Record<Ease, (u: number) => number> = { smooth: (u) => u * u * (3 - 2 * u), linear: (u) => u, in: (u) => u * u, out: (u) => u * (2 - u) };

/**
 * A spirit: an unseen second copy of the person in its own pose (same parts), and the fallen body itself, both put where the scene puts
 * the person, wired into a Spirit over the picture.
 */
function spiritLayer(b: Build, name: string, def: SpiritDef, image: string, to: { scene: string; camera: string; world: World }): string {
  const who = b.people.get(def.of);
  if (!who) {
    b.errors.push(`parts.${name}.spirit.of: "${def.of}" was not built`);
    return image;
  }
  const wire = (w: string) => b.wires.push(w);
  const inScene = (from: string, id: string) => {
    const own = addNode(b, `${id}_placed`, 'group-3d', who.place);
    wire(`${from}.model -> ${own.id}.models`);
    const g = addNode(b, `${id}_in_scene`, 'group-3d', worldParams(to.world));
    wire(`${own.id}.model -> ${g.id}.models`);
    return g.id;
  };
  let shape = who.body;
  if (def.pose !== 'same') {
    const acting = addNode(b, `${name}_pose`, 'action-sequence', { actions: `0 ${def.pose ?? 'float'}`, height: who.height });
    const form = addNode(b, `${name}_form`, 'character-3d', who.figure);
    wire(`${acting.id}.body -> ${form.id}.pose`);
    wire(`${who.parts}.model -> ${form.id}.parts`);
    if (who.motion) wire(`${who.motion}.motion -> ${form.id}.motion`);
    shape = form.id;
  }
  const shaped = inScene(shape, `${name}_shape`);
  const left = inScene(who.body, `${name}_left`);
  // the caller's metre in scene units
  const metre = who.unit * to.world.k;
  const spirit = addNode(b, name, 'spirit', {
    start: r4(def.start ?? who.last + 1.2),
    rise: r4(clamp(def.rise !== undefined ? def.rise * to.world.k : 1.3 * metre * who.k, 0, 50)),
    seconds: def.seconds ?? 4,
    size: r4(clamp(0.045 * metre * who.k * (def.size ?? 1), 0.002, 2)),
    through: r4(clamp(0.35 * metre * who.k, 0, 50)),
    ...(def.color ? { color: [...hexRgb(def.color), 1] } : {}),
    ...(def.stars !== undefined ? { stars: Math.round(clamp(def.stars, 10, 20000)) } : {}),
    ...Object.fromEntries((['twinkle', 'drift', 'ghosts', 'fade'] as const).filter((k) => def[k] !== undefined).map((k) => [k, def[k]])),
  }).id;
  wire(`${image} -> ${spirit}.picture`);
  wire(`${to.scene}.depth -> ${spirit}.depth`);
  wire(`${to.camera}.camera -> ${spirit}.camera`);
  wire(`${shaped}.model -> ${spirit}.shape`);
  wire(`${left}.model -> ${spirit}.from`);
  return `${spirit}.image`;
}

/** A puddle is this far across unless "puddleSize" says: in metres, or in scene units when the unit is not known. */
const PUDDLE_M = 0.8;
const PUDDLE_SCENE = 0.2;
/** How full the joints of a wet paving stand away from the puddles (0..1 of the stones' height). */
const JOINT_WATER = 0.12;
/** An edge fades over about this much: metres. */
const SHORE_M = 0.09;

/** Writes the sizes of the puddles: `k` = scene units per unit of the caller, `metre` = the caller's units in a metre (null = unknown). */
function sizePuddles(b: Build, k: number, metre: number | null): void {
  for (const p of b.puddles) {
    const across = p.size !== undefined ? p.size * k : metre ? PUDDLE_M * metre * k : PUDDLE_SCENE;
    // the ground's pictures repeat a whole number of times in the water's tile (up to 4: the mixed picture is 2048 at most)
    const ground = patternWidth(p.ground, p.pattern);
    const tile = ground * clamp(Math.round((5 * across) / ground), 1, 4);
    const cells = Math.round(clamp(tile / across, 2, 64));
    p.places.scale = cells;
    p.water.mapScale = r4(clamp(1 / tile, 0.02, 100));
    // the noise lies around the middle grey (0.3 at a tenth of the ground, 0.5 at half): below `level` is water
    const level = 0.25 + 0.27 * p.puddles;
    const fade = metre ? clamp((SHORE_M * metre * k) / (tile / cells) / 1.5, 0.015, 0.12) : 0.04;
    p.mask.inBlack = r4(1 - level - fade);
    p.mask.inWhite = r4(1 - level + fade);
    if (p.joints) {
      // the mask is how deep the water stands: shallow at the shore, and a little in every joint
      p.mask.inBlack = r4(Math.max(0, 1 - level - 2 * fade));
      p.mask.inWhite = r4(Math.min(1, 1 - level + 3 * fade));
      p.mask.outBlack = JOINT_WATER;
    }
  }
  // a plain wet ground: its Noise is 230 px for puddles about 0.8 scene units across
  for (const p of b.pools) p.params.scale = Math.round(clamp((230 * p.size * k) / 0.8, 8, 4000));
}

export function buildStage(b: Build, tops: Built[], project: { width: number; height: number; duration: number }): Stage {
  const input = b.input;
  const frame = framed(tops, input);
  const world = worldOf(frame);
  const extent = longest(frame);
  // grain: one speck is 10 cm, or a 200th of what is framed where that is less (and with no unit given)
  const speck = Math.min(extent / 200, input.unit ? 0.1 * UNITS[input.unit] : Infinity) * world.k;
  for (const p of b.presets) sizePreset(p.params, p.pattern, world.k, input.unit ? world.k * UNITS[input.unit] : null);
  sizePuddles(b, world.k, input.unit ? UNITS[input.unit] : null);
  // with no unit a "metre" is a quarter of what is framed: the thing is taken to be some 4 m
  sizeWear(b, world.k, input.unit ? UNITS[input.unit] : extent / 4);
  for (const v of b.ivies) {
    v.to.params = { objectScale: r4(world.k * v.size) };
    v.back.params = { objectScale: r4(1 / (world.k * v.size)) };
  }
  for (const params of b.grained) params.mapScale = r4(clamp(1 / (256 * speck), 0.02, 8));
  for (const params of b.speckled) params.speckleSize = r4(Math.max(speck, 0.0001));
  const wire = (w: string) => b.wires.push(w);

  // parts: one World group for everything that stands, one of its own for each thing that floats
  const shown = tops.filter((t) => !t.hidden);
  const standing = shown.filter((t) => !t.floats);
  const models: string[] = [];
  if (standing.length) {
    // (the unit is kept for saving as .glb: UNITS counts units in a metre)
    const g = addNode(b, 'world', 'group-3d', { ...worldParams(world), ...(input.unit ? { unitMetres: 1 / UNITS[input.unit] } : {}) });
    for (const t of standing) wire(`${t.out}.model -> ${g.id}.models`);
    models.push(g.id);
  }

  // lamps
  const inside = new Set(b.lamps.map((s) => s.name));
  const keys = b.keyed;
  const lampKeys = (name: string, id: string, brightness: (v: number) => number) => {
    const own = keys?.lamps[name];
    animateOne(b, `${name}_brightness`, project.duration, own?.brightness, [`${id}.brightness`], brightness);
    if (own?.color) animateColor(b, `${name}_color`, project.duration, own.color, [`${id}.color`]);
  };
  for (const slot of b.lamps) {
    const def = b.lights[slot.name];
    const f = world.k * slot.size;
    const made = lampParams(def, (p) => [p[0] * f, p[1] * f, p[2] * f] as V3, f, extent / slot.size);
    slot.node.params = made.params;
    slot.group.params = { objectScale: r4(1 / f) };
    lampKeys(slot.name, slot.node.id, (v) => lampParams({ ...def, brightness: v }, (p) => [p[0] * f, p[1] * f, p[2] * f] as V3, f, extent / slot.size).params.brightness as number);
    if (made.clipped) b.warnings.push(`lights.${slot.name}: too far or too bright for a lamp; clipped`);
  }
  const loose: string[] = [];
  for (const [name, def] of Object.entries(b.lights)) {
    if (inside.has(name)) continue;
    if (def.in) {
      b.errors.push(`lights.${name}.in: there is no part "${def.in}"`);
      continue;
    }
    const made = lampParams(def, (p) => toScene(world, p), world.k, extent);
    const id = addNode(b, name, 'light-3d', made.params).id;
    loose.push(id);
    lampKeys(name, id, (v) => lampParams({ ...def, brightness: v }, (p) => toScene(world, p), world.k, extent).params.brightness as number);
    if (made.clipped) b.warnings.push(`lights.${name}: too far or too bright for a lamp; clipped`);
  }

  // the camera
  const clipSeconds = project.duration;
  const cam: CameraDef = input.cameras ? {} : (input.camera ?? {});
  const aspect = project.width / project.height;
  const view = input.view && input.view in ANGLES ? input.view : 'threeQuarter';
  const half = [0, 1, 2].map((i) => ((frame.max[i] - frame.min[i]) / 2) * world.k) as V3;
  const startBox = (name: string): Box | null => boxOf(tops.find((t) => t.name === name)?.parts ?? []);
  const clampV = (p: V3): V3 => p.map((v) => clamp(v, -60, 60)) as V3;

  // a moving thing to look at or focus on: the same ride once more in scene units
  const rideInScene = (name: string, by: V3 | null = null) => {
    const r = b.rides.get(name);
    if (!r) return null;
    const top = tops.find((t) => t.name === name)!;
    const at = (b.input.parts[name].at ?? [0, 0, 0]) as V3;
    const start = ridePose(r, 0).pos;
    const centre = mid(boxOf(top.parts) ?? frame);
    const lift = [0, 1, 2].map((i) => centre[i] - (start[i] + at[i]) + (by?.[i] ?? 0));
    const points = r.path.points.map((p) => toScene(world, [p[0] + at[0] + lift[0], p[1] + at[1] + lift[1], p[2] + at[2] + lift[2]]));
    const params = retimed(r.params, world.k);
    const moved: Ride = { ...r, params, value: pointsPath(points as Vec3[], r.value.closed, r.path.smooth ?? 1) };
    return { points, params, r, pos: (t: number) => ridePose(moved, t).pos };
  };
  const rideOfPart = (name: string, id: string, by: V3 | null = null): Followed | null => {
    const on = rideInScene(name, by);
    return on && { ...followNodes(b, id, on.points, on.r.path.smooth ?? 1, on.r.value.closed, on.params), pos: on.pos };
  };

  /** Where a named part is at any second, in scene units (a spirit: where it has risen to). Null: it has no place. */
  const whereIs = (name: string): ((seconds: number) => V3) | null => {
    const spirit = b.spirits.find((s) => s.name === name)?.def;
    if (spirit) {
      const who = b.people.get(spirit.of);
      if (!who) return null;
      const ride = b.rides.get(spirit.of);
      const start = spirit.start ?? who.last + 1.2;
      const rise = spirit.rise !== undefined ? spirit.rise * world.k : 1.3 * who.unit * who.k * world.k;
      const feet = ride ? (ridePose(ride, start / clipSeconds).pos as V3) : (['moveX', 'moveY', 'moveZ'].map((k) => (who.place[k] as number) ?? 0) as V3);
      // the body lies low when the figure leaves it
      const from = toScene(world, [feet[0], feet[1] + 0.2 * who.height * who.unit, feet[2]]);
      return (s) => [from[0], from[1] + rise * EASED.smooth(clamp((s - start) / (spirit.seconds ?? 4), 0, 1)), from[2]];
    }
    const on = rideInScene(name);
    if (on) return (s) => on.pos(s / clipSeconds) as V3;
    const box = startBox(name);
    if (!box) return null;
    const p = toScene(world, mid(box));
    return () => p;
  };

  /** "to" with keys: the point looked at, second by second, eased from one key to the next. */
  const aimOf = (keys: AimKeys['keys'], label: string) => {
    const sorted = [...keys].sort((x, y) => x[0] - y[0]);
    const spots = sorted.map(([, v]) => {
      if (typeof v !== 'string') {
        const p = toScene(world, v);
        return { fixed: p as V3 | null, at: () => p };
      }
      const at = whereIs(v);
      if (!at) b.errors.push(`${label}.to: the part "${v}" has no place to look at (give [x, y, z])`);
      return { fixed: null, at: at ?? (() => [0, 0, 0] as V3) };
    });
    const aim = (seconds: number): V3 => {
      let i = 0;
      while (i < sorted.length - 1 && sorted[i + 1][0] <= seconds) i++;
      const j = Math.min(i + 1, sorted.length - 1);
      const u = EASED.smooth(clamp((seconds - sorted[i][0]) / Math.max(1e-6, sorted[j][0] - sorted[i][0]), 0, 1));
      const a = spots[i].at(seconds);
      const c = spots[j].at(seconds);
      return clampV([0, 1, 2].map((n) => a[n] + (c[n] - a[n]) * u) as V3).map(r4) as V3;
    };
    // enough moments to draw the turns and to stay on a part that moves; none while it looks at one still point
    const marks = [...new Set([0, ...sorted.map(([s]) => clamp(s, 0, clipSeconds)), clipSeconds])].sort((x, y) => x - y);
    const times = marks.flatMap((from, m) => {
      if (m === marks.length - 1) return [from];
      const to = marks[m + 1];
      const [a, c] = [aim(from), aim((from + to) / 2)];
      const still = a.every((v, n) => Math.abs(v - c[n]) < 1e-4) && a.every((v, n) => Math.abs(v - aim(to - 1e-3)[n]) < 1e-4);
      const n = still ? 1 : Math.round(clamp((to - from) * 4, 8, 80));
      return Array.from({ length: n }, (_, i) => from + ((to - from) * i) / n);
    });
    return { aim, times };
  };

  /** Where a camera stands and looks, in scene units. */
  const place = (cam: CameraDef, id: string, label: string) => {
    const lens = cam.lens ? clamp(cam.lens, 8, 300) : 0;
    const fov = lens ? r4(Math.max(5, (2 * Math.atan(12 / lens) * 180) / Math.PI)) : 30;
    const look = typeof cam.to === 'string' ? cam.to : cam.follow;
    // with "follow", a point in "to" is how far to aim from that part, not a place
    const aside = cam.follow && Array.isArray(cam.to) ? (cam.to as V3) : null;
    const aimed = cam.to && typeof cam.to === 'object' && !Array.isArray(cam.to) ? aimOf(cam.to.keys, label) : null;
    let target: V3 = aimed ? aimed.aim(0) : [0, 0, 0];
    if (Array.isArray(cam.to) && !aside) target = toScene(world, cam.to);
    else if (look) target = toScene(world, mid(startBox(look) ?? frame).map((v, i) => v + (aside?.[i] ?? 0)) as V3);
    const angle = ANGLES[view];
    const position = cam.from ? toScene(world, cam.from) : (orbitPosition(target, Math.min(55, distanceFor(half, angle.azimuth, angle.elevation, fov, aspect)), angle.azimuth, angle.elevation).map(r4) as V3);
    if (position.some((v) => Math.abs(v) > 60)) b.warnings.push(`${label}.from: too far from the parts; it is brought closer`);
    const ride = look ? rideOfPart(look, id, aside) : null;
    if (look && !ride && cam.follow) b.warnings.push(`${label}.follow: "${cam.follow}" has no path, so the camera stands still`);
    if (ride) target = ride.first;
    return { fov, look, target, position, ride, watched: ride?.id ?? null, aimed };
  };
  type Placed = ReturnType<typeof place>;

  /** A free camera whose `move` and `push` are keyframes over its own seconds. */
  const keyed = (cam: CameraDef, at: Placed, id: string, start: number, end: number) => {
    const move: MoveDef = Array.isArray(cam.move) ? { points: cam.move } : (cam.move ?? {});
    const from = move.from ?? start;
    const to = Math.max(from + 0.001, move.to ?? end);
    const ease = EASED[move.ease ?? 'smooth'];
    const rel = !!cam.follow && !!at.watched;
    const flight = move.points ? pointsPath([at.position, ...move.points.map((p) => toScene(world, p))] as Vec3[], false, 1) : null;
    const push = (cam.push ?? 0) * world.k;
    // what a push goes toward when the aim moves: where it looked as the move began
    const toward0 = at.aimed ? at.aimed.aim(from) : at.target;
    const eyeAt = (seconds: number): V3 => {
      const u = ease(clamp((seconds - from) / (to - from), 0, 1));
      let p = (flight ? pathPointAt(flight, u) : at.position) as V3;
      if (rel) p = [0, 1, 2].map((i) => p[i] - at.target[i]) as V3;
      if (push) {
        const toward = [0, 1, 2].map((i) => (rel ? 0 : toward0[i]) - p[i]);
        const d = Math.hypot(...toward);
        const step = Math.min(push * u, Math.max(0, d - 0.05));
        if (d > 0) p = [0, 1, 2].map((i) => p[i] + (toward[i] / d) * step) as V3;
      }
      return clampV(p).map(r4) as V3;
    };
    const p = eyeAt(start);
    const t = clampV(at.aimed ? at.aimed.aim(start) : at.target);
    const camId = addNode(b, id, 'camera', { rig: 'free', fov: at.fov, posX: p[0], posY: p[1], posZ: p[2], targetX: t[0], targetY: t[1], targetZ: t[2], ...(rel ? { follow: true } : {}) }).id;
    if (flight || push) {
      const times = Array.from({ length: 9 }, (_, i) => from + ((to - from) * i) / 8);
      animate(b, `${id}_move`, clipSeconds, (['posX', 'posY', 'posZ'] as const).map((name, axis) => ({ to: `${camId}.${name}`, keys: times.map((s) => [s, eyeAt(s)[axis]] as [number, number]) })), 'linear');
    }
    if (at.watched) wire(`${at.watched}.motion -> ${camId}.lookAt`);
    if (at.aimed) {
      const { aim, times } = at.aimed;
      animate(b, `${id}_aim`, clipSeconds, (['targetX', 'targetY', 'targetZ'] as const).map((name, axis) => ({ to: `${camId}.${name}`, keys: times.map((s) => [s, aim(s)[axis]] as [number, number]) })), 'linear');
    }
    const absolute = (seconds: number): V3 => {
      const e = eyeAt(seconds);
      if (!rel) return e;
      const aim = at.ride!.pos(seconds / clipSeconds);
      return [0, 1, 2].map((i) => e[i] + aim[i]) as V3;
    };
    return { camId, eyeAt: absolute };
  };

  let camId: string;
  let fov: number;
  let target: V3;
  let position: V3;
  let look: string | undefined;
  let ride: Followed | null = null;
  let watched: string | null = null;
  let aimAt: ((t: number) => V3) | null = null;
  /** Where a moving camera is at phase `t` of the clip (null: it stands, or rides along with what it follows). */
  let eyeAt: ((t: number) => V3) | null = null;
  /** With several cameras: the one that shows at a second. */
  let shotAt: ((seconds: number) => { position: V3; target: V3; fov: number }) | null = null;
  if (input.cameras) {
    const names = Object.keys(input.cameras);
    const cuts: [number, string][] = input.cuts ? [...input.cuts].sort((x, y) => x[0] - y[0]) : names.map((n, i) => [r4((i * clipSeconds) / names.length), n]);
    // wired in the order they first appear, so the names in the shot list find them
    const order = [...new Set(cuts.map((c) => c[1]))];
    for (const n of names) if (!order.includes(n)) b.warnings.push(`cameras.${n}: no cut shows it, so it is left out`);
    const shots = order.map((name, i) => {
      const def = input.cameras![name] ?? {};
      const start = cuts.find((c) => c[1] === name)![0];
      const last = cuts.map((c) => c[1]).lastIndexOf(name);
      const end = last + 1 < cuts.length ? cuts[last + 1][0] : clipSeconds;
      const id = `cam_${name.replace(/[^a-z0-9]+/gi, '_').toLowerCase() || i + 1}`;
      const at = place(def, `${id}_look`, `cameras.${name}`);
      return { at, ...keyed(def, at, id, start, end) };
    });
    const list = cuts.map(([s, name]) => `${s} ${/^\d+$|[,;\n]/.test(name) ? order.indexOf(name) + 1 : name}`).join('\n');
    camId = addNode(b, 'cam', 'camera-cut', { cuts: list }).id;
    for (const shot of shots) wire(`${shot.camId}.camera -> ${camId}.cameras`);
    ({ fov, target, position } = shots[0].at);
    shotAt = (seconds) => {
      const now = [...cuts].reverse().find((c) => c[0] <= seconds) ?? cuts[0];
      const { at, eyeAt: eye } = shots[order.indexOf(now[1])];
      const aim = at.ride ? at.ride.pos(seconds / clipSeconds) : at.aimed ? at.aimed.aim(seconds) : at.target;
      return { position: eye(seconds), target: aim as V3, fov: at.fov };
    };
  } else {
    const at = place(cam, 'cam', 'camera');
    ({ fov, target, position, look, ride, watched } = at);
    const { aimed } = at;
    if (aimed) aimAt = (t) => aimed.aim(t * clipSeconds);
    if (aimed || cam.push !== undefined || (cam.move && !Array.isArray(cam.move))) {
      const made = keyed(cam, at, 'cam', 0, clipSeconds);
      camId = made.camId;
      eyeAt = (t) => made.eyeAt(t * clipSeconds);
    } else if (cam.move) {
      const moves = cam.move as number[][];
      const pts = [cam.from ? toScene(world, cam.from) : position, ...moves.map((p) => toScene(world, p))];
      const path = addNode(b, 'cam_move', 'path-3d', { shape: 'points', points: pathText(pts), smooth: 1 });
      const t = clampV(target);
      camId = addNode(b, 'cam', 'path-camera', { mode: 'once', fov, look: 'point', lookX: t[0], lookY: t[1], lookZ: t[2] }).id;
      wire(`${path.id}.path -> ${camId}.path`);
      if (watched) wire(`${watched}.motion -> ${camId}.lookAt`);
      const flight = pointsPath([position, ...moves.map((p) => toScene(world, p))] as Vec3[], false, 1);
      eyeAt = (t) => pathPointAt(flight, t) as V3;
    } else {
      const rel = !!cam.follow && !!watched;
      const p = clampV(rel ? ([0, 1, 2].map((i) => r4(position[i] - target[i])) as V3) : position);
      const t = clampV(target);
      camId = addNode(b, 'cam', 'camera', { rig: 'free', fov, posX: p[0], posY: p[1], posZ: p[2], targetX: t[0], targetY: t[1], targetZ: t[2], ...(rel ? { follow: true } : {}) }).id;
      if (watched) wire(`${watched}.motion -> ${camId}.lookAt`);
    }
  }

  // sky, sea, the 3D Scene
  const backdrop = input.backdrop === undefined ? null : [input.backdrop].flat();
  const given = typeof input.sky === 'string' ? { sky: input.sky } : (input.sky ?? {});
  // a sea mirrors the sky: with backdrop colours and no sky of its own, those colours are the sky all round
  const skyDef = { ...given, sky: given.sky ?? (backdrop && input.sea ? 'backdrop' : (input.light ?? 'studio')) };
  // a cloud sky: what the camera sees of it behind, the same sky all round for the light and the mirrors
  const clouds = skyDef.clouds
    ? addNode(b, 'clouds', 'clouds', {
        look: skyDef.clouds,
        ...(skyDef.cover !== undefined ? { cover: clamp(skyDef.cover, 0, 1) } : {}),
        ...(skyDef.wind !== undefined ? { wind: clamp(skyDef.wind, 0, 10) } : {}),
        ...(skyDef.brightness !== undefined ? { brightness: clamp(skyDef.brightness, 0, 3) } : {}),
        ...(skyDef.turn !== undefined ? { turn: clamp(skyDef.turn, -180, 180) } : {}),
        ...(input.sun?.from ? { sunAzimuth: clamp(input.sun.from[0], -180, 180), sunHeight: clamp(input.sun.from[1], -10, 90) } : {}),
        ...(backdrop ? { ownColors: true, ...cloudInks(skyDef.clouds, backdrop) } : {}),
      }).id
    : null;
  const painted = !clouds && skyDef.sky === 'backdrop' && !!backdrop;
  // the Studio's big white lamp panels are for the light and the reflections: behind the models stands its plain grey (a sea shows its own horizon)
  const room = !clouds && !backdrop && skyDef.sky === 'studio' && !input.sea;
  const behindColors = room ? STUDIO_GREY.map((v) => greyHex(v * clamp(skyDef.brightness ?? 1, 0, 8))) : backdrop;
  const sky = clouds
    ? addNode(b, 'sky', 'sky', { sky: 'own' }).id
    : skyDef.sky === 'none' ? null : addNode(b, 'sky', 'sky', { sky: painted ? 'own' : skyDef.sky === 'backdrop' ? 'studio' : skyDef.sky, ...(skyDef.brightness !== undefined ? { brightness: skyDef.brightness } : {}), ...(skyDef.turn !== undefined ? { turn: skyDef.turn } : {}) }).id;
  if (clouds) {
    wire(`${camId}.camera -> ${clouds}.camera`);
    wire(`${clouds}.panorama -> ${sky}.picture`);
  }
  if (painted) wire(`${gradients(b, 'sky_colours', clipSeconds, keys?.backdrop, { colors: skyStops(backdrop!) }, skyStops, null)} -> ${sky}.picture`);
  const sun = input.sun;
  let water: string | null = null;
  if (input.sea) {
    const s = input.sea;
    const waves = (s.waves ?? extent * 0.008) * world.k;
    const color = s.color ?? '#1a3038';
    water = addNode(b, 'sea', 'water-surface', {
      preset: 'custom',
      ripples: r4(clamp(s.ripples ?? (s.calm ? 0.2 : s.choppy ? 0.85 : 0.4), 0, 1)),
      ...(s.calm ? { choppy: 0.2 } : s.choppy ? { choppy: 0.85 } : {}),
      ...(s.wind !== undefined ? { windDeg: clamp(s.wind, -180, 180) } : {}),
      level: r4(clamp(((s.y ?? 0) - world.c[1]) * world.k, -20, 20)),
      waveHeight: r4(clamp(waves / 0.3, 0, 4)),
      waveSize: r4(clamp(waves * 25, 0.3, 40)),
      deep: color,
      shallow: lighten(color, 0.25),
      foam: 0.15,
      seaSize: r4(clamp(extent * world.k * 40, 20, 400)),
      skyBehind: false,
      ...(sun?.from ? { lightAzimuth: clamp(sun.from[0], -180, 180), lightElevation: clamp(sun.from[1], -10, 90) } : {}),
    }).id;
    wire(`${camId}.camera -> ${water}.camera`);
  }
  for (const t of shown.filter((x) => x.floats)) {
    if (t.array && !t.on) {
      floatCopies(b, world, t.array);
      wire(`${water}.water -> ${t.array.id}.water`);
      models.push(t.array.id);
      continue;
    }
    // Water adds its own level: the thing's height 0 is its waterline
    const g = addNode(b, `${t.name}_float`, 'group-3d', { ...worldParams(world), moveY: 0 });
    wire(`${t.out}.model -> ${g.id}.models`);
    wire(`${water}.water -> ${g.id}.water`);
    models.push(g.id);
  }
  let things = models;
  if (input.jelly) {
    const jelly = addNode(b, 'jelly', 'jelly-3d').id;
    for (const m of models) wire(`${m}.model -> ${jelly}.model`);
    things = [jelly];
  }
  const sunKeys = keys?.sunFrom;
  // the drawn sun belongs to a sky of backdrop colours, which has none of its own
  const disc = painted ? (sun?.disc ?? (sunKeys ? 3 : 0)) : 0;
  const style = styleOf(input);
  if (style && input.raytraced) b.warnings.push('style: the retro 3D look is not drawn raytraced (only its size and colors are)');
  const scene = addNode(b, 'scene', 'scene-3d', {
    ...(style ? psxScene(style) : {}),
    shadows: true,
    shadowDetail: 'sharp',
    // a flat glossy floor, a wet ground or a sea mirrors what stands on it (nothing happens without one)
    reflections: 'floor',
    // the last two are for the normal picture, which stands in when a raytraced one cannot be made
    ...(input.raytraced ? { raytraced: true } : {}),
    contactShading: 0.5,
    skyLight: 'matched',
    ...(input.ambient !== undefined ? { ambient: clamp(input.ambient, 0, 1) } : {}),
    ...(sun?.strength !== undefined ? { sun: clamp(sun.strength, 0, 1) } : {}),
    ...(sun?.from ? { lightAzimuth: clamp(sun.from[0], -180, 180), lightElevation: clamp(sun.from[1], -90, 90) } : {}),
    ...(sun?.color && sun.color.toLowerCase() !== '#ffffff' ? { sunColor: [...hexRgb(sun.color), 1] } : {}),
    ...((backdrop && sky && !painted) || clouds || room ? { skyBehind: false } : {}),
    ...(disc ? { sunDisc: r4(disc) } : {}),
  }).id;
  if (sunKeys) {
    const to = (az: string, el: string) => [az, el] as const;
    const turns = [to(`${scene}.lightAzimuth`, `${scene}.lightElevation`), ...(water ? [to(`${water}.lightAzimuth`, `${water}.lightElevation`)] : []), ...(clouds ? [to(`${clouds}.sunAzimuth`, `${clouds}.sunHeight`)] : [])];
    animate(b, 'sun_path', clipSeconds, [0, 1].map((axis) => ({ to: turns.map((t) => t[axis]), keys: sunKeys.map(([at, v]) => [at, clamp(v[axis], axis ? -10 : -180, axis ? 90 : 180)] as [number, number]) })), 'smooth');
  }
  animateOne(b, 'sun_strength', clipSeconds, keys?.sunStrength, [`${scene}.sun`], (v) => clamp(v, 0, 1));
  if (keys?.sunColor) animateColor(b, 'sun_color', clipSeconds, keys.sunColor, [`${scene}.sunColor`]);
  animateOne(b, 'ambient_light', clipSeconds, keys?.ambient, [`${scene}.ambient`], (v) => clamp(v, 0, 1));
  const skyNode = clouds ?? sky;
  if (skyNode) animateOne(b, 'sky_brightness', clipSeconds, keys?.skyBrightness, [`${skyNode}.brightness`], (v) => clamp(v, 0, clouds ? 3 : 8));
  for (const id of [...things, ...(water ? [water] : []), ...loose]) wire(`${id}.model -> ${scene}.models`);
  if (sky) wire(`${sky}.sky -> ${scene}.sky`);
  wire(`${camId}.camera -> ${scene}.camera`);
  if (input.water === 'pour') {
    const box = boxOf(standing.flatMap((t) => t.parts)) ?? frame;
    const water = addNode(b, 'water', 'liquid-3d', { ...rainParams({ min: toScene(world, box.min), max: toScene(world, box.max) }), start: 'pour', look: 'water', quality: 'phone', amount: 0.6 }).id;
    for (const m of things) wire(`${m}.model -> ${water}.things`);
    wire(`${water}.model -> ${scene}.models`);
  }

  // the picture chain
  let image = `${scene}.image`;
  if (clouds || (behindColors && !painted)) {
    const colors = (behindColors ?? []).map(hexRgb);
    const two = (c: number[][]) => (c.length > 1 ? c : [c[0], c[0]]);
    const m = addNode(b, 'behind', 'merge').id;
    let behind: string;
    // with the psx style the background is as small as the scene's picture, so the chain after it stays small
    if (!clouds) behind = gradients(b, 'backdrop', clipSeconds, keys?.backdrop, { colors: two(colors) }, (c) => two(c.map(hexRgb)), style ? image : null);
    else {
      behind = `${clouds}.image`;
      if (keys?.backdrop) b.warnings.push('backdrop: with clouds its colours do not change over time (the first key is used)');
      if (style) {
        const small = addNode(b, 'clouds_small', 'resize', { mode: 'height', height: style.lines }).id;
        wire(`${behind} -> ${small}.image`);
        behind = `${small}.image`;
      }
    }
    wire(`${behind} -> ${m}.background`);
    wire(`${image} -> ${m}.foreground`);
    image = `${m}.image`;
  }
  if (input.haze !== undefined) {
    const h = typeof input.haze === 'number' ? { amount: input.haze } : input.haze;
    const fog = addNode(b, 'haze', 'fog-3d', { look: 'custom', density: r4(clamp((h.amount ?? 0.4) * 0.8, 0, 3)), height: 6, patchiness: 0.2, shafts: 0, ...(h.color ? { color: h.color } : {}), ...(h.from !== undefined ? { startDistance: r4(clamp(h.from * world.k, 0, 50)) } : {}) }).id;
    wire(`${image} -> ${fog}.picture`);
    wire(`${scene}.depth -> ${fog}.depth`);
    wire(`${camId}.camera -> ${fog}.camera`);
    animateOne(b, 'haze_amount', clipSeconds, keys?.hazeAmount, [`${fog}.density`], (v) => clamp(v * 0.8, 0, 3));
    if (keys?.hazeColor) animateColor(b, 'haze_color', clipSeconds, keys.hazeColor, [`${fog}.color`]);
    image = `${fog}.image`;
  }
  const weather = input.weather === undefined ? null : typeof input.weather === 'string' ? { type: input.weather } : input.weather;
  if (weather?.type === 'snow') {
    // flakes of the usual size, fall and drift for the scene's unit; with no unit, by the size of what is framed
    const metre = (input.unit ? UNITS[input.unit] : extent / 8) * world.k;
    const far = Math.hypot(...[0, 1, 2].map((i) => position[i] - target[i]));
    const snow = addNode(b, 'snow', 'snow-3d', {
      amount: Math.round(clamp(weather.amount ?? 0.5, 0, 1) * 24000),
      size: r4(clamp(0.042 * metre * clamp(weather.size ?? 1, 0.1, 8), 0.002, 1)),
      fall: r4(clamp(0.6 * metre, 0, 5)),
      wind: r4(clamp((weather.wind ?? 0.15) * 1.2 * metre, -3, 3)),
      swirl: r4(clamp((weather.swirl ?? 0.5) * metre, 0, 2)),
      box: r4(clamp(far * 2.2, 0.5, 200)),
      ...(styleOf(input) ? { shape: 'square' } : {}),
    }).id;
    animateOne(b, 'snow_amount', clipSeconds, keys?.weather, [`${snow}.amount`], (v) => clamp(v, 0, 1) * 24000);
    wire(`${image} -> ${snow}.picture`);
    wire(`${scene}.depth -> ${snow}.depth`);
    wire(`${camId}.camera -> ${snow}.camera`);
    image = `${snow}.image`;
  }
  const rain = weather && weather.type !== 'snow' ? weather : null;
  for (const { name, def } of b.spirits) image = spiritLayer(b, name, def, image, { scene, camera: camId, world });
  const fstop = cam.fstop;
  if (fstop !== undefined && cam.blur !== undefined) b.warnings.push('camera: "fstop" sets the depth of field, "blur" is not used');
  const blur = fstop !== undefined ? 1 : (cam.blur ?? (cam.focus !== undefined ? 0.4 : 0));
  if (blur > 0 || rain) {
    const focus = typeof cam.focus === 'string' ? toScene(world, mid(startBox(cam.focus) ?? frame)) : cam.focus ? toScene(world, cam.focus) : target;
    // when the camera or the thing in focus moves, the focus follows: measure the distances over the clip
    const travels = !!eyeAt || !!aimAt || (!!cam.follow && !!watched);
    const named = typeof cam.focus === 'string' ? cam.focus : null;
    const moving = named && named !== look ? rideOfPart(named, 'focus') : named && ride ? ride : null;
    const follows = blur > 0 && (travels || !!moving);
    const apart = !!cam.focus && !(named && named === look);
    const focusAt = moving ? moving.pos : apart ? () => focus : null;
    const distances = (follows ? Array.from({ length: 17 }, (_, i) => i / 16) : [0]).map((t) => {
      const aim = ride ? ride.pos(t) : aimAt ? aimAt(t) : target;
      const eye = eyeAt ? eyeAt(t) : cam.follow && ride ? ([0, 1, 2].map((i) => position[i] + aim[i] - ride.first[i]) as V3) : position;
      const to = focusAt ? focusAt(t) : aim;
      return Math.max(0.1, Math.hypot(...[0, 1, 2].map((i) => eye[i] - to[i])));
    });
    const d = distances[0];
    let near = r4(clamp(Math.min(...distances) * 0.4, 0.05, 99));
    let far = r4(clamp(Math.max(...distances) * 2.2, near + 0.1, 200));
    const linear = { near, far };
    // a real lens: blur grows with |1 - focus distance / distance|, so the map is even in 1 / distance, out to (nearly) infinity
    const real = fstop !== undefined;
    if (real) {
      // the map begins just before the nearest part, so that Max blur is no larger than what the picture shows
      const eyes = (follows ? Array.from({ length: 17 }, (_, i) => i / 16) : [0]).map((t) => (eyeAt ? eyeAt(t) : position));
      const gaps = shown.flatMap((t) => {
        const box = boxOf(t.parts);
        if (!box) return [];
        const [a, c] = [toScene(world, box.min), toScene(world, box.max)];
        return eyes.map((e) => Math.hypot(...[0, 1, 2].map((i) => Math.max(a[i] - e[i], 0, e[i] - c[i]))));
      });
      const least = Math.min(...distances);
      near = r4(clamp(Math.min(...gaps, least * 0.8) * 0.9, least * 0.35, 99));
      far = 200;
    }
    const toMap = (s: number) => clamp(real ? (1 / s - 1 / far) / (1 / near - 1 / far) : (far - s) / (far - near), 0, 1);
    const depth = addNode(b, 'depth', 'depth-convert', { near, far, ...(real ? { disparity: true } : {}) }).id;
    wire(`${scene}.depth -> ${depth}.depth`);
    if (blur > 0) {
      let radius = blur * 30;
      if (real) {
        // the blur circle of something far behind, on the 24 mm high sensor of a full-frame camera
        const lens = 12 / Math.tan((fov * Math.PI) / 360);
        const mm = (d / world.k / UNITS[input.unit!]) * 1000;
        const circle = (lens * lens) / (fstop! * Math.max(mm - lens, lens * 0.1));
        // Max blur is reached at the end of the map that lies farther from the focus
        const at = toMap(d);
        radius = ((circle / 2 / 24) * project.height * Math.max(at, 1 - at)) / Math.max((1 / d - 1 / far) / (1 / near - 1 / far), 1e-3);
        if (radius > 300) b.warnings.push('camera.fstop: more blur than Defocus can draw; capped');
      }
      const lb = addNode(b, 'defocus', 'lens-blur', { radius: r4(clamp(radius, 0, 300)), focus: r4(toMap(d)), range: real ? 0 : 0.08 }).id;
      wire(`${image} -> ${lb}.image`);
      wire(`${depth}.depth -> ${lb}.depth`);
      image = `${lb}.image`;
      if (follows) {
        // Focus distance, near..far -> 1..0 (Depth Convert's white is near), into Focal distance
        const on = moving?.id ?? (apart ? followNodes(b, 'focus', [focus, [focus[0], focus[1], r4(focus[2] + 0.001)]], 1, false, { ...RIDE_DEFAULTS, mode: 'once' }).id : null);
        if (on) wire(`${on}.motion -> ${camId}.focusOn`);
        const map = addNode(b, 'focus_map', 'remap', real ? { fromMin: r4(1 / far), fromMax: r4(1 / near), toMin: 0, toMax: 1 } : { fromMin: near, fromMax: far, toMin: 1, toMax: 0 }).id;
        if (real) {
          const inv = addNode(b, 'focus_inverse', 'math', { op: 'divide', a: 1 }).id;
          wire(`${camId}.focusDistance -> ${inv}.b`);
          wire(`${inv}.value -> ${map}.value`);
        } else wire(`${camId}.focusDistance -> ${map}.value`);
        wire(`${map}.value -> ${lb}.focus`);
      }
    }
    if (rain) {
      // thin, half clear streaks that catch the lamps' light; rings on the wet ground
      const wet = Object.values(input.parts).some((x) => x.wet !== undefined);
      const angle = clamp(rain.angle ?? 6, -28, 28);
      const splash = typeof rain.splashes === 'number' ? clamp(rain.splashes, 0, 1) : rain.splashes === false ? 0 : 0.6;
      const r = addNode(b, 'rain', 'rain-on-depth', {
        amount: Math.round(clamp(rain.amount ?? 0.5, 0, 1) * 8000),
        size: r4(clamp(rain.size ?? 1.4, 0.5, 16)),
        wind: r4(clamp(Math.tan((angle * Math.PI) / 180) * 1.89, -1, 1)),
        splash: r4(splash),
        splashDetail: 1,
        streak: 1.6,
        opacity: 0.6,
        lit: 0.85,
        ...(wet ? { rings: 0.8 } : {}),
      }).id;
      animateOne(b, 'rain_amount', clipSeconds, keys?.weather, [`${r}.amount`], (v) => clamp(v, 0, 1) * 8000);
      wire(`${image} -> ${r}.image`);
      // the rain falls by even distances
      let fall = depth;
      if (real) {
        fall = addNode(b, 'rain_depth', 'depth-convert', linear).id;
        wire(`${scene}.depth -> ${fall}.depth`);
      }
      wire(`${fall}.depth -> ${r}.depth`);
      image = `${r}.image`;
    }
  }
  const finish = input.finish ?? {};
  const step = (id: string, type: string, params: Record<string, unknown>) => {
    const n = addNode(b, id, type, params).id;
    wire(`${image} -> ${n}.image`);
    image = `${n}.image`;
  };
  // the shutter: the whole chain above is drawn at several moments inside it (stills stay as sharp as they are)
  if (finish.motionBlur) step('motion_blur', 'motion-blur', { method: 'exact', shutter: Math.round(clamp(finish.motionBlur, 0, 1) * 360), samples: Math.round(8 + clamp(finish.motionBlur, 0, 1) * 16) });
  if (finish.bloom) step('bloom', 'bloom', { intensity: r4(clamp(finish.bloom * 2.5, 0, 4)) });
  if (finish.exposure || b.keyed?.exposure) {
    step('exposure', 'exposure', { stops: clamp(finish.exposure ?? 0, -8, 8) });
    animateOne(b, 'exposure_keys', project.duration, b.keyed?.exposure, [`${image.split('.')[0]}.stops`], (v) => clamp(v, -8, 8));
  }
  if (finish.grain) step('grain', 'grain', { amount: clamp(finish.grain, 0, 1) });
  if (style) {
    // the colors last, on the small picture (so the pattern is one per pixel), then up to the asked size with hard edges
    step('colors', 'dither', { mode: 'bits', bits: style.bits, algorithm: 'bayer-4', strength: style.dither });
    step('upscale', 'resize', { mode: 'exact', width: project.width, height: project.height, filter: 'nearest' });
  }

  const viewAt = (seconds: number) => {
    if (shotAt) return shotAt(seconds);
    const t = clamp(seconds / clipSeconds, 0, 1);
    const aim = (ride ? ride.pos(t) : aimAt ? aimAt(t) : target) as V3;
    const eye = eyeAt ? eyeAt(t) : cam.follow && ride ? ([0, 1, 2].map((i) => position[i] + aim[i] - ride!.first[i]) as V3) : position;
    return { position: eye, target: aim, fov };
  };
  const moved = (name: string, seconds: number): V3 => {
    const on = rideInScene(name);
    if (!on) return [0, 0, 0];
    const [a, c] = [on.pos(0), on.pos(clamp(seconds / clipSeconds, 0, 1))];
    return [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  };
  return { image, camera: { position, target, fov }, world, sceneNode: scene, view: viewAt, moved };
}

const fmt = (v: number) => String(Number(v.toFixed(Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 1 ? 1 : 3)) || 0);
const triple = (v: Vec3 | V3) => v.map(fmt).join(' ');

/** Null when some of the box is inside the picture, else how far out it is (in the caller's unit) and to which side. */
function outOfView(box: Box, stage: Stage, aspect: number): string | null {
  const { position, target, fov } = stage.camera;
  const lo = toScene(stage.world, box.min);
  const hi = toScene(stage.world, box.max);
  const norm = (v: number[]) => v.map((x) => x / (Math.hypot(...v) || 1));
  const f = norm([0, 1, 2].map((i) => target[i] - position[i]));
  const right = norm([f[2], 0, -f[0]]);
  const up = [f[1] * right[2] - f[2] * right[1], f[2] * right[0] - f[0] * right[2], f[0] * right[1] - f[1] * right[0]];
  const tan = Math.tan((fov * Math.PI) / 360);
  // for each side, how far beyond it the nearest corner is; negative: something is inside that side
  const beyond = { 'to the left of': Infinity, 'to the right of': Infinity, below: Infinity, above: Infinity };
  let front = false;
  let back = Infinity;
  for (let c = 0; c < 8; c++) {
    const p = [c & 1 ? hi[0] : lo[0], c & 2 ? hi[1] : lo[1], c & 4 ? hi[2] : lo[2]].map((v, i) => v - position[i]);
    const z = p[0] * f[0] + p[1] * f[1] + p[2] * f[2];
    if (z <= 0) {
      back = Math.min(back, -z);
      continue;
    }
    front = true;
    const x = p[0] * right[0] + p[1] * right[1] + p[2] * right[2];
    const y = p[0] * up[0] + p[1] * up[1] + p[2] * up[2];
    beyond['to the left of'] = Math.min(beyond['to the left of'], -x - z * tan * aspect);
    beyond['to the right of'] = Math.min(beyond['to the right of'], x - z * tan * aspect);
    beyond.below = Math.min(beyond.below, -y - z * tan);
    beyond.above = Math.min(beyond.above, y - z * tan);
  }
  if (!front) return `${fmt(back / stage.world.k)} behind the camera`;
  const out = Object.entries(beyond)
    .filter(([, d]) => d > 0)
    .map(([side, d]) => `${fmt(d / stage.world.k)} ${side}`);
  return out.length ? `${out.join(' and ')} the picture` : null;
}

/** Sizes and places in the caller's unit, and what looks wrong. */
export function report(b: Build, tops: Built[], stage: Stage, aspect: number): string[] {
  const lines: string[] = ['Parts in your unit (size; min .. max after placing, at the start):'];
  const warn: string[] = [];
  for (const t of tops) {
    if (t.hidden) continue;
    const box = boxOf(t.parts);
    if (!box) {
      lines.push(`- ${t.name}: nothing placed`);
      warn.push(`${t.name}: nothing under any of its ${t.asked} copies`);
      continue;
    }
    const size = [0, 1, 2].map((i) => box.max[i] - box.min[i]) as V3;
    const count = t.asked > 1 || t.placed !== t.asked ? `${t.placed} of ${t.asked} placed; ` : '';
    const terrain = b.input.parts[t.name]?.terrain;
    const sea = terrain?.steps?.some((s) => s[0] === 'coastline') ? `; sea level at y ${fmt(((b.input.parts[t.name].at ?? [0, 0, 0]) as V3)[1])}` : '';
    lines.push(`- ${t.name}: ${size.map(fmt).join(' x ')}; ${count}${triple(box.min)} .. ${triple(box.max)}${t.estimated ? ' (estimated: not measured here)' : ''}${sea}`);
    if (t.placed < t.asked) warn.push(`${t.name}: nothing under ${t.asked - t.placed} of ${t.asked} copies (off "${t.on}", too steep, or too low)`);
    if (t.raised) warn.push(`${t.name}: ${t.raised > 0 ? `floats ${fmt(t.raised)} above` : `sinks ${fmt(-t.raised)} into`} "${t.on}"`);
    const away = !b.input.camera?.move && !b.input.camera?.follow && !(b.input.camera?.to as { keys?: unknown } | undefined)?.keys && !b.input.cameras ? outOfView(box, stage, aspect) : null;
    if (away) warn.push(`${t.name}: outside the camera's view, ${away}`);
  }
  for (const [name, l] of Object.entries(b.lights)) {
    if (l.in || !l.aim || (l.kind ?? 'point') === 'point') continue;
    const dir = [0, 1, 2].map((i) => l.aim![i] - l.at[i]);
    const len = Math.hypot(...dir) || 1;
    const half = ((l.kind === 'spot' ? (l.cone ?? 50) / 2 : 80) * Math.PI) / 180;
    const hits = tops.some((t) => {
      const box = !t.hidden && boxOf(t.parts);
      if (!box) return false;
      const to = [0, 1, 2].map((i) => clamp(l.at[i] + (dir[i] / len) * Math.hypot(...[0, 1, 2].map((k) => mid(box)[k] - l.at[k])), box.min[i], box.max[i]) - l.at[i]);
      const d = Math.hypot(...to);
      return d < 1e-9 || (to[0] * dir[0] + to[1] * dir[1] + to[2] * dir[2]) / (d * len) >= Math.cos(half);
    });
    if (!hits) warn.push(`lights.${name}: aimed away from every part`);
  }
  // how fast it really is
  if (b.input.unit) {
    for (const [name, r] of b.rides) {
      if (r.params.ease !== 'gravity' || (r.params.mode !== 'once' && !r.value.closed)) continue;
      const run = realRun(r.value, r.params);
      const go = Math.max(1e-3, (r.params.stopAt > 0 ? r.params.stopAt : r.seconds) - r.params.wait);
      const what = `${name}: ${fmt(run.seconds)} s ${r.value.closed ? 'a lap' : 'down the path'} at real speed`;
      if (r.params.timing !== 'real') lines.push(`- ${what}, the clip shows it at ${fmt((run.seconds * (r.value.closed ? r.params.laps : 1)) / go)}x (give path.speed "real" or a number for true gravity)`);
      else {
        const shown = (go * r.params.speed) / Math.max(run.seconds, 1e-9);
        lines.push(`- ${what}, shown at ${fmt(r.params.speed)}x: ${r.value.closed ? `${fmt(shown)} laps in the clip` : shown < 1 ? `the clip shows the first ${Math.round(shown * 100)}% of that time (make "seconds" longer or "speed" higher)` : `there after ${fmt(run.seconds / r.params.speed + r.params.wait)} s`}`);
      }
    }
  }
  return [...lines, ...[...b.warnings, ...warn].map((w) => `! ${w}`)];
}
