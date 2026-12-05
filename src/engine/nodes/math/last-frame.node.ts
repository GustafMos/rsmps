import { defineNode } from '../../define';
import { emptyCrowd } from '../../lib/horde';
import type { CrowdValue, MotionValue, Value, VectorValue } from '../../types';

/**
 * From last frame: gives back what was wired into it one frame later, so something can affect what came before it (a loop that would
 * otherwise be refused). `feedback: true`: the wire into it is no dependency of this frame (see NodeDef.feedback). The engine stores the
 * input after each frame; this node only hands out what it kept (`ctx.lastState()`), or the start value on the first frame, after Stop, or
 * after going back in time. The `kind` param retypes the Value sockets (number, vector or motion).
 */
export default defineNode({
  id: 'last-frame',
  title: 'From last frame',
  category: 'game',
  keepsState: true,
  feedback: true,
  retypeBy: 'kind',
  description:
    'Gives what was wired in, one frame later. Use it to let something affect what came before it: the horde hurts the player, the finish line stops the car. It is what lets a wire loop back.',
  guide: {
    does: 'Passes a value on one frame late, so you can wire a result back into the thing that made it.',
    steps: [
      'Wire the value you want to feed back (for example a Lap Counter\'s Finished) into Value.',
      'Wire this node\'s Value into the place it should affect (for example a Drive\'s Stop). That wire may close a loop: this node makes it allowed.',
      'Pick what kind of value it is (Number, Position, Motion or Crowd). Set the Start value for the very first frame.',
    ],
    needs: [{ input: 'value', hint: 'Wire in the value to hand back a frame later.' }],
    seeAlso: ['lap-counter', 'drive'],
  },
  keywords: ['feedback', 'loop', 'previous', 'delay', 'last', 'frame', 'game', 'cycle', 'one frame later'],
  inputs: {
    value: { type: 'number', label: 'Value', hint: 'The value to hand back one frame later.' },
  },
  outputs: {
    value: { type: 'number', label: 'Value', hint: 'What was wired in last frame (the Start value on the first frame).' },
  },
  params: {
    kind: {
      type: 'enum',
      default: 'number',
      label: 'Kind of value',
      hint: 'What you wire through: a number, a position (3 numbers), a motion (a position and turn, from Drive or Physics) or a crowd (enemies or hits of a swarm game).',
      options: [
        { value: 'number', label: 'Number' },
        { value: 'vector', label: 'Position (3 numbers)' },
        { value: 'motion', label: 'Motion' },
        { value: 'crowd', label: 'Crowd (enemies, hits)' },
      ],
    },
    start: { type: 'number', default: 0, min: -1e6, max: 1e6, step: 0.1, label: 'Start value', hint: 'What comes out on the first frame, after Stop, and after going back in time. (A Motion starts at the origin, facing forward.)' },
  },
  summary: (p, wired) => (wired?.has('value') ? 'passes the value on, one frame late' : 'nothing wired in: always gives the Start value'),
  render(ctx) {
    const last = ctx.lastState<Value | null>();
    const kept = last?.state ?? null;
    const s = ctx.params.start;
    const kind = ctx.params.kind;
    let value: Value;
    if (kind === 'motion') {
      value = (kept as MotionValue | null) ?? ({ kind: 'motion', pos: [0, 0, 0], rot: [0, 0, 0] } as MotionValue);
    } else if (kind === 'crowd') {
      value = (kept as CrowdValue | null) ?? emptyCrowd();
    } else if (kind === 'vector') {
      value = (kept as VectorValue | null) ?? ([s, s, s] as VectorValue);
    } else {
      value = typeof kept === 'number' ? kept : s;
    }
    return { value } as never;
  },
});
