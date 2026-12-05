/**
 * Ready-made human moves (stand, walk, jog, jump, punch, sit, dance ...) as BODY POSE data: 33 BlazePose points per frame, in metres,
 * hip-centred, RSMPS axes (+x right, +y up, +z toward the camera). That is exactly what the Body Pose (camera mocap) node outputs, so a
 * move plugs into a 3D Character's "Body pose" input and the existing retargeting (lib/character-retarget.ts) turns it into bone
 * rotations for any rig.
 *
 * WHERE THE MOVES COME FROM. The Quaternius "Universal Animation Library" (Standard), CC0 1.0, converted by scripts/animations/convert.ts
 * into `public/animations/quaternius-ual.json` (the index) and `quaternius-ual.bin` (Int16 millimetres, FRAME_VALUES values per frame:
 * 33 points x xyz, then the hips lift). `CLIP_SOURCES` below is the one list of moves (the converter reads it too). Only "Wave hello"
 * is still made here from joint angles (the library has no wave).
 *
 * ORIENTATION / MIRROR. 3D Character defaults to Mirror ON (like a selfie): the character's LEFT limbs read the picture's RIGHT-hand
 * landmarks with x negated (see `bodyPoints`). The moves are therefore STORED the way a person facing the camera would be filmed: a
 * move authored as "the character's left arm swings" is saved under the right-arm landmarks (index swapped, x negated). With the
 * default Mirror the character's own left arm then does it, and the character faces +z, toward the camera. With Mirror off the
 * left and right are swapped. `toStored` is the one place that does the conversion; every move is authored in the character's own
 * frame (faces +z, its left at +x).
 *
 * HEIGHT. The points are hip-CENTRED, so they carry no height by themselves. Each frame of a converted move also has `hipsLift`: how
 * many metres the hips are above (+) or below (-) their height in the rig's rest pose. 3D Character moves the whole body by it, so a
 * crouch, a kneel, a roll or the dip before a jump really lowers the body. The jump height itself belongs to whatever moves the
 * character (a Walker's Motion).
 */
import type { BodyPerson } from '../types';

export interface AnimClip {
  id: string;
  name: string;
  group: string;
  /** Plays over and over (true) or plays once and holds its last frame (false). */
  loop: boolean;
  fps: number;
  frames: number;
  /** frames * 33 * 3 values: x, y, z of point i of frame f at ((f * 33) + i) * 3. Stored mirror-ready, see the file comment. */
  points: Float32Array;
  /** Optional frames * 33 values, 0..1. Missing = every point is fully visible. */
  visibility?: Float32Array;
  /** Optional frames values: metres the hips are above their rest height (see the file comment). Missing = 0. */
  lift?: Float32Array;
}

export interface ClipInfo {
  id: string;
  name: string;
  group: string;
  loop: boolean;
}

type V3 = [number, number, number];
const TAU = Math.PI * 2;
const D = Math.PI / 180;
const POINTS = 33;
const FPS = 30;

// ---- authoring: a small figure with joint angles -> 33 points ------------------------------------------------------

const rotX = (v: V3, a: number): V3 => [v[0], v[1] * Math.cos(a) - v[2] * Math.sin(a), v[1] * Math.sin(a) + v[2] * Math.cos(a)];
const rotY = (v: V3, a: number): V3 => [v[0] * Math.cos(a) + v[2] * Math.sin(a), v[1], -v[0] * Math.sin(a) + v[2] * Math.cos(a)];
const rotZ = (v: V3, a: number): V3 => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]];
const addv = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scl = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dotv = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Mannequin proportions (lib/character-mannequin.ts), relative to the hip joints' height (y = 0.92). */
const SIZE = {
  hipX: 0.085,
  thigh: 0.42,
  shin: 0.41,
  shoulderX: 0.19,
  shoulderY: 0.48,
  upperArm: 0.29,
  foreArm: 0.26,
  neckY: 0.54,
  foot: 0.2,
};

