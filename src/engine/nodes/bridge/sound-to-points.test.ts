import { describe, expect, it } from 'vitest';
import { analyzeSignalsOffline } from '../../audio/offline';
import { SR, audioRegistry, getDef, makeGraph, runKernel, sine } from '../../audio/testing';
import type { OutlinePathData } from '../../audio/types';
import { harness } from '../../testing';
import type { Host, PointsValue } from '../../types';
import { pointsToPath } from './points-to-sound.node';
import def, { SOUND_POINTS_MAX, soundToPoints, type SoundShape } from './sound-to-points.node';

const circle = (n: number, r: number): PointsValue => {
  const P = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    P[i * 3] = r * Math.cos((i / n) * 2 * Math.PI);
    P[i * 3 + 1] = r * Math.sin((i / n) * 2 * Math.PI);
  }
  return { kind: 'points', count: n, P, attrs: {} };
};

/** Run the sound side, then build the points from the last published numbers (what the picture side does every frame). */
function run(input: Float32Array | [Float32Array, Float32Array], params: Record<string, unknown>, seconds = 0.4): PointsValue {
  const r = runKernel(def, { params, inputs: { audio: input }, frames: Math.round(SR * seconds) });
  const p = { shape: 'wave', count: 64, size: 2, ...params };
  return soundToPoints(p.shape as SoundShape, p.count as number, p.size as number, (name) => r.signals[name] ?? 0);
}

