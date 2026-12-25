import { defineNode } from '../../define';
import type { EnumParam, ParamDef } from '../../types';
import { DECOR_KINDS, TV_FRAMES } from '../../lib/rooms/data';
import { slotValues } from '../../lib/part-merge';
import { partsInput } from '../../lib/part-port';
import { colorOf, DECOR_EMPTY, DECOR_KEYS, DECOR_SLOTS, lookParams, LOOKS, OWN, roomData, roomValue } from '../../lib/rooms/looks';
import { drawFront } from '../../lib/rooms/draw';

const PATTERN_OPTIONS = [
  ['flat', 'Plain'], ['checker', 'Checkers'], ['vstripe', 'Upright stripes'], ['hstripe', 'Level stripes'], ['spiral', 'Spiral'], ['tile', 'Tiles'], ['carpet', 'Carpet'], ['water', 'Water'],
  ['road', 'Road'], ['sky', 'Sky and clouds'], ['stars', 'Night sky'], ['foil', 'Crumpled foil'], ['padded', 'Padded leather'], ['wood', 'Wood planks'], ['glow', 'Glowing'], ['chrome', 'Chrome'],
  ['grass', 'Grass'], ['moon', 'Moon dust'], ['grid', 'Grid lines'], ['rays', 'Sun rays'], ['pixel', 'Pixel blocks'], ['fur', 'Fur'], ['haze', 'Haze'],
].map(([value, label]) => ({ value, label }));
const OPEN = { value: 'none', label: 'Open' };
const SAME = { value: 'same', label: 'Like the walls' };

const first = lookParams(LOOKS[0]) as Record<string, never>;
const color = (id: string, label: string, group: string, more: object = {}): ParamDef => ({ type: 'color', default: first[id] ?? OWN, label, group, ...more });

/** Pattern, two colours and pattern size of one side. */
function side(name: string, what: string, extra: { value: string; label: string }[], basic: boolean, start?: string): Record<string, ParamDef> {
  const pattern: EnumParam = { type: 'enum', default: start ?? (first[`${name}Pattern`] as string), label: what, group: what, options: [...extra, ...PATTERN_OPTIONS], ...(basic ? {} : { advanced: true }) };
  const own = (p: Record<string, unknown>) => p[`${name}Pattern`] !== 'same' && p[`${name}Pattern`] !== 'none';
  const hide = { visibleIf: own, ...(basic ? {} : { advanced: true }) };
  return {
    [`${name}Pattern`]: pattern,
    [`${name}A`]: color(`${name}A`, 'Colour 1', what, { default: first[`${name}A`] ?? first.wallA, ...hide }),
    [`${name}B`]: color(`${name}B`, 'Colour 2', what, { default: first[`${name}B`] ?? first.wallB, ...hide }),
    [`${name}Size`]: { type: 'number', default: (first[`${name}Size`] as number) ?? 1, min: 0.01, max: 40, softMax: 8, step: 0.01, label: 'Pattern size', group: what, visibleIf: own, advanced: true },
  };
}

const used = (p: Record<string, unknown>, i: number) => p[`decor${i}`] !== undefined && p[`decor${i}`] !== 'none';

function decor(): Record<string, ParamDef> {
  const out: Record<string, ParamDef> = {};
  for (let i = 1; i <= DECOR_SLOTS; i++) {
    const shown = (p: Record<string, unknown>) => i === 1 || used(p, i - 1) || used(p, i);
    const own = (p: Record<string, unknown>) => used(p, i);
    out[`decor${i}`] = { type: 'enum', default: (first[`decor${i}`] as string) ?? 'none', label: `Decor ${i}`, group: 'Decor', options: DECOR_KINDS.map(([value, label]) => ({ value, label })), visibleIf: shown, advanced: true };
    for (const [j, k] of ['A', 'B', 'C'].entries()) out[`decor${i}${k}`] = { type: 'color', default: OWN, label: `Decor ${i} colour ${j + 1}`, group: 'Decor', hint: 'No opacity = its own colour.', visibleIf: own, advanced: true };
    out[`decor${i}Amount`] = { type: 'number', default: 1, min: 0, max: 3, step: 0.05, label: `Decor ${i} amount`, group: 'Decor', hint: 'More or fewer of its pieces, where it has many.', visibleIf: own, advanced: true };
  }
  return out;
}

