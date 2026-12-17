import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ANIMAL_DETECTOR_MODEL, ANIMAL_POSE_MODEL, ANIMAL_POSE_MODEL_GPU } from '../engine/lib/animal-pose-bridge';
import { createAnimalPoseRuntime, skeletonFor, type DetectorLike } from './animal-pose';
import { sha256Hex } from './face-detect';
import { followBox } from './animal-pose-core';
import { createWorkerAnimalPose } from './animal-pose-proxy';
import { WorkerUnavailable, type WorkerLike } from './mediapipe-proxy';

const detectorFile = new URL(`../../public/models/${ANIMAL_DETECTOR_MODEL.file}`, import.meta.url);
const poseGpuFile = new URL(`../../public/models/${ANIMAL_POSE_MODEL_GPU.file}`, import.meta.url);
const poseFile = new URL(`../../public/models/${ANIMAL_POSE_MODEL.file}`, import.meta.url);

describe('animal pose runtime', () => {
  it('the shipped skeleton file is the pinned one', async () => {
    const b = new Uint8Array(readFileSync(poseFile));
    expect(b.length).toBe(ANIMAL_POSE_MODEL.bytes);
    expect(await sha256Hex(b)).toBe(ANIMAL_POSE_MODEL.sha256);
  });
  it('the shipped graphics card file is the pinned one', async () => {
    const b = new Uint8Array(readFileSync(poseGpuFile));
    expect(b.length).toBe(ANIMAL_POSE_MODEL_GPU.bytes);
    expect(await sha256Hex(b)).toBe(ANIMAL_POSE_MODEL_GPU.sha256);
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

  /** Fakes: a skeleton session that puts every point at `at` (heatmap cell) and counts runs; a finder that counts calls. */
  function rig(o: { gpu?: boolean; gpuCreateFails?: boolean; gpuRunFails?: boolean; } = {}, extra: Partial<Parameters<typeof createAnimalPoseRuntime>[0]> = {}) {
    const log = { created: [] as string[][], runs: 0, detects: 0, detectorsMade: 0, minScores: [] as number[] };
    const real = new Uint8Array(readFileSync(detectorFile));
    const pose = new Uint8Array(readFileSync(poseFile));
    const poseGpu = o.gpu ? new Uint8Array(readFileSync(poseGpuFile)) : pose;
    const ort = {
      env: { wasm: {} },
      Tensor: class { constructor(public type: string, public data: Float32Array, public dims: number[]) {} },
      InferenceSession: {
        create: async (_m: Uint8Array, opt: { executionProviders: string[] }) => {
          log.created.push(opt.executionProviders);
          if (opt.executionProviders[0] === 'webgpu' && o.gpuCreateFails) throw new Error('no adapter');
          const onGpu = opt.executionProviders[0] === 'webgpu';
          return {
            inputNames: ['input'],
            outputNames: ['heatmaps'],
            run: async () => {
              if (onGpu && o.gpuRunFails) throw new Error('shader failed');
              log.runs++;
              const hm = new Float32Array(17 * 56 * 56);
              // points spread over the crop
              for (let k = 0; k < 17; k++) hm[k * 3136 + (10 + 8 * Math.floor(k / 5)) * 56 + 10 + 8 * (k % 5)] = 0.8;
              return { heatmaps: { getData: async () => hm } };
            },
            release: async () => undefined,
          };
        },
      },
    };
    const detector: DetectorLike = {
      detect: (_i, min) => {
        log.detects++;
        log.minScores.push(min);
        return [{ box: [10, 10, 70, 60], label: 'cat', score: 0.9 }];
      },
      close: () => undefined,
    };
    const rt = createAnimalPoseRuntime({
      loadOrt: async () => ort as never,
      loadModel: async (f) => (f === ANIMAL_DETECTOR_MODEL.file ? real : f === ANIMAL_POSE_MODEL.file ? pose : f === ANIMAL_POSE_MODEL_GPU.file ? poseGpu : new Uint8Array([9, 9, 9])),
      createDetector: async () => { log.detectorsMade++; return detector; },
      hasWebGpu: async () => !!o.gpu,
      idleMs: 0,
      ...extra,
    });
    return { rt, log };
  }
  const frame = (grey = 128) => new Uint8ClampedArray(100 * 80 * 4).fill(grey);
  const opts = { kind: 'all' as const, max: 1, minConfidence: 0.4 };

  it('while playing runs the finder only every Nth picture; exact frames always run it', async () => {
    const { rt, log } = rig();
    const eng = await rt.open();
    const live = { ...opts, live: true, findEvery: 4 };
    for (let i = 0; i < 8; i++) await eng.detect(frame(10 + i), 100, 80, i * 33, 'k', live); // each picture differs
    expect(log.detects).toBe(2); // pictures 0 and 4
    expect(log.runs).toBe(8); // the skeleton runs on every picture
    await eng.detect(frame(99), 100, 80, 999, 'k', { ...opts, findEvery: 4 }); // not live: exact
    expect(log.detects).toBe(3);
    await eng.detect(frame(98), 100, 80, 1000, 'k', { ...live, findEvery: 1 }); // 1 = every picture
    expect(log.detects).toBe(4);
  });

  it('followBox grows the box around the confident points', () => {
    const b = followBox({ box: [0.4, 0.4, 0.6, 0.6], points: [[0.3, 0.5], [0.9, 0.9]], pointScores: [0.9, 0.1] });
    expect(b[0]).toBeCloseTo(0.3 - 0.03, 5); // point 0 widens it, 0.1 grow
    expect(b[2]).toBeCloseTo(0.6 + 0.03, 5); // the unsure point is ignored
  });

  it('uses the processor without a graphics card, with one run per animal', async () => {
    const { rt, log } = rig();
    const eng = await rt.open();
    await eng.detect(frame(), 100, 80, 0, 'k', opts);
    expect(eng.provider).toBe('wasm');
    expect(log.created).toEqual([['wasm']]);
    expect(log.runs).toBe(1);
  });

  it('uses the graphics card when there is one, with one run per animal', async () => {
    const { rt, log } = rig({ gpu: true });
    const eng = await rt.open();
    const found = await eng.detect(frame(), 100, 80, 0, 'k', opts);
    expect(eng.provider).toBe('webgpu');
    expect(log.created).toEqual([['webgpu']]);
    expect(log.runs).toBe(1);
    expect(found[0].points).toHaveLength(17);
    expect(ANIMAL_POSE_MODEL_GPU.file).toBe('animal-pose-vits14-w16.onnx');
  });

  it('falls back to the processor for good when the card cannot make the session', async () => {
    const { rt, log } = rig({ gpu: true, gpuCreateFails: true });
    const eng = await rt.open();
    await eng.detect(frame(), 100, 80, 0, 'k', opts);
    expect(eng.provider).toBe('wasm');
    expect(log.created).toEqual([['webgpu'], ['wasm']]);
  });

  it('falls back to the processor when the first run on the card throws', async () => {
    const { rt, log } = rig({ gpu: true, gpuRunFails: true });
    const eng = await rt.open();
    const found = await eng.detect(frame(), 100, 80, 0, 'k', opts);
    expect(found).toHaveLength(1);
    expect(eng.provider).toBe('wasm');
    expect(log.created).toEqual([['webgpu'], ['wasm']]);
    expect(log.runs).toBe(1);
  });

  it('makes the finder once and never changes its options per frame', async () => {
    const { rt, log } = rig();
    const eng = await rt.open();
    await eng.detect(frame(), 100, 80, 0, 'a', opts);
    await eng.detect(frame(), 100, 80, 33, 'a', { ...opts, minConfidence: 0.6 });
    expect(log.detectorsMade).toBe(1);
  });

  it('runs the finder on every job with a new picture', async () => {
    const { rt, log } = rig();
    const eng = await rt.open();
    for (let i = 0; i < 5; i++) await eng.detect(frame(100 + i), 100, 80, i * 33, 'live', opts);
    expect(log.detects).toBe(5);
    expect(log.runs).toBe(5);
  });

  it('does not search a picture that did not change (a still, a paused video), but does when the picture or the settings change', async () => {
    const { rt, log } = rig();
    const eng = await rt.open();
    const a = await eng.detect(frame(), 100, 80, 0, 'still', opts);
    for (let i = 1; i < 6; i++) expect(await eng.detect(frame(), 100, 80, i * 33, 'still', opts)).toEqual(a);
    expect(log.detects).toBe(1);
    expect(log.runs).toBe(1);
    await eng.detect(frame(), 100, 80, 200, 'still', { ...opts, max: 2 });
    expect(log.detects).toBe(2);
    await eng.detect(frame(7), 100, 80, 233, 'still', opts);
    expect(log.detects).toBe(3);
    await eng.detect(frame(), 100, 80, 266, 'other', opts); // another node asks: its own answer
    expect(log.detects).toBe(4);
  });

  it('runs in a worker when it can: a moved copy of the picture, plain animals back, and falls back to the page when none starts', async () => {
    const log: { op: string; transfer: number }[] = [];
    const w: WorkerLike = {
      onmessage: null,
      onerror: null,
      terminate: () => undefined,
      postMessage(msg: any, transfer: Transferable[] = []) { // eslint-disable-line @typescript-eslint/no-explicit-any
        log.push({ op: msg.op, transfer: transfer.length });
        setTimeout(() => {
          const result = msg.op === 'open' ? { provider: 'webgpu' } : msg.op === 'detect' ? { found: [{ label: 'cat' }], provider: 'webgpu' } : undefined;
          if (msg.op !== 'dispose') w.onmessage?.({ data: { id: msg.id, ok: true, result } });
        }, 1);
      },
    };
    const core = await createWorkerAnimalPose({ pageBase: 'http://x/' }, () => w);
    expect(await core.open()).toBe('webgpu');
    const pic = new Uint8ClampedArray(16);
    const found = await core.detect(pic, 2, 2, 0, 'k', opts);
    expect(found).toEqual([{ label: 'cat' }]);
    expect(pic.length).toBe(16); // the caller keeps its own picture
    expect(log.find((l) => l.op === 'detect')?.transfer).toBe(1);
    expect(core.provider).toBe('webgpu');

    // No worker can start: it runs on the page.
    const { rt, log: l2 } = rig({}, { where: 'worker', spawn: () => { throw new WorkerUnavailable('no workers here'); } });
    const eng = await rt.open();
    expect(await eng.detect(frame(), 100, 80, 0, 'k', opts)).toHaveLength(1);
    expect(l2.runs).toBe(1);
  });

  it('rebuilds after the worker dies once ready: the next open() makes a new worker', async () => {
    const workers: WorkerLike[] = [];
    const spawn = (): WorkerLike => {
      const w: WorkerLike = {
        onmessage: null,
        onerror: null,
        terminate: () => undefined,
        postMessage(msg: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
          setTimeout(() => {
            const result = msg.op === 'open' ? { provider: 'wasm' } : undefined;
            if (msg.op !== 'dispose') w.onmessage?.({ data: { id: msg.id, ok: true, result } });
          }, 1);
        },
      };
      workers.push(w);
      return w;
    };
    const { rt } = rig({}, { where: 'worker', spawn });
    await rt.open();
    expect(workers).toHaveLength(1);
    workers[0].onerror?.({ message: 'boom' } as never);
    await rt.open();
    expect(workers).toHaveLength(2);
  });

  it('does not keep a skeleton session when the finder cannot be made', async () => {
    let created = 0;
    let released = 0;
    const fakeOrt = { env: { wasm: {} }, Tensor: class {}, InferenceSession: { create: async () => { created++; return { inputNames: [], outputNames: [], run: async () => ({}), release: async () => { released++; } }; } } };
    const rt = createAnimalPoseRuntime({
      loadOrt: async () => fakeOrt as never,
      loadModel: async (f: string) => new Uint8Array(readFileSync(new URL(`../../public/models/${f}`, import.meta.url))),
      createDetector: async () => { throw new Error('no finder'); },
      hasWebGpu: async () => false,
    });
    await expect(rt.open()).rejects.toThrow(/no finder/);
    await expect(rt.open()).rejects.toThrow(/no finder/);
    expect(created - released).toBe(0);
  });
});
