import { afterAll, describe, expect, it } from 'vitest';
import { mannequin, mannequinRadii } from '../character-mannequin';
import { newPose, resetPose, type Pose } from '../character-skin';
import { solidRigOf } from '../character-solid';
import type { RagdollValue } from '../../types';
import { poseWorld, angleAbout } from './build';
import { framesOf } from './frames';
import { characterPlacement } from './placement';
import { clearRagdollRuns, runsStarted } from './sim';
import { clockFrame, NO_RAGDOLL_BONES, ragdollPose } from './index';
import { parseGltf } from '../gen-gltf';
import { NAME_SETS, humanGlb } from '../character-testutil';
import { findHumanoid } from '../humanoid-bones';
import { worldRotations } from './build';
import { cross, mul, norm, qConj, qMul, qRot, restFacing, sub } from '../character-retarget';

const FPS = 30;
const base = { objectScale: 1, posX: 0, posY: 0, posZ: 0, rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0 };
const M = mannequin();
const rig = M.model.rig!;
const sr = solidRigOf(M.model, M.map, mannequinRadii())!;
const place = characterPlacement(base, 1, M.model);
const fr = framesOf(place);

const value = (o: Partial<RagdollValue> = {}): RagdollValue => ({ kind: 'ragdoll', startAt: 1, startNow: false, hit: null, floppy: 0.7, floor: 'feet', floorHeight: -1, gravity: 9.81, bounce: 0.1, friction: 0.8, ...o });
const stand = async (): Promise<Pose> => {
  const p = newPose(rig);
  resetPose(rig, p);
  return p;
};
const at = (ragdoll: RagdollValue, frame: number, model: object = M.model) =>
  ragdollPose({ ragdoll, time: { frame, fps: FPS, duration: 20, loop: false }, model, rig, map: M.map, sr, place, sample: stand, poseSig: 'still', ground: null });

/** Where the hips bone is, in scene space, after applying a frame to a copy of the standing pose. */
async function hipsOf(f: Awaited<ReturnType<typeof at>>) {
  const pose = await stand();
  f!.apply(pose);
  const w = poseWorld(rig, pose);
  return { pos: fr.point(w.pos[M.map.hips!]), pose, w };
}

afterAll(() => clearRagdollRuns());

