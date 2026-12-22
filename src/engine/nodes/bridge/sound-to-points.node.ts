import { defineNode } from '../../define';
import { defineAudio } from '../../audio/types';
import { dbToLin } from '../../audio/dsp';
import type { PointsValue } from '../../types';
import { previewDots } from './points-preview';
import { FFT_N, MASK, RING, bandLevel, fftMagnitudes, makeFftTables } from './oscilloscope.node';

/** Most points one wire of sound makes. */
export const SOUND_POINTS_MAX = 128;
const NAMES_W = Array.from({ length: SOUND_POINTS_MAX }, (_, i) => `w${i}`);
const NAMES_L = Array.from({ length: SOUND_POINTS_MAX }, (_, i) => `l${i}`);
const NAMES_R = Array.from({ length: SOUND_POINTS_MAX }, (_, i) => `r${i}`);
const NAMES_S = Array.from({ length: SOUND_POINTS_MAX }, (_, i) => `s${i}`);
const SPEC_RATE = 30; // pitch updates per second

export type SoundShape = 'wave' | 'circle' | 'xy' | 'spectrum';
const SHAPE_WORDS: Record<SoundShape, string> = { wave: 'Wave line', circle: 'Circle', xy: 'Left/right drawing', spectrum: 'Spectrum' };

/**
 * Builds the points of one screenful of sound (pure: `read(name)` gives the numbers the sound side published, see the kernel below).
 * Positions are scene units, y up, `size` = half the width of the picture it fills (2 = as wide as a picture made into points).
 *  - wave: x runs across, y is the level (-1..1) times half of `size`.
 *  - circle: the wave wrapped round a ring, starting at the top and going clockwise; the ring is 0.2..1 times `size` out from the middle.
 *  - xy: x = the left sound, y = the right sound times `size` (a scope in XY mode). Points to Audio with Keep scene size = `size` plays it back.
 *  - spectrum: x runs from low to high pitch, y is the loudness (0..1) from the bottom (-size/2) up to the top (size/2).
 * Values on every point: `level` (0..1 how strong), `band` (0..1 how far along: time for the wave shapes, pitch for the spectrum),
 * `size` (a dot a bit bigger where it is louder) and `id`.
 */
export function soundToPoints(shape: SoundShape, count: number, size: number, read: (name: string) => number): PointsValue {
  const n = Math.max(1, Math.min(SOUND_POINTS_MAX, Math.floor(count)));
  const P = new Float32Array(n * 3);
  const level = new Float32Array(n);
  const band = new Float32Array(n);
  const dot = new Float32Array(n);
  const id = new Float32Array(n);
  const clamp1 = (v: number) => (v < -1 ? -1 : v > 1 ? 1 : v);
  for (let k = 0; k < n; k++) {
    const along = n > 1 ? k / (n - 1) : 0;
    let x: number, y: number, lv: number;
    if (shape === 'xy') {
      const l = clamp1(read(NAMES_L[k]));
      const r = clamp1(read(NAMES_R[k]));
      x = l * size;
      y = r * size;
      lv = Math.min(1, Math.hypot(l, r));
    } else if (shape === 'spectrum') {
      const s = Math.min(1, Math.max(0, read(NAMES_S[k])));
      x = (along - 0.5) * 2 * size;
      y = (s - 0.5) * size;
      lv = s;
    } else {
      const v = clamp1(read(NAMES_W[k]));
      lv = Math.abs(v);
      if (shape === 'circle') {
        const a = (k / n) * Math.PI * 2;
        const rad = size * (0.6 + 0.4 * v);
        x = rad * Math.sin(a);
        y = rad * Math.cos(a);
      } else {
        x = (along - 0.5) * 2 * size;
        y = v * size * 0.5;
      }
    }
    P[k * 3] = x;
    P[k * 3 + 1] = y;
    level[k] = lv;
    band[k] = along;
    dot[k] = size * 0.06 * (0.6 + 1.4 * lv);
    id[k] = k;
  }
  return {
    kind: 'points',
    count: n,
    P,
    attrs: { level: { size: 1, data: level }, band: { size: 1, data: band }, size: { size: 1, data: dot }, id: { size: 1, data: id } },
  };
}

