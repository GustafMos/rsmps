import { describe, expect, it } from 'vitest';
import { mannequin, mannequinRadii } from './character-mannequin';
import { newPose, worldMatrices } from './character-skin';
import { characterSolid, solidRigOf } from './character-solid';
import { sdfWalk } from './sdf-scene';
import type { SdfNode, SdfMoveNode } from '../types';

const place = { pos: [0, 0, 0] as [number, number, number], R: [1, 0, 0, 0, 1, 0, 0, 0, 1], scale: 1, centre: [0, 0, 0] as [number, number, number] };

function solid(raise = 0): SdfNode | null {
  const m = mannequin();
  const rig = solidRigOf(m.model, m.map, mannequinRadii())!;
  const pose = newPose(m.model.rig!);
  if (raise) {
    // turn the right lower arm about z (a quarter turn raises the forearm)
    const i = m.map.rightLowerArm! * 4;
    const a = raise / 2;
    pose.r.set([0, 0, Math.sin(a), Math.cos(a)], i);
  }
  const w = new Float32Array(m.model.rig!.nodes.length * 16);
  worldMatrices(m.model.rig!, pose, w);
  return characterSolid('c/solid', m.map, w, rig, place, [0.7, 0.7, 0.7]);
}
const capsules = (root: SdfNode | null) => {
  const out = new Map<string, SdfMoveNode>();
  sdfWalk(root, (n) => {
    if (n.t === 'move' && n.child.t === 'shape' && n.child.shape === 'capsule') out.set(n.child.id.split('/').pop()!, n);
  });
  return out;
};

describe('character solid', () => {
  it('the mannequin has one capsule per body piece, with the radii it is built with', () => {
    const caps = capsules(solid());
    expect(caps.size).toBe(17);
    const radii = mannequinRadii();
    for (const [slot, mv] of caps) expect((mv.child as { size: number[] }).size[0]).toBeCloseTo(radii[slot as 'hips']!, 6);
  });
  it('follows the pose: raising the forearm moves its capsule, the rest stays', () => {
    const a = capsules(solid()), b = capsules(solid(Math.PI / 2));
    // the mannequin's right arm hangs on its -x side; a quarter turn about z swings the forearm up and sideways
    expect(Math.abs(b.get('rightLowerArm')!.pos[1] - a.get('rightLowerArm')!.pos[1])).toBeGreaterThan(0.05);
    expect(b.get('rightLowerArm')!.pos[1]).toBeGreaterThan(a.get('rightLowerArm')!.pos[1]);
    expect(b.get('leftLowerArm')!.pos).toEqual(a.get('leftLowerArm')!.pos);
  });
  it('is empty without recognised bones', () => {
    const m = mannequin();
    expect(solidRigOf({ ...m.model, rig: undefined } as never, {}, undefined)).toBeNull();
    const w = new Float32Array(m.model.rig!.nodes.length * 16);
    expect(characterSolid('x', {}, w, { radii: {}, head: null }, place, [1, 1, 1])).toBeNull();
  });
});
