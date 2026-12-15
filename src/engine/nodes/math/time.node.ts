import { defineNode } from '../../define';

export default defineNode({
  id: 'time',
  title: 'Clock',
  category: 'math',
  description: "Gives the project's loop as numbers you can wire into any setting: progress through the loop, frame, seconds, and (when asked for) the loop length, frame rate and project length.",
  guide: {
    does: "Gives the project's loop as numbers you can wire into any setting.",
    steps: [
      'Add it. It needs no wires: it makes numbers by itself.',
      'Wire Loop progress (0 to 1), Frame or Seconds into the settings you want to follow the loop.',
      'Need the loop length, frame rate or project length? Tick "More numbers" to show them.',
    ],
    seeAlso: ['keyframes'],
  },
  keywords: ['time', 'clock', 'loop', 'tempo', 'frame', 'seconds', 'phase', 'progress', 'timeline', 'now', 'length', 'fps', 'frame rate'],
  inputs: {},
  outputs: {
    phase: { type: 'number', label: 'Loop progress (0..1)' },
    frame: { type: 'number', label: 'Frame' },
    seconds: { type: 'number', label: 'Seconds' },
    loopSeconds: { type: 'number', label: 'Loop length (s)', visibleIf: (p) => !!p.more },
    fps: { type: 'number', label: 'Frame rate', visibleIf: (p) => !!p.more },
    duration: { type: 'number', label: 'Length (s)', visibleIf: (p) => !!p.more },
  },
  params: {
    more: { type: 'bool', default: false, label: 'More numbers', hint: 'Also gives the loop length, the frame rate and the length of the whole project.' },
  },
  summary: (_p, _wired, clock) =>
    clock ? `loop ${Math.round((clock.frames / clock.fps) * 100) / 100} s · ${clock.fps} fps · progress · frame · seconds` : 'loop progress · frame · seconds',
  render(ctx) {
    return {
      phase: ctx.time.phase,
      frame: ctx.time.frame,
      seconds: ctx.time.seconds,
      loopSeconds: ctx.time.loopSeconds,
      fps: ctx.time.fps,
      duration: ctx.time.duration,
    };
  },
});
