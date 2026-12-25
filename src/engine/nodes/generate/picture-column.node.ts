import { defineNode } from '../../define';
import { drawColumn, shadowReach, type Drawn } from '../../lib/column/draw';
import { TALL_SHAPES, askSide, columnCards, columnGroups, nearest, type Card } from '../../lib/column/layout';
import { demoPicture } from '../../lib/fall/demo';
import { Frame, blit, buildMips, keptTexture, mipCount, once, type Tex } from '../../lib/fall/gpu';
import { pageSignal } from '../../lib/fall/page-signal';
import { mod } from '../../lib/gallery/layout';
import { galleryProjects } from '../../lib/project-list';
import { listInput } from '../../lib/project-list-port';
import { mipped } from '../../lib/rooms/render';
import { parsePoints } from '../../lib/subject-points';
import { VISITOR_HINT } from '../../lib/visitor';
import type { NodeGpu } from '../../types';

const num = (v: number, d = 0): number => (Number.isFinite(v) ? v : d);

/** Seconds a picture takes to come in once it has arrived. */
const FADE = 0.5;

/** What a live page remembers: the pictures it is still waiting for, and how old the ones are that are coming in. */
interface Life {
  waiting: string[];
  age: Record<string, number>;
  seconds: number;
}

/** The made-up column while no pictures are added. */
const DEMO_SHAPES = [1.6, 0.8, 1.5, 1.78, 1, 1.33, 1.45, 0.8, 1.5];
const DEMO_COUNTS = [3, 3, 3];

function demo(gpu: NodeGpu, i: number, look: number, side: number): { tex: Tex; aspect: number } {
  const aspect = DEMO_SHAPES[i % DEMO_SHAPES.length];
  return once(gpu, `column demo ${i} ${side}`, () => {
    const width = Math.round(aspect >= 1 ? side : side * aspect);
    const height = Math.round(width / aspect);
    const image = demoPicture(gpu, { width, height }, look);
    const tex = keptTexture(gpu, width, height, 'rgba8unorm', mipCount(width, height));
    const frame = new Frame(gpu);
    blit(gpu, frame, image.texture, tex);
    buildMips(gpu, frame, tex);
    frame.submit();
    return { tex, aspect };
  });
}

