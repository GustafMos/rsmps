import { parsePoints } from '../../lib/subject-points';
import { defineNode } from '../../define';
import { lightDevice } from '../../lib/device-class';
import { once } from '../../lib/fall/gpu';
import { drawGallery, spotsOf, visible, type Pic } from '../../lib/gallery/draw';
import { STAGE, fit, frameCount, galleryScene, isTall, mod, stagePanel, stillCounts, stillStart, trailFrame, type GalleryLayout, type GalleryScene, type Panel } from '../../lib/gallery/layout';
import { DEMO_ASPECTS, demoPic, loadPic } from '../../lib/gallery/pictures';
import { colorOf } from '../../lib/rooms/looks';
import { VISITOR_HINT } from '../../lib/visitor';
import { galleryProjects } from '../../lib/project-list';
import { listInput } from '../../lib/project-list-port';

const wall = (p: Record<string, unknown>): boolean => p.layout === 'wall';
const num = (v: number, d = 0): number => (Number.isFinite(v) ? v : d);

/** How far the hovered picture has come up, and since when: eased while time runs on, else at once. */
interface Memory {
  /** The picture on the open stage, the one it is turning from, how far it has turned and how fast. */
  shown: string;
  from: { item: number; k: number } | null;
  now: { item: number; k: number } | null;
  t: number;
  v: number;
  seen: number;
  hover: number;
  lift: number;
  since: number;
  at: number;
}

