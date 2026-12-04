import { describe, expect, it } from 'vitest';
import { parseGltf } from './gen-gltf';
import { morphStripGlb, skinnedStripGlb } from './character-testutil';
import { applyPose, newSkeleton, resetPose, sampleClip } from './character-skin';
import { mannequin } from './character-mannequin';
import { findHumanoid } from './humanoid-bones';
import { applyMorphs } from './character-skin';
import {
  STANDARD_SHAPES, driveFace, eyeAngles, faceMapOf, headFrame, mirrorExpressions, mirrorHead, setFaceWeights, splitHead, standardName, vrmWeights,
} from './character-face';
import { qAxisAngle, qMul, qRot, restRotation } from './character-retarget';
import type { FacePerson } from '../types';
import type { Quat } from './character-skin';

const person = (expressions: Record<string, number>, head: Quat = [0, 0, 0, 1]): FacePerson => ({ expressions, head, box: { x: 0, y: 0, w: 1, h: 1 }, points: [], score: 1 });
const angle = (q: Quat) => 2 * Math.acos(Math.min(1, Math.abs(q[3])));

describe('face shapes in the glTF loader', () => {
  for (const where of ['mesh', 'primitive'] as const) {
    it(`reads morph targets, names (${where} extras) and default weights`, () => {
      const m = parseGltf(morphStripGlb({ extrasOn: where }));
      expect(m.morph!.shapes.map((s) => s.name)).toEqual(['jawOpen', 'blendShape1.EyeBlink_Left']);
      expect(m.morph!.shapes.map((s) => s.defaultWeight)).toEqual([0.5 * 0, 0.5]);
      expect(Array.from(m.morph!.shapes[0].verts)).toEqual([4, 5]); // only the vertices a shape moves are kept
      expect(Array.from(m.morph!.shapes[0].dPos)).toEqual([0.2, 0, 0, 0.2, 0, 0].map((x) => Math.fround(x)));
      expect(Array.from(m.morph!.shapes[1].verts)).toEqual([2]);
      expect(m.morph!.shapes[1].dNrm).toBeNull();
    });
  }
  it('a file without shapes has no morph', () => {
    expect(parseGltf(skinnedStripGlb()).morph).toBeUndefined();
  });
  it('reads the weights animation', () => {
    const m = parseGltf(morphStripGlb());
    expect(m.clips![0].channels[0].path).toBe('weights');
    const sk = newSkeleton(m);
    sampleClip(m.clips![0], 0.5, false, sk.pose);
    expect(sk.pose.w![0]).toBeCloseTo(0);
    expect(sk.pose.w![1]).toBeCloseTo(0.5);
    sampleClip(m.clips![0], 1, false, sk.pose);
    expect(sk.pose.w![1]).toBeCloseTo(1);
  });
  it('reads VRM 1.0 and 0.x expressions as binds', () => {
    const v1 = parseGltf(morphStripGlb({ vrm: '1' })).morph!.expressions;
    expect(v1).toEqual([{ name: 'aa', binds: [{ shape: 0, weight: 1 }] }, { name: 'happy', binds: [{ shape: 1, weight: 0.5 }] }]);
    const v0 = parseGltf(morphStripGlb({ vrm: '0' })).morph!.expressions;
    expect(v0.map((e) => e.name)).toEqual(['aa', 'happy']);
    expect(v0[1].binds[0].weight).toBeCloseTo(0.5);
  });
});

describe('morphs are added before skinning', () => {
  const m = parseGltf(morphStripGlb());
  it('moves the shape first, then the bones carry it', () => {
    const sk = newSkeleton(m);
    resetPose(m.rig!, sk.pose, m.morph);
    expect(sk.pose.w![1]).toBeCloseTo(0.5); // the mesh's default weight
    sk.pose.w![0] = 1;
    sk.pose.w![1] = 0;
    // bone 1 turned a quarter turn about z (as clip "Bend" does)
    const s = Math.SQRT1_2;
    sk.pose.r.set([0, 0, s, s], 1 * 4);
    applyPose(sk);
    const p = sk.posed.positions;
    // vertex 5 is (0.1, 2) + (0.2, 0) = (0.3, 2); about (0,1) a quarter turn gives (-1, 1.3); skinning first and adding after would give (-0.8, 1.1)
    expect(p[15]).toBeCloseTo(-1, 4);
    expect(p[16]).toBeCloseTo(1.3, 4);
    // a vertex no shape touches is as before
    expect(p[0]).toBeCloseTo(-0.1, 5);
  });
  it('switching a shape off restores the vertices; weight 0 shapes cost nothing', () => {
    const sk = newSkeleton(m);
    sk.pose.w![0] = 0.5; sk.pose.w![1] = 0;
    applyMorphs(sk);
    expect(sk.morphed!.pos[12]).toBeCloseTo(-0.1 + 0.1);
    sk.pose.w![0] = 0;
    applyMorphs(sk);
    expect(sk.morphed!.pos[12]).toBeCloseTo(-0.1);
    expect(sk.morphed!.pos[6 + 2]).toBeCloseTo(0);
  });
});

