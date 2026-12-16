import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { testGpu } from '../../../testing';
import type { ProcessPartial, ProcessView } from '../../../types';
import { clothSettings } from '../presets';
import { Cloth } from '../solver';
import type { ClothSettings } from '../types';
import { cachedClothFrame, clothStatsLine, jobGpu, runClothCache, type ClothJobCtx, type ClothJobSetup } from './cloth-cache';
import { NeuralClothCpu } from './cpu';
import { NeuralClothGpu } from './gpu';
import { readNedoCheckpoint } from './pt';

const weights = readNedoCheckpoint(new Uint8Array(readFileSync('test-assets/nedo/2026-12-05.pt')));

/** A small sheet pinned along its top row; fps 60 = 5 small steps a frame. */
function sheet(nx: number, size = 0.5): { s: ClothSettings; start: Float64Array } {
  const s = { ...clothSettings({ width: size, height: size, fabric: 'cotton', quality: 'phone', fps: 60, pins: [] }), nx, ny: nx };
  s.pins = Array.from({ length: nx }, (_, i) => i);
  const start = new Float64Array(nx * nx * 3);
  for (let j = 0; j < nx; j++) for (let i = 0; i < nx; i++) {
    const k = (j * nx + i) * 3;
    start[k] = (i / (nx - 1)) * size;
    start[k + 1] = 1 - (j / (nx - 1)) * size;
  }
  return { s, start };
}

function memoryPartial(): ProcessPartial & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    names: () => [...files.keys()],
    read: async (n) => files.get(n) ?? null,
    write: async (n, d) => void files.set(n, new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength))),
    clear: async () => void files.clear(),
  };
}

/** A job context: `abortAt` aborts the signal at that call of `yield` (the user cancelled, or the card was lost). */
function rig(frames: number, opts: { abortAt?: number; partial?: ProcessPartial; device?: GPUDevice } = {}) {
  const ac = new AbortController();
  const stored = new Map<string, Float32Array>();
  const notes: string[] = [];
  let n = 0;
  const job: ClothJobCtx = {
    frames,
    signal: ac.signal,
    gpu: { device: opts.device ?? ({} as GPUDevice) },
    yield: async () => {
      if (n++ === opts.abortAt) ac.abort();
      if (ac.signal.aborted) throw new DOMException('cancelled', 'AbortError');
    },
    progress: (_f, note) => void (note && notes.push(note)),
    store: { array: (name, data) => void stored.set(name, data as Float32Array) } as ClothJobCtx['store'],
    ...(opts.partial ? { partial: opts.partial } : {}),
  };
  return { job, stored, notes, ac };
}

