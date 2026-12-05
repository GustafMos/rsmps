/**
 * Face capture -> a character's face. Pure maths; the 3D Character node calls `driveFace` once per frame.
 *
 * The face arrives as 52 standard expression weights (eyeBlinkLeft, jawOpen, mouthSmileRight ...) plus a head turn. A model shows
 * them in up to three ways, all used together:
 *  1. Face shapes (glTF morph targets) named after the standard 52, case-insensitively and ignoring prefixes such as
 *     "blendShape1.", "ARKit_", "A_" and separators ("eye_blink_L" is not matched, "eye_blink_left" is). Driven one to one.
 *  2. VRM expressions (1.0 presets and custom ones, 0.x blend shape groups). Custom expressions named after a standard shape
 *     ("Perfect Sync" avatars) are driven one to one; the presets are worked out from the 52 (see `vrmWeights`).
 *  3. Eye bones (VRM `leftEye` / `rightEye`, or bones named like "eye.L") turned from the eyeLook weights.
 * The head turn goes to the neck (40 %) and the head (the rest), on top of whatever the body pose did.
 * Left and Right are the person's. Mirror (like a selfie) swaps them and turns the head the other way round.
 */
import type { FacePerson } from '../types';
import type { HumanoidMap, ModelMorph, ModelRig } from './character-rig';
import { qAxisAngle, qConj, qMul, qSlerp, restRotation } from './character-retarget';
import type { Pose, Quat } from './character-skin';

/** The 52 standard expression names (the same list Face Capture outputs). */
export const STANDARD_SHAPES = [
  'browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight', 'cheekPuff', 'cheekSquintLeft', 'cheekSquintRight',
  'eyeBlinkLeft', 'eyeBlinkRight', 'eyeLookDownLeft', 'eyeLookDownRight', 'eyeLookInLeft', 'eyeLookInRight', 'eyeLookOutLeft', 'eyeLookOutRight',
  'eyeLookUpLeft', 'eyeLookUpRight', 'eyeSquintLeft', 'eyeSquintRight', 'eyeWideLeft', 'eyeWideRight', 'jawForward', 'jawLeft', 'jawOpen', 'jawRight',
  'mouthClose', 'mouthDimpleLeft', 'mouthDimpleRight', 'mouthFrownLeft', 'mouthFrownRight', 'mouthFunnel', 'mouthLeft', 'mouthLowerDownLeft',
  'mouthLowerDownRight', 'mouthPressLeft', 'mouthPressRight', 'mouthPucker', 'mouthRight', 'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower',
  'mouthShrugUpper', 'mouthSmileLeft', 'mouthSmileRight', 'mouthStretchLeft', 'mouthStretchRight', 'mouthUpperUpLeft', 'mouthUpperUpRight',
  'noseSneerLeft', 'noseSneerRight', 'tongueOut',
] as const;

const flat = (s: string) => s.toLowerCase().replace(/[_\-\s]/g, '');
const STANDARD_BY_FLAT = new Map<string, string>(STANDARD_SHAPES.map((n) => [flat(n), n]));

/** The standard name a shape / expression name stands for ("blendShape1.EyeBlink_Left" -> "eyeBlinkLeft"), or null. */
export function standardName(raw: string): string | null {
  let n = raw.trim();
  const cut = Math.max(n.lastIndexOf('.'), n.lastIndexOf(':'));
  if (cut >= 0) n = n.slice(cut + 1);
  let prev = '';
  while (prev !== n) {
    prev = n;
    n = n.replace(/^(blendshape\d*|arkit|bs|a|ar)[_\- ]/i, '');
  }
  return STANDARD_BY_FLAT.get(flat(n)) ?? null;
}

const swapSide = (n: string): string => (n.endsWith('Left') ? n.slice(0, -4) + 'Right' : n.endsWith('Right') ? n.slice(0, -5) + 'Left' : n);

/** Selfie mode: Left and Right expressions trade places (jawLeft / mouthLeft too). */
export function mirrorExpressions(expr: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(expr)) out[swapSide(k)] = v;
  return out;
}

/** Selfie mode for the head: yaw and roll turn the other way, nodding stays. */
export function mirrorHead(q: Quat): Quat {
  return [q[0], -q[1], -q[2], q[3]];
}

const IDENT: Quat = [0, 0, 0, 1];
export const NECK_SHARE = 0.4;

/** The head turn split between neck (40 %) and head (all of it, which includes the neck's share). */
export function splitHead(q: Quat): { neck: Quat; head: Quat } {
  return { neck: qSlerp(IDENT, q, NECK_SHARE), head: q };
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * The VRM presets worked out from the 52 weights (kept simple on purpose):
 * blink = both eyes' shared closing, blinkLeft / blinkRight = what is left of each eye; aa = jawOpen (less when the lips are
 * funnelled or puckered); oh = mouthFunnel; ou = mouthPucker; ih = mouthStretch; ee = smile and stretch mixed;
 * happy = smile and cheek squint; sad = frown; angry = brows down and nose sneer; surprised = inner brows up and eyes wide;
 * lookUp / lookDown / lookLeft / lookRight from the eyeLook weights; relaxed is not worked out.
 */
