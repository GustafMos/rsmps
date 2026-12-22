import { defineNode } from '../../define';
import type { CurveValue } from '../../types';
import { evalCurve, presetEaseInOut } from '../../lib/util-curve';
import { isPerSecond, rateClock, rateText } from '../../lib/rate-clock';

export const LOOP_MODES = [
  { value: 'project', label: 'Follow project' },
  { value: 'always', label: 'Always loop' },
  { value: 'never', label: 'Never' },
] as const;

/** Most curves one Keyframes node can hold (the first plus 7 extra channels the Key button adds). */
export const MAX_CHANNELS = 8;
const extraOutputs = {} as Record<string, { type: 'number'; label: string; visibleIf: (p: Record<string, unknown>) => boolean }>;
const extraCurves = {} as Record<string, { type: 'curve'; default: ReturnType<typeof presetEaseInOut>; label: string; visibleIf: (p: Record<string, unknown>) => boolean }>;
for (let i = 2; i <= MAX_CHANNELS; i++) {
  extraOutputs[`value${i}`] = { type: 'number', label: `Number ${i}`, visibleIf: (p) => Number(p.channels) >= i };
  extraCurves[`curve${i}`] = { type: 'curve', default: presetEaseInOut(), label: `Curve ${i}`, visibleIf: (p) => Number(p.channels) >= i };
}

export default defineNode({
  id: 'keyframes',
  title: 'Keyframes',
  category: 'math',
  description: 'Draw an animation as a curve with keyframes: steps, straight lines, smooth splines or bezier handles. Repeats whole times per loop. Wire a number into Position to use the curve as a shaping function instead of time.',
  guide: {
    does: 'Draw an animation as a curve with keyframes: steps, straight lines, smooth splines or bezier handles. Repeats whole times per loop.',
    steps: [
      'It already works on its own. To feed it, wire a number into Position (0..1).',
      'Change Curve, Curve 2 and Curve 3 in the panel until it does what you want.',
      'Its outputs are Number, Number 2, Number 3, Number 4, Number 5, Number 6, Number 7 and Number 8: wire the ones you need into the nodes that use them.',
      'Right-click it (or tap More) and choose "Split into one node per setting" to give each curve its own node. Select several Keyframes nodes and choose "Merge keyframes" to join them again. Nothing changes in the picture.',
    ],
    seeAlso: ['curve-remap', 'keyframes-xy', 'keyframes-color'],
  },
  keywords: ['curve', 'spline', 'bezier', 'animation', 'timeline', 'ease', 'graph editor', 'keyframe', 'transfer function', 'envelope'],
  inputs: { time: { type: 'number', label: 'Position (0..1)' } },
  outputs: { value: { type: 'number', label: 'Number' }, ...extraOutputs } as Record<string, { type: 'number'; label?: string; visibleIf?: (p: Record<string, unknown>) => boolean }> & { value: { type: 'number'; label: string } },
  params: {
    curve: { type: 'curve', default: presetEaseInOut(), label: 'Curve' },
    ...(extraCurves as Record<string, never>),
    channels: { type: 'number', default: 1, min: 1, max: MAX_CHANNELS, step: 1, integer: true, advanced: true, label: 'Curve count', hint: 'The Key button adds one curve (and one Number output) for each setting it animates here.' },
    repeat: { type: 'number', default: 1, min: 1, max: 256, softMax: 32, step: 1, integer: true, unit: 'cycles', label: 'Repeats', aka: ['Repeats per loop'], hint: 'How many times the whole curve plays: in one project loop (whole numbers), or per second (any fraction, so it can be slower than the loop).' },
    scale: { type: 'number', default: 1, min: -1000000, max: 1000000, step: 0.01, label: 'Multiply' },
    offset: { type: 'number', default: 0, min: -1000000, max: 1000000, step: 0.01, label: 'Add' },
    loop: { type: 'enum', default: 'project', options: LOOP_MODES, label: 'At the end' },
  },
  summary: (p) => `${p.curve.keys.length} keys${p.channels > 1 ? ` · ${p.channels} curves` : ''}${isPerSecond(p, 'repeat') || p.repeat > 1 ? ` · ${rateText(p, 'repeat', (v) => `×${v}`)}` : ''}`,
  render(ctx) {
    const p = ctx.params;
    const wired = ctx.in.time;
    let t: number;
    let loop: boolean;
    if (typeof wired === 'number') {
      // The clock is not read at all: the result depends only on the wired number.
      t = wired;
      loop = p.loop === 'always';
    } else {
      const c = rateClock(ctx.time, p, 'repeat');
      const u = c.phase * c.cycles;
      // per second the curve keeps coming round
      t = p.repeat > 1 || isPerSecond(p, 'repeat') ? u - Math.floor(u) : u;
      loop = p.loop === 'always' || (p.loop === 'project' && ctx.time.loop);
    }
    const out: Record<string, number> = { value: evalCurve(p.curve, t, { loop }) * p.scale + p.offset };
    const extra = p as unknown as Record<string, CurveValue>;
    const n = Math.min(MAX_CHANNELS, Math.max(1, Math.round(Number(p.channels) || 1)));
    for (let i = 2; i <= n; i++) out[`value${i}`] = evalCurve(extra[`curve${i}`], t, { loop }) * p.scale + p.offset;
    return out;
  },
});
