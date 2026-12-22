import { defineNode } from '../../define';
import { OWN_LOOP_PARAMS, loopPull, loopSummary } from '../../lib/own-loop';

export { repeatTime } from '../../lib/own-loop';

export default defineNode({
  id: 'repeat',
  limitable: false, // no Only affect: see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts
  title: 'Repeat',
  category: 'time',
  description: 'Gives what you wire into it its own loop: its own length and speed, whatever the length of the project. Or never starts over at all.',
  keywords: ['loop', 'own loop', 'cycle', 'speed', 'music', 'independent', 'keep running', 'endless'],
  inputs: { image: { type: 'image', required: true, lazy: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: OWN_LOOP_PARAMS,
  summary: (p, wired) => {
    if (wired && !wired.has('image')) return 'Wire something that moves into Image';
    return loopSummary(p);
  },
  guide: {
    does: 'Gives the animation wired into it a loop of its own, with its own length and speed, whatever the length of the project.',
    steps: [
      'Wire anything that moves into Image.',
      'Set Loop length: it starts over every that many seconds. Speed changes how fast it moves; the loop length stays (Hold loop length, under Advanced settings).',
      'With loops inside loops, this panel says when they line up and offers that length. Use one Repeat for each thing you want to loop on its own. Tick Keep running for things that should never start over. To keep running past the project\'s end, turn on Keep going in the bar at the bottom (or go live).',
      'Music: set the project Length to the length of the song (or go live, where time keeps running) and put the looping pictures through Repeat.',
    ],
    needs: [{ input: 'image', hint: 'The animation to repeat.' }],
    seeAlso: ['loop', 'loop-sync', 'retime', 'time-offset'],
  },
  async render(ctx) {
    return { image: await ctx.pull('image', loopPull(ctx.time.seconds, ctx.params, ctx.time.fps)) };
  },
});
