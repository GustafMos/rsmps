import { defineNode } from '../../define';

export default defineNode({
  id: 'time',
  title: 'Time',
  category: 'math',
  description: 'The current moment as numbers: progress through the loop (0..1), frame number and seconds.',
  guide: {
    does: 'The current moment as numbers: progress through the loop (0..1), frame number and seconds.',
    steps: [
      'Add it. It needs no wires: it makes a number by itself.',
      'Its outputs are Loop progress (0..1), Frame and Seconds: wire the ones you need into the nodes that use them.',
    ],
    seeAlso: ['keyframes'],
  },
  keywords: ['clock', 'frame', 'seconds', 'phase', 'progress', 'timeline', 'now'],
  inputs: {},
  outputs: {
    phase: { type: 'number', label: 'Loop progress (0..1)' },
    frame: { type: 'number', label: 'Frame' },
    seconds: { type: 'number', label: 'Seconds' },
  },
  params: {},
  summary: () => 'loop progress · frame · seconds',
  render(ctx) {
    return { phase: ctx.time.phase, frame: ctx.time.frame, seconds: ctx.time.seconds };
  },
});
