import { defineNode } from '../../define';
import { deleteMask, keepPoints, type DeleteRule } from '../../lib/points-ops';
import type { PointsValue } from '../../types';
import { pointsOnCpu } from '../../lib/points-gpu';

/** Removes the points where a rule holds. */
export default defineNode({
  id: 'delete-points',
  title: 'Delete by Rule',
  category: 'points',
  description: 'Removes points by a rule: a random share, above or below a height, outside a box or sphere, by a value of your own, or the ones picked with Select Points.',
  keywords: ['delete', 'remove', 'cull', 'thin', 'cut', 'filter', 'points', 'random', 'height', 'box', 'sphere', 'value'],
  guide: {
    does: 'Throws away the points that match a rule and keeps the rest, with all their colors and values.',
    steps: [
      'Wire any points (or a 3D model, path or terrain) into Points.',
      'Pick a rule under Delete. Selected points removes the points you picked with Select Points.',
      'Set the number the rule asks for (a share, a height, a size).',
      'On a surface, triangles that lose a point are removed too.',
    ],
    seeAlso: ['set-point-value', 'jitter-points'],
  },
  inputs: { points: { type: 'points', label: 'Points', required: true } },
  outputs: { points: { type: 'points', label: 'Points' } },
  params: {
    rule: {
      type: 'enum',
      default: 'random',
      options: [
        { value: 'random', label: 'A random share' },
        { value: 'below', label: 'Below a height' },
        { value: 'above', label: 'Above a height' },
        { value: 'outside-box', label: 'Outside a box' },
        { value: 'outside-sphere', label: 'Outside a sphere' },
        { value: 'value-below', label: 'Value below a number' },
        { value: 'value-above', label: 'Value above a number' },
        { value: 'selected', label: 'Selected points' },
      ],
      label: 'Delete',
    },
    fraction: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Share', hint: '0.5 deletes about half.', visibleIf: (p) => p.rule === 'random' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', visibleIf: (p) => p.rule === 'random' },
    height: { type: 'number', default: 0, min: -1000, max: 1000, softMax: 5, step: 0.05, label: 'Height', hint: 'Up/down position in scene units.', visibleIf: (p) => p.rule === 'below' || p.rule === 'above' },
    boxX: { type: 'number', default: 1, min: 0, max: 1000, softMax: 10, step: 0.05, label: 'Half width X', visibleIf: (p) => p.rule === 'outside-box' },
    boxY: { type: 'number', default: 1, min: 0, max: 1000, softMax: 10, step: 0.05, label: 'Half height Y', visibleIf: (p) => p.rule === 'outside-box' },
    boxZ: { type: 'number', default: 1, min: 0, max: 1000, softMax: 10, step: 0.05, label: 'Half depth Z', visibleIf: (p) => p.rule === 'outside-box' },
    radius: { type: 'number', default: 1, min: 0, max: 1000, softMax: 10, step: 0.05, label: 'Radius', visibleIf: (p) => p.rule === 'outside-sphere' },
    attr: { type: 'string', default: 'size', label: 'Value name', hint: 'The name of a value the points carry, for example size or one made with Set Attribute.', visibleIf: (p) => p.rule === 'value-below' || p.rule === 'value-above' },
    selectName: { type: 'string', default: 'selected', label: 'Selection name', advanced: true, hint: 'Which pick to delete, when you made more than one with Select Points. Normally leave it as it is.', visibleIf: (p) => p.rule === 'selected' },
    value: { type: 'number', default: 0.1, min: -1000, max: 1000, softMax: 1, step: 0.01, label: 'Number', visibleIf: (p) => p.rule === 'value-below' || p.rule === 'value-above' },
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points into Points';
    switch (p.rule) {
      case 'random': return `Deletes about ${Math.round(p.fraction * 100)}% at random`;
      case 'below': return `Deletes points below ${p.height}`;
      case 'above': return `Deletes points above ${p.height}`;
      case 'outside-box': return 'Deletes points outside the box';
      case 'outside-sphere': return `Deletes points outside radius ${p.radius}`;
      case 'selected': return 'Deletes the points picked with Select Points (wire Select Points in first)';
      case 'value-below': return `Deletes "${p.attr}" below ${p.value}`;
      default: return `Deletes "${p.attr}" above ${p.value}`;
    }
  },
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw) return {};
    const pv = await pointsOnCpu(ctx.gpu, raw);
    const p = ctx.params;
    const keep = deleteMask(pv, { rule: p.rule as DeleteRule, fraction: p.fraction, seed: p.seed, height: p.height, box: [p.boxX, p.boxY, p.boxZ], radius: p.radius, attr: p.attr.trim(), value: p.value, selection: p.selectName.trim() || 'selected' });
    return { points: keepPoints(pv, keep) };
  },
});
