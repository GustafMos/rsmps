import { defineNode } from '../../define';
import { CLIP_LIST, bodyOf, loadClip, type AnimClip } from '../../lib/anim-library';
import { parseActions, sequencePose, type Walked } from '../../lib/action-sequence';
import type { MotionValue } from '../../types';

const MOVES = CLIP_LIST.map((c) => c.id);
const FIRST_USE = '0 walk\n2.5 idle\n3.5 kneel-down\n4.7 kneel blend=0.3';

/** How long a step between two looks at a Motion that does not say how far it has come. */
const STEP = 0.1;

export default defineNode({
  id: 'action-sequence',
  title: 'Action Sequence',
  category: 'generate',
  description:
    'A list of what a person does and when: walk, stand, drop to the knees, fall on the side, lie still, and any move of Animation. Wire the Body pose into a 3D Character. With a Motion wired the steps follow how fast it goes, and the feet do not slide.',
  keywords: ['sequence', 'timeline', 'actions', 'acting', 'walk', 'hurt', 'limp', 'wounded', 'stagger', 'kneel', 'fall', 'collapse', 'die', 'lie down', 'hand on belly', 'story', 'choreography', 'animation', 'character', 'body'],
  guide: {
    does: 'Makes a person act out a little story: walk, stop, sink to the knees, fall and lie still.',
    steps: [
      'Add this node and wire "Body pose" into a 3D Character\'s "Body pose": it walks, stops and drops to its knees. Change the list in "Actions", one line each: the second it starts, then the move (walk, idle, kneel-down, kneel, fall-side, lie-side, or any move of Animation). Add blend=0.4 or speed=0.8 after it.',
      'To walk somewhere, wire a Follow Path\'s Motion into both this node\'s "Motion" and the 3D Character\'s "Motion". The steps then match the ground covered, so the feet do not slide.',
      'Turn up "Hurt" for short uneven steps, a limp, a bent back and a hanging head. "Hand on" lays a hand on the belly, side or chest; it lets go as the person falls.',
    ],
    seeAlso: ['character-3d', 'follow-path', 'animation', 'walk-run'],
  },
  inputs: { motion: { type: 'motion', label: 'Motion', hint: 'Where the person walks, for example from a Follow Path. The same wire goes into the 3D Character\'s Motion.' } },
  outputs: { body: { type: 'body', label: 'Body pose', hint: 'Wire into a 3D Character\'s Body pose.' } },
  params: {
    actions: {
      type: 'string',
      kind: 'code',
      default: FIRST_USE,
      label: 'Actions',
      editorTitle: 'Actions',
      hint: 'One action a line: seconds, then the move. 0 walk, 9.5 idle, 12 kneel-down, 13.2 kneel, 18 fall-side, 19.7 lie-side. After a move: blend=0.4 (seconds of crossfade), speed=0.8.',
      problem: (text) => {
        const got = parseActions(text, MOVES);
        return typeof got === 'string' ? got : null;
      },
    },
    hurt: { type: 'number', default: 0, min: 0, max: 1, step: 0.05, label: 'Hurt', hint: '0 = fine. 1 = badly hurt: short uneven steps, a limp, bent over, the head down, small stumbles.' },
    hand: {
      type: 'enum',
      default: 'none',
      label: 'Hand on',
      options: [
        { value: 'none', label: 'Nothing' },
        { value: 'belly', label: 'Belly' },
        { value: 'side', label: 'Side' },
        { value: 'chest', label: 'Chest' },
      ],
      hint: 'Holds a hand on a wound. It lets go when the person falls.',
    },
    handSide: {
      type: 'enum',
      default: 'right',
      label: 'Which hand',
      options: [
        { value: 'right', label: 'Right' },
        { value: 'left', label: 'Left' },
      ],
      hint: 'The hand that holds, and the leg that limps.',
    },
    height: { type: 'number', default: 1.75, min: 0.3, max: 5, step: 0.01, label: 'Body height', advanced: true, hint: 'How tall the person is in metres, for how long the steps are. The Motion is read in metres.' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Stumble pattern', advanced: true },
    slopeForward: { type: 'number', default: 0, min: -45, max: 45, step: 1, unit: 'deg', label: 'Ground rises ahead', advanced: true, hint: 'The slope of the ground where the person kneels and lies, so the body rests on it.' },
    slopeSide: { type: 'number', default: 0, min: -45, max: 45, step: 1, unit: 'deg', label: 'Ground rises left', advanced: true, hint: 'The same across, rising toward the person\'s left.' },
  },
  defaultPins: ['hurt', 'hand'],
  summary: (p, wired) => {
    const got = parseActions(p.actions, MOVES);
    if (typeof got === 'string') return got;
    return `${got.length} action${got.length === 1 ? '' : 's'}${p.hurt > 0 ? ' · hurt' : ''} · ${wired?.has('motion') ? 'walks the Motion' : 'walks in place: wire a Motion to travel'}`;
  },
  async render(ctx) {
    const p = ctx.params;
    const actions = parseActions(p.actions, MOVES);
    if (typeof actions === 'string') throw new Error(actions);
    const names = [...new Set(['walk', ...actions.map((a) => a.move).filter((m) => m !== 'idle')])];
    const clips = new Map<string, AnimClip>();
    await Promise.all(names.map(async (n) => clips.set(n, await loadClip(n))));
    const now = ctx.time.seconds;
    const walked: Walked = { distance: null };
    const motion = ctx.in.motion ?? null;
    if (motion) {
      const at = async (seconds: number) => ((await ctx.pull('motion', { seconds: Math.max(0, seconds), fractional: true })) as MotionValue | null) ?? motion;
      if (motion.dist !== undefined) walked.distance = motion.dist;
      else {
        // add up the way across the ground, from the start: the same whatever was rendered before
        let sum = 0;
        let last = (await at(0)).pos;
        for (let k = 1; k * STEP < now + STEP; k++) {
          const next = (await at(Math.min(now, k * STEP))).pos;
          sum += Math.hypot(next[0] - last[0], next[2] - last[2]);
          last = next;
        }
        walked.distance = sum;
      }
      const [a, b] = [await at(now - 0.15), await at(now + 0.15)];
      const flat = Math.hypot(b.pos[0] - a.pos[0], b.pos[2] - a.pos[2]);
      walked.slope = flat > 0.02 ? Math.max(-0.6, Math.min(0.6, (b.pos[1] - a.pos[1]) / flat)) : 0;
    }
    return { body: bodyOf(sequencePose({ ...p, actions }, clips, now, walked)) };
  },
});
