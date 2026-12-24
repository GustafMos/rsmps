import { defineNode } from '../../define';
import { pageSignal } from '../../lib/fall/page-signal';

const advOut = (p: Record<string, unknown>): boolean => p.advOut === true;

export interface PageState {
  position: number;
  speed: number;
  pointerX: number;
  pointerY: number;
  press: number;
}

/** What the editor plays when there is no live page: everything moves at once and repeats exactly with the loop. Pure. */
export function previewState(s: { preview: string; position: number; start: number; sections: number; phase: number; loopSeconds: number }): PageState {
  if (s.preview === 'hand') return { position: s.position, speed: 0, pointerX: 0, pointerY: 0, press: 0 };
  const n = Math.max(1, Math.round(s.sections));
  const raw = s.start + s.phase * n;
  const position = (((raw % n) + n) % n + 1e-9) % n;
  const a = s.phase * Math.PI * 2;
  return { position, speed: s.loopSeconds > 0 ? n / s.loopSeconds : 0, pointerX: Math.sin(a * 2) * 0.35, pointerY: Math.cos(a) * 0.25, press: 0 };
}

export default defineNode({
  id: 'page-input',
  title: 'Page Input',
  category: 'web',
  description:
    'What a visitor of your web page does, as numbers: how far they have scrolled, in sections, and where the pointer is. In the editor it plays a preview, so the whole picture moves before the page exists.',
  keywords: ['scroll', 'website', 'page', 'visitor', 'mouse', 'pointer', 'touch', 'progress', 'section', 'interactive', 'parallax', 'web', 'input'],
  guide: {
    does: 'Turns the scroll and pointer of a web page into numbers you can wire into anything.',
    steps: [
      'Add it. It plays a preview by itself: Position runs through the sections once per loop.',
      'Wire Progress into Depth Flight, and Section into Media Switcher Index.',
      'Set Sections to how many parts your page has. Choose Preview By hand to hold one moment.',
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
    press: { type: 'number', label: 'Press', hint: '1 while the visitor holds the pointer down.', visibleIf: advOut },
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
    start: { advanced: true, type: 'number', default: 0.1, min: 0, max: 1000, softMax: 6, step: 0.01, label: 'Preview start', visibleIf: (p) => p.preview !== 'hand' },
    advOut: { type: 'bool', default: false, label: 'Advanced outputs', group: 'Advanced', hint: 'Shows Scroll speed, Pointer X, Pointer Y and Press.' },
  },
  summary: (p) => (p.preview === 'hand' ? `by hand: ${p.position}` : `${p.sections} sections, preview by time`),
  render(ctx) {
    const p = ctx.params;
    const read = pageSignal(ctx.host, ctx.time.seconds);
    const s: PageState =
      read('present') > 0.5
        ? { position: Math.max(0, read('position')), speed: read('speed'), pointerX: read('pointerX'), pointerY: read('pointerY'), press: read('press') }
        : previewState({ preview: p.preview, position: p.position, start: p.start, sections: p.sections, phase: p.preview === 'hand' ? 0 : ctx.time.phase, loopSeconds: p.preview === 'hand' ? 0 : ctx.time.loopSeconds });
    const section = Math.floor(s.position);
    return { section, progress: s.position - section, position: s.position, speed: s.speed, pointerX: s.pointerX, pointerY: s.pointerY, press: s.press };
  },
});