/** One side's angles, radians. Forward = toward +z. */
interface Side {
  /** Thigh swings forward (+) or back (-). */
  hip: number;
  /** Thigh goes out to the side (+). */
  hipOut: number;
  /** Knee bends (shin goes back relative to the thigh), 0 = straight. */
  knee: number;
  /** Absolute pitch of the foot: + toes up, - toes down, -0.2 = flat on the floor. */
  foot: number;
  /** Upper arm swings forward (+) or back (-); 90 degrees = straight ahead, 180 = straight up. */
  arm: number;
  /** Upper arm goes out to the side (+), 90 degrees = level with the shoulder. */
  armOut: number;
  /** Elbow bend, 0 = straight. */
  elbow: number;
  /** The forearm bends toward this direction (default: forward). */
  bendTo: V3;
}
interface Figure {
  pelvisYaw: number;
  pelvisRoll: number;
  /** Torso leans forward (+). */
  lean: number;
  /** Torso turns about its own up axis, relative to the pelvis. */
  twist: number;
  /** Torso bends to its side (+ = toward its left, +x). */
  side: number;
  headYaw: number;
  headPitch: number;
  /** The shoulders rise (+) by this many metres (breathing). */
  shrug: number;
  L: Side;
  R: Side;
}

const FRONT: V3 = [0, 0, 1];
const flatSide = (): Side => ({ hip: 0, hipOut: 0.03, knee: 0.05, foot: -0.2, arm: 0, armOut: 12 * D, elbow: 10 * D, bendTo: FRONT });
const neutral = (): Figure => ({ pelvisYaw: 0, pelvisRoll: 0, lean: 0, twist: 0, side: 0, headYaw: 0, headPitch: 0, shrug: 0, L: flatSide(), R: flatSide() });

