import { defineNode } from '../../define';
import type { RoomValue } from '../../types';
import { pageSignal } from '../../lib/fall/page-signal';
import { drawJourney } from '../../lib/rooms/draw';
import type { RoomState } from '../../lib/rooms/live';
import { lookRoom } from '../../lib/rooms/looks';
import { VISITOR_HINT } from '../../lib/visitor';

/** The rooms flown through while nothing is wired. */
const MADE_UP = [0, 2, 5];
const clamp = (v: number, lo: number, hi: number, d: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

export default defineNode({
  id: 'nested-rooms',
  title: 'Nested Rooms',
  category: 'generate',
  description:
    'A room with a screen in its back wall, and inside the screen the next room, and so on for ever. Position flies you in without a seam: 1 is the second room. Nothing wired shows three made-up rooms.',
  keywords: ['droste', 'infinite room', 'endless', 'recursion', 'tv in tv', 'zoom', 'tunnel', 'fly through', 'screens', 'portal', 'web', 'scroll'],
  guide: {
    does: 'Flies you through rooms that sit inside each other\u2019s screens, for ever.',
    steps: [
      'Add it: three made-up rooms appear. Drag Position to fly into the screen.',
      'Wire Room Sets into Rooms, in the order you want to visit them.',
      'Wire Page Input Visitor in for a web page, or an animated number into Position for a video.',
      'On a web page, wall pictures open their project, the screen flies in, and a tapped figure hops.',
    ],
    seeAlso: ['room-set', 'page-input', 'page'],
  },
  visitor: { position: 'position', speed: 'speed', pointerX: 'pointerX', pointerY: 'pointerY', open: 'open', picture: 'picture', taps: 'taps', tapped: 'tapItem' },
  inputs: { visitor: { type: 'visitor', label: 'Visitor', hint: VISITOR_HINT }, rooms: { type: 'room', multi: true, label: 'Rooms', addLabel: 'Add room' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['position'],
  params: {
    position: { type: 'number', default: 0, min: -100000, max: 100000, softMin: 0, softMax: 3, step: 0.01, label: 'Position', wire: 'basic', hint: 'How many rooms you have flown through. 0.5 is half way into the first screen; it goes round after the last room.' },
    speed: { type: 'number', default: 0, min: -20, max: 20, softMin: -3, softMax: 3, step: 0.05, label: 'Speed', hint: 'Rooms per second: widens the view and draws streaks. Wire Page Input Scroll speed.' },
    pointerX: { type: 'number', default: 0, min: -2, max: 2, softMin: -1, softMax: 1, step: 0.01, label: 'Pointer X', hint: 'Looks left and right.' },
    pointerY: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Pointer Y', hint: 'Looks up and down.' },
    open: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Sit down', hint: '1 sits you in front of the screen of the room you are in.' },
    picture: { type: 'number', default: 0, min: 0, max: 100000, softMax: 8, step: 1, integer: true, label: 'Screen picture', hint: 'Which wall picture that screen shows.' },
    arrive: { type: 'enum', default: 'pop', label: 'Things arrive', options: [{ value: 'pop', label: 'Pop in' }, { value: 'fade', label: 'Fade in' }], hint: 'Fade in: figures, titles and wall pictures come up softly, and fade out as you pass them.' },
    fadeTime: { type: 'number', default: 1.6, min: 0.2, max: 6, step: 0.1, unit: 's', label: 'Fade time', visibleIf: (p) => p.arrive === 'fade', hint: 'How long a thing takes to come up.' },
    glass: { advanced: true, type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Glass' },
    ripple: { advanced: true, type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Ripple', hint: 'The wave just after you pass through the glass.' },
    sway: { advanced: true, type: 'number', default: 1, min: 0, max: 3, step: 0.05, label: 'Sway', hint: 'The camera breathing and the decor moving.' },
    streaks: { advanced: true, type: 'number', default: 1, min: 0, max: 2, step: 0.05, label: 'Streaks', hint: 'Speed lines and colour split.' },
    vignette: { advanced: true, type: 'number', default: 1, min: 0, max: 3, step: 0.05, label: 'Vignette' },
    grain: { advanced: true, type: 'number', default: 1, min: 0, max: 4, step: 0.05, label: 'Grain' },
    angle: { advanced: true, type: 'number', default: 0, min: 0, max: 80, step: 1, label: 'View angle', hint: '0 = the usual one: 40 degrees wide screens, 56 tall ones.' },
    taps: { advanced: true, type: 'number', default: 0, min: 0, max: 1000000, softMax: 10, step: 1, integer: true, label: 'Taps', hint: 'Wire Page Input Taps: a tapped figure hops.' },
    tapped: { advanced: true, type: 'number', default: -1, min: -1, max: 100000000, softMax: 10, step: 1, integer: true, label: 'Tapped thing', hint: 'Wire Page Input Tapped thing.' },
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
  },
  keepsState: true,
  keepsStateAcrossLoop: true,
  summary: (p, wired) => (wired && !wired.has('rooms') ? 'three made-up rooms' : `position ${Math.round(p.position * 100) / 100}`),
  async render(ctx) {
    const p = ctx.params;
    const wired = ((ctx.in.rooms ?? []) as RoomValue[]).filter(Boolean);
    const rooms = wired.length ? wired : MADE_UP.map(lookRoom);
    // on a live page it remembers, for the wave through the glass, the hops and what can be clicked
    const live = pageSignal(ctx.host, ctx.time.seconds)('present') > 0.5;
    const { state, ...image } = await drawJourney(ctx, rooms, {
      live: live ? { last: ctx.lastState<RoomState>()?.state ?? null, taps: clamp(p.taps, 0, 1e9, 0), tapped: clamp(p.tapped, -1, 1e9, -1) } : undefined,
      position: clamp(p.position, -1e6, 1e6, 0),
      speed: clamp(p.speed, -20, 20, 0),
      pointerX: clamp(p.pointerX, -2, 2, 0),
      pointerY: clamp(p.pointerY, -1, 1, 0),
      open: clamp(p.open, 0, 1.06, 0),
      picture: clamp(p.picture, 0, 1e9, 0),
      glass: clamp(p.glass, 0, 2, 1),
      ripple: clamp(p.ripple, 0, 2, 1),
      sway: clamp(p.sway, 0, 3, 1),
      streaks: clamp(p.streaks, 0, 2, 1),
      vignette: clamp(p.vignette, 0, 3, 1),
      grain: clamp(p.grain, 0, 4, 1),
      angle: clamp(p.angle, 0, 80, 0),
      fade: p.arrive === 'fade' ? clamp(p.fadeTime, 0.2, 6, 1.6) : undefined,
    });
    return state ? { image, state } : { image };
  },
});