export function vrmWeights(e: Record<string, number>): Record<string, number> {
  const g = (n: string) => clamp01(e[n] ?? 0);
  const avg = (n: string) => (g(`${n}Left`) + g(`${n}Right`)) / 2;
  const bl = g('eyeBlinkLeft'), br = g('eyeBlinkRight');
  const both = Math.min(bl, br);
  const smile = avg('mouthSmile');
  const stretch = avg('mouthStretch');
  return {
    blink: both,
    blinkleft: bl - both,
    blinkright: br - both,
    aa: clamp01(g('jawOpen') * (1 - 0.5 * Math.max(g('mouthFunnel'), g('mouthPucker')))),
    oh: g('mouthFunnel'),
    ou: g('mouthPucker'),
    ih: clamp01(stretch),
    ee: clamp01(smile * 0.6 + stretch * 0.4),
    happy: clamp01(smile * 0.9 + avg('cheekSquint') * 0.3),
    sad: avg('mouthFrown'),
    angry: clamp01(avg('browDown') * 0.7 + avg('noseSneer') * 0.3),
    surprised: clamp01(g('browInnerUp') * 0.5 + avg('eyeWide') * 0.5),
    relaxed: 0,
    lookup: avg('eyeLookUp'),
    lookdown: avg('eyeLookDown'),
    lookleft: (g('eyeLookOutLeft') + g('eyeLookInRight')) / 2,
    lookright: (g('eyeLookInLeft') + g('eyeLookOutRight')) / 2,
  };
}

/** How far an eye bone turns at full eyeLook weight. */
export const EYE_MAX_DEGREES = 30;

/**
 * Where each eye looks, as the turn of its bone: yaw about +y (positive = toward the character's left, +x) and pitch about +x
 * (negative = up), in radians. The person's left eye looks outward = toward the left.
 */
export function eyeAngles(e: Record<string, number>): { left: [number, number]; right: [number, number] } {
  const g = (n: string) => clamp01(e[n] ?? 0);
  const k = (EYE_MAX_DEGREES * Math.PI) / 180;
  return {
    left: [(g('eyeLookOutLeft') - g('eyeLookInLeft')) * k, -(g('eyeLookUpLeft') - g('eyeLookDownLeft')) * k],
    right: [(g('eyeLookInRight') - g('eyeLookOutRight')) * k, -(g('eyeLookUpRight') - g('eyeLookDownRight')) * k],
  };
}

/** How a model's shapes answer to the 52 weights (worked out once per model). */
export interface FaceMap {
  /** Shape indices named after each standard name (a name can be on several meshes). */
  direct: Map<string, number[]>;
  /** Custom VRM expressions named after a standard name. */
  custom: Map<string, { shape: number; weight: number }[]>;
  /** VRM presets (lower-case names) as binds, without binds to shapes that are driven directly. */
  presets: Map<string, { shape: number; weight: number }[]>;
  /** Every shape this map drives (all are set to 0 before the weights are written). */
  driven: number[];
  /** The model has something to show a face with. */
  any: boolean;
}

const PRESETS = new Set(['aa', 'ih', 'ou', 'ee', 'oh', 'blink', 'blinkleft', 'blinkright', 'happy', 'angry', 'sad', 'relaxed', 'surprised', 'lookup', 'lookdown', 'lookleft', 'lookright']);
const cache = new WeakMap<ModelMorph, FaceMap>();

export function faceMapOf(morph: ModelMorph): FaceMap {
  let m = cache.get(morph);
  if (m) return m;
  const direct = new Map<string, number[]>();
  const directShape = new Set<number>();
  morph.shapes.forEach((sh, i) => {
    const std = standardName(sh.name);
    if (!std) return;
    direct.set(std, [...(direct.get(std) ?? []), i]);
    directShape.add(i);
  });
  const custom = new Map<string, { shape: number; weight: number }[]>();
  const presets = new Map<string, { shape: number; weight: number }[]>();
  for (const ex of morph.expressions) {
    const lower = ex.name.toLowerCase();
    const std = standardName(ex.name);
    if (std && !PRESETS.has(lower)) {
      custom.set(std, [...(custom.get(std) ?? []), ...ex.binds]);
    } else if (PRESETS.has(lower)) {
      const binds = ex.binds.filter((b) => !directShape.has(b.shape));
      if (binds.length) presets.set(lower, [...(presets.get(lower) ?? []), ...binds]);
    }
  }
  const driven = new Set<number>(directShape);
  for (const b of [...custom.values(), ...presets.values()]) for (const x of b) driven.add(x.shape);
  m = { direct, custom, presets, driven: [...driven], any: driven.size > 0 };
  cache.set(morph, m);
  return m;
}