/** Joint angles -> the 33 points in the character's own frame (faces +z, its left at +x). */
function figurePoints(f: Figure): V3[] {
  const pel = (v: V3): V3 => rotY(rotZ(v, f.pelvisRoll), f.pelvisYaw);
  const tor = (v: V3): V3 => pel(rotX(rotZ(rotY(v, f.twist), f.side), f.lean));
  const P: V3[] = Array.from({ length: POINTS }, () => [0, 0, 0] as V3);
  const set = (i: number, v: V3) => (P[i] = v);

  // torso and head
  const neck: V3 = [0, SIZE.neckY, 0];
  const head = (v: V3): V3 => {
    const rel: V3 = [v[0], v[1] - SIZE.neckY, v[2]];
    return tor(addv(neck, rotX(rotY(rel, f.headYaw), f.headPitch)));
  };
  set(0, head([0, 0.7, 0.095])); // nose
  set(1, head([0.03, 0.725, 0.08])); set(2, head([0.035, 0.725, 0.085])); set(3, head([0.04, 0.725, 0.08])); // left eye
  set(4, head([-0.03, 0.725, 0.08])); set(5, head([-0.035, 0.725, 0.085])); set(6, head([-0.04, 0.725, 0.08])); // right eye
  set(7, head([0.09, 0.72, -0.01])); set(8, head([-0.09, 0.72, -0.01])); // ears
  set(9, head([0.025, 0.665, 0.08])); set(10, head([-0.025, 0.665, 0.08])); // mouth
  const rise = f.shrug;
  for (const [s, shoulder, elbowI, wristI, pinky, index, thumb, sd] of [
    [1, 11, 13, 15, 17, 19, 21, f.L],
    [-1, 12, 14, 16, 18, 20, 22, f.R],
  ] as [number, number, number, number, number, number, number, Side][]) {
    const sh = tor([SIZE.shoulderX * s, SIZE.shoulderY + rise, 0]);
    // upper arm: swing forward about X, then out to the side about Z (for the right side the sign flips)
    const swung = rotX([0, -1, 0], -sd.arm);
    const out = rotZ(swung, sd.armOut * s);
    const u = unit(tor(out));
    const el = addv(sh, scl(u, SIZE.upperArm));
    // forearm: the upper arm direction turned toward `bendTo` by the elbow angle
    const b0 = tor(sd.bendTo);
    const perp = unit(addv(b0, scl(u, -dotv(b0, u))));
    const fore = unit(addv(scl(u, Math.cos(sd.elbow)), scl(perp, Math.sin(sd.elbow))));
    const wr = addv(el, scl(fore, SIZE.foreArm));
    set(shoulder, sh);
    set(elbowI, el);
    set(wristI, wr);
    // hand points on along the forearm: index and pinky a little to either side, thumb toward the body
    const sv: V3 = [s, 0, 0];
    const lat = addv(sv, scl(fore, -dotv(sv, fore)));
    const side = Math.hypot(lat[0], lat[1], lat[2]) > 0.2 ? unit(lat) : ([0, 0, 1] as V3);
    set(pinky, addv(wr, addv(scl(fore, 0.07), scl(side, 0.012))));
    set(index, addv(wr, addv(scl(fore, 0.09), scl(side, -0.012))));
    set(thumb, addv(wr, addv(scl(fore, 0.05), scl(side, -0.03))));
  }
  // hips and legs
  for (const [s, hipI, kneeI, ankleI, heelI, toeI, sd] of [
    [1, 23, 25, 27, 29, 31, f.L],
    [-1, 24, 26, 28, 30, 32, f.R],
  ] as [number, number, number, number, number, number, Side][]) {
    const hp = pel([SIZE.hipX * s, 0, 0]);
    const thighDir = unit(pel(rotZ(rotX([0, -1, 0], -sd.hip), sd.hipOut * s)));
    const kn = addv(hp, scl(thighDir, SIZE.thigh));
    const shinAng = sd.hip - sd.knee;
    const shinDir = unit(pel(rotZ(rotX([0, -1, 0], -shinAng), sd.hipOut * s * 0.5)));
    const an = addv(kn, scl(shinDir, SIZE.shin));
    const footDir = unit(pel([0, Math.sin(sd.foot), Math.cos(sd.foot)]));
    set(hipI, hp);
    set(kneeI, kn);
    set(ankleI, an);
    set(toeI, addv(an, scl(footDir, SIZE.foot)));
    set(heelI, addv(an, addv(scl(footDir, -0.06), [0, -0.04, 0])));
  }
  return P;
}
/** Authored points (character frame) -> stored points (mirror-ready, see the file comment). */
const SWAP: number[] = Array.from({ length: POINTS }, (_, i) => i);
for (const [a, b] of [[1, 4], [2, 5], [3, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22], [23, 24], [25, 26], [27, 28], [29, 30], [31, 32]]) {
  SWAP[a] = b;
  SWAP[b] = a;
}
/** Exported so tests and tools can build a frame the same way. */
export function toStored(authored: V3[]): V3[] {
  const out: V3[] = new Array(POINTS);
  for (let i = 0; i < POINTS; i++) out[SWAP[i]] = [-authored[i][0], authored[i][1], authored[i][2]];
  return out;
}
/** A figure from joint angles (radians) -> stored points. For tests and tools. */
export function figureToStored(edit: (f: Figure) => void): V3[] {
  const f = neutral();
  edit(f);
  return toStored(figurePoints(f));
}

// ---- the one procedural move: waving ----------------------------------------------------------------------------------

/** Figure -> baked clip; only "Wave hello" is still made this way. */
interface Recipe {
  name: string;
  group: string;
  loop: boolean;
  /** Seconds. A looping move's last frame is NOT stored (it equals the first). */
  seconds: number;
  pose(t: number): Figure;
}

const idlePose = (t: number): Figure => {
  const f = neutral();
  const br = Math.sin((TAU * t) / 4); // breathing, one breath per 4 s
  const sway = Math.sin((TAU * t) / 4 + 0.6);
  f.shrug = 0.006 * br;
  f.lean = (0.8 + 0.9 * br) * D;
  f.pelvisRoll = 1.6 * D * sway;
  f.side = -1.2 * D * sway;
  f.headYaw = 4 * D * Math.sin((TAU * t) / 4 * 0.5 + 1);
  f.headPitch = 1.5 * D * br - 1 * D;
  f.L.knee = (5 + 3 * Math.max(0, sway)) * D;
  f.R.knee = (5 + 3 * Math.max(0, -sway)) * D;
  f.L.hipOut = 0.05; f.R.hipOut = 0.05;
  for (const s of [f.L, f.R]) {
    s.armOut = (11 + 2 * br) * D;
    s.arm = 2 * D * br;
    s.elbow = 12 * D;
  }
  return f;
};

