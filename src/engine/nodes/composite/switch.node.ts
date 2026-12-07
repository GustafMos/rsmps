import { defineNode } from '../../define';
import { mod } from '../../lib/util-time';

export default defineNode({
  id: 'switch',
  family: 'combine',
  title: 'Switch',
  category: 'composite',
  description: 'Pick one of several images by number. The index wraps around, so it pairs well with Batch Item or Time numbers.',
  guide: {
    does: 'Pick one of several images by number. The index wraps around, so it pairs well with Batch Item or Time numbers.',
    steps: [
      'It already works on its own. To feed it, wire a picture into Images.',
      'Change Index in the panel until it looks right. Index: 0 = first wire. Past the last one it wraps back to the first; negative counts from the end.',
      'Use the Image output: wire it into the next effect, or into Output to see the result.',
    ],
  },
  keywords: ['select', 'choose', 'pick', 'index', 'cycle', 'sequence'],
  inputs: { images: { type: 'image', multi: true, label: 'Images' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    index: { type: 'number', default: 0, min: -100000, max: 100000, step: 1, integer: true, label: 'Index', hint: '0 = first wire. Past the last one it wraps back to the first; negative counts from the end.' },
  },
  summary: (p) => `#${p.index}`,
  render(ctx) {
    const list = ctx.in.images;
    if (!list.length) return { image: null };
    return { image: list[mod(ctx.params.index, list.length)] };
  },
});
