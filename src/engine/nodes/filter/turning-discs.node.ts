import { defineNode } from '../../define';
import { lightDevice } from '../../lib/device-class';
import { stillKey } from '../../lib/still-picture';
import { drawDiscs } from '../../lib/turning-discs';

const tilting = (p: Record<string, unknown>): boolean => p.tilt === true;

export default defineNode({
  id: 'turning-discs',
  title: 'Turning Discs',
  category: 'filter',
  // a new view of the pictures: blending it back over the input would make no sense
  limitable: false,
  description:
    'Two pictures in one cloud of soft discs. Seen from the front it is the first picture, from the side the second, made of the same discs. Progress turns the cloud a quarter turn; at both ends the real picture is sharp.',
  keywords: ['two pictures one cloud', 'anamorphic', 'particles', 'dots', 'points', 'cloud', 'turn', 'rotate', 'morph', 'transition', 'two faces', 'scroll', 'web', '3d', 'sculpture'],
  guide: {
    does: 'Turns one picture into a cloud of discs and back into another picture.',
    steps: [
      'Wire a picture into Picture A. Without Picture B it turns into its own mirror image.',
      'Drag Progress: 0 is A sharp, 1 is B sharp, in between the cloud turns.',
      'Wire Page Input Progress into Progress to turn it by scrolling.',
    ],
    needs: [{ input: 'image', hint: 'Wire the first picture.' }],
    seeAlso: ['media-pick', 'page-input', 'depth-flight'],
  },
  inputs: {
    image: { type: 'image', required: true, label: 'Picture A' },
    next: { type: 'image', label: 'Picture B' },
    behind: { type: 'image', label: 'Behind', visibleIf: (p) => p.__expanded === true || p.__advanced === true },
    pointerX: { type: 'number', label: 'Pointer X', lazy: true, visibleIf: tilting, hint: '-1 left to 1 right.' },
    pointerY: { type: 'number', label: 'Pointer Y', lazy: true, visibleIf: tilting, hint: '-1 bottom to 1 top.' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['progress'],
  params: {
    progress: { type: 'number', default: 0.15, min: 0, max: 1, step: 0.001, label: 'Progress', hint: '0 is A sharp, 1 is B sharp, in between the cloud turns.' },
    discs: { type: 'number', default: 230, min: 40, max: 360, step: 1, integer: true, label: 'Discs', hint: 'Discs across the picture. Phones use at most 178.' },
    discSize: { type: 'number', default: 1, min: 0.4, max: 2.5, step: 0.01, label: 'Disc size' },
    depth: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Depth', hint: 'How strong the perspective is while it turns.' },
    mess: { type: 'number', default: 1, min: 0, max: 1.5, step: 0.01, label: 'Mess', hint: 'How loose the discs get between the two pictures. 0 keeps them on their grid.' },
    size: { type: 'number', default: 0.86, min: 0.1, max: 1.2, step: 0.01, label: 'Picture size', hint: 'Share of the frame the picture fills.' },
    center: { type: 'vec2', default: [0.5, 0.5], min: 0, max: 1, step: 0.01, unit: 'norm', label: 'Position' },
    background: { type: 'color', default: [0.86, 0.85, 0.83, 1], label: 'Background' },
    transparent: { type: 'bool', default: false, label: 'Transparent', hint: 'No background, to lay it over something else.' },
    shadow: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Floor shadow' },
    flyIn: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Fly in', hint: 'Flies into the cloud until the discs are huge and soft.' },
    tallSize: { advanced: true, type: 'number', default: 0.92, min: 0, max: 1.2, step: 0.01, label: 'Tall: size', hint: 'Picture size on a tall screen (a phone). 0 = as Picture size.' },
    tallCenter: { advanced: true, type: 'vec2', default: [0.5, 0.5], min: 0, max: 1, step: 0.01, unit: 'norm', label: 'Tall: position' },
    speed: { type: 'number', default: 0, min: -100, max: 100, step: 0.1, label: 'Scroll speed', hint: 'Wire Page Input Scroll speed: when the page is thrown fast, the discs stretch into flat streaks. 0 = still.' },
    streaks: { advanced: true, type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Streaks', hint: 'How long the streaks get at speed.' },
    fadeFast: { advanced: true, type: 'bool', default: false, label: 'Leave when fast', hint: 'The cloud shrinks away while the page is thrown: for small side pictures.' },
    flat: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Flat discs', hint: '0 = shaded like beads, 1 = plain flat colour.' },
    opens: { advanced: true, type: 'number', default: -1, min: -1, max: 9999, step: 1, integer: true, label: 'Opens project', hint: 'Makes the picture clickable on a live page: wire Page Input Section. -1 = not clickable.' },
    tilt: { type: 'bool', default: false, label: 'Tilt', group: 'Pointer', hint: 'Shows Pointer X and Pointer Y, which turn the cloud a little.' },
  },
  summary: (p, wired) => (wired && !wired.has('image') ? 'Wire a picture into Picture A' : `progress ${Math.round(p.progress * 100)}%`),
  async render(ctx) {
    const p = ctx.params;
    const num = (v: number, d: number) => (Number.isFinite(v) ? v : d);
    const pointer = async (name: 'pointerX' | 'pointerY'): Promise<number> => (p.tilt ? num(Number((await ctx.pull(name)) ?? 0), 0) : 0);
    const lookX = Math.min(1, Math.max(-1, await pointer('pointerX')));
    const lookY = Math.min(1, Math.max(-1, await pointer('pointerY')));
    const [r, g, b, al] = p.background;
    // sections per second: a step or a gentle scroll stays round, a throw streaks
    const thrown = Math.min(1, Math.max(0, (Math.abs(num(p.speed, 0)) - 1.8) / 7));
    const out = drawDiscs(
      ctx.gpu,
      { width: ctx.canvas.width, height: ctx.canvas.height, unit: ctx.canvas.unit },
      ctx.in.image,
      ctx.in.next ?? null,
      { a: stillKey(ctx.in.image) ?? ctx.inputKey?.('image') ?? '', b: (ctx.in.next && stillKey(ctx.in.next)) ?? ctx.inputKey?.('next') ?? '' },
      {
        progress: num(p.progress, 0.15),
        discs: Math.min(num(p.discs, 230), lightDevice() ? 178 : 360),
        discSize: num(p.discSize, 1),
        depth: num(p.depth, 1),
        mess: num(p.mess, 1),
        fly: num(p.flyIn, 0),
        size: num(p.size, 0.86),
        center: p.center,
        tallSize: num(p.tallSize, 0.92),
        tallCenter: p.tallCenter,
        background: [r, g, b, p.transparent ? 0 : al],
        shadow: num(p.shadow, 0),
        lookX,
        lookY,
        streak: p.fadeFast ? 0 : thrown * num(p.streaks, 1),
        away: p.fadeFast ? Math.min(1, thrown * 2.5) : 0,
        flat: num(p.flat, 0),
        opens: Math.round(num(p.opens, -1)),
        phase: ctx.time.phase,
        loopSeconds: ctx.time.loopSeconds,
      },
      ctx.in.behind ?? null,
    );
    return { image: out };
  },
});
