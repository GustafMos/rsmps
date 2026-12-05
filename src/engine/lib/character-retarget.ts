/**
 * Body pose -> bone rotations. Given one person's 33 body points and a rig whose humanoid bones are known, aim every bone
 * the way the person's body points, in the model's own rest pose terms: each bone keeps its rest orientation and is turned
 * by the shortest arc from its rest direction to the detected direction (plus a twist taken from the body's front).
 * The torso, hips and head are turned as frames (shoulder line + spine, hip line, ears + nose). Only rotations are written: the
 * character stays where it is. A bone whose points are not visible enough stays in the rest pose.
 *
 * Coordinates: the body points are RSMPS scene axes (+x right in the picture, +y up, +z toward the camera) and the character
 * is posed in glTF axes, where a front-facing character looks toward +z: the same axes, so no conversion is needed.
 */
import type { BodyPerson } from '../types';
import type { HumanoidMap, HumanoidSlot, ModelRig } from './character-rig';
import { resetPose, worldMatrices, type Pose, type Quat } from './character-skin';

export type V3 = [number, number, number];

/** The height (metres) of the person `BodyPerson.hipsLift` is measured on: the Quaternius figure the Animation moves come from. */
export const HIPS_LIFT_REF_HEIGHT = 1.83;

export const BODY = { nose: 0, leftEar: 7, rightEar: 8, leftShoulder: 11, rightShoulder: 12, leftElbow: 13, rightElbow: 14, leftWrist: 15, rightWrist: 16, leftPinky: 17, rightPinky: 18, leftIndex: 19, rightIndex: 20, leftHip: 23, rightHip: 24, leftKnee: 25, rightKnee: 26, leftAnkle: 27, rightAnkle: 28, leftFootIndex: 31, rightFootIndex: 32 } as const;

// ---- small vector / quaternion helpers ----------------------------------------------------------------------------
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => {
  const l = length(a);
  return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};
export const qMul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qConj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
export const qRot = (q: Quat, v: V3): V3 => {
  const u: V3 = [q[0], q[1], q[2]];
  const t = mul(cross(u, v), 2);
  return add(add(v, mul(t, q[3])), cross(u, t));
};
const qNorm = (q: Quat): Quat => {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};
export const qAxisAngle = (axis: V3, angle: number): Quat => {
  const s = Math.sin(angle / 2);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
};
/** Shortest rotation taking unit vector a onto unit vector b. */
export function qArc(a: V3, b: V3): Quat {
  const d = dot(a, b);
  if (d > 0.999999) return [0, 0, 0, 1];
  if (d < -0.999999) {
    let axis = cross([1, 0, 0], a);
    if (length(axis) < 1e-3) axis = cross([0, 1, 0], a);
    return qAxisAngle(norm(axis), Math.PI);
  }
  const c = cross(a, b);
  return qNorm([c[0], c[1], c[2], 1 + d]);
}
export function qSlerp(a: Quat, b: Quat, f: number): Quat {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  let bb = b;
  if (d < 0) {
    d = -d;
    bb = [-b[0], -b[1], -b[2], -b[3]];
  }
  if (d > 0.9995) return qNorm([a[0] + (bb[0] - a[0]) * f, a[1] + (bb[1] - a[1]) * f, a[2] + (bb[2] - a[2]) * f, a[3] + (bb[3] - a[3]) * f]);
  const th = Math.acos(d);
  const s = Math.sin(th);
  const ka = Math.sin((1 - f) * th) / s;
  const kb = Math.sin(f * th) / s;
  return [a[0] * ka + bb[0] * kb, a[1] * ka + bb[1] * kb, a[2] * ka + bb[2] * kb, a[3] * ka + bb[3] * kb];
}
/** Rotation whose columns are the orthonormal axes x, y, z. */
export function qFromAxes(x: V3, y: V3, z: V3): Quat {
  const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2];
  const tr = m00 + m11 + m22;
  if (tr > 0) {
    const k = Math.sqrt(tr + 1) * 2;
    return qNorm([(m21 - m12) / k, (m02 - m20) / k, (m10 - m01) / k, k / 4]);
  }
  if (m00 > m11 && m00 > m22) {
    const k = Math.sqrt(1 + m00 - m11 - m22) * 2;
    return qNorm([k / 4, (m01 + m10) / k, (m02 + m20) / k, (m21 - m12) / k]);
  }
  if (m11 > m22) {
    const k = Math.sqrt(1 + m11 - m00 - m22) * 2;
    return qNorm([(m01 + m10) / k, k / 4, (m12 + m21) / k, (m02 - m20) / k]);
  }
  const k = Math.sqrt(1 + m22 - m00 - m11) * 2;
  return qNorm([(m02 + m20) / k, (m12 + m21) / k, k / 4, (m10 - m01) / k]);
}
/** Frame from a sideways axis (toward the character's left) and an up axis; forward = side x up (+z when side is +x and up is +y). */
export function frameQuat(side: V3, up: V3): Quat | null {
  const x = norm(side);
  const f = norm(cross(x, up));
  if (length(x) < 1e-6 || length(f) < 1e-6) return null;
  const y = cross(f, x);
  return qFromAxes(x, y, f);
}
const IDENT: Quat = [0, 0, 0, 1];