export default defineNode({
  id: 'room-set',
  title: 'Room Set',
  category: 'generate',
  description: 'A little stage set: a room with patterned walls, a screen in the back wall, decor and a title. Wire several into Nested Rooms and fly through them for ever.',
  keywords: ['room', 'set', 'stage', 'diorama', 'tv', 'television', 'interior', 'box', 'scene', 'backdrop', 'droste', 'level'],
  guide: {
    does: 'Builds one room with a screen in its back wall, to fly into.',
    steps: [
      'It shows a made-up room at once. Press one of the Looks for another.',
      'Change the walls, the floor, the screen frame and the title.',
      'Wire Room into Nested Rooms; add more Room Sets for more rooms.',
    ],
    seeAlso: ['nested-rooms'],
  },
  inputs: { parts: partsInput() },
  // several Room Decor parts add up: one slot each
  partValues: (parts) => slotValues(parts, 'room-decor', DECOR_KEYS, DECOR_EMPTY),
  outputs: { image: { type: 'image', label: 'Image' }, room: { type: 'room', label: 'Room' } },
  // the picture is only drawn when something shows it
  skippableOutputs: ['image'],
  defaultPins: ['wallPattern', 'floorPattern', 'tv', 'title'],
  params: {
    ...side('wall', 'Walls', [OPEN], true),
    ...side('floor', 'Floor', [OPEN], true),
    tv: { type: 'enum', default: first.tv as string, label: 'Screen frame', group: 'Screen', options: TV_FRAMES.map(([value, label]) => ({ value, label })) },
    title: { type: 'string', multiline: true, default: first.title as string, label: 'Title', group: 'Title' },
    title2: { type: 'string', default: first.title2 as string, label: 'Second line', group: 'Title' },
    tvColor: { type: 'color', default: OWN, label: 'Frame colour', group: 'Screen', hint: 'No opacity = its own colour.', advanced: true },
    screenSize: { type: 'number', default: 0.4, min: 0.15, max: 0.6, step: 0.01, label: 'Screen size', group: 'Screen', hint: 'Share of the room the screen takes. The next room is that much smaller.', advanced: true },
    screenHeight: { type: 'number', default: 0, min: 0, max: 0.8, step: 0.01, label: 'Screen height', group: 'Screen', hint: 'Height of its middle as a share of the wall. 0 = the usual place.', advanced: true },
    ...side('stand', 'Screen stand', [{ value: 'none', label: 'No stand' }], false, 'none'),
    ...side('ceil', 'Ceiling', [OPEN], false),
    ...side('back', 'Back wall', [SAME, OPEN], false, 'same'),
    ...side('right', 'Right wall', [SAME, OPEN], false, 'same'),
    ...decor(),
    keyColor: color('keyColor', 'Lamp colour', 'Light', { advanced: true }),
    spill: color('spill', 'Screen glow', 'Light', { advanced: true, hint: 'The light this room\u2019s screen colour throws into the room before it.' }),
    ambient: { type: 'number', default: first.ambient as number, min: 0, max: 1.5, step: 0.01, label: 'Room light', group: 'Light', advanced: true },
    fog: color('fog', 'Far colour', 'Light', { advanced: true }),
    titleFont: { type: 'assets', default: [] as string[], accept: 'font', batch: false, label: 'Font files', group: 'Title', hint: 'First the title\u2019s font, then the second line\u2019s (.woff2 or .ttf).', advanced: true },
    titleColor: color('titleColor', 'Title colour', 'Title', { advanced: true }),
    titleShadow: color('titleShadow', 'Shadow colour', 'Title', { advanced: true, hint: 'Also the frame of the screen when you sit in front of it.' }),
    titleGlow: { type: 'bool', default: false, label: 'Glowing title', group: 'Title', advanced: true },
    titleAt: { type: 'enum', default: 'above', label: 'Title place', group: 'Title', options: [{ value: 'above', label: 'Above the screen' }, { value: 'top', label: 'At the top' }, { value: 'floor', label: 'On the floor' }], advanced: true },
    titleForward: { type: 'number', default: 0, min: 0, max: 3, step: 0.05, label: 'Title forward', group: 'Title', hint: 'Brings it out in front of the back wall.', advanced: true },
    pictures: { type: 'assets', default: [] as string[], accept: 'image-video', batch: false, label: 'Wall pictures', group: 'Wall pictures' },
    pictureSpots: { type: 'string', multiline: true, default: '', label: 'Picture spots', group: 'Wall pictures', hint: 'One line each: wall (left, right, back), height 0 to 1, depth 0 to 1, distance from the wall. Empty = one on each side.', advanced: true },
    pictureFirst: { type: 'number', default: 0, min: 0, max: 999, step: 1, integer: true, label: 'First picture', group: 'Wall pictures', advanced: true },
    pictureSize: { type: 'number', default: 0.3, min: 0.05, max: 1, step: 0.01, label: 'Picture size', group: 'Wall pictures', advanced: true },
    pictureFrame: { type: 'color', default: colorOf('#141414'), label: 'Picture frame', group: 'Wall pictures', advanced: true },
    figures: { type: 'assets', default: [] as string[], accept: 'image-video', batch: false, label: 'Figures', group: 'Figures', hint: 'Cut-outs with a see-through background. They stand in the room and turn to you.' },
    figureSpots: { type: 'string', multiline: true, default: '', label: 'Figure spots', group: 'Figures', hint: 'One line each: picture number, x (-1 left to 1 right), depth 0 to 1, height 0 to 1, then if wanted lift 0 to 1 and the words flip, bob, unlit. Empty = placed for you.', advanced: true },
    face: { type: 'assets', default: [] as string[], accept: 'image-video', batch: false, label: 'Big face', group: 'Big face', hint: 'One cut-out face on the back wall with the screen as its mouth.', advanced: true },
    faceWidth: { type: 'number', default: 4.65, min: 1, max: 10, step: 0.05, label: 'Face width', group: 'Big face', hint: 'In screen widths.', advanced: true },
    mouthX: { type: 'number', default: 0.53, min: 0, max: 1, step: 0.001, label: 'Mouth across', group: 'Big face', advanced: true },
    mouthY: { type: 'number', default: 0.62, min: 0, max: 1, step: 0.001, label: 'Mouth down', group: 'Big face', advanced: true },
  },
  summary: (p) => String((p as Record<string, unknown>).title ?? '') || 'room',
  async render(ctx) {
    const room = roomValue(roomData(ctx.params as unknown as Record<string, unknown>));
    if (!ctx.wants('image')) return { room };
    return { room, image: await drawFront(ctx, room) };
  },
});