describe('sound-to-points', () => {
  it('is a points node with a sound input, a points output and a preview picture', () => {
    const d = getDef('sound-to-points');
    expect(d.category).toBe('points');
    expect(d.inputs.audio.type).toBe('audio');
    expect(d.outputs.points.type).toBe('points');
    expect(d.previewOutput).toBe('image');
    expect(d.summary!({ shape: 'circle', count: 32 } as never, new Set(['audio']))).toBe('Circle · 32 points');
    expect(d.summary!({ shape: 'wave', count: 64 } as never, new Set())).toBe('Wire a sound in');
  });

  it('makes exactly Points points, never more than the most, with level, band, size and id', () => {
    for (const shape of ['wave', 'circle', 'xy', 'spectrum'] as const) {
      for (const count of [8, 33, 128]) {
        const pts = run(sine(220, SR, SR, 0.5), { shape, count });
        expect(pts.count, `${shape} ${count}`).toBe(count);
        expect(pts.P.length).toBe(count * 3);
        for (const name of ['level', 'band', 'size', 'id']) expect(pts.attrs[name].data.length).toBe(count);
        expect(pts.attrs.band.data[0]).toBe(0);
        expect(pts.attrs.band.data[count - 1]).toBeCloseTo(1, 5);
      }
    }
    expect(soundToPoints('wave', 9999, 2, () => 0).count).toBe(SOUND_POINTS_MAX);
  });

  it('Wave line: a sine runs across from -size to size and up and down by its level', () => {
    const pts = run(sine(200, SR, SR, 0.5), { shape: 'wave', count: 64, gain: 0 });
    const xs = Array.from({ length: 64 }, (_, k) => pts.P[k * 3]);
    const ys = Array.from({ length: 64 }, (_, k) => pts.P[k * 3 + 1]);
    expect(xs[0]).toBeCloseTo(-2, 5);
    expect(xs[63]).toBeCloseTo(2, 5);
    for (let k = 1; k < 64; k++) expect(xs[k]).toBeGreaterThan(xs[k - 1]);
    // height = level * size / 2: a 0.5 sine reaches about 0.5
    expect(Math.max(...ys)).toBeGreaterThan(0.45);
    expect(Math.max(...ys)).toBeLessThan(0.51);
    expect(Math.min(...ys)).toBeLessThan(-0.45);
    // starts at an upward zero crossing and level is the strength 0..1
    expect(Math.abs(ys[0])).toBeLessThan(0.3);
    const level = pts.attrs.level.data;
    expect(Math.max(...level)).toBeGreaterThan(0.45);
    expect(Math.min(...level)).toBeGreaterThanOrEqual(0);
    expect(level[10]).toBeCloseTo(Math.abs(ys[10]), 5);
  });

  it('silence is a flat line; no sound wired is the same', () => {
    const quiet = run(new Float32Array(SR / 2), { shape: 'wave' });
    for (let k = 0; k < quiet.count; k++) expect(quiet.P[k * 3 + 1]).toBe(0);
    const none = runKernel(def, { params: { shape: 'circle' }, frames: 4800 });
    const pts = soundToPoints('circle', 64, 2, (n) => none.signals[n] ?? 0);
    for (let k = 0; k < 64; k++) expect(Math.hypot(pts.P[k * 3], pts.P[k * 3 + 1])).toBeCloseTo(1.2, 4);
  });

  it('Circle: the wave wrapped round a ring, starting at the top; louder pushes points outwards', () => {
    const quiet = run(new Float32Array(SR / 2), { shape: 'circle', count: 32 });
    expect(quiet.P[0]).toBeCloseTo(0, 5);
    expect(quiet.P[1]).toBeCloseTo(1.2, 5);
    const loud = run(sine(200, SR, SR, 0.5), { shape: 'circle', count: 64, gain: 6 });
    const radii = Array.from({ length: 64 }, (_, k) => Math.hypot(loud.P[k * 3], loud.P[k * 3 + 1]));
    expect(Math.max(...radii)).toBeGreaterThan(1.5);
    expect(Math.min(...radii)).toBeLessThan(0.9);
    // a quarter of the way round is at the right
    expect(loud.P[16 * 3]).toBeGreaterThan(0.5);
  });

  it('Spectrum: the peak of a tone sits at the right place along the pitch line, and goes up with loudness', () => {
    const at = (hz: number) => {
      const pts = run(sine(hz, SR, SR, 0.5), { shape: 'spectrum', count: 48 });
      const lv = Array.from(pts.attrs.level.data);
      return { peak: lv.indexOf(Math.max(...lv)), pts, top: Math.max(...lv) };
    };
    for (const hz of [100, 1000, 6000]) {
      const r = at(hz);
      const expected = Math.floor((48 * Math.log(hz / 40)) / Math.log(16000 / 40));
      expect(Math.abs(r.peak - expected)).toBeLessThanOrEqual(1);
      expect(r.top).toBeGreaterThan(0.8);
      // y runs from -size/2 (silent) to size/2 (loud); x from low pitch (left) to high (right)
      expect(r.pts.P[r.peak * 3 + 1]).toBeGreaterThan(0.3);
      expect(r.pts.P[0]).toBeCloseTo(-2, 5);
      expect(r.pts.P[47 * 3]).toBeCloseTo(2, 5);
    }
    const hush = run(new Float32Array(SR / 2), { shape: 'spectrum', count: 48 });
    for (let k = 0; k < 48; k++) expect(hush.P[k * 3 + 1]).toBeCloseTo(-1, 5);
  });

  it('Left/right drawing: left across, right up; a mono sound is a diagonal', () => {
    const l = sine(200, SR, SR, 0.5);
    const mono = run(l, { shape: 'xy', count: 64, gain: 0 });
    for (let k = 0; k < 64; k++) expect(mono.P[k * 3]).toBeCloseTo(mono.P[k * 3 + 1], 5);
    const leftOnly = run([l, new Float32Array(l.length)], { shape: 'xy', count: 64, gain: 0 });
    expect(Math.max(...Array.from({ length: 64 }, (_, k) => leftOnly.P[k * 3]))).toBeGreaterThan(0.9);
    for (let k = 0; k < 64; k++) expect(leftOnly.P[k * 3 + 1]).toBe(0);
  });

  it('Size scales everything', () => {
    const a = run(sine(200, SR, SR, 0.5), { shape: 'wave', size: 2, gain: 0 });
    const b = run(sine(200, SR, SR, 0.5), { shape: 'wave', size: 4, gain: 0 });
    for (let k = 0; k < 64; k++) {
      expect(b.P[k * 3]).toBeCloseTo(a.P[k * 3] * 2, 4);
      expect(b.P[k * 3 + 1]).toBeCloseTo(a.P[k * 3 + 1] * 2, 4);
    }
  });

  it('Points to Sound of a circle, then Sound to Points as a Left/right drawing, gives the circle back', () => {
    const n = 64;
    const source = circle(n, 1.5);
    // fixed scale: 2 scene units from the middle is full scale, which is what Sound to Points at Size 2 undoes
    const path: OutlinePathData = pointsToPath(source, false, 2);
    expect(path.jump.every((j) => j === 0)).toBe(true);
    const sound = runKernel(getDef('points-to-sound'), { params: { speed: 110, size: 1, fit: false }, frames: SR / 2, path });
    const back = run([sound.out.audio[0], sound.out.audio[1]], { shape: 'xy', count: 128, size: 2, gain: 0, window: 25 });
    // every point lies on the circle of radius 1.5 (the beam walks the outline), and the points go all the way round
    let angles = 0;
    const seen = new Set<number>();
    for (let k = 0; k < back.count; k++) {
      const x = back.P[k * 3];
      const y = back.P[k * 3 + 1];
      expect(Math.hypot(x, y)).toBeGreaterThan(1.35);
      expect(Math.hypot(x, y)).toBeLessThan(1.55);
      seen.add(Math.floor(((Math.atan2(y, x) + Math.PI) / (2 * Math.PI)) * 8));
      angles++;
    }
    expect(angles).toBe(128);
    expect(seen.size).toBe(8);
  });

  it('gives the same points every time from a sound file (export path), live sources excepted', async () => {
    const reg = audioRegistry();
    const g = makeGraph({
      nodes: [{ id: 'f', type: 'audio-file', params: { assets: ['take'] } }, { id: 's', type: 'sound-to-points', params: { shape: 'wave', count: 16 } }],
      edges: ['f.audio -> s.audio'],
    });
    const file = sine(200, 2 * SR, SR, 0.5);
    const get = async (id: string) => (id === 'take' ? { sampleRate: SR, channels: [file] } : null);
    const a = await analyzeSignalsOffline(g, reg, get, { duration: 2, fps: 24, loop: false });
    const b = await analyzeSignalsOffline(g, reg, get, { duration: 2, fps: 24, loop: false });
    expect(a.keys().filter((k) => k.nodeId === 's').length).toBe(16);
    for (let f = 0; f < 48; f += 7) for (let k = 0; k < 16; k++) expect(a.value('s', `w${k}`, f)).toBe(b.value('s', `w${k}`, f));
    expect(Math.max(...Array.from({ length: 16 }, (_, k) => a.value('s', `w${k}`, 20)))).toBeGreaterThan(0.4);
  });
});

describe('sound-to-points, picture side', () => {
  it('reads the published numbers through the host and outputs points, even with nothing wired (a flat line)', { timeout: 120_000 }, async (ctx) => {
    const host = { signal: (_id: string, name: string) => (name.startsWith('w') ? 0.5 : 0) } as unknown as Host;
    const t = await harness([], host).catch(() => null);
    if (!t) return ctx.skip();
    const out = (await t.run('sound-to-points', { shape: 'wave', count: 10, size: 2 }, {})) as { points: PointsValue };
    expect(out.points.count).toBe(10);
    expect(out.points.P[1]).toBeCloseTo(0.5, 5);
    expect(out.points.attrs.level.data[3]).toBeCloseTo(0.5, 5);
  });
});
