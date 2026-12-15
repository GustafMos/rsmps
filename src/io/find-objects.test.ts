import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { OBJECT_FINDER_MODEL, FIND_OBJECTS_MODEL, shapesModelPublished, type FindObjectsOptions } from '../engine/lib/find-objects-bridge';
import { COCO_NAMES, decodeSeg, parseLookFor, pickObjects } from '../engine/lib/find-objects-math';
import { shapeContains } from '../engine/lib/region-shape';
import { createFindObjectsCore } from './find-objects-core';
import { createFindObjectsRuntime } from './find-objects';
import { MODEL_CATALOGUE } from './model-catalogue';
import type { DetectorLike } from './object-finder';

const finderFile = new URL(`../../public/models/${OBJECT_FINDER_MODEL.file}`, import.meta.url);
const O: FindObjectsOptions = { sure: 0.4, max: 20, minArea: 0, lookFor: [], shapes: true };
const rgba = new Uint8ClampedArray(64 * 48 * 4).fill(128);

/** A fake RF-DETR-Seg Nano: 3 queries. #0 a person (left half of its box is the thing), #1 a bowl, #2 nothing sure. */
function fakeOrt(runs: { n: number }) {
  const N = 3, C = 91, S = 78;
  const dets = Float32Array.from([0.5, 0.5, 0.4, 0.6, 0.2, 0.2, 0.2, 0.2, 0.8, 0.8, 0.1, 0.1]);
  const labels = new Float32Array(N * C).fill(-8);
  labels[0 * C + 1] = 4; // person
  labels[1 * C + 51] = 1; // bowl
  labels[2 * C + 3] = -3;
  const masks = new Float32Array(N * S * S).fill(-5);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (x < 0.5 * S) masks[y * S + x] = 5; // person: everything left of the middle
  const t = (data: Float32Array) => ({ type: 'float32', getData: async () => data, dispose() {} });
  return {
    env: { wasm: {} },
    Tensor: class { constructor(public type: string, public data: Float32Array, public dims: number[]) {} },
    InferenceSession: {
      create: async () => ({ inputNames: ['input'], outputNames: ['dets', 'labels', 'masks'], run: async () => (runs.n++, { dets: t(dets), labels: t(labels), masks: t(masks) }), release: async () => {} }),
    },
  } as never;
}

