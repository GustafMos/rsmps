import { describe, expect, it } from 'vitest';
import { SR, getDef, noise, peak, runKernel } from '../testing';
import { AudioGraphRunner } from '../runner';
import { soundLoopSeconds } from '../../lib/clock';

/** Sound that loops "with the project" follows the master loop (loopLength), not the project length. */

const same = (a: Float32Array, b: Float32Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

describe('sound follows the master loop', () => {
  it('soundLoopSeconds: absent or 0 = the project length', () => {
    expect(soundLoopSeconds({ duration: 4 })).toBe(4);
    expect(soundLoopSeconds({ duration: 4, loopSeconds: 0 })).toBe(4);
    expect(soundLoopSeconds({ duration: 4, loopSeconds: 2 })).toBe(2);
  });

  it('the runner carries the loop seconds, and falls back to the duration', () => {
    const r = new AudioGraphRunner(undefined as never, { sampleRate: SR, fadeOnRebuild: false });
    r.setTransport({ duration: 4 });
    expect(r.time.loopSeconds).toBe(4);
    r.setTransport({ duration: 4, loopSeconds: 2 });
    expect(r.time.loopSeconds).toBe(2);
    r.setTransport({ duration: 8 });
    expect(r.time.loopSeconds).toBe(8);
  });

  it('drum machine (fit to project): with loopLength = duration / 2 the pattern repeats at the half point', () => {
    const run = (time: Record<string, number>) =>
      runKernel(getDef('drum-machine'), { params: { sequencer: true, sync: 'project' }, frames: 4 * SR, time: { playing: true, ...time } }).out.audio[0];
    const half = run({ duration: 4, loopSeconds: 2 });
    const whole = run({ duration: 4 });
    const shortProject = run({ duration: 2 });
    expect(peak(half)).toBeGreaterThan(0.01);
    expect(same(half, shortProject)).toBe(true); // exactly a 2 s project's pattern
    expect(same(half, whole)).toBe(false); // not the 4 s pattern
    expect(same(half.subarray(0, 2 * SR), whole.subarray(0, 2 * SR))).toBe(false); // twice as fast
  });

  it('drum machine: loopLength absent changes nothing', () => {
    const a = runKernel(getDef('drum-machine'), { params: { sequencer: true, sync: 'project' }, frames: 2 * SR, time: { playing: true, duration: 4 } }).out.audio[0];
    const b = runKernel(getDef('drum-machine'), { params: { sequencer: true, sync: 'project' }, frames: 2 * SR, time: { playing: true, duration: 4, loopSeconds: 4 } }).out.audio[0];
    expect(same(a, b)).toBe(true);
  });

  it('filter sweep: with loopLength = duration / 2 the sweep repeats at the half point', () => {
    const input = noise(4 * SR, 3, 0.5);
    const run = (time: Record<string, number>) =>
      runKernel(getDef('filter'), { params: { type: 'lowpass', cutoff: 800, sweepDepth: 3, sweepCycles: 1 }, inputs: { audio: input }, frames: 4 * SR, time: { playing: true, ...time } }).out.audio[0];
    const half = run({ duration: 4, loopSeconds: 2 });
    expect(same(half, run({ duration: 2 }))).toBe(true); // sweeps once per 2 s
    expect(same(half, run({ duration: 4 }))).toBe(false); // not once per 4 s
  });
});
