/** The parts of Free Fall (lib/part.ts): each holds some of its settings and sends them in on one wire. */
import { definePart } from '../../lib/part';
import type { AnyNodeDef } from '../../types';
import fall from './free-fall.node';

const target = fall as unknown as AnyNodeDef;

const guide = (does: string, set: string): NonNullable<AnyNodeDef['guide']> => ({
  does,
  steps: ['Add it next to a Free Fall, or use the + button under Parts there.', 'Check that Part is wired into the fall\u2019s Parts.', set],
  seeAlso: ['free-fall'],
});

export default [
  definePart(target, {
    id: 'fall-sky',
    title: 'Fall Sky',
    button: 'Sky',
    keys: ['skies', 'clouds', 'confetti', 'lively', 'tunnelPicture'],
    description: 'The sky of a Free Fall: its colours, clouds, confetti and how busy the air is.',
    keywords: ['free fall', 'sky', 'clouds', 'confetti', 'weather', 'colors', 'tunnel', 'full world'],
    guide: guide('Sets the sky of a Free Fall.', 'Write sky names into Skies, or turn Clouds and Confetti.'),
  }),
  definePart(target, {
    id: 'fall-things',
    title: 'Fall Things',
    button: 'Things',
    keys: ['things', 'thingsBy', 'placed'],
    description: 'Your own cut-outs that fly past in a Free Fall, and where they are.',
    keywords: ['free fall', 'things', 'objects', 'cut-outs', 'stickers', 'flying', 'props'],
    guide: guide('Sends your own things past in a Free Fall.', 'Add cut-outs with a see-through background to Things.'),
    summary: (p) => {
      const n = (p.things as string[] | undefined)?.length ?? 0;
      return n ? `${n} things` : 'made-up things: add your own';
    },
  }),
  definePart(target, {
    id: 'fall-title',
    title: 'Fall Title',
    button: 'Title',
    keys: ['intro', 'title', 'tagline', 'titleFont'],
    description: 'The opening of a Free Fall: a huge figure under your title, which shrinks as the fall begins.',
    keywords: ['free fall', 'title', 'opening', 'intro', 'headline', 'name', 'font'],
    guide: guide('Gives a Free Fall an opening with your title.', 'Tick Opening scene, write your Title and turn Fall by itself off on the fall.'),
    summary: (p) => (p.intro === true ? String(p.title ?? '').split('\n')[0] || 'opening scene' : 'tick Opening scene to show it'),
  }),
];