describe('ragdoll of the mannequin', () => {
  it('has no influence before its start time', async () => {
    expect(await at(value({ startAt: 1 }), 0)).toBeNull();
    expect(await at(value({ startAt: 1 }), FPS - 1)).toBeNull();
    expect(await at(value({ startAt: Infinity }), 500)).toBeNull();
    expect(await at(value({ startAt: 1 }), FPS)).not.toBeNull();
  });

  it('starts exactly in the pose it had and builds a body for every piece', async () => {
    const f = (await at(value(), FPS))!;
    expect(f.bodies.map((b) => b.id)).toEqual(['hips', 'torso', 'head', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot']);
    const rest = await stand();
    const pose = await stand();
    f.apply(pose);
    for (let i = 0; i < rest.r.length; i++) expect(pose.r[i]).toBeCloseTo(rest.r[i], 4);
    for (let i = 0; i < rest.t.length; i++) expect(pose.t[i]).toBeCloseTo(rest.t[i], 4);
  });

  it('goes limp and ends up lying on the floor, lower than it started', async () => {
    const f0 = (await at(value(), FPS))!;
    const h0 = await hipsOf(f0);
    const f = (await at(value(), FPS + 150))!;
    const h = await hipsOf(f);
    expect(h.pos[1]).toBeLessThan(h0.pos[1] - 0.4);
    const floor = f.model.floorY!;
    for (const b of f.model.bodies) {
      const st = f.bodies.find((x) => x.id === b.id)!;
      const axis = qRot(st.q, [0, 1, 0]);
      const low = Math.min(st.pos[1] + axis[1] * b.half, st.pos[1] - axis[1] * b.half) - b.r;
      expect(low).toBeGreaterThan(floor - 0.03);
    }
    // everything came to rest near the floor (nothing stays standing)
    const high = Math.max(...f.bodies.map((b) => b.pos[1])) - floor;
    expect(high).toBeLessThan(0.5);
  });

  it('gives the same numbers for the same frame, and when scrubbing back', async () => {
    const a = (await at(value(), FPS + 40))!;
    const pa = await stand();
    a.apply(pa);
    await at(value(), FPS + 90);
    const b = (await at(value(), FPS + 40))!;
    const pb = await stand();
    b.apply(pb);
    expect(Array.from(pb.r)).toEqual(Array.from(pa.r));
    expect(Array.from(pb.t)).toEqual(Array.from(pa.t));
    const n = runsStarted();
    await at(value(), FPS + 40);
    expect(runsStarted()).toBe(n);
    // a run that starts again from nothing gives the same numbers
    clearRagdollRuns();
    const c = (await at(value(), FPS + 40))!;
    const pc = await stand();
    c.apply(pc);
    expect(Array.from(pc.r)).toEqual(Array.from(pa.r));
  });

  it('a hit on the left shoulder from the front makes it fall backward, away from the camera', async () => {
    const hit = value({ hit: { part: 'leftShoulder', dir: [0, 0, -1], strength: 12 } });
    const f0 = await hipsOf((await at(hit, FPS))!);
    const f1 = await hipsOf((await at(hit, FPS + 120))!);
    // the mannequin faces the camera (toward -z in the scene), so backward is +z
    expect(f1.pos[2]).toBeGreaterThan(f0.pos[2] + 0.2);
    // and without a hit it just drops in place
    const still = await hipsOf((await at(value(), FPS + 120))!);
    expect(f1.pos[2] - f0.pos[2]).toBeGreaterThan(Math.abs(still.pos[2] - f0.pos[2]) + 0.1);
  });

  it('keeps knees and elbows bending the right way only (real hinge limits, 0 to 150 degrees)', async () => {
    const rest = poseWorld(rig, await stand());
    const fRest = restFacing(rig, M.map);
    const m = M.map as Record<string, number>;
    let most = -9, least = 9;
    for (const [strength, part, dir] of [[25, 'chest', [0.3, 0.2, -1]], [40, 'leftKnee', [0, 0, 1]], [30, 'rightFoot', [1, 1, 0]]] as const) {
      const hit = value({ hit: { part, dir: [...dir], strength }, floppy: 1 });
      for (const frame of [FPS + 3, FPS + 6, FPS + 10, FPS + 25, FPS + 60, FPS + 140]) {
        const f = (await at(hit, frame))!;
        const pose = await stand();
        f.apply(pose);
        const w = poseWorld(rig, pose);
        for (const [up, low, next, sign] of [['leftUpperLeg', 'leftLowerLeg', 'leftFoot', -1], ['rightUpperLeg', 'rightLowerLeg', 'rightFoot', -1], ['leftUpperArm', 'leftLowerArm', 'leftHand', 1], ['rightUpperArm', 'rightLowerArm', 'rightHand', 1]] as const) {
          // the bend about the hinge line of the rest pose (knees fold backward, elbows forward)
          const axRest = norm(cross(norm(sub(rest.pos[m[next]], rest.pos[m[low]])), mul(fRest, sign)));
          const loc = qRot(qConj(rest.rot[m[up]]), axRest);
          const delta = qMul(qMul(qConj(w.rot[m[up]]), w.rot[m[low]]), qConj(qMul(qConj(rest.rot[m[up]]), rest.rot[m[low]])));
          const bend = angleAbout(delta, loc);
          most = Math.max(most, bend);
          least = Math.min(least, bend);
        }
      }
    }
    expect(most).toBeGreaterThan(0.3); // it really bent
    expect(most).toBeLessThan((156 * Math.PI) / 180);
    expect(least).toBeGreaterThan((-14 * Math.PI) / 180); // and never the wrong way
  });

  it('says what is missing when the character has no bones', async () => {
    await expect(
      ragdollPose({ ragdoll: value(), time: { frame: FPS, fps: FPS, duration: 20, loop: false }, model: {}, rig: null, map: null, sr: null, place, sample: stand, poseSig: '', ground: null }),
    ).rejects.toThrow(NO_RAGDOLL_BONES);
    // before the start nothing is asked of it
    expect(await ragdollPose({ ragdoll: value(), time: { frame: 0, fps: FPS, duration: 20, loop: false }, model: {}, rig: null, map: null, sr: null, place, sample: stand, poseSig: '', ground: null })).toBeNull();
  });

  it('wraps the clock by the project length when it loops', () => {
    expect(clockFrame({ frame: 70, fps: 10, duration: 5, loop: true })).toBe(20);
    expect(clockFrame({ frame: 70, fps: 10, duration: 5, loop: false })).toBe(70);
  });
});

/** Speeds between two frames' piece states, and the pieces' world pose, for the start-of-ragdoll checks. */
type Fr = NonNullable<Awaited<ReturnType<typeof at>>>;
function speeds(a: Fr, b: Fr, dt: number): { lin: number; ang: number } {
  let lin = 0, ang = 0;
  a.bodies.forEach((x, i) => {
    const y = b.bodies[i];
    lin = Math.max(lin, Math.hypot(y.pos[0] - x.pos[0], y.pos[1] - x.pos[1], y.pos[2] - x.pos[2]) / dt);
    const d = qMul(y.q, qConj(x.q));
    ang = Math.max(ang, (2 * Math.atan2(Math.hypot(d[0], d[1], d[2]), Math.abs(d[3]))) / dt);
  });
  return { lin, ang };
}
const endOf = (f: Fr, id: string, which: 'a' | 'b') => {
  const b = f.model.bodies.find((x) => x.id === id)!, st = f.bodies.find((x) => x.id === id)!;
  const ax = qRot(st.q, [0, 1, 0]), s = which === 'a' ? -b.half : b.half;
  return [st.pos[0] + ax[0] * s, st.pos[1] + ax[1] * s, st.pos[2] + ax[2] * s];
};

describe('the start of a ragdoll is calm', () => {
  it('no hit: nothing is flung, hands stay below the shoulders, it sags and lies still', async () => {
    const rd = value();
    const fs: Fr[] = [];
    for (let k = 0; k <= 15; k++) fs.push((await at(rd, FPS + k))!);
    for (let k = 1; k <= 9; k++) {
      const sp = speeds(fs[k - 1], fs[k], 1 / FPS);
      expect(sp.ang).toBeLessThan(8);
      expect(sp.lin).toBeLessThan(4);
    }
    for (const f of fs)
      for (const side of ['left', 'right']) expect(endOf(f, `${side}Hand`, 'a')[1]).toBeLessThan(endOf(f, `${side}UpperArm`, 'a')[1]);
    const h0 = fs[0].bodies[fs[0].model.hipsBody].pos;
    const end = (await at(rd, FPS + 3 * FPS))!;
    const hip = end.bodies[end.model.hipsBody].pos;
    expect(Math.hypot(hip[0] - h0[0], hip[2] - h0[2])).toBeLessThan(0.4);
    expect(hip[1] - end.model.floorY!).toBeLessThan(0.3);
    const before = (await at(rd, FPS + 3 * FPS - 3))!;
    const sp = speeds(before, end, 3 / FPS);
    expect(sp.lin).toBeLessThan(0.3);
    expect(sp.ang).toBeLessThan(1);
  });

  it('first sim frame writes every bone at the world rotation it had (mannequin and Mixamo-style rig)', async () => {
    const mx = parseGltf(humanGlb(NAME_SETS.mixamo));
    const h = findHumanoid(mx.rig!)!;
    const rigs = [
      { model: M.model, rig, map: M.map, sr },
      { model: mx, rig: mx.rig!, map: h.slots, sr: solidRigOf(mx, h.slots, mannequinRadii()) ?? solidRigOf(mx, h.slots)! },
    ];
    for (const r of rigs) {
      const pl = characterPlacement(base, 1, r.model);
      const mk = async () => { const p = newPose(r.rig); resetPose(r.rig, p); return p; };
      const f = (await ragdollPose({ ragdoll: value(), time: { frame: FPS, fps: FPS, duration: 20, loop: false }, model: r.model, rig: r.rig, map: r.map, sr: r.sr, place: pl, sample: mk, poseSig: 'q', ground: null }))!;
      const start = await mk();
      const pose = await mk();
      f.apply(pose);
      const w0 = worldRotations(r.rig, start.r), w1 = worldRotations(r.rig, pose.r);
      for (const b of f.model.bodies) {
        const d = Math.abs(w0[b.node].reduce((s, v, i) => s + v * w1[b.node][i], 0));
        expect((2 * Math.acos(Math.min(1, d)) * 180) / Math.PI).toBeLessThan(2);
      }
    }
    clearRagdollRuns();
  });

  it('the T-pose test rig also ends up lying and at rest', async () => {
    const mx = parseGltf(humanGlb(NAME_SETS.mixamo));
    const h = findHumanoid(mx.rig!)!;
    const rg = mx.rig!;
    const msr = solidRigOf(mx, h.slots, mannequinRadii()) ?? solidRigOf(mx, h.slots)!;
    const pl = characterPlacement(base, 1, mx);
    const mk = async () => { const p = newPose(rg); resetPose(rg, p); return p; };
    const get = (frame: number) => ragdollPose({ ragdoll: value(), time: { frame, fps: FPS, duration: 60, loop: false }, model: mx, rig: rg, map: h.slots, sr: msr, place: pl, sample: mk, poseSig: 't', ground: null });
    const f0 = (await get(FPS))!;
    const height = Math.max(...f0.bodies.map((b) => b.pos[1])) - f0.model.floorY!;
    const end = (await get(FPS + 3 * FPS))!;
    const before = (await get(FPS + 3 * FPS - 3))!;
    expect(Math.max(...end.bodies.map((b) => b.pos[1])) - end.model.floorY!).toBeLessThan(0.3 * height);
    const sp = speeds(before, end, 3 / FPS);
    expect(sp.lin).toBeLessThan(0.02 * height);
    expect(sp.ang).toBeLessThan(1);
    clearRagdollRuns();
  });
});
