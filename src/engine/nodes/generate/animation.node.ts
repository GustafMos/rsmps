import { defineNode } from '../../define';
import { CLIP_LIST, bodyOf, loadClip, samplePerson } from '../../lib/anim-library';

const MOVES = CLIP_LIST.map((c) => ({ value: c.id, label: c.name, group: c.group }));

export default defineNode({
  id: 'animation',
  title: 'Animation',
  category: 'generate',
  description:
    'Plays one ready-made human move (stand, walk, jog, sprint, jump, crouch, sit, punch, dance and about forty more) as a Body pose. Wire it into a 3D Character\'s Body pose and the character does the move. Works with the mannequin and with your own .glb or .vrm character.',
  keywords: ['animation', 'animate', 'walk', 'run', 'jog', 'sprint', 'idle', 'jump', 'fall', 'crouch', 'sit', 'punch', 'sword', 'swim', 'roll', 'death', 'wave', 'dance', 'move', 'mocap', 'character', 'mannequin', 'library', 'preset', 'cycle', 'loop', 'body'],
  guide: {
    does: 'Gives a 3D Character a ready-made move to play, with no camera or video needed.',
    steps: [
      'Add this node, then wire its "Body pose" into a 3D Character\'s "Body pose". (Or right-click the 3D Character and choose "Add an animation": it does the wire for you.)',
      'Pick the move in "Move": walk, jog, sprint, jump, sit, punch, dance and more. They are listed in groups.',
      '"Speed" plays it faster or slower. "Start at" waits that many seconds before the move begins.',
      'Walk, jog, stand, sit and dance repeat over and over. Jump, punch, sit down and similar moves play once and then hold their last pose. Crouching, sitting and rolling lower the whole body by themselves.',
      'Leave "Mirror" on in the 3D Character (it is on by default): then the moves use the character\'s own left and right.',
      'To pick the move from how something moves (stand, walk or run by speed), use Walk and Run instead.',
    ],
    seeAlso: ['character-3d', 'walk-run', 'body-pose'],
  },
  inputs: {},
  outputs: { body: { type: 'body', label: 'Body pose', hint: 'Wire into a 3D Character\'s Body pose.' } },
  params: {
    move: { type: 'enum', default: 'walk', label: 'Move', options: MOVES, hint: 'Which move to play.' },
    speed: { type: 'number', default: 1, min: 0.1, max: 4, step: 0.05, label: 'Speed', hint: '1 is the normal speed. 2 is twice as fast.' },
    startAt: { type: 'number', default: 0, min: 0, max: 600, step: 0.1, unit: 's', label: 'Start at', hint: 'Seconds to wait before the move begins. Until then the first pose is held.' },
  },
  defaultPins: ['move'],
  summary: (p) => {
    const c = CLIP_LIST.find((x) => x.id === p.move);
    if (!c) return 'Pick a move';
    return `${c.name} · ${c.loop ? 'repeats' : 'plays once'}${p.speed !== 1 ? ` · ${p.speed}x` : ''}`;
  },
  async render(ctx) {
    const p = ctx.params;
    const clip = await loadClip(p.move);
    const t = Math.max(0, ctx.time.seconds - p.startAt) * p.speed;
    return { body: bodyOf(samplePerson(clip, t)) };
  },
});
