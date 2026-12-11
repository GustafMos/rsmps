/**
 * "Cache simulation" goes on from where it was: a phone that is switched away from takes the card, the app makes a new one, and the job
 * must not start again from frame 0. Every few frames it keeps the frames since the last save and the whole state of the simulation
 * (`ProcessCtx.partial`); a run that finds them restores the state on the card in use and goes on after that frame. The result is the same
 * bytes as a run that was never interrupted.
 */
import { describe, expect, it } from 'vitest';
import { createHeadlessDevice as makeDevice } from '../../gpu/gpu';
import type { PointsValue, ProcessCtx, ProcessPartial } from '../../types';
import { makePoints } from '../points';
import { seedBox } from './demo';
import { particlesFromPoints } from './input';
import { resumeEvery, runMpmCache } from './cache';
import { MAT_LIQUID, MAT_SAND, defaultMpmSpec } from './spec';

/** createHeadlessDevice keeps only the newest Dawn instance alive; a collected instance crashes the process, so keep every one. */
const instances: unknown[] = [];
async function newDevice(): Promise<GPUDevice> {
  const d = await makeDevice();
  instances.push((globalThis as Record<string, unknown>).__rsmpsGpuInstance);
  return d;
}

function block(): PointsValue {
  const P: number[] = [];
  const m: number[] = [];
  seedBox(P, m, [-0.3, 0.2, -0.3], [0.3, 0.7, 0.3], 0.1, [MAT_SAND, 0.5, 0.1, 0]);
  seedBox(P, m, [-0.2, 0.7, -0.2], [0.2, 1.0, 0.2], 0.1, [MAT_LIQUID, 0.5, 0.1, 0]);
  return makePoints(new Float32Array(P), { mat: { size: 4, data: new Float32Array(m) } }) as PointsValue;
}

/** Unfinished data kept in memory, shared by the runs of one test (what the library does for a real job). */
function memoryPartial(): ProcessPartial & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    names: () => [...files.keys()].sort(),
    read: async (n) => files.get(n) ?? null,
    write: async (n, d) => void files.set(n, new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength))),
    clear: async () => void files.clear(),
  };
}

interface Rig {
  stored: Map<string, Uint32Array>;
  notes: string[];
  /** Frames the solver was asked to step (one per frame it computed). */
  job: ProcessCtx;
}

function rig(opts: { frames: number; device: () => GPUDevice; partial?: ProcessPartial | null; onYield?: (n: number) => void | Promise<void>; signal?: AbortSignal }): Rig {
  const stored = new Map<string, Uint32Array>();
  const notes: string[] = [];
  let n = 0;
  const job = {
    frames: opts.frames,
    signal: opts.signal ?? new AbortController().signal,
    gpu: {
      get device() {
        return opts.device();
      },
    },
    yield: async () => {
      await opts.onYield?.(n++);
    },
    progress: (_f: number, note?: string) => void (note && notes.push(note)),
    store: { array: (name: string, data: Uint32Array) => void stored.set(name, data) },
    ...(opts.partial ? { partial: opts.partial } : {}),
  } as unknown as ProcessCtx;
  return { stored, notes, job };
}

const setup = () => {
  const inp = particlesFromPoints(block());
  return { particles: inp.particles, spec: { ...defaultMpmSpec(), spacing: inp.spacing } };
};

const same = (a: Map<string, Uint32Array>, b: Map<string, Uint32Array>) => {
  expect([...a.keys()].sort()).toEqual([...b.keys()].sort());
  for (const [k, v] of a) expect(Buffer.from(v.buffer, v.byteOffset, v.byteLength).equals(Buffer.from(b.get(k)!.buffer, b.get(k)!.byteOffset, b.get(k)!.byteLength)), k).toBe(true);
};

const FRAMES = 12;

/** The job is stopped at its `at`th yield (the user left, the tab closed): the same as a cancel as far as the job can tell. */
const cut = (n: number, at: number) => {
  if (n === at) throw new DOMException('stopped', 'AbortError');
};

async function reference(dev: GPUDevice): Promise<Rig> {
  const r = rig({ frames: FRAMES, device: () => dev });
  await runMpmCache(r.job, setup(), 'sig');
  return r;
}

