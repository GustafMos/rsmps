import { defineNode } from '../../define';
import { sdfMod, sdfValue } from '../../lib/sdf-scene';
import { SHAPE_TOOL_INPUTS, SHAPE_TOOL_OUTPUTS, shapeToolGuide, shapeToolOutputs, shapeToolSummary } from '../../lib/shape3d-tool';

/** Hollow 3D: turns a Solid into a thin skin. One job. */
export default defineNode({
  id: 'hollow-3d',
  title: 'Hollow 3D',
  category: 'generate',
  description: 'Hollows a 3D shape out into a thin skin, like an eggshell. Wire the Solid of a 3D Object or 3D Boolean into it.',
  keywords: ['3d', 'hollow', 'shell', 'skin', 'wall', 'thickness', 'solid', 'modifier', 'Shell 3D'],
  guide: shapeToolGuide('Hollows a 3D shape out into a thin skin.', ['Set the Wall thickness: small is a thin eggshell, large is nearly solid.', 'Cut a piece out with a 3D Boolean afterwards to see inside.'], ['round-3d']),
  inputs: SHAPE_TOOL_INPUTS,
  outputs: SHAPE_TOOL_OUTPUTS,
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['thickness'],
  params: {
    thickness: { type: 'number', default: 0.08, min: 0.001, max: 2, step: 0.005, label: 'Wall thickness', hint: 'How thick the skin is.' },
  },
  summary: (p, wired) => shapeToolSummary(wired, `Wall ${p.thickness}`),
  render(ctx) {
    const v = ctx.in.solid;
    if (!v.root) return shapeToolOutputs(ctx, v);
    return shapeToolOutputs(ctx, sdfValue(sdfMod(ctx.path, 'shell', v.root, { v: [ctx.params.thickness] }), v.picture));
  },
});
