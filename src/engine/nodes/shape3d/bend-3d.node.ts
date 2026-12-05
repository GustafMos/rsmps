import { defineNode } from '../../define';
import { sdfMod, sdfValue } from '../../lib/sdf-scene';
import { SHAPE_TOOL_INPUTS, SHAPE_TOOL_OUTPUTS, shapeToolGuide, shapeToolOutputs, shapeToolSummary } from '../../lib/shape3d-tool';
import type { SdfValue } from '../../types';

const AXES = [
  { value: 'x', label: 'X' },
  { value: 'y', label: 'Y' },
  { value: 'z', label: 'Z' },
];
const AXIS_NAME: Record<string, string> = { x: 'X', y: 'Y', z: 'Z' };

/** Bend 3D: turns a Solid more and more along an axis, like wringing a cloth. One job. */
export default defineNode({
  id: 'bend-3d',
  title: 'Bend 3D',
  category: 'generate',
  description: 'Bends a 3D shape along an axis, like a banana. Wire the Solid of a 3D Object or 3D Boolean into it.',
  keywords: ['3d', 'bend', 'spiral', 'wring', 'screw', 'solid', 'modifier'],
  guide: shapeToolGuide('Bends a 3D shape along an axis.', ['Raise or lower Bend to curve it more or less. Negative bends the other way.', 'Pick the Axis it bends along (Y is up).']),
  inputs: SHAPE_TOOL_INPUTS,
  outputs: SHAPE_TOOL_OUTPUTS,
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['bendAmount', 'axis'],
  params: {
    bendAmount: { type: 'number', default: 30, min: -360, max: 360, step: 1, unit: 'deg', label: 'Bend', hint: 'Degrees of bend for every unit along the axis.' },
    axis: { type: 'enum', default: 'y', label: 'Axis', options: AXES, hint: 'The line it bends along.' },
  },
  titleSuffix: (p) => `${AXIS_NAME[String(p.axis)] ?? 'Y'}`,
  summary: (p, wired) => shapeToolSummary(wired, `Bend ${p.bendAmount}° along ${AXIS_NAME[String(p.axis)] ?? 'Y'}`),
  render(ctx) {
    const v: SdfValue = ctx.in.solid;
    if (!v.root) return shapeToolOutputs(ctx, v);
    const axis = ctx.params.axis === 'x' ? 0 : ctx.params.axis === 'z' ? 2 : 1;
    const node = sdfMod(ctx.path, 'bend', v.root, { axis, v: [(ctx.params.bendAmount * Math.PI) / 180] });
    return shapeToolOutputs(ctx, sdfValue(node, v.picture));
  },
});
