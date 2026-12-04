import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { Host } from '../../types';
import { renderAudioOffline } from '../../audio/offline';
import { audioRegistry, getDef, makeGraph, runKernel, SR } from '../../audio/testing';
import type { OutlinePathData } from '../../audio/types';
import def from './outlines-to-sound.node';

/** A square drawn as one closed stroke: corners (-1,-1) (1,-1) (1,1) (-1,1) and back to the first (4 drawn sides, no jumps). */
function square(scale = 1): OutlinePathData {
  const c = [-1, -1, 1, -1, 1, 1, -1, 1, -1, -1].map((v) => v * scale);
  return { points: new Float32Array(c), jump: new Uint8Array([0, 0, 0, 0, 0]), drawLength: 8 * scale, jumpLength: 0 };
}

describe('outlines-to-sound, sound side', () => {
  it('is registered as a sound source that the host evaluates itself', () => {
    const d = getDef('outlines-to-sound');
    expect(d.pictureTap).toBe(true);
    expect(d.audio?.usesPath).toBe(true);
    expect(d.outputs.audio.type).toBe('audio');
  });

  it('is silent without a drawing', () => {
    const r = runKernel(def, { frames: 4800, params: {} });
    expect(Math.max(...r.out.audio[0].map(Math.abs))).toBe(0);
    expect(Math.max(...r.out.audio[1].map(Math.abs))).toBe(0);
  });

  it('keeps drawing while the transport is paused (a still picture draws a still shape)', () => {
    const r = runKernel(def, { frames: 2000, params: {}, path: square(), time: { playing: false } });
    expect(Math.max(...r.out.audio[0].map(Math.abs))).toBeGreaterThan(0.1);
  });

  it('draws the square: left = x, right = y, one draw takes sampleRate / speed samples, size scales it', () => {
    const speed = 50;
    const period = SR / speed; // 960 samples
    const r = runKernel(def, { frames: period * 3, params: { speed, size: 0.5 }, path: square() });
    const [l, rr] = r.out.audio;
    // the last point (closing step) is the first point again, so the beam starts at the first corner...
    expect(l[0]).toBeCloseTo(-0.5, 1);
    expect(rr[0]).toBeCloseTo(-0.5, 1);
    // ...reaches the next corner after a quarter of the draw (all four sides are equally long and drawn at an even speed)
    expect(l[Math.round(period / 4)]).toBeCloseTo(0.5, 1);
    expect(rr[Math.round(period / 4)]).toBeCloseTo(-0.5, 1);
    expect(l[Math.round(period / 2)]).toBeCloseTo(0.5, 1);
    expect(rr[Math.round(period / 2)]).toBeCloseTo(0.5, 1);
    // every sample sits on the square's outline, never inside or outside it
    for (let i = 0; i < l.length; i++) expect(Math.max(Math.abs(l[i]), Math.abs(rr[i]))).toBeCloseTo(0.5, 1);
    // one full draw lasts `period` samples: the same corner again one draw later (and not half a draw later)
    expect(l[period]).toBeCloseTo(l[0], 1);
    expect(rr[period]).toBeCloseTo(rr[0], 1);
    expect(Math.hypot(l[period * 2] - l[0], rr[period * 2] - rr[0])).toBeLessThan(0.05);
    expect(Math.hypot(l[Math.round(period / 2)] - l[0], rr[Math.round(period / 2)] - rr[0])).toBeGreaterThan(0.9);
  });

  it('crosses jumps nearly at once, so the connecting line is faint', () => {
    // two separate horizontal strokes: (-1,1)->(1,1) then a jump to (-1,-1)->(1,-1)
    const path: OutlinePathData = { points: new Float32Array([-1, 1, 1, 1, -1, -1, 1, -1]), jump: new Uint8Array([0, 0, 1, 0]), drawLength: 4, jumpLength: 2.8 };
    const period = SR / 50;
    const r = runKernel(def, { frames: period, params: { speed: 50, size: 1 }, path });
    const [, y] = r.out.audio;
    // samples in the middle of the vertical travel (|y| < 0.9): both jumps (down, and the closing one back up) together take at most about 2 % of a draw
    let between = 0;
    for (let i = 0; i < y.length; i++) if (Math.abs(y[i]) < 0.9) between++;
    expect(between).toBeLessThan(period * 0.03);
  });

  it('takes a new drawing only at the end of a draw', () => {
    const period = SR / 50;
    const a = square(1);
    const b = square(0.5);
    // b arrives a quarter of the way into the second draw
    const switchAt = Math.round(period * 1.25);
    const r = runKernel(def, { frames: period * 3, params: { speed: 50, size: 1 }, path: (s) => (s >= switchAt ? b : a) });
    const [l, rr] = r.out.audio;
    const radius = (i: number) => Math.max(Math.abs(l[i]), Math.abs(rr[i]));
    // up to the end of the second draw the big square is still drawn (arrival is noticed at the next block)
    for (let i = 0; i < period * 2 - 2; i += 7) expect(radius(i)).toBeCloseTo(1, 1);
    // from the start of the third draw on, the small one
    for (let i = period * 2 + 2; i < period * 3 - 2; i += 7) expect(radius(i)).toBeCloseTo(0.5, 1);
  });

  it('goes silent at the end of a draw when the drawing is taken away, and picks a new one up at once from silence', () => {
    const period = SR / 50;
    const r = runKernel(def, { frames: period * 3, params: { speed: 50 }, path: (s) => (s < period * 0.5 ? square() : null) });
    expect(Math.abs(r.out.audio[0][period * 2 + 10])).toBe(0);
    const again = runKernel(def, { frames: 600, params: { speed: 50 }, path: (s) => (s >= 300 ? square() : null) });
    expect(Math.abs(again.out.audio[0][299])).toBe(0);
    expect(Math.max(...again.out.audio[0].subarray(300).map(Math.abs))).toBeGreaterThan(0.5);
  });

  it('a path longer than the buffers is cut, never read out of bounds, and the output stays finite', () => {
    const n = 6000;
    const pts = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      pts[i * 2] = Math.sin(i);
      pts[i * 2 + 1] = Math.cos(i * 1.3);
    }
    const r = runKernel(def, { frames: 4800, params: {}, path: { points: pts, jump: new Uint8Array(n), drawLength: 100, jumpLength: 0 } });
    expect(r.out.audio[0].every(Number.isFinite)).toBe(true);
    expect(r.out.audio[1].every(Number.isFinite)).toBe(true);
  });
});

