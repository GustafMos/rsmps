import { defineNode } from '../../define';
import { atRest, timing, wrap } from '../../lib/fall/pace';
import { pageSignal } from '../../lib/fall/page-signal';

const advOut = (p: Record<string, unknown>): boolean => p.advOut === true;

export interface PageState {
  position: number;
  speed: number;
  pointerX: number;
  pointerY: number;
  press: number;
  /** Seconds spent hanging at the rest point. */
  rest: number;
}

/**
 * What the editor plays when there is no live page: every section once per loop, hanging at the rest point like the page does,
 * and repeating exactly with the loop. Pure.
 */
export function previewState(s: { preview: string; position: number; start: number; sections: number; phase: number; loopSeconds: number; restAt?: number; rest?: number }): PageState {
  if (s.preview === 'hand') return { position: s.position, speed: 0, pointerX: 0, pointerY: 0, press: 0, rest: 0 };
  const n = Math.max(1, Math.round(s.sections));
  const pace = { restAt: s.restAt ?? 0.5, rest: s.rest ?? 0 };
  const t = timing(pace);
  // time, counted in sections
  const clock = wrap(Math.floor(s.start) + t.timeAt(wrap(s.start, 1)) + s.phase * n, n);
  const position = wrap(Math.floor(clock + 1e-9) + t.progressAt(wrap(clock + 1e-9, 1)), n);
  const ph = wrap(position, 1);
  const each = s.loopSeconds / n;
  const hanging = atRest(ph, pace) ? Math.max(0, t.timeAt(ph) - t.timeAt(pace.restAt - 0.05)) * each : 0;
  // how much of a section passes per second here
  const speed = each > 0 ? (0.01 / Math.max(1e-6, t.timeAt(Math.min(1, ph + 0.005)) - t.timeAt(Math.max(0, ph - 0.005)))) / each : 0;
  const a = s.phase * Math.PI * 2;
  return { position, speed, pointerX: Math.sin(a * 2) * 0.35, pointerY: Math.cos(a) * 0.25, press: 0, rest: hanging };
}

const falls = (p: Record<string, unknown>): boolean => p.moves !== 'step';