describe('find objects: reading the shapes model answer', () => {
  it('turns the answer into boxes, everyday names and outlines', () => {
    const runs = { n: 0 };
    const core = createFindObjectsCore({ loadOrt: async () => fakeOrt(runs), hasWebGpu: async () => false, idleMs: 0, loadModel: async () => new Uint8Array(1), createDetector: async () => ({}) as DetectorLike });
    return (async () => {
      await core.setShapesModel(new Uint8Array([1]));
      const a = await core.detect(rgba, 64, 48, 0, 'k', O);
      expect(a.withShapes).toBe(true);
      expect(core.provider).toBe('wasm');
      expect(a.objects.map((o) => o.label)).toEqual(['person', 'bowl'].filter((l) => l === 'person' || O.sure < 0.74)); // bowl: sigmoid(1) = 0.73 is above 0.4
      const person = a.objects[0];
      expect(person.score).toBeCloseTo(0.982, 2);
      expect(person.box[0]).toBeCloseTo(0.3, 5);
      expect(person.box[3]).toBeCloseTo(0.8, 5);
      // the left half of the box is the thing, the right half is not
      expect(shapeContains(person.shape!, 0.2, 0.5)).toBe(true);
      expect(shapeContains(person.shape!, 0.8, 0.5)).toBe(false);
      await core.dispose();
    })();
  });

  it('applies How sure, Look for, Smallest size and At most', () => {
    const f = [
      { label: 'person', score: 0.9, box: [0, 0, 0.5, 0.5] as [number, number, number, number] },
      { label: 'person', score: 0.8, box: [0.01, 0, 0.5, 0.5] as [number, number, number, number] }, // a copy of the first
      { label: 'bowl', score: 0.6, box: [0.6, 0.6, 0.65, 0.65] as [number, number, number, number] },
      { label: 'cup', score: 0.3, box: [0.6, 0, 0.9, 0.3] as [number, number, number, number] },
    ];
    expect(pickObjects(f, { sure: 0.4, max: 9, minArea: 0, lookFor: [] }).map((x) => x.label)).toEqual(['person', 'bowl']);
    expect(pickObjects(f, { sure: 0.1, max: 9, minArea: 0, lookFor: ['cup'] }).map((x) => x.label)).toEqual(['cup']);
    expect(pickObjects(f, { sure: 0.4, max: 9, minArea: 0.01, lookFor: [] }).map((x) => x.label)).toEqual(['person']);
    expect(pickObjects(f, { sure: 0, max: 1, minArea: 0, lookFor: [] })).toHaveLength(1);
    expect(parseLookFor('Person, bowls ;Cup')).toEqual(['person', 'bowl', 'cup']);
    expect(COCO_NAMES[1]).toBe('person');
    expect(COCO_NAMES[51]).toBe('bowl');
    expect(decodeSeg({ dets: [], labels: [], masks: new Float32Array(0), n: 0, classes: 91, side: 78 })).toEqual([]);
  });

  it('falls back to boxes when the shapes model cannot run', async () => {
    const bad = { env: { wasm: {} }, InferenceSession: { create: async () => { throw new Error('no operator'); } } } as never;
    const det: DetectorLike = { detect: () => [{ box: [10, 10, 40, 30], label: 'Person', score: 0.8 }], close() {} };
    const core = createFindObjectsCore({ loadOrt: async () => bad, hasWebGpu: async () => false, idleMs: 0, loadModel: async () => new Uint8Array(readFileSync(finderFile)), createDetector: async () => det });
    await core.setShapesModel(new Uint8Array([1]));
    const a = await core.detect(rgba, 64, 48, 0, 'k', O);
    expect(a.withShapes).toBe(false);
    expect(a.objects[0]).toMatchObject({ label: 'person' });
    expect(a.objects[0].shape).toBeUndefined();
    await core.dispose();
  });
});

describe('find objects: run failures and odd answers', () => {
  const det: DetectorLike = { detect: () => [{ box: [10, 10, 40, 30], label: 'Person', score: 0.8 }], close() {} };
  const base = { hasWebGpu: async () => true, idleMs: 0, loadModel: async () => new Uint8Array(readFileSync(finderFile)), createDetector: async () => det };

  it('retries once on the processor when the graphics card fails while running', async () => {
    const runs = { n: 0 };
    const good = fakeOrt(runs) as { InferenceSession: { create: (b: unknown, o: { executionProviders: string[] }) => Promise<{ run: () => Promise<unknown> }> } };
    const used: string[] = [];
    const ort = {
      ...good,
      InferenceSession: {
        create: async (b: unknown, o: { executionProviders: string[] }) => {
          const s = await good.InferenceSession.create(b, o);
          used.push(o.executionProviders[0]);
          return o.executionProviders[0] === 'webgpu' ? { ...s, run: async () => { throw new Error('device lost'); } } : s;
        },
      },
    } as never;
    const core = createFindObjectsCore({ ...base, loadOrt: async () => ort });
    await core.setShapesModel(new Uint8Array([1]));
    const a = await core.detect(rgba, 64, 48, 0, 'k', O);
    expect(used).toEqual(['webgpu', 'wasm']);
    expect(a.withShapes).toBe(true);
    expect(a.shapesFailed).toBeUndefined();
    await core.dispose();
  });

  it('says the model failed (not that it is missing) when it cannot run at all', async () => {
    const bad = { env: { wasm: {} }, InferenceSession: { create: async () => { throw new Error('no operator'); } } } as never;
    const core = createFindObjectsCore({ ...base, loadOrt: async () => bad });
    await core.setShapesModel(new Uint8Array([1]));
    const a = await core.detect(rgba, 64, 48, 0, 'k', O);
    expect(a).toMatchObject({ withShapes: false, shapesFailed: true });
    await core.dispose();
  });

  it('reads pred_* output names and refuses a model that is not 91 classes', async () => {
    const ok = fakeOrt({ n: 0 }) as { InferenceSession: { create: () => Promise<{ run: () => Promise<Record<string, unknown>> }> } };
    const rename = (m: Record<string, string>, classes?: number) => ({
      ...ok,
      InferenceSession: {
        create: async () => {
          const s = await ok.InferenceSession.create();
          return { ...s, outputNames: ['pred_boxes', 'pred_logits', 'pred_masks'], run: async () => {
            const o = await s.run();
            const r = Object.fromEntries(Object.entries(o).map(([k, v]) => [m[k], v]));
            if (classes) r.pred_logits = { type: 'float32', getData: async () => new Float32Array(3 * classes).fill(-8), dispose() {} };
            return r;
          } };
        },
      },
    }) as never;
    const names = { dets: 'pred_boxes', labels: 'pred_logits', masks: 'pred_masks' };
    const a = createFindObjectsCore({ ...base, loadOrt: async () => rename(names) });
    await a.setShapesModel(new Uint8Array([1]));
    expect((await a.detect(rgba, 64, 48, 0, 'k', O)).withShapes).toBe(true);
    await a.dispose();
    const b = createFindObjectsCore({ ...base, loadOrt: async () => rename(names, 80) });
    await b.setShapesModel(new Uint8Array([1]));
    expect((await b.detect(rgba, 64, 48, 0, 'k', O)).shapesFailed).toBe(true);
    await b.dispose();
  });
});

