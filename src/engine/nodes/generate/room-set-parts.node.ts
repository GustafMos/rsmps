/** The parts of Room Set (lib/part.ts): each holds some of its settings and sends them in on one wire. */
import { definePart } from '../../lib/part';
import { DECOR_KINDS } from '../../lib/rooms/data';
import { DECOR_KEYS } from '../../lib/rooms/looks';
import type { AnyNodeDef, ParamDef } from '../../types';
import room from './room-set.node';

const target = room as unknown as AnyNodeDef;

const guide = (does: string, set: string): NonNullable<AnyNodeDef['guide']> => ({
  does,
  steps: ['Add it next to a Room Set, or use the + button under Parts there.', 'Check that Part is wired into the room\u2019s Parts.', set],
  seeAlso: ['room-set'],
});

const used = (p: Record<string, unknown>): boolean => (p.decor ?? 'none') !== 'none';
const colour = (n: number): Partial<ParamDef> => ({ label: `Colour ${n}`, visibleIf: used });

export default [
  definePart(target, {
    id: 'room-screen',
    title: 'Room Screen',
    button: 'Screen',
    keys: ['tv', 'tvColor', 'screenSize', 'screenHeight', 'standPattern', 'standA', 'standB', 'standSize'],
    description: 'The screen in the back wall of a Room Set: its frame, size, height and the stand under it.',
    keywords: ['room', 'screen', 'tv', 'television', 'frame', 'stand', 'monitor'],
    guide: guide('Sets the screen of a Room Set.', 'Pick a Screen frame.'),
  }),
  definePart(target, {
    id: 'room-title',
    title: 'Room Title',
    button: 'Title',
    keys: ['title', 'title2', 'titleFont', 'titleColor', 'titleShadow', 'titleGlow', 'titleAt', 'titleForward'],
    description: 'The words on the wall of a Room Set: title, second line, font, colours and place.',
    keywords: ['room', 'title', 'words', 'text', 'heading', 'lettering', 'font'],
    guide: guide('Sets the title of a Room Set.', 'Type a Title and a Second line.'),
    summary: (p) => String(p.title ?? '') || 'no title',
  }),
  definePart(target, {
    id: 'room-decor',
    title: 'Room Decor',
    button: 'Decor',
    slots: DECOR_KEYS,
    own: {
      decor: { label: 'Decor', default: 'none' } as Partial<ParamDef>,
      colorA: colour(1),
      colorB: colour(2),
      colorC: colour(3),
      amount: { label: 'Amount', visibleIf: used },
    },
    description: 'One thing standing in a Room Set, such as arches, trees or a planet. Wire in several for several things, up to six.',
    keywords: ['room', 'decor', 'decoration', 'prop', 'furniture', 'arches', 'trees', 'planet'],
    guide: guide('Puts one piece of decor into a Room Set.', 'Pick a Decor; add another node for another piece.'),
    summary: (p) => (used(p) ? (DECOR_KINDS.find(([v]) => v === p.decor)?.[1] ?? 'decor') : 'pick a decor'),
  }),
  definePart(target, {
    id: 'room-pictures',
    title: 'Room Pictures',
    button: 'Pictures',
    keys: ['pictures', 'pictureSpots', 'pictureFirst', 'pictureSize', 'pictureFrame'],
    description: 'Your pictures on the walls of a Room Set: which ones, where they hang, their size and frame.',
    keywords: ['room', 'pictures', 'photos', 'posters', 'gallery', 'wall', 'frame'],
    guide: guide('Hangs pictures in a Room Set.', 'Add pictures to Wall pictures.'),
    summary: (p) => (Array.isArray(p.pictures) && p.pictures.length ? `${p.pictures.length} on the walls` : 'add pictures'),
  }),
  definePart(target, {
    id: 'room-figures',
    title: 'Room Figures',
    button: 'Figures',
    keys: ['figures', 'figureSpots'],
    description: 'Cut-outs standing in a Room Set, turned to you: which ones and where.',
    keywords: ['room', 'figures', 'cut-outs', 'people', 'characters', 'standee'],
    guide: guide('Stands cut-outs in a Room Set.', 'Add cut-outs with a see-through background to Figures.'),
    summary: (p) => (Array.isArray(p.figures) && p.figures.length ? `${p.figures.length} in the room` : 'add cut-outs'),
  }),
  definePart(target, {
    id: 'room-face',
    title: 'Room Face',
    button: 'Face',
    keys: ['face', 'faceWidth', 'mouthX', 'mouthY'],
    description: 'One big cut-out face on the back wall of a Room Set, with the screen as its mouth.',
    keywords: ['room', 'face', 'big face', 'head', 'portrait', 'mouth'],
    guide: guide('Puts a big face on the back wall of a Room Set.', 'Add a cut-out face, then move Mouth across and Mouth down onto the screen.'),
    summary: (p) => (Array.isArray(p.face) && p.face.length ? 'face on the back wall' : 'add a cut-out face'),
  }),
  definePart(target, {
    id: 'room-light',
    title: 'Room Light',
    button: 'Light',
    keys: ['keyColor', 'spill', 'ambient', 'fog'],
    description: 'The light of a Room Set: lamp colour, screen glow, how bright it is and the colour far away.',
    keywords: ['room', 'light', 'lamp', 'glow', 'brightness', 'fog', 'mood'],
    guide: guide('Sets the light of a Room Set.', 'Turn Room light, or pick a Lamp colour.'),
  }),
];