// ---- body points ---------------------------------------------------------------------------------------------------
const SWAP: number[] = Array.from({ length: 33 }, (_, i) => i);
for (const [a, b] of [[1, 4], [2, 5], [3, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22], [23, 24], [25, 26], [27, 28], [29, 30], [31, 32]]) {
  SWAP[a] = b;
  SWAP[b] = a;
}

export interface Points {
  p: V3[];
  v: number[];
}

/**
 * The person's points as the character should follow them. Mirror ("like a selfie"): the picture is flipped sideways, so your
 * right hand (left in the raw picture) drives the character's hand that is on the same side of the screen.
 */
export function bodyPoints(person: BodyPerson, mirror: boolean): Points {
  const p: V3[] = [];
  const v: number[] = [];
  for (let i = 0; i < 33; i++) {
    const src = mirror ? SWAP[i] : i;
    const w = person.world[src] ?? [0, 0, 0];
    p.push(mirror ? [-w[0], w[1], w[2]] : [w[0], w[1], w[2]]);
    v.push(person.visibility[src] ?? 0);
  }
  return { p, v };
}

// ---- rest information of a rig ------------------------------------------------------------------------------------
interface Rest {
  pos: V3[];
  rot: Quat[];
}
const restCache = new WeakMap<ModelRig, Rest>();
function restOf(rig: ModelRig): Rest {
  let r = restCache.get(rig);
  if (r) return r;
  const n = rig.nodes.length;
  const pose: Pose = { t: new Float32Array(n * 3), r: new Float32Array(n * 4), s: new Float32Array(n * 3) };
  resetPose(rig, pose);
  const w = new Float32Array(n * 16);
  worldMatrices(rig, pose, w);
  const pos: V3[] = [];
  const rot: Quat[] = [];
  for (let i = 0; i < n; i++) {
    const o = i * 16;
    pos.push([w[o + 12], w[o + 13], w[o + 14]]);
    const x = norm([w[o], w[o + 1], w[o + 2]]);
    const y0: V3 = [w[o + 4], w[o + 5], w[o + 6]];
    const z = norm(cross(x, y0));
    const y = cross(z, x);
    rot.push(length(x) > 0.5 && length(z) > 0.5 ? qFromAxes(x, y, z) : IDENT);
  }
  r = { pos, rot };
  restCache.set(rig, r);
  return r;
}

/** The world rotation of a node in the file's rest pose. */
export function restRotation(rig: ModelRig, node: number): Quat {
  return restOf(rig).rot[node] ?? IDENT;
}

/** Which way the character faces at rest, as a unit vector (+z for most files, -z for VRM 0.x). */
export function restFacing(rig: ModelRig, map: HumanoidMap): V3 {
  const f = restFrames(rig, map);
  return f ? qRot(f.hips, [0, 0, 1]) : [0, 0, 1];
}

interface RestFrames {
  hips: Quat;
  chest: Quat;
}
function restFrames(rig: ModelRig, map: HumanoidMap): RestFrames | null {
  const { pos } = restOf(rig);
  const at = (s: HumanoidSlot): V3 | null => (map[s] !== undefined ? pos[map[s]!] : null);
  const lLeg = at('leftUpperLeg'), rLeg = at('rightUpperLeg'), lArm = at('leftUpperArm'), rArm = at('rightUpperArm'), hips = at('hips');
  if (!lLeg || !rLeg || !lArm || !rArm || !hips) return null;
  const top = at('neck') ?? at('head') ?? at('upperChest') ?? at('chest') ?? mul(add(lArm, rArm), 0.5);
  const hipsFrame = frameQuat(sub(lLeg, rLeg), sub(top, hips));
  const chestFrame = frameQuat(sub(lArm, rArm), sub(top, at('chest') ?? at('spine') ?? hips));
  if (!hipsFrame) return null;
  return { hips: hipsFrame, chest: chestFrame ?? hipsFrame };
}

