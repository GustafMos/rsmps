import { defineNode } from '../../define';
import { demoPic, loadPic } from '../../lib/gallery/pictures';
import { drawFreeFall, madeFigure, type Pic } from '../../lib/freefall/draw';
import { SKIES, skyList } from '../../lib/freefall/looks';
import { fallScene, fallSpots, mod, parsePlaced } from '../../lib/freefall/scene';

const clamp = (v: number, lo: number, hi: number, d = lo) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** Made-up projects while no pictures are added. */
export const DEMO_FALL = ['Night ferry', 'Salt flats', 'Glass orchard', 'Low tide', 'Signal fire', 'Quiet engines'];

export default defineNode({
  id: 'free-fall',
  title: 'Free Fall',
  category: 'generate',
  description:
    'A person falls through a sky of drifting clouds, past stacks of your pictures that break apart when hit. Each project has its own sky colours. Made-up pictures show at once.',
  keywords: ['falling', 'skydive', 'sky', 'clouds', 'collage', 'parachute', 'jump', 'portfolio', 'endless', 'web', 'scroll', 'confetti'],
  guide: {
    does: 'Drops a figure through the sky, past your pictures.',
    steps: [
      'Add it: a made-up figure is already falling. Wire a cut-out of a person into Figure, add your own to Pictures.',
      'For a web page wire Page Input Position into Position and turn Fall by itself off.',
      'Wire Page Input Open, Open project and Hover too: a click on a picture turns to face it.',
    ],
    seeAlso: ['page-input', 'page', 'endless-road', 'disc-gallery'],
  },
  inputs: { figure: { type: 'image', label: 'Figure' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['pictures', 'position', 'open'],
  params: {
    pictures: { type: 'assets', default: [] as string[], accept: 'image-video', batch: false, label: 'Pictures', hint: 'One or more per project, one project after the other.' },
    counts: { type: 'string', default: '', label: 'Per item', hint: 'How many pictures each project has: "3 2 4". One number means all have that many. Empty = one each.' },
    names: { type: 'string', multiline: true, default: '', label: 'Names', hint: 'One line per project: its name, shown under the pointer.' },
    things: { type: 'assets', default: [] as string[], accept: 'image-video', batch: false, label: 'Things', hint: 'Cut-outs with a see-through background that fly past. Empty = made-up ones.' },
    position: { type: 'number', default: 0, min: -100000, max: 100000, softMax: 6, step: 0.01, label: 'Position', wire: 'basic', hint: 'How many projects have gone past. Wire Page Input Position.' },
    drive: { type: 'bool', default: true, label: 'Fall by itself', hint: 'Falls one project length in each loop. Turn off when Position moves it.' },
    speed: { type: 'number', default: 0, min: -60, max: 60, softMax: 3, step: 0.05, label: 'Speed', hint: 'Projects per second: longer streaks, a trail. Wire Page Input Scroll speed.' },
    steer: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Steer', hint: 'Moves the figure left and right. Wire Page Input Pointer X.' },
    kick: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Kick', hint: '1 jolts the figure and shakes the view. Wire Page Input Press: a tap or a held finger does it.' },
    hover: { type: 'number', default: -1, min: -1, max: 1000, step: 1, integer: true, label: 'Hover', hint: 'The project pointed at, 0 = the first, -1 = none. Wire Page Input Hover.' },
    open: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Open', hint: '1 = facing the picture of one project.' },
    openItem: { type: 'number', default: 0, min: 0, max: 1000, step: 1, integer: true, label: 'Open project', hint: 'Which project Open turns to, 0 = the first.' },
    picture: { type: 'number', default: 0, min: 0, max: 100000, softMax: 8, step: 1, integer: true, label: 'Open picture', hint: 'Which picture of the open project is shown.' },
    skies: { type: 'string', multiline: true, default: '', label: 'Skies', hint: `Sky of each project, one name per line, taken in turn. Empty = all. ${SKIES.map((l) => l.name).join(', ')}.` },
    clouds: { type: 'number', default: 1, min: 0, max: 1, step: 0.05, label: 'Clouds' },
    confetti: { type: 'number', default: 1, min: 0, max: 3, step: 0.05, label: 'Confetti' },
    thingsBy: { advanced: true, type: 'string', multiline: true, default: '', label: 'Things by item', hint: 'One line per project: the numbers of the Things that fly past there. Empty = all, 0 = none.' },
    placed: { advanced: true, type: 'string', multiline: true, default: '', label: 'Placed things', hint: 'One per line: thing number, position, across (-5 to 5), back (-3 to 4), height.' },
    openAt: { advanced: true, type: 'vec2', default: [0.7, 0.5], min: 0, max: 1, step: 0.005, unit: 'norm', label: 'Open: place' },
    openSize: { advanced: true, type: 'vec2', default: [0.5, 0.64], min: 0.1, max: 1, step: 0.005, unit: 'norm', label: 'Open: size' },
    tallAt: { advanced: true, type: 'vec2', default: [0.5, 0.24], min: 0, max: 1, step: 0.005, unit: 'norm', label: 'Tall: open place', hint: 'On a tall picture, such as a phone.' },
    tallSize: { advanced: true, type: 'vec2', default: [0.93, 0.36], min: 0.1, max: 1, step: 0.005, unit: 'norm', label: 'Tall: open size' },
  },
  summary: (p) => {
    const n = ((p as Record<string, unknown>).pictures as string[] | undefined)?.length ?? 0;
    return n ? `${n} pictures` : 'made-up pictures: add your own';
  },
  async render(ctx) {
    const p = ctx.params;
    const { width, height, unit } = ctx.canvas;
    const { phase, loopSeconds, seconds } = ctx.time;
    const assets = (p.pictures as string[]).filter(Boolean);
    const names = String(p.names).split('\n').map((s) => s.trim());
    const counts = String(p.counts).split(/[\s,]+/).filter(Boolean).map((v) => clamp(Math.round(Number(v)), 0, 999, 1));
    const each = counts.length === 1 && counts[0] > 0 ? counts[0] : 1;
    const n = !assets.length ? DEMO_FALL.length : counts.length > 1 ? counts.length : Math.ceil(assets.length / each);
    const ofItem = (i: number) => (counts.length > 1 ? counts[i] : each) ?? 0;
    const starts: number[] = [];
    for (let i = 0, at = 0; i < n; i++) {
      starts.push(at);
      at += ofItem(i);
    }
    const frames = (i: number) => (assets.length ? Math.max(1, Math.min(ofItem(i), assets.length - starts[i])) : 3);
    const assetOf = (i: number, k: number) => assets[Math.min(assets.length - 1, starts[i] + mod(k, frames(i)))];
    const aspectOf = (i: number, k: number) => {
      if (!assets.length) return demoPic(ctx.gpu, i + k * 2).aspect;
      const info = ctx.host.assetInfo(assetOf(i, k));
      return info?.width && info.height ? info.width / info.height : 1.5;
    };

    const at = () => seconds;
    const thingIds = (p.things as string[]).filter(Boolean);
    const things: (Pic | null)[] = [];
    for (const id of thingIds) things.push(await loadPic(ctx.gpu, ctx.host, id, false, at));
    /* one line per project: numbers of Things; a lone 0 = none there */
    const thingsBy = String(p.thingsBy).split('\n').map((l) => l.split(/[\s,]+/).filter(Boolean).map((v) => Math.round(Number(v)) - 1));

    const given = ctx.in.figure;
    const figure: Pic = given ? { tex: given.texture, aspect: given.width / given.height } : madeFigure(ctx.gpu);

    const tall = width < height;
    const open = clamp(p.open, 0, 1);
    const fall = fallScene({
      width,
      height,
      count: n,
      skies: skyList(String(p.skies)),
      frames,
      aspect: aspectOf,
      things: things.map((t) => t?.aspect ?? 1),
      thingsAt: (i) => {
        const line = thingsBy[i] ?? [];
        return line.length === 1 && line[0] < 0 ? null : line.filter((v) => v >= 0 && v < thingIds.length);
      },
      placed: parsePlaced(String(p.placed)),
      figureAspect: clamp(figure.aspect, 0.2, 5, 1),
      position: clamp(p.position, -1e5, 1e5, 0),
      speed: clamp(p.speed, -60, 60, 0),
      pointerX: clamp(p.steer, -1, 1, 0),
      kick: clamp(p.kick, 0, 1, 0),
      fall: p.drive,
      open,
      openItem: clamp(p.openItem, 0, 1000, 0),
      openAt: (tall ? p.tallAt : p.openAt) as [number, number],
      openSize: (tall ? p.tallSize : p.openSize) as [number, number],
      clouds: clamp(p.clouds, 0, 1, 1),
      confetti: clamp(p.confetti, 0, 3, 1),
      phase,
      loopSeconds,
    });

    const picture = async (item: number, k: number, large: boolean): Promise<Pic | null> => {
      if (!assets.length) return demoPic(ctx.gpu, item + k * 2);
      const id = assetOf(item, k);
      return (await loadPic(ctx.gpu, ctx.host, id, large, at)) ?? (large ? loadPic(ctx.gpu, ctx.host, id, false, at) : null);
    };
    const hover = Math.round(clamp(p.hover, -1, 1000, -1));
    // the front picture just ahead is the sharp one
    const nearest = fall.screens.filter((s) => s.k === 0 && s.rel > 1).sort((a, b) => a.rel - b.rel)[0];
    const screens: ({ pic: Pic; bright: number } | null)[] = [];
    for (const s of fall.screens) {
      const k = s.opened ? Math.round(clamp(p.picture, 0, 1e5, 0)) : s.k;
      const pic = await picture(s.item, k, s.opened || s === nearest);
      screens.push(pic ? { pic, bright: s.item === hover && open < 0.5 ? 1.14 : 1 } : null);
    }

    const image = drawFreeFall(ctx.gpu, { width, height, unit, fall, screens, figure, things, phase, loopSeconds });
    if (open < 0.5) image.spots = fallSpots(fall, (i) => names[i]?.split('|')[0] || (assets.length ? `Item ${i + 1}` : DEMO_FALL[i % DEMO_FALL.length]));
    return { image };
  },
});
