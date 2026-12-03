import { describe, expect, it } from 'vitest';
import type { PcmAudio } from '../engine/audio/api';
import { fitAudio, tileAudio } from './audio-util';
import { loopedFramesOf, loopsOf, wrapFrame } from './util';

describe('loops', () => {
  it('loopsOf clamps to a whole number from 1 to 100', () => {
    expect(loopsOf({})).toBe(1);
    expect(loopsOf({ loops: 3 })).toBe(3);
    expect(loopsOf({ loops: 2.6 })).toBe(3);
    expect(loopsOf({ loops: 0 })).toBe(1);
    expect(loopsOf({ loops: -4 })).toBe(1);
    expect(loopsOf({ loops: 500 })).toBe(100);
    expect(loopsOf({ loops: Number.NaN })).toBe(1);
  });

  it('counts frames per loop and wraps frame numbers back onto the timeline', () => {
    const p = { duration: 4, fps: 24, loops: 3 };
    expect(loopedFramesOf(p)).toBe(288);
    expect(wrapFrame(0, 96)).toBe(0);
    expect(wrapFrame(96, 96)).toBe(0);
    expect(wrapFrame(97, 96)).toBe(1);
    expect(wrapFrame(287, 96)).toBe(95);
  });

  it('tiles one pass of sound end to end, each copy exactly one pass long', () => {
    const pass: PcmAudio = fitAudio({ sampleRate: 100, channels: [Float32Array.from([1, 2, 3, 4, 5])] }, 0, 0.5, false);
    expect(tileAudio(pass, 1)).toBe(pass);
    const t = tileAudio(pass, 3);
    expect(t.channels[0]).toHaveLength(150);
    expect(Array.from(t.channels[0].slice(48, 53))).toEqual([0, 0, 1, 2, 3]);
    expect(t.sampleRate).toBe(100);
  });
});
