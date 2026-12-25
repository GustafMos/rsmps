import { defineNode } from '../../define';
import { demoPicture } from '../../lib/fall/demo';
import { once } from '../../lib/fall/gpu';
import { pageSignal } from '../../lib/fall/page-signal';
import { bookStep, type BookState } from '../../lib/popup-book/live';
import { PAGE_W, drawBook, type Pic, type SpreadScene, type Words } from '../../lib/popup-book/book';
import { clamp, smooth } from '../../lib/popup-book/mech';
import { DEMO_TEXT, autoSpread, parseSpreads, type SpreadSpec } from '../../lib/popup-book/spreads';
import { copied, trim, written } from '../../lib/popup-book/kept';
import { colorOf } from '../../lib/rooms/looks';
import { VISITOR_HINT } from '../../lib/visitor';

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
      'For a web page wire Page Input Visitor in, set Start page to 1, then its picture into a Page.',
    ],
    seeAlso: ['page-input', 'page', 'disc-gallery'],
  },
  visitor: { position: 'position', pointerX: 'pointerX', pointerY: 'pointerY', hover: 'hover', open: 'watch', openItem: 'watchItem', aside: 'open', pull: 'brake', fingerX: 'fingerX', fingerY: 'fingerY', press: 'press', taps: 'taps', tapX: 'tapX', tapY: 'tapY' },
  inputs: { visitor: { type: 'visitor', label: 'Visitor', hint: VISITOR_HINT } },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['position'],
  // on a live page the paper remembers: springs, the pull tab, spun wheels
  keepsState: true,
  keepsStateAcrossLoop: true,
  params: {
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
    pictures: { type: 'assets', default: [] as string[], accept: 'image-video', batch: false, label: 'Pictures', hint: 'The pictures of every spread, one spread after the other. See-through ones become stickers.' },
    spreads: { type: 'string', multiline: true, default: '', label: 'Spreads', hint: 'A line "spread Title | By | #paper #label #ink dots", then lines like "card picture 2 x=-1.2 z=.3 h=1". Parts: v-fold, card, rider, floating, arch, movie. Empty = made for you.' },
    position: { type: 'number', default: 1, min: -4, max: 1000, softMax: 8, step: 0.01, label: 'Position', hint: '0 is the shut book, whole numbers are spreads.' },
    title: { type: 'string', default: 'Pop-up Book', label: 'Cover title' },
    perItem: { advanced: true, type: 'string', default: '', label: 'Per item', hint: 'How many pictures each spread has: "3 2 4". One number means all have that many. Empty = shared out.' },
    startPage: { advanced: true, type: 'number', default: 0, min: -4, max: 4, step: 1, integer: true, label: 'Start page', hint: 'Added to Position. 1 makes a web page start on the first spread rather than on the cover.' },
    open: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Open', hint: '1 lifts the moving picture and the view goes to it.' },
    openItem: { advanced: true, type: 'number', default: 0, min: 0, max: 1000, step: 1, integer: true, label: 'Open picture', hint: 'Which spread Open looks at, 0 = the first.' },
    hover: { advanced: true, type: 'number', default: -1, min: -1, max: 1000, step: 1, integer: true, label: 'Hover', hint: 'The spread under the mouse, -1 for none.' },
    pointerX: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Pointer X', hint: 'Looks round the table.' },
    pointerY: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Pointer Y' },
    aside: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Move aside', hint: '1 moves the book over (up on a phone) for words that lie on it. Wire Page Input Open.' },
    pull: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Pull tab', hint: 'Live page: 1 pulls the tab of the spread. Wire Page Input Brake (the Down key).' },
    fingerX: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Finger X', hint: 'Live page: with Finger Y and Press the visitor takes hold of tabs and wheels.' },
    fingerY: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Finger Y' },
    press: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Press' },
    taps: { advanced: true, type: 'number', default: 0, min: 0, max: 1000000, softMax: 10, step: 1, integer: true, label: 'Taps', hint: 'Live page: a tapped paper part hops, a tapped tab is pulled. Wire Page Input Taps, Tap X and Tap Y.' },
    tapX: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Tap X' },
    tapY: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Tap Y' },
    coverLine: { advanced: true, type: 'string', multiline: true, default: '', label: 'Cover line', hint: 'Small words under the cover title.' },
    coverPictures: { advanced: true, type: 'assets', default: [] as string[], accept: 'image-video', batch: false, label: 'Cover pictures', hint: 'Up to two cut-outs on the lower half of the cover.' },
    backText: { advanced: true, type: 'string', multiline: true, default: '', label: 'Back cover', hint: 'Words on the back of the shut book.' },
    table: { type: 'color', default: colorOf('#2249d6'), label: 'Table colour' },
    openWord: { advanced: true, type: 'string', default: '', label: 'Page word', hint: 'A small word printed on each right page, like Open.' },
    font: { advanced: true, type: 'assets', default: [] as string[], accept: 'font', batch: false, label: 'Title font', hint: '.woff2 or .ttf.' },
    textFont: { advanced: true, type: 'assets', default: [] as string[], accept: 'font', batch: false, label: 'Text font' },
  },
  shownAssets: (p) => [...((p.pictures as string[] | undefined) ?? []), ...((p.coverPictures as string[] | undefined) ?? [])],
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

    // the largest letters that fit the label in at most two lines ; one long word stays on one line
    const pageWidth = PAGE_W - (width / height < 0.82 ? 74 : 0);
    const heading = (value: string): Words | null => {
      let best: Words | null = null;
      for (const size of [128, 108, 92, 78, 66]) {
        best = word(value, titleFont, size, value.includes(' ') ? pageWidth - 130 : PAGE_W * 2);
        if (!best || (best.w <= pageWidth - 110 && best.h <= size * 2.5)) break;
      }
      return best;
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

    // on a live page the book keeps its state between pictures; in the editor it is a plain function of time
    const read = pageSignal(ctx.host, ctx.time.seconds);
    let live: { state: BookState; dt: number } | null = null;
    if (read('present') > 0.5) {
      const clock = read('clock');
      live = bookStep(ctx.lastState<BookState>()?.state ?? null, { clock, p: position, last, x: num(p.fingerX), y: num(p.fingerY), press: num(p.press), taps: num(p.taps), tapX: num(p.tapX), tapY: num(p.tapY), pull: num(p.pull) > 0.5, aspect: width / height });
    }

    // the spreads that can be seen now
    const shown: SpreadScene[] = [];
    for (let i = Math.max(1, Math.floor(position)); i <= Math.min(specs.length, Math.ceil(position) || 1); i++) {
      const spec = specs[i - 1];
      shown.push({
        spec,
        i,
        pics: await picsOf(i - 1),
        words: { // a year goes under the name
          title: heading(spec.title), by: word(spec.by.replace(/, (\d{4})$/, '\n$1'), textFont, 46, pageWidth - 150), open: word(String(p.openWord), titleFont, 52) },
        titleSmall: word(spec.title, titleFont, 40),
      });
    }
    // the next spread's pictures are asked for ahead, so a page does not turn onto blanks
    if (ids.length && ctx.host.assetFrameNow) await picsOf(Math.min(specs.length - 1, Math.floor(position)));

    const coverIds = (p.coverPictures as string[]).filter(Boolean);
    const coverPics: Pic[] = [];
    for (const id of (coverIds.length ? coverIds : ids.slice(0, 1)).slice(0, 2)) {
      const pic = await picture(id);
      if (pic) coverPics.push(pic);
    }
    const tall = width / height < 0.82;
    const table = p.table;
    const { image, spots, touches } = drawBook(ctx.gpu, {
      width,
      height,
      unit,
      portrait: tall,
      p: position,
      spreads: specs.length,
      open: shown,
      cover: { title: word(String(p.title), titleFont, 128, 0), colors: ['#ee3b24', '#ffd92e', '#2a1030'], line: word(String(p.coverLine), textFont, 36, 0), pics: coverPics },
      back: word(String(p.backText), titleFont, 48, 0),
      aside: clamp(num(p.aside), 0, 1),
      live,
      table: [table[0], table[1], table[2]],
      pointer: [clamp(num(p.pointerX), -1, 1), clamp(num(p.pointerY), -1, 1)],
      phase: ctx.time.phase,
      loopSeconds: ctx.time.loopSeconds,
      openAmount: open,
      hover: num(p.hover, -1) >= 0 && Math.round(num(p.hover)) === Math.round(position) - 1,
    });
    const out = { ...image, spots: spots.map((s) => (s.item < specs.length ? { ...s, label: specs[s.item]?.title || `Spread ${s.item + 1}` } : s)) };
    if (!live) return { image: out };
    live.state.touches = touches;
    return { image: out, state: live.state };
  },
});