export interface RetargetOptions {
  /** Flip like a selfie (default true). */
  mirror?: boolean;
  /** Points less visible than this do not drive their bone (default 0.4). */
  minVisibility?: number;
}

export interface RetargetResult {
  /** The humanoid slots a visible body part turned this time. */
  driven: HumanoidSlot[];
}

/** Aim of one limb bone: from landmark `a` to landmark `b`, rest direction toward `restTo`. */
interface Aim {
  slot: HumanoidSlot;
  a: number;
  b: number;
  /** The slot whose rest position gives the bone's rest direction (the next bone down the limb). */
  next: HumanoidSlot | null;
  twist: boolean;
}
const LIMBS: Aim[] = [
  { slot: 'leftUpperArm', a: BODY.leftShoulder, b: BODY.leftElbow, next: 'leftLowerArm', twist: true },
  { slot: 'leftLowerArm', a: BODY.leftElbow, b: BODY.leftWrist, next: 'leftHand', twist: true },
  { slot: 'rightUpperArm', a: BODY.rightShoulder, b: BODY.rightElbow, next: 'rightLowerArm', twist: true },
  { slot: 'rightLowerArm', a: BODY.rightElbow, b: BODY.rightWrist, next: 'rightHand', twist: true },
  { slot: 'leftUpperLeg', a: BODY.leftHip, b: BODY.leftKnee, next: 'leftLowerLeg', twist: true },
  { slot: 'leftLowerLeg', a: BODY.leftKnee, b: BODY.leftAnkle, next: 'leftFoot', twist: true },
  { slot: 'rightUpperLeg', a: BODY.rightHip, b: BODY.rightKnee, next: 'rightLowerLeg', twist: true },
  { slot: 'rightLowerLeg', a: BODY.rightKnee, b: BODY.rightAnkle, next: 'rightFoot', twist: true },
  { slot: 'leftFoot', a: BODY.leftAnkle, b: BODY.leftFootIndex, next: 'leftToes', twist: false },
  { slot: 'rightFoot', a: BODY.rightAnkle, b: BODY.rightFootIndex, next: 'rightToes', twist: false },
];

/**
 * Write the pose that makes the character copy `person` into `pose` (every node first goes back to its rest pose). Returns
 * which bones were driven.
 */
