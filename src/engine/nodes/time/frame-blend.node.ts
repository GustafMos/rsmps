import { defineNode } from '../../define';
import { blendImages, wrapSeconds } from '../../lib/util-time';
import type { ImageValue } from '../../types';
import { liveDelayParam } from '../../lib/live-delay';
import { sameShot } from '../../lib/shot-cuts';

export default defineNode({
  id: 'frame-blend',
  title: 'Frame Blend',
  category: 'time',
  description: 'Motion-blur style smoothing: averages each frame with its neighbors in time. In a looping project the neighbors wrap around the loop.',
  guide: {
    does: 'Motion-blur style smoothing: averages each frame with its neighbors in time. In a looping project the neighbors wrap around the loop.',
    steps: [
      'Wire a picture into Image.',
      'Change Frames each side and Weighting in the panel until it looks right. Frames each side: How many frames before and after are mixed in.',
      'Use the Image output: wire it into the next effect, or into Output to see the result.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['echo', 'frame-array', 'frame-interleave'],
  },
  keywords: ['motion blur', 'temporal', 'smooth', 'average', 'shutter', 'blur frames', 'interpolate'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    radius: { type: 'number', perFrame: 'count', default: 2, min: 0, max: 8, step: 1, integer: true, label: 'Frames each side', hint: 'How many frames before and after are mixed in.' },
    shape: {
      type: 'enum',
      default: 'triangle',
      options: [
        { value: 'triangle', label: 'Center-weighted' },
        { value: 'box', label: 'Even' },
      ],
      label: 'Weighting',
    },
    liveDelay: liveDelayParam,
  },
  summary: (p) => `±${p.radius} frames`,
  async render(ctx) {
    const p = ctx.params;
    const src = ctx.in.image;
    if (p.radius <= 0) return { image: src };
    const { fps, loopSeconds: duration, loop } = ctx.time;
    const now = ctx.time.seconds;
    const images: ImageValue[] = [src];
    const weights = [p.shape === 'box' ? 1 : p.radius + 1];
    const cuts = ctx.cutsUpstream?.('image') ?? []; // a camera cut is never mixed across
    for (let k = -p.radius; k <= p.radius; k++) {
      if (k === 0) continue;
      const target = now + k / fps;
      const seconds = loop ? wrapSeconds(target, duration, fps) : Math.max(0, target);
      if (!sameShot(cuts, ctx.time.frame, Math.round(seconds * fps))) continue;
      const frame = await ctx.pull('image', { seconds, liveBy: p.liveDelay });
      if (!frame) continue;
      images.push(frame);
      weights.push(p.shape === 'box' ? 1 : p.radius + 1 - Math.abs(k));
    }
    if (images.length === 1) return { image: src };
    return { image: blendImages(ctx.gpu, images, weights, 'average') };
  },
});
