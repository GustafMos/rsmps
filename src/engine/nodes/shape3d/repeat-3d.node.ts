import { defineNode } from '../../define';
import { sdfMod, sdfValue } from '../../lib/sdf-scene';
import { SHAPE_TOOL_INPUTS, SHAPE_TOOL_OUTPUTS, shapeToolGuide, shapeToolOutputs, shapeToolSummary } from '../../lib/shape3d-tool';

/** Repeat 3D: copies a Solid into a grid. One job. */
export default defineNode({
  id: 'repeat-3d',
  title: 'Repeat 3D',
  category: 'generate',
  description: 'Makes copies of a 3D shape in a row, a flat grid or a block. Wire the Solid of a 3D Object or 3D Boolean into it.',
  keywords: ['3d', 'repeat', 'array', 'copies', 'grid', 'clone', 'pattern', 'solid', 'modifier'],
  guide: shapeToolGuide('Copies a 3D shape in a row, a grid or a block.', ['Set how many Copies you want along X, Y and Z. 1 means no extra copies that way.', 'Set the Spacing between copies. Keep it larger than the shape so copies do not overlap.']),
  inputs: SHAPE_TOOL_INPUTS,
  outputs: SHAPE_TOOL_OUTPUTS,
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['countX', 'countY', 'countZ', 'spacingX'],
  params: {
    countX: { type: 'number', default: 3, min: 1, max: 32, softMax: 16, step: 1, integer: true, label: 'Copies X', group: 'Copies', hint: 'How many copies left to right, centred on the middle. 1 = none.' },
    countY: { type: 'number', default: 1, min: 1, max: 32, softMax: 16, step: 1, integer: true, label: 'Copies Y', group: 'Copies', hint: 'Up and down.' },
    countZ: { type: 'number', default: 1, min: 1, max: 32, softMax: 16, step: 1, integer: true, label: 'Copies Z', group: 'Copies', hint: 'Front to back.' },
    spacingX: { type: 'number', default: 1.5, min: 0.05, max: 20, step: 0.01, label: 'Spacing X', group: 'Spacing', hint: 'Distance between copies.' },
    spacingY: { type: 'number', default: 1.5, min: 0.05, max: 20, step: 0.01, label: 'Spacing Y', group: 'Spacing' },
    spacingZ: { type: 'number', default: 1.5, min: 0.05, max: 20, step: 0.01, label: 'Spacing Z', group: 'Spacing' },
  },
  titleSuffix: (p) => `${p.countX}×${p.countY}×${p.countZ}`,
  summary: (p, wired) => shapeToolSummary(wired, `${p.countX * p.countY * p.countZ} copies (${p.countX} × ${p.countY} × ${p.countZ})`),
  render(ctx) {
    const v = ctx.in.solid;
    if (!v.root) return shapeToolOutputs(ctx, v);
    const p = ctx.params;
    return shapeToolOutputs(ctx, sdfValue(sdfMod(ctx.path, 'repeat', v.root, { v: [p.countX, p.countY, p.countZ, 0, p.spacingX, p.spacingY, p.spacingZ, 0] }), v.picture));
  },
});