export default defineNode({
  id: 'picture-column',
  title: 'Picture Column',
  category: 'generate',
  description:
    'The pictures of each project as a loose column that scrolls up and down like a magazine page: one group for each project, see-through everywhere else. Without pictures it shows made-up ones.',
  keywords: ['magazine', 'editorial', 'column', 'scroll', 'portfolio', 'spread', 'collage', 'photos', 'layout', 'web', 'page', 'many pictures'],
  guide: {
    does: 'Lays out the pictures of each project like a magazine spread you scroll through.',
    steps: [
      'Add it. It shows made-up pictures; add your own to Pictures or wire a Project List into Projects.',
      'Drag Position: 0 shows the first project, 1 the second.',
      'Wire Page Input Visitor in, then put it over a background with Stack Layers.',
    ],
    seeAlso: ['page-input', 'stack', 'disc-gallery', 'look-slider'],
  },
  projects: galleryProjects,
  visitor: { position: 'position', open: 'open', pointerX: 'pointerX', pointerY: 'pointerY' },
  inputs: {
    visitor: { type: 'visitor', label: 'Visitor', hint: VISITOR_HINT },
    list: listInput(),
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['position'],
  keepsState: true,
  keepsStateAcrossLoop: true,
  params: {
    pictures: { type: 'assets', hideWhenWired: 'list', default: [] as string[], accept: 'image-video', batch: false, label: 'Pictures', hint: 'The main picture of each project.' },
    stills: { type: 'assets', hideWhenWired: 'list', default: [] as string[], accept: 'image-video', batch: false, label: 'Stills', hint: 'More pictures of each one, in one list: they fill the small places.' },
    position: { type: 'number', default: 0, min: -100000, max: 100000, softMin: 0, softMax: 6, step: 0.01, label: 'Position', hint: 'Which group stands in the picture: 0 is the first, 1 the second.' },
    perGroup: { type: 'number', default: 3, min: 1, max: 4, step: 1, integer: true, label: 'Pictures each', hint: 'A project with fewer pictures has fewer places. A tall screen shows three at most.' },
    size: { type: 'number', default: 1, min: 0.3, max: 1.6, step: 0.01, label: 'Size' },
    spacing: { type: 'number', default: 1.25, min: 0.4, max: 4, step: 0.01, label: 'Distance', hint: 'Window heights between two groups.' },
    drift: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Depth drift', hint: 'Small pictures move faster than the big one while scrolling.' },
    shadow: { type: 'number', default: 0.25, min: 0, max: 1, step: 0.01, label: 'Shadow', hint: 'A soft shadow below each picture.' },
    tallShape: { type: 'enum', default: '4:5', label: 'Tall: big picture', options: Object.keys(TALL_SHAPES).map((value) => ({ value, label: value })), hint: 'The shape of the big picture on a tall screen, such as a phone.' },
    mirror: { type: 'bool', default: true, label: 'Mirror every other' },
    loop: { type: 'bool', default: true, label: 'Loop', hint: 'After the last group comes the first again.' },
    open: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Open', hint: 'The column fades and slides up out of the way while a project opens.' },
    pointerX: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Pointer X', hint: 'Shifts the small pictures a little.' },
    pointerY: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Pointer Y' },
    stillCounts: { advanced: true, type: 'string', hideWhenWired: 'list', default: '', label: 'Still counts', hint: 'How many stills each picture has, in order, like 3 4 2.' },
    focus: { advanced: true, type: 'string', hideWhenWired: 'list', multiline: true, default: '', label: 'Subjects', hint: 'Where the subject is in each picture, then in each still, from the left and from the top: 0.53 0.27, 0.22 0.42, - (a dash = the middle). The crop keeps it in view.' },
  },
  shownAssets: (p) => [...((p.pictures as string[] | undefined) ?? []), ...((p.stills as string[] | undefined) ?? [])],
  summary: (p) => `${(p.pictures as string[]).length || 'made-up'} pictures, ${p.perGroup} each`,
  async render(ctx) {
    const p = ctx.params;
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    const ids = (p.pictures as string[]).filter(Boolean);
    const groups = columnGroups(ids, ids.length ? (p.stills as string[]) : [], String(p.stillCounts), num(p.perGroup, 3));
    const counts = ids.length ? groups.map((g) => g.ids.length) : DEMO_COUNTS.map((c) => Math.min(c, Math.max(1, Math.round(num(p.perGroup, 3)))));
    const position = num(p.position);
    const { blur, drop } = shadowReach(W, H);
    const aspects = groups.map((g) => {
      const info = ctx.host.assetInfo(g.ids[0]);
      return info?.width && info.height ? info.width / info.height : 16 / 9;
    });
    const cards = columnCards({
      W, H, counts, aspects, position,
      open: num(p.open), spacing: num(p.spacing, 1.25), drift: num(p.drift), size: num(p.size, 1), tallShape: p.tallShape,
      mirror: p.mirror, loop: p.loop, pointerX: num(p.pointerX), pointerY: num(p.pointerY), margin: blur + drop,
    });
    const subjects = parsePoints(p.focus);

    const read = pageSignal(ctx.host, ctx.time.seconds);
    const present = read('present') > 0.5;
    const last = present ? (ctx.lastState<Life>()?.state ?? null) : null;
    // (a page's clock may wrap with the loop: then one frame's time passes)
    const dt = last ? (ctx.time.seconds > last.seconds ? Math.min(0.1, ctx.time.seconds - last.seconds) : 1 / 60) : 0;
    const waiting = new Set(last?.waiting ?? []);
    const age: Record<string, number> = {};
    for (const [id, a] of Object.entries(last?.age ?? {})) if (a + dt < FADE) age[id] = a + dt;

    const load = async (id: string, card: Card): Promise<{ tex: Tex; aspect: number } | null> => {
      const info = ctx.host.assetInfo(id);
      if (!info || !info.width || !info.height) return null;
      const aspect = info.width / info.height;
      const side = askSide(card.w, card.h, aspect);
      if (info.kind === 'video') {
        const image = await ctx.host.assetFrame(id, info.duration > 0 ? ctx.time.seconds % info.duration : 0, side);
        return image ? { tex: image.texture, aspect } : null;
      }
      // the first picture of a page is waited for; later nothing is, and a picture comes in when it is here
      const image = last && ctx.host.assetFrameNow ? ctx.host.assetFrameNow(id, side) : await ctx.host.assetFrame(id, 0, side);
      return image ? { tex: mipped(ctx.gpu, `asset ${id}|${ctx.host.assetVersion?.(id) ?? 0}|column`, image), aspect } : null;
    };

    const drawn: (Drawn & { card: Card })[] = [];
    for (const card of cards) {
      let pic: { tex: Tex; aspect: number } | null;
      let at: readonly [number, number] = [0.5, 0.45];
      let alpha = card.alpha;
      if (!ids.length) {
        const i = card.group * 3 + card.slot;
        pic = demo(ctx.gpu, i, card.slot + card.group, askSide(card.w, card.h, DEMO_SHAPES[i % DEMO_SHAPES.length]));
      } else {
        const id = groups[card.group].ids[card.slot];
        at = subjects[groups[card.group].points[card.slot]] ?? at;
        pic = await load(id, card);
        if (present) {
          if (!pic) waiting.add(id);
          else if (waiting.delete(id)) age[id] = 0;
          if (id in age) {
            const t = age[id] / FADE;
            alpha *= t * t * (3 - 2 * t);
          }
        }
      }
      if (pic) drawn.push({ x: card.x, y: card.y, w: card.w, h: card.h, tex: pic.tex, aspect: pic.aspect, at, alpha, card });
    }

    const image = drawColumn(ctx.gpu, { width: W, height: H, unit: ctx.canvas.unit }, drawn, Math.min(1, Math.max(0, num(p.shadow))));
    // what can be clicked: the pictures of the group in the picture now
    const here = nearest(position, counts.length, p.loop);
    const spots = drawn
      .filter((d) => d.card.group === here.group && d.card.turn === here.turn && d.card.alpha > 0.5)
      .map(({ x, y, w, h }) => ({ item: mod(here.group, counts.length), quad: [x / W, y / H, (x + w) / W, y / H, (x + w) / W, (y + h) / H, x / W, (y + h) / H] }));
    const state: Life | undefined = present ? { waiting: [...waiting].slice(-64), age, seconds: ctx.time.seconds } : undefined;
    const out = { image: { ...image, spots } };
    return state ? { ...out, state } : out;
  },
});
