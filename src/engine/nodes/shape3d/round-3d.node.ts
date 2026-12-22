import { defineNode } from '../../define';
import { sdfMod, sdfValue } from '../../lib/sdf-scene';
import { SHAPE_TOOL_INPUTS, SHAPE_TOOL_OUTPUTS, shapeToolGuide, shapeToolOutputs, shapeToolSummary } from '../../lib/shape3d-tool';

/** Bevel 3D: grows a Solid with soft edges. One job. */
export default defineNode({
  id: 'round-3d',
  title: 'Bevel 3D',
  category: 'generate',
  description: 'Softens the sharp edges of a 3D shape (and makes it a little bigger). Wire the Solid of a 3D Object or 3D Boolean into it.',
  keywords: ['3d', 'round', 'soften', 'smooth', 'bevel', 'inflate', 'solid', 'modifier', 'Round 3D'],
  guide: shapeToolGuide('Softens the edges of a 3D shape. It also grows by the same amount.', ['Raise Rounding until the corners look as soft as you like.']),
  inputs: SHAPE_TOOL_INPUTS,
  outputs: SHAPE_TOOL_OUTPUTS,
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['roundAmount'],
  params: {
    roundAmount: { type: 'number', default: 0.1, min: 0, max: 2, step: 0.005, label: 'Rounding', hint: 'Grows the shape by this much with soft edges.' },
  },
  summary: (p, wired) => shapeToolSummary(wired, `Rounding ${p.roundAmount}`),
  render(ctx) {
    const v = ctx.in.solid;
    if (!v.root) return shapeToolOutputs(ctx, v);
    return shapeToolOutputs(ctx, sdfValue(sdfMod(ctx.path, 'round', v.root, { v: [ctx.params.roundAmount] }), v.picture));
  },
});
