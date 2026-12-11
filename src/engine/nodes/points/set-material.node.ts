import { defineNode } from '../../define';
import { withAttr } from '../../lib/points-ops';
import { pointsOnCpu } from '../../lib/points-gpu';
import { CHANGE_AGE, CHANGE_HIT, CHANGE_SPEED, CHANGE_STRETCH, MAT_SET_COLOR, changeThreshold } from '../../lib/mpm/spec';
import type { PointsValue } from '../../types';

/** The ids Simulate Materials reads from the `mat` value of each point (fixed forever: see lib/mpm/spec.ts). */
export const MAT_IDS = { liquid: 0, sand: 1, snow: 2, jelly: 3, metal: 4, foam: 5 } as const;
export type MaterialName = keyof typeof MAT_IDS;

/** The colour a material gets when "Color the points" is on (straight sRGB). */
export const MAT_COLORS = Object.fromEntries((Object.keys(MAT_IDS) as MaterialName[]).map((m) => [m, [...MAT_SET_COLOR[MAT_IDS[m]]]])) as Record<MaterialName, [number, number, number, number]>;

/** What makes a point change (the `changeWhen` choice) and the matTo rule number of each. */
export const CHANGE_RULES = { age: CHANGE_AGE, speed: CHANGE_SPEED, stretch: CHANGE_STRETCH, hit: CHANGE_HIT } as const;
type When = keyof typeof CHANGE_RULES;
const changing = (p: Record<string, unknown>): boolean => typeof p.changeTo === 'string' && p.changeTo in MAT_IDS && p.changeTo !== p.material;
const whenOf = (p: Record<string, unknown>): When => (typeof p.changeWhen === 'string' && p.changeWhen in CHANGE_RULES ? (p.changeWhen as When) : 'age');
const sec = (v: unknown) => `${Math.round(Math.max(0, Number(v) || 0) * 10) / 10} s`;
/** "melts into liquid after 1 s": what a point does and when. */
export function changeWords(p: Record<string, unknown>): string {
  const to = String(p.changeTo);
  const verb = to === 'liquid' ? 'melts into liquid' : to === 'sand' ? 'crumbles into sand' : `turns into ${to}`;
  const w = whenOf(p);
  return `${verb} ${w === 'age' ? `after ${sec(p.changeAt)}` : w === 'speed' ? 'when moving fast' : w === 'stretch' ? 'when stretched' : 'when hit hard'}`;
}
/** The matTo record the solver reads: (toId, rule + 4 x recolour, threshold, spread). */
export function changeRecord(p: Record<string, unknown>): [number, number, number, number] {
  const w = whenOf(p);
  const level = w === 'age' ? Number(p.changeAt) : w === 'speed' ? Number(p.changeFast) : w === 'stretch' ? Number(p.changeStretch) : Number(p.changeHard);
  return [MAT_IDS[p.changeTo as MaterialName], CHANGE_RULES[w] + (p.color ? 4 : 0), changeThreshold(CHANGE_RULES[w], Number.isFinite(level) ? level : 0), Math.max(0, Math.min(1, Number(p.changeSpread) || 0))];
}

const is = (p: Record<string, unknown>, m: MaterialName): boolean => p.material === m;
const NOTE: Record<MaterialName, (p: Record<string, unknown>) => string> = {
  liquid: (p) => (Number(p.splash) > 0.66 ? 'lively splashes' : Number(p.splash) < 0.34 ? 'calm and smooth' : 'flowing') + (Number(p.thick) > 0.6 ? ', thick like honey' : ''),
  sand: (p) => (Number(p.steep) > 0.66 ? 'steep piles' : Number(p.steep) < 0.34 ? 'spreads flat' : 'medium piles') + (Number(p.clump) > 0.5 ? ', clumpy' : ''),
  snow: (p) => (Number(p.hardness) > 0.66 ? 'packed snow' : Number(p.hardness) < 0.34 ? 'soft powder' : 'loose snow'),
  jelly: (p) => (Number(p.stiff) > 0.66 ? 'firm' : Number(p.stiff) < 0.34 ? 'soft' : 'medium') + (Number(p.wobble) > 0.5 ? ' and wobbly' : ''),
  metal: (p) => (Number(p.give) > 0.66 ? 'bends easily and stays bent' : Number(p.give) < 0.34 ? 'hard to dent' : 'dents and stays dented') + (Number(p.metalStiff) < 0.34 ? ', a little springy' : ''),
  foam: (p) => (Number(p.foamStiff) > 0.66 ? 'firm foam' : Number(p.foamStiff) < 0.34 ? 'soft airy foam' : 'light foam') + (Number(p.sticky) > 0.5 ? ', sticky' : ''),
};

