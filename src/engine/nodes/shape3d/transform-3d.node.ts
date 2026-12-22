import { defineNode } from '../../define';
import { isSpinning } from '../../lib/gen-3d';
import { spunRotation, spinPhase } from '../../lib/gen-common';
import { sdfMove, sdfValue } from '../../lib/sdf-scene';
import { SHAPE_TOOL_INPUTS, SHAPE_TOOL_OUTPUTS, shapeToolGuide, shapeToolOutputs, shapeToolSummary } from '../../lib/shape3d-tool';

/**
 * Transform 3D: moves, turns, scales and spins a Solid as ONE piece, e.g. the result of a 3D Boolean. Same setting names as 3D Object
 * (`posX..`, `rotX..`, `objectScale`, `spinX..`). The clock is read only when it spins, so a still result stays cached.
 */
export default defineNode({
  id: 'transform-3d',
  title: 'Transform 3D',
  category: 'generate',
  description: 'Moves, turns, scales and spins a 3D shape as one piece. Use it after a 3D Boolean to move the whole result together.',
  keywords: ['3d', 'transform', 'move', 'rotate', 'scale', 'spin', 'position', 'turn', 'solid', 'group'],
  guide: shapeToolGuide('Moves, turns, scales and spins a 3D shape as one piece.', ['Set Move, Rotate or Scale to place the shape.', 'Set Spin to turn it by whole turns per loop. It loops exactly.'], ['twist-3d']),
  inputs: SHAPE_TOOL_INPUTS,
  outputs: SHAPE_TOOL_OUTPUTS,
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['posX', 'posY', 'rotY', 'objectScale'],
  params: {
    posX: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move X', group: 'Place' },
    posY: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move Y', group: 'Place', hint: 'Up is positive.' },
    posZ: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move Z', group: 'Place', hint: 'Away from the camera is positive.' },
    rotX: { type: 'number', default: 0, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Rotate X', group: 'Turn' },
    rotY: { type: 'number', default: 0, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Rotate Y', group: 'Turn' },
    rotZ: { type: 'number', default: 0, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Rotate Z', group: 'Turn' },
    objectScale: { type: 'number', default: 1, min: 0.01, max: 20, step: 0.01, scrubSpan: 4, label: 'Scale', group: 'Place' },
    spinX: { type: 'number', default: 0, min: -16, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Spin X', group: 'Spin', hint: 'Turns per loop (whole, so it loops exactly) or per second.' },
    spinY: { type: 'number', default: 0, min: -16, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Spin Y', group: 'Spin', hint: 'Turns per loop (whole, so it loops exactly) or per second.' },
    spinZ: { type: 'number', default: 0, min: -16, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Spin Z', group: 'Spin', hint: 'Turns per loop (whole, so it loops exactly) or per second.' },
  },
  summary: (p, wired) => shapeToolSummary(wired, `Move ${p.posX}, ${p.posY}, ${p.posZ}${isSpinning(p) ? ' · spinning' : ''}`),
  render(ctx) {
    const v = ctx.in.solid;
    if (!v.root) return shapeToolOutputs(ctx, v);
    const p = ctx.params;
    const spinning = isSpinning(p);
    const phase = spinning ? spinPhase(ctx.time, p) : 0; // the clock is read only when it spins
    const node = sdfMove(ctx.path, v.root, { pos: [p.posX, p.posY, p.posZ], rot: [p.rotX, p.rotY, p.rotZ], scale: Math.max(0.001, p.objectScale), matrix: spinning ? [...spunRotation(p, phase)] : undefined });
    return shapeToolOutputs(ctx, sdfValue(node, v.picture));
  },
});