const { s: S8, start: START8 } = sheet(8);
const cpuSetup = (warmup = 2): ClothJobSetup => ({
  settings: S8,
  fast: S8,
  start: START8,
  warmup,
  inputsAt: () => ({}),
  stepper: () => new NeuralClothCpu(S8, weights, { iterations: 3 }),
});
const bytes = (a: Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

describe('Neural cloth job (Cache simulation)', () => {
  it('stores what the CPU reference gives: frame 0 is the XPBD run-up, the Neural cloth takes over with its velocity, 6 frames, 12 bytes a point', { timeout: 240_000 }, async () => {
    const { job, stored, notes } = rig(6);
    const out = await runClothCache(job, cpuSetup(2), 'sig-a');
    const xp = new Cloth(S8);
    xp.reset(START8);
    xp.step({});
    xp.step({});
    const ref = new NeuralClothCpu(S8, weights, { iterations: 3 });
    ref.reset(xp.pos, null, xp.vel);
    const want = new Float32Array(6 * 64 * 3);
    want.set(xp.pos, 0); // frame 0 is the XPBD frame 0
    for (let f = 1; f < 6; f++) {
      ref.step({});
      want.set(ref.pos, f * 64 * 3);
    }
    const got = stored.get('pos')!;
    expect(bytes(got.subarray(0, 64 * 3)).equals(bytes(Float32Array.from(xp.pos)))).toBe(true);
    expect(got.length).toBe(6 * 64 * 3);
    expect(bytes(got).equals(bytes(want))).toBe(true);
    expect(out.meta).toMatchObject({ sig: 'sig-a', frames: 6, count: 64 });
    expect(notes[notes.length - 1]).toMatch(/^Frame 6 of 6/);
    expect(clothStatsLine(out.meta)).toMatch(/ms a frame · .* ms a network run · longest slice/);
  });

  it('a cancelled job stores nothing and a stable job over the limit says so', { timeout: 240_000 }, async () => {
    const { job, stored } = rig(6, { abortAt: 3 });
    await expect(runClothCache(job, cpuSetup(2), 'sig-a')).rejects.toMatchObject({ name: 'AbortError' });
    expect(stored.size).toBe(0);
    const { job: big } = rig(400000);
    await expect(runClothCache(big, cpuSetup(0), 'sig-a')).rejects.toThrow(/more than the .* MB limit/);
  });

  it('goes on from its last save and gives the same bytes as a run that was never stopped', { timeout: 480_000 }, async () => {
    const whole = rig(7);
    await runClothCache(whole.job, cpuSetup(2), 'sig-a');
    const partial = memoryPartial();
    const first = rig(7, { abortAt: 6, partial });
    await expect(runClothCache(first.job, cpuSetup(2), 'sig-a', { saveEvery: 2 })).rejects.toMatchObject({ name: 'AbortError' });
    expect(first.stored.size).toBe(0);
    expect(partial.files.has('meta')).toBe(true);
    const second = rig(7, { partial });
    const frames: number[] = [];
    const setup = cpuSetup(2);
    const inputsAt = setup.inputsAt;
    await runClothCache(second.job, { ...setup, inputsAt: (j) => (frames.push(j), inputsAt(j)) }, 'sig-a', { saveEvery: 2 });
    expect(frames[0]).toBe(0);
    expect(frames[1]).toBeGreaterThanOrEqual(3); // it did not start from frame 1 again
    expect(bytes(second.stored.get('pos')!).equals(bytes(whole.stored.get('pos')!))).toBe(true);
    // a save made for other cloth is not used
    const other = rig(7, { partial });
    const seen: number[] = [];
    await runClothCache(other.job, { ...setup, inputsAt: (j) => (seen.push(j), inputsAt(j)) }, 'sig-b', { saveEvery: 100 });
    expect(seen.slice(0, 3)).toEqual([0, 1, 2]);
  });

  it('plays only a stored result that is current, made for this cloth', async () => {
    const all = Float32Array.from({ length: 3 * 4 * 3 }, (_, i) => i);
    const view = (over: Partial<ProcessView> & { sig?: string } = {}): ProcessView =>
      ({
        state: 'done',
        servable: true,
        result: { signature: 'x', items: { pos: { kind: 'array', id: 'a1', bytes: 144 } }, meta: { sig: over.sig ?? 'S', frames: 3, count: 4 }, bytes: 144, createdAt: Math.random(), seconds: 1 },
        array: async () => all,
        ...over,
      }) as unknown as ProcessView;
    expect(Array.from((await cachedClothFrame(view(), 'S', 4, 1))!.positions)).toEqual([12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]);
    expect((await cachedClothFrame(view(), 'S', 4, 99))!.positions[0]).toBe(24); // past the end holds the last frame
    expect(await cachedClothFrame(view({ sig: 'S2' }), 'S', 4, 0)).toBeNull(); // made for other settings
    expect(await cachedClothFrame(view({ servable: false }), 'S', 4, 0)).toBeNull(); // stale
    expect(await cachedClothFrame(view(), 'S', 5, 0)).toBeNull();
    expect(await cachedClothFrame(undefined, 'S', 4, 0)).toBeNull();
  });

  it('the card stepper saves and restores everything it carries: the next frames are the same bytes', { timeout: 240_000 }, async () => {
    const gpu = await testGpu();
    const { s, start } = sheet(5, 0.4);
    const make = () => new NeuralClothGpu(jobGpu({ device: gpu.device }), s, weights, { iterations: 3, pace: false });
    const a = make();
    await a.reset(start);
    await a.step({});
    const snap = await a.snapshot();
    await a.step({});
    await a.step({});
    const want = Float32Array.from(a.pos);
    const b = make();
    await b.reset(start);
    await b.restore(snap);
    await b.step({});
    await b.step({});
    expect(bytes(Float32Array.from(b.pos)).equals(bytes(want))).toBe(true);
    a.dispose();
    b.dispose();
  });

  it('the CPU stepper saves and restores too', { timeout: 240_000 }, () => {
    const { s, start } = sheet(5, 0.4);
    const a = new NeuralClothCpu(s, weights, { iterations: 3 });
    a.reset(start);
    a.step({});
    const snap = a.snapshot();
    a.step({});
    const b = new NeuralClothCpu(s, weights, { iterations: 3 });
    b.reset(start);
    b.restore(snap);
    b.step({});
    expect(bytes(Float32Array.from(b.pos)).equals(bytes(Float32Array.from(a.pos)))).toBe(true);
  });
});
