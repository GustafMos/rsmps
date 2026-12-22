import { defineNode } from '../../define';
import { noiseMovePoints } from '../../lib/points-ops';
import { noiseMoveOnGpu, pickName, pickOnCard, pointsForGpuOp } from '../../lib/points-gpu-ops';
import { limitToPicked, onlySelectedNote, onlySelectedParams } from '../../lib/points-select';
import type { PointsValue } from '../../types';
import { pointsOnCpu } from '../../lib/points-gpu';
import { rateClock, rateText } from '../../lib/rate-clock';

/** A flowing noise field pushes the points. */
export default defineNode({
  id: 'noise-move-points',
  title: 'Noise Move',
  category: 'points',
  description: 'Pushes points around with soft swirling noise, so a shape becomes wavy or cloudy.',
  keywords: ['noise', 'swirl', 'flow', 'turbulence', 'wavy', 'distort', 'points', 'displace', 'organic', 'wind'],
  guide: {
    does: 'Moves every point with a smooth swirling pattern. Points close together move together.',
    steps: [
      'Wire any points (or a 3D model, path or terrain) into Points.',
      'Strength is how far they get pushed. Size of swirls is how wide each swirl is.',
      'Set Speed above 0 to make the swirls flow. Counted per loop it is whole cycles, so it repeats exactly.',
      'Change Seed for a different pattern.',
    ],
    seeAlso: ['jitter-points', 'attract-points'],
  },
  inputs: { points: { type: 'points', label: 'Points', required: true } },
  outputs: { points: { type: 'points', label: 'Points' } },
  params: {
    strength: { type: 'number', default: 0.5, min: 0, max: 50, softMax: 5, step: 0.01, label: 'Strength', hint: 'How far points are pushed, in scene units.' },
    size: { type: 'number', default: 2, min: 0.01, max: 100, softMax: 10, step: 0.05, label: 'Size of swirls', hint: 'Small = tight ripples. Large = slow broad waves.' },
    speed: { type: 'number', default: 0, min: 0, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Speed', hint: 'Cycles per loop (whole) or per second. 0 keeps it still.' },
    ...onlySelectedParams,
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'A different number gives a different pattern.' },
  },
  summary: (p, wired) => (!wired?.has('points') ? 'Wire points into Points' : `Pushes by ${p.strength}${p.speed > 0 ? ` · flows ${rateText(p, 'speed', (v) => `${v}× per loop`)}` : ' · still'}${onlySelectedNote(p)}`),
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw) return {};
    const c = rateClock(ctx.time, ctx.params, 'speed');
    const only = pickName(ctx.params);
    const on = pickOnCard(only) ? pointsForGpuOp(ctx.gpu, raw) : null;
    if (on) return { points: noiseMoveOnGpu(ctx.gpu, on, ctx.params.strength, ctx.params.size, ctx.params.seed, c.phase, c.cycles, only) };
    const pv = await pointsOnCpu(ctx.gpu, raw);
    const p = ctx.params;
    const out = noiseMovePoints(pv, p.strength, p.size, p.seed, c.phase, c.cycles);
    return { points: p.onlySelected ? limitToPicked(pv, out, p.selectName.trim()) : out };
  },
});
