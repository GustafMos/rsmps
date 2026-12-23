import { describe, expect, it } from 'vitest';
import { parseGltf } from './gen-gltf';
import { NAME_SETS, addMesh, addSkin, boxManGlb, boxMesh, humanGlb, inCentimetres, morphStripGlb, moveMatrices, pack, skinnedStripGlb, unpack, type GlbEdit } from './character-testutil';
import { applyPose, fitToRestPose, newSkeleton, sampleClip, type Skeleton } from './character-skin';
import { solidRigOf } from './character-solid';
import { findHumanoid } from './humanoid-bones';
import { mannequin } from './character-mannequin';
import type { ParsedModel } from './gen-model';

const STILL = 'Parts of this model are not attached to bones and stay still.';
const height = (m: ParsedModel) => m.bounds.max[1] - m.bounds.min[1];
const radii = (m: ParsedModel) => solidRigOf(m, findHumanoid(m.rig!)!.slots)!.radii;
/** Vertex `v` of a position array, to 4 places. */
const at = (p: Float32Array, v: number) => Array.from(p.slice(v * 3, v * 3 + 3), (x) => Math.round(x * 1e4) / 1e4 + 0);
/** The strip's clip "Bend" at its end: bone 1 a quarter turn about z. */
function bent(m: ParsedModel): Skeleton {
  const sk = newSkeleton(m);
  sampleClip(m.clips![0], 1, false, sk.pose);
  applyPose(sk);
  return sk;
}

describe('vertices in another unit than the bones', () => {
  it('takes the box of the rest pose instead of the unposed one', () => {
    const m = parseGltf(inCentimetres(skinnedStripGlb()));
    expect(height(m)).toBeCloseTo(200, 3); // the parser's box stays that of the unposed vertices
    const fit = fitToRestPose(m);
    expect(height(fit)).toBeCloseTo(2, 4);
    expect(fitToRestPose(m)).toBe(fit);
    expect(fit.positions).toBe(m.positions);
  });
  it('gives the Solid the same radii as the normal file', () => {
    const normal = fitToRestPose(parseGltf(pack(boxManGlb(NAME_SETS.camel))));
    const cm = fitToRestPose(parseGltf(inCentimetres(pack(boxManGlb(NAME_SETS.camel)))));
    expect(height(cm)).toBeCloseTo(height(normal), 4);
    const a = radii(normal), b = radii(cm);
    expect(Object.keys(b)).toEqual(Object.keys(a));
    for (const k of Object.keys(a) as (keyof typeof a)[]) expect(b[k]).toBeCloseTo(a[k]!, 4);
  });
  it('leaves every other model alone: the same object', () => {
    const turned = boxManGlb(NAME_SETS.camel);
    // rest pose not the bind pose: both upper arms hang down a bit
    const s = Math.sin(0.5), c = Math.cos(0.5);
    for (const node of turned.json.nodes) if (/UpperArm$/.test(node.name)) node.rotation = [0, 0, node.name.startsWith('Left') ? -s : s, c];
    for (const m of [parseGltf(skinnedStripGlb()), parseGltf(humanGlb(NAME_SETS.mixamo)), parseGltf(morphStripGlb()), parseGltf(pack(turned)), mannequin().model]) expect(fitToRestPose(m)).toBe(m);
  });
});

