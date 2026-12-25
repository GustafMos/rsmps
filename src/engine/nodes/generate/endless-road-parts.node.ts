/** The parts of Endless Road (lib/part.ts): each holds some of its settings and sends them in on one wire. */
import { definePart } from '../../lib/part';
import type { AnyNodeDef } from '../../types';
import road from './endless-road.node';

const target = road as unknown as AnyNodeDef;

const guide = (does: string, set: string): NonNullable<AnyNodeDef['guide']> => ({
  does,
  steps: ['Add it next to an Endless Road, or use the + button under Parts there.', 'Check that Part is wired into the road\u2019s Parts.', set],
  seeAlso: ['endless-road'],
});

export default [
  definePart(target, {
    id: 'road-landscape',
    title: 'Road Landscape',
    button: 'Landscape',
    keys: ['looks', 'bend', 'scenery', 'stretch', 'lengths'],
    description: 'The land the road of an Endless Road runs through: which landscapes, how much it bends and how much stands beside it.',
    keywords: ['road', 'landscape', 'scenery', 'looks', 'bend', 'curves', 'environment', 'length'],
    guide: guide('Sets the land beside an Endless Road.', 'Write landscape names into Looks, or turn Road bend and Scenery.'),
  }),
  definePart(target, {
    id: 'road-car',
    title: 'Road Car',
    button: 'Car',
    keys: ['car', 'paint', 'plate', 'camera'],
    description: 'The car of an Endless Road: its colour, its number plate and how high you look from.',
    keywords: ['road', 'car', 'vehicle', 'paint', 'color', 'number plate', 'camera height'],
    guide: guide('Sets the car of an Endless Road.', 'Pick Car colour and type a Number plate.'),
  }),
  definePart(target, {
    id: 'road-events',
    title: 'Road Events',
    button: 'Events',
    keys: ['events', 'figures'],
    description: 'Things that happen on an Endless Road, such as tunnels, balloons and ramps, and your own cut-outs for them.',
    keywords: ['road', 'events', 'tunnel', 'balloons', 'ramps', 'train', 'plane', 'cut-outs', 'figures'],
    guide: guide('Makes things happen along an Endless Road.', 'Write one line per project into Events, such as: balloons, ramps.'),
    summary: (p) => (String(p.events ?? '').trim() ? 'events along the road' : 'write events, such as balloons'),
  }),
  definePart(target, {
    id: 'road-signs',
    title: 'Road Signs',
    button: 'Signs',
    keys: ['signsWait', 'font'],
    description: 'The road signs of an Endless Road: their font, and whether they wait for the visitor.',
    keywords: ['road', 'signs', 'font', 'lettering', 'typeface', 'overhead', 'wait'],
    guide: guide('Sets the signs of an Endless Road.', 'Add your font to Sign font, or tick Signs wait.'),
  }),
];
