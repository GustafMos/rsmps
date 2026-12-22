import { defineNode } from '../../define';
import { eventLength, type GlitchTimelineParams } from '../../lib/glitch-timeline';

/**
 * Is frame `frame` (0..total-1) inside a burst? A burst starts where the Digital Glitch timeline starts an event (same seed, rate and
 * burstiness give the same starts) and then lasts exactly `length` frames; bursts near the end of the loop carry on into its first frames.
 */
export function burstAt(frame: number, total: number, p: GlitchTimelineParams, length: number): boolean {
  const n = Math.max(1, total);
  const f = ((frame % n) + n) % n;
  const len = Math.max(1, Math.round(length));
  for (let j = 0; j < Math.min(len, n); j++) {
    const s = (((f - j) % n) + n) % n;
    if (eventLength(s, n, p) > 0) return true;
  }
  return false;
}

export default defineNode({
  id: 'random-bursts',
  title: 'Random Bursts',
  category: 'math',
  description:
    'A number that is 0 most of the time and jumps to 1 for a few frames now and then, at random moments, in clusters with calm stretches between. Wire it into any setting to make that setting come and go like a glitch. Repeatable from its seed, and it loops with the project.',
  guide: {
    does: 'A number that is 0 most of the time and 1 for a few frames now and then, at random moments. It switches things on and off like a glitch does.',
    steps: [
      'Add it: it needs no wires, it makes the number by itself.',
      'Wire its Number output into the small socket beside any setting (for example the amount of a Shift, or the Hold of a Hold Frame).',
      'Use Bursts per second for how often and Length for how many frames each one lasts.',
      'Raise Clustering so the bursts come in bunches with quiet gaps. Change Seed for another pattern.',
    ],
    seeAlso: ['hold-frame', 'shift', 'random', 'glitch'],
  },
  keywords: ['glitch', 'trigger', 'pulse', 'random', 'chance', 'bursts', 'flicker', 'on off', 'stutter', 'events'],
  inputs: {},
  outputs: { value: { type: 'number', label: 'Number' } },
  params: {
    rate: { type: 'number', default: 4, min: 0, max: 60, softMax: 20, step: 0.1, label: 'Bursts per second' },
    length: { type: 'number', perFrame: 'count', default: 3, min: 1, max: 30, step: 1, integer: true, label: 'Length', hint: 'How many frames each burst lasts (25 frames is about one second).' },
    burst: { type: 'number', default: 0.65, min: 0, max: 1, step: 0.01, label: 'Clustering', hint: '0 = bursts spread evenly. 1 = a few bunches with long quiet gaps.' },
    seed: { type: 'number', default: 1, min: 0, max: 99999, integer: true, label: 'Seed', hint: 'Change it for another pattern.' },
  },
  summary: (p) => (p.rate <= 0 ? 'never' : `${p.rate} per second · ${p.length} frames`),
  render(ctx) {
    const p = ctx.params;
    if (p.rate <= 0) return { value: 0 };
    const fps = ctx.time.fps;
    const total = Math.max(1, Math.round(ctx.time.loopSeconds * fps));
    const tp: GlitchTimelineParams = { seed: p.seed, rate: p.rate, burst: p.burst, hold: 1, calm: 1, intensity: 1, kinds: [], fps };
    const frame = Math.floor(ctx.time.phase * total + 1e-6) % total;
    return { value: burstAt(frame, total, tp, p.length) ? 1 : 0 };
  },
});