export function retarget(rig: ModelRig, map: HumanoidMap, person: BodyPerson, opts: RetargetOptions, pose: Pose): RetargetResult {
  resetPose(rig, pose);
  const driven: HumanoidSlot[] = [];
  const thr = opts.minVisibility ?? 0.4;
  const { p, v } = bodyPoints(person, opts.mirror !== false);
  const { pos, rot } = restOf(rig);
  const rf = restFrames(rig, map);
  const ok = (...ids: number[]) => ids.every((i) => v[i] >= thr);
  const target = new Map<number, Quat>(); // node -> wanted world rotation
  const want = (slot: HumanoidSlot, q: Quat) => {
    const n = map[slot];
    if (n === undefined) return;
    target.set(n, q);
    driven.push(slot);
  };
  const rest = (slot: HumanoidSlot): Quat | null => (map[slot] !== undefined ? rot[map[slot]!] : null);
  const turned = (slot: HumanoidSlot, delta: Quat) => {
    const r = rest(slot);
    if (r) want(slot, qMul(delta, r));
  };

  // body frames -> turns of hips, spine, chest, neck, head
  let hipsFwd: V3 = [0, 0, 1];
  let dHips: Quat | null = null;
  let dChest: Quat | null = null;
  const sh = ok(BODY.leftShoulder, BODY.rightShoulder, BODY.leftHip, BODY.rightHip);
  if (rf && sh) {
    const midSh = mul(add(p[BODY.leftShoulder], p[BODY.rightShoulder]), 0.5);
    const midHip = mul(add(p[BODY.leftHip], p[BODY.rightHip]), 0.5);
    const up = sub(midSh, midHip);
    const fh = frameQuat(sub(p[BODY.leftHip], p[BODY.rightHip]), up);
    const fc = frameQuat(sub(p[BODY.leftShoulder], p[BODY.rightShoulder]), up);
    if (fh) {
      dHips = qMul(fh, qConj(rf.hips));
      hipsFwd = qRot(fh, [0, 0, 1]);
      turned('hips', dHips);
    }
    if (fc) {
      dChest = qMul(fc, qConj(rf.chest));
      if (map.chest !== undefined) {
        turned('chest', dChest);
        if (map.upperChest !== undefined) turned('upperChest', dChest);
        if (dHips) turned('spine', qSlerp(dHips, dChest, 0.5));
      } else if (map.upperChest !== undefined) {
        turned('upperChest', dChest);
        if (dHips) turned('spine', qSlerp(dHips, dChest, 0.5));
      } else {
        turned('spine', dChest);
      }
    }
  }
  if (rf && ok(BODY.nose, BODY.leftEar, BODY.rightEar)) {
    const side = sub(p[BODY.leftEar], p[BODY.rightEar]);
    const fwd = sub(p[BODY.nose], mul(add(p[BODY.leftEar], p[BODY.rightEar]), 0.5));
    const up = cross(fwd, side);
    const fHead = frameQuat(side, up);
    if (fHead) {
      const dHead = qMul(fHead, qConj(rf.chest));
      turned('head', dHead);
      turned('neck', qSlerp(dChest ?? dHips ?? IDENT, dHead, 0.5));
    }
  }

  // limbs
  const restFwd: V3 = rf ? qRot(rf.hips, [0, 0, 1]) : [0, 0, 1];
  for (const L of LIMBS) {
    const node = map[L.slot];
    if (node === undefined || !ok(L.a, L.b)) continue;
    const des = norm(sub(p[L.b], p[L.a]));
    if (length(des) < 0.5) continue;
    let restDir: V3 | null = null;
    if (L.next && map[L.next] !== undefined) restDir = norm(sub(pos[map[L.next]!], pos[node]));
    else if (L.slot === 'leftFoot' || L.slot === 'rightFoot') restDir = norm(add(mul(restFwd, 0.94), [0, -0.34, 0])); // a foot without toes: forward and a little down
    if (!restDir || length(restDir) < 0.5) continue;
    let delta = qArc(restDir, des);
    if (L.twist) {
      // keep the limb's front facing the body's front: the rest "front" of the bone (the body front without its part along the bone)
      let perp = sub(restFwd, mul(restDir, dot(restFwd, restDir)));
      if (length(perp) < 0.3) perp = sub([0, 1, 0], mul(restDir, restDir[1]));
      const cur = norm(qRot(delta, perp));
      const wantF = sub(hipsFwd, mul(des, dot(hipsFwd, des)));
      if (length(wantF) > 0.3 && length(cur) > 0.5) {
        const w = norm(wantF);
        const angle = Math.atan2(dot(cross(cur, w), des), dot(cur, w));
        delta = qMul(qAxisAngle(des, angle), delta);
      }
    }
    turned(L.slot, delta);
  }
  // hands: wrist toward the middle of index and pinky
  for (const side of ['left', 'right'] as const) {
    const slot = `${side}Hand` as HumanoidSlot;
    const node = map[slot];
    const wrist = side === 'left' ? BODY.leftWrist : BODY.rightWrist;
    const idx = side === 'left' ? BODY.leftIndex : BODY.rightIndex;
    const pky = side === 'left' ? BODY.leftPinky : BODY.rightPinky;
    const lower = map[`${side}LowerArm` as HumanoidSlot];
    if (node === undefined || lower === undefined || !ok(wrist, idx, pky)) continue;
    const des = norm(sub(mul(add(p[idx], p[pky]), 0.5), p[wrist]));
    if (length(des) < 0.5) continue;
    // rest direction of a hand: toward its fingers when it has children, else straight on from the forearm
    const kids = rig.nodes.flatMap((n, i) => (n.parent === node ? [i] : []));
    let restDir = norm(sub(pos[node], pos[lower]));
    if (kids.length) {
      const c = kids.reduce<V3>((a, k) => add(a, pos[k]), [0, 0, 0]);
      const d = norm(sub(mul(c, 1 / kids.length), pos[node]));
      if (length(d) > 0.5) restDir = d;
    }
    if (length(restDir) < 0.5) continue;
    turned(slot, qArc(restDir, des));
  }

  // write local rotations, parents first
  const G: Quat[] = new Array(rig.nodes.length);
  for (const i of rig.order) {
    const par = rig.nodes[i].parent;
    const gp = par >= 0 ? G[par] : IDENT;
    const t = target.get(i);
    if (t) {
      G[i] = t;
      const local = qNorm(qMul(qConj(gp), t));
      pose.r.set(local, i * 4);
    } else {
      G[i] = qMul(gp, rig.nodes[i].r as Quat);
    }
  }
  return { driven };
}
