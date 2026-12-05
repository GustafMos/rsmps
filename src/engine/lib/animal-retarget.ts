/**
 * Animal Pose -> bones of the built-in animal (animal-mannequin.ts), as a side-view puppet. The picture only gives 2D points, so
 * the animal copies the pose as the camera sees it: which way it faces (head left or right), how its body leans, the angle of
 * every upper and lower leg bone, and how the head tilts and turns. Depth is guessed. A point the finder is not sure of leaves its
 * bone in the rest pose. Everything is a plain function of the points (no smoothing here: Animal Pose already smooths).
 *
 * Angles are measured in the animal's own side plane: 0 = toward its nose, +90 degrees = up, -90 degrees = straight down.
 */
import type { AnimalOne } from '../types';
import { qAxisAngle, qMul, type V3 } from './character-retarget';
import { newPose, resetPose, worldMatrices, type Pose, type Quat } from './character-skin';
import { LEGS, type AnimalRest, type LegId } from './animal-mannequin';

/** Indices into the 17 points (AP-10K order). */
export const AP = { lEye: 0, rEye: 1, nose: 2, neck: 3, tail: 4, lSh: 5, lEl: 6, lFp: 7, rSh: 8, rEl: 9, rFp: 10, lHip: 11, lKnee: 12, lBp: 13, rHip: 14, rKnee: 15, rBp: 16 } as const;

/** The points of each leg: top of the leg, joint in the middle, paw. */
const LEG_POINTS: Record<LegId, [number, number, number]> = {
  fl: [AP.lSh, AP.lEl, AP.lFp],
  fr: [AP.rSh, AP.rEl, AP.rFp],
  bl: [AP.lHip, AP.lKnee, AP.lBp],
  br: [AP.rHip, AP.rKnee, AP.rBp],
};

/** Points the finder is less sure of than this do not move their bone. */
export const MIN_SCORE = 0.3;

export interface LegAngles {
  /** Direction of the upper leg bone (shoulder to elbow, hip to knee), radians; null = rest. */
  up: number | null;
  /** Direction of the lower leg bone (elbow to paw, knee to paw); null = rest. */
  low: number | null;
}

export interface AnimalAngles {
  /** +1: the head is toward the right of the picture, -1: toward the left. */
  facing: 1 | -1;
  /** Direction of the body from the root of the tail to the neck; null = rest. */
  pitch: number | null;
  /** Direction of the head, from the neck to the nose; null = rest. */
  head: number | null;
  /** How far the head is turned toward the camera, radians, 0 = side on. */
  yaw: number;
  /** Tail swing sideways, radians. */
  tailSway: number;
  legs: Record<LegId, LegAngles>;
}

const none = (): Record<LegId, LegAngles> => ({ fl: { up: null, low: null }, fr: { up: null, low: null }, bl: { up: null, low: null }, br: { up: null, low: null } });

/** The animal's pose, read from one found animal. */
export function animalAngles(a: AnimalOne, minScore = MIN_SCORE): AnimalAngles {
  const ok = (...ids: number[]) => ids.every((i) => (a.scores[i] ?? 0) >= minScore && !!a.points[i]);
  // true units: the picture's height is 1, so a step sideways is `aspect` long; y up
  const pt = (i: number): [number, number] => [a.points[i][0] * a.aspect, -a.points[i][1]];
  const out: AnimalAngles = { facing: 1, pitch: null, head: null, yaw: 0, tailSway: 0, legs: none() };

  // which way it looks: the head against the tail
  const front = ok(AP.nose) ? AP.nose : ok(AP.neck) ? AP.neck : -1;
  if (front >= 0 && ok(AP.tail)) out.facing = pt(front)[0] >= pt(AP.tail)[0] ? 1 : -1;
  const f = out.facing;
  const angle = (from: number, to: number): number | null => {
    if (!ok(from, to)) return null;
    const p = pt(from), q = pt(to);
    const dx = (q[0] - p[0]) * f, dy = q[1] - p[1];
    return Math.hypot(dx, dy) < 1e-5 ? null : Math.atan2(dy, dx);
  };
  out.pitch = angle(AP.tail, AP.neck);
  out.head = angle(AP.neck, AP.nose);
  for (const leg of LEGS) {
    const [top, mid, paw] = LEG_POINTS[leg];
    out.legs[leg] = { up: angle(top, mid), low: angle(mid, paw) };
  }
  // head turn: eyes far apart and a short nose means the face looks toward the camera
  if (ok(AP.lEye, AP.rEye, AP.nose, AP.neck)) {
    const e0 = pt(AP.lEye), e1 = pt(AP.rEye), n = pt(AP.nose), k = pt(AP.neck);
    const sep = Math.hypot(e0[0] - e1[0], e0[1] - e1[1]);
    const len = Math.hypot(n[0] - k[0], n[1] - k[1]);
    const t = sep / Math.max(1e-6, sep + len);
    out.yaw = Math.min(1, Math.max(0, (t - 0.25) / 0.5)) * rad(70);
  }
  return out;
}