const wavePose = (t: number): Figure => {
  const f = idlePose(t);
  const c = Math.sin(TAU * 2 * t); // two waves a second
  const ramp = Math.min(1, t / 0.35); // the arm comes up in the first third of a second ...
  const ease = ramp * ramp * (3 - 2 * ramp);
  f.R.armOut = (12 + 82 * ease) * D;
  f.R.arm = 6 * D * ease;
  f.R.bendTo = unit([0, 1, 0.12]);
  f.R.elbow = (14 * (1 - ease) + (88 + 22 * c) * ease) * D;
  f.headYaw = -6 * D * ease;
  f.side = f.side + 3 * D * ease;
  return f;
};


const RECIPES: Record<string, Recipe> = {
  wave: { name: 'Wave hello', group: 'Fun', loop: true, seconds: 2, pose: wavePose },
};

// ---- the list of moves --------------------------------------------------------------------------------------------------

export interface ClipSource {
  /** The id saved in graphs. Keep ids stable: renaming one breaks saved graphs that use it. */
  id: string;
  /** The animation's name inside the Quaternius file (null: made here). */
  source: string | null;
  name: string;
  group: string;
  loop: boolean;
}
const move = (id: string, source: string | null, name: string, group: string, loop = true): ClipSource => ({ id, source, name, group, loop });

/**
 * Every move the library has, in menu order. The ids 'idle', 'walk', 'run' (a jog), 'jump', 'fall' (in the air), 'dance' and 'wave'
 * are the ones graphs saved with the first, hand-made library already use; 'jump' is the take-off and 'fall' the in-the-air loop.
 * (Quaternius' Roll_RM and Sword_Attack_RM are the same moves as Roll and Sword_Attack once the body is hip-centred, so they are not listed.)
 */
