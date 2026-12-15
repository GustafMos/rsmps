import { defineNode } from '../../define';

export default defineNode({
  id: 'value',
  title: 'Value',
  category: 'math',
  description: 'A single number you can wire into any number setting, so one slider drives many nodes.',
  guide: {
    does: 'A single number you can wire into any number setting, so one slider drives many nodes.',
    steps: [
      'Add it. It needs no wires: it makes a number by itself.',
      'Change Number in the panel until it does what you want.',
      'Use the Number output: wire it into the small socket beside any setting to make that setting follow it.',
    ],
    seeAlso: ['delay-value', 'random', 'vector'],
  },
  keywords: ['constant', 'float', 'slider', 'parameter', 'value', 'Number'],
  inputs: {},
  outputs: { value: { type: 'number', label: 'Number' } },
  params: {
    value: { type: 'number', default: 1, min: -1000000, max: 1000000, step: 0.01, label: 'Number' },
  },
  summary: (p) => String(p.value),
  render(ctx) {
    return { value: ctx.params.value };
  },
});
