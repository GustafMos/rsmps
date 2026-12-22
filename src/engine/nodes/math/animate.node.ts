import { defineNode } from '../../define';
import { EASE_OPTIONS, ease } from '../../lib/util-ease';
import { WAVES, waveValue } from '../../lib/util-wave';
import { isPerSecond, rateClock, rateTurns, rateText } from '../../lib/rate-clock';

export default defineNode({
  id: 'animate',
  title: 'LFO',
  category: 'math',
  description: 'One-click animation: outputs a number that moves between From and To and loops exactly over the project length. Wire it into any number setting.',
  guide: {
    does: 'One-click animation: outputs a number that moves between From and To and loops exactly over the project length. Wire it into any number setting.',
    steps: [
      'Add it. It needs no wires: it makes a number by itself.',
      'Change Motion, From and To in the panel until it does what you want.',
      'Use the Number output: wire it into the small socket beside any setting to make that setting follow it.',
    ],
    seeAlso: ['keyframes-xy', 'midi-trigger', 'beat-detect'],
  },
  keywords: ['loop', 'wave', 'oscillate', 'sine', 'bounce', 'pulse', 'driver', 'lfo', 'keyframe', 'motion', 'wobble', 'noise', 'steps', 'Animate', 'oscillator', 'wiggle'],
  inputs: {},
  outputs: { value: { type: 'number', label: 'Number' } },
  params: {
    wave: { type: 'enum', default: 'sine', options: WAVES, label: 'Motion' },
    from: { type: 'number', default: 0, min: -1000000, max: 1000000, step: 0.01, label: 'From' },
    to: { type: 'number', default: 1, min: -1000000, max: 1000000, step: 0.01, label: 'To' },
    cycles: { type: 'number', default: 1, min: 0, max: 64, step: 1, integer: true, unit: 'cycles', label: 'Repeats', aka: ['Repeats per loop'], hint: 'Per loop: whole numbers keep the loop seamless. Or per second. 0 = no motion.' },
    phase: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Start offset', hint: 'Shift where in the motion the loop begins (0..1).' },
    easing: { type: 'enum', default: 'linear', options: EASE_OPTIONS, label: 'Easing', hint: 'Reshapes the motion between From and To.' },
    steps: { type: 'number', default: 6, min: 2, max: 64, integer: true, label: 'Number of steps', visibleIf: (p) => p.wave === 'steps' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, integer: true, label: 'Seed', visibleIf: (p) => p.wave === 'noise' },
  },
  summary: (p) => `${p.wave} · ${p.from} ↔ ${p.to}${isPerSecond(p, 'cycles') || p.cycles > 1 ? ` · ${rateText(p, 'cycles', (v) => `×${v}`)}` : ''}`,
  render(ctx) {
    const p = ctx.params;
    const turns = p.cycles > 0 ? rateTurns(rateClock(ctx.time, p, 'cycles')) : 0; // only read the clock when moving
    const t = turns + p.phase;
    // per second the noise has one wobble set per cycle, so it does not depend on the loop length
    const w = waveValue({ wave: p.wave, t, steps: p.steps, seed: p.seed, cycles: isPerSecond(p, 'cycles') ? 1 : p.cycles });
    const shaped = p.wave === 'steps' || p.wave === 'square' ? w : ease(p.easing, w);
    return { value: p.from + (p.to - p.from) * shaped };
  },
});
