import { defineNode } from '../../define';
import { jitterPoints } from '../../lib/points-ops';
import { jitterOnGpu, pointsForGpuOp } from '../../lib/points-gpu-ops';
import { limitToPicked, onlySelectedNote, onlySelectedParams } from '../../lib/points-select';
import type { PointsValue } from '../../types';
import { pointsOnCpu } from '../../lib/points-gpu';

/** Whole trips of each point's shake per loop when "Every frame" is on. */
const SHAKE_CYCLES = 8;

/** Shakes every point a little, once or on every frame. */
export default defineNode({
  id: 'jitter-points',
  title: 'Jitter',
  category: 'points',
  description: 'Shakes every point a little, in a random direction. Turn on Every frame to make them tremble.',
  keywords: ['jitter', 'shake', 'random', 'scatter', 'tremble', 'noise', 'points', 'wobble', 'rough'],
  guide: {
    does: 'Nudges every point by a small random amount, so a clean shape looks rough or scattered.',
    steps: [
      'Wire any points (or a 3D model, path or terrain) into Points.',
      'Raise Amount until it looks as rough as you like. It is in scene units.',
      'Turn on Every frame to make the points tremble. It repeats every loop.',
      'Change Seed for a different shake.',
    ],
    seeAlso: ['noise-move-points', 'attract-points'],
  },
  inputs: { points: { type: 'points', label: 'Points', required: true } },
  outputs: { points: { type: 'points', label: 'Points' } },
  params: {
    amount: { type: 'number', default: 0.1, min: 0, max: 20, softMax: 2, step: 0.01, label: 'Amount', hint: 'How far each point may move, in scene units.' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'A different number gives a different shake.' },
    ...onlySelectedParams,
    everyFrame: { type: 'bool', default: false, label: 'Every frame', hint: 'Off: one fixed shake. On: the shake keeps changing and repeats every loop.' },
  },
  summary: (p, wired) => (!wired?.has('points') ? 'Wire points into Points' : `Shakes by ${p.amount}${p.everyFrame ? ' · every frame' : ''}${onlySelectedNote(p)}`),
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw) return {};
    // Only selected points: the pick lives on the processor, so the card's fast path is skipped just for this case.
    const on = ctx.params.onlySelected ? null : pointsForGpuOp(ctx.gpu, raw);
    if (on) return { points: jitterOnGpu(ctx.gpu, on, ctx.params.amount, ctx.params.seed, ctx.time.phase, ctx.params.everyFrame ? SHAKE_CYCLES : 0) };
    const pv = await pointsOnCpu(ctx.gpu, raw);
    const p = ctx.params;
    const out = jitterPoints(pv, p.amount, p.seed, ctx.time.phase, p.everyFrame ? SHAKE_CYCLES : 0);
    return { points: p.onlySelected ? limitToPicked(pv, out, p.selectName.trim()) : out };
  },
});
