import { defineNode } from '../../define';
import { lightDevice } from '../../lib/device-class';
import { stillKey } from '../../lib/still-picture';
import { once } from '../../lib/fall/gpu';
import { mod, stillCounts, stillStart } from '../../lib/gallery/layout';
import { loadPic } from '../../lib/gallery/pictures';
import { drawDiscs, type DiscSettings } from '../../lib/turning-discs';
import type { ImageValue } from '../../types';
import { VISITOR_HINT } from '../../lib/visitor';

const tilting = (p: Record<string, unknown>): boolean => p.tilt === true;
const repels = (p: Record<string, unknown>): boolean => p.repel === true;
const inside = (p: Record<string, unknown>): boolean => p.__expanded === true || p.__advanced === true;

/** How hard the finger pushes (on a spring), and which still stands on the stage, turning from which. */
interface Memory {
  push: number;
  speed: number;
  at: number;
  shown: string;
  from: string;
  t: number;
  v: number;
}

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
      'To turn it by scrolling wire Page Input Progress into Progress. Page Input Visitor adds speed and pointer.',
    ],
    needs: [{ input: 'image', hint: 'Wire the first picture.' }],
    seeAlso: ['media-pick', 'page-input', 'depth-flight'],
  },
  visitor: { speed: 'speed', open: 'open', openItem: 'openItem', picture: 'picture', pointerX: 'pointerX', pointerY: 'pointerY', fingerX: 'fingerX', fingerY: 'fingerY', press: 'press', stir: 'pointerSpeed' },
  inputs: {
    visitor: { type: 'visitor', label: 'Visitor', hint: VISITOR_HINT },
    image: { type: 'image', required: true, label: 'Picture A' },
    next: { type: 'image', label: 'Picture B' },
    behind: { type: 'image', label: 'Behind', visibleIf: (p) => p.__expanded === true || p.__advanced === true },
    pointerX: { type: 'number', label: 'Pointer X', lazy: true, visibleIf: tilting, hint: '-1 left to 1 right.' },
    pointerY: { type: 'number', label: 'Pointer Y', lazy: true, visibleIf: tilting, hint: '-1 bottom to 1 top.' },
    fingerX: { type: 'number', label: 'Finger X', lazy: true, visibleIf: repels, hint: 'Page Input Finger X: -1 left to 1 right.' },
    fingerY: { type: 'number', label: 'Finger Y', lazy: true, visibleIf: repels, hint: 'Page Input Finger Y: -1 bottom to 1 top.' },
    press: { type: 'number', label: 'Press', lazy: true, visibleIf: repels, hint: '1 while a finger is down.' },
    stir: { type: 'number', label: 'Stir', lazy: true, visibleIf: repels, hint: 'How fast the pointer moves, 0 to 1: Page Input Pointer speed.' },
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
    repel: { type: 'bool', default: false, label: 'Finger pushes', group: 'Pointer', hint: 'A finger or the mouse pushes the loose discs apart. Shows Finger X, Finger Y, Press and Stir.' },
    open: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Open', hint: '0 to 1: the cloud goes to the stage and shows the Stills of one picture. Page Input Open.' },
    openItem: { advanced: true, type: 'number', default: 0, min: 0, max: 100000, softMax: 30, step: 1, integer: true, label: 'Open picture', hint: 'Whose Stills: 0 is the first.' },
    picture: { advanced: true, type: 'number', default: 0, min: 0, max: 100000, softMax: 12, step: 1, integer: true, label: 'Open still', hint: 'Which still shows. A change turns the discs. Page Input Picture number.' },
    stills: { advanced: true, type: 'assets', default: [] as string[], accept: 'image-video', batch: false, label: 'Stills', hint: 'The pictures of every project, in one list.' },
    stillCounts: { advanced: true, type: 'string', default: '', label: 'Still counts', hint: 'How many stills each picture has, in order, like 3 4 2.', visibleIf: (p) => (p.stills as string[])?.length > 0 },
    stageAt: { advanced: true, type: 'vec2', default: [0.73, 0.53], min: 0, max: 1, step: 0.005, unit: 'norm', label: 'Open: place' },
    stageSize: { advanced: true, type: 'vec2', default: [0.48, 0.8], min: 0.1, max: 1, step: 0.005, unit: 'norm', label: 'Open: size' },
    tallStageAt: { advanced: true, type: 'vec2', default: [0.5, 0.27], min: 0, max: 1, step: 0.005, unit: 'norm', label: 'Tall: open place' },
    tallStageSize: { advanced: true, type: 'vec2', default: [0.93, 0.37], min: 0.1, max: 1, step: 0.005, unit: 'norm', label: 'Tall: open size' },
    tilt: { type: 'bool', default: false, label: 'Tilt', group: 'Pointer', hint: 'Shows Pointer X and Pointer Y, which turn the cloud a little.' },
  },
  shownAssets: (p) => (p.stills as string[] | undefined) ?? [],
  summary: (p, wired) => (wired && !wired.has('image') ? 'Wire a picture into Picture A' : `progress ${Math.round(p.progress * 100)}%`),
  async render(ctx) {
    const p = ctx.params;
    const num = (v: number, d: number) => (Number.isFinite(v) ? v : d);
    const pointer = async (name: 'pointerX' | 'pointerY'): Promise<number> => (p.tilt ? num(Number((await ctx.pull(name)) ?? 0), 0) : 0);
    const lookX = Math.min(1, Math.max(-1, await pointer('pointerX')));
    const lookY = Math.min(1, Math.max(-1, await pointer('pointerY')));
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    const finger = async (name: 'fingerX' | 'fingerY' | 'press' | 'stir'): Promise<number> => (p.repel ? num(Number((await ctx.pull(name)) ?? 0), 0) : 0);
    const open = Math.min(1, Math.max(0, num(p.open, 0)));
    const memory = once<Memory>(ctx.gpu, `discs memory ${ctx.nodeId}`, () => ({ push: 0, speed: 0, at: -1, shown: '', from: '', t: 1, v: 0 }));
    const dt = ctx.time.seconds - memory.at;
    const live = dt > 0 && dt < 0.25;
    memory.at = ctx.time.seconds;
    // the finger: held it pushes firmly, a moving mouse by its speed, on a spring
    let push: DiscSettings['finger'];
    if (p.repel) {
      const press = await finger('press');
      const stir = await finger('stir');
      const goal = press > 0.5 ? 0.8 : stir > 0.02 ? Math.min(1, 0.45 + stir * 0.6) : 0;
      for (let left = live ? dt : 0; left > 1e-6; left -= 1 / 60) {
        const h = Math.min(left, 1 / 60);
        memory.speed += ((goal - memory.push) * 121 - memory.speed * 9.9) * h;
        memory.push += memory.speed * h;
      }
      if (!live) [memory.push, memory.speed] = [goal, 0];
      push = { x: (((await finger('fingerX')) + 1) / 2) * W, y: ((1 - (await finger('fingerY'))) / 2) * H, push: memory.push };
    }
    // open: the stills of one picture, each new one a quarter turn on from the last
    let a: ImageValue = ctx.in.image!;
    let next: ImageValue | null = ctx.in.next ?? null;
    let progress = num(p.progress, 0.15);
    let keys = { a: stillKey(ctx.in.image!) ?? ctx.inputKey?.('image') ?? '', b: (ctx.in.next && stillKey(ctx.in.next)) ?? ctx.inputKey?.('next') ?? '' };
    let stage: DiscSettings['stage'];
    const stills = p.stills as string[];
    if (open > 0.001 && stills.length) {
      const counts = stillCounts(String(p.stillCounts).split(/[\s,;]+/).filter(Boolean).length || 1, stills.length, String(p.stillCounts), 0);
      const item = mod(Math.round(num(p.openItem, 0)), counts.length);
      const id = stills[stillStart(counts, item) + mod(Math.round(num(p.picture, 0)), Math.max(1, counts[item]))];
      if (id && id !== memory.shown) Object.assign(memory, { from: memory.shown && live ? memory.shown : id, shown: id, t: memory.shown && live ? 0 : 1, v: 0 });
      if (!live) memory.t = 1;
      for (let left = live ? dt : 0; left > 1e-6 && memory.t !== 1; left -= 1 / 60) {
        const h = Math.min(left, 1 / 60);
        memory.v += ((1 - memory.t) * 36 - memory.v * 10.2) * h;
        memory.t += memory.v * h;
        if (memory.t > 0.999) memory.t = 1;
      }
      const seconds = () => ctx.time.seconds;
      const load = async (asset: string): Promise<{ image: ImageValue; key: string } | null> => {
        const pic = asset ? await loadPic(ctx.gpu, ctx.host, asset, true, seconds) : null;
        return pic && { image: { ...ctx.in.image!, texture: pic.tex, width: pic.tex.width, height: pic.tex.height, spots: undefined }, key: `${asset}|${pic.tex.width}` };
      };
      const to = await load(memory.shown);
      const from = memory.t < 1 ? await load(memory.from) : to;
      if (to && from) {
        [a, next, progress, keys] = memory.t < 1 ? [from.image, to.image, memory.t, { a: from.key, b: to.key }] : [to.image, to.image, 0, { a: to.key, b: to.key }];
      } else progress = 0;
      const tall = W < H * 0.85;
      const at = tall ? p.tallStageAt : p.stageAt;
      const size = tall ? p.tallStageSize : p.stageSize;
      stage = { amount: open, x: (at[0] - size[0] / 2) * W, y: (at[1] - size[1] / 2) * H, w: size[0] * W, h: size[1] * H };
    } else memory.shown = '';
    const [r, g, b, al] = p.background;
    // sections per second: a step or a gentle scroll stays round, a throw streaks
    const thrown = Math.min(1, Math.max(0, (Math.abs(num(p.speed, 0)) - 1.8) / 7));
    const out = drawDiscs(
      ctx.gpu,
      { width: W, height: H, unit: ctx.canvas.unit },
      a,
      next,
      keys,
      {
        finger: push,
        stage,
        progress,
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