/**
 * Audio to Points: the sound you wire in becomes a row (or ring) of points that moves with it, so music can drive any points node.
 *
 * Sound side (`audio`, runs in the AudioWorklet): like the Oscilloscope it keeps the last half second, and a hundred times a second
 * publishes the numbers the chosen shape needs: `w0..` (the strongest sample of each slice of the time shown, starting where the wave
 * crosses zero going up when Steady is on), `l0..`/`r0..` (left and right samples) or `s0..` (loudness of pitch bands, 30 times a second).
 * Picture side (`render`): reads them with `Host.signal` and builds the points (`soundToPoints`). The same numbers come back in an export
 * (`analyzeSignalsOffline`), so a recorded sound gives the same points every time. A live microphone is silent in an export.
 * This file may only import audio code and pure helpers: it is bundled into the AudioWorklet.
 */
export default defineNode({
  id: 'sound-to-points',
  title: 'Audio to Points',
  category: 'points',
  description: 'Turns a sound into points that move with it: a wave line, a ring, a left/right drawing or pitch bars. Wire the points into anything that takes points.',
  keywords: ['audio', 'sound', 'music', 'wave', 'waveform', 'points', 'dots', 'spectrum', 'equalizer', 'audio reactive', 'visualizer', 'oscilloscope', 'ring', 'circle', 'lissajous', 'microphone', 'bridge', 'Sound to Points'],
  guide: {
    does: 'Turns the sound you wire in into a row of points that dance to it. Every point carries its Level and Band, so other nodes can use them.',
    steps: [
      'Wire a sound (a Synth, a clip or the microphone) into Sound. Points appear at once.',
      'Pick a Shape: a wave line, a ring, a left/right drawing or pitch bars. Raise Points for a smoother line.',
      'Wire Points into Draw Points to see them, or into Copy to Points or Point Trails to make something with them.',
    ],
    needs: [{ input: 'audio', hint: 'Wire the sound you want to see into Sound.' }],
    seeAlso: ['oscilloscope', 'draw-points', 'copies-on-points', 'points-to-sound'],
  },
  inputs: { audio: { type: 'audio', label: 'Sound' } },
  outputs: { points: { type: 'points', label: 'Points' }, image: { type: 'image', label: 'Picture' } },
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['shape', 'count'],
  params: {
    shape: {
      type: 'enum',
      default: 'wave',
      options: [
        { value: 'wave', label: 'Wave line' },
        { value: 'circle', label: 'Circle' },
        { value: 'xy', label: 'Left/right drawing' },
        { value: 'spectrum', label: 'Spectrum' },
      ],
      label: 'Shape',
      hint: 'Wave line: time across, level up and down. Circle: the wave wrapped round a ring. Left/right drawing: left sound across, right sound up (a mono sound is a diagonal line). Spectrum: low pitches left, high right.',
    },
    count: { type: 'number', default: 64, min: 8, max: SOUND_POINTS_MAX, step: 1, integer: true, label: 'Points', hint: 'How many points the sound is cut into.' },
    size: { type: 'number', default: 2, min: 0.1, max: 20, softMax: 6, step: 0.05, label: 'Size', hint: 'How big the shape is in the scene. 2 is as wide as a picture turned into points.' },
    gain: { advanced: true, type: 'number', default: 6, min: -24, max: 48, step: 0.5, unit: 'db', label: 'Input boost', hint: 'Raise it if the shape is small.' },
    window: { advanced: true, type: 'number', default: 25, min: 2, max: 250, step: 1, label: 'Time shown ms', hint: 'How much sound fits in one shape. Short: single waves. Long: the outline of the sound.', visibleIf: (p) => p.shape !== 'spectrum' },
    steady: { advanced: true, type: 'bool', default: true, label: 'Steady', hint: 'Starts the shape where the wave crosses zero going up, so a held note stands still.', visibleIf: (p) => p.shape === 'wave' || p.shape === 'circle' },
  },
  summary: (p, wired) => (wired && !wired.has('audio') ? 'Wire a sound in' : `${SHAPE_WORDS[p.shape as SoundShape] ?? p.shape} · ${p.count} points`),
  audio: defineAudio({
    create: (ctx) => ({
      ring: new Float32Array(RING),
      ringL: new Float32Array(RING),
      ringR: new Float32Array(RING),
      n: 0,
      since: 0,
      every: Math.max(64, Math.round(ctx.sampleRate / 100)),
      sinceS: 0,
      everyS: Math.max(256, Math.round(ctx.sampleRate / SPEC_RATE)),
      ...makeFftTables(),
      re: new Float32Array(FFT_N),
      im: new Float32Array(FFT_N),
      mag: new Float32Array(FFT_N / 2 + 1),
      edges: new Float32Array(2), // not used here: the bands are worked out from the count
      smooth: new Float32Array(SOUND_POINTS_MAX),
    }),
    process(st, io) {
      const p = io.params;
      const src = io.in.audio;
      const frames = io.frames;
      const g = dbToLin(p.gain);
      const shape = p.shape as SoundShape;
      const count = Math.min(SOUND_POINTS_MAX, Math.max(1, Math.floor(p.count)));
      for (let i = 0; i < frames; i++) {
        const l = src ? src[0][i] * g : 0;
        const r = src ? src[1][i] * g : 0;
        const at = (st.n + i) & MASK;
        st.ring[at] = (l + r) * 0.5;
        if (shape === 'xy') {
          st.ringL[at] = l;
          st.ringR[at] = r;
        }
      }
      st.n += frames;
      st.since += frames;
      st.sinceS += frames;
      if (shape === 'spectrum') {
        if (st.sinceS < st.everyS) return;
        st.sinceS = 0;
        fftMagnitudes(st);
        const fmin = 40;
        const fmax = Math.min(16000, io.sampleRate * 0.45);
        const binHz = io.sampleRate / FFT_N;
        const ratio = fmax / fmin;
        for (let k = 0; k < count; k++) {
          const level = bandLevel(st.mag, (fmin * Math.pow(ratio, k / count)) / binHz, (fmin * Math.pow(ratio, (k + 1) / count)) / binHz);
          const s = st.smooth[k];
          st.smooth[k] = level > s ? s + (level - s) * 0.7 : Math.max(level, s * 0.9); // rises fast, falls slowly
          io.signal(NAMES_S[k], st.smooth[k]);
        }
        return;
      }
      if (st.since < st.every) return;
      st.since = 0;
      const w = Math.min(RING / 2 - 1, Math.max(count, Math.round((p.window / 1000) * io.sampleRate)));
      const step = w / count;
      if (shape === 'xy') {
        // raw left and right samples of the latest window (no zero-crossing search)
        const from = st.n - w;
        for (let k = 0; k < count; k++) {
          const j = Math.max(0, Math.floor(from + k * step));
          io.signal(NAMES_L[k], st.ringL[j & MASK]);
          io.signal(NAMES_R[k], st.ringR[j & MASK]);
        }
        return;
      }
      let start = st.n - w;
      if (p.steady) {
        // the latest upward zero crossing that still leaves a whole window after it
        for (let j = st.n - w; j > st.n - 2 * w && j > 0; j--) {
          if (st.ring[(j - 1) & MASK] < 0 && st.ring[j & MASK] >= 0) {
            start = j;
            break;
          }
        }
      }
      if (start < 0) start = 0;
      for (let k = 0; k < count; k++) {
        const a = Math.floor(start + k * step);
        const b = Math.max(a + 1, Math.floor(start + (k + 1) * step));
        let best = 0;
        for (let j = a; j < b; j++) {
          const v = st.ring[j & MASK];
          if (Math.abs(v) > Math.abs(best)) best = v;
        }
        io.signal(NAMES_W[k], best < -1 ? -1 : best > 1 ? 1 : best);
      }
    },
  }),
  render(ctx) {
    const t = ctx.time.seconds; // reading the clock makes this node re-render every frame
    const p = ctx.params;
    const points = soundToPoints(p.shape as SoundShape, p.count, p.size, (name) => ctx.host.signal?.(ctx.nodeId, name, t) ?? 0);
    const image = ctx.wants('image') ? previewDots(ctx.gpu, points, p.size * 1.15, ctx.canvas) : null;
    return { points, image };
  },
});
