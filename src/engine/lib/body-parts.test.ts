import { describe, expect, it } from 'vitest';
import { boneDelta, boneOfName, dressBody } from './body-parts';
import { posedBones } from './body-ground';
import { figureToStored } from './anim-library';
import { mannequin } from './character-mannequin';
import { retarget } from './character-retarget';
import { newPose, worldMatrices } from './character-skin';
import type { ModelPart } from '../types';

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const posedWorld = (points: number[][]) => {
  const m = mannequin();
  const pose = newPose(m.model.rig!, m.model.morph);
  retarget(m.model.rig!, m.map, { world: points as [number, number, number][], image: [], visibility: points.map(() => 1), score: 1 }, { mirror: true }, pose);
  const world = new Float32Array(m.model.rig!.nodes.length * 16);
  worldMatrices(m.model.rig!, pose, world);
  return world;
};
const apply = (m: number[], p: number[]) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);

describe('body parts', () => {
  it('reads bone names generously', () => {
    expect(['head', 'Upper arm left', 'forearm.R', 'hand_l', 'lower leg right 2', 'Boot Left', 'scarf@chest', 'belt@hips', 'torso'].map(boneOfName)).toEqual(['head', 'leftUpperArm', 'rightLowerArm', 'leftHand', 'rightLowerLeg', 'leftFoot', 'chest', 'hips', 'chest']);
    expect(boneOfName('tail')).toBeNull();
  });

  it('rides the posed bones: a part at a joint stays on that joint', () => {
    // raise the right arm and bend the right knee
    const points = figureToStored((f) => {
      f.R.arm = 1.4;
      f.R.elbow = 1;
      f.R.hip = 0.9;
      f.R.knee = 1.6;
      f.lean = 0.4;
    });
    const world = posedWorld(points);
    const bones = posedBones(points);
    // where the joints are with the arms hanging
    const at: Record<string, number[]> = { rightLowerArm: [-0.19, 1.11, 0], rightHand: [-0.19, 0.85, 0], rightLowerLeg: [-0.085, 0.5, 0], head: [0, 1.54, 0] };
    for (const [slot, p] of Object.entries(at)) apply(boneDelta(world, slot as 'head'), p).forEach((v, i) => expect(v).toBeCloseTo(bones[slot][i], 3));
  });

  it('keeps each mesh and reports parts that name no bone', () => {
    const world = posedWorld(figureToStored(() => {}));
    const part = (name: string) => ({ name, mesh: {}, matrix: [...IDENTITY] }) as unknown as ModelPart;
    const got = dressBody([part('head'), part('tail')], world, IDENTITY);
    expect(got.lost).toEqual(['tail']);
    expect(got.parts[0].mesh).toBeDefined();
  });
});