export const CLIP_SOURCES: ClipSource[] = [
  move('idle', 'Idle_Loop', 'Stand still', 'Stand'),
  move('idle-talking', 'Idle_Talking_Loop', 'Stand and talk', 'Stand'),
  move('torch', 'Idle_Torch_Loop', 'Hold a torch', 'Stand'),
  move('crouch-idle', 'Crouch_Idle_Loop', 'Crouch', 'Stand'),
  move('walk', 'Walk_Loop', 'Walk', 'Move'),
  move('walk-formal', 'Walk_Formal_Loop', 'Formal walk', 'Move'),
  move('run', 'Jog_Fwd_Loop', 'Jog', 'Move'),
  move('sprint', 'Sprint_Loop', 'Sprint', 'Move'),
  move('crouch-walk', 'Crouch_Fwd_Loop', 'Crouch walk', 'Move'),
  move('swim', 'Swim_Fwd_Loop', 'Swim', 'Move'),
  move('swim-idle', 'Swim_Idle_Loop', 'Float in water', 'Move'),
  move('jump', 'Jump_Start', 'Jump: take off', 'Jump', false),
  move('fall', 'Jump_Loop', 'Jump: in the air', 'Jump'),
  move('jump-land', 'Jump_Land', 'Jump: landing', 'Jump', false),
  move('roll', 'Roll', 'Roll', 'Jump', false),
  move('punch-jab', 'Punch_Jab', 'Punch: jab', 'Fight', false),
  move('punch-cross', 'Punch_Cross', 'Punch: cross', 'Fight', false),
  move('punch-ready', 'Punch_Enter', 'Get ready to punch', 'Fight', false),
  move('sword-idle', 'Sword_Idle', 'Hold a sword', 'Fight'),
  move('sword-attack', 'Sword_Attack', 'Sword attack', 'Fight', false),
  move('spell-ready', 'Spell_Simple_Enter', 'Spell: raise hand', 'Fight', false),
  move('spell-idle', 'Spell_Simple_Idle_Loop', 'Spell: hold', 'Fight'),
  move('spell-cast', 'Spell_Simple_Shoot', 'Spell: cast', 'Fight', false),
  move('spell-end', 'Spell_Simple_Exit', 'Spell: lower hand', 'Fight', false),
  move('pistol-idle', 'Pistol_Idle_Loop', 'Hold a pistol', 'Fight'),
  move('pistol-aim-up', 'Pistol_Aim_Up', 'Aim pistol up', 'Fight', false),
  move('pistol-aim', 'Pistol_Aim_Neutral', 'Aim pistol ahead', 'Fight', false),
  move('pistol-aim-down', 'Pistol_Aim_Down', 'Aim pistol down', 'Fight', false),
  move('pistol-shoot', 'Pistol_Shoot', 'Shoot pistol', 'Fight', false),
  move('pistol-reload', 'Pistol_Reload', 'Reload pistol', 'Fight', false),
  move('sit-down', 'Sitting_Enter', 'Sit down', 'Sit', false),
  move('sit-idle', 'Sitting_Idle_Loop', 'Sit', 'Sit'),
  move('sit-talking', 'Sitting_Talking_Loop', 'Sit and talk', 'Sit'),
  move('sit-up', 'Sitting_Exit', 'Stand up from sitting', 'Sit', false),
  move('pick-up', 'PickUp_Table', 'Pick up from a table', 'Actions', false),
  move('push', 'Push_Loop', 'Push', 'Actions'),
  move('interact', 'Interact', 'Press or open', 'Actions', false),
  move('fixing', 'Fixing_Kneeling', 'Fix something, kneeling', 'Actions', false),
  move('driving', 'Driving_Loop', 'Drive', 'Actions'),
  move('hit-chest', 'Hit_Chest', 'Hit in the chest', 'Reactions', false),
  move('hit-head', 'Hit_Head', 'Hit in the head', 'Reactions', false),
  move('death', 'Death01', 'Fall down', 'Reactions', false),
  move('dance', 'Dance_Loop', 'Dance', 'Fun'),
  move('wave', null, RECIPES.wave.name, RECIPES.wave.group, true),
];

export const CLIP_LIST: ClipInfo[] = CLIP_SOURCES.map((c) => ({ id: c.id, name: c.name, group: c.group, loop: c.loop }));

// ---- the data file -------------------------------------------------------------------------------------------------------

/** Values per frame in the data file: 33 points x (x, y, z), then the hips lift. */
export const FRAME_VALUES = POINTS * 3 + 1;
/** The data file stores whole millimetres. */
export const DATA_UNIT_PER_METRE = 1000;
const DATA_JSON = 'animations/quaternius-ual.json';
const DATA_BIN = 'animations/quaternius-ual.bin';

interface DataIndex {
  clips: { id: string; loop: boolean; fps: number; frames: number; offset: number }[];
}
interface DataFile {
  index: DataIndex;
  values: Int16Array;
}

/** Where the data file's bytes come from. The default reads them next to the page (browser, desktop and phone apps) or from public/ (tests). */
export type AnimDataSource = (file: string) => Promise<ArrayBuffer>;

async function defaultSource(file: string): Promise<ArrayBuffer> {
  const base = typeof document !== 'undefined' ? document.baseURI : typeof self !== 'undefined' && self.location ? self.location.href : null;
  let failure: unknown = null;
  if (base && /^(https?|file|app|capacitor|tauri):/.test(base)) {
    try {
      const res = await fetch(new URL(file, base).href);
      if (res.ok) return await res.arrayBuffer();
      failure = new Error(`The moves could not be loaded (${res.status}).`);
    } catch (e) {
      failure = e;
    }
  }
  if (typeof process !== 'undefined' && process.versions?.node) {
    // Node (tests, the command line): read the file from public/. The specifier is built at run time so browser builds never see it.
    const fs = 'node:fs/promises';
    const { readFile } = (await import(/* @vite-ignore */ fs)) as typeof import('node:fs/promises');
    const buf = await readFile(new URL(`../../../public/${file}`, import.meta.url));
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  }
  throw failure instanceof Error ? failure : new Error('The moves could not be loaded.');
}

