import { defineNode } from '../../define';
import { wrapSeconds } from '../../lib/util-time';
import { liveDelayParam } from '../../lib/live-delay';

export default defineNode({
  id: 'time-offset',
  limitable: false, // no Only affect: see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts
  title: 'Time Offset',
  category: 'time',
  description: 'Shift footage earlier or later in time. With Wrap on, what falls off one end comes back on the other so a loop stays a loop.',
  guide: {
    does: 'Shift footage earlier or later in time. With Wrap on, what falls off one end comes back on the other so a loop stays a loop.',
    steps: [
      'Wire a picture into Image.',
      'Change Offset and Wrap loop in the panel until it looks right. Offset: Positive shows footage from later on (the animation runs ahead); negative delays it.',
      'Use the Image output: wire it into the next effect, or into Output to see the result.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['frame-array', 'time-displace'],
  },
  keywords: ['delay', 'shift', 'slip', 'advance', 'lag', 'offset', 'stagger'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    offset: { type: 'number', default: 0.5, min: -600, max: 600, step: 0.05, unit: 's', label: 'Offset', hint: 'Positive shows footage from later on (the animation runs ahead); negative delays it.' },
    wrap: { type: 'bool', default: true, label: 'Wrap loop' },
    liveDelay: liveDelayParam,
  },
  summary: (p) => `${p.offset > 0 ? '+' : ''}${p.offset}s${p.wrap ? ' · wrap' : ''}`,
  async render(ctx) {
    const p = ctx.params;
    if (p.offset === 0) return { image: ctx.in.image };
    const target = ctx.time.seconds + p.offset;
    const seconds = p.wrap ? wrapSeconds(target, ctx.time.loopSeconds, ctx.time.fps) : Math.max(0, target);
    return { image: await ctx.pull('image', { seconds, liveBy: p.liveDelay }) };
  },
});
