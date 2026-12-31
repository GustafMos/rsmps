import { describe, expect, it } from 'vitest';
import type { AnimalFound } from './animal-pose-bridge';
import { animalFace, animalFaceKind } from './match-animal-face';
import { setAnimalPoseService } from './animal-pose-bridge';
import { MATCHERS } from './match-matchers';

/** A cat with its eyes level at y = 0.4 and the nose below, in a square picture. The animal's right eye is on the picture's left. */
function cat(points: [number, number][] = [[0.6, 0.4], [0.4, 0.4], [0.5, 0.52]], pointScores = [0.9, 0.9, 0.9]): AnimalFound {
  const rest = Array.from({ length: 14 }, () => [0, 0] as [number, number]);
  return { label: 'cat', score: 0.9, box: [0.2, 0.2, 0.8, 0.9], points: [...points, ...rest], pointScores: [...pointScores, ...rest.map(() => 0)] };
}

describe('animal faces for Match Cut', () => {
  it('reads "cat face" and "dog face" as faces, other names not', () => {
    expect(animalFaceKind(['cat face'])).toBe('cat');
    expect(animalFaceKind(['dog head'])).toBe('dog');
    expect(animalFaceKind(['cat face', 'dog face'])).toBe('all');
    expect(animalFaceKind(['cat', 'cup'])).toBeNull();
  });

  it('centers between eyes and nose, sizes by the eyes and stays level', () => {
    const f = animalFace(cat(), 1000, 1000)!;
    expect(f.cx).toBeCloseTo(0.5);
    expect(f.cy).toBeCloseTo(0.44);
    expect(f.size).toBeCloseTo(0.48);
    expect(f.angle).toBeCloseTo(0);
  });

  it('lets the nose say which way is down when the eyes come swapped', () => {
    expect(animalFace(cat([[0.4, 0.4], [0.6, 0.4], [0.5, 0.52]]), 1000, 1000)!.angle).toBeCloseTo(0);
  });

  it('skips an animal whose face is not seen', () => {
    expect(animalFace(cat(undefined, [0.9, 0.05, 0.05]), 1000, 1000)).toBeNull();
  });

  it('asks the animal finder, not the thing finder', async () => {
    const kinds: string[] = [];
    setAnimalPoseService({
      open: async () => ({
        provider: 'test',
        detect: async (_rgba, _w, _h, _time, _key, o) => {
          kinds.push(o.kind);
          return [cat()];
        },
      }),
    });
    const matcher = await MATCHERS.object({ color: [], tolerance: 0, lookFor: 'Cat faces' });
    const found = await matcher.find(new Uint8ClampedArray(4), 1000, 1000);
    expect(found?.cx).toBeCloseTo(0.5);
    expect(kinds).toEqual(['cat']);
    setAnimalPoseService(null);
  });
});
