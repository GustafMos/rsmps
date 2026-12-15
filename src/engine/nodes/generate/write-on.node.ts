import { defineNode } from '../../define';
import type { LettersValue } from '../../types';

export default defineNode({
  id: 'write-on',
  title: 'Write On',
  category: 'generate',
  description: 'Makes the letters of a Text appear one after another, like typing. Wire its Letter effects output into a Text node. Needs a Text node to do anything.',
  keywords: ['typewriter', 'typing', 'type on', 'reveal', 'write', 'appear', 'letter by letter', 'word by word', 'kinetic type', 'per character', 'cursor', 'text animation', 'Write-on'],
  guide: {
    does: 'Types your text in, letter by letter (or word by word). It does nothing alone: it hands a Letter effects wire to a Text.',
    steps: [
      'Wire the Letter effects output into the Letter effects socket of a Text node. Press play: the text types itself in.',
      'Speed is how many letters appear each second. Pick "Set by hand" to drag Progress yourself (or wire a number into it).',
      'Choose Letters or Words to decide what appears one at a time. Fade makes each one fade in softly instead of popping.',
      'Turn on Blinking cursor for a typewriter bar. Chain another effect (Letter Offset, Letter Colors) by wiring it into this one\'s Letter effects socket.',
    ],
    seeAlso: ['text', 'letter-offset', 'letter-colors'],
  },
  inputs: { letters: { type: 'letters', label: 'Letter effects' } },
  outputs: { letters: { type: 'letters', label: 'Letter effects' } },
  params: {
    mode: {
      type: 'enum',
      default: 'speed',
      label: 'How',
      options: [
        { value: 'speed', label: 'Types by itself' },
        { value: 'progress', label: 'Set by hand' },
      ],
    },
    speed: { type: 'number', default: 10, min: 0.1, max: 200, softMax: 40, step: 0.1, label: 'Speed', hint: 'How many letters (or words) appear each second.', visibleIf: (p) => p.mode === 'speed' },
    delay: { type: 'number', default: 0, min: 0, max: 60, step: 0.1, unit: 's', label: 'Wait first', hint: 'Seconds before the first letter appears.', visibleIf: (p) => p.mode === 'speed' },
    progress: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Progress', hint: '0 = nothing shown, 1 = all of the text shown. Wire a number to animate it.', visibleIf: (p) => p.mode === 'progress' },
    by: {
      type: 'enum',
      default: 'letter',
      label: 'One at a time',
      options: [
        { value: 'letter', label: 'Letters' },
        { value: 'word', label: 'Words' },
      ],
    },
    soft: { type: 'number', default: 0, min: 0, max: 1, step: 0.05, label: 'Fade', hint: '0 = each letter pops in. Higher = each fades in over a few letters.' },
    cursor: { type: 'bool', default: false, label: 'Blinking cursor', hint: 'A bar after the last letter, like a typewriter.' },
  },
  summary: (p) => (p.mode === 'speed' ? `types in ${p.by === 'word' ? 'word' : 'letter'} by ${p.by === 'word' ? 'word' : 'letter'}, ${+p.speed.toFixed(1)} per second` : `${Math.round(p.progress * 100)}% of the text shown`),
  render(ctx) {
    const p = ctx.params;
    const prev = ctx.in.letters as LettersValue | undefined;
    const out: LettersValue = {
      kind: 'letters',
      effects: [
        ...(prev?.effects ?? []),
        { type: 'write-on', mode: p.mode as 'speed' | 'progress', progress: p.progress, speed: p.speed, seconds: ctx.time.seconds, delay: p.delay, by: p.by as 'letter' | 'word', soft: p.soft, cursor: p.cursor },
      ],
    };
    return { letters: out };
  },
});
