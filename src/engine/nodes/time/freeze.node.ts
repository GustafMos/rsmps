import { defineNode } from '../../define';

export default defineNode({
  id: 'freeze',
  holdsLiveMoments: true,
  limitable: false, // no Only affect: see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts
  title: 'Freeze Frame',
  category: 'time',
  description: 'Hold one moment of the footage for the whole project, like a still photo taken from a video or animation.',
  guide: {
    does: 'Hold one moment of the footage for the whole project, like a still photo taken from a video or animation.',
    steps: [
      'Wire a picture into Image.',
      'Change Freeze at in the panel until it looks right. Freeze at: Time in seconds of the frame to hold.',
      'Use the Image output: wire it into the next effect, or into Output to see the result.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['cache', 'echo', 'frame-array'],
  },
  keywords: ['hold', 'still', 'pause', 'snapshot', 'stop', 'poster frame', 'Freeze Frame'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    at: { type: 'number', moment: true, default: 0, min: 0, max: 36000, step: 0.05, unit: 's', label: 'Freeze at', hint: 'Time in seconds of the frame to hold.' },
  },
  summary: (p) => `hold ${p.at}s`,
  async render(ctx) {
    return { image: await ctx.pull('image', { seconds: ctx.params.at }) };
  },
});