let source: AnimDataSource = defaultSource;
let dataFile: Promise<DataFile> | null = null;
/** For tests and special hosts: read the data file from somewhere else. Forgets what was loaded. */
export function setAnimDataSource(s: AnimDataSource | null): void {
  source = s ?? defaultSource;
  dataFile = null;
  cache.clear();
  done.clear();
}

function loadData(): Promise<DataFile> {
  if (!dataFile) {
    dataFile = Promise.all([source(DATA_JSON), source(DATA_BIN)]).then(([j, b]) => {
      const index = JSON.parse(new TextDecoder().decode(j)) as DataIndex;
      // the Int16 view needs an even byte offset and length, which a whole file always has
      return { index, values: new Int16Array(b, 0, Math.floor(b.byteLength / 2)) };
    });
    dataFile.catch(() => (dataFile = null));
  }
  return dataFile;
}

// ---- clips ---------------------------------------------------------------------------------------------------------------

function bake(id: string, r: Recipe): AnimClip {
  const frames = Math.round(r.seconds * FPS) + (r.loop ? 0 : 1);
  const points = new Float32Array(frames * POINTS * 3);
  for (let fr = 0; fr < frames; fr++) {
    const stored = toStored(figurePoints(r.pose(fr / FPS)));
    for (let i = 0; i < POINTS; i++) points.set(stored[i], (fr * POINTS + i) * 3);
  }
  return { id, name: r.name, group: r.group, loop: r.loop, fps: FPS, frames, points };
}

const cache = new Map<string, Promise<AnimClip>>();
const done = new Map<string, AnimClip>();

/** One move out of the data file: slice its frames, turn millimetres into metres. */
async function loadExternalClip(id: string, info: ClipInfo): Promise<AnimClip> {
  const { index, values } = await loadData();
  const e = index.clips.find((c) => c.id === id);
  if (!e) throw new Error(`The move "${info.name}" is missing from the moves file.`);
  const points = new Float32Array(e.frames * POINTS * 3);
  const lift = new Float32Array(e.frames);
  const k = 1 / DATA_UNIT_PER_METRE;
  for (let f = 0; f < e.frames; f++) {
    const o = e.offset + f * FRAME_VALUES;
    for (let i = 0; i < POINTS * 3; i++) points[f * POINTS * 3 + i] = values[o + i] * k;
    lift[f] = values[o + POINTS * 3] * k;
  }
  return { id, name: info.name, group: info.group, loop: e.loop, fps: e.fps, frames: e.frames, points, lift };
}

/** One move by id (loaded once, then kept). Rejects for an id that is not in the library. */
export function loadClip(id: string): Promise<AnimClip> {
  let p = cache.get(id);
  if (!p) {
    const info = CLIP_LIST.find((c) => c.id === id);
    if (!info) return Promise.reject(new Error(`There is no move called "${id}" in the library.`));
    const r = RECIPES[id];
    p = r ? Promise.resolve(bake(id, r)) : loadExternalClip(id, info);
    cache.set(id, p);
    p.then((c) => done.set(id, c), () => cache.delete(id));
  }
  return p;
}

/** The move when it is already loaded (the hand-made wave always is), else null. */
export function clipNow(id: string): AnimClip | null {
  if (!done.has(id) && RECIPES[id]) done.set(id, bake(id, RECIPES[id]));
  return done.get(id) ?? null;
}

/** How long one play of the move lasts, in seconds. */
export const clipSeconds = (c: AnimClip): number => (c.loop ? c.frames : Math.max(1, c.frames - 1)) / c.fps;

/**
 * Where in a looping walk or run cycle (0..1) the character's LEFT foot is furthest forward. Walk, jog and sprint start their cycles at
 * different places; Walk and Run uses this to keep the same foot forward when it changes from one to the other.
 */
