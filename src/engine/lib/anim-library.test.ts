import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CLIP_LIST, CLIP_SOURCES, FRAME_VALUES, clipNow, stridePhase, clipSeconds, figureToStored, loadClip, mixPeople, samplePerson } from './anim-library';
import { mannequin } from './character-mannequin';
import { retarget } from './character-retarget';
import { newPose, worldMatrices } from './character-skin';
import type { BodyPerson } from '../types';

const personOf = (pts: [number, number, number][]): BodyPerson => ({ world: pts, image: pts.map(() => [0.5, 0.5] as [number, number]), visibility: pts.map(() => 1), score: 1 });

/** World position of a humanoid bone after the person is copied by the mannequin (Mirror on, the default). */
function bones(person: BodyPerson, mirror = true) {
  const m = mannequin();
  const rig = m.model.rig!;
  const pose = newPose(rig, m.model.morph);
  retarget(rig, m.map, person, { mirror }, pose);
  const w = new Float32Array(rig.nodes.length * 16);
  worldMatrices(rig, pose, w);
  const at = (slot: keyof typeof m.map): [number, number, number] => {
    const o = m.map[slot]! * 16;
    return [w[o + 12], w[o + 13], w[o + 14]];
  };
  return { at };
}

describe('anim library clips', () => {
  it('lists the built-in moves with ids the nodes rely on', () => {
    const ids = CLIP_LIST.map((c) => c.id);
    for (const id of ['idle', 'walk', 'run', 'jump', 'fall', 'wave', 'dance', 'sprint', 'jump-land', 'sit-idle', 'crouch-walk', 'punch-jab', 'death']) expect(ids).toContain(id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(CLIP_LIST.find((c) => c.id === 'jump')!.loop).toBe(false);
    expect(CLIP_LIST.find((c) => c.id === 'walk')!.loop).toBe(true);
  });

  it('the data file matches the list, and is small', () => {
    const json = JSON.parse(readFileSync('public/animations/quaternius-ual.json', 'utf8')) as { frameValues: number; clips: { id: string; loop: boolean; frames: number; offset: number }[] };
    const bin = readFileSync('public/animations/quaternius-ual.bin');
    expect(json.frameValues).toBe(FRAME_VALUES);
    expect(json.clips.map((c) => c.id)).toEqual(CLIP_SOURCES.filter((c) => c.source).map((c) => c.id));
    for (const c of json.clips) expect(c.loop).toBe(CLIP_SOURCES.find((s) => s.id === c.id)!.loop);
    const last = json.clips[json.clips.length - 1];
    expect(bin.length).toBe((last.offset + last.frames * FRAME_VALUES) * 2);
    expect(bin.length + readFileSync('public/animations/quaternius-ual.json').length).toBeLessThan(1_000_000);
  });

  it('every move has 33 finite points per frame and sane limb lengths', async () => {
    for (const info of CLIP_LIST) {
      const c = await loadClip(info.id);
      expect(c.points.length).toBe(c.frames * 33 * 3);
      expect(c.points.every(Number.isFinite)).toBe(true);
      for (let t = 0; t < clipSeconds(c); t += 0.1) {
        const p = samplePerson(c, t);
        expect(p.world.length).toBe(33);
        expect(p.image.length).toBe(33);
        const len = (a: number, b: number) => Math.hypot(p.world[a][0] - p.world[b][0], p.world[a][1] - p.world[b][1], p.world[a][2] - p.world[b][2]);
        expect(len(23, 25)).toBeGreaterThan(0.36);
        expect(len(23, 25)).toBeLessThan(0.48);
        expect(len(11, 13)).toBeGreaterThan(0.25);
        expect(len(11, 13)).toBeLessThan(0.33);
      }
    }
  });

  it('is cached, and unknown ids are an error', async () => {
    expect(await loadClip('walk')).toBe(await loadClip('walk'));
    expect(clipNow('walk')).toBe(await loadClip('walk'));
    await expect(loadClip('nope')).rejects.toThrow(/nope/);
  });

  it('loops wrap and one-shots hold the last frame', async () => {
    const walk = await loadClip('walk');
    const d = clipSeconds(walk);
    const a = samplePerson(walk, 0.3), b = samplePerson(walk, 0.3 + d), c = samplePerson(walk, 0.3 + 5 * d);
    expect(b.world[27][1]).toBeCloseTo(a.world[27][1], 4);
    expect(c.world[25][2]).toBeCloseTo(a.world[25][2], 4);
    // the seam is smooth: the step across the wrap is no bigger than the steps inside the cycle
    const step = (t0: number) => Math.abs(samplePerson(walk, t0 + 1 / 30).world[27][2] - samplePerson(walk, t0).world[27][2]);
    let biggest = 0;
    for (let k = 0; k < 30; k++) biggest = Math.max(biggest, step((k / 33) * d));
    expect(step(d - 1 / 30)).toBeLessThanOrEqual(biggest * 1.05);
    const jump = await loadClip('jump');
    const end = samplePerson(jump, clipSeconds(jump)), later = samplePerson(jump, 9);
    expect(later.world).toEqual(end.world);
    expect(samplePerson(jump, -3).world).toEqual(samplePerson(jump, 0).world);
  });

  it('the walk moves the legs and the arms opposite to each other', async () => {
    const walk = await loadClip('walk');
    const p = samplePerson(walk, 0); // left heel strike: the character's left foot forward
    const q = samplePerson(walk, clipSeconds(walk) / 2);
    // stored mirror-ready: the character's left foot is under the RIGHT landmark index (28) and its right foot under 27
    expect(p.world[28][2]).toBeGreaterThan(p.world[27][2] + 0.2);
    expect(q.world[27][2]).toBeGreaterThan(q.world[28][2] + 0.2);
    // left foot forward -> the left arm back (arm under indices 16, wrist) and the right arm forward (index 15)
    expect(p.world[15][2]).toBeGreaterThan(p.world[16][2] + 0.1);
  });

  it('crouching, sitting and rolling carry a hips lift; standing and the camera do not', async () => {
    const lift = async (id: string) => samplePerson(await loadClip(id), 0.5, { loop: false }).hipsLift!;
    expect(await lift('idle')).toBeGreaterThan(-0.12);
    expect(await lift('idle')).toBeLessThan(0.02);
    expect(await lift('crouch-idle')).toBeLessThan(-0.3);
    expect(await lift('sit-idle')).toBeLessThan(-0.25);
    expect(samplePerson(await loadClip('wave'), 0.5).hipsLift).toBeUndefined();
    const a = samplePerson(await loadClip('crouch-idle'), 0), b = samplePerson(await loadClip('wave'), 0);
    expect(mixPeople(a, b, 0.5).hipsLift).toBeCloseTo(a.hipsLift! / 2, 6);
  });

  it('walk, jog and sprint can be lined up by the foot that is forward', async () => {
    for (const id of ['walk', 'run', 'sprint']) {
      const c = await loadClip(id);
      const p = samplePerson(c, stridePhase(c) * clipSeconds(c));
      expect(p.world[28][2]).toBeGreaterThan(p.world[27][2]); // the character's left foot (stored under 28) is forward
    }
  });

  it('mixPeople blends and returns the ends untouched', async () => {
    const a = samplePerson(await loadClip('idle'), 0), b = samplePerson(await loadClip('run'), 0.2);
    expect(mixPeople(a, b, 0)).toBe(a);
    expect(mixPeople(a, b, 1)).toBe(b);
    const m = mixPeople(a, b, 0.5);
    expect(m.world[27][2]).toBeCloseTo((a.world[27][2] + b.world[27][2]) / 2, 6);
    expect(m.visibility.every((v) => v === 1)).toBe(true);
  });
});

describe('orientation with the default Mirror', () => {
  it("a move's LEFT arm moves the character's own LEFT arm, and it faces the camera", () => {
    const leftUp = personOf(figureToStored((f) => { f.L.arm = Math.PI / 2; f.L.elbow = 0; }));
    const { at } = bones(leftUp);
    // the left hand (at +x for a character facing +z) is held out in front, the right hand hangs
    expect(at('leftHand')[2]).toBeGreaterThan(0.35);
    expect(at('leftHand')[0]).toBeGreaterThan(0.1);
    expect(at('rightHand')[2]).toBeLessThan(0.1);
    expect(at('rightHand')[0]).toBeLessThan(-0.1);
    const rightUp = personOf(figureToStored((f) => { f.R.arm = Math.PI / 2; f.R.elbow = 0; }));
    const r = bones(rightUp);
    expect(r.at('rightHand')[2]).toBeGreaterThan(0.35);
    expect(r.at('leftHand')[2]).toBeLessThan(0.1);
    // with Mirror OFF the sides swap
    const off = bones(leftUp, false);
    expect(off.at('rightHand')[2]).toBeGreaterThan(0.35);
  });

  it('a leg swung forward is the character\'s same-side leg, knees bend forward, and the head stays upright', () => {
    const p = personOf(figureToStored((f) => { f.L.hip = 0.6; f.L.knee = 0.1; }));
    const { at } = bones(p);
    expect(at('leftLowerLeg')[2]).toBeGreaterThan(0.15);
    expect(at('rightLowerLeg')[2]).toBeLessThan(0.05);
    expect(at('head')[1]).toBeGreaterThan(1.5);
  });

  it('a real move: the jab punches with the character\'s LEFT hand under Mirror, and the character faces the camera', async () => {
    const jab = await loadClip('punch-jab');
    let best = { t: 0, z: -9 };
    for (let t = 0; t < clipSeconds(jab); t += 1 / 30) {
      const z = samplePerson(jab, t, { loop: false }).world[16][2]; // stored under the right landmark: the character's left wrist
      if (z > best.z) best = { t, z };
    }
    const { at } = bones(samplePerson(jab, best.t, { loop: false }));
    expect(at('leftHand')[2]).toBeGreaterThan(at('rightHand')[2] + 0.25);
    expect(at('leftHand')[0]).toBeGreaterThan(0); // and it is on the character's left side (+x for a character facing +z)
    // at rest the nose points to +z (toward the camera) and the left shoulder is at +x
    const idle = bones(samplePerson(await loadClip('idle'), 0));
    expect(idle.at('head')[1]).toBeGreaterThan(1.4);
    expect(idle.at('leftUpperArm')[0]).toBeGreaterThan(idle.at('rightUpperArm')[0]);
    const off = bones(samplePerson(jab, best.t, { loop: false }), false);
    expect(off.at('rightHand')[2]).toBeGreaterThan(off.at('leftHand')[2] + 0.25);
  });

  it('the walk, run and wave retarget without losing the body upright, with the right arm waving', async () => {
    for (const id of ['idle', 'walk', 'run', 'sprint', 'jump', 'fall', 'dance', 'sit-idle', 'crouch-walk', 'punch-jab', 'sword-attack']) {
      const c = await loadClip(id);
      for (let t = 0; t < clipSeconds(c); t += 0.17) {
        const { at } = bones(samplePerson(c, t));
        expect(at('head')[1]).toBeGreaterThan(1.3);
        expect(at('leftHand')[1]).toBeGreaterThan(0.2);
      }
    }
    const wave = await loadClip('wave');
    const { at } = bones(samplePerson(wave, 1));
    expect(at('rightHand')[1]).toBeGreaterThan(1.5); // the right hand is up by the head
    expect(at('leftHand')[1]).toBeLessThan(1.0);
  });
});
