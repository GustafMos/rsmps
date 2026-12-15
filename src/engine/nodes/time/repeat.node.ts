import { defineNode } from '../../define';
import { mod } from '../../lib/util-time';

/** Run-on length: with Keep running upstream sees a "project" this long that never loops (the player's run-on mode does the same). */
const RUN_ON = 1e7;

/** The moment (seconds) inside the wired animation for project time `t`. Pure: the node and its tests share it. */
export function repeatTime(t: number, p: { length: number; speed: number; keepRunning: boolean; start: number }): number {
  const x = t * p.speed + p.start;
  return p.keepRunning ? Math.max(0, x) : mod(x, Math.max(0.1, p.length));
}

export default defineNode({
  id: 'repeat',
  limitable: false, // no Only affect: see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts
  title: 'Repeat',
  category: 'time',
  description: 'Gives what you wire into it its own loop: its own length and speed, whatever the length of the project. Or never starts over at all.',
  keywords: ['loop', 'own loop', 'cycle', 'speed', 'music', 'independent', 'keep running', 'endless'],
  inputs: { image: { type: 'image', required: true, lazy: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    length: { type: 'number', default: 4, min: 0.1, max: 3600, step: 0.1, unit: 's', label: 'Loop length', hint: 'How many seconds until it starts over.' },
    speed: { type: 'number', default: 1, min: 0.05, max: 16, step: 0.05, label: 'Speed', hint: '1 = normal, 2 = twice as fast. The loop length stays the same.' },
    keepRunning: { type: 'bool', default: false, label: 'Keep running', hint: 'Never starts over: the animation just keeps going.' },
    start: { type: 'number', default: 0, min: -3600, max: 3600, step: 0.1, unit: 's', label: 'Start at', advanced: true, hint: 'Begin this many seconds into the animation.' },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('image')) return 'Wire something that moves into Image';
    return `${p.keepRunning ? 'keeps running' : `every ${Math.round(p.length * 100) / 100} s`} · ${Math.round(p.speed * 100) / 100}×`;
  },
  guide: {
    does: 'Gives the animation wired into it a loop of its own, with its own length and speed, whatever the length of the project.',
    steps: [
      'Wire anything that moves into Image.',
      'Set Loop length: it starts over every that many seconds. Speed changes how fast it moves without changing the loop length.',
      'Use one Repeat for each thing you want to loop on its own. Tick Keep running for things that should never start over. To keep running past the project\'s end, turn on Keep going in the bar at the bottom (or go live).',
      'Music: set the project Length to the length of the song (or go live, where time keeps running) and put the looping pictures through Repeat.',
    ],
    needs: [{ input: 'image', hint: 'The animation to repeat.' }],
    seeAlso: ['loop', 'loop-sync', 'retime', 'time-offset'],
  },
  async render(ctx) {
    const p = ctx.params;
    const seconds = repeatTime(ctx.time.seconds, p);
    return { image: await ctx.pull('image', { seconds, duration: p.keepRunning ? RUN_ON : p.length, loop: !p.keepRunning }) };
  },
});
