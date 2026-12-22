import { describe, expect, it, beforeAll } from 'vitest';
import { loadClip, type AnimClip } from './anim-library';
import { parseActions, sequencePose, type SequenceSettings } from './action-sequence';
import { posedBones, posedMannequin } from './body-ground';
import { mannequin } from './character-mannequin';
import { HIPS_LIFT_REF_HEIGHT } from './character-retarget';
import type { BodyPerson } from '../types';

const MOVES = ['walk', 'idle', 'kneel-down', 'kneel', 'fall-side', 'lie-side', 'run'];
const clips = new Map<string, AnimClip>();
beforeAll(async () => {
  for (const m of MOVES) if (m !== 'idle') clips.set(m, await loadClip(m));
});

const settings = (text: string, more: Partial<SequenceSettings> = {}): SequenceSettings => ({ actions: parseActions(text, MOVES) as SequenceSettings['actions'], hurt: 0, hand: 'none', handSide: 'right', height: 1.75, seed: 1, ...more });
/** Model metres the body is lifted by, as the 3D Character does it for the mannequin. */
const liftOf = (p: BodyPerson) => {
  const { min, max } = mannequin().model.bounds;
  return (p.hipsLift! * (max[1] - min[1])) / HIPS_LIFT_REF_HEIGHT;
};
/** Every bone on the floor: forward includes the distance walked. */
const bonesAt = (p: BodyPerson, dist: number) => {
  const lift = liftOf(p);
  return Object.fromEntries(Object.entries(posedBones(p.world)).map(([k, v]) => [k, [v[0] - p.hipsShift![0], v[1] + lift, v[2] + p.hipsShift![1] + dist]]));
};
const lowest = (p: BodyPerson) => {
  const P = posedMannequin(p.world);
  let low = Infinity;
  for (let i = 1; i < P.length; i += 3) low = Math.min(low, P[i]);
  return low + liftOf(p);
};

describe('action list', () => {
  it('reads lines and says what is wrong', () => {
    expect(parseActions('9 idle\n0 walk speed=0.8 blend=0.2', MOVES)).toEqual([{ at: 0, move: 'walk', blend: 0.2, speed: 0.8 }, { at: 9, move: 'idle', blend: 0.4, speed: 1 }]);
    expect(parseActions('0 walk\nsoon fall', MOVES)).toContain('Line 2');
    expect(parseActions('0 swagger', MOVES)).toContain('no move "swagger"');
    expect(parseActions('0 walk fast', MOVES)).toContain('blend=0.4');
  });
});

describe('the walk', () => {
  for (const [hurt, speed] of [[0, 1.1], [0.6, 0.6], [1, 0.4]] as const)
    it(`keeps planted feet still (hurt ${hurt}, ${speed} m/s)`, () => {
      const s = settings('0 walk', { hurt, hand: hurt ? 'belly' : 'none' });
      for (const foot of ['leftToes', 'rightToes']) {
        let first: number | null = null;
        let worst = 0, planted = 0;
        for (let f = 0; f <= 6 * 30; f++) {
          const t = f / 30;
          const toe = bonesAt(sequencePose(s, clips, t, { distance: speed * t }), speed * t)[foot];
          if (toe[1] < 0.052) {
            planted++;
            first ??= toe[2];
            worst = Math.max(worst, Math.abs(toe[2] - first));
          } else first = null;
        }
        expect(planted).toBeGreaterThan(60);
        expect(worst).toBeLessThan(0.03);
      }
    });

  it('stands on the floor at every frame', () => {
    const s = settings('0 walk', { hurt: 0.7 });
    for (let f = 0; f < 90; f++) expect(Math.abs(lowest(sequencePose(s, clips, f / 30, { distance: (0.7 * f) / 30 })))).toBeLessThan(0.02);
  });

  it('limps: the hurt leg is on the ground for less time', () => {
    const s = settings('0 walk', { hurt: 0.8 });
    const still = { leftToes: 0, rightToes: 0 };
    let before = bonesAt(sequencePose(s, clips, 0, { distance: 0 }), 0);
    for (let f = 1; f < 300; f++) {
      const t = f / 30;
      const b = bonesAt(sequencePose(s, clips, t, { distance: 0.6 * t }), 0.6 * t);
      for (const k of ['leftToes', 'rightToes'] as const) if (b[k][1] < 0.052 && Math.abs(b[k][2] - before[k][2]) < 0.004) still[k]++;
      before = b;
    }
    const down = still;
    expect(down.rightToes).toBeLessThan(down.leftToes * 0.9);
  });
});

describe('down to the ground', () => {
  const s = settings('0 idle\n1 kneel-down\n2.2 kneel blend=0.2\n3 fall-side blend=0.2\n4.7 lie-side blend=0.2', { hurt: 0.5, hand: 'belly' });
  const at = (t: number) => sequencePose(s, clips, t, { distance: null });

  it('touches the ground without sinking, all the way down', () => {
    for (let f = 0; f < 180; f++) expect(Math.abs(lowest(at(f / 30)))).toBeLessThan(0.02);
  });

  it('rests knees when kneeling, hip, shoulder and head when lying', () => {
    const kneel = bonesAt(at(2.7), 0);
    for (const k of ['leftLowerLeg', 'rightLowerLeg']) expect(kneel[k][1]).toBeLessThan(0.1);
    const lie = bonesAt(at(5.5), 0);
    expect(lie.hips[1]).toBeLessThan(0.25);
    expect(lie.rightUpperArm[1]).toBeLessThan(0.22);
    expect(lie.head[1]).toBeLessThan(0.3);
  });

  it('keeps limb lengths through every crossfade', () => {
    for (let f = 0; f < 180; f++) {
      const p = at(f / 30).world;
      const d = (a: number, b: number) => Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1], p[a][2] - p[b][2]);
      for (const [a, b, l] of [[23, 25, 0.42], [25, 27, 0.41], [24, 26, 0.42], [11, 13, 0.29], [13, 15, 0.26], [12, 14, 0.29]]) expect(d(a, b)).toBeCloseTo(l, 2);
    }
  });

  it('puts the hand on the belly while up, and lets go on the ground', () => {
    const near = (t: number) => {
      const p = at(t).world;
      // stored points are mirror-ready: the character's right wrist is point 15, its right hip 23
      return Math.hypot(p[15][0] - p[23][0], p[15][1] - p[23][1] - 0.13, p[15][2] - p[23][2]);
    };
    expect(near(0.5)).toBeLessThan(0.17);
    expect(near(5.5)).toBeGreaterThan(0.2);
  });

  it('is the same frame whatever was asked before', () => {
    const a = at(3.4);
    at(0.3);
    at(5);
    expect(at(3.4)).toEqual(a);
  });

  it('leans with a slope when lying', () => {
    const flat = bonesAt(sequencePose(s, clips, 5.5, { distance: null }), 0);
    const up = bonesAt(sequencePose({ ...s, slopeSide: 15 }, clips, 5.5, { distance: null }), 0);
    expect(up.leftLowerLeg[1] - flat.leftLowerLeg[1]).not.toBeCloseTo(0, 2);
  });
});
