import { defineNode } from '../../define';
import type { LettersValue } from '../../types';

export default defineNode({
  id: 'letter-offset',
  title: 'Letter Offset',
  category: 'generate',
  description: 'Moves, turns and resizes each letter of a Text on its own: all the same, random per letter (jitter), or a wave running through the letters. Wire its Letter effects output into a Text node.',
  keywords: ['kinetic type', 'per character', 'jitter', 'wave', 'wobble', 'bounce', 'shake', 'displace letters', 'character displacement', 'random letters', 'text animation'],
  guide: {
    does: 'Moves, turns or resizes every letter of a Text separately. It does nothing alone: it hands a Letter effects wire to a Text.',
    steps: [
      'Wire the Letter effects output into the Letter effects socket of a Text node. The letters now ride up and down in a wave.',
      'Vary by: "A wave through the letters" ripples along the text, "Random per letter" scatters them, "Same for all" shifts the whole text.',
      'Move across, Move down, Turn and Size say how far each letter goes at its most. Size 1 = unchanged.',
      'Wave speed makes it move; for Random, Jitter speed re-rolls the letters that many times a second (0 = they stay put).',
    ],
    seeAlso: ['text', 'write-on', 'letter-colors'],
  },
  inputs: { letters: { type: 'letters', label: 'Letter effects' } },
  outputs: { letters: { type: 'letters', label: 'Letter effects' } },
  params: {
    vary: {
      type: 'enum',
      default: 'wave',
      label: 'Vary by',
      options: [
        { value: 'wave', label: 'A wave through the letters' },
        { value: 'random', label: 'Random per letter' },
        { value: 'same', label: 'Same for all' },
      ],
    },
    x: { type: 'number', default: 0, min: -1000, max: 1000, softMax: 100, step: 1, unit: 'px', label: 'Move across' },
    y: { type: 'number', default: 20, min: -1000, max: 1000, softMax: 100, step: 1, unit: 'px', label: 'Move down', hint: 'Negative moves letters up.' },
    rotate: { type: 'number', default: 0, min: -360, max: 360, step: 1, unit: 'deg', label: 'Turn' },
    scale: { type: 'number', default: 1, min: 0.05, max: 4, step: 0.05, label: 'Size', hint: '1 = unchanged. 1.5 = up to half as big again.' },
    rate: { type: 'number', default: 0.5, min: 0, max: 20, step: 0.1, label: 'Wave speed', hint: 'Waves per second (wave), or how many times a second the letters re-roll (random: 0 = they stay put).', visibleIf: (p) => p.vary !== 'same' },
    waveLength: { type: 'number', default: 8, min: 1, max: 100, step: 1, label: 'Letters per wave', visibleIf: (p) => p.vary === 'wave' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Change it for a different random look.', visibleIf: (p) => p.vary === 'random' },
  },
  summary: (p) => (p.vary === 'wave' ? 'a wave runs through the letters' : p.vary === 'random' ? 'each letter moves at random' : 'every letter moved the same'),
  render(ctx) {
    const p = ctx.params;
    const prev = ctx.in.letters as LettersValue | undefined;
    return {
      letters: {
        kind: 'letters',
        effects: [...(prev?.effects ?? []), { type: 'offset', vary: p.vary as 'same' | 'random' | 'wave', x: p.x, y: p.y, rotate: p.rotate, scale: p.scale, seed: p.seed, rate: p.rate, waveLength: p.waveLength, seconds: ctx.time.seconds }],
      } satisfies LettersValue,
    };
  },
});
