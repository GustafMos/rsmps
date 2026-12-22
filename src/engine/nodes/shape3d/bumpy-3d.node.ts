import { defineNode } from '../../define';
import { wholeCycles } from '../../lib/loop-snap';
import { sdfMod, sdfValue } from '../../lib/sdf-scene';
import { SHAPE_TOOL_INPUTS, SHAPE_TOOL_OUTPUTS, shapeToolGuide, shapeToolOutputs, shapeToolSummary } from '../../lib/shape3d-tool';
import { rateClock } from '../../lib/rate-clock';

/** Displace 3D: roughens the surface of a Solid with noise, optionally moving. One job. */
export default defineNode({
  id: 'bumpy-3d',
  title: 'Displace 3D',
  category: 'generate',
  description: 'Makes the surface of a 3D shape bumpy, like rock or a lumpy potato. Wire the Solid of a 3D Object or 3D Boolean into it.',
  keywords: ['3d', 'bumpy', 'noise', 'displace', 'rough', 'rock', 'lumpy', 'solid', 'modifier', 'Bumpy 3D'],
  guide: shapeToolGuide('Roughens the surface of a 3D shape with bumps.', ['Raise Amount to make the bumps taller. Change Bump size: small numbers give big slow bumps, large numbers give fine ones.', 'Set Animate to make the bumps move. It loops exactly.']),
  inputs: SHAPE_TOOL_INPUTS,
  outputs: SHAPE_TOOL_OUTPUTS,
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['displaceAmount', 'noiseScale'],
  params: {
    displaceAmount: { type: 'number', default: 0.1, min: -1, max: 1, step: 0.005, label: 'Amount', hint: 'How far the surface moves in and out.' },
    noiseScale: { type: 'number', default: 2, min: 0.1, max: 20, step: 0.05, label: 'Bump size', hint: 'Bumps per unit: higher = smaller, finer bumps.' },
    loops: { type: 'number', default: 0, min: -8, max: 8, step: 1, integer: true, unit: 'cycles', label: 'Animate', hint: 'Times the bumps come back to where they started, per loop (whole) or per second. 0 = still.' },
  },
  summary: (p, wired) => shapeToolSummary(wired, `Bumps ${p.displaceAmount}${p.loops !== 0 ? ' · moving' : ''}`),
  render(ctx) {
    const v = ctx.in.solid;
    if (!v.root) return shapeToolOutputs(ctx, v);
    const p = ctx.params;
    // the clock is read only when the bumps move, so a still result stays cached
    let theta = 0;
    if (p.loops !== 0) {
      const c = rateClock(ctx.time, p, 'loops');
      theta = Math.PI * 2 * c.phase * wholeCycles(c.cycles, c.loop);
    }
    return shapeToolOutputs(ctx, sdfValue(sdfMod(ctx.path, 'displace', v.root, { v: [p.displaceAmount, p.noiseScale, theta] }), v.picture), 0);
  },
});