export function stridePhase(c: AnimClip): number {
  const known = stride.get(c);
  if (known !== undefined) return known;
  // stored points are mirror-ready: the character's left ankle is stored as point 28
  let best = 0, bestZ = -Infinity;
  for (let f = 0; f < c.frames; f++) {
    const z = c.points[(f * POINTS + 28) * 3 + 2];
    if (z > bestZ) { bestZ = z; best = f; }
  }
  stride.set(c, best / c.frames);
  return best / c.frames;
}
const stride = new WeakMap<AnimClip, number>();

// ---- playing ---------------------------------------------------------------------------------------------------------------

/** Plausible picture position of a world point: the hip centre at the middle, about 0.4 of the picture per metre. */
const imageOf = (x: number, y: number): [number, number] => [0.5 + 0.4 * x, 0.55 - 0.4 * y];

/**
 * The person at `seconds` into the move (linear between frames). A looping move wraps round; a one-shot holds its last frame.
 * `opts.loop` overrides the move's own setting.
 */
export function samplePerson(clip: AnimClip, seconds: number, opts: { loop?: boolean } = {}): BodyPerson {
  const loop = opts.loop ?? clip.loop;
  const n = clip.frames;
  let pos = Math.max(0, seconds) * clip.fps;
  let i0: number, i1: number, f: number;
  if (loop) {
    pos = ((pos % n) + n) % n;
    i0 = Math.floor(pos);
    f = pos - i0;
    i1 = (i0 + 1) % n;
  } else {
    pos = Math.min(pos, n - 1);
    i0 = Math.floor(pos);
    f = pos - i0;
    i1 = Math.min(n - 1, i0 + 1);
  }
  const world: [number, number, number][] = [];
  const image: [number, number][] = [];
  const visibility: number[] = [];
  for (let i = 0; i < POINTS; i++) {
    const a = (i0 * POINTS + i) * 3, b = (i1 * POINTS + i) * 3;
    const x = clip.points[a] + (clip.points[b] - clip.points[a]) * f;
    const y = clip.points[a + 1] + (clip.points[b + 1] - clip.points[a + 1]) * f;
    const z = clip.points[a + 2] + (clip.points[b + 2] - clip.points[a + 2]) * f;
    world.push([x, y, z]);
    image.push(imageOf(x, y));
    const va = clip.visibility ? clip.visibility[i0 * POINTS + i] : 1, vb = clip.visibility ? clip.visibility[i1 * POINTS + i] : 1;
    visibility.push(va + (vb - va) * f);
  }
  const person: BodyPerson = { world, image, visibility, score: 1 };
  if (clip.lift) person.hipsLift = clip.lift[i0] + (clip.lift[i1] - clip.lift[i0]) * f;
  return person;
}

/** Blend two people: t = 0 is `a`, 1 is `b`. */
export function mixPeople(a: BodyPerson, b: BodyPerson, t: number): BodyPerson {
  const k = Math.min(1, Math.max(0, t));
  if (k === 0) return a;
  if (k === 1) return b;
  const lift = a.hipsLift === undefined && b.hipsLift === undefined ? undefined : (a.hipsLift ?? 0) + ((b.hipsLift ?? 0) - (a.hipsLift ?? 0)) * k;
  return {
    ...(lift === undefined ? {} : { hipsLift: lift }),
    world: a.world.map((p, i) => [p[0] + (b.world[i][0] - p[0]) * k, p[1] + (b.world[i][1] - p[1]) * k, p[2] + (b.world[i][2] - p[2]) * k] as [number, number, number]),
    image: a.image.map((p, i) => [p[0] + (b.image[i][0] - p[0]) * k, p[1] + (b.image[i][1] - p[1]) * k] as [number, number]),
    visibility: a.visibility.map((v, i) => v + (b.visibility[i] - v) * k),
    score: a.score + (b.score - a.score) * k,
  };
}

/** A body pose value holding one person. */
export const bodyOf = (person: BodyPerson) => ({ kind: 'body' as const, people: [person] });
