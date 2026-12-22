import { defineNode } from '../../define';
import { pastFrame } from '../../lib/util-history';
import { liveDelayParam } from '../../lib/live-delay';

export default defineNode({
  id: 'delay-value',
  title: 'Delay Value',
  category: 'math',
  description: 'The number (or the vector) as it was a moment ago. Wire the same number through several delays to make things follow the leader.',
  guide: {
    does: 'The number (or the vector) as it was a moment ago. Wire the same number through several delays to make things follow the leader.',
    steps: [
      'It already works on its own. To feed it, wire a number into Number.',
      'Change Delay, Delay in and Loop with project in the panel until it does what you want. Loop with project: In a looping project the start borrows from the end. Turn off for live signals.',
      'Its outputs are Number and Vector: wire the ones you need into the nodes that use them.',
    ],
    seeAlso: ['random', 'smooth', 'value'],
  },
  keywords: ['delay', 'lag', 'follow the leader', 'offset', 'echo', 'previous', 'stagger', 'trail', 'Delay Number'],
  inputs: { value: { type: 'number', label: 'Number' }, vector: { type: 'vector', label: 'Vector' } },
  outputs: { value: { type: 'number', label: 'Number' }, vector: { type: 'vector', label: 'Vector' } },
  params: {
    amount: { type: 'number', perFrame: 'count', perFrameWhen: (p) => p.units === 'frames', default: 0.25, min: 0, max: 36000, softMax: 30, step: 0.01, label: 'Delay' },
    units: {
      type: 'enum',
      default: 'seconds',
      options: [
        { value: 'seconds', label: 'Seconds' },
        { value: 'frames', label: 'Frames' },
      ],
      label: 'Delay in',
    },
    loopAware: { type: 'bool', default: true, label: 'Loop with project', hint: 'In a looping project the start borrows from the end. Turn off for live signals.' },
    liveDelay: liveDelayParam,
  },
  summary: (p) => `${p.amount} ${p.units}`,
  async render(ctx) {
    const p = ctx.params;
    const fps = ctx.time.fps;
    const back = Math.round(p.units === 'frames' ? p.amount : p.amount * fps);
    if (back <= 0 || (ctx.in.value === null && ctx.in.vector === null)) return { value: ctx.in.value, vector: ctx.in.vector };
    const clock = { frame: ctx.time.frame, fps, duration: ctx.time.loopSeconds, loop: ctx.time.loop };
    const frame = pastFrame(clock, back, p.loopAware);
    const seconds = frame / fps;
    return {
      value: ctx.in.value === null ? null : ((await ctx.pull('value', { seconds, liveBy: p.liveDelay })) ?? ctx.in.value),
      vector: ctx.in.vector === null ? null : ((await ctx.pull('vector', { seconds, liveBy: p.liveDelay })) ?? ctx.in.vector),
    };
  },
});
