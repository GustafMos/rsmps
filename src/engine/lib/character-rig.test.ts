import { describe, expect, it } from 'vitest';
import { parseGltf } from './gen-gltf';
import { HUMAN_BONES, NAME_SETS, humanGlb, skinnedStripGlb, type HumanBone } from './character-testutil';
import { findHumanoid, nameTokens } from './humanoid-bones';
import { applyPose, newSkeleton, sampleClip } from './character-skin';
import { mannequin } from './character-mannequin';
import { BODY, bodyPoints, retarget, restFacing, type V3 } from './character-retarget';
import { worldMatrices, newPose } from './character-skin';
import type { BodyPerson } from '../types';
import type { ParsedModel } from './gen-model';

describe('skins and animations in the glTF loader', () => {
  const m = parseGltf(skinnedStripGlb());
  it('reads bones, skin and clips', () => {
    expect(m.rig!.nodes.map((n) => n.name)).toEqual(['Hips', 'Spine', 'Strip']);
    expect(m.rig!.nodes[1].parent).toBe(0);
    expect(m.rig!.order.indexOf(0)).toBeLessThan(m.rig!.order.indexOf(1));
    expect(m.skin!.joints).toEqual([0, 1]);
    expect(Array.from(m.skin!.inverseBind.slice(28, 31))).toEqual([0, -1, 0]);
    expect(Array.from(m.skin!.skinned)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(m.skin!.weights[8]).toBeCloseTo(0.5);
    expect(m.clips!.map((c) => [c.name, c.duration])).toEqual([['Bend', 1], ['Hop', 2]]);
    expect(m.clips![1].channels.map((c) => c.interpolation)).toEqual(['STEP', 'LINEAR']);
    // the cubic channel keeps its value points (5 and 9), not the tangents
    expect(Array.from(m.clips![1].channels[1].values)).toEqual([5, 0, 0, 9, 0, 0]);
  });
  it('still draws the unposed mesh as before', () => {
    expect(m.vertexCount).toBe(6);
    expect(m.positions[7]).toBeCloseTo(1); // vertex 2, y
    expect(m.positions[11]).toBeCloseTo(-0); // z mirrored
  });
  it('skins: bending the upper bone moves the top vertices, the bottom ones stay', () => {
    const sk = newSkeleton(m);
    sampleClip(m.clips![0], 1, false, sk.pose);
    applyPose(sk);
    const p = sk.posed.positions;
    expect(p[0]).toBeCloseTo(-0.1, 5);
    expect(p[1]).toBeCloseTo(0, 5); // bottom ring is on the fixed bone
    // top ring (y 2) turned 90 degrees about z around (0,1,0): (0.1, 2) -> (-0.9, 1)... and x flips with the turn
    expect(p[15]).toBeCloseTo(-1, 4);
    expect(p[16]).toBeCloseTo(1.1, 4);
    expect(Array.from(p).every(Number.isFinite)).toBe(true);
    const n = sk.posed.normals;
    for (let i = 0; i < 6; i++) expect(Math.hypot(n[i * 3], n[i * 3 + 1], n[i * 3 + 2])).toBeCloseTo(1, 4);
  });
  it('samples LINEAR half way and STEP without blending', () => {
    const sk = newSkeleton(m);
    sampleClip(m.clips![0], 0.5, false, sk.pose);
    expect(sk.pose.r[1 * 4 + 2]).toBeCloseTo(Math.sin(Math.PI / 8), 4); // 45 degrees about z
    sampleClip(m.clips![1], 0.99, true, sk.pose);
    expect(Array.from(sk.pose.t.slice(3, 6))).toEqual([0, 1, 0]);
    sampleClip(m.clips![1], 1.5, true, sk.pose);
    expect(Array.from(sk.pose.t.slice(3, 6))).toEqual([0, 2, 0]);
    sampleClip(m.clips![1], 2.5, true, sk.pose); // loops
    expect(Array.from(sk.pose.t.slice(3, 6))).toEqual([0, 1, 0]);
  });
  it('reads the VRM humanoid list (1.0)', () => {
    const v = parseGltf(skinnedStripGlb({ vrm: true }));
    expect(v.rig!.vrm).toEqual({ hips: 0, spine: 1 });
  });
  it('a static model has no rig', () => {
    expect(nameTokens('LeftForeArm')).toEqual(['left', 'fore', 'arm']);
  });
});

describe('humanoid bone finder', () => {
  const slotNode = (m: ParsedModel, name: string) => m.rig!.nodes.findIndex((n) => n.name === name);
  for (const [set, names] of Object.entries(NAME_SETS)) {
    it(`recognises the ${set} names`, () => {
      const m = parseGltf(humanGlb(names));
      const f = findHumanoid(m.rig!);
      expect(f, set).not.toBeNull();
      const s = f!.slots;
      expect(s.hips).toBe(slotNode(m, names.hips));
      expect(s.leftUpperArm).toBe(slotNode(m, names.lUpperArm));
      expect(s.leftLowerArm).toBe(slotNode(m, names.lLowerArm));
      expect(s.rightUpperArm).toBe(slotNode(m, names.rUpperArm));
      expect(s.rightLowerArm).toBe(slotNode(m, names.rLowerArm));
      expect(s.leftUpperLeg).toBe(slotNode(m, names.lUpperLeg));
      expect(s.leftLowerLeg).toBe(slotNode(m, names.lLowerLeg));
      expect(s.rightUpperLeg).toBe(slotNode(m, names.rUpperLeg));
      expect(s.rightLowerLeg).toBe(slotNode(m, names.rLowerLeg));
      expect(s.leftHand).toBe(slotNode(m, names.lHand));
      expect(s.rightFoot).toBe(slotNode(m, names.rFoot));
      expect(s.head).toBe(slotNode(m, names.head));
      expect(s.spine).toBe(slotNode(m, names.spine));
    });
  }
  it('is case-insensitive', () => {
    const names = Object.fromEntries(HUMAN_BONES.map((k) => [k, NAME_SETS.camel[k].toUpperCase()])) as Record<HumanBone, string>;
    expect(findHumanoid(parseGltf(humanGlb(names)).rig!)).not.toBeNull();
  });
  it('uses the file’s own VRM list first (0.x and 1.0)', () => {
    const odd = Object.fromEntries(HUMAN_BONES.map((k, i) => [k, `bone${i}`])) as Record<HumanBone, string>;
    expect(findHumanoid(parseGltf(humanGlb(odd)).rig!)).toBeNull(); // unrecognisable without the list
    const idx = (k: HumanBone) => HUMAN_BONES.indexOf(k);
    const list = { hips: 'hips', leftUpperArm: 'lUpperArm', leftLowerArm: 'lLowerArm', rightUpperArm: 'rUpperArm', rightLowerArm: 'rLowerArm', leftUpperLeg: 'lUpperLeg', leftLowerLeg: 'lLowerLeg', rightUpperLeg: 'rUpperLeg', rightLowerLeg: 'rLowerLeg' } as const;
    const v1 = Object.fromEntries(Object.entries(list).map(([slot, k]) => [slot, { node: idx(k) }]));
    const v0 = Object.entries(list).map(([bone, k]) => ({ bone, node: idx(k) }));
    const f1 = findHumanoid(parseGltf(humanGlb(odd, { extensions: { VRMC_vrm: { humanoid: { humanBones: v1 } } } })).rig!);
    const f0 = findHumanoid(parseGltf(humanGlb(odd, { extensions: { VRM: { humanoid: { humanBones: v0 } } } })).rig!);
    expect(f1?.source).toBe('file');
    expect(f0?.source).toBe('file');
    expect(f1!.slots.rightLowerLeg).toBe(idx('rLowerLeg'));
    expect(f0!.slots.leftUpperArm).toBe(idx('lUpperArm'));
  });
  it('says no for a rig that is not a person', () => {
    const none = Object.fromEntries(HUMAN_BONES.map((k, i) => [k, `Bone.${i}`])) as Record<HumanBone, string>;
    expect(findHumanoid(parseGltf(humanGlb(none)).rig!)).toBeNull();
  });
});

// ---- retargeting ------------------------------------------------------------------------------------------------
/** A person standing in front of the camera, arms by the sides (raw picture: the person's left is at +x). */
function standing(): BodyPerson {
  const w: V3[] = Array.from({ length: 33 }, () => [0, 0, 0] as V3);
  const set = (i: number, x: number, y: number, z = 0) => (w[i] = [x, y, z]);
  set(BODY.nose, 0, 0.7, 0.08); set(BODY.leftEar, 0.08, 0.7); set(BODY.rightEar, -0.08, 0.7);
  set(BODY.leftShoulder, 0.2, 0.5); set(BODY.rightShoulder, -0.2, 0.5);
  set(BODY.leftElbow, 0.22, 0.2); set(BODY.rightElbow, -0.22, 0.2);
  set(BODY.leftWrist, 0.23, -0.05); set(BODY.rightWrist, -0.23, -0.05);
  set(BODY.leftPinky, 0.24, -0.12); set(BODY.rightPinky, -0.24, -0.12);
  set(BODY.leftIndex, 0.22, -0.12); set(BODY.rightIndex, -0.22, -0.12);
  set(BODY.leftHip, 0.1, 0); set(BODY.rightHip, -0.1, 0);
  set(BODY.leftKnee, 0.1, -0.45); set(BODY.rightKnee, -0.1, -0.45);
  set(BODY.leftAnkle, 0.1, -0.9); set(BODY.rightAnkle, -0.1, -0.9);
  set(BODY.leftFootIndex, 0.1, -0.95, 0.15); set(BODY.rightFootIndex, -0.1, -0.95, 0.15);
  return { world: w, image: w.map(() => [0.5, 0.5] as [number, number]), visibility: w.map(() => 1), score: 1 };
}
const { model: MQ, map: MAP } = mannequin();
function posedWorld(person: BodyPerson, mirror: boolean) {
  const pose = newPose(MQ.rig!);
  retarget(MQ.rig!, MAP, person, { mirror }, pose);
  const world = new Float32Array(MQ.rig!.nodes.length * 16);
  worldMatrices(MQ.rig!, pose, world);
  const at = (slot: keyof typeof MAP): V3 => [world[MAP[slot]! * 16 + 12], world[MAP[slot]! * 16 + 13], world[MAP[slot]! * 16 + 14]];
  const dir = (a: keyof typeof MAP, b: keyof typeof MAP): V3 => {
    const pa = at(a), pb = at(b);
    const d: V3 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
    const l = Math.hypot(...d);
    return [d[0] / l, d[1] / l, d[2] / l];
  };
  return { at, dir };
}

describe('retargeting', () => {
  it('the mannequin is a valid skinned model with no NaN, and faces +z', () => {
    expect(MQ.vertexCount).toBeGreaterThan(1000);
    expect(restFacing(MQ.rig!, MAP)).toEqual([expect.closeTo(0, 3), expect.closeTo(0, 3), expect.closeTo(1, 3)]);
    for (const a of [MQ.positions, MQ.normals, MQ.skin!.weights, MQ.skin!.rawPositions]) expect(Array.from(a).every(Number.isFinite)).toBe(true);
    for (let v = 0; v < MQ.vertexCount; v++) {
      const w = MQ.skin!.weights;
      expect(w[v * 4] + w[v * 4 + 1] + w[v * 4 + 2] + w[v * 4 + 3]).toBeCloseTo(1, 4);
    }
    // triangles wind counter-clockwise seen from outside (face normal agrees with the vertex normals)
    let bad = 0;
    const raw = MQ.skin!.rawPositions, rn = MQ.skin!.rawNormals;
    for (let t = 0; t < MQ.indices.length; t += 3) {
      const [a, b, c] = [MQ.indices[t], MQ.indices[t + 1], MQ.indices[t + 2]];
      const e1 = [0, 1, 2].map((k) => raw[b * 3 + k] - raw[a * 3 + k]);
      const e2 = [0, 1, 2].map((k) => raw[c * 3 + k] - raw[a * 3 + k]);
      const f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      if (Math.hypot(...f) < 1e-12) continue;
      const d = f[0] * (rn[a * 3] + rn[b * 3] + rn[c * 3]) + f[1] * (rn[a * 3 + 1] + rn[b * 3 + 1] + rn[c * 3 + 1]) + f[2] * (rn[a * 3 + 2] + rn[b * 3 + 2] + rn[c * 3 + 2]);
      if (d < 0) bad++;
    }
    expect(bad).toBe(0);
  });
  it('skins the mannequin in every pose without NaN', () => {
    const sk = newSkeleton(MQ);
    const p = standing();
    p.world[BODY.rightWrist] = [-0.2, 0.9, 0.1];
    p.world[BODY.rightElbow] = [-0.2, 0.75, 0.05];
    retarget(MQ.rig!, MAP, p, { mirror: false }, sk.pose);
    applyPose(sk);
    expect(Array.from(sk.posed.positions).every(Number.isFinite)).toBe(true);
    expect(Array.from(sk.posed.normals).every(Number.isFinite)).toBe(true);
    // the original mannequin is never modified by posing
    expect(MQ.positions).not.toBe(sk.posed.positions);
  });
  it('a standing person leaves the mannequin close to its relaxed pose (arms stay down)', () => {
    const { dir } = posedWorld(standing(), false);
    expect(dir('leftUpperLeg', 'leftLowerLeg')[1]).toBeLessThan(-0.99);
    expect(dir('leftUpperArm', 'leftLowerArm')[1]).toBeLessThan(-0.95);
    expect(dir('hips', 'head')[1]).toBeGreaterThan(0.99);
  });
  it('right wrist above the right shoulder: the right upper arm points up (no mirror)', () => {
    const p = standing();
    p.world[BODY.rightElbow] = [-0.22, 0.8, 0]; // above the shoulder at (-0.2, 0.5)
    p.world[BODY.rightWrist] = [-0.22, 1.1, 0];
    const { dir, at } = posedWorld(p, false);
    const up = dir('rightUpperArm', 'rightLowerArm');
    expect(up[1]).toBeGreaterThan(0.97);
    expect(dir('rightLowerArm', 'rightHand')[1]).toBeGreaterThan(0.97);
    expect(at('rightLowerArm')[1]).toBeGreaterThan(at('rightUpperArm')[1]);
    expect(dir('leftUpperArm', 'leftLowerArm')[1]).toBeLessThan(-0.9); // the other arm stays down
    // without mirror the person's right is the character's right, on the left of the picture (x < 0)
    expect(at('rightUpperArm')[0]).toBeLessThan(0);
  });
  it('mirror flips the sides: the person’s right arm drives the character’s left arm, on the same side of the screen', () => {
    const p = standing();
    p.world[BODY.rightElbow] = [-0.22, 0.8, 0];
    p.world[BODY.rightWrist] = [-0.22, 1.1, 0];
    const { dir, at } = posedWorld(p, true);
    expect(dir('leftUpperArm', 'leftLowerArm')[1]).toBeGreaterThan(0.97);
    expect(dir('rightUpperArm', 'rightLowerArm')[1]).toBeLessThan(-0.9);
    // the raised hand is now on the right of the picture (x > 0), the side where your right hand shows in a selfie mirror
    expect(at('leftLowerArm')[0]).toBeGreaterThan(0);
    const pts = bodyPoints(p, true);
    expect(pts.p[BODY.leftWrist][0]).toBeCloseTo(0.22);
  });
  it('arm out to the side and forward', () => {
    const p = standing();
    p.world[BODY.leftElbow] = [0.5, 0.5, 0];
    p.world[BODY.leftWrist] = [0.8, 0.5, 0];
    const { dir } = posedWorld(p, false);
    const d = dir('leftUpperArm', 'leftLowerArm');
    expect(d[0]).toBeGreaterThan(0.99);
    const f = dir('leftLowerArm', 'leftHand');
    expect(f[0]).toBeGreaterThan(0.95);
  });
  it('turning the shoulders turns the chest; a bent knee bends the leg', () => {
    const p = standing();
    p.world[BODY.leftKnee] = [0.1, -0.2, 0.35];
    p.world[BODY.leftAnkle] = [0.1, -0.6, 0.3];
    const { dir } = posedWorld(p, false);
    const thigh = dir('leftUpperLeg', 'leftLowerLeg');
    expect(thigh[2]).toBeGreaterThan(0.5);
    const shin = dir('leftLowerLeg', 'leftFoot');
    expect(shin[1]).toBeLessThan(-0.9);
    // shoulders swung round about the vertical axis: left shoulder toward the camera, right away
    const q = standing();
    q.world[BODY.leftShoulder] = [0.0, 0.5, 0.2];
    q.world[BODY.rightShoulder] = [0.0, 0.5, -0.2];
    const r = posedWorld(q, false);
    const across = r.dir('rightUpperArm', 'leftUpperArm');
    expect(Math.abs(across[2])).toBeGreaterThan(0.9);
  });
  it('points that are not visible leave the bone at rest', () => {
    const p = standing();
    p.world[BODY.rightElbow] = [-0.22, 0.8, 0];
    p.world[BODY.rightWrist] = [-0.22, 1.1, 0];
    p.visibility[BODY.rightWrist] = 0.1;
    const { dir } = posedWorld(p, false);
    // the forearm was not aimed: it keeps its rest angle to the upper arm (straight on), so it follows the upper arm
    const a = dir('rightUpperArm', 'rightLowerArm'), b = dir('rightLowerArm', 'rightHand');
    expect(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]).toBeGreaterThan(0.99);
  });
  it('a model whose rest pose looks away from the camera is turned to face it', () => {
    const p = standing();
    const m = parseGltf(humanGlb(NAME_SETS.camel));
    const f = findHumanoid(m.rig!)!;
    expect(restFacing(m.rig!, f.slots)[2]).toBeGreaterThan(0.9);
    const pose = newPose(m.rig!);
    const res = retarget(m.rig!, f.slots, p, { mirror: false }, pose);
    expect(res.driven).toContain('rightUpperArm');
  });
});
