import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BODY_POSE_MODEL } from '../engine/lib/body-pose-bridge';
import { BODY_POINT_COUNT } from '../engine/lib/body-pose';
import { createBodyPoseRuntime, type LandmarkerLike } from './body-pose';
import { sha256Hex } from './face-detect';

const file = new URL(`../../public/models/${BODY_POSE_MODEL.file}`, import.meta.url);

describe('body pose runtime', () => {
  it('the shipped model file is the pinned one', async () => {
    const b = new Uint8Array(readFileSync(file));
    expect(b.length).toBe(BODY_POSE_MODEL.bytes);
    expect(await sha256Hex(b)).toBe(BODY_POSE_MODEL.sha256);
  });

  it('refuses a model file with another hash, and does not create the landmarker', async () => {
    let made = false;
    const rt = createBodyPoseRuntime({ loadModel: async () => new Uint8Array([1, 2]), create: async () => { made = true; return {} as LandmarkerLike; } });
    await expect(rt.open()).rejects.toThrow(/not the expected/);
    expect(made).toBe(false);
  });

  const realModel = async () => new Uint8Array(readFileSync(file));
  const fakeLm = (log: string[]): LandmarkerLike => ({
    setOptions: (o) => { log.push(`opt:${o.runningMode ?? ''}${o.numPoses ?? ''}`); },
    detectForVideo: (_i, t) => {
      log.push(`t:${t}`);
      const pt = { x: 0.5, y: 0.25, z: 0.1, visibility: 0.9 };
      const w = { x: 0.1, y: -0.5, z: -0.1, visibility: 0.9 };
      return { landmarks: [Array(BODY_POINT_COUNT).fill(pt)], worldLandmarks: [Array(BODY_POINT_COUNT).fill(w)] };
    },
    close: () => { log.push('close'); },
  });

  it('prefers the graphics card, falls back to the processor, converts the axes, and keeps timestamps rising', async () => {
    const log: string[] = [];
    const delegates: string[] = [];
    const rt = createBodyPoseRuntime({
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
    expect(a[0].world[0]).toEqual([0.1, 0.5, 0.1]); // y and z flipped to the contract
    await engine.detect(rgba, 8, 8, 33, 'n1', opts);
    await engine.detect(rgba, 8, 8, 10, 'n1', opts); // time went back: tracking restarts, timestamp still rises
    const stamps = log.filter((l) => l.startsWith('t:')).map((l) => Number(l.slice(2)));
    expect(stamps[1]).toBeGreaterThan(stamps[0]);
    expect(stamps[2]).toBeGreaterThan(stamps[1]);
    expect(log.filter((l) => l === 'opt:IMAGE1')).toHaveLength(2); // first frame and the rewind
    // someone below the confidence is dropped
    const none = await engine.detect(rgba, 8, 8, 20, 'n1', { max: 1, minConfidence: 0.99 });
    expect(none).toEqual([]);
    await rt.dispose();
    expect(log).toContain('close');
  });

  it('works with a landmarker that answers later (in a worker), and keeps timestamps rising', async () => {
    const stamps: number[] = [];
    const rt = createBodyPoseRuntime({
      loadModel: realModel,
      idleMs: 0,
      create: async () => ({
        setOptions: async () => undefined,
        detectForVideo: async (_i, t) => {
          await new Promise((r) => setTimeout(r, 5));
          stamps.push(t);
          const pt = { x: 0.5, y: 0.25, z: 0.1, visibility: 0.9 };
          return { landmarks: [Array(BODY_POINT_COUNT).fill(pt)], worldLandmarks: [Array(BODY_POINT_COUNT).fill(pt)] };
        },
        close: () => undefined,
      }),
    });
    const engine = await rt.open();
    const rgba = new Uint8ClampedArray(8 * 8 * 4);
    const opts = { max: 1, minConfidence: 0.5 };
    const [a, b] = await Promise.all([engine.detect(rgba, 8, 8, 0, 'n', opts), engine.detect(rgba, 8, 8, 33, 'n', opts)]);
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(stamps[1]).toBeGreaterThan(stamps[0]);
    await rt.dispose();
  });

  // A 15 s loop restarting: the project time goes 14.9 s -> 0 s. Before the fix a live input counted 1 reset here (a rebuild of the tracker).
  it.each([
    { liveInput: true, resets: 0 },
    { liveInput: false, resets: 1 },
  ])('a loop restart resets the tracker $resets time(s) when liveInput is $liveInput, and timestamps keep rising', async ({ liveInput, resets }) => {
    const log: string[] = [];
    const rt = createBodyPoseRuntime({ loadModel: realModel, idleMs: 0, create: async () => fakeLm(log) });
    const engine = await rt.open();
    const rgba = new Uint8ClampedArray(8 * 8 * 4);
    const look = (ms: number) => engine.detect(rgba, 8, 8, ms, 'n1', { max: 1, minConfidence: 0.5, ...(liveInput ? { liveInput } : {}) });
    await look(14800);
    await look(14850);
    log.length = 0;
    await look(14900);
    await look(0);
    await look(0); // the same time again (paused on a live picture)
    await look(55);
    expect(log.filter((l) => l.startsWith('opt:IMAGE'))).toHaveLength(resets);
    const stamps = log.filter((l) => l.startsWith('t:')).map((l) => Number(l.slice(2)));
    expect(stamps).toHaveLength(4);
    for (let i = 1; i < stamps.length; i++) expect(stamps[i]).toBeGreaterThan(stamps[i - 1]);
    await rt.dispose();
  });
});
