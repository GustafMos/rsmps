import { describe, expect, it } from 'vitest';
import type { AnimalOne } from '../types';
import { animalMannequin, LEGS } from './animal-mannequin';
import { AP, animalAngles, idleAngles, newAnimalPose, poseAnimal, restAngles, walkSteps } from './animal-retarget';
import { worldMatrices } from './character-skin';

const deg = (r: number) => (r * 180) / Math.PI;

/** A cat seen from the side, head to the right, standing: the legs hang straight down. y is down in the picture. */
function standing(): AnimalOne {
  const pts: [number, number][] = Array.from({ length: 17 }, () => [0.5, 0.5]);
  const set = (i: number, x: number, y: number) => (pts[i] = [x, y]);
  set(AP.lEye, 0.78, 0.3); set(AP.rEye, 0.79, 0.3); set(AP.nose, 0.85, 0.34); set(AP.neck, 0.72, 0.32); set(AP.tail, 0.2, 0.35);
  set(AP.lSh, 0.66, 0.4); set(AP.lEl, 0.66, 0.6); set(AP.lFp, 0.67, 0.8);
  set(AP.rSh, 0.68, 0.4); set(AP.rEl, 0.68, 0.6); set(AP.rFp, 0.69, 0.8);
  set(AP.lHip, 0.26, 0.4); set(AP.lKnee, 0.26, 0.6); set(AP.lBp, 0.27, 0.8);
  set(AP.rHip, 0.28, 0.4); set(AP.rKnee, 0.28, 0.6); set(AP.rBp, 0.29, 0.8);
  return { points: pts, scores: pts.map(() => 0.9), box: [0.1, 0.2, 0.9, 0.85], score: 0.9, aspect: 1 };
}
const mirrored = (a: AnimalOne): AnimalOne => ({ ...a, points: a.points.map(([x, y]) => [1 - x, y] as [number, number]) });

describe('animalAngles (Animal Pose points -> side-view angles)', () => {
  it('faces right when the nose is right of the tail, left when it is left', () => {
    expect(animalAngles(standing()).facing).toBe(1);
    expect(animalAngles(mirrored(standing())).facing).toBe(-1);
  });
  it('gives the same angles for an animal and its mirror image (angles are measured from the nose)', () => {
    const a = animalAngles(standing()), b = animalAngles(mirrored(standing()));
    for (const leg of LEGS) {
      expect(b.legs[leg].up!).toBeCloseTo(a.legs[leg].up!, 5);
      expect(b.legs[leg].low!).toBeCloseTo(a.legs[leg].low!, 5);
    }
    expect(b.head!).toBeCloseTo(a.head!, 5);
  });
  it('reads leg bone angles: straight down is -90 degrees, a leg reaching forward is above that', () => {
    const a = animalAngles(standing());
    expect(deg(a.legs.fl.up!)).toBeCloseTo(-90, 3);
    expect(deg(a.legs.fl.low!)).toBeGreaterThan(-90); // the paw is a little further forward than the elbow
    const s = standing();
    s.points[AP.rEl] = [0.78, 0.5]; // right front elbow pushed forward and up: 45 degrees below the front
    s.points[AP.rSh] = [0.68, 0.4];
    const b = animalAngles(s);
    expect(deg(b.legs.fr.up!)).toBeCloseTo(-45, 0);
  });
  it('un-squashes the picture with its aspect ratio', () => {
    const s = standing();
    s.points[AP.rEl] = [0.78, 0.5]; // dx 0.1, dy 0.1
    s.points[AP.rSh] = [0.68, 0.4];
    const wide = animalAngles({ ...s, aspect: 2 }); // a picture twice as wide: dx counts double
    expect(deg(wide.legs.fr.up!)).toBeCloseTo(-26.57, 1);
  });
  it('leaves points the finder is not sure of at rest (null) and keeps the rest', () => {
    const s = standing();
    s.scores[AP.lEl] = 0.1;
    s.scores[AP.rKnee] = 0.29;
    const a = animalAngles(s);
    expect(a.legs.fl.up).toBeNull();
    expect(a.legs.fl.low).toBeNull();
    expect(a.legs.br.up).toBeNull();
    expect(a.legs.fr.up).not.toBeNull();
    expect(a.legs.bl.up).not.toBeNull();
  });
  it('has no head turn from a side view and some when the eyes are wide apart and the nose short', () => {
    expect(animalAngles(standing()).yaw).toBeCloseTo(0, 5);
    const f = standing();
    f.points[AP.lEye] = [0.7, 0.3]; f.points[AP.rEye] = [0.8, 0.3]; f.points[AP.nose] = [0.75, 0.36]; f.points[AP.neck] = [0.75, 0.3];
    expect(animalAngles(f).yaw).toBeGreaterThan(0.5);
  });
});

