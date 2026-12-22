import { defineNode } from '../../define';
import { evalCurve, presetLinear } from '../../lib/util-curve';

export default defineNode({
  id: 'curve-remap',
  title: 'Curve Remap',
  category: 'math',
  description: 'Reshape any number with a drawn curve: a number goes in, the curve decides what comes out. Good for loudness to height, or any non-straight response.',
  guide: {
    does: 'Reshape any number with a drawn curve: a number goes in, the curve decides what comes out. Good for loudness to height, or any non-straight response.',
    steps: [
      'Add it. It needs no wires: it makes a number by itself.',
      'Change Number in, Curve start and Input at curve end in the panel until it does what you want.',
      'Use the Number output: wire it into the small socket beside any setting to make that setting follow it.',
    ],
    seeAlso: ['keyframes', 'keyframes-xy', 'midi-trigger'],
  },
  keywords: ['transfer function', 'response', 'gamma', 'shape', 'map', 'curve', 'remap', 'envelope', 'lookup'],
  inputs: {},
  outputs: { value: { type: 'number', label: 'Number' } },
  params: {
    value: { type: 'number', default: 0.5, min: -1000000, max: 1000000, step: 0.01, label: 'Number in' },
    inMin: { type: 'number', default: 0, min: -1000000, max: 1000000, step: 0.01, label: 'Curve start' },
    inMax: { type: 'number', default: 1, min: -1000000, max: 1000000, step: 0.01, label: 'Input at curve end' },
    curve: { type: 'curve', axis: 'value', default: presetLinear(), label: 'Curve' },
    clamp: { type: 'bool', default: true, label: 'Clamp ends', hint: 'Hold the end values outside the input range.' },
  },
  summary: (p) => `${p.curve.keys.length} keys · ${p.inMin}..${p.inMax}`,
  render(ctx) {
    const p = ctx.params;
    const span = p.inMax - p.inMin;
    let u = span === 0 ? 0 : (p.value - p.inMin) / span;
    if (p.clamp) u = Math.min(1, Math.max(0, u));
    return { value: evalCurve(p.curve, u, { loop: false }) };
  },
});
