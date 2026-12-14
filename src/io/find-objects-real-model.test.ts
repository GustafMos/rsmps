/**
 * The real RF-DETR-Seg Nano file (public/models/rf-detr-seg-nano.onnx, 70 MB) on onnxruntime-web's WebAssembly backend, in Node.
 * It pins what the decode code relies on: the file is the pinned one, the tensor names, shapes and types, and that the answer reads
 * through `decodeSeg`. It uses a made-up picture (no photo is committed), so it asserts the contract, not what the model finds.
 * Takes a few seconds; lives in its own file so it can be left out of quick runs.
 */
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FIND_OBJECTS_MODEL } from '../engine/lib/find-objects-bridge';
import { decodeSeg } from '../engine/lib/find-objects-math';

describe('find objects: the real shapes model', () => {
  it('has the pinned bytes and answers with dets, labels and masks that decode', async () => {
    const bytes = new Uint8Array(readFileSync(new URL(`../../public/models/${FIND_OBJECTS_MODEL.file}`, import.meta.url)));
    expect(bytes.length).toBe(FIND_OBJECTS_MODEL.bytes);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(FIND_OBJECTS_MODEL.sha256);

    const ort = createRequire(import.meta.url)('onnxruntime-web') as typeof import('onnxruntime-web');
    ort.env.wasm.numThreads = 1;
    const session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
    expect(session.inputNames).toEqual(['input']);
    expect(session.outputNames).toEqual(['dets', 'labels', 'masks']);

    const S = FIND_OBJECTS_MODEL.input;
    const pixels = new Float32Array(3 * S * S);
    for (let c = 0; c < 3; c++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) pixels[c * S * S + y * S + x] = ((x / S + y / S + c / 3) % 1) * 4 - 2; // a smooth made-up picture
    const out = await session.run({ input: new ort.Tensor('float32', pixels, [1, 3, S, S]) });
    const N = 100, C = FIND_OBJECTS_MODEL.classes, M = FIND_OBJECTS_MODEL.maskSide;
    expect([out.dets.type, out.dets.dims]).toEqual(['float32', [1, N, 4]]);
    expect([out.labels.type, out.labels.dims]).toEqual(['float32', [1, N, C]]);
    expect([out.masks.type, out.masks.dims]).toEqual(['float32', [1, N, M, M]]);
    const dets = out.dets.data as Float32Array, labels = out.labels.data as Float32Array, masks = out.masks.data as Float32Array;
    for (const a of [dets, labels, masks]) expect(a.every(Number.isFinite)).toBe(true);
    // Boxes are centre x, centre y, width, height as shares of the picture.
    expect(dets.every((v) => v > -0.5 && v < 1.5)).toBe(true);
    // Nothing sure is needed: reading every query must work and give names and boxes inside the picture.
    const found = decodeSeg({ dets, labels, masks, n: N, classes: C, side: M }, 0);
    expect(found.length).toBeGreaterThan(0);
    for (const f of found) {
      expect(f.label.length).toBeGreaterThan(0);
      expect(f.box[0]).toBeGreaterThanOrEqual(0);
      expect(f.box[2]).toBeLessThanOrEqual(1);
    }
  }, 120_000);
});