/** Set Material: says what the points are made of (liquid, sand, snow, jelly, metal or foam) and, if you like, what they turn into later, for Simulate Materials. */
export default defineNode({
  id: 'set-material',
  title: 'Set Material',
  category: 'points',
  description: 'Says what points are made of: liquid, sand, snow, jelly, metal or foam. Wire points in (for example To Points with Fill the inside) and pick the material; a simulation can then make them pour, pile up, pack, wobble, dent or clump. Under Changes into you can make them turn into another material later: melt, crumble or tear. The points get a matching colour so you can tell them apart.',
  keywords: ['material', 'sand', 'snow', 'jelly', 'liquid', 'water', 'metal', 'foam', 'melt', 'crumble', 'tear', 'break', 'mpm', 'simulate', 'fluid', 'points', 'physics'],
  guide: {
    does: 'Marks every point as liquid, sand, snow, jelly, metal or foam, with a few simple settings for how it behaves. It can also make them turn into another material later.',
    steps: [
      'Wire points in. To Points with Where set to Fill the inside makes a solid block of them.',
      'Pick the material: Liquid, Sand, Snow, Jelly, Metal or Foam, and slide the settings that appear.',
      'To make it melt or crumble, open Changes into, pick what it turns into and when: after a while, when moving fast, when stretched or when hit hard.',
      'Wire the Points output into Simulate Materials, then Draw Points to see it.',
    ],
    seeAlso: ['simulate-materials', 'to-points', 'draw-points'],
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
        { value: 'metal', label: 'Metal' },
        { value: 'foam', label: 'Foam' },
      ],
    },
    splash: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Splashiness', hint: 'Low is calm and smooth, high is lively splashes and spray.', visibleIf: (p) => is(p, 'liquid') },
    thick: { type: 'number', default: 0.1, min: 0, max: 1, step: 0.01, label: 'Thickness', hint: 'Low is like water, high is like honey.', visibleIf: (p) => is(p, 'liquid') },
    steep: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Pile steepness', hint: 'Low spreads flat like dry sand, high makes steep piles like wet sand.', visibleIf: (p) => is(p, 'sand') },
    clump: { type: 'number', default: 0.1, min: 0, max: 1, step: 0.01, label: 'Clumping', hint: 'How much the grains stick together in lumps.', visibleIf: (p) => is(p, 'sand') },
    hardness: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Hardness', hint: 'Low is fluffy powder, high is packed like a snowball.', visibleIf: (p) => is(p, 'snow') },
    stiff: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Stiffness', hint: 'Low is soft and squashy, high is firm.', visibleIf: (p) => is(p, 'jelly') },
    wobble: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Wobble', hint: 'Low settles quickly, high keeps jiggling.', visibleIf: (p) => is(p, 'jelly') },
    metalStiff: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Stiffness', hint: 'Low is a little springy, high is rigid. Very stiff metal needs small steps, so Draft detail keeps it stiffer.', visibleIf: (p) => is(p, 'metal') },
    give: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Give', hint: 'Low is hard to dent. High bends easily, and it stays bent: it does not spring back.', visibleIf: (p) => is(p, 'metal') },
    foamStiff: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Stiffness', hint: 'Low is soft and airy, high is firm.', visibleIf: (p) => is(p, 'foam') },
    sticky: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Stickiness', hint: 'Low slumps and runs a little, high clumps and holds its heap for long.', visibleIf: (p) => is(p, 'foam') },
    color: { type: 'bool', default: true, label: 'Color the points', hint: 'On: the points get a color that fits the material (blue, tan, white, pink, grey, cream), and take the new color when they change. Off: they keep the colors they came with.' },
    changeTo: {
      type: 'enum',
      default: 'none',
      label: 'Changes into',
      group: 'Changes into',
      hint: 'What each point turns into later, once. It then uses that material with its usual settings (sand turns into loose dry sand). Nothing: they stay as they are.',
      options: [
        { value: 'none', label: 'Nothing' },
        { value: 'liquid', label: 'Liquid' },
        { value: 'sand', label: 'Sand' },
        { value: 'snow', label: 'Snow' },
        { value: 'jelly', label: 'Jelly' },
        { value: 'metal', label: 'Metal' },
        { value: 'foam', label: 'Foam' },
      ],
    },
    changeWhen: {
      type: 'enum',
      default: 'age',
      label: 'When',
      group: 'Changes into',
      hint: 'What makes a point change. Stretched works best on jelly and foam. Hit hard counts the speed lost in knocks, so a fall counts and resting does not.',
      visibleIf: (p) => changing(p),
      options: [
        { value: 'age', label: 'After a while' },
        { value: 'speed', label: 'When moving fast' },
        { value: 'stretch', label: 'When stretched' },
        { value: 'hit', label: 'When hit hard' },
      ],
    },
    changeAt: { type: 'number', default: 1.5, min: 0, max: 60, softMax: 10, step: 0.1, unit: 's', label: 'Seconds', group: 'Changes into', hint: 'How long after the simulation starts.', visibleIf: (p) => changing(p) && whenOf(p) === 'age' },
    changeFast: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'How fast', group: 'Changes into', hint: 'Low changes at a walking pace, high only when flying.', visibleIf: (p) => changing(p) && whenOf(p) === 'speed' },
    changeStretch: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'How stretched', group: 'Changes into', hint: 'Low tears when pulled a little, high only when pulled a lot.', visibleIf: (p) => changing(p) && whenOf(p) === 'stretch' },
    changeHard: { type: 'number', default: 0.2, min: 0, max: 1, step: 0.01, label: 'How hard a hit', group: 'Changes into', hint: 'Low changes from a small knock, high only from a big fall. Knocks add up, so a bouncing object changes sooner.', visibleIf: (p) => changing(p) && whenOf(p) === 'hit' },
    changeSpread: { advanced: true, type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Spread', group: 'Changes into', hint: 'Every point gets its own limit. 0 changes everything at once, 1 changes them one by one over a long time.', visibleIf: (p) => changing(p) },
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points in, e.g. To Points with Fill the inside';
    const m = (p.material in MAT_IDS ? p.material : 'sand') as MaterialName;
    return `${m[0].toUpperCase()}${m.slice(1)}: ${NOTE[m](p)}${changing(p) ? `, ${changeWords(p)}` : ''}`;
  },
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw) return {};
    const pv = raw.gpu ? await pointsOnCpu(ctx.gpu, raw) : raw;
    const p = ctx.params;
    const m = (p.material in MAT_IDS ? p.material : 'sand') as MaterialName;
    const [a, b] = m === 'liquid' ? [p.splash, p.thick] : m === 'sand' ? [p.steep, p.clump] : m === 'snow' ? [p.hardness, 0] : m === 'jelly' ? [p.stiff, p.wobble] : m === 'metal' ? [p.metalStiff, p.give] : [p.foamStiff, p.sticky];
    const n = pv.count;
    const mat = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      mat[i * 4] = MAT_IDS[m];
      mat[i * 4 + 1] = a;
      mat[i * 4 + 2] = b;
    }
    let out = withAttr(pv, 'mat', { size: 4, data: mat });
    // what each point turns into, once (read by Simulate Materials); no change asked = no attribute, and an older one is dropped
    if (changing(p)) {
      const rec = changeRecord(p);
      const to = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) to.set(rec, i * 4);
      out = withAttr(out, 'matTo', { size: 4, data: to });
    } else if (out.attrs.matTo) {
      const { matTo: _gone, ...rest } = out.attrs;
      out = { ...out, attrs: rest };
    }
    if (p.color) {
      const cd = new Float32Array(n * 4);
      const c = MAT_COLORS[m];
      for (let i = 0; i < n; i++) cd.set(c, i * 4);
      out = withAttr(out, 'Cd', { size: 4, data: cd });
    }
    return { points: out };
  },
});
