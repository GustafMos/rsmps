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

/** Twist 3D: turns a Solid more and more along an axis, like wringing a cloth. One job. */
export default defineNode({
  id: 'twist-3d',
  title: 'Twist 3D',
  category: 'generate',
  description: 'Twists a 3D shape around an axis, like wringing a cloth. Wire the Solid of a 3D Object or 3D Boolean into it.',
  keywords: ['3d', 'twist', 'spiral', 'wring', 'screw', 'solid', 'modifier'],
  guide: shapeToolGuide('Twists a 3D shape more and more along an axis.', ['Raise or lower Twist to turn it more or less. Negative twists the other way.', 'Pick the Axis it twists around (Y is up).']),
  inputs: SHAPE_TOOL_INPUTS,
  outputs: SHAPE_TOOL_OUTPUTS,
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['twistAmount', 'axis'],
  params: {
    twistAmount: { type: 'number', default: 45, min: -360, max: 360, step: 1, unit: 'deg', label: 'Twist', hint: 'Degrees of turn for every unit along the axis.' },
    axis: { type: 'enum', default: 'y', label: 'Axis', options: AXES, hint: 'The line it twists around.' },
  },
  titleSuffix: (p) => `${AXIS_NAME[String(p.axis)] ?? 'Y'}`,
  summary: (p, wired) => shapeToolSummary(wired, `Twist ${p.twistAmount}° around ${AXIS_NAME[String(p.axis)] ?? 'Y'}`),
  render(ctx) {
    const v: SdfValue = ctx.in.solid;
    if (!v.root) return shapeToolOutputs(ctx, v);
    const axis = ctx.params.axis === 'x' ? 0 : ctx.params.axis === 'z' ? 2 : 1;
    const node = sdfMod(ctx.path, 'twist', v.root, { axis, v: [(ctx.params.twistAmount * Math.PI) / 180] });
    return shapeToolOutputs(ctx, sdfValue(node, v.picture));
  },
});
