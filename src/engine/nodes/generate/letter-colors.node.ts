import { defineNode } from '../../define';
import type { LettersValue } from '../../types';

export default defineNode({
  id: 'letter-colors',
  title: 'Letter Colors',
  category: 'generate',
  description: 'Colors a Text letter by letter, word by word or line by line: cycle through a list of colors, a gradient across the text, or random picks. Wire its Letter effects output into a Text node.',
  keywords: ['rainbow letters', 'color per letter', 'word colors', 'multicolor text', 'gradient text', 'per character', 'kinetic type', 'text animation', 'colorful words'],
  guide: {
    does: 'Gives each letter, word or line of a Text its own color. It does nothing alone: it hands a Letter effects wire to a Text.',
    steps: [
      'Wire the Letter effects output into the Letter effects socket of a Text node. The letters take the colors of the list.',
      'Edit the Colors list (2 to 6 colors). Leave the Text\'s own Color white, or it tints these.',
      'Color each: Letter, Word or Line. Style: Take turns (cycle the list), Gradient across the text, or Random from the list.',
      'Speed slides the colors along the text; Seed re-rolls Random.',
    ],
    seeAlso: ['text', 'write-on', 'letter-offset'],
  },
  inputs: { letters: { type: 'letters', label: 'Letter effects' } },
  outputs: { letters: { type: 'letters', label: 'Letter effects' } },
  params: {
    colors: { type: 'palette', label: 'Colors', hint: '2 to 6 colors.', default: [[1, 0.35, 0.4], [1, 0.8, 0.25], [0.3, 0.85, 0.6], [0.35, 0.6, 1]] },
    by: {
      type: 'enum',
      default: 'letter',
      label: 'Color each',
      options: [
        { value: 'letter', label: 'Letter' },
        { value: 'word', label: 'Word' },
        { value: 'line', label: 'Line' },
      ],
    },
    mode: {
      type: 'enum',
      default: 'cycle',
      label: 'Style',
      options: [
        { value: 'cycle', label: 'Take turns' },
        { value: 'gradient', label: 'Gradient across the text' },
        { value: 'random', label: 'Random from the list' },
      ],
    },
    speed: { type: 'number', default: 0, min: -20, max: 20, step: 0.1, label: 'Speed', hint: 'How fast the colors slide along the text (0 = still).' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Change it for a different random look.', visibleIf: (p) => p.mode === 'random' },
  },
  summary: (p) => `${p.mode === 'gradient' ? 'gradient across' : p.mode === 'random' ? 'random colors for' : 'colors take turns on'} each ${p.by}`,
  render(ctx) {
    const p = ctx.params;
    const prev = ctx.in.letters as LettersValue | undefined;
    return {
      letters: {
        kind: 'letters',
        effects: [...(prev?.effects ?? []), { type: 'colors', by: p.by as 'letter' | 'word' | 'line', mode: p.mode as 'cycle' | 'gradient' | 'random', colors: p.colors.slice(0, 6) as [number, number, number][], seed: p.seed, speed: p.speed, seconds: ctx.time.seconds }],
      } satisfies LettersValue,
    };
  },
});