export default defineNode({
  id: 'page-input',
  title: 'Page Input',
  category: 'web',
  description:
    'What a visitor of your web page does, as numbers: how far they have scrolled, in sections, and where the pointer is. In the editor it plays a preview, so the whole picture moves before the page exists.',
  keywords: ['auto scroll', 'endless', 'loop', 'step', 'swipe', 'slideshow', 'carousel', 'scroll', 'website', 'page', 'visitor', 'mouse', 'pointer', 'touch', 'progress', 'section', 'interactive', 'parallax', 'web', 'input'],
  guide: {
    does: 'Turns the scroll and pointer of a web page into numbers you can wire into anything.',
    steps: [
      'Add it. It plays a preview by itself: Position runs through the sections once per loop.',
      'Wire Progress into Depth Flight, and Section into Media Switcher Index.',
      'Set Sections to how many parts your page has. Choose Preview By hand to hold one moment.',
      'Choose Moves: Fall or Step by step. With Projects open Beside on the Page, Advanced outputs has Open to wire.',
    ],
    seeAlso: ['media-pick', 'depth-flight', 'pointer-trail', 'page'],
  },
  inputs: {},
  outputs: {
    section: { type: 'number', label: 'Section', hint: 'Which part of the page: 0, 1, 2.' },
    progress: { type: 'number', label: 'Progress', hint: 'How far through that part, 0 to 1.' },
    position: { type: 'number', label: 'Position', hint: 'Section and progress in one number, like 1.42.' },
    speed: { type: 'number', label: 'Scroll speed', hint: 'Sections per second, negative going back up.', visibleIf: advOut },
    pointerX: { type: 'number', label: 'Pointer X', hint: 'Left is -1, right is 1.', visibleIf: advOut },
    pointerY: { type: 'number', label: 'Pointer Y', hint: 'Bottom is -1, top is 1.', visibleIf: advOut },
    fingerX: { type: 'number', label: 'Finger X', hint: 'Where the pointer or finger really is, without the weight of Pointer X: -1 to 1.', visibleIf: advOut },
    fingerY: { type: 'number', label: 'Finger Y', hint: 'Where the pointer or finger really is: -1 bottom to 1 top.', visibleIf: advOut },
    press: { type: 'number', label: 'Press', hint: '1 while the visitor holds the pointer down.', visibleIf: advOut },
    restTime: { type: 'number', label: 'Rest time', hint: 'Seconds the page has been hanging at the rest point.', visibleIf: advOut },
    open: { type: 'number', label: 'Open', hint: '0 to 1 while a project is open beside the picture.', visibleIf: advOut },
    openItem: { type: 'number', label: 'Open project', hint: 'Which project is open: 0, 1, 2.', visibleIf: advOut },
    hover: { type: 'number', label: 'Hover', hint: 'Which thing in the picture the mouse is over, or -1.', visibleIf: advOut },
    picture: { type: 'number', label: 'Picture number', hint: 'Counts up while a project is open; a click on a small picture sets it.', visibleIf: advOut },
    drag: { type: 'number', label: 'Drag', hint: '-1 to 1: how far the visitor has pulled the picture sideways. Pulling left counts up. Wire it into a Turn.', visibleIf: advOut },
  },
  params: {
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
    sections: { type: 'number', default: 3, min: 1, max: 1000, softMax: 30, step: 1, integer: true, label: 'Sections', hint: 'How many parts the page has: one per picture.' },
    preview: {
      type: 'enum',
      default: 'time',
      label: 'Preview',
      options: [
        { value: 'time', label: 'By time' },
        { value: 'hand', label: 'By hand' },
      ],
      optionHints: { time: 'Runs through all sections once per loop.', hand: 'Holds the Position you set.' },
    },
    position: { type: 'number', default: 0.47, min: 0, max: 1000, softMax: 6, step: 0.01, label: 'Position', visibleIf: (p) => p.preview === 'hand' },
    open: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Open', hint: 'By hand: how far a project is open beside the picture.', visibleIf: (p) => p.preview === 'hand' },
    picture: { advanced: true, type: 'number', default: 0, min: 0, max: 1000, softMax: 12, step: 1, integer: true, label: 'Picture', hint: 'By hand: which picture of the open project shows.', visibleIf: (p) => p.preview === 'hand' },
    start: { advanced: true, type: 'number', default: 0.1, min: 0, max: 1000, softMax: 6, step: 0.01, label: 'Preview start', visibleIf: (p) => p.preview !== 'hand' },
    moves: {
      type: 'enum',
      default: 'fall',
      label: 'Moves',
      options: [
        { value: 'fall', label: 'Fall' },
        { value: 'step', label: 'Step by step' },
      ],
      optionHints: { fall: 'The live page drifts by itself and the visitor pushes it on.', step: 'The live page waits. One swipe, wheel notch, arrow key or button goes one section on.' },
    },
    autoFall: { visibleIf: falls, type: 'number', default: 0.1, min: 0, max: 1, softMax: 0.3, step: 0.005, label: 'Auto fall', hint: 'On the live page: sections per second while nobody touches it. 0 = it waits.' },
    feel: {
      visibleIf: falls,
      type: 'enum',
      default: 'gentle',
      label: 'Feel',
      hint: 'How the live page answers the hand.',
      options: [{ value: 'gentle', label: 'Gentle' }, { value: 'momentum', label: 'Momentum' }],
      optionHints: { gentle: 'Short pushes; keys and taps glide to the next rest point.', momentum: 'Swipes, the wheel, keys and taps throw you on, two fingers pinch, and it coasts back to the creep.' },
    },
    snap: { visibleIf: (p) => falls(p) && p.feel === 'momentum', type: 'bool', default: false, label: 'Snap to section', hint: 'A wheel or swipe carries over several sections and comes to rest on the nearest one.' },
    hold: { visibleIf: (p) => falls(p) && p.feel === 'momentum', type: 'number', default: 0, min: 0, max: 1, softMax: 0.3, step: 0.005, label: 'Hold to go on', hint: 'On the live page: sections per second while a finger or the mouse button is held still. 0 = holding only stops the page.' },
    restAt: { type: 'number', default: 0.5, min: 0, max: 0.9, step: 0.01, label: 'Rest at', hint: 'Progress at which the fall hangs: where your picture is sharp.' },
    rest: { visibleIf: falls, type: 'number', default: 0.72, min: 0, max: 0.95, step: 0.01, label: 'Rest', hint: 'How much the fall slows there. 0 = even speed.' },
    stay: { advanced: true, type: 'bool', default: false, label: 'Open: stay put', hint: 'A project opening beside the picture leaves the page where it is, instead of going to its section.' },
    flick: { advanced: true, type: 'bool', default: false, label: 'Swipe sideways', visibleIf: (p) => p.moves === 'step', hint: 'Only a quick sideways swipe turns the page: a finger dragging on the picture is left to the picture.' },
    visit: { advanced: true, type: 'bool', default: false, label: 'Tap goes there', hint: 'A tap on a thing in the picture that belongs to another section, or a mouse resting on it, goes there. A tap on the current one opens it.' },
    loop: { type: 'bool', default: true, label: 'Loop round', hint: 'After the last section comes the first, so the page never ends.' },
    advOut: { type: 'bool', default: false, label: 'Advanced outputs', group: 'Advanced', hint: 'Shows Scroll speed, Pointer X, Pointer Y, Finger X, Finger Y, Press, Rest time, Open, Open project, Picture number, Hover and Drag.' },
  },
  summary: (p) => (p.preview === 'hand' ? `by hand: ${p.position}` : `${p.sections} sections, ${p.moves === 'step' ? 'step by step' : 'preview by time'}`),
  render(ctx) {
    const p = ctx.params;
    const read = pageSignal(ctx.host, ctx.time.seconds);
    let s: PageState;
    let side: { open: number; openItem: number; picture: number } | undefined;
    let hover = -1;
    let drag = 0;
    let finger: [number, number] | undefined;
    if (read('present') > 0.5) {
      const n = Math.max(1, p.sections);
      const at = read('position');
      // wrapped here, so a page that has gone round many times hands on small exact numbers
      const position = p.loop ? wrap(at, n) : Math.min(n - 0.001, Math.max(0, at));
      s = { position, speed: read('speed'), pointerX: read('pointerX'), pointerY: read('pointerY'), press: read('press'), rest: read('rest') };
      side = { open: read('open'), openItem: read('openItem'), picture: read('picture') };
      hover = read('hover');
      drag = read('drag');
      finger = [read('fingerX'), read('fingerY')];
    } else s = previewState({ preview: p.preview, position: p.position, start: p.start, sections: p.sections, restAt: p.restAt, rest: p.moves === 'step' ? 0.9 : p.rest, phase: p.preview === 'hand' ? 0 : ctx.time.phase, loopSeconds: p.preview === 'hand' ? 0 : ctx.time.loopSeconds });
    const section = Math.floor(s.position);
    side ??= { open: p.preview === 'hand' ? p.open : 0, openItem: section, picture: p.preview === 'hand' ? p.picture : 0 };
    finger ??= [s.pointerX, s.pointerY];
    return { ...side, hover, drag, fingerX: finger[0], fingerY: finger[1], section, progress: s.position - section, position: s.position, speed: s.speed, pointerX: s.pointerX, pointerY: s.pointerY, press: s.press, restTime: s.rest };
  },
});