const rad = (d: number) => (d * Math.PI) / 180;
const ang = (a: V3, b: V3) => Math.atan2(b[1] - a[1], b[0] - a[0]);

/** The angles of the animal at rest (standing). */
export function restAngles(rest: AnimalRest): AnimalAngles {
  const at = rest.at;
  const legs = none();
  for (const leg of LEGS) legs[leg] = { up: ang(at[`${leg}Up`], at[`${leg}Low`]), low: ang(at[`${leg}Low`], at[`${leg}Paw`]) };
  return { facing: 1, pitch: ang(at.pelvis, at.head), head: ang(at.head, rest.nose), yaw: 0, tailSway: 0, legs };
}

/** About how long one step of the idle walk takes, seconds (the walk is fitted to a whole number of steps per project loop). */
export const WALK_SECONDS = 1.2;

/** How many steps the idle walk takes in a project of `duration` seconds, so it repeats exactly when the project loops. */
export const walkSteps = (duration: number): number => Math.max(1, Math.round(duration / WALK_SECONDS));

/** A gentle walk on the spot (diagonal legs together), a pure function of `steps`, the number of steps taken so far (1 = one full step). */
export function idleAngles(rest: AnimalRest, steps: number): AnimalAngles {
  const r = restAngles(rest);
  const phase = steps * Math.PI * 2;
  const legs = none();
  for (const leg of LEGS) {
    const diag = leg === 'fl' || leg === 'br' ? 0 : Math.PI;
    const s = Math.sin(phase + diag), c = Math.cos(phase + diag);
    const swing = rad(22) * s;
    const lift = rad(30) * Math.max(0, c); // the paw folds up while the leg moves forward
    const rl = r.legs[leg];
    legs[leg] = { up: rl.up! + swing, low: rl.low! + swing - lift };
  }
  return {
    facing: 1,
    pitch: r.pitch! + rad(1.5) * Math.sin(phase * 2),
    head: r.head! + rad(5) * Math.sin(phase * 2 + 1),
    yaw: 0,
    tailSway: rad(28) * Math.sin(phase),
    legs,
  };
}

const rz = (a: number): Quat => qAxisAngle([0, 0, 1], a);
const ry = (a: number): Quat => qAxisAngle([0, 1, 0], a);

/**
 * Write the pose for `angles` into `pose` (every bone first goes back to rest). Bones turn only in the animal's side plane (and the
 * head and tail also sideways), the animal is turned round when it faces left, and it is lowered or lifted so its lowest paw is
 * on the floor.
 */
export function poseAnimal(rest: AnimalRest, angles: AnimalAngles, pose: Pose): void {
  const rig = rest.model.rig!;
  resetPose(rig, pose);
  const { bone, at } = rest;
  // the wanted direction of each aimed bone, and its direction at rest
  const aim: Record<string, { to: V3; want: number | null }> = {
    pelvis: { to: at.head, want: angles.pitch },
    head: { to: rest.nose, want: angles.head },
  };
  for (const leg of LEGS) {
    aim[`${leg}Up`] = { to: at[`${leg}Low`], want: angles.legs[leg].up };
    aim[`${leg}Low`] = { to: at[`${leg}Paw`], want: angles.legs[leg].low };
    aim[`${leg}Paw`] = { to: at[`${leg}Paw`], want: null }; // paws stay flat on the ground (no turn of their own)
  }
  const delta: Record<string, number> = {};
  for (const i of rig.order) {
    const node = rig.nodes[i];
    const name = node.name;
    const parentDelta = node.parent >= 0 ? delta[rig.nodes[node.parent].name] : 0;
    let d = parentDelta;
    const a = aim[name];
    if (a && !name.endsWith('Paw') && a.want !== null) d = a.want - ang(at[name], a.to);
    else if (name.endsWith('Paw')) d = 0;
    delta[name] = d;
    let q: Quat = rz(d - parentDelta);
    if (name === 'head' && angles.yaw) q = qMul(q, ry(-angles.facing * angles.yaw));
    if (name === 'tail1' || name === 'tail2') q = qMul(ry(angles.tailSway * (name === 'tail1' ? 0.6 : 0.4)), q);
    if (name === 'root') q = angles.facing < 0 ? ry(Math.PI) : [0, 0, 0, 1];
    pose.r.set(q, i * 4);
  }
  // lowest paw on the floor
  const world = new Float32Array(rig.nodes.length * 16);
  worldMatrices(rig, pose, world);
  let low = Infinity;
  for (const leg of LEGS) low = Math.min(low, world[bone[`${leg}Paw`] * 16 + 13] - rest.pawR);
  pose.t[bone.root * 3 + 1] = -low;
}

/** A pose array for the animal (made once per animal). */
export const newAnimalPose = (rest: AnimalRest): Pose => newPose(rest.model.rig!);
