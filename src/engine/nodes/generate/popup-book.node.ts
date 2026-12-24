import { defineNode } from '../../define';
import { demoPicture } from '../../lib/fall/demo';
import { once } from '../../lib/fall/gpu';
import { PAGE_W, drawBook, type Pic, type SpreadScene, type Words } from '../../lib/popup-book/book';
import { clamp, smooth } from '../../lib/popup-book/mech';
import { DEMO_TEXT, autoSpread, parseSpreads, type SpreadSpec } from '../../lib/popup-book/spreads';
import { copied, trim, written } from '../../lib/popup-book/kept';
import { colorOf } from '../../lib/rooms/looks';

const num = (v: number, d = 0): number => (Number.isFinite(v) ? v : d);
const SIDE = 640;
const DEMO_PICS = 3;

/** The spreads to show: the written ones, else one per group of pictures, else the made-up book. */
export function spreadsOf(text: string, pictures: number, counts: number[]): SpreadSpec[] {
  const written = parseSpreads(text);
  if (written.length) return written;
  if (!pictures) return parseSpreads(DEMO_TEXT);
  const n = Math.min(40, counts.length > 1 ? counts.length : Math.max(1, Math.ceil(pictures / (counts[0] || 4))));
  return Array.from({ length: n }, (_, i) => autoSpread(i, '', ''));
}

/** Which pictures belong to each spread: "3 2 4", one number for all, or shared out in order. */
export function shares(text: string, spreads: number, pictures: number): { start: number; count: number }[] {
  const given = text.split(/[\s,]+/).filter(Boolean).map((v) => Math.max(0, Math.round(Number(v)) || 0));
  const each = Math.max(1, Math.round(pictures / Math.max(1, spreads)));
  let start = 0;
  return Array.from({ length: spreads }, (_, i) => {
    const count = given.length > 1 ? (given[i] ?? each) : given[0] || each;
    const out = { start, count };
    start += count;
    return out;
  });
}

