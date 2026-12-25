import { defineNode } from '../../define';
import { atRest, timing, wrap } from '../../lib/fall/pace';
import { pageSignal } from '../../lib/fall/page-signal';
import type { VisitorValue } from '../../types';
import { sectionProjects } from '../../lib/project-list';
import { listInput } from '../../lib/project-list-port';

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

const falls = (p: Record<string, unknown>): boolean => p.moves !== 'step' && p.moves !== 'look' && p.moves !== 'roam' && p.moves !== 'leaf';
const roam = (p: Record<string, unknown>): boolean => p.moves === 'roam';
const fall = (p: Record<string, unknown>): boolean => p.moves === undefined || p.moves === 'fall';
const drive = (p: Record<string, unknown>): boolean => p.moves === 'drive';
const snaps = (p: Record<string, unknown>): boolean => fall(p) && p.feel === 'momentum' && p.snap === true;

export default defineNode({
  id: 'page-input',
  title: 'Page Input',
  category: 'web',
  description:
    'What a visitor of your web page does, as numbers: how far they have scrolled, in sections, and where the pointer is. In the editor it plays a preview, so the whole picture moves before the page exists.',
  keywords: ['auto scroll', 'endless', 'loop', 'step', 'drive', 'car', 'road', 'steer', 'swipe', 'slideshow', 'carousel', 'scroll', 'website', 'page', 'visitor', 'mouse', 'pointer', 'touch', 'progress', 'section', 'interactive', 'parallax', 'web', 'input'],
  guide: {
    does: 'Turns the scroll and pointer of a web page into numbers you can wire into anything.',
    steps: [
      'Wire Visitor into a page world such as Endless Road or Free Fall: it plays a preview by itself.',
      'For your own picture, wire Progress into Depth Flight and Section into Media Switcher Index.',
      'Set Sections to how many parts your page has. Choose Preview By hand to hold one moment.',
      'Choose Moves: Fall, Step by step, Turn pages, Drive, Fall and steer, Look round or Roam (for Flower Net). Advanced outputs shows single numbers.',
    ],
    seeAlso: ['media-pick', 'depth-flight', 'pointer-trail', 'page'],
  },
  projects: sectionProjects,
  inputs: { list: listInput() },
  outputs: {
    visitor: { type: 'visitor', label: 'Visitor', hint: 'Everything the visitor does, in one wire.' },
    section: { type: 'number', label: 'Section', hint: 'Which part of the page: 0, 1, 2.' },
    progress: { type: 'number', label: 'Progress', hint: 'How far through that part, 0 to 1.' },
    position: { type: 'number', label: 'Position', hint: 'Section and progress in one number, like 1.42.' },
    speed: { type: 'number', label: 'Scroll speed', hint: 'Sections per second, negative going back up.', visibleIf: advOut },
    pointerX: { type: 'number', label: 'Pointer X', hint: 'Left is -1, right is 1.', visibleIf: advOut },
    pointerY: { type: 'number', label: 'Pointer Y', hint: 'Bottom is -1, top is 1.', visibleIf: advOut },
    fingerX: { type: 'number', label: 'Finger X', hint: 'Where the pointer or finger really is, without the weight of Pointer X: -1 to 1.', visibleIf: advOut },
    fingerY: { type: 'number', label: 'Finger Y', hint: 'Where the pointer or finger really is: -1 bottom to 1 top.', visibleIf: advOut },
    pointerSpeed: { type: 'number', label: 'Pointer speed', hint: '0 to 1: how fast the mouse or finger moves.', visibleIf: advOut },
    press: { type: 'number', label: 'Press', hint: '1 while the visitor holds the pointer down.', visibleIf: advOut },
    restTime: { type: 'number', label: 'Rest time', hint: 'Seconds the page has been hanging at the rest point.', visibleIf: advOut },
    open: { type: 'number', label: 'Open', hint: '0 to 1 while a project is open beside the picture.', visibleIf: advOut },
    openItem: { type: 'number', label: 'Open project', hint: 'Which project is open: 0, 1, 2.', visibleIf: advOut },
    hover: { type: 'number', label: 'Hover', hint: 'Which thing in the picture the mouse is over, or -1.', visibleIf: advOut },
    picture: { type: 'number', label: 'Picture number', hint: 'Counts up while a project is open; a click on a small picture sets it.', visibleIf: advOut },
    drag: { type: 'number', label: 'Drag', hint: '-1 to 1: how far the visitor has pulled the picture sideways. Pulling left counts up. Wire it into a Turn.', visibleIf: advOut },
    side: { type: 'number', label: 'Sideways', hint: '0, 1, 2: counts sideways swipes and follows the finger in between.', visibleIf: advOut },
    lane: { type: 'number', label: 'Lane', hint: '-1 left to 1 right: where the visitor has steered. Moves: Drive and Fall and steer set it.', visibleIf: advOut },
    gas: { type: 'number', label: 'Gas', hint: '1 while the visitor holds to go faster.', visibleIf: advOut },
    brake: { type: 'number', label: 'Brake', hint: '1 while the visitor brakes.', visibleIf: advOut },
    taps: { type: 'number', label: 'Taps', hint: 'Counts up by one for each tap on the picture that opened nothing.', visibleIf: advOut },
    tapX: { type: 'number', label: 'Tap X', hint: 'Where the last such tap was: -1 left to 1 right.', visibleIf: advOut },
    tapY: { type: 'number', label: 'Tap Y', hint: 'Where the last such tap was: -1 bottom to 1 top.', visibleIf: advOut },
    tapItem: { type: 'number', label: 'Tapped thing', hint: 'Which thing in the picture was tapped last, or -1.', visibleIf: advOut },
    lookX: { type: 'number', label: 'Look X', hint: '-1 to 1: the view dragged sideways, in moves that look round.', visibleIf: advOut },
    lookY: { type: 'number', label: 'Look Y', hint: '-1 to 1: the view dragged up or down, in moves that look round.', visibleIf: advOut },
    panX: { type: 'number', label: 'Pan X', hint: 'How far the picture is dragged sideways, in window heights.', visibleIf: advOut },
    panY: { type: 'number', label: 'Pan Y', hint: 'How far the picture is dragged up, in window heights.', visibleIf: advOut },
    zoom: { type: 'number', label: 'Zoom', hint: '0 to 1: pinched in (set Two fingers to Zoom). Moves Roam: -0.25 to 2.', visibleIf: advOut },
    grab: { type: 'number', label: 'Grab', hint: 'Moves Roam: the thing pressed or pulled, or -1.', visibleIf: advOut },
    pointing: { type: 'number', label: 'Pointing', hint: 'Moves Roam: 1 while a mouse or finger is on the picture.', visibleIf: advOut },
    watch: { type: 'number', label: 'Watch', hint: '0 to 1 while a moving picture of the picture is being watched where it is.', visibleIf: advOut },
    watchItem: { type: 'number', label: 'Watched project', hint: 'Which project is being watched: 0, 1, 2.', visibleIf: advOut },
    menuView: { type: 'number', label: 'Menu view', hint: 'Which view an open disc menu shows: 0 main, 1 scenes, 2 one scene, 3 credits, 4 playing.', visibleIf: advOut },
    pageOver: { type: 'number', label: 'Page over it', hint: '1 while the list of projects or another page, not a project, lies over the picture.', visibleIf: advOut },
    windowHeight: { type: 'number', label: 'Window height', hint: 'Height of the visitor\u2019s window in page pixels, 0 in the editor. For things drawn the size of the page\u2019s words.', visibleIf: advOut },
  },
  params: {
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
    sections: { type: 'number', hideWhenWired: 'list', default: 3, min: 1, max: 1000, softMax: 30, step: 1, integer: true, label: 'Sections', hint: 'How many parts the page has: one per picture.' },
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
    side: { advanced: true, type: 'number', default: 0, min: -1000, max: 1000, softMin: -6, softMax: 6, step: 0.01, label: 'Sideways', hint: 'By hand: the Sideways count.', visibleIf: (p) => p.preview === 'hand' },
    start: { advanced: true, type: 'number', default: 0.1, min: 0, max: 1000, softMax: 6, step: 0.01, label: 'Preview start', visibleIf: (p) => p.preview !== 'hand' },
    moves: {
      type: 'enum',
      default: 'fall',
      label: 'Moves',
      options: [
        { value: 'fall', label: 'Fall' },
        { value: 'step', label: 'Step by step' },
        { value: 'drive', label: 'Drive' },
        { value: 'steer', label: 'Fall and steer' },
        { value: 'look', label: 'Look round' },
        { value: 'leaf', label: 'Turn pages' },
        { value: 'roam', label: 'Roam' },
      ],
      optionHints: {
        fall: 'The live page drifts by itself and the visitor pushes it on.',
        step: 'The live page waits. One swipe, wheel notch, arrow key or button goes one section on.',
        drive: 'The live page goes forward by itself. Hold for gas, tap or wheel for a boost, drag sideways to steer. Wire Lane into the steering.',
        steer: 'Up and down scrolls like a page, dragging sideways or Left and Right steers and stays. A tap only counts. Wire Lane, Taps and Tap X into Free Fall.',
        leaf: 'The pages of a book: a finger takes a page along, the wheel holds it in the air, the sides and arrow keys turn one. Before the first section and after the last is the shut cover. Down and Watch are told: wire Brake, Watch and Watched project into Pop-up Book.',
        look: 'The live page stays where it is: a drag or the wheel turns and raises the view, arrow keys pick things. Wire Look X and Look Y into the camera.',
        roam: 'A net of things, one open at a time: hover or tap opens, drag pans, turns or pulls, wheel and pinch zoom. Position is -1 while nothing is open. Wire into Flower Net.',
      },
    },
    tour: { visibleIf: roam, type: 'string', default: '', label: 'Show by itself', hint: 'Project numbers, like 2 0 5 (0 = the first): they open one after another until the first touch, and in the editor. Empty = none.' },
    tourEvery: { visibleIf: roam, advanced: true, type: 'number', default: 2.9, min: 0.5, max: 30, softMax: 8, step: 0.1, unit: 's', label: 'Show each for', hint: 'Seconds each stays open.' },
    autoFall: { visibleIf: falls, type: 'number', default: 0.1, min: 0, max: 1, softMax: 0.3, step: 0.005, label: 'Auto fall', hint: 'On the live page: sections per second while nobody touches it. 0 = it waits.' },
    feel: {
      visibleIf: fall,
      type: 'enum',
      default: 'gentle',
      label: 'Feel',
      hint: 'How the live page answers the hand.',
      options: [{ value: 'gentle', label: 'Gentle' }, { value: 'momentum', label: 'Momentum' }],
      optionHints: { gentle: 'Short pushes; keys and taps glide to the next rest point.', momentum: 'Swipes, the wheel, keys and taps throw you on, two fingers pinch, and it coasts back to the creep.' },
    },
    snap: { visibleIf: (p) => fall(p) && p.feel === 'momentum', type: 'bool', default: false, label: 'Snap to section', hint: 'A wheel or swipe carries over several sections and comes to rest on the nearest one.' },
    hold: { visibleIf: (p) => drive(p) || (fall(p) && p.feel === 'momentum'), type: 'number', default: 0, min: 0, max: 1, softMax: 0.3, step: 0.005, label: 'Hold to go on', hint: 'On the live page: sections per second while a finger or the mouse button is held still. 0 = holding only stops the page. With Drive: the gas speed, 0 = about three times Auto fall.' },
    advance: { visibleIf: snaps, type: 'number', default: 0, min: 0, max: 60, softMax: 10, step: 0.1, unit: 's', label: 'Turn by itself', hint: 'On the live page: after this many seconds at rest, one section on. 0 = never.' },
    restAt: { type: 'number', default: 0.5, min: 0, max: 0.9, step: 0.01, label: 'Rest at', hint: 'Progress at which the fall hangs: where your picture is sharp.' },
    rest: { visibleIf: fall, type: 'number', default: 0.72, min: 0, max: 0.95, step: 0.01, label: 'Rest', hint: 'How much the fall slows there. 0 = even speed.' },
    stay: { advanced: true, type: 'bool', default: false, label: 'Open: stay put', hint: 'A project opening beside the picture leaves the page where it is, instead of going to its section.' },
    flick: { advanced: true, type: 'bool', default: false, label: 'Swipe sideways', visibleIf: (p) => p.moves === 'step', hint: 'Only a quick sideways swipe turns the page: a finger dragging on the picture is left to the picture.' },
    sideways: { advanced: true, type: 'bool', default: false, label: 'Sideways counts', visibleIf: (p) => p.moves === 'step', hint: 'A sideways swipe, a sideways wheel, or the Left and Right keys count the Sideways output up or down instead of turning the page.' },
    holdGrabs: { advanced: true, type: 'bool', default: false, label: 'Hold to grab', visibleIf: (p) => p.moves === 'step', hint: 'A finger that rests on a thing in the picture has grabbed it: the page stays until it lifts. A mouse grabs at once.' },
    visit: { advanced: true, type: 'bool', default: false, label: 'Tap goes there', hint: 'A tap on a thing in the picture that belongs to another section, or a mouse resting on it, goes there. A tap on the current one opens it.' },
    loop: { type: 'bool', default: true, label: 'Loop round', hint: 'After the last section comes the first, so the page never ends.' },
    lengths: { advanced: true, type: 'string', default: '', label: 'Section lengths', visibleIf: drive, hint: 'How long each section is compared with the others, like 1.35 1 1. Empty = all the same.' },
    parkAt: { advanced: true, type: 'number', default: -1, min: -1, max: 0.99, step: 0.01, label: 'Park at', visibleIf: drive, hint: 'Progress at which a project that opens is parked. -1 = at Rest at.' },
    tilt: { advanced: true, type: 'bool', default: true, label: 'Phone tilt', visibleIf: (p) => !drive(p), hint: 'Tilting the phone moves Pointer X and Y.' },
    headTurn: { advanced: true, type: 'bool', default: false, label: 'Drag turns view', visibleIf: fall, hint: 'A sideways drag turns Pointer X from where it stands, like pulling the picture, on a quicker spring. A finger no longer points.' },
    upForward: { advanced: true, type: 'bool', default: false, label: 'Up goes forward', visibleIf: fall, hint: 'On the live page the Up arrow goes on and Down goes back.' },
    lookSwipe: { advanced: true, type: 'bool', default: false, label: 'Finger looks round', hint: 'Pointer X and Y follow a finger also while it swipes, and stay where it lifted.' },
    tapOpens: { advanced: true, type: 'bool', default: false, label: 'Tap opens', visibleIf: fall, hint: 'On the live page: a tap on the sharp picture opens its project. Before or after that moment it goes to the next sharp one.' },
    tapFront: { advanced: true, type: 'bool', default: false, label: 'Tap turns to it', hint: 'A tap on a thing that belongs to another section turns to it instead of opening it.' },
    pinch: {
      advanced: true,
      type: 'enum',
      default: 'move',
      label: 'Two fingers',
      options: [{ value: 'move', label: 'Move along' }, { value: 'zoom', label: 'Zoom' }, { value: 'off', label: 'Nothing' }],
      optionHints: { move: 'With Momentum, a pinch moves along the sections.', zoom: 'A pinch, Ctrl and the wheel, or the + and - keys drive the Zoom output.', off: 'A second finger does nothing.' },
    },
    throwDrag: { advanced: true, visibleIf: snaps, type: 'number', default: 2.7, min: 0.1, max: 20, softMax: 8, step: 0.1, label: 'Throw drag', hint: 'How quickly a throw slows down.' },
    throwMost: { advanced: true, visibleIf: snaps, type: 'number', default: 14, min: 1, max: 60, softMax: 30, step: 0.5, label: 'Throw top speed', hint: 'The fastest a throw goes, in sections per second.' },
    throwStiff: { advanced: true, visibleIf: snaps, type: 'number', default: 6, min: 1, max: 20, step: 0.5, label: 'Landing stiffness', hint: 'How firmly it settles on a section.' },
    wheelPush: { advanced: true, visibleIf: snaps, type: 'number', default: 0.034, min: 0.001, max: 0.5, softMax: 0.1, step: 0.001, label: 'Wheel push', hint: 'Speed the wheel gives for each pixel turned.' },
    dragSpan: { advanced: true, visibleIf: snaps, type: 'number', default: 0.28, min: 0.02, max: 4, softMax: 1, step: 0.01, label: 'Drag per section', hint: 'How far a finger drags for one section, in window heights (or widths, see Drag measured in).' },
    dragBy: { advanced: true, visibleIf: snaps, type: 'enum', default: 'height', label: 'Drag measured in', options: [{ value: 'height', label: 'Window height' }, { value: 'width', label: 'Window width' }], optionHints: { width: 'Good for pictures that move sideways. A window wider than 1120 pixels counts as that wide.' } },
    dragAxis: {
      advanced: true,
      visibleIf: snaps,
      type: 'enum',
      default: 'both',
      label: 'Drag direction',
      options: [{ value: 'both', label: 'Both' }, { value: 'up', label: 'Up and down' }, { value: 'locked', label: 'First stroke' }],
      optionHints: { both: 'Up and sideways both move the page.', up: 'Only up and down moves it.', locked: 'The way a stroke starts is the way it counts.' },
    },
    advOut: { type: 'bool', default: false, label: 'Advanced outputs', group: 'Advanced', hint: 'Shows Scroll speed, Pointer X, Pointer Y, Finger X, Finger Y, Pointer speed, Press, Rest time, Open, Open project, Picture number, Hover, Drag, Sideways, Lane, Gas, Brake, Taps, Tap X, Tap Y, Tapped thing, Look X, Look Y, Pan X, Pan Y, Zoom, Grab, Pointing, Watch, Watched project, Menu view, Page over it and Window height.' },
  },
  summary: (p, wired) => (p.preview === 'hand' ? `by hand: ${p.position}` : `${wired?.has('list') ? 'a section per project' : `${p.sections} sections`}, ${p.moves === 'step' ? 'step by step' : p.moves === 'drive' ? 'drive' : p.moves === 'steer' ? 'fall and steer' : p.moves === 'leaf' ? 'turn pages' : p.moves === 'roam' ? 'roam' : 'preview by time'}`),
  render(ctx) {
    const p = ctx.params;
    const read = pageSignal(ctx.host, ctx.time.seconds);
    let s: PageState;
    let side: { open: number; openItem: number; picture: number } | undefined;
    let hover = -1;
    let drag = 0;
    let finger: [number, number] | undefined;
    // what only a visitor does: at rest in the editor
    const hands = { pointerSpeed: 0, lane: 0, gas: 0, brake: 0, taps: 0, tapX: 0, tapY: 0, tapItem: -1, side: 0, lookX: 0, lookY: 0, panX: 0, panY: 0, zoom: 0, menuView: 0, pageOver: 0, windowHeight: 0, grab: -1, pointing: 0, watch: 0, watchItem: 0 };
    if (read('present') > 0.5) {
      const n = Math.max(1, p.sections);
      const at = read('position');
      // wrapped here, so a page that has gone round many times hands on small exact numbers
      // (Roam says what is open: -1 nothing, past the sections a knot)
      // (a book's pages: one before the first and one past the last are its shut covers)
      const position = p.moves === 'roam' ? at : p.moves === 'leaf' ? Math.min(n, Math.max(-1, at)) : p.loop ? wrap(at, n) : Math.min(n - 0.001, Math.max(0, at));
      s = { position, speed: read('speed'), pointerX: read('pointerX'), pointerY: read('pointerY'), press: read('press'), rest: read('rest') };
      side = { open: read('open'), openItem: read('openItem'), picture: read('picture') };
      hover = read('hover');
      drag = read('drag');
      finger = [read('fingerX'), read('fingerY')];
      for (const k of Object.keys(hands) as (keyof typeof hands)[]) hands[k] = read(k);
    } else if (p.moves === 'roam' && p.preview !== 'hand') {
      // (the editor plays Show by itself: nothing open first, then one project after another)
      const tour = String(p.tour ?? '').split(/[\s,;]+/).filter(Boolean).map(Number).filter((n) => Number.isInteger(n) && n >= 0);
      const turn = Math.floor(ctx.time.seconds / Math.max(0.5, p.tourEvery)) % (tour.length + 1);
      s = { position: turn ? tour[turn - 1] : -1, speed: 0, pointerX: 0, pointerY: 0, press: 0, rest: 0 };
    }
    else s = previewState({ preview: p.preview, position: p.position, start: p.start, sections: p.sections, restAt: p.restAt, rest: p.moves === 'step' || p.moves === 'leaf' ? 0.9 : p.moves === 'drive' || p.moves === 'steer' ? 0 : p.rest, phase: p.preview === 'hand' ? 0 : ctx.time.phase, loopSeconds: p.preview === 'hand' ? 0 : ctx.time.loopSeconds });
    if (p.preview === 'hand' && !(read('present') > 0.5)) hands.side = p.side;
    const section = Math.floor(s.position);
    side ??= { open: p.preview === 'hand' ? p.open : 0, openItem: section, picture: p.preview === 'hand' ? p.picture : 0 };
    finger ??= [s.pointerX, s.pointerY];
    const numbers = { ...side, ...hands, hover, drag, fingerX: finger[0], fingerY: finger[1], section, progress: s.position - section, position: s.position, speed: s.speed, pointerX: s.pointerX, pointerY: s.pointerY, press: s.press, restTime: s.rest };
    // where Lane steers (Drive, Fall and steer), the pointer does not aim
    const steers = p.moves === 'drive' || p.moves === 'steer';
    const visitor: VisitorValue = { kind: 'visitor', numbers: { ...numbers, aim: steers ? 0 : s.pointerX, aimPress: steers ? 0 : s.press } };
    return { visitor, ...numbers };
  },
});
