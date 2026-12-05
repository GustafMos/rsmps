import { defineNode } from '../../define';
import { sdfMod, sdfValue } from '../../lib/sdf-scene';
import { SHAPE_TOOL_INPUTS, SHAPE_TOOL_OUTPUTS, shapeToolGuide, shapeToolOutputs, shapeToolSummary } from '../../lib/shape3d-tool';

/** Mirror 3D: copies a Solid across the middle, so it is the same on both sides. One job. */
export default defineNode({
  id: 'mirror-3d',
  title: 'Mirror 3D',
  category: 'generate',
  description: 'Makes a 3D shape the same on both sides by mirroring it across the middle. Wire the Solid of a 3D Object or 3D Boolean into it.',
  keywords: ['3d', 'mirror', 'symmetry', 'flip', 'reflect', 'solid', 'modifier'],
  guide: shapeToolGuide('Mirrors a 3D shape across the middle, so the two sides match.', ['Tick the directions to mirror: X is left and right, Y is up and down, Z is front and back.', 'Move the shape away from the middle first to see the copy appear on the other side.']),
  inputs: SHAPE_TOOL_INPUTS,
  outputs: SHAPE_TOOL_OUTPUTS,
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['mirrorX', 'mirrorY', 'mirrorZ'],
  params: {
    mirrorX: { type: 'bool', default: true, label: 'Mirror X', hint: 'Copy across the line x = 0 (left and right).' },
    mirrorY: { type: 'bool', default: false, label: 'Mirror Y', hint: 'Up and down.' },
    mirrorZ: { type: 'bool', default: false, label: 'Mirror Z', hint: 'Front and back.' },
  },
  summary: (p, wired) => shapeToolSummary(wired, `Mirror ${[p.mirrorX && 'X', p.mirrorY && 'Y', p.mirrorZ && 'Z'].filter(Boolean).join(' ') || 'nothing'}`),
  render(ctx) {
    const v = ctx.in.solid;
    if (!v.root) return shapeToolOutputs(ctx, v);
    const p = ctx.params;
    return shapeToolOutputs(ctx, sdfValue(sdfMod(ctx.path, 'mirror', v.root, { axes: [p.mirrorX, p.mirrorY, p.mirrorZ] }), v.picture));
  },
});
