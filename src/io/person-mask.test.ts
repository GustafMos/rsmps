import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PERSON_MASK_BETTER_MODEL, PERSON_MASK_MODEL } from '../engine/lib/person-mask-bridge';
import { createPersonMaskRuntime, type MaskLike, type SegmenterLike } from './person-mask';
import { sha256Hex } from './face-detect';

const file = new URL(`../../public/models/${PERSON_MASK_MODEL.file}`, import.meta.url);
const realModel = async () => new Uint8Array(readFileSync(file));

const mask = (v: number, log: string[]): MaskLike => ({ width: 2, height: 2, getAsFloat32Array: () => new Float32Array(4).fill(v), close: () => { log.push('mask-close'); } });

describe('person mask runtime', () => {
  it('the shipped model file is the pinned one', async () => {
    const b = await realModel();
    expect(b.length).toBe(PERSON_MASK_MODEL.bytes);
    expect(await sha256Hex(b)).toBe(PERSON_MASK_MODEL.sha256);
  });

  it('refuses a model file with another hash, and does not create the segmenter', async () => {
    let made = false;
    const rt = createPersonMaskRuntime({ loadModel: async () => new Uint8Array([1, 2]), create: async () => { made = true; return {} as SegmenterLike; } });
    await expect(rt.open()).rejects.toThrow(/not the expected/);
    expect(made).toBe(false);
  });

  it('loads nothing until a node opens it', () => {
    let loaded = false;
    createPersonMaskRuntime({ loadModel: async () => { loaded = true; return new Uint8Array(); } });
    expect(loaded).toBe(false);
  });

  it('prefers the graphics card, falls back to the processor, takes the person mask (last of two), frees masks and keeps timestamps rising', async () => {
    const log: string[] = [];
    const delegates: string[] = [];
    const rt = createPersonMaskRuntime({
      loadModel: realModel,
      idleMs: 0,
      create: async (a) => {
        delegates.push(a.delegate);
        if (a.delegate === 'GPU') throw new Error('no gpu');
        return {
          segmentForVideo: (_i, t) => { log.push(`t:${t}`); return { confidenceMasks: [mask(0.1, log), mask(0.9, log)], close: () => { log.push('res-close'); } }; },
          close: () => { log.push('close'); },
        };
      },
    });
    const engine = await rt.open();
    expect(delegates).toEqual(['GPU', 'CPU']);
    const rgba = new Uint8ClampedArray(8 * 8 * 4);
    const a = await engine.segment(rgba, 8, 8, 0, 'n1');
    expect(a.width).toBe(2);
    expect(a.data[0]).toBeCloseTo(0.9);
    await engine.segment(rgba, 8, 8, 10, 'n1'); // time went back: the timestamp still rises
    const stamps = log.filter((l) => l.startsWith('t:')).map((l) => Number(l.slice(2)));
    expect(stamps[1]).toBeGreaterThan(stamps[0]);
    expect(log.filter((l) => l === 'mask-close')).toHaveLength(4);
    expect(log.filter((l) => l === 'res-close')).toHaveLength(2);
    await rt.dispose();
    expect(log).toContain('close');
  });
});

const better = new URL(`../../public/models/${PERSON_MASK_BETTER_MODEL.file}`, import.meta.url);
const files = async (file: string) => new Uint8Array(readFileSync(new URL(`../../public/models/${file}`, import.meta.url)));

/** A fake package: Fast answers background + person, Better six class maps (background = `bg`, the rest share what is left). */
const fakeSegmenters = (log: string[], bg = [1, 0.25, 0, 0.6]) => async (a: { model: Uint8Array }): Promise<SegmenterLike> => {
  const big = a.model.length === PERSON_MASK_BETTER_MODEL.bytes;
  log.push(`create:${big ? 'better' : 'fast'}`);
  const map = (values: number[]): MaskLike => ({ width: 2, height: 2, getAsFloat32Array: () => new Float32Array(values) });
  return {
    segmentForVideo: (_i, t) => {
      log.push(`${big ? 'better' : 'fast'}:${t}`);
      return { confidenceMasks: big ? [map(bg), ...[0, 1, 2, 3, 4].map(() => map(bg.map((v) => (1 - v) / 5)))] : [map([0, 0, 0, 0]), map([0.9, 0.9, 0.9, 0.9])] };
    },
    close: () => { log.push(`close:${big ? 'better' : 'fast'}`); },
  };
};

describe('person mask quality', () => {
  it('the shipped Better model file is the pinned one', async () => {
    const b = new Uint8Array(readFileSync(better));
    expect(b.length).toBe(PERSON_MASK_BETTER_MODEL.bytes);
    expect(await sha256Hex(b)).toBe(PERSON_MASK_BETTER_MODEL.sha256);
  });

  it('fetches the file of the chosen quality only', async () => {
    const asked: string[] = [];
    const rt = createPersonMaskRuntime({ loadModel: (f) => (asked.push(f), files(f)), idleMs: 0, create: fakeSegmenters([]) });
    await rt.open();
    await rt.open('fast');
    expect(asked).toEqual([PERSON_MASK_MODEL.file]);
    expect(rt.status!('better')).toEqual({ state: 'new' });
    const loading = rt.open('better');
    expect(rt.status!('better')).toEqual({ state: 'loading' });
    await loading;
    expect(rt.status!('better')).toEqual({ state: 'ready' });
    expect(asked).toEqual([PERSON_MASK_MODEL.file, PERSON_MASK_BETTER_MODEL.file]);
    await rt.dispose();
  });

  it('Better is 1 minus the background of six class maps, and the two live side by side', async () => {
    const log: string[] = [];
    const rt = createPersonMaskRuntime({ loadModel: files, idleMs: 0, create: fakeSegmenters(log) });
    const [fast, best] = [await rt.open('fast'), await rt.open('better')];
    const rgba = new Uint8ClampedArray(4 * 4 * 4);
    expect(Array.from((await best.segment(rgba, 4, 4, 0, 'a')).data).map((v) => Math.round(v * 100) / 100)).toEqual([0, 0.75, 1, 0.4]);
    expect((await fast.segment(rgba, 4, 4, 0, 'b')).data[0]).toBeCloseTo(0.9);
    expect(log.filter((l) => l.startsWith('create'))).toEqual(['create:fast', 'create:better']);
    await rt.dispose();
    expect(log).toContain('close:fast');
    expect(log).toContain('close:better');
  });

  it('a failed load is reported, then tried again when asked', async () => {
    let fail = true;
    const rt = createPersonMaskRuntime({ loadModel: async (f) => { if (fail) throw new Error('offline'); return files(f); }, idleMs: 0, create: fakeSegmenters([]) });
    await expect(rt.open('better')).rejects.toThrow('offline');
    expect(rt.status!('better')).toEqual({ state: 'failed', error: 'offline' });
    expect(rt.status!('fast')).toEqual({ state: 'new' });
    fail = false;
    await rt.open('better');
    expect(rt.status!('better')).toEqual({ state: 'ready' });
    await rt.dispose();
  });
});
