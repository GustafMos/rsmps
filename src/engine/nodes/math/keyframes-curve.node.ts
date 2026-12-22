import { defineNode } from '../../define';
import { curveAtTime, readCurveKeys, type CurveKeyframe } from '../../lib/util-curve';
import { LOOP_MODES } from './keyframes.node';
import { isPerSecond, rateClock, rateText } from '../../lib/rate-clock';

/** Straight line and soft S, built from the same four points so that one moves into the other point by point. */
const shape = (lo: number, hi: number) => ({ keys: [[0, 0], [0.25, lo], [0.75, hi], [1, 1]].map(([t, v]) => ({ t, v, interp: 'smooth' as const })) });
const DEFAULT_KEYS: CurveKeyframe[] = [
  { t: 0, curve: shape(0.25, 0.75) },
  { t: 0.5, curve: shape(0.14, 0.86) },
];
const hidden = () => false;

export default defineNode({
  id: 'keyframes-curve',
  title: 'Curve Keyframes',
  category: 'math',
  description: 'Animate a curve (the Master or a color curve of Curves) through a list of curves over the loop, each blended into the next.',
  guide: {
    does: 'Animate a curve (the Master or a color curve of Curves) through a list of curves over the loop, each blended into the next.',
    steps: [
      'Wire the Curve output into Master (or another curve) of a Curves node. It already moves: a straight line into more contrast and back.',
      'Tap the picture of a key in the panel to change its curve. The Key button beside a curve setting makes this node and adds keys for you.',
      'Choose how one key turns into the next under Blend.',
    ],
    seeAlso: ['curves', 'keyframes', 'keyframes-color'],
  },
  keywords: ['curve animation', 'animated grade', 'color grading', 'grade over time', 'tone curve', 'keyframe', 'curves'],
  inputs: { time: { type: 'number', label: 'Position (0..1)' } },
  outputs: { curve: { type: 'curve', label: 'Curve' } },
  params: {
    keys: { type: 'json', default: DEFAULT_KEYS, label: 'Curve keys', visibleIf: hidden },
    blend: { type: 'enum', default: 'smooth', options: [{ value: 'smooth', label: 'Smooth' }, { value: 'linear', label: 'Linear' }, { value: 'hold', label: 'Hold' }] as const, label: 'Blend', hint: 'How one key turns into the next: eased, at an even speed, or a jump at the next key.' },
    repeat: { type: 'number', default: 1, min: 1, max: 256, softMax: 32, step: 1, integer: true, unit: 'cycles', label: 'Repeats', aka: ['Repeats per loop'] },
    loop: { type: 'enum', default: 'project', options: LOOP_MODES, label: 'At the end', hint: 'When looping, the last curve blends back into the first.' },
    wrap: { type: 'bool', default: false, label: 'Hue curves', visibleIf: hidden },
  },
  summary: (p) => `${readCurveKeys(p.keys).length} curves${isPerSecond(p, 'repeat') || p.repeat > 1 ? ` · ${rateText(p, 'repeat', (v) => `×${v}`)}` : ''}`,
  render(ctx) {
    const p = ctx.params;
    const stored = readCurveKeys(p.keys);
    const keys = stored.length ? stored : DEFAULT_KEYS;
    const wired = ctx.in.time;
    let t: number;
    let loop: boolean;
    if (typeof wired === 'number') {
      t = wired;
      loop = p.loop === 'always';
    } else {
      const c = rateClock(ctx.time, p, 'repeat');
      const u = c.phase * c.cycles;
      // per second the curve keeps coming round
      t = p.repeat > 1 || isPerSecond(p, 'repeat') ? u - Math.floor(u) : u;
      loop = p.loop === 'always' || (p.loop === 'project' && ctx.time.loop);
    }
    return { curve: { kind: 'curve' as const, ...curveAtTime(keys, t, { loop, blend: p.blend, wrap: p.wrap }) } };
  },
});
