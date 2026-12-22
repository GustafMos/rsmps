import { defineNode } from '../../define';
import { movePoints, type MoveOptions } from '../../lib/points-ops';
import { moveOnGpu, pickName, pickOnCard, pointsForGpuOp } from '../../lib/points-gpu-ops';
import { pointsOnCpu } from '../../lib/points-gpu';
import { limitToPicked, onlySelectedNote, onlySelectedParams } from '../../lib/points-select';
import type { PointsValue } from '../../types';

const num = (p: Record<string, unknown>, k: string): number => Number(p[k]);

/** Moves, turns and scales all the points, or only the picked ones. */
export default defineNode({
  id: 'move-points',
  title: 'Transform Points',
  category: 'points',
  description: 'Moves, turns and resizes a whole set of points, or just the ones picked with Group Points.',
  keywords: ['move', 'turn', 'rotate', 'scale', 'resize', 'transform', 'position', 'translate', 'points', 'offset', 'selected', 'size', 'Move / Turn / Scale Points', 'move points', 'turn points', 'scale points'],
  guide: {
    does: 'Moves, turns and scales the points as one group. Pair it with Group Points to move only a part.',
    steps: [
      'Wire any points (or a 3D model, path or terrain) into Points.',
      'Move slides them. Turn spins them, in degrees. Scale makes them bigger or smaller.',
      'Turning and scaling happen around the middle of the points (Advanced: the scene origin, or stretch one way only).',
      'To change only a part: put Group Points before this node, then tick Only selected.',
    ],
    seeAlso: ['select-points', 'jitter-points', 'attract-points'],
    needs: [{ input: 'points', hint: 'Wire Points in (for example from To Points).' }],
  },
  inputs: { points: { type: 'points', label: 'Points', required: true } },
  outputs: { points: { type: 'points', label: 'Points' } },
  defaultPins: ['moveY', 'turnY', 'scale'],
  params: {
    moveX: { type: 'number', default: 0, min: -1000, max: 1000, softMax: 10, step: 0.05, label: 'Move X', hint: 'Sideways, in scene units.' },
    moveY: { type: 'number', default: 0, min: -1000, max: 1000, softMax: 10, step: 0.05, label: 'Move Y', hint: 'Up, in scene units.' },
    moveZ: { type: 'number', default: 0, min: -1000, max: 1000, softMax: 10, step: 0.05, label: 'Move Z', hint: 'Toward you, in scene units.' },
    turnX: { type: 'number', default: 0, min: -3600, max: 3600, softMax: 360, step: 1, unit: 'deg', label: 'Turn X', hint: 'Nods forward and back.' },
    turnY: { type: 'number', default: 0, min: -3600, max: 3600, softMax: 360, step: 1, unit: 'deg', label: 'Turn Y', hint: 'Spins around the up line.' },
    turnZ: { type: 'number', default: 0, min: -3600, max: 3600, softMax: 360, step: 1, unit: 'deg', label: 'Turn Z', hint: 'Rolls like a clock hand.' },
    scale: { type: 'number', default: 1, min: 0, max: 1000, softMax: 4, step: 0.01, label: 'Scale', hint: '1 = as it is, 2 = twice as big, 0.5 = half.' },
    scaleX: { type: 'number', default: 1, min: -1000, max: 1000, softMax: 4, step: 0.01, label: 'Scale X', advanced: true, hint: 'Stretches sideways only. Multiplies with Scale.' },
    scaleY: { type: 'number', default: 1, min: -1000, max: 1000, softMax: 4, step: 0.01, label: 'Scale Y', advanced: true, hint: 'Stretches up and down only. Multiplies with Scale.' },
    scaleZ: { type: 'number', default: 1, min: -1000, max: 1000, softMax: 4, step: 0.01, label: 'Scale Z', advanced: true, hint: 'Stretches toward you only. Multiplies with Scale.' },
    around: {
      type: 'enum',
      default: 'middle',
      label: 'Pivot',
      advanced: true,
      hint: 'Turning and scaling spin or grow the points around this spot.',
      options: [{ value: 'middle', label: 'The middle of the points' }, { value: 'origin', label: 'The centre of the scene' }],
    },
    ...onlySelectedParams,
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points into Points';
    const bits: string[] = [];
    if (num(p, 'moveX') || num(p, 'moveY') || num(p, 'moveZ')) bits.push('moves');
    if (num(p, 'turnX') || num(p, 'turnY') || num(p, 'turnZ')) bits.push('turns');
    if (num(p, 'scale') !== 1 || num(p, 'scaleX') !== 1 || num(p, 'scaleY') !== 1 || num(p, 'scaleZ') !== 1) bits.push('scales');
    return (bits.length ? `${bits.join(', ')} the points` : 'Nothing set yet: raise Move, Turn or Scale') + onlySelectedNote(p);
  },
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw) return {};
    const p = ctx.params;
    const how: MoveOptions = { move: [p.moveX, p.moveY, p.moveZ], turn: [p.turnX, p.turnY, p.turnZ], scale: p.scale, scaleAxes: [p.scaleX, p.scaleY, p.scaleZ], aroundMiddle: p.around !== 'origin' };
    const only = pickName(p);
    const on = pickOnCard(only) ? pointsForGpuOp(ctx.gpu, raw) : null;
    if (on) return { points: await moveOnGpu(ctx.gpu, on, how, only) };
    const pv = await pointsOnCpu(ctx.gpu, raw);
    const out = movePoints(pv, how);
    return { points: p.onlySelected ? limitToPicked(pv, out, p.selectName.trim()) : out };
  },
});