describe('several skins', () => {
  // the strip's vertices again, authored one unit to the side: its own inverse bind matrices bring them back
  const POS = [0.9, 0, 0, 1.1, 0, 0, 0.9, 1, 0, 1.1, 1, 0, 0.9, 2, 0, 1.1, 2, 0];
  const IDX = [0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4];
  const JOINTS = [0, 0, 0, 1, 1, 1];
  function second(reversed: boolean): ParsedModel {
    const f = unpack(skinnedStripGlb());
    const skin = reversed
      ? addSkin(f, [1, 0], moveMatrices([[-1, -1, 0], [-1, 0, 0]]))
      : addSkin(f, [0, 1], moveMatrices([[-1, 0, 0], [-1, -1, 0]]));
    addMesh(f, { pos: POS, idx: IDX, skin, joints: reversed ? JOINTS.map((j) => 1 - j) : JOINTS });
    return parseGltf(pack(f));
  }
  for (const reversed of [false, true]) {
    it(`both move with the bones (${reversed ? 'another joint order' : 'other inverse bind matrices'})`, () => {
      const m = second(reversed);
      expect(m.skin!.joints).toEqual(reversed ? [0, 1, 1, 0] : [0, 1, 0, 1]);
      expect(m.skin!.inverseBind.length).toBe(64);
      expect(Array.from(m.skin!.skinned)).toEqual(Array(12).fill(1));
      expect(m.notes).not.toContain(STILL);
      const p = bent(m).posed.positions;
      expect(at(p, 6 + 0)).toEqual([-0.1, 0, 0]);
      expect(at(p, 6 + 5)).toEqual([-1, 1.1, 0]);
      expect(at(p, 6 + 5)).toEqual(at(bent(parseGltf(skinnedStripGlb())).posed.positions, 5));
    });
  }
  it('the Solid counts the vertices of every skin', () => {
    const one = radii(parseGltf(pack(boxManGlb(NAME_SETS.camel))));
    const two = parseGltf(pack(boxManGlb(NAME_SETS.camel, { secondSkin: true })));
    expect(two.skin!.joints.length).toBe(34);
    expect(radii(two)).toEqual(one);
  });
  it('a broken second skin does not throw: its parts stay where they are', () => {
    const breakers: ((f: GlbEdit) => number)[] = [(f) => addSkin(f, []), (f) => addSkin(f, [0, 1], moveMatrices([[0, 0, 0]]))];
    for (const broken of breakers) {
      const f = unpack(skinnedStripGlb());
      // even under a bone, a part of an unusable skin is left as it was (listed after the strip: it is not the first skin)
      f.json.scenes[0].nodes.reverse();
      addMesh(f, { pos: POS, idx: IDX, skin: broken(f), joints: JOINTS, parent: 1, translation: [0, -1, 0] });
      const m = parseGltf(pack(f));
      expect(m.skin!.joints).toEqual([0, 1]);
      expect(Array.from(m.skin!.skinned.slice(6))).toEqual(Array(6).fill(0));
      expect(m.notes).toContain(STILL);
      expect(at(bent(m).posed.positions, 6 + 5)).toEqual([1.1, 2, 0]);
    }
  });
  it('morph targets of a second skin’s mesh work', () => {
    const f = unpack(skinnedStripGlb());
    const target = POS.map((_, i) => (i === 0 ? 0.5 : 0));
    addMesh(f, { pos: POS, idx: IDX, skin: addSkin(f, [0, 1], moveMatrices([[-1, 0, 0], [-1, -1, 0]])), joints: JOINTS, target });
    const m = parseGltf(pack(f));
    expect(m.morph!.shapes.map((s) => Array.from(s.verts))).toEqual([[6]]);
    const sk = newSkeleton(m);
    sk.pose.w![0] = 1;
    applyPose(sk);
    expect(at(sk.posed.positions, 6)).toEqual([0.4, 0, 0]);
  });
});

describe('parts without weights', () => {
  it('a mesh hanging on a bone follows it rigidly, and at rest is where it was', () => {
    const f = unpack(skinnedStripGlb());
    addMesh(f, { ...boxMesh([0, 0.5, 0], [0.1, 0.1, 0.1]), parent: 1 }); // a "helmet" half a unit above bone 1
    const m = parseGltf(pack(f));
    expect(m.skin!.joints).toEqual([0, 1, 3]);
    expect(m.notes).not.toContain(STILL);
    const sk = newSkeleton(m);
    applyPose(sk);
    for (let i = 0; i < m.positions.length; i++) expect(sk.posed.positions[i]).toBeCloseTo(m.positions[i], 5);
    // the box comes first in the file (a child of bone 1): its corner 7 is (0.1, 1.6, 0.1): a quarter turn about (0, 1, 0)
    expect(at(bent(m).posed.positions, 7)).toEqual([-0.6, 1.1, -0.1]);
    expect(fitToRestPose(m)).toBe(m);
  });
  it('a mesh on an animated node that is no bone follows the animation', () => {
    const f = unpack(skinnedStripGlb());
    const cart = f.json.nodes.length;
    f.json.nodes.push({ name: 'Cart' });
    f.json.scenes[0].nodes.push(cart);
    addMesh(f, { ...boxMesh([3, 0, 0], [0.1, 0.1, 0.1]), parent: cart });
    f.json.animations[0].channels.push({ sampler: 0, target: { node: cart, path: 'rotation' } });
    const m = parseGltf(pack(f));
    expect(at(bent(m).posed.positions, 13)).toEqual([-0.1, 3.1, -0.1]);
  });
  it('a mesh outside the skeleton stays, and the note says so', () => {
    const f = unpack(skinnedStripGlb());
    addMesh(f, boxMesh([3, 0, 0], [0.1, 0.1, 0.1]));
    const m = parseGltf(pack(f));
    expect(m.skin!.joints).toEqual([0, 1]);
    expect(Array.from(m.skin!.skinned.slice(6))).toEqual(Array(8).fill(0));
    expect(m.notes).toContain(STILL);
    expect(at(bent(m).posed.positions, 13)).toEqual([3.1, 0.1, -0.1]);
  });
});