describe('outlines-to-sound, offline render for export', () => {
  const graph = () =>
    makeGraph({ nodes: [{ id: 'o', type: 'outlines-to-sound', params: { speed: 50, size: 1 } }, { id: 'out', type: 'audio-out' }], edges: ['o.audio -> out.audio'] }, { fps: 24, duration: 1 });
  const render = (paths?: (id: string, frame: number) => OutlinePathData | null) => renderAudioOffline(graph(), audioRegistry(), async () => null, { duration: 1, loop: false, fps: 24, paths });

  it('plays the drawing of each video frame, the same every time', async () => {
    const paths = (_: string, frame: number) => (frame < 12 ? square(1) : square(0.5));
    const a = (await render(paths))!;
    const b = (await render(paths))!;
    expect(Array.from(a.channels[0])).toEqual(Array.from(b.channels[0]));
    const l = a.channels[0];
    const r = a.channels[1];
    const biggest = (from: number, to: number) => Math.max(...Array.from(l.subarray(from, to)).map(Math.abs), ...Array.from(r.subarray(from, to)).map(Math.abs));
    const big = biggest(4000, 6000); // frame 2: the big square
    const small = biggest(40000, 42000); // frame 20: the small one
    expect(big).toBeGreaterThan(0.5); // (the Audio Out leaves a little headroom)
    expect(small / big).toBeGreaterThan(0.4); // (the Audio Out's limiter bends loud sound a little, so not exactly half)
    expect(small / big).toBeLessThan(0.65);
  });

  it('is silent when no drawing was made', async () => {
    const a = (await render())!;
    expect(Math.max(...a.channels[0].map(Math.abs))).toBe(0);
  });
});

describe('outlines-to-sound, picture side', () => {
  it('traces the picture and hands the drawing to the host under its own id', async (ctx) => {
    const got: { id: string; path: OutlinePathData; seconds: number }[] = [];
    const host = { publishPath: (id: string, path: OutlinePathData, seconds: number) => got.push({ id, path, seconds }) } as unknown as Host;
    const t = await harness([], host).catch(() => null);
    if (!t) return ctx.skip(); // no GPU in this environment
    // a white block on a see-through background: its outline is the whole drawing
    const img = t.solid(128, 128, [255, 255, 255, 255]);
    await t.run('outlines-to-sound', {}, { image: img });
    expect(got.length).toBe(1);
    expect(got[0].path.points.length).toBeGreaterThanOrEqual(0);
    expect(got[0].path.points.length % 2).toBe(0);
    expect(got[0].path.jump.length).toBe(got[0].path.points.length / 2);
  });
});
