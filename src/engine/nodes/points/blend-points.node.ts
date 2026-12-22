import { defineNode } from '../../define';
import { GPU_OPS_MIN_POINTS, pickName, pickOnCard, withoutStaleGpu } from '../../lib/points-gpu-ops';
import { blendOnCpu, blendOnGpu, ease, pairingFor, type BlendOrder } from '../../lib/points-blend';
import { fitsOnCard, gpuPointsMax, pointsOnCpu } from '../../lib/points-gpu';
import { limitToPicked, onlySelectedNote, onlySelectedParams } from '../../lib/points-select';
import type { PointsValue } from '../../types';

/** Blend Points: slides one set of points into another. Amount 0 = From, 1 = To. Animate Amount to morph one shape into the other. */
export default defineNode({
  id: 'blend-points',
  title: 'Blend Points',
  category: 'points',
  description: 'Turns one shape of points into another. Wire a shape into From and another into To, then slide Amount from 0 to 1 (or press Key and animate it) and the points travel from the first shape into the second.',
  keywords: ['morph', 'blend', 'transform', 'turn into', 'mix', 'points', 'shape', 'interpolate', 'transition', 'cube', 'torus'],
  guide: {
    does: 'Moves every point of one shape toward a point of another shape, so the first shape turns into the second.',
    steps: [
      'Wire the shape you start with into From and the shape you end with into To (a 3D model works too).',
      'Slide Amount: 0 is the From shape, 1 is the To shape.',
      'Press Key on Amount at 0, move later on the timeline, set Amount to 1 and press Key again to animate the change.',
      'Neat paths sends neighbours to neighbours. Scattered mixes them up.',
    ],
    seeAlso: ['to-points', 'draw-points', 'attract-points'],
  },
  inputs: {
    points: { type: 'points', label: 'From', required: true },
    target: { type: 'points', label: 'To' },
  },
  outputs: { points: { type: 'points', label: 'Points' } },
  params: {
    amount: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Amount', hint: '0 = the From shape, 1 = the To shape, in between = on the way. Animate it to morph.' },
    order: {
      type: 'enum',
      default: 'neat',
      label: 'Paths',
      hint: 'Neat paths: each point goes to a point near it in the other shape. Scattered: points are paired in the order they are stored, so they cross over.',
      options: [
        { value: 'neat', label: 'Neat paths' },
        { value: 'scattered', label: 'Scattered' },
      ],
    },
    ...onlySelectedParams,
    ease: { type: 'bool', default: true, label: 'Ease', hint: 'On: the points start and arrive gently. Off: they move at an even pace.' },
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire a shape into From';
    if (!wired.has('target')) return 'Wire the shape to end with into To';
    const a = Math.round((p.amount as number) * 100);
    return a <= 0 ? 'Shows the From shape' : a >= 100 ? 'Shows the To shape' : `${a}% of the way from From to To${onlySelectedNote(p)}`;
  },
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw) return {};
    const tgt = ctx.in.target as PointsValue | null;
    if (!tgt || tgt.count <= 0 || raw.count <= 0) return { points: raw };
    const amount = Math.max(0, Math.min(1, ctx.params.amount));
    const t = ctx.params.ease ? ease(amount) : amount;
    const order = (ctx.params.order === 'scattered' ? 'scattered' : 'neat') as BlendOrder;
    const big = raw.count >= GPU_OPS_MIN_POINTS && raw.count <= gpuPointsMax(ctx.gpu) && tgt.count <= gpuPointsMax(ctx.gpu);
    const only = pickName(ctx.params);
    // From's other values go along on the card, so they must fit there
    const holds = (!!raw.gpu && raw.P.length < raw.count * 3) || fitsOnCard(raw);
    const onCard = holds && pickOnCard(only) && (!!raw.gpu || !!tgt.gpu || big) && raw.count <= gpuPointsMax(ctx.gpu) && tgt.count <= gpuPointsMax(ctx.gpu);
    // the pairing needs positions on the processor (read back once per value when a simulation or effect left them on the card)
    const from = await pointsOnCpu(ctx.gpu, raw);
    const to = await pointsOnCpu(ctx.gpu, tgt);
    const idx = pairingFor(from, to, order);
    if (onCard) {
      const both = (k: string, sz: number) => (!from.attrs[k] || from.attrs[k].size === sz) && (!to.attrs[k] || to.attrs[k].size === sz);
      const cd = both('Cd', 4) && !!from.attrs.Cd && !!to.attrs.Cd;
      const sz = both('size', 1) && !!from.attrs.size && !!to.attrs.size;
      return { points: blendOnGpu(ctx.gpu, withoutStaleGpu(from), withoutStaleGpu(to), idx, t, cd, sz, only) };
    }
    const out = blendOnCpu(from, to, idx, t);
    return { points: only !== null ? limitToPicked(from, out, ctx.params.selectName.trim()) : out };
  },
});
