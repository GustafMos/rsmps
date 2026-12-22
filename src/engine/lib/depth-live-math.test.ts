import { describe, expect, it } from 'vitest';
import { normaliseDepth, robustRange } from './depth-ai-math';
import { depthLine, fitLive, settle, steadyDepth, type LiveDepthState } from './depth-live-math';

const W = 32;
const H = 16;
/** A ramp from left to right, as a model with its own scale and offset would report it. */
const ramp = (scale = 1, shift = 0, flip = false) => ({ data: Float32Array.from({ length: W * H }, (_, i) => ((flip ? W - 1 - (i % W) : i % W) / W) * scale + shift), width: W, height: H });
const opts = (timeMs: number, extra: Partial<{ signature: string; fresh: boolean; steady: number }> = {}) => ({ timeMs, signature: 's', fresh: false, steady: 0.5, ...extra });
const own = (r: { data: Float32Array }) => normaliseDepth(r.data, robustRange(r.data));
const gap = (a: Float32Array, b: Float32Array) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);

describe('steadyDepth', () => {
  it('starts from the frame own range', () => {
    const s = steadyDepth(null, ramp(3, 7), opts(0));
    expect(gap(s.depth, own(ramp(3, 7)))).toBeLessThan(1e-6);
  });

  it('does not flicker when only the model scale and offset change, over many frames', () => {
    let s: LiveDepthState = steadyDepth(null, ramp(), opts(0));
    const first = s.depth;
    for (let i = 1; i < 500; i++) s = steadyDepth(s, ramp(1 + 0.6 * Math.sin(i), Math.cos(i * 1.3)), opts(i * 33));
    expect(gap(s.depth, first)).toBeLessThan(0.01);
  });

  it('leaves no ghost where a thing moved away, and still calms small flicker', () => {
    expect(settle(0.2, 0.8, 0.85)).toBeCloseTo(0.2, 6);
    expect(settle(0.8, 0.2, 0.85)).toBeCloseTo(0.8, 6);
    expect(settle(0.5, 0.53, 0.5)).toBeCloseTo(0.515, 6);
  });

  it('trails a real change more with more Steadiness, and settles on it', () => {
    const start = steadyDepth(null, ramp(), opts(0));
    const next = ramp(1, 0, true);
    const calm = steadyDepth(start, next, opts(33, { steady: 1 }));
    const quick = steadyDepth(start, next, opts(33, { steady: 0.2 }));
    expect(gap(calm.depth, own(next))).toBeGreaterThan(gap(quick.depth, own(next)));
    let s = calm;
    for (let i = 2; i < 80; i++) s = steadyDepth(s, next, opts(i * 33, { steady: 1 }));
    expect(gap(s.depth, own(next))).toBeLessThan(0.02);
  });

  it('forgets the past on an exact frame, a new signature, a new size, a jump back and at Steadiness 0', () => {
    const start = steadyDepth(null, ramp(), opts(1000));
    const next = ramp(2, 1, true);
    const want = own(next);
    for (const o of [opts(1033, { fresh: true }), opts(1033, { signature: 't' }), opts(500), opts(1033, { steady: 0 })]) {
      expect(gap(steadyDepth(start, next, o).depth, want)).toBeLessThan(1e-6);
    }
    const small = { data: Float32Array.from({ length: 16 }, (_, i) => i), width: 4, height: 4 };
    expect(gap(steadyDepth(start, small, opts(1033)).depth, own(small))).toBeLessThan(1e-6);
  });
});

describe('fitLive', () => {
  it('gives the line steadyDepth draws, so a shader can apply it to the raw output', () => {
    const past = steadyDepth(null, ramp(), opts(0));
    const next = ramp(2, 1, true);
    const fit = fitLive(past, next.data, next, opts(33));
    const { gain, offset } = depthLine(fit);
    const want = steadyDepth(past, next, opts(33));
    const line = next.data.map((v, i) => {
      const d = Math.min(1, Math.max(0, v * gain + offset));
      return settle(d, past.depth[i], fit.keep);
    });
    expect(gap(line, want.depth)).toBeLessThan(1e-5);
    expect(gap(fit.ref, want.ref)).toBe(0);
  });

  it('uses no past of another size or another number of samples', () => {
    const past = steadyDepth(null, ramp(), opts(0));
    expect(fitLive(past, ramp().data, { width: W, height: H + 1 }, opts(33)).keep).toBe(0);
    expect(fitLive(past, ramp().data.slice(0, 64), { width: W, height: H }, opts(33)).keep).toBe(0);
  });
});