describe('find objects: both models ship with the app', () => {
  it('finds boxes with the shipped finder and fetches nothing from the network', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const det: DetectorLike = { detect: () => [{ box: [0, 0, 32, 24], label: 'bowl', score: 0.9 }], close() {} };
    const rt = createFindObjectsRuntime({ loadModel: async () => new Uint8Array(readFileSync(finderFile)), createDetector: async () => det, idleMs: 0 });
    const eng = await rt.open();
    const a = await eng.detect(rgba, 64, 48, 0, 'k', { ...O, shapes: false });
    expect(a).toMatchObject({ withShapes: false, objects: [{ label: 'bowl', box: [0, 0.0, 0.5, 0.5] }] });
    expect(fetchSpy).not.toHaveBeenCalled();
    await rt.dispose();
    vi.unstubAllGlobals();
  });

  it('asks for the shapes file in the app\'s own models folder, checks it, and falls back to boxes when it is not the pinned file', async () => {
    const asked: string[] = [];
    const det: DetectorLike = { detect: () => [{ box: [0, 0, 32, 24], label: 'bowl', score: 0.9 }], close() {} };
    const core = createFindObjectsCore({
      loadOrt: async () => fakeOrt({ n: 0 }),
      hasWebGpu: async () => false,
      idleMs: 0,
      loadModel: async (f) => (asked.push(f), new Uint8Array(readFileSync(finderFile))),
      createDetector: async () => det,
    });
    const a = await core.detect(rgba, 64, 48, 0, 'k', O);
    expect(asked).toContain(FIND_OBJECTS_MODEL.file);
    expect(a).toMatchObject({ withShapes: false, shapesFailed: true, objects: [{ label: 'bowl' }] });
    await core.dispose();
  });

  it('the finder file is the pinned shipped one, and the shapes model is pinned, shipped and not in the download list', () => {
    const b = new Uint8Array(readFileSync(finderFile));
    expect(b.length).toBe(OBJECT_FINDER_MODEL.bytes);
    expect(shapesModelPublished()).toBe(true);
    expect(FIND_OBJECTS_MODEL.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(statSync(new URL(`../../public/models/${FIND_OBJECTS_MODEL.file}`, import.meta.url)).size).toBe(FIND_OBJECTS_MODEL.bytes);
    expect(MODEL_CATALOGUE.some((m) => m.id === FIND_OBJECTS_MODEL.id)).toBe(false);
  });
});