export default defineNode({
  id: 'popup-book',
  title: 'Pop-up Book',
  category: 'generate',
  description:
    'A paper book on a table whose pages turn and whose cut-outs rise as each spread opens, with your pictures as cards and stickers and a moving picture. A made-up book shows at once.',
  keywords: ['paper', 'book', 'pages', 'storybook', 'cut-out', 'diorama', 'pop up', 'popup', 'craft', 'portfolio', 'web', 'story', 'cards'],
  guide: {
    does: 'Turns your projects into the spreads of a pop-up book.',
    steps: [
      'Add it: a made-up book appears. Drag Position to turn the pages.',
      'Add files to Pictures, or write Spreads: a line "spread Title | By", then one line per paper part.',
      'For a web page wire Page Input Position, Open and Open project, set Start page to 1, then its picture into a Page.',
    ],
    seeAlso: ['page-input', 'page', 'disc-gallery'],
  },
  inputs: {},
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['position'],
  params: {
    pictures: { type: 'assets', default: [] as string[], accept: 'image-video', batch: false, label: 'Pictures', hint: 'The pictures of every spread, one spread after the other. See-through ones become stickers.' },
    spreads: { type: 'string', multiline: true, default: '', label: 'Spreads', hint: 'A line "spread Title | By | #paper #label #ink dots", then lines like "card picture 2 x=-1.2 z=.3 h=1". Parts: v-fold, card, rider, floating, arch, movie. Empty = made for you.' },
    position: { type: 'number', default: 1, min: 0, max: 1000, softMax: 8, step: 0.01, label: 'Position', hint: '0 is the shut book, whole numbers are spreads.' },
    title: { type: 'string', default: 'Pop-up Book', label: 'Cover title' },
    perItem: { advanced: true, type: 'string', default: '', label: 'Per item', hint: 'How many pictures each spread has: "3 2 4". One number means all have that many. Empty = shared out.' },
    startPage: { advanced: true, type: 'number', default: 0, min: -4, max: 4, step: 1, integer: true, label: 'Start page', hint: 'Added to Position. 1 makes a web page start on the first spread rather than on the cover.' },
    open: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Open', hint: '1 lifts the moving picture and the view goes to it.' },
    openItem: { advanced: true, type: 'number', default: 0, min: 0, max: 1000, step: 1, integer: true, label: 'Open picture', hint: 'Which spread Open looks at, 0 = the first.' },
    hover: { advanced: true, type: 'number', default: -1, min: -1, max: 1000, step: 1, integer: true, label: 'Hover', hint: 'The spread under the mouse, -1 for none.' },
    pointerX: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Pointer X', hint: 'Looks round the table.' },
    pointerY: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Pointer Y' },
    table: { type: 'color', default: colorOf('#2249d6'), label: 'Table colour' },
    openWord: { advanced: true, type: 'string', default: '', label: 'Page word', hint: 'A small word printed on each right page, like Open.' },
    font: { advanced: true, type: 'assets', default: [] as string[], accept: 'font', batch: false, label: 'Title font', hint: '.woff2 or .ttf.' },
    textFont: { advanced: true, type: 'assets', default: [] as string[], accept: 'font', batch: false, label: 'Text font' },
  },
  shownAssets: (p) => (p.pictures as string[] | undefined) ?? [],
  summary: (p) => `${parseSpreads(String(p.spreads)).length || 'made-up'} spreads, ${(p.pictures as string[]).length || 'made-up'} pictures`,
  async render(ctx) {
    const p = ctx.params;
    const { width, height, unit } = ctx.canvas;
    trim(ctx.gpu);
    const ids = (p.pictures as string[]).filter(Boolean);
    const counts = String(p.perItem).split(/[\s,]+/).filter(Boolean).map((v) => Math.max(0, Math.round(Number(v)) || 0));
    const specs = spreadsOf(String(p.spreads), ids.length, counts);
    const split = shares(String(p.perItem), specs.length, ids.length);
    const last = specs.length + 1;
    const open = clamp(num(p.open), 0, 1);
    let position = clamp(num(p.position) + num(p.startPage), 0, last);
    if (open > 0) {
      const to = clamp(Math.round(num(p.openItem)) + 1, 1, specs.length);
      if (Math.abs(position - to) > 0.01) position += (to - position) * smooth(open * 2.5);
    }

    const raster = ctx.host.rasterizeText?.bind(ctx.host);
    const family = async (list: unknown, fallback: string) => {
      const own = (list as string[]).filter(Boolean);
      const name = own.length ? await ctx.host.fontFamily?.(own) : null;
      return name ? { font: `"${name}", ${fallback}`, own: true } : { font: fallback, own: false };
    };
    const titleFont = await family(p.font, 'serif');
    const textFont = await family(p.textFont, 'sans-serif');
    const word = (value: string, f: { font: string; own: boolean }, sizePx: number, box = 0): Words | null => {
      if (!raster || !value) return null;
      const tex = written(ctx.gpu, `book word ${value}|${f.font}|${sizePx}|${box}`, () => raster({ text: value, font: f.font, sizePx, weight: f.own ? 400 : 800, italic: false, align: 'center', lineHeight: 1.02, maxWidthPx: box }));
      return tex ? { tex, w: tex.width, h: tex.height } : null;
    };

    const picture = async (id: string): Promise<Pic | null> => {
      const info = ctx.host.assetInfo(id);
      if (!info?.width || !info.height) return null;
      const moving = info.kind === 'video';
      const image = !moving && ctx.host.assetFrameNow && once(ctx.gpu, `book asked ${ctx.nodeId}`, () => new Set<string>()).has(id) ? ctx.host.assetFrameNow(id, SIDE) : await ctx.host.assetFrame(id, moving && info.duration > 0 ? ctx.time.seconds % info.duration : 0, SIDE);
      once(ctx.gpu, `book asked ${ctx.nodeId}`, () => new Set<string>()).add(id);
      if (!image) return null;
      const key = `${id}|${ctx.host.assetVersion?.(id) ?? 0}|${image.width}${moving ? `|${Math.round(ctx.time.seconds * 30)}` : ''}`;
      return { tex: copied(ctx.gpu, `book pic ${key}`, image), aspect: info.width / info.height, key };
    };
    const demo = (i: number): Pic => {
      const key = `book demo ${i % DEMO_PICS}`;
      return { tex: copied(ctx.gpu, key, demoPicture(ctx.gpu, { width: 640, height: 400, unit }, i % DEMO_PICS)), aspect: 1.6, key };
    };
    const picsOf = async (i: number): Promise<Pic[]> => {
      if (!ids.length) return [0, 1, 2].map((k) => demo(i + k));
      const { start, count } = split[i];
      const out: Pic[] = [];
      for (let k = 0; k < Math.min(count, 8); k++) {
        const pic = await picture(ids[(start + k) % ids.length]);
        if (pic) out.push(pic);
      }
      return out;
    };

    // the spreads that can be seen now
    const shown: SpreadScene[] = [];
    for (let i = Math.max(1, Math.floor(position)); i <= Math.min(specs.length, Math.ceil(position) || 1); i++) {
      const spec = specs[i - 1];
      shown.push({
        spec,
        i,
        pics: await picsOf(i - 1),
        words: { // one long word stays on one line and is made to fit ; a year goes under the name
          title: word(spec.title, titleFont, 84, spec.title.includes(' ') ? PAGE_W - 150 : PAGE_W * 2), by: word(spec.by.replace(/, (\d{4})$/, '\n$1'), textFont, 46, PAGE_W - 140), open: word(String(p.openWord), titleFont, 40) },
        titleSmall: word(spec.title, titleFont, 40),
      });
    }
    // the next spread's pictures are asked for ahead, so a page does not turn onto blanks
    if (ids.length && ctx.host.assetFrameNow) await picsOf(Math.min(specs.length - 1, Math.floor(position)));

    const coverPic = ids.length ? await picture(ids[0]) : null;
    const tall = width / height < 0.82;
    const table = p.table;
    const { image, spots } = drawBook(ctx.gpu, {
      width,
      height,
      unit,
      portrait: tall,
      p: position,
      spreads: specs.length,
      open: shown,
      cover: { title: word(String(p.title), titleFont, 110, PAGE_W - 180), colors: ['#ee3b24', '#ffd92e', '#2a1030'], pic: coverPic },
      table: [table[0], table[1], table[2]],
      pointer: [clamp(num(p.pointerX), -1, 1), clamp(num(p.pointerY), -1, 1)],
      phase: ctx.time.phase,
      loopSeconds: ctx.time.loopSeconds,
      openAmount: open,
      hover: num(p.hover, -1) >= 0 && Math.round(num(p.hover)) === Math.round(position) - 1,
    });
    return { image: { ...image, spots: spots.map((s) => ({ ...s, label: specs[s.item]?.title || `Spread ${s.item + 1}` })) } };
  },
});
