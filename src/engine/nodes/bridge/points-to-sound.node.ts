import { defineNode } from '../../define';
import type { OutlinePathData } from '../../audio/types';
import type { NodeGpu, PointsValue } from '../../types';
import outlines, { MAX_POINTS } from './outlines-to-sound.node';

/** A step between two neighbouring points this many times longer than the usual step counts as a jump (the beam moves over it nearly at once). */
const JUMP_FACTOR = 4;

/**
 * Turns points into the drawing the sound side plays (pure). The points are walked in their own order; x is the left sound, y the right
 * sound, z is ignored (the drawing is the front view).
 *  - `fit` true: the drawing is centred and scaled to fill the scope (the longest side runs -1..1).
 *  - `fit` false: scene units are kept: `reach` units from the middle is full scale (anything further is clipped). Audio to Points'
 *    Left/right drawing with Size = `reach` is the exact way back.
 * A step much longer than the usual one (more than 4 times the middle step) is a jump: the beam crosses it nearly at once, so separate
 * strokes and loose points do not draw lines between them. More than 4096 points are thinned evenly.
 */
export function pointsToPath(points: PointsValue, fit: boolean, reach: number): OutlinePathData {
  const total = Math.floor(points.P.length / 3);
  const n = Math.min(total, points.count, MAX_POINTS);
  const stride = n > 0 ? total / n : 1;
  const xy = new Float32Array(n * 2);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const j = Math.floor(i * stride) * 3;
    const x = points.P[j], y = points.P[j + 1];
    xy[i * 2] = Number.isFinite(x) ? x : 0;
    xy[i * 2 + 1] = Number.isFinite(y) ? y : 0;
    if (xy[i * 2] < x0) x0 = xy[i * 2];
    if (xy[i * 2] > x1) x1 = xy[i * 2];
    if (xy[i * 2 + 1] < y0) y0 = xy[i * 2 + 1];
    if (xy[i * 2 + 1] > y1) y1 = xy[i * 2 + 1];
  }
  let cx = 0, cy = 0, scale = 1 / Math.max(1e-6, reach);
  if (fit && n > 0) {
    cx = (x0 + x1) / 2;
    cy = (y0 + y1) / 2;
    scale = 1 / Math.max(1e-6, (x1 - x0) / 2, (y1 - y0) / 2);
  }
  for (let i = 0; i < n; i++) {
    xy[i * 2] = Math.max(-1, Math.min(1, (xy[i * 2] - cx) * scale));
    xy[i * 2 + 1] = Math.max(-1, Math.min(1, (xy[i * 2 + 1] - cy) * scale));
  }
  const jump = new Uint8Array(n);
  let drawLength = 0;
  let jumpLength = 0;
  if (n > 1) {
    const steps = new Float32Array(n - 1);
    for (let i = 1; i < n; i++) steps[i - 1] = Math.hypot(xy[i * 2] - xy[i * 2 - 2], xy[i * 2 + 1] - xy[i * 2 - 1]);
    const usual = Float32Array.from(steps).sort()[steps.length >> 1];
    for (let i = 1; i < n; i++) {
      if (usual > 1e-6 && steps[i - 1] > usual * JUMP_FACTOR) {
        jump[i] = 1;
        jumpLength += steps[i - 1];
      } else drawLength += steps[i - 1];
    }
  }
  return { points: xy, jump, drawLength, jumpLength };
}

/**
 * The positions of points that live only on the graphics card (a simulation), read back once per value. The same as `pointsOnCpu` in
 * lib/points-gpu.ts, but only positions and without importing it: this file is bundled into the AudioWorklet, which must hold no GPU code
 * (the flags are written as numbers: GPUBufferUsage.MAP_READ = 1, GPUMapMode.READ = 1).
 */