describe('expression names', () => {
  it('knows the standard names with prefixes, case and separators', () => {
    for (const n of STANDARD_SHAPES) expect(standardName(n)).toBe(n);
    expect(standardName('blendShape1.eyeBlinkLeft')).toBe('eyeBlinkLeft');
    expect(standardName('EYEBLINKLEFT')).toBe('eyeBlinkLeft');
    expect(standardName('ARKit_jawOpen')).toBe('jawOpen');
    expect(standardName('A_mouth_smile_right')).toBe('mouthSmileRight');
    expect(standardName('Face.M_F00_000_00_Fcl_EYE_Close')).toBeNull();
    expect(standardName('Joy')).toBeNull();
  });
  it('has 52 of them', () => {
    expect(new Set(STANDARD_SHAPES).size).toBe(52);
  });
});

describe('driving a model', () => {
  it('drives shapes named after the standard ones, case and prefix ignored', () => {
    const m = parseGltf(morphStripGlb());
    const map = faceMapOf(m.morph!);
    expect(Array.from(map.direct.keys()).sort()).toEqual(['eyeBlinkLeft', 'jawOpen']);
    const w = new Float32Array(2);
    setFaceWeights(map, { jawOpen: 0.7, eyeBlinkLeft: 0.25, eyeBlinkRight: 1 }, w, false);
    expect(w[0]).toBeCloseTo(0.7);
    expect(w[1]).toBeCloseTo(0.25);
    setFaceWeights(map, {}, w, false); // a missing name is 0, not the default weight
    expect(Array.from(w)).toEqual([0, 0]);
  });
  it('derives VRM presets (aa from jawOpen, happy from the smile) when the shapes have no standard names', () => {
    const m = parseGltf(morphStripGlb({ vrm: '1' }));
    // rename the shapes so only the expressions can drive them
    m.morph!.shapes.forEach((s, i) => (s.name = `Face.Shape_${i}`));
    const map = faceMapOf(m.morph!);
    expect(map.direct.size).toBe(0);
    const w = new Float32Array(2);
    setFaceWeights(map, { jawOpen: 0.8, mouthSmileLeft: 1, mouthSmileRight: 1 }, w, false);
    expect(w[0]).toBeCloseTo(0.8);
    expect(w[1]).toBeCloseTo(0.5 * 0.9); // bind weight 0.5 x happy 0.9
  });
  it('VRM 0.x groups work the same way', () => {
    const m = parseGltf(morphStripGlb({ vrm: '0' }));
    m.morph!.shapes.forEach((s, i) => (s.name = `Shape_${i}`));
    const w = new Float32Array(2);
    setFaceWeights(faceMapOf(m.morph!), { jawOpen: 1 }, w, false);
    expect(w[0]).toBeCloseTo(1);
  });
  it('vrmWeights: blink splits into both and one eye, surprise, funnel', () => {
    const v = vrmWeights({ eyeBlinkLeft: 1, eyeBlinkRight: 0.4 });
    expect(v.blink).toBeCloseTo(0.4);
    expect(v.blinkleft).toBeCloseTo(0.6);
    expect(v.blinkright).toBeCloseTo(0);
    expect(vrmWeights({ browInnerUp: 1, eyeWideLeft: 1, eyeWideRight: 1 }).surprised).toBeCloseTo(1);
    expect(vrmWeights({ jawOpen: 1, mouthPucker: 1 }).aa).toBeCloseTo(0.5);
    expect(vrmWeights({ eyeLookOutLeft: 1, eyeLookInRight: 1 }).lookleft).toBeCloseTo(1);
  });
  it('eye look turns eye bones (left eye out = toward +x)', () => {
    const a = eyeAngles({ eyeLookOutLeft: 1, eyeLookInRight: 1, eyeLookUpLeft: 1 });
    expect(a.left[0]).toBeGreaterThan(0.4);
    expect(a.right[0]).toBeGreaterThan(0.4);
    expect(a.left[1]).toBeLessThan(-0.4); // up = negative turn about x
    expect(a.right[1]).toBeCloseTo(0);
  });
});