/** Write the shape weights for these expressions into `w` (one per `morph.shapes`). `eyeBones`: the look presets are left to the eye bones. */
export function setFaceWeights(map: FaceMap, expr: Record<string, number>, w: Float32Array, eyeBones: boolean): void {
  for (const i of map.driven) w[i] = 0;
  for (const [std, shapes] of map.direct) {
    const v = clamp01(expr[std] ?? 0);
    for (const i of shapes) w[i] = v;
  }
  const add = (binds: { shape: number; weight: number }[], v: number) => {
    if (v <= 0) return;
    for (const b of binds) w[b.shape] = Math.min(1, w[b.shape] + v * b.weight);
  };
  for (const [std, binds] of map.custom) add(binds, clamp01(expr[std] ?? 0));
  if (map.presets.size) {
    const vrm = vrmWeights(expr);
    for (const [name, binds] of map.presets) {
      if (eyeBones && name.startsWith('look')) continue;
      add(binds, vrm[name] ?? 0);
    }
  }
}

/** The turn of the neck and head, in the frame the character is posed in (glTF axes). See `driveFace`. */
export function headFrame(q: Quat, facesAway: boolean, hasBodyPose: boolean): Quat {
  if (!facesAway) return q;
  if (hasBodyPose) return qMul(q, [0, 1, 0, 0]); // the body pose has turned the whole character to the camera
  return [-q[0], q[1], -q[2], q[3]]; // the node turns the character round, so the same turn seen from its own back
}

function worldRotationOf(rig: ModelRig, pose: Pose, node: number): Quat {
  const chain: number[] = [];
  for (let i = node, d = 0; i >= 0 && d < 512; i = rig.nodes[i].parent, d++) chain.push(i);
  let q: Quat = IDENT;
  for (let k = chain.length - 1; k >= 0; k--) {
    const o = chain[k] * 4;
    q = qMul(q, [pose.r[o], pose.r[o + 1], pose.r[o + 2], pose.r[o + 3]]);
  }
  return q;
}

export interface FaceDriveOptions {
  mirror: boolean;
  /** The body pose has already posed the character (the head then turns in world axes, whatever way the file faces). */
  hasBodyPose: boolean;
  /** The file faces away from the camera at rest (VRM 0.x). */
  facesAway: boolean;
}

/**
 * Pose the face: shape weights into `pose.w`, the neck and head from the head turn, the eyes from the eyeLook weights. Call after
 * the body pose is written into `pose`. Returns how the model could show the face: shapes, head bone.
 */
export function driveFace(rig: ModelRig, slots: HumanoidMap | null, morph: ModelMorph | undefined, face: FacePerson, opts: FaceDriveOptions, pose: Pose): { shapes: boolean; head: boolean } {
  const expr = opts.mirror ? mirrorExpressions(face.expressions) : face.expressions;
  const headQ = opts.mirror ? mirrorHead(face.head) : face.head;
  const eyeSlots = slots ? [slots.leftEye, slots.rightEye] : [undefined, undefined];
  const eyeBones = eyeSlots[0] !== undefined || eyeSlots[1] !== undefined;
  let shapes = false;
  if (morph && pose.w) {
    const map = faceMapOf(morph);
    shapes = map.any;
    if (shapes) setFaceWeights(map, expr, pose.w, eyeBones);
  }
  const setWorld = (node: number, delta: Quat) => {
    const target = qMul(delta, restRotation(rig, node));
    const parent = rig.nodes[node].parent;
    const pw = parent >= 0 ? worldRotationOf(rig, pose, parent) : IDENT;
    pose.r.set(qMul(qConj(pw), target), node * 4);
  };
  let head = false;
  if (slots?.head !== undefined) {
    const { neck, head: h } = splitHead(headQ);
    if (slots.neck !== undefined) setWorld(slots.neck, headFrame(neck, opts.facesAway, opts.hasBodyPose));
    setWorld(slots.head, headFrame(h, opts.facesAway, opts.hasBodyPose));
    head = true;
  }
  if (eyeBones) {
    const look = eyeAngles(expr);
    ([[slots!.leftEye, look.left], [slots!.rightEye, look.right]] as const).forEach(([node, [yaw, pitch]]) => {
      if (node === undefined) return;
      const o = node * 4;
      const local = qMul(qAxisAngle([0, 1, 0], yaw), qAxisAngle([1, 0, 0], pitch));
      pose.r.set(qMul([rig.nodes[node].r[0], rig.nodes[node].r[1], rig.nodes[node].r[2], rig.nodes[node].r[3]], local), o);
    });
  }
  return { shapes, head };
}
