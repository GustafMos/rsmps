import { inputReadKey, ReadMemo } from '../../lib/read-memo';
import { defineNode } from '../../define';
import { rampFromPixels, setColor, setNumber, type ValueSource } from '../../lib/points-ops';
import { limitToPicked, onlySelectedNote, onlySelectedParams } from '../../lib/points-select';
import type { PointsValue } from '../../types';
import { pointsOnCpu } from '../../lib/points-gpu';
import { pickName, pickOnCard, pointsForGpuOp, setValueOnGpu } from '../../lib/points-gpu-ops';

const isColor = (p: Record<string, unknown>): boolean => p.name === 'Cd';
const fixed = (p: Record<string, unknown>): boolean => p.how === 'fixed';

/** Gives every point a colour, a size or a value of your own. */
/** The colour list read from a gradient picture: a gradient that does not change is read once, not every frame. */
const rampMemo = new ReadMemo<[number, number, number][]>(6, 1 << 20, (r) => r.length * 24);

export default defineNode({
  id: 'set-point-value',
  title: 'Set Attribute',
  category: 'points',
  description: 'Gives every point a color, a size, or a value of your own, the same for all or by height, distance from the centre, or at random.',
  keywords: ['color', 'colour', 'size', 'attribute', 'value', 'gradient', 'paint', 'tint', 'points', 'height', 'random', 'custom', 'Set Value'],
  guide: {
    does: 'Paints or sizes every point. Other nodes (like Delete by Rule) can then use that value.',
    steps: [
      'Wire any points (or a 3D model, path or terrain) into Points.',
      'Pick what to set: Color, Size, or Custom with a name of your own.',
      'Pick How: one value for all, or by height, distance from the centre, random, or (for points from Simulate Points) by age or speed.',
      'For Color the gradient is used (or wire a Gradient into Colors from to use your own colors, pictures included); for the others it runs From the first number To the second.',
    ],
    seeAlso: ['delete-points', 'jitter-points'],
  },
  inputs: { points: { type: 'points', label: 'Points', required: true }, colors: { type: 'image', label: 'Colors from', visibleIf: (p) => p.name === 'Cd' } },
  outputs: { points: { type: 'points', label: 'Points' } },
  params: {
    name: {
      type: 'enum',
      default: 'Cd',
      options: [
        { value: 'Cd', label: 'Color' },
        { value: 'size', label: 'Size' },
        { value: 'custom', label: 'Custom…' },
      ],
      label: 'Set',
    },
    custom: { type: 'string', default: 'mine', label: 'Name', hint: 'Your own name for the value. Other nodes pick it by this name.', visibleIf: (p) => p.name === 'custom' },
    how: {
      type: 'enum',
      default: 'height',
      options: [
        { value: 'height', label: 'By height' },
        { value: 'fixed', label: 'The same for all' },
        { value: 'distance', label: 'By distance from centre' },
        { value: 'random', label: 'Random' },
        { value: 'age', label: 'By age' },
        { value: 'speed', label: 'By speed' },
      ],
      label: 'How',
    },
    color: { type: 'color', default: [1, 1, 1, 1], label: 'Color', visibleIf: (p) => isColor(p) && fixed(p) },
    palette: {
      type: 'palette',
      default: [[0.1, 0.2, 0.9], [0.95, 0.35, 0.5], [1, 0.9, 0.4]],
      label: 'Gradient',
      hint: 'Lowest, nearest, newest or slowest gets the first color, the other end gets the last.',
      visibleIf: (p) => isColor(p) && !fixed(p),
      hideWhenWired: 'colors',
    },
    value: { type: 'number', default: 0.05, min: -1000, max: 1000, softMax: 1, step: 0.01, label: 'Value', visibleIf: (p) => !isColor(p) && fixed(p) },
    from: { type: 'number', default: 0.02, min: -1000, max: 1000, softMax: 1, step: 0.01, label: 'From', hint: 'Value at the lowest, nearest or smallest end.', visibleIf: (p) => !isColor(p) && !fixed(p) },
    to: { type: 'number', default: 0.15, min: -1000, max: 1000, softMax: 1, step: 0.01, label: 'To', hint: 'Value at the highest, farthest or largest end.', visibleIf: (p) => !isColor(p) && !fixed(p) },
    ...onlySelectedParams,
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', visibleIf: (p) => p.how === 'random' },
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points into Points';
    const what = p.name === 'Cd' ? 'color' : p.name === 'size' ? 'size' : `"${p.custom}"`;
    const own = wired?.has('colors') && p.name === 'Cd' && p.how !== 'fixed' ? ' using your gradient' : '';
    if (p.how === 'age') return `Sets ${what} · by age ${own} (0 at birth, 1 at the oldest; only points from Simulate Points have an age, others stay unchanged)${onlySelectedNote(p)}`;
    if (p.how === 'speed') return `Sets ${what} · by speed (only points from Simulate Points have a speed, others stay unchanged)${onlySelectedNote(p)}`;
    const how = p.how === 'fixed' ? 'same for all' : p.how === 'height' ? 'by height' : p.how === 'distance' ? 'by distance from centre' : 'random';
    return `Sets ${what} · ${how}${own}${onlySelectedNote(p)}`;
  },
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw) return {};
    const p = ctx.params;
    let palette = p.palette as [number, number, number][];
    const ramp = ctx.in.colors as { width: number; height: number } | null | undefined;
    if (ramp && p.name === 'Cd' && p.how !== 'fixed') palette = await rampMemo.get(inputReadKey(ctx, 'colors', ramp.width, ramp.height), async () => rampFromPixels(await ctx.gpu.read(ramp as never, true), ramp.width, ramp.height));
    const how = p.how as ValueSource;
    const only = !!p.onlySelected;
    // On the card for colour and size. A value of your own name has no texture to live in, so that one runs on the processor.
    const motion = how === 'age' || how === 'speed';
    const pick = pickName(p);
    const on = p.name === 'custom' || !pickOnCard(pick) ? null : pointsForGpuOp(ctx.gpu, raw, undefined, motion);
    if (on) return { points: await setValueOnGpu(ctx.gpu, on, p.name === 'size' ? 'size' : 'Cd', how, { fixed: p.color, value: p.value, from: p.from, to: p.to, colors: palette, seed: p.seed, only: pick }) };
    const pv = await pointsOnCpu(ctx.gpu, raw);
    let out: PointsValue;
    if (p.name === 'Cd') out = setColor(pv, how, p.color, palette, p.seed);
    else out = setNumber(pv, p.name === 'size' ? 'size' : p.custom.trim() || 'mine', how, p.value, p.from, p.to, p.seed);
    return { points: only ? limitToPicked(pv, out, p.selectName.trim()) : out };
  },
});