describe('selfie mirror', () => {
  it('swaps Left and Right names, nothing else', () => {
    const m = mirrorExpressions({ eyeBlinkLeft: 1, mouthSmileRight: 0.5, jawOpen: 0.2, jawLeft: 0.3, browInnerUp: 0.1 });
    expect(m).toEqual({ eyeBlinkRight: 1, mouthSmileLeft: 0.5, jawOpen: 0.2, jawRight: 0.3, browInnerUp: 0.1 });
  });
  it('turns the head the other way round for yaw and roll, not for nodding', () => {
    const yaw = qAxisAngle([0, 1, 0], 0.5);
    const r = mirrorHead(yaw);
    expect(r[1]).toBeCloseTo(-yaw[1]);
    const nod = qAxisAngle([1, 0, 0], 0.5);
    expect(mirrorHead(nod)[0]).toBeCloseTo(nod[0]);
    expect(mirrorHead(nod)[3]).toBeCloseTo(nod[3]);
    const roll = qAxisAngle([0, 0, 1], 0.3);
    expect(mirrorHead(roll)[2]).toBeCloseTo(-roll[2]);
  });
  it('driveFace with mirror: the person’s left blink shows on the character’s right eye', () => {
    const mq = mannequin();
    const sk = newSkeleton(mq.model);
    const names = mq.model.morph!.shapes.map((s) => s.name);
    resetPose(mq.model.rig!, sk.pose, mq.model.morph);
    driveFace(mq.model.rig!, mq.map, mq.model.morph, person({ eyeBlinkLeft: 1 }), { mirror: true, hasBodyPose: false, facesAway: false }, sk.pose);
    expect(sk.pose.w![names.indexOf('eyeBlinkRight')]).toBe(1);
    expect(sk.pose.w![names.indexOf('eyeBlinkLeft')]).toBe(0);
    resetPose(mq.model.rig!, sk.pose, mq.model.morph);
    driveFace(mq.model.rig!, mq.map, mq.model.morph, person({ eyeBlinkLeft: 1 }), { mirror: false, hasBodyPose: false, facesAway: false }, sk.pose);
    expect(sk.pose.w![names.indexOf('eyeBlinkLeft')]).toBe(1);
  });
});

describe('head', () => {
  it('splits the turn 40 % neck, the rest head', () => {
    const q = qAxisAngle([0, 1, 0], 1);
    const { neck, head } = splitHead(q);
    expect(angle(neck)).toBeCloseTo(0.4, 4);
    expect(angle(head)).toBeCloseTo(1, 4);
  });
  it('turns the mannequin head to the side the face turns (rest pose, no body)', () => {
    const mq = mannequin();
    const rig = mq.model.rig!;
    const sk = newSkeleton(mq.model);
    resetPose(rig, sk.pose, mq.model.morph);
    // turn toward +x (the picture’s right): rotating +z toward +x is a positive turn about y
    driveFace(rig, mq.map, mq.model.morph, person({}, qAxisAngle([0, 1, 0], 0.6)), { mirror: false, hasBodyPose: false, facesAway: false }, sk.pose);
    const headNode = mq.map.head!;
    const neckNode = mq.map.neck!;
    const local = Array.from(sk.pose.r.slice(headNode * 4, headNode * 4 + 4)) as Quat;
    const lneck = Array.from(sk.pose.r.slice(neckNode * 4, neckNode * 4 + 4)) as Quat;
    expect(angle(lneck)).toBeCloseTo(0.4 * 0.6, 3);
    expect(angle(local)).toBeCloseTo(0.6 * 0.6, 3); // the head adds the other 60 %
    const fwd = qRot(qMul(lneck, local), [0, 0, 1]);
    expect(fwd[0]).toBeGreaterThan(0.5);
    // the rest of the body is untouched
    expect(Array.from(sk.pose.r.slice(mq.map.hips! * 4, mq.map.hips! * 4 + 4))).toEqual([0, 0, 0, 1]);
    void restRotation;
  });
  it('mirror turns the head the other way', () => {
    const mq = mannequin();
    const sk = newSkeleton(mq.model);
    driveFace(mq.model.rig!, mq.map, mq.model.morph, person({}, qAxisAngle([0, 1, 0], 0.6)), { mirror: true, hasBodyPose: false, facesAway: false }, sk.pose);
    const h = mq.map.head! * 4;
    expect(sk.pose.r[h + 1]).toBeLessThan(0);
  });
  it('a model that faces away is turned in its own back frame', () => {
    const q = qAxisAngle([0, 1, 0], 0.6);
    const away = headFrame(q, true, false);
    expect(away[1]).toBeCloseTo(q[1]);
    const alone = headFrame(qAxisAngle([1, 0, 0], 0.4), true, false);
    expect(alone[0]).toBeLessThan(0);
    expect(headFrame(q, false, true)).toEqual(q);
  });
});