const readbacks = new WeakMap<PointsValue, Promise<PointsValue>>();
function positionsOnCpu(gpu: NodeGpu, v: PointsValue): Promise<PointsValue> {
  if (!v.gpu || v.count === 0 || v.P.length >= v.count * 3) return Promise.resolve(v);
  let hit = readbacks.get(v);
  if (!hit) {
    hit = (async () => {
      const g = v.gpu!;
      const count = Math.min(v.count, MAX_READ);
      const width = g.width;
      const rows = Math.max(1, Math.ceil(count / width));
      const bytesPerRow = Math.ceil((width * 16) / 256) * 256;
      const buffer = gpu.scratch(bytesPerRow * rows, 1, 'points to sound readback');
      try {
        const enc = gpu.device.createCommandEncoder({ label: 'points to sound readback' });
        enc.copyTextureToBuffer({ texture: g.pos }, { buffer, bytesPerRow, rowsPerImage: rows }, [width, rows]);
        gpu.device.queue.submit([enc.finish()]);
        await buffer.mapAsync(1, 0, bytesPerRow * rows);
        const mapped = new Float32Array(buffer.getMappedRange(0, bytesPerRow * rows));
        const P = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
          const at = Math.floor(i / width) * (bytesPerRow / 4) + (i % width) * 4;
          P[i * 3] = mapped[at];
          P[i * 3 + 1] = mapped[at + 1];
          P[i * 3 + 2] = mapped[at + 2];
        }
        buffer.unmap();
        return { ...v, count, P };
      } finally {
        gpu.releaseScratch(buffer);
      }
    })();
    readbacks.set(v, hit);
  }
  return hit;
}
/** Most points read back from the graphics card (the drawing keeps at most 4096 of them, spread evenly). */
const MAX_READ = 65536;

/**
 * Points to Audio: the points become a sound that an oscilloscope in XY mode (a real one, an app, or the Oscilloscope node) draws. The
 * way back of Audio to Points, and the points twin of Outlines to Audio.
 *
 * Picture side (`render`, once per frame): turns the points into a drawing (`pointsToPath`) and hands it over with `Host.publishPath`.
 * Like Outlines to Audio it has no picture output, so the host evaluates it itself (`pictureTap`, docs/ENGINE.md "Picture to sound");
 * it only reads what is wired into it.
 * Sound side: the very same kernel as Outlines to Audio (`outlines.audio`): left = x, right = y of a beam that walks the drawing `speed`
 * times a second, jumps squeezed, a new drawing taken only at the end of a walk. In an export the exporter keeps one drawing per frame.
 */
export default defineNode({
  id: 'points-to-sound',
  title: 'Points to Audio',
  category: 'audio-source',
  description: 'Plays points as a sound that draws them on an oscilloscope. Left sound = across, right sound = up and down, in the order of the points.',
  keywords: ['oscilloscope', 'xy', 'vector', 'lissajous', 'scope music', 'points to audio', 'sonify', 'draw', 'bridge', 'dots', 'path', 'sound from points', 'Points to Sound'],
  guide: {
    does: 'Plays your points as a sound. On an oscilloscope set to XY, the sound draws the points, one after another in their order.',
    steps: [
      'Wire points into Points. A circle of points or a path works best (Join Nearby Points can order loose points into a line).',
      'Wire Sound into an Audio Out to hear it, and into an Oscilloscope set to Stereo XY to see it drawn.',
      'Pitch is how many times a second the drawing is traced: higher is a higher sound. Volume is how loud and how big.',
    ],
    needs: [{ input: 'points', hint: 'Wire points in: from To Points, Audio to Points, a path or a shape.' }],
    seeAlso: ['outlines-to-sound', 'sound-to-points', 'oscilloscope', 'audio-out', 'join-nearby-points'],
  },
  pictureTap: true,
  defaultPins: ['speed', 'size'],
  inputs: { points: { type: 'points', label: 'Points', required: true } },
  outputs: { audio: { type: 'audio', label: 'Sound' } },
  params: {
    speed: { type: 'number', default: 110, min: 20, max: 1000, step: 1, unit: 'hz', label: 'Pitch', hint: 'How many times a second the whole drawing is traced. It is the pitch you hear. Many points trace with a rougher sound.' },
    size: { type: 'number', default: 0.8, min: 0, max: 1, step: 0.01, label: 'Volume', hint: 'How loud the sound is, and how big the drawing is on the scope.' },
    fit: { advanced: true, type: 'bool', default: true, label: 'Fill the scope', hint: 'On: the drawing is centred and scaled to fill the scope. Off: it keeps its size in the scene (see Scene reach).' },
    reach: { advanced: true, type: 'number', default: 2, min: 0.1, max: 100, softMax: 10, step: 0.05, label: 'Scene reach', hint: 'How far from the middle of the scene is the edge of the scope. 2 matches Audio to Points at its normal Size.', visibleIf: (p) => p.fit === false },
  },
  summary: (p, wired) => (wired && !wired.has('points') ? 'Wire points in' : `Traces the points ${p.speed} times a second`),
  audio: outlines.audio,
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    const p = ctx.params;
    const empty: OutlinePathData = { points: new Float32Array(0), jump: new Uint8Array(0), drawLength: 0, jumpLength: 0 };
    const path = raw ? pointsToPath(await positionsOnCpu(ctx.gpu, raw), p.fit, p.reach) : empty;
    ctx.host.publishPath?.(ctx.nodeId, path, ctx.time.seconds);
    return {};
  },
});