describe('Cache simulation goes on from its last save', () => {
  it('a run that was cut short continues after the saved frame and gives the same bytes', { timeout: 300_000 }, async () => {
    const was = resumeEvery.frames;
    resumeEvery.frames = 4;
    try {
      const dev = await newDevice();
      const ref = await reference(dev);
      const partial = memoryPartial();
      const first = rig({ frames: FRAMES, device: () => dev, partial, onYield: (n) => cut(n, 9) });
      await expect(runMpmCache(first.job, setup(), 'sig')).rejects.toThrow();
      expect(partial.names()).toContain('meta');
      expect(partial.names().filter((n) => n.startsWith('snap')).length).toBe(2);
      // a second run, on another card (the app was left and came back), goes on after the last save
      const dev2 = await newDevice();
      const second = rig({ frames: FRAMES, device: () => dev2, partial });
      await runMpmCache(second.job, setup(), 'sig');
      expect(second.notes[0]).toMatch(/Continuing at frame \d+ of 12/);
      const from = Number(/frame (\d+)/.exec(second.notes[0])![1]);
      expect(from).toBeGreaterThan(4);
      expect(second.notes.filter((n) => n.startsWith('Frame ')).length).toBe(FRAMES - from);
      same(second.stored, ref.stored);
    } finally {
      resumeEvery.frames = was;
    }
  });

  it('the card is lost in the middle: the job builds the simulation on the new card and does not start over', { timeout: 300_000 }, async () => {
    const was = resumeEvery.frames;
    resumeEvery.frames = 4;
    try {
      const a = await newDevice();
      const ref = await reference(a);
      const b = await newDevice();
      let current = await newDevice();
      const lost = current;
      const partial = memoryPartial();
      const r = rig({
        frames: FRAMES,
        device: () => current,
        partial,
        onYield: async (n) => {
          if (n === 7) {
            lost.destroy(); // the system took the card back
            current = b; // and the app made a new one a moment later
          }
        },
      });
      await runMpmCache(r.job, setup(), 'sig');
      const continued = r.notes.find((n) => n.startsWith('Continuing'));
      expect(continued).toBeTruthy();
      // saved after frame 4 (the 4th frame): the new card goes on with frame 5, never from the start again
      expect(continued).toBe('Continuing at frame 4 of 12');
      expect(r.notes[r.notes.indexOf(continued!) + 1]).toBe('Frame 5 of 12');
      same(r.stored, ref.stored);
    } finally {
      resumeEvery.frames = was;
    }
  });

  it('without a store for unfinished data, a lost card still ends in the same bytes (from frame 0 on the new card)', { timeout: 300_000 }, async () => {
    const a = await newDevice();
    const ref = await reference(a);
    const b = await newDevice();
    let current = await newDevice();
    const lost = current;
    const r = rig({
      frames: FRAMES,
      device: () => current,
      onYield: async (n) => {
        if (n === 5) {
          lost.destroy();
          current = b;
        }
      },
    });
    await runMpmCache(r.job, setup(), 'sig');
    expect(r.notes.some((n) => n.startsWith('Continuing'))).toBe(false);
    same(r.stored, ref.stored);
  });

  it('saved data of another cache (other length) is not used and is dropped', { timeout: 300_000 }, async () => {
    const was = resumeEvery.frames;
    resumeEvery.frames = 4;
    try {
      const dev = await newDevice();
      const partial = memoryPartial();
      const first = rig({ frames: 9, device: () => dev, partial, onYield: (n) => cut(n, 6) });
      await expect(runMpmCache(first.job, setup(), 'sig')).rejects.toThrow();
      expect(partial.names().length).toBeGreaterThan(0);
      const ref = await reference(dev);
      const second = rig({ frames: FRAMES, device: () => dev, partial });
      await runMpmCache(second.job, setup(), 'sig');
      expect(second.notes.some((x) => x.startsWith('Continuing'))).toBe(false);
      same(second.stored, ref.stored);
    } finally {
      resumeEvery.frames = was;
    }
  });
});
