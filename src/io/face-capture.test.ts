import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FACE_CAPTURE_MODEL } from '../engine/lib/face-capture-bridge';
import { createFaceCaptureRuntime, type LandmarkerLike, type RawFaceResult } from './face-capture';
import { sha256Hex } from './face-detect';

const file = new URL(`../../public/models/${FACE_CAPTURE_MODEL.file}`, import.meta.url);

describe('face capture runtime', () => {
  it('the shipped model file is the pinned one', async () => {
    const b = new Uint8Array(readFileSync(file));
    expect(b.length).toBe(FACE_CAPTURE_MODEL.bytes);
    expect(await sha256Hex(b)).toBe(FACE_CAPTURE_MODEL.sha256);
  });

  it('refuses a model file with another hash, and does not create the landmarker', async () => {
    let made = false;
    const rt = createFaceCaptureRuntime({ loadModel: async () => new Uint8Array([1, 2]), create: async () => { made = true; return {} as LandmarkerLike; } });
    await expect(rt.open()).rejects.toThrow(/not the expected/);
    expect(made).toBe(false);
  });

  const realModel = async () => new Uint8Array(readFileSync(file));
  const fakeLm = (log: string[]): LandmarkerLike => ({
    setOptions: (o) => { log.push(`opt:${o.runningMode ?? ''}${o.numFaces ?? ''}${o.minFaceDetectionConfidence ?? ''}`); },
    detectForVideo: (_i, t): RawFaceResult => {
      log.push(`t:${t}`);
      return {
        faceLandmarks: [Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.25, z: 0 }))],
        faceBlendshapes: [{ categories: [{ categoryName: '_neutral', score: 0.1 }, { categoryName: 'jawOpen', score: 0.7 }] }],
        facialTransformationMatrixes: [{ data: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -30, 1] }],
      };
    },
    close: () => { log.push('close'); },
  });

  it('prefers the graphics card, falls back to the processor, converts the output, and keeps timestamps rising', async () => {
    const log: string[] = [];
    const delegates: string[] = [];
    const rt = createFaceCaptureRuntime({
      loadModel: realModel,
      idleMs: 0,
      create: async (a) => {
        delegates.push(a.delegate);
        if (a.delegate === 'GPU') throw new Error('no gpu');
        return fakeLm(log);
      },
    });
    const engine = await rt.open();
    expect(delegates).toEqual(['GPU', 'CPU']);
    const rgba = new Uint8ClampedArray(8 * 8 * 4);
    const opts = { max: 1, minConfidence: 0.5 };
    const a = await engine.detect(rgba, 8, 8, 0, 'n1', opts);
    expect(a).toHaveLength(1);
    expect(a[0].expressions.jawOpen).toBe(0.7);
    expect(Object.keys(a[0].expressions)).toHaveLength(52);
    expect(a[0].head).toEqual([0, 0, 0, 1]);
    await engine.detect(rgba, 8, 8, 33, 'n1', opts);
    await engine.detect(rgba, 8, 8, 10, 'n1', opts); // time went back: tracking restarts, timestamp still rises
    const stamps = log.filter((l) => l.startsWith('t:')).map((l) => Number(l.slice(2)));
    expect(stamps[1]).toBeGreaterThan(stamps[0]);
    expect(stamps[2]).toBeGreaterThan(stamps[1]);
    expect(log.filter((l) => l === 'opt:IMAGE1')).toHaveLength(2); // first frame and the rewind
    expect(log).toContain('opt:0.5'); // the confidence was handed to the finder
    await rt.dispose();
    expect(log).toContain('close');
  });

  it('works with a landmarker that answers later (in a worker)', async () => {
    const rt = createFaceCaptureRuntime({
      loadModel: realModel,
      idleMs: 0,
      create: async () => ({
        setOptions: async () => undefined,
        detectForVideo: async (): Promise<RawFaceResult> => {
          await new Promise((r) => setTimeout(r, 5));
          return {
            faceLandmarks: [Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.25, z: 0 }))],
            faceBlendshapes: [{ categories: [{ categoryName: 'jawOpen', score: 0.7 }] }],
            facialTransformationMatrixes: [{ data: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -30, 1] }],
          };
        },
        close: () => undefined,
      }),
    });
    const engine = await rt.open();
    const faces = await engine.detect(new Uint8ClampedArray(8 * 8 * 4), 8, 8, 0, 'n', { max: 1, minConfidence: 0.5 });
    expect(faces).toHaveLength(1);
    expect(faces[0].expressions.jawOpen).toBeCloseTo(0.7);
    await rt.dispose();
  });
});
