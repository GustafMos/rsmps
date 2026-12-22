import { defineNode } from '../../define';
import { attractPoints } from '../../lib/points-ops';
import { attractOnGpu, pickName, pickOnCard, pointsForGpuOp } from '../../lib/points-gpu-ops';
import { limitToPicked, onlySelectedNote, onlySelectedParams } from '../../lib/points-select';
import type { PathValue, PointsValue } from '../../types';
import { pointsOnCpu } from '../../lib/points-gpu';

/** Pulls points toward a spot, or toward a path. */
export default defineNode({
  id: 'attract-points',
  title: 'Attractor',
  category: 'points',
  description: 'Pulls points toward a position, or toward the nearest spot on a path.',
  keywords: ['attract', 'pull', 'magnet', 'gather', 'suck', 'points', 'collapse', 'pinch', 'toward'],
  guide: {
    does: 'Moves every point part of the way toward a spot you pick. Wire a path to pull toward the path instead.',
    steps: [
      'Wire any points (or a 3D model, path or terrain) into Points.',
      'Set Position to where they should be pulled. Strength 1 puts them right on it, 0.5 half way.',
      'Set Reach to pull only points that are near. 0 pulls all of them.',
      'Optional: wire a Path into Path to pull toward its nearest point instead.',
    ],
    seeAlso: ['noise-move-points', 'jitter-points'],
  },
  inputs: {
    points: { type: 'points', label: 'Points', required: true },
    path: { type: 'path', label: 'Pull toward a path' },
  },
  outputs: { points: { type: 'points', label: 'Points' } },
  params: {
    positionX: { type: 'number', default: 1.5, min: -100, max: 100, softMax: 10, step: 0.05, label: 'Position X' },
    positionY: { type: 'number', default: 0, min: -100, max: 100, softMax: 10, step: 0.05, label: 'Position Y' },
    positionZ: { type: 'number', default: 0, min: -100, max: 100, softMax: 10, step: 0.05, label: 'Position Z' },
    strength: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Strength', hint: '0 = no pull, 1 = every point lands on the spot.' },
    ...onlySelectedParams,
    radius: { type: 'number', default: 0, min: 0, max: 100, softMax: 20, step: 0.1, label: 'Reach', hint: 'Only points closer than this are pulled, the nearest the most. 0 = all points.' },
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points into Points';
    return `Pulls ${Math.round(p.strength * 100)}% toward ${wired.has('path') ? 'the path' : 'the position'}${p.radius > 0 ? ` · within ${p.radius}` : ''}${onlySelectedNote(p)}`;
  },
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw) return {};
    const only = pickName(ctx.params);
    const on = pickOnCard(only) ? pointsForGpuOp(ctx.gpu, raw) : null;
    if (on) return { points: attractOnGpu(ctx.gpu, on, [ctx.params.positionX, ctx.params.positionY, ctx.params.positionZ], ctx.params.strength, ctx.params.radius, ctx.in.path as PathValue | null, only) };
    const pv = await pointsOnCpu(ctx.gpu, raw);
    const p = ctx.params;
    const out = attractPoints(pv, [p.positionX, p.positionY, p.positionZ], p.strength, p.radius, ctx.in.path as PathValue | null);
    return { points: p.onlySelected ? limitToPicked(pv, out, p.selectName.trim()) : out };
  },
});
