/**
 * A body made of 3D Models: parts named after bones ("head", "upper arm left", "scarf@chest") ride the posed skeleton of the
 * mannequin, each rigidly on its bone, keeping its own mesh, Material and shading (only its matrix changes, so copies stay instanced).
 *
 * WHERE A PART IS MODELED. Where it sits on the standing 1.75 m figure: floor at y = 0, facing +z, its left at +x, arms hanging
 * straight down. Numbers are metres.
 */
import type { ModelPart } from '../types';
import type { HumanoidSlot } from './character-rig';
import { mannequin } from './character-mannequin';
import { nameTokens } from './humanoid-bones';
import { qAxisAngle, qMul } from './character-retarget';
import { newPose, resetPose, worldMatrices, type Pose, type Quat } from './character-skin';

export const BODY_BONES: HumanoidSlot[] = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand',
  'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot',
];

const CENTRAL: Record<string, HumanoidSlot> = { hips: 'hips', hip: 'hips', pelvis: 'hips', waist: 'spine', spine: 'spine', belly: 'spine', abdomen: 'spine', chest: 'chest', torso: 'chest', body: 'chest', neck: 'neck', head: 'head' };
const SIDED: Record<string, string> = {
  upperarm: 'UpperArm', armupper: 'UpperArm', uparm: 'UpperArm', arm: 'UpperArm', shoulder: 'UpperArm', sleeve: 'UpperArm',
  lowerarm: 'LowerArm', armlower: 'LowerArm', forearm: 'LowerArm', elbow: 'LowerArm',
  hand: 'Hand', wrist: 'Hand', glove: 'Hand', mitten: 'Hand',
  upperleg: 'UpperLeg', legupper: 'UpperLeg', upleg: 'UpperLeg', thigh: 'UpperLeg', leg: 'UpperLeg',
  lowerleg: 'LowerLeg', leglower: 'LowerLeg', shin: 'LowerLeg', calf: 'LowerLeg', knee: 'LowerLeg',
  foot: 'Foot', feet: 'Foot', boot: 'Foot', shoe: 'Foot',
};

/**
 * The bone a part's name means: "head", "Upper arm left", "forearm.R", "boot_l"; anything with "@bone" rides that bone
 * ("scarf@chest"). Copy numbers behind the name ("head 2") do not count. Null when it names no bone.
 */
export function boneOfName(name: string): HumanoidSlot | null {
  const at = name.lastIndexOf('@');
  const words: string[] = [];
  let side = '';
  for (const t of nameTokens(at >= 0 ? name.slice(at + 1) : name)) {
    if (/^\d+$/.test(t)) continue;
    if (t === 'left' || t === 'l') side = 'left';
    else if (t === 'right' || t === 'r') side = 'right';
    else words.push(t);
  }
  let key = words.join('');
  const glued = /^(left|right)(.+)$/.exec(key);
  if (glued) [side, key] = [glued[1], glued[2]];
  if (!side) return CENTRAL[key] ?? null;
  return SIDED[key] ? (`${side}${SIDED[key]}` as HumanoidSlot) : null;
}

/** World matrices of the mannequin standing with its arms hanging: where the parts were modeled. */
let rest: Float32Array | null = null;
function restWorld(): Float32Array {
  if (rest) return rest;
  const m = mannequin();
  const rig = m.model.rig!;
  const pose: Pose = newPose(rig, m.model.morph);
  resetPose(rig, pose, m.model.morph);
  // the mannequin's arms stand 22 degrees out: turn them down
  for (const [slot, s] of [['leftUpperArm', -1], ['rightUpperArm', 1]] as const) {
    const i = m.map[slot]!;
    pose.r.set(qMul(qAxisAngle([0, 0, 1], s * 22 * (Math.PI / 180)), [...pose.r.subarray(i * 4, i * 4 + 4)] as Quat), i * 4);
  }
  rest = new Float32Array(rig.nodes.length * 16);
  worldMatrices(rig, pose, rest);
  return rest;
}

const mul4 = (a: ArrayLike<number>, b: ArrayLike<number>): number[] => {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
/** Inverse of a turn and move (no size). */
const rigidInverse = (m: ArrayLike<number>, o: number): number[] => {
  const t = [m[o + 12], m[o + 13], m[o + 14]];
  const back = [0, 1, 2].map((r) => -(m[o + r * 4] * t[0] + m[o + r * 4 + 1] * t[1] + m[o + r * 4 + 2] * t[2]));
  return [m[o], m[o + 4], m[o + 8], 0, m[o + 1], m[o + 5], m[o + 9], 0, m[o + 2], m[o + 6], m[o + 10], 0, back[0], back[1], back[2], 1];
};

/** How a bone has moved from where the parts were modeled, in the figure's own metres. `posed` = world matrices of the posed rig. */
export function boneDelta(posed: ArrayLike<number>, slot: HumanoidSlot): number[] {
  const n = mannequin().map[slot]!;
  const o = n * 16;
  return mul4(Array.from({ length: 16 }, (_, i) => posed[o + i]), rigidInverse(restWorld(), o));
}

/**
 * The parts riding the posed figure. `place` = the figure's own matrix (figure metres -> scene). Parts that name no bone ride the
 * chest and are reported in `lost`.
 */
export function dressBody(parts: readonly ModelPart[], posed: ArrayLike<number>, place: ArrayLike<number>): { parts: ModelPart[]; lost: string[] } {
  const lost: string[] = [];
  const moves = new Map<HumanoidSlot, number[]>();
  const out = parts.map((q, i) => {
    let slot = boneOfName(q.name ?? '');
    if (!slot) {
      lost.push(q.name?.trim() || `Part ${i + 1}`);
      slot = 'chest';
    }
    let move = moves.get(slot);
    if (!move) moves.set(slot, (move = mul4(place, boneDelta(posed, slot))));
    return { ...q, matrix: mul4(move, q.matrix) };
  });
  return { parts: out, lost: [...new Set(lost)] };
}
