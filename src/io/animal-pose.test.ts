import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ANIMAL_DETECTOR_MODEL, ANIMAL_POSE_MODEL } from '../engine/lib/animal-pose-bridge';
import { createAnimalPoseRuntime, skeletonFor, type DetectorLike } from './animal-pose';
import { sha256Hex } from './face-detect';

const detectorFile = new URL(`../../public/models/${ANIMAL_DETECTOR_MODEL.file}`, import.meta.url);
const poseFile = new URL(`../../public/models/${ANIMAL_POSE_MODEL.file}`, import.meta.url);

describe('animal pose runtime', () => {
  it('the shipped skeleton file is the pinned one', async () => {
    const b = new Uint8Array(readFileSync(poseFile));
    expect(b.length).toBe(ANIMAL_POSE_MODEL.bytes);
    expect(await sha256Hex(b)).toBe(ANIMAL_POSE_MODEL.sha256);
  });
  it('the shipped finder file is the pinned one', async () => {
    const b = new Uint8Array(readFileSync(detectorFile));
    expect(b.length).toBe(ANIMAL_DETECTOR_MODEL.bytes);
    expect(await sha256Hex(b)).toBe(ANIMAL_DETECTOR_MODEL.sha256);
  });

  it('refuses a finder file with another hash and makes no detector', async () => {
    let made = false;
    const rt = createAnimalPoseRuntime({ loadModel: async () => new Uint8Array([1, 2]), createDetector: async () => { made = true; return {} as DetectorLike; } });
    await expect(rt.open()).rejects.toThrow(/not the expected/);
    expect(made).toBe(false);
  });

  it('finds animals only, biggest first, and runs the skeleton on the crop', async () => {
    const real = new Uint8Array(readFileSync(detectorFile));
    const runs: Float32Array[] = [];
    const fakeOrt = {
      env: { wasm: {} },
      Tensor: class { constructor(public type: string, public data: Float32Array, public dims: number[]) {} },
      InferenceSession: {
        create: async () => ({
          inputNames: ['input'],
          outputNames: ['heatmaps'],
          run: async (feeds: Record<string, { data: Float32Array }>) => {
            runs.push(feeds.input.data);
            const hm = new Float32Array(17 * 56 * 56);
            for (let k = 0; k < 17; k++) hm[k * 3136 + 28 * 56 + 28] = 0.8; // every point in the middle of the crop
            return { heatmaps: { getData: async () => hm } };
          },
          release: async () => undefined,
        }),
      },
    };
    const detector: DetectorLike = {
      detect: () => [
        { box: [0, 0, 20, 20], label: 'person', score: 0.99 },
        { box: [10, 10, 30, 30], label: 'cat', score: 0.8 },
        { box: [20, 20, 90, 60], label: 'dog', score: 0.7 },
      ],
      close: () => undefined,
    };
    const rt = createAnimalPoseRuntime({
      loadOrt: async () => fakeOrt as never,
      loadModel: async (f) => (f === ANIMAL_DETECTOR_MODEL.file ? real : new Uint8Array(readFileSync(poseFile))),
      createDetector: async () => detector,
      idleMs: 0,
    });
    const eng = await rt.open();
    const rgba = new Uint8ClampedArray(100 * 80 * 4).fill(128);
    const found = await eng.detect(rgba, 100, 80, 0, 'k', { kind: 'all', max: 2, minConfidence: 0.4 });
    expect(found.map((f) => f.label)).toEqual(['dog', 'cat']);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toHaveLength(3 * 224 * 224);
    expect(found[0].points).toHaveLength(17);
    // every point in the middle of the crop = the middle of the box
    expect(found[0].points[0][0]).toBeCloseTo(55 / 100, 1);
    expect(found[0].points[0][1]).toBeCloseTo(40 / 80, 1);
    expect(found[0].box).toEqual([0.2, 0.25, 0.9, 0.75]);
    const dogsOnly = await eng.detect(rgba, 100, 80, 0, 'k', { kind: 'dog', max: 4, minConfidence: 0.4 });
    expect(dogsOnly.map((f) => f.label)).toEqual(['dog']);
    await rt.dispose();
  });

  it('the skeleton constants are consistent', () => {
    expect(ANIMAL_POSE_MODEL.input / ANIMAL_POSE_MODEL.heat).toBe(4);
    expect(typeof skeletonFor).toBe('function');
  });
});