describe('poseAnimal', () => {
  const rest = animalMannequin('cat', [0.86, 0.5, 0.2]);
  const world = (pose: ReturnType<typeof newAnimalPose>) => {
    const w = new Float32Array(rest.model.rig!.nodes.length * 16);
    worldMatrices(rest.model.rig!, pose, w);
    return (name: string): [number, number, number] => {
      const o = rest.bone[name] * 16;
      return [w[o + 12], w[o + 13], w[o + 14]];
    };
  };
  it('stands on the floor in the rest pose, whatever the pose', () => {
    const pose = newAnimalPose(rest);
    poseAnimal(rest, restAngles(rest), pose);
    const at = world(pose);
    expect(Math.min(...LEGS.map((l) => at(`${l}Paw`)[1] - rest.pawR))).toBeCloseTo(0, 5);
    poseAnimal(rest, animalAngles(standing()), pose);
    const at2 = world(pose);
    expect(Math.min(...LEGS.map((l) => at2(`${l}Paw`)[1] - rest.pawR))).toBeCloseTo(0, 5);
  });
  it('turns the animal round when it faces left and keeps its legs on its own sides', () => {
    const pose = newAnimalPose(rest);
    poseAnimal(rest, animalAngles(standing()), pose);
    const right = world(pose);
    expect(right('head')[0]).toBeGreaterThan(right('pelvis')[0]);
    const rightZ = right('frUp')[2];
    poseAnimal(rest, animalAngles(mirrored(standing())), pose);
    const left = world(pose);
    expect(left('head')[0]).toBeLessThan(left('pelvis')[0]);
    expect(Math.sign(left('frUp')[2])).toBe(-Math.sign(rightZ));
  });
  it('points a leg bone the way the picture says', () => {
    const s = standing();
    s.points[AP.rEl] = [0.78, 0.5];
    s.points[AP.rSh] = [0.68, 0.4];
    const pose = newAnimalPose(rest);
    poseAnimal(rest, animalAngles(s), pose);
    const at = world(pose);
    const dx = at('frLow')[0] - at('frUp')[0], dy = at('frLow')[1] - at('frUp')[1];
    expect(deg(Math.atan2(dy, dx))).toBeCloseTo(-45, 0);
  });
  it('a leg with an unsure point stays in the rest pose', () => {
    const s = standing();
    s.scores[AP.rEl] = 0.05;
    const pose = newAnimalPose(rest);
    poseAnimal(rest, animalAngles(s), pose);
    const at = world(pose);
    // the lower leg copies the rest shape relative to its upper leg (both inherit the body, nothing aims them)
    const up = [at('frLow')[0] - at('frUp')[0], at('frLow')[1] - at('frUp')[1]];
    const r = [rest.at.frLow[0] - rest.at.frUp[0], rest.at.frLow[1] - rest.at.frUp[1]];
    expect(Math.hypot(up[0], up[1])).toBeCloseTo(Math.hypot(r[0], r[1]), 5);
  });
  it('the idle walk moves the legs over time and repeats exactly', () => {
    const a = idleAngles(rest, 0.25), b = idleAngles(rest, 1.25), c = idleAngles(rest, 0.5);
    expect(b.legs.fl.up).toBeCloseTo(a.legs.fl.up!, 6);
    expect(c.legs.fl.up).not.toBeCloseTo(a.legs.fl.up!, 3);
    expect(Math.abs(a.legs.fl.up! - a.legs.fr.up!)).toBeGreaterThan(0.01); // diagonal pairs
  });
});

describe('built animals', () => {
  it('cat and dog differ: the dog is taller with a longer nose', () => {
    const cat = animalMannequin('cat', [0.8, 0.5, 0.2]), dog = animalMannequin('dog', [0.8, 0.5, 0.2]);
    expect(dog.model.bounds.max[1]).toBeGreaterThan(cat.model.bounds.max[1] * 1.2);
    expect(dog.nose[0] - dog.at.head[0]).toBeGreaterThan(cat.nose[0] - cat.at.head[0]);
    expect(cat.model.skin!.joints.length).toBe(cat.model.rig!.nodes.length);
    expect(animalMannequin('cat', [0.8, 0.5, 0.2])).toBe(cat); // cached
  });
});

it('walks a whole number of steps per project loop, at least one', () => {
  expect(walkSteps(2)).toBe(2);
  expect(walkSteps(0.2)).toBe(1);
  expect(walkSteps(12)).toBe(10);
});
