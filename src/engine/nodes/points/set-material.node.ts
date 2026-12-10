import { defineNode } from '../../define';
import { withAttr } from '../../lib/points-ops';
import { pointsOnCpu } from '../../lib/points-gpu';
import type { PointsValue } from '../../types';

/** The ids Simulate Materials reads from the `mat` value of each point. */
export const MAT_IDS = { liquid: 0, sand: 1, snow: 2, jelly: 3 } as const;
export type MaterialName = keyof typeof MAT_IDS;

/** The colour a material gets when "Color the points" is on (straight sRGB). */
export const MAT_COLORS: Record<MaterialName, [number, number, number, number]> = {
  liquid: [0.35, 0.65, 0.95, 1],
  sand: [0.82, 0.69, 0.45, 1],
  snow: [0.96, 0.98, 1, 1],
  jelly: [0.95, 0.4, 0.62, 1],
};

const is = (p: Record<string, unknown>, m: MaterialName): boolean => p.material === m;
const NOTE: Record<MaterialName, (p: Record<string, unknown>) => string> = {
  liquid: (p) => (Number(p.splash) > 0.66 ? 'lively splashes' : Number(p.splash) < 0.34 ? 'calm and smooth' : 'flowing') + (Number(p.thick) > 0.6 ? ', thick like honey' : ''),
  sand: (p) => (Number(p.steep) > 0.66 ? 'steep piles' : Number(p.steep) < 0.34 ? 'spreads flat' : 'medium piles') + (Number(p.clump) > 0.5 ? ', clumpy' : ''),
  snow: (p) => (Number(p.hardness) > 0.66 ? 'packed snow' : Number(p.hardness) < 0.34 ? 'soft powder' : 'loose snow'),
  jelly: (p) => (Number(p.stiff) > 0.66 ? 'firm' : Number(p.stiff) < 0.34 ? 'soft' : 'medium') + (Number(p.wobble) > 0.5 ? ' and wobbly' : ''),
};

/** Set Material: says what the points are made of (liquid, sand, snow or jelly) for Simulate Materials. */
export default defineNode({
  id: 'set-material',
  title: 'Set Material',
  category: 'points',
  description: 'Says what points are made of: liquid, sand, snow or jelly. Wire points in (for example To Points with Fill the inside) and pick the material; a simulation can then make them pour, pile up, pack or wobble. The points get a matching colour so you can tell them apart.',
  keywords: ['material', 'sand', 'snow', 'jelly', 'liquid', 'water', 'mpm', 'simulate', 'fluid', 'points', 'physics'],
  guide: {
    does: 'Marks every point as liquid, sand, snow or jelly, with a few simple settings for how it behaves.',
    steps: [
      'Wire points in. To Points with Where set to Fill the inside makes a solid block of them.',
      'Pick the material: Liquid, Sand, Snow or Jelly.',
      'Slide the settings that appear. Each one runs from 0 to 1 and says what low and high do.',
      'Wire the Points output into the simulation, or into Draw Points to see the colours.',
    ],
    seeAlso: ['to-points', 'draw-points', 'set-point-value'],
  },
  inputs: { points: { type: 'points', label: 'Points', required: true } },
  outputs: { points: { type: 'points', label: 'Points' } },
  params: {
    material: {
      type: 'enum',
      default: 'sand',
      label: 'Material',
      hint: 'What the points are made of.',
      options: [
        { value: 'liquid', label: 'Liquid' },
        { value: 'sand', label: 'Sand' },
        { value: 'snow', label: 'Snow' },
        { value: 'jelly', label: 'Jelly' },
      ],
    },
    splash: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Splashiness', hint: 'Low is calm and smooth, high is lively splashes and spray.', visibleIf: (p) => is(p, 'liquid') },
    thick: { type: 'number', default: 0.1, min: 0, max: 1, step: 0.01, label: 'Thickness', hint: 'Low is like water, high is like honey.', visibleIf: (p) => is(p, 'liquid') },
    steep: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Pile steepness', hint: 'Low spreads flat like dry sand, high makes steep piles like wet sand.', visibleIf: (p) => is(p, 'sand') },
    clump: { type: 'number', default: 0.1, min: 0, max: 1, step: 0.01, label: 'Clumping', hint: 'How much the grains stick together in lumps.', visibleIf: (p) => is(p, 'sand') },
    hardness: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Hardness', hint: 'Low is fluffy powder, high is packed like a snowball.', visibleIf: (p) => is(p, 'snow') },
    stiff: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Stiffness', hint: 'Low is soft and squashy, high is firm.', visibleIf: (p) => is(p, 'jelly') },
    wobble: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Wobble', hint: 'Low settles quickly, high keeps jiggling.', visibleIf: (p) => is(p, 'jelly') },
    color: { type: 'bool', default: true, label: 'Color the points', hint: 'On: the points get a color that fits the material (blue, tan, white, pink). Off: they keep the colors they came with.' },
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points in, e.g. To Points with Fill the inside';
    const m = (p.material in MAT_IDS ? p.material : 'sand') as MaterialName;
    return `${m[0].toUpperCase()}${m.slice(1)}: ${NOTE[m](p)}`;
  },
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw) return {};
    const pv = raw.gpu ? await pointsOnCpu(ctx.gpu, raw) : raw;
    const p = ctx.params;
    const m = (p.material in MAT_IDS ? p.material : 'sand') as MaterialName;
    const [a, b] = m === 'liquid' ? [p.splash, p.thick] : m === 'sand' ? [p.steep, p.clump] : m === 'snow' ? [p.hardness, 0] : [p.stiff, p.wobble];
    const n = pv.count;
    const mat = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      mat[i * 4] = MAT_IDS[m];
      mat[i * 4 + 1] = a;
      mat[i * 4 + 2] = b;
    }
    let out = withAttr(pv, 'mat', { size: 4, data: mat });
    if (p.color) {
      const cd = new Float32Array(n * 4);
      const c = MAT_COLORS[m];
      for (let i = 0; i < n; i++) cd.set(c, i * 4);
      out = withAttr(out, 'Cd', { size: 4, data: cd });
    }
    return { points: out };
  },
});
