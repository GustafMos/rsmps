import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ANIMAL_DETECTOR_MODEL, ANIMAL_POSE_MODEL } from './animal-pose-bridge';

const read = (f: string) => readFileSync(new URL(`../../../${f}`, import.meta.url), 'utf8');

describe('animal pose notices', () => {
  it('credits the data, the backbone and the finder, with the finder file pinned', () => {
    const notices = read('THIRD_PARTY_NOTICES.md');
    const credits = read('CREDITS.md');
    for (const text of [notices, credits]) {
      expect(text).toMatch(/AP-10K/);
      expect(text).toMatch(/CC BY 4\.0/);
      expect(text).toMatch(/DINOv2/);
      expect(text).toMatch(/EfficientDet-Lite0/);
    }
    expect(notices).toContain(ANIMAL_DETECTOR_MODEL.sha256);
    expect(notices).toContain(ANIMAL_DETECTOR_MODEL.file);
    expect(notices).toContain(ANIMAL_POSE_MODEL.file);
    expect(read('docs/MOCAP.md')).toMatch(/AP-10K/);
  });
});
