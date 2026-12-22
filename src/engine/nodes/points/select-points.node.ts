import { inputReadKey, ReadMemo } from '../../lib/read-memo';
import { defineNode } from '../../define';
import { drawPoints } from '../../lib/points-draw';
import { pointsOnCpu } from '../../lib/points-gpu';
import { DEFAULT_PICK, previewOfPick, selectPoints, SELECTED, type PickHow, type PickRule } from '../../lib/points-select';
import { selectPointsOnGpu } from '../../lib/points-select-gpu';
import type { MaskValue, PointsValue } from '../../types';

const RULE_TEXT: Record<string, string> = {
  ball: 'inside a ball', box: 'inside a box', random: 'a random share', value: 'by a value', mask: 'by a mask picture',
  facing: 'facing a direction', nth: 'every few points', height: 'the top or bottom part',
};
const HOW_TEXT: Record<string, string> = { replace: '', add: ' · added to the pick before', subtract: ' · taken away from the pick before', overlap: ' · only where both picks agree' };

/** Picks some of the points, so the next nodes can work on just those. */
/** The mask's bytes (full size), kept a few at a time. */
const maskMemo = new ReadMemo<Uint8ClampedArray>(3, 48 << 20, (a) => a.byteLength);

export default defineNode({
  id: 'select-points',
  title: 'Group Points',
  category: 'points',
  description: 'Picks some of the points (inside a ball or box, a random share, by a value, by a mask picture, facing a direction, every few points, or the top part) and shows them in blue. Nodes after it can then change only those.',
  keywords: ['select', 'pick', 'group', 'choose', 'points', 'mask', 'part', 'region', 'subset', 'paint', 'isolate', 'Select Points'],
  guide: {
    does: 'Marks some points as picked. The picked points show bright blue and the rest grey, so you see right away what you picked. The pick travels with the points.',
    steps: [
      'Wire points (or a 3D model, path or terrain) into Points. A ball of the points is picked straight away.',
      'Pick a rule under Pick: a ball or box, a random share, a value, a mask picture, a direction, every few points, or the top or bottom part.',
      'Move the ball or box with Centre and change its size until the blue part is where you want it. Use How and Flip to build up a pick over several Group Points.',
      'In the next node (for example Jitter), tick Only selected. Only the blue points change.',
    ],
    seeAlso: ['jitter-points', 'move-points', 'delete-points', 'set-point-value'],
    needs: [{ input: 'points', hint: 'Wire Points in (for example from To Points).' }],
  },
  inputs: {
    points: { type: 'points', label: 'Points', required: true },
    mask: { type: 'mask', label: 'Mask picture', visibleIf: (p) => p.rule === 'mask' },
  },
  outputs: { points: { type: 'points', label: 'Points' }, image: { type: 'image', label: 'Picture' } },
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['rule'],
  params: {
    rule: {
      type: 'enum',
      default: 'ball',
      label: 'Pick',
      options: [
        { value: 'ball', label: 'Inside a ball' },
        { value: 'box', label: 'Inside a box' },
        { value: 'random', label: 'A random share' },
        { value: 'value', label: 'By a value' },
        { value: 'mask', label: 'By a mask picture' },
        { value: 'facing', label: 'Facing a direction' },
        { value: 'nth', label: 'Every few points' },
        { value: 'height', label: 'The top or bottom part' },
      ],
    },
    how: {
      type: 'enum',
      default: 'replace',
      label: 'How',
      hint: 'Replace starts a fresh pick. The others combine this pick with the one the points already carry.',
      options: [
        { value: 'replace', label: 'Start a new pick' },
        { value: 'add', label: 'Add to the pick' },
        { value: 'subtract', label: 'Take away from the pick' },
        { value: 'overlap', label: 'Only where both agree' },
      ],
    },
    flip: { type: 'bool', default: false, label: 'Flip', hint: 'Swap picked and not picked.' },
    centreX: { type: 'number', default: 0.3, min: -4, max: 4, softMax: 1.5, step: 0.01, label: 'Centre X', hint: 'Sideways, from the middle of the points. 1 = as far as the points reach.', visibleIf: (p) => p.rule === 'ball' || p.rule === 'box' },
    centreY: { type: 'number', default: 0.3, min: -4, max: 4, softMax: 1.5, step: 0.01, label: 'Centre Y', hint: 'Up, from the middle of the points. 1 = as far as the points reach.', visibleIf: (p) => p.rule === 'ball' || p.rule === 'box' },
    centreZ: { type: 'number', default: 0.6, min: -4, max: 4, softMax: 1.5, step: 0.01, label: 'Centre Z', hint: 'Toward you, from the middle of the points. 1 = as far as the points reach.', visibleIf: (p) => p.rule === 'ball' || p.rule === 'box' },
    radius: { type: 'number', default: 0.7, min: 0, max: 8, softMax: 2, step: 0.01, label: 'Radius', hint: 'Size of the ball. 1 = as far as the points reach from their middle.', visibleIf: (p) => p.rule === 'ball' },
    boxX: { type: 'number', default: 0.5, min: 0, max: 8, softMax: 2, step: 0.01, label: 'Half width', visibleIf: (p) => p.rule === 'box' },
    boxY: { type: 'number', default: 0.5, min: 0, max: 8, softMax: 2, step: 0.01, label: 'Half height', visibleIf: (p) => p.rule === 'box' },
    boxZ: { type: 'number', default: 0.5, min: 0, max: 8, softMax: 2, step: 0.01, label: 'Half depth', visibleIf: (p) => p.rule === 'box' },
    share: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Share', hint: '0.3 picks about a third (a random share), or the top / bottom third of the height.', visibleIf: (p) => p.rule === 'random' || p.rule === 'height' },
    top: {
      type: 'enum',
      default: 'top',
      label: 'Which end',
      options: [{ value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }],
      visibleIf: (p) => p.rule === 'height',
    },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'A different number picks different points.', visibleIf: (p) => p.rule === 'random' },
    attr: { type: 'string', default: 'size', label: 'Value name', hint: 'The name of a value the points carry, for example size, or one made with Set Attribute.', visibleIf: (p) => p.rule === 'value' },
    above: {
      type: 'enum',
      default: 'above',
      label: 'Pick points',
      options: [{ value: 'above', label: 'Above the number' }, { value: 'below', label: 'Below the number' }],
      visibleIf: (p) => p.rule === 'value',
    },
    number: { type: 'number', default: 0.1, min: -1000, max: 1000, softMax: 1, step: 0.01, label: 'Number', visibleIf: (p) => p.rule === 'value' },
    dirX: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Direction X', visibleIf: (p) => p.rule === 'facing' },
    dirY: { type: 'number', default: 1, min: -1, max: 1, step: 0.01, label: 'Direction Y', hint: '1 = up.', visibleIf: (p) => p.rule === 'facing' },
    dirZ: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Direction Z', visibleIf: (p) => p.rule === 'facing' },
    spread: { type: 'number', default: 60, min: 0, max: 180, step: 1, unit: 'deg', label: 'Spread', hint: 'How far a point may turn away from the direction and still be picked. Needs points that know which way they face.', visibleIf: (p) => p.rule === 'facing' },
    every: { type: 'number', default: 4, min: 1, max: 1000, step: 1, integer: true, label: 'Every', hint: '4 picks the first point, then every fourth one.', visibleIf: (p) => p.rule === 'nth' },
    soft: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Soft edge', advanced: true, hint: '0 = a sharp edge. Higher fades the pick out over the edge, so later nodes change those points only a little.' },
    name: { type: 'string', default: SELECTED, label: 'Selection name', advanced: true, hint: 'Normally leave as it is. Give a second Group Points another name to keep several picks on the same points.' },
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points into Points';
    if (p.rule === 'mask' && !wired.has('mask')) return 'Wire a mask picture into Mask picture (white = picked)';
    return `Picks points · ${RULE_TEXT[p.rule] ?? p.rule}${p.flip ? ' · flipped' : ''}${HOW_TEXT[p.how] ?? ''} · shown in blue`;
  },
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw) return {};
    const p = ctx.params;
    const mask = ctx.in.mask as MaskValue | null | undefined;
    const name = p.name.trim() || SELECTED;
    const rule = {
      ...DEFAULT_PICK,
      rule: p.rule as PickRule, how: p.how as PickHow, flip: p.flip, soft: p.soft, centre: [p.centreX, p.centreY, p.centreZ] as [number, number, number], radius: p.radius,
      box: [p.boxX, p.boxY, p.boxZ] as [number, number, number], share: p.share, seed: p.seed, attr: p.attr.trim(), above: p.above === 'above', number: p.number,
      direction: [p.dirX, p.dirY, p.dirZ] as [number, number, number], spread: p.spread, every: p.every, top: p.top === 'top', name,
    };
    const draw = (pts: PointsValue) => drawPoints(ctx.gpu, pts, { look: 'round', sizeScale: 1, glow: 0, fade: 0, camera: null, width: ctx.canvas.width, height: ctx.canvas.height, unit: ctx.canvas.unit });
    const card = await selectPointsOnGpu(ctx.gpu, raw, { ...rule, mask: p.rule === 'mask' ? mask : null }, ctx.wants('image'));
    if (card) return { points: card.points, image: card.preview ? await draw(card.preview) : null };
    const pv = await pointsOnCpu(ctx.gpu, raw);
    // a mask that does not change is read once; a moving one is read every frame
    const maskPixels = p.rule === 'mask' && mask ? { data: await maskMemo.get(inputReadKey(ctx, 'mask', mask.width, mask.height), () => ctx.gpu.read(mask as never, false)), width: mask.width, height: mask.height } : null;
    const r = selectPoints(pv, { ...rule, mask: maskPixels });
    const image = ctx.wants('image') ? await draw(previewOfPick(r.points, r.points.attrs[name].data)) : null;
    return { points: r.points, image };
  },
});