describe('the mannequin face', () => {
  const mq = mannequin();
  const shapes = mq.model.morph!.shapes;
  it('has face shapes named after the standard ones, all of them known', () => {
    expect(shapes.map((s) => s.name)).toEqual(['eyeBlinkLeft', 'eyeBlinkRight', 'jawOpen', 'mouthSmileLeft', 'mouthSmileRight']);
    for (const s of shapes) expect(standardName(s.name)).toBe(s.name);
    expect(faceMapOf(mq.model.morph!).any).toBe(true);
    expect(findHumanoid(mq.model.rig!)).not.toBeNull();
  });
  it('draws eyes and a mouth in a second material, facing the camera side (+z)', () => {
    expect(mq.model.groups.length).toBe(2);
    expect(mq.model.materials.length).toBe(2);
    const g = mq.model.groups[1];
    const raw = mq.model.skin!.rawPositions;
    const rawN = mq.model.skin!.rawNormals;
    for (let t = g.start; t < g.start + g.count; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => mq.model.indices[t + k]);
      const e1 = [0, 1, 2].map((k) => raw[b * 3 + k] - raw[a * 3 + k]);
      const e2 = [0, 1, 2].map((k) => raw[c * 3 + k] - raw[a * 3 + k]);
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      expect(n[2]).toBeGreaterThan(0); // counter-clockwise seen from the front
      expect(rawN[a * 3 + 2]).toBeGreaterThan(0);
    }
  });
  it('each shape moves its own vertices', () => {
    const sk = newSkeleton(mq.model);
    const base = sk.posed.positions.slice();
    const move = (name: string) => {
      resetPose(mq.model.rig!, sk.pose, mq.model.morph);
      sk.pose.w![shapes.findIndex((s) => s.name === name)] = 1;
      applyPose(sk);
      const moved = new Set<number>();
      for (let v = 0; v < mq.model.vertexCount; v++) if (Math.hypot(sk.posed.positions[v * 3] - base[v * 3], sk.posed.positions[v * 3 + 1] - base[v * 3 + 1]) > 1e-4) moved.add(v);
      return moved;
    };
    resetPose(mq.model.rig!, sk.pose, mq.model.morph);
    applyPose(sk);
    base.set(sk.posed.positions);
    const left = move('eyeBlinkLeft');
    const right = move('eyeBlinkRight');
    const jaw = move('jawOpen');
    const smile = move('mouthSmileLeft');
    for (const s of [left, right, jaw, smile]) expect(s.size).toBeGreaterThan(5);
    for (const v of left) expect(right.has(v)).toBe(false);
    for (const v of left) expect(base[v * 3]).toBeLessThan(0 + 1); // engine x of the character's left eye is +x
    expect([...left].every((v) => base[v * 3] > 0)).toBe(true);
    expect([...right].every((v) => base[v * 3] < 0)).toBe(true);
    expect([...jaw].every((v) => base[v * 3 + 1] < 1.6)).toBe(true); // the mouth
  });
});
