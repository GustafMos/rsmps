import { defineNode } from '../../define';
import { applyCameraLight } from '../../lib/gen-3d';
import { rgba } from '../../lib/gen-common';
import { renderModelParts } from '../../lib/model-render';
import { modelValue } from '../../lib/model-value';
import { pointsBounds } from '../../lib/points';
import { drawPoints } from '../../lib/points-draw';
import { pointsOnCpu } from '../../lib/points-gpu';
import { autoLineRadius, linesMesh, MAX_LINES } from '../../lib/points-near-ops';
import { buildTrails, MAX_TRAIL_FRAMES, thinTrails, trailSamples } from '../../lib/points-trails';
import { framedCamera, VIEW_PARAMS } from '../../lib/path-model-draw';
import { wrapSeconds } from '../../lib/util-time';
import type { ModelPart, PointsValue, Vec3 } from '../../types';
import { liveDelayParam } from '../../lib/live-delay';

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/**
 * Point Trails: each point leaves a trail of where it was over the last few frames. The points wired in are asked for their earlier
 * moments (like Echo does for pictures), so the trail is the same however the project is played, scrubbed or exported, and it
 * loops with the project. The lines are a real 3D Model drawn at once by a built-in camera, like Connect Points.
 */
export default defineNode({
  id: 'point-trails',
  title: 'Point Trails',
  category: 'points',
  description: 'Gives every moving point a tail: a trail of where it was over the last few frames, as lines and as a string of points. Put it after Simulate Points or Noise Move and the dots become comets.',
  keywords: ['trails', 'trail', 'tail', 'comet', 'streak', 'motion', 'history', 'ribbon', 'lines', 'points', 'velocity', 'echo', 'path', 'particles', 'sparks'],
  guide: {
    does: 'Each point leaves a trail of where it was in the last frames, so moving points get tails. Points that stand still have no visible tail.',
    steps: [
      'Wire points that move into Points (for example Simulate Points, or To Points then Noise Move with Speed above 0). Press play: the lines show as a picture, each with a tail.',
      'Length in frames is how far back the tail reaches. Fade out makes the tail thin and dark toward its end. Advanced: Frames apart skips frames for a longer tail with fewer points.',
      'Wire the Points output into Draw Points to see the trail as dots. Every trail point knows how far back it is (its age, 0 = now), its speed and its point number, so Set Attribute and Group Points can use them.',
      'Wire 3D Model into a 3D Scene for real lines, or the Picture into Glow. Up to 120 frames; a long tail on very many points is cut shorter, and only the first 120,000 line pieces are drawn.',
    ],
    needs: [{ input: 'points', hint: 'Wire points that move into Points (for example Simulate Points).' }],
    seeAlso: ['simulate-points', 'noise-move-points', 'draw-points', 'join-nearby-points', 'echo'],
  },
  inputs: {
    points: { type: 'points', label: 'Points', required: true },
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Picture' }, points: { type: 'points', label: 'Points' }, model: { type: 'model', label: '3D Model' } },
  optionalOutputs: ['model'],
  previewOutput: 'image',
  defaultPins: ['length', 'fade'],
  params: {
    length: { type: 'number', perFrame: 'count', default: 10, min: 1, max: MAX_TRAIL_FRAMES, softMax: 40, step: 1, integer: true, label: 'Length in frames', hint: 'How many frames back each tail reaches. A longer tail on very many points is cut shorter (up to 1,500,000 points in all).' },
    fade: { type: 'bool', default: true, label: 'Fade out', hint: 'On: the tail gets thinner and darker toward its end, and its points get smaller.' },
    colorFrom: {
      type: 'enum',
      default: 'points',
      label: 'Color',
      options: [{ value: 'points', label: 'Color of the points' }, { value: 'fixed', label: 'One color' }],
    },
    color: { type: 'color', default: [0.6, 0.85, 1, 1], label: 'Line color', visibleIf: (p) => p.colorFrom === 'fixed' },
    step: { type: 'number', perFrame: 'count', perFrameKeep: [1], default: 1, min: 1, max: 30, step: 1, integer: true, label: 'Frames apart', advanced: true, hint: '1 = a point for every frame. 3 = one for every third frame: the same tail length (Length in frames) is covered with a third of the points.' },
    thickness: { type: 'number', default: 0, min: 0, max: 5, softMax: 0.2, step: 0.001, scrubSpan: 0.1, label: 'Thickness', advanced: true, hint: 'How thick the lines are at the head, in scene units. 0 = worked out from the spacing of the points.' },
    ...VIEW_PARAMS,
    liveDelay: liveDelayParam,
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points that move into Points';
    return `Each point leaves a tail of its last ${p.length} ${p.length === 1 ? 'frame' : 'frames'}${p.step > 1 ? ` (every ${p.step}th)` : ''} · points that stand still show no tail`;
  },
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw) return {};
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const head = await pointsOnCpu(ctx.gpu, raw);
    const { fps, loopSeconds: duration, loop } = ctx.time;
    const now = ctx.time.seconds;
    const step = Math.max(1, Math.round(ctx.params.step));
    let samples = trailSamples(head.count, ctx.params.length);
    const frames: (PointsValue | null)[] = [head];
    if (loop) samples = Math.min(samples, Math.floor((Math.max(1, Math.round(duration * fps)) - 1) / step));
    // a still input needs no look back: nothing there moves
    if (samples > 0 && ctx.inputVaries('points')) {
      const at: number[] = [];
      for (let k = 1; k <= samples; k++) {
        const t = now - (k * step) / fps;
        if (loop) at.push(wrapSeconds(t, duration, fps));
        else if (t >= -0.5 / fps) at.push(Math.max(0, t));
        else break;
      }
      // oldest first, so a simulation upstream runs forward through them and ends up at the present
      const got: (PointsValue | null)[] = new Array(at.length).fill(null);
      for (let q = at.length - 1; q >= 0; q--) {
        const v = (await ctx.pull('points', { seconds: at[q], liveBy: ctx.params.liveDelay })) as PointsValue | null;
        got[q] = v ? await pointsOnCpu(ctx.gpu, v) : null;
      }
      frames.push(...got);
    }
    const t = buildTrails(frames, { fps, step, samples: Math.max(1, samples), fade: ctx.params.fade });
    const size = ctx.in.size ?? ctx.canvas;
    let parts: ModelPart[] = [];
    let image;
    if (t.tail > 0) {
      const pairs = thinTrails(t, MAX_LINES);
      const total = t.points.count;
      const ages = t.points.attrs.age.data;
      const cd = t.points.attrs.Cd && t.points.attrs.Cd.size === 4 ? t.points.attrs.Cd.data : null;
      const fixed = rgba(ctx.params.color);
      const useCd = ctx.params.colorFrom === 'points' && !!cd;
      // the colour of every trail point, darker toward the tail (nothing blends in the model view, so dark is the fade)
      const col = new Float32Array(total * 4);
      const radii = new Float32Array(total);
      const r0 = (ctx.params.thickness > 0 ? ctx.params.thickness / 2 : autoLineRadius(head) * 1.5);
      for (let i = 0; i < total; i++) {
        const k = ctx.params.fade ? 1 - 0.8 * ages[i] : 1;
        for (let c = 0; c < 3; c++) col[i * 4 + c] = (useCd ? cd![i * 4 + c] : fixed[c]) * k;
        col[i * 4 + 3] = useCd ? cd![i * 4 + 3] : fixed[3];
        radii[i] = r0 * (ctx.params.fade ? 1 - 0.85 * ages[i] : 1);
      }
      const src: PointsValue = { ...t.points, attrs: { ...t.points.attrs, Cd: { size: 4, data: col } } };
      const { mesh, lines } = linesMesh(src, pairs, r0, [1, 1, 1, 1], true, radii);
      if (lines > 0) parts = [{ mesh, matrix: IDENTITY.slice(), shading: 'unlit', tint: { mode: 'model', color: [1, 1, 1, 1] } }];
      const box = pointsBounds(t.points);
      const corners: Vec3[] = [box.min, box.max];
      const camera = ctx.in.camera ?? framedCamera(p, corners, r0, size.width, size.height);
      image = await renderModelParts(ctx, p, size, camera, parts);
    } else {
      // nothing moves (or it is the first frame): show the points themselves, so there is a picture
      image = await drawPoints(ctx.gpu, head, { look: 'round', sizeScale: 1, glow: 0, fade: 0, camera: ctx.in.camera ?? null, width: size.width, height: size.height, unit: size.unit ?? ctx.canvas.unit });
    }
    return { image, points: t.points, model: ctx.wants('model') ? modelValue(parts) : null };
  },
});
