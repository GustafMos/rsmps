import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FACE_DETECT_MODEL } from '../engine/lib/face-detect-bridge';
import { createFaceDetectRuntime, sha256Hex } from './face-detect';
import type { OrtLike } from './depth-ai';

const file = new URL(`../../public/models/${FACE_DETECT_MODEL.file}`, import.meta.url);
const bytes = () => new Uint8Array(readFileSync(file));

describe('face detect runtime', () => {
  it('the shipped model file is the pinned one', async () => {
    const b = bytes();
    expect(b.length).toBe(FACE_DETECT_MODEL.bytes);
    expect(await sha256Hex(b)).toBe(FACE_DETECT_MODEL.sha256);
  });

  it('refuses a model file with another hash, and does not load the runtime for it', async () => {
    let ortLoaded = false;
    const rt = createFaceDetectRuntime({
      loadModel: async () => new Uint8Array([1, 2, 3]),
      loadOrt: async () => {
        ortLoaded = true;
        return {} as OrtLike;
      },
    });
    await expect(rt.open()).rejects.toThrow(/not the expected/);
    expect(ortLoaded).toBe(false);
  });

  it('runs the real model (WebAssembly): a picture without faces gives none', async () => {
    const ort = (await import('onnxruntime-web')) as unknown as OrtLike;
    ort.env.wasm.numThreads = 1;
    const rt = createFaceDetectRuntime({ loadOrt: async () => ort, loadModel: async () => bytes(), idleMs: 0 });
    const engine = await rt.open();
    const rgba = new Uint8ClampedArray(160 * 96 * 4).fill(128);
    expect(await engine.detect(rgba, 160, 96, { threshold: 0.5, max: 4 })).toEqual([]);
    await rt.dispose();
  }, 60000);
});
