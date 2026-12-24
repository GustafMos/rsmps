import { defineNode } from '../../define';
import { drawNet, madeUp, sheetOf, CELL_W, MAX_CELLS, type CellPic } from '../../lib/flower-net/draw';
import { countsOf, focusOf, hex, layoutOf, netOf, projectsOf, smooth, type Layout, type Net } from '../../lib/flower-net/graph';
import { sceneOf } from '../../lib/flower-net/scene';
import { once } from '../../lib/fall/gpu';
import { loadPic } from '../../lib/gallery/pictures';
import { painted } from '../../lib/tvwall/render';

const num = (v: number, d = 0): number => (Number.isFinite(v) ? v : d);

/** The bud under the mouse: from which one it opened and since when. Eased while time runs on, else at once. */
interface Memory {
  item: number;
  from: number;
  since: number;
  at: number;
  position: number;
  over: number;
  moving: boolean;
}

export default defineNode({
  id: 'flower-net',
  title: 'Flower Net',
  category: 'generate',
  description:
    'Your projects as glass buds tied by striped cords to what they share. The open one springs into a flower of its pictures and the ground takes its colour. Without projects it shows made-up ones.',
  keywords: ['graph', 'network', 'connections', 'mind map', 'buds', 'flower', 'projects', 'portfolio', 'web', 'relations', 'tags', 'map', 'menu'],
  guide: {
    does: 'Shows how your projects belong together, one flower open at a time.',
    steps: [
      'Add it: made-up projects appear. Drag Position to open the next one.',
      'Write your own in Projects, one per line: Name | tags | #colour. Add their pictures to Pictures.',
      'For a web page wire Page Input Position, Hover, Open and Open project, then its picture into a Page.',
    ],
    seeAlso: ['page-input', 'page', 'disc-gallery'],
  },
  inputs: {},
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['position'],
  params: {
    pictures: { type: 'assets', default: [] as string[], accept: 'image-video', batch: false, label: 'Pictures', hint: 'The stills of every project, one project after the other. The first of each is its face.' },
    projects: { type: 'string', multiline: true, default: '', label: 'Projects', hint: 'One line per project: Name | tags, with commas | #colour. Projects with the same tag are tied; the tag names the cord. Colour is optional.' },
    position: { type: 'number', default: 0, min: -100000, max: 100000, softMin: 0, softMax: 12, step: 0.01, label: 'Position', hint: 'Which project is open, 0 = the first. Between two, the flower moves over.' },
    perItem: { advanced: true, type: 'string', default: '', label: 'Per item', hint: 'How many pictures each project has: "3 2 4". One number means all have that many. Empty = shared out evenly.' },
    open: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Open', hint: '1 curls the petals round the edge and the picture gets large.' },
    openItem: { advanced: true, type: 'number', default: 0, min: 0, max: 1000, step: 1, integer: true, label: 'Open picture', hint: 'Which project Open makes large, 0 = the first.' },
    hover: { type: 'number', default: -1, min: -1, max: 1000, step: 1, integer: true, label: 'Hover', hint: 'The project under the mouse, -1 for none. Page Input has it.' },
    pointerX: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Pointer X', hint: 'The eyes follow it and the net turns a little.' },
    pointerY: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Pointer Y' },
    sway: { advanced: true, type: 'number', default: 1, min: 0, max: 2, step: 0.05, label: 'Sway', hint: 'The gentle breathing and turning. 0 holds still.' },
    clear: { advanced: true, type: 'vec2', default: [0.26, 0.24], min: 0, max: 0.6, step: 0.01, unit: 'norm', label: 'Words corner', hint: 'Keeps the names out of the bottom left corner, where the words of a page sit: share of the width and height.' },
    font: { advanced: true, type: 'assets', default: [] as string[], accept: 'font', batch: false, label: 'Font', hint: 'For the names (.woff2 or .ttf).' },
  },
  shownAssets: (p) => (p.pictures as string[] | undefined) ?? [],
  summary: (p) => `${String(p.projects).trim() ? `${String(p.projects).trim().split('\n').length} projects` : 'made-up projects'}, ${(p.pictures as string[]).length || 'made-up'} pictures`,
  async render(ctx) {
    const p = ctx.params;
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    const ids = (p.pictures as string[]).filter(Boolean);
    const text = String(p.projects);
    const projects = projectsOf(text, ids.length);
    const films = projects.length;
    const tall = W / H < 0.85;
    // page units: a page about 900 high, a phone 390 wide
    const k = tall ? W / 390 : H / 900;
    const pw = W / k;
    const ph = H / k;
    const key = `${projects.map((q) => `${q.name}|${q.tags.join(',')}|${q.color}`).join(';')}`;
    const store = once(ctx.gpu, 'flower net layouts', () => new Map<string, { net: Net; layout: Layout }>());
    let made = store.get(`${tall}${key}`);
    if (!made) {
      const net = netOf(projects);
      store.set(`${tall}${key}`, (made = { net, layout: layoutOf(net, tall) }));
      if (store.size > 8) store.delete(store.keys().next().value as string);
    }
    const { net, layout } = made;

    /* which project is open */
    const position = num(p.position);
    let { a, b, t } = focusOf(position, films);
    const over = Math.round(num(p.hover, -1));
    const open = Math.min(1, Math.max(0, num(p.open)));
    const memory = once<Memory>(ctx.gpu, `flower net memory ${ctx.nodeId}`, () => ({ item: -1, from: 0, since: 0, at: -1, position, over: -1, moving: false }));
    const now = ctx.time.seconds;
    const live = now - memory.at > 0 && now - memory.at < 0.25;
    // a newly pointed-at flower opens; one that only stays under a resting mouse does not hold back the page
    if (over !== memory.over) {
      memory.over = over;
      if (over >= 0 && over < films && open === 0 && over !== (memory.item >= 0 ? memory.item : t < 0.5 ? a : b)) Object.assign(memory, { from: memory.item >= 0 ? memory.item : t < 0.5 ? a : b, item: over, since: live ? now : now - 10 });
    }
    // the page's own move takes over when it comes to rest
    if (Math.abs(position - memory.position) > 0.001) Object.assign(memory, { position, moving: true });
    else if (memory.moving) Object.assign(memory, { item: -1, moving: false });
    memory.at = now;
    if (memory.item >= 0) [a, b, t] = [memory.from % films, memory.item, Math.min(1, (now - memory.since) / 0.7)];
    let dive = open;
    if (open > 0) {
      const item = ((Math.round(num(p.openItem)) % films) + films) % films;
      const shown = t < 0.5 ? a : b;
      if (item !== shown) {
        [a, b, t] = [shown, item, Math.min(1, open * 2.5)];
        dive = smooth((open - 0.3) / 0.7);
      }
    }
    const main = t < 0.5 && a !== b ? a : b;

    /* pictures */
    const counts = countsOf(String(p.perItem), films, ids.length);
    const starts: number[] = [];
    counts.reduce((s, c, i) => ((starts[i] = s), s + c), 0);
    const colors = projects.map((q) => hex(q.color));
    // the small pictures only go onto the sheet: taken straight from the host, never held up by a better one
    const asked = once(ctx.gpu, `flower net asked ${ctx.nodeId}`, () => new Set<string>());
    const small = async (id: string) => {
      const info = ctx.host.assetInfo(id);
      if (!info?.width || !info.height) return null;
      let image: { texture: GPUTexture } | null | undefined = info.kind === 'image' && asked.has(id) ? ctx.host.assetFrameNow?.(id, CELL_W) : undefined;
      if (image === undefined) image = await ctx.host.assetFrame(id, info.kind === 'video' && info.duration > 0 ? ctx.time.seconds % info.duration : 0, CELL_W);
      asked.add(id);
      return image ? { tex: image.texture, aspect: info.width / info.height } : null;
    };
    const seconds = () => ctx.time.seconds;
    // at most MAX_CELLS on the sheet: fewer stills each when there are many
    const most = Math.max(1, Math.floor(MAX_CELLS / films));
    const cells: number[][] = [];
    const list: CellPic[] = [];
    let got = '';
    for (let i = 0; i < films; i++) {
      const mine: number[] = [];
      const count = ids.length ? Math.min(counts[i], most) : Math.min(4, most);
      for (let j = 0; j < count && list.length < MAX_CELLS; j++) {
        const id = ids.length ? ids[(starts[i] + j) % ids.length] : null;
        const pic = id ? await small(id) : null;
        // the size is part of it: a tiny picture that arrives first is drawn again when the good one is there
        got += pic ? `${pic.tex.width}.` : '0.';
        mine.push(list.length);
        list.push({ tex: pic?.tex ?? null, aspect: pic?.aspect ?? 1.6, tint: colors[i], seed: i * 5 + j * 2.3 });
      }
      if (!mine.length) {
        mine.push(list.length);
        list.push({ tex: null, aspect: 1.6, tint: colors[i], seed: i * 5 });
        got += '0';
      }
      cells.push(mine);
    }
    const assetKey = ids.map((id) => `${id}.${ctx.host.assetVersion?.(id) ?? 0}`).join(',');
    const sheet = sheetOf(ctx.gpu, ctx.nodeId, `${assetKey}|${got}|${colors.join(',')}|${cells.map((c) => c.length).join('')}`, list);
    const faceId = (i: number) => (ids.length && counts[i] > 0 ? ids[starts[i] % ids.length] : null);
    const aspects = projects.map((_, i) => {
      const info = faceId(i) ? ctx.host.assetInfo(faceId(i)!) : null;
      return info?.width && info.height ? info.width / info.height : 1.6;
    });
    const faces = new Map<number, { tex: GPUTexture; aspect: number }>();
    const face = async (i: number) => {
      const id = faceId(i);
      const large = i === main;
      const pic = id ? (await loadPic(ctx.gpu, ctx.host, id, large, seconds)) ?? (await loadPic(ctx.gpu, ctx.host, id, false, seconds)) : null;
      faces.set(i, pic ?? { tex: madeUp(ctx.gpu, i * 5, colors[i]), aspect: 1.6 });
    };

    /* words, painted by the host (a browser); a run without one has none */
    const fontIds = (p.font as string[]).filter(Boolean);
    const own = fontIds.length ? await ctx.host.fontFamily?.(fontIds) : null;
    const font = own ? `"${own}", sans-serif` : 'sans-serif';
    const word = (value: string, size: number): GPUTexture | null => {
      const raster = ctx.host.rasterizeText?.bind(ctx.host);
      if (!raster || !value) return null;
      const px = Math.max(8, Math.round(size * k));
      return painted(ctx.gpu, `net word ${value}|${font}|${px}`, () => raster({ text: value, font, sizePx: px, weight: own ? 400 : 800, italic: false, align: 'center', lineHeight: 1, maxWidthPx: 0 }));
    };

    const scene = sceneOf({
      net,
      layout,
      W: pw,
      H: ph,
      tall,
      focusA: a,
      focusB: b,
      t,
      open: dive,
      aspects,
      phase: ctx.time.phase,
      loopSeconds: ctx.time.loopSeconds,
      pointer: [Math.max(-1, Math.min(1, num(p.pointerX))), Math.max(-1, Math.min(1, num(p.pointerY)))],
      sway: num(p.sway, 1),
      clear: [num(p.clear[0]), num(p.clear[1])],
      measure: (value, size) => {
        const tex = word(value, size);
        return tex ? tex.width / k : null;
      },
    });
    for (const s of scene.screens) await face(s.film);
    // the pictures of the next one are asked for ahead, so the flower does not open on a blank
    const next = faceId((main + 1) % films);
    if (next && ctx.host.assetFrameNow) await loadPic(ctx.gpu, ctx.host, next, true, seconds);

    const image = drawNet(ctx.gpu, {
      width: W,
      height: H,
      unit: ctx.canvas.unit,
      W: pw,
      H: ph,
      k,
      scene,
      sheet,
      cells,
      colors,
      face: (i) => faces.get(i)!,
      word: (w) => {
        const tex = word(w.text, w.size);
        return tex ? { tex, w: tex.width / k, h: tex.height / k } : null;
      },
      phase: ctx.time.phase,
      loopSeconds: ctx.time.loopSeconds,
    });
    return { image: { ...image, spots: scene.spots.map((s) => ({ ...s, label: projects[s.item].name || `Project ${s.item + 1}` })) } };
  },
});