export default defineNode({
  id: 'disc-gallery',
  title: 'Disc Gallery',
  category: 'generate',
  description:
    'Many pictures at once, as a river, a wall or a ring. Each one is a sharp picture at rest and melts into streaming discs when it moves fast. Without pictures it shows made-up ones.',
  keywords: ['gallery', 'carousel', 'river', 'wall', 'ring', 'many pictures', 'portfolio', 'particles', 'films', 'covers', 'grid', 'endless', 'slideshow', 'web'],
  guide: {
    does: 'Shows all your pictures at once, ready to scroll through and open.',
    steps: [
      'Add it. It shows made-up pictures; add your own to Pictures.',
      'Choose River, Wall or Ring and drag Position.',
      'Wire Page Input Visitor in. On a Page with projects a click opens one.',
    ],
    seeAlso: ['page-input', 'page', 'turning-discs', 'media-pick'],
  },
  projects: galleryProjects,
  visitor: { position: 'position', speed: 'speed', pointerX: 'pointerX', pointerY: 'pointerY', hover: 'hover', open: 'open', openItem: 'openItem', openStill: 'picture' },
  inputs: {
    visitor: { type: 'visitor', label: 'Visitor', hint: VISITOR_HINT },
    list: listInput(),
    backdrop: { type: 'image', label: 'Backdrop', visibleIf: (p) => p.__expanded === true || p.__advanced === true },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['position'],
  params: {
    layout: { type: 'enum', default: 'river', label: 'Layout', options: [{ value: 'river', label: 'River' }, { value: 'wall', label: 'Wall' }, { value: 'ring', label: 'Ring' }] },
    pictures: { type: 'assets', hideWhenWired: 'list', default: [] as string[], accept: 'image-video', batch: false, label: 'Pictures' },
    position: { type: 'number', default: 0, min: -100000, max: 100000, softMin: 0, softMax: 12, step: 0.01, label: 'Position', hint: 'Which picture is in the middle. The wall turns every tile to its next still.' },
    speed: { type: 'number', default: 0, min: -60, max: 60, softMin: -12, softMax: 12, step: 0.1, label: 'Speed', hint: 'How fast it moves: the discs stream and melt.' },
    open: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Open', hint: 'One picture becomes the large one.' },
    openItem: { type: 'number', default: 0, min: 0, max: 100000, softMax: 12, step: 1, integer: true, label: 'Open picture', hint: 'Which one opens: 0 is the first.' },
    hover: { type: 'number', default: -1, min: -1, max: 100000, softMax: 12, step: 1, integer: true, label: 'Hover', hint: 'The picture under the mouse, -1 for none. Page Input has it.' },
    openStill: { advanced: true, type: 'number', default: 0, min: 0, max: 100000, softMax: 12, step: 1, integer: true, label: 'Open still', hint: 'Which still of the open picture shows: 0 is the picture itself. Page Input Picture number counts it up. A change turns the discs.' },
    stills: { type: 'assets', hideWhenWired: 'list', default: [] as string[], accept: 'image-video', batch: false, label: 'Stills', hint: 'More pictures of each one, in one list: the wall turns to them, the ring shows one on its back.' },
    stillsPer: { type: 'number', default: 0, min: 0, max: 100, softMax: 8, step: 1, integer: true, label: 'Stills per picture', hint: '0 = shared out evenly.', visibleIf: (p) => (p.stills as string[])?.length > 0 },
    pointerX: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Pointer X' },
    pointerY: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Pointer Y', hint: 'Tips the ring.' },
    background: { type: 'color', default: colorOf('#d8d4cc'), label: 'Background' },
    room: { type: 'bool', default: true, label: 'Soft room', hint: 'A light middle, a floor and shaded sides.' },
    shadow: { type: 'number', default: 1, min: 0, max: 2, step: 0.05, label: 'Floor shadow', visibleIf: (p) => p.layout === 'ring' },
    discSize: { advanced: true, type: 'number', default: 1, min: 0.4, max: 2.5, step: 0.01, label: 'Disc size' },
    openAt: { advanced: true, type: 'vec2', default: [0.5, 0.5], min: 0, max: 1, step: 0.005, unit: 'norm', label: 'Open: place' },
    openSize: { advanced: true, type: 'vec2', default: [0.8, 0.8], min: 0.1, max: 1, step: 0.005, unit: 'norm', label: 'Open: size' },
    tallAt: { advanced: true, type: 'vec2', default: [0.5, 0.3], min: 0, max: 1, step: 0.005, unit: 'norm', label: 'Tall: open place', hint: 'On a tall picture, such as a phone.' },
    tallSize: { advanced: true, type: 'vec2', default: [0.94, 0.45], min: 0.1, max: 1, step: 0.005, unit: 'norm', label: 'Tall: open size' },
    firstBig: { advanced: true, type: 'bool', default: false, label: 'Big first one', hint: 'The first picture stands larger in the river and the ring.' },
    tile: { advanced: true, type: 'color', default: colorOf('#2b2723'), label: 'Tile colour', hint: 'Behind see-through pictures on the wall.', visibleIf: wall },
    stillCounts: { advanced: true, type: 'string', hideWhenWired: 'list', default: '', label: 'Still counts', hint: 'How many stills each picture has, in order, like 3 4 2.' },
    focus: { advanced: true, type: 'string', hideWhenWired: 'list', multiline: true, default: '', label: 'Subjects', hint: 'Where the subject is in each picture, then in each still, from the left and from the top: 0.53 0.27, 0.22 0.42, - (a dash = the middle). The tiles of the wall crop to it.', visibleIf: wall },
    wallPlan: { advanced: true, type: 'string', multiline: true, default: '', label: 'Wall plan', hint: 'First line: columns rows. Then one line per picture: column row width height, from 0.', visibleIf: wall },
    tallPlan: { advanced: true, type: 'string', multiline: true, default: '', label: 'Tall wall plan', visibleIf: wall },
  },
  shownAssets: (p) => [...((p.pictures as string[] | undefined) ?? []), ...((p.stills as string[] | undefined) ?? [])],
  summary: (p) => `${p.layout}, ${(p.pictures as string[]).length || 'made-up'} pictures`,
  async render(ctx) {
    const p = ctx.params;
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    const ids = p.pictures as string[];
    const more = ids.length ? (p.stills as string[]) : [];
    const n = ids.length || DEMO_ASPECTS.length;
    const aspects = ids.length
      ? ids.map((id) => {
          const info = ctx.host.assetInfo(id);
          return info && info.height ? info.width / info.height : 1;
        })
      : DEMO_ASPECTS;
    const counts = stillCounts(n, more.length, String(p.stillCounts), num(p.stillsPer));
    const position = num(p.position);
    const speed = num(p.speed);
    const open = Math.min(1, Math.max(0, num(p.open)));
    const openItem = mod(Math.round(num(p.openItem)), n);
    const over = num(p.hover, -1) >= 0 && open === 0 ? mod(Math.round(num(p.hover)), n) : -1;

    const memory = once<Memory>(ctx.gpu, `gallery memory ${ctx.nodeId}`, () => ({ shown: '', from: null, now: null, t: 1, v: 0, seen: -1, hover: -1, lift: 0, since: 0, at: -1 }));
    if (over < 0 && memory.lift <= 0) memory.at = ctx.time.seconds;
    else {
      const now = ctx.time.seconds;
      const dt = now - memory.at;
      const live = dt > 0 && dt < 0.25;
      if (over >= 0 && (over !== memory.hover || memory.lift === 0)) Object.assign(memory, { hover: over, since: live || dt === 0 ? now : now - 10, lift: 0 });
      const goal = over >= 0 ? 1 : 0;
      memory.lift = live ? memory.lift + (goal - memory.lift) * (1 - Math.exp(-11 * dt)) : goal;
      if (Math.abs(memory.lift - goal) < 0.004) memory.lift = goal;
      memory.at = now;
    }
    const hover = memory.lift > 0 ? memory.hover : -1;
    const trail = hover >= 0 && counts[hover] > 0 && memory.at - memory.since < 10 ? trailFrame(frameCount(counts[hover]), memory.at - memory.since - 0.1) : 0;

    const tall = isTall(W, H);
    const at = tall ? p.tallAt : p.openAt;
    const size = tall ? p.tallSize : p.openSize;
    const scene: GalleryScene = galleryScene({
      layout: p.layout as GalleryLayout,
      W,
      H,
      aspects,
      stills: counts,
      position,
      speed,
      pointerX: num(p.pointerX),
      pointerY: num(p.pointerY),
      hover,
      lift: memory.lift,
      trail,
      open,
      openItem,
      area: { x: (at[0] - size[0] / 2) * W, y: (at[1] - size[1] / 2) * H, w: size[0] * W, h: size[1] * H },
      firstBig: p.firstBig,
      wallPlan: tall ? p.tallPlan : p.wallPlan,
    });

    // on the open stage a new still (or the next project) comes in by a quarter turn of its discs
    let stage: { a: { item: number; k: number }; b: { item: number; k: number } } | null = null;
    if (open > 0.98) {
      const want = { item: openItem, k: mod(Math.round(num(p.openStill)), 1 + (counts[openItem] ?? 0)) };
      const key = `${want.item}.${want.k}`;
      const dt = ctx.time.seconds - memory.seen;
      const live = dt > 0 && dt < 0.25;
      if (key !== memory.shown) Object.assign(memory, { shown: key, from: memory.now, now: want, t: memory.now && live ? 0 : 1, v: 0 });
      if (!live) memory.t = 1;
      for (let left = Math.min(Math.max(dt, 0), 0.25); left > 1e-6 && memory.t !== 1; left -= 1 / 60) {
        const h = Math.min(left, 1 / 60);
        memory.v += ((1 - memory.t) * 36 - memory.v * 10.2) * h;
        memory.t += memory.v * h;
        if (memory.t > 0.999) memory.t = 1;
      }
      memory.seen = ctx.time.seconds;
      stage = { a: memory.from ?? want, b: want };
      const aspect = aspects[want.item];
      const box = fit(scene.area, aspect);
      scene.hero = null;
      scene.gather = null;
      scene.panels = [...scene.panels.filter((q) => q.item !== openItem), stagePanel(want.item, box, memory.t < 1 ? memory.t : 0)];
      if (memory.t >= 1) stage.a = want;
    } else {
      memory.now = null;
      memory.shown = '';
    }

    // which pictures the panels show
    const seconds = () => ctx.time.seconds;
    const middle = mod(Math.round(position), n);
    const loaded = new Map<string, Pic | null>();
    const subjects = parsePoints(p.focus);
    const get = async (item: number, still: number | null, large: boolean): Promise<Pic | null> => {
      if (!ids.length) return demoPic(ctx.gpu, still === null ? item : item + still + 1);
      const id = still === null ? ids[item] : more[stillStart(counts, item) + still];
      const key = `${id}|${large}`;
      let pic = loaded.get(key);
      if (pic === undefined) loaded.set(key, (pic = await loadPic(ctx.gpu, ctx.host, id, large, seconds)));
      const at = subjects[still === null ? item : n + stillStart(counts, item) + still];
      if (pic && at) return { ...pic, at };
      return pic;
    };
    const anyStills = counts.some((c) => c > 0);
    /** Frame k of an item: itself, then its stills; with none at all, the next picture. */
    const frame = (item: number, k: number, large: boolean): Promise<Pic | null> => {
      if (k === 0) return get(item, null, large);
      if (counts[item] > 0) return get(item, k - 1, large);
      return get(anyStills ? item : mod(item + 1, n), null, large);
    };
    const calm = Math.abs(speed) < 0.3;
    const wanted = (panel: Panel) => calm && (panel.item === hover || (p.layout !== 'wall' && panel.item === middle) || (open > 0 && panel.item === openItem));
    const pics = new Map<Panel, { a: Pic; b: Pic }>();
    for (const panel of visible(scene, W, H)) {
      if (stage && panel.order === STAGE) {
        const a = await frame(stage.a.item, stage.a.k, true);
        const b = await frame(stage.b.item, stage.b.k, true);
        if (a || b) pics.set(panel, { a: (a ?? b)!, b: (b ?? a)! });
        continue;
      }
      const large = wanted(panel);
      const k = Math.floor(panel.turn + 1e-4);
      const behind = panel.back !== null && Math.cos(panel.ry) < 0;
      const a = behind && counts[panel.item] > 0 ? await get(panel.item, 0, large) : await frame(panel.item, panel.frames[0], large);
      const turning = Math.abs(panel.turn - k) > 0.0001;
      const b = turning ? await frame(panel.item, panel.frames[1], large) : a;
      if (a || b) pics.set(panel, { a: (a ?? b)!, b: (b ?? a)! });
    }
    const target = open > 0 && !stage ? await get(openItem, null, true) : null;

    const moving = Math.abs(speed) > 0 || hover >= 0 || scene.panels.some((q) => q.mess > 0 || Math.abs(q.turn - Math.round(q.turn)) > 0.006);
    const cycles = moving ? Math.max(1, Math.round((ctx.time.loopSeconds * 0.5) / (Math.PI * 2))) : 0;
    const angle = moving ? ctx.time.phase * Math.PI * 2 * cycles : 0;
    const [r, g, b] = p.background;
    const image = drawGallery(
      ctx.gpu,
      { width: W, height: H, unit: ctx.canvas.unit },
      scene,
      (panel) => pics.get(panel) ?? null,
      target,
      () => target,
      { discSize: num(p.discSize, 1), background: [r, g, b], room: p.room, backdrop: ctx.in.backdrop ?? null, tile: [p.tile[0], p.tile[1], p.tile[2]], shadow: num(p.shadow, 1), angle, light: lightDevice() },
    );
    return { image: { ...image, spots: spotsOf(scene, W, H) } };
  },
});
