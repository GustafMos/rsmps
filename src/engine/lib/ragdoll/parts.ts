import type { HumanoidSlot } from '../character-rig';
import type { RagdollPart } from '../../types';

/** The rigid pieces a ragdoll is made of, in a fixed order (the order decides which collision bit a piece has). */
export type BodyId =
  | 'hips' | 'torso' | 'head'
  | 'leftUpperArm' | 'leftLowerArm' | 'leftHand' | 'rightUpperArm' | 'rightLowerArm' | 'rightHand'
  | 'leftUpperLeg' | 'leftLowerLeg' | 'leftFoot' | 'rightUpperLeg' | 'rightLowerLeg' | 'rightFoot';

export const BODY_IDS: BodyId[] = [
  'hips', 'torso', 'head',
  'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand',
  'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot',
];

/** Where each hit part is: a piece and how far along it (0 = its start, 1 = its end). */
export const PART_POINT: Record<RagdollPart, { body: BodyId; t: number }> = {
  head: { body: 'head', t: 0.5 },
  chest: { body: 'torso', t: 0.7 },
  belly: { body: 'torso', t: 0.2 },
  hips: { body: 'hips', t: 0.5 },
  leftShoulder: { body: 'leftUpperArm', t: 0 },
  rightShoulder: { body: 'rightUpperArm', t: 0 },
  leftArm: { body: 'leftUpperArm', t: 0.55 },
  rightArm: { body: 'rightUpperArm', t: 0.55 },
  leftHand: { body: 'leftHand', t: 0.4 },
  rightHand: { body: 'rightHand', t: 0.4 },
  leftLeg: { body: 'leftUpperLeg', t: 0.5 },
  rightLeg: { body: 'rightUpperLeg', t: 0.5 },
  leftKnee: { body: 'leftUpperLeg', t: 1 },
  rightKnee: { body: 'rightUpperLeg', t: 1 },
  leftFoot: { body: 'leftFoot', t: 0.5 },
  rightFoot: { body: 'rightFoot', t: 0.5 },
};

export const RAGDOLL_PARTS: { value: RagdollPart; label: string }[] = [
  { value: 'head', label: 'Head' },
  { value: 'chest', label: 'Chest' },
  { value: 'belly', label: 'Belly' },
  { value: 'hips', label: 'Hips' },
  { value: 'leftShoulder', label: 'Left shoulder' },
  { value: 'rightShoulder', label: 'Right shoulder' },
  { value: 'leftArm', label: 'Left arm' },
  { value: 'rightArm', label: 'Right arm' },
  { value: 'leftHand', label: 'Left hand' },
  { value: 'rightHand', label: 'Right hand' },
  { value: 'leftLeg', label: 'Left leg' },
  { value: 'rightLeg', label: 'Right leg' },
  { value: 'leftKnee', label: 'Left knee' },
  { value: 'rightKnee', label: 'Right knee' },
  { value: 'leftFoot', label: 'Left foot' },
  { value: 'rightFoot', label: 'Right foot' },
];

export const isLimb = (id: BodyId): id is Extract<BodyId, HumanoidSlot> => id !== 'torso';

/**
 * A plain standing figure for the Ragdoll node's picture, seen from the front: x is toward the character's left (the right of the
 * picture), y is up, about 1.8 tall. One capsule per piece: [ax, ay, bx, by, radius].
 */
export const FIGURE: Record<BodyId, [number, number, number, number, number]> = (() => {
  const base: Partial<Record<BodyId, [number, number, number, number, number]>> = {
    hips: [-0.1, 0.95, 0.1, 0.95, 0.1],
    torso: [0, 1.05, 0, 1.45, 0.14],
    head: [0, 1.58, 0, 1.66, 0.11],
  };
  const out = { ...base } as Record<BodyId, [number, number, number, number, number]>;
  for (const [side, k] of [['left', 1], ['right', -1]] as const) {
    out[`${side}UpperArm` as BodyId] = [0.2 * k, 1.42, 0.32 * k, 1.15, 0.05];
    out[`${side}LowerArm` as BodyId] = [0.32 * k, 1.15, 0.4 * k, 0.9, 0.045];
    out[`${side}Hand` as BodyId] = [0.4 * k, 0.9, 0.43 * k, 0.8, 0.04];
    out[`${side}UpperLeg` as BodyId] = [0.1 * k, 0.92, 0.12 * k, 0.5, 0.07];
    out[`${side}LowerLeg` as BodyId] = [0.12 * k, 0.5, 0.12 * k, 0.1, 0.055];
    out[`${side}Foot` as BodyId] = [0.12 * k, 0.07, 0.14 * k, 0.03, 0.05];
  }
  return out;
})();
