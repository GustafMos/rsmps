import { defineNode } from '../../define';
import { demoPic, loadPic } from '../../lib/gallery/pictures';
import { drawFreeFall, madeFigure, type Pic } from '../../lib/freefall/draw';
import { SKIES, skyList } from '../../lib/freefall/looks';
import type { Life } from '../../lib/freefall/life';
import { fallScene, fallSpots, mod, parsePlaced } from '../../lib/freefall/scene';
import { tagPicture, titlePicture } from '../../lib/freefall/words';
import { pageSignal } from '../../lib/fall/page-signal';
import { VISITOR_HINT } from '../../lib/visitor';
import { fallProjects } from '../../lib/project-list';
import { listInput } from '../../lib/project-list-port';
import { partsInput } from '../../lib/part-port';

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
      'Wire Page Input Visitor in for a web page. Set its Moves to Fall and steer to let visitors steer.',
      'A click on a picture turns to it. Sky, Things and Title: the + buttons under Parts.',
    ],
    seeAlso: ['page-input', 'page', 'endless-road', 'disc-gallery'],
  },
  keepsState: true,
  keepsStateAcrossLoop: true,
  projects: fallProjects,
  visitor: { position: 'position', speed: 'speed', steer: 'aim', kick: 'aimPress', lane: 'lane', tap: 'taps', tapX: 'tapX', tapY: 'tapY', hover: 'hover', open: 'open', openItem: 'openItem', picture: 'picture', drive: { is: false } },
  inputs: { visitor: { type: 'visitor', label: 'Visitor', hint: VISITOR_HINT }, list: listInput(), parts: partsInput(), figure: { type: 'image', label: 'Figure' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['pictures', 'position', 'open'],
  params: {
    pictures: { type: 'assets', hideWhenWired: 'list', default: [] as string[], accept: 'image-video', batch: false, label: 'Pictures', hint: 'One or more per project, one project after the other.' },
    counts: { type: 'string', hideWhenWired: 'list', default: '', label: 'Per item', hint: 'How many pictures each project has: "3 2 4". One number means all have that many. Empty = one each.' },
    names: { type: 'string', hideWhenWired: 'list', multiline: true, default: '', label: 'Names', hint: 'One line per project: its name, shown under the pointer.' },
    things: { type: 'assets', default: [] as string[], accept: 'image-video', batch: false, label: 'Things', hint: 'Cut-outs with a see-through background that fly past. Empty = made-up ones.' },
    position: { type: 'number', default: 0, min: -100000, max: 100000, softMax: 6, step: 0.01, label: 'Position', wire: 'basic', hint: 'How many projects have gone past. Wire Page Input Position.' },
    drive: { type: 'bool', hideWhenWired: 'visitor', default: true, label: 'Fall by itself', hint: 'Falls one project length in each loop. Turn off when Position moves it.' },
    speed: { type: 'number', default: 0, min: -60, max: 60, softMax: 3, step: 0.05, label: 'Speed', hint: 'Projects per second: longer streaks, a trail. Wire Page Input Scroll speed.' },
    steer: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Steer', hint: 'Moves the figure left and right. Wire Page Input Pointer X.' },
    kick: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Kick', hint: '1 jolts the figure and shakes the view. Wire Page Input Press: a tap or a held finger does it.' },
    lane: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Lane', hint: 'Where the visitor has steered. Wire Page Input Lane: the figure banks and overshoots on a live page.' },
    tap: { type: 'number', default: 0, min: 0, max: 1e9, softMax: 10, step: 1, integer: true, label: 'Taps', hint: 'Each new tap kicks the figure and swats what is under the finger. Wire Page Input Taps.' },
    tapX: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Tap X', hint: 'Wire Page Input Tap X.' },
    tapY: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Tap Y', hint: 'Wire Page Input Tap Y.' },
    intro: { type: 'bool', default: false, label: 'Opening scene', hint: 'At the top the figure is huge and shrinks as the fall begins, under your title. Needs Fall by itself off.' },
    title: { type: 'string', multiline: true, default: '', label: 'Title', hint: 'Big words in the sky at the start, a line for each line.', visibleIf: (p) => p.intro === true },
    tagline: { type: 'string', default: '', label: 'Line under title', hint: 'A few words at the bottom of the start.', visibleIf: (p) => p.intro === true },
    titleFont: { advanced: true, type: 'assets', default: [] as string[], accept: 'font', batch: false, label: 'Title font', visibleIf: (p) => p.intro === true },
    lively: { type: 'bool', default: false, label: 'Full world', hint: 'More things in the air by sky, drifting clouds, streaming stars and a tunnel in a spiral sky.' },
    tunnelPicture: { advanced: true, type: 'number', default: 1, min: 1, max: 40, step: 1, integer: true, label: 'Tunnel picture', hint: 'Which picture of the project covers the walls of the tunnel in a spiral sky.', visibleIf: (p) => p.lively === true },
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
  summary: (p, wired) => {
    if (wired?.has('list')) return 'from the project list';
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

    // a memory only on a live page: in the editor the picture is the same at the same moment
    const present = pageSignal(ctx.host, seconds)('present') > 0.5;
    const last = present ? (ctx.lastState<Life>()?.state ?? null) : null;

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
      lane: clamp(p.lane, -1, 1, 0),
      intro: p.intro,
      lively: p.lively,
      live: present ? { last, seconds, tap: clamp(p.tap, 0, 1e9, 0), tapX: clamp(p.tapX, -1, 1, 0), tapY: clamp(p.tapY, -1, 1, 0), picture: clamp(p.picture, 0, 1e5, 0) } : undefined,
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
      const k = s.show ?? (s.opened ? Math.round(clamp(p.picture, 0, 1e5, 0)) : s.k);
      const pic = await picture(s.item, k, s.opened || s === nearest);
      screens.push(pic ? { pic, bright: s.item === hover && open < 0.5 ? 1.14 : 1 } : null);
    }

    const fonts = (p.titleFont as string[]).filter(Boolean);
    const face = (fonts.length ? await ctx.host.fontFamily?.(fonts) : null) || 'Impact, sans-serif';
    const title = fall.title && String(p.title).trim() ? titlePicture(ctx, String(p.title).trim(), face, width, height) : undefined;
    const tag = fall.tag && String(p.tagline).trim() ? tagPicture(ctx, String(p.tagline).trim(), width, height) : undefined;
    // the tunnel's walls: a picture of a project under a spiral sky
    let tunnel: Pic | null = null;
    if (p.lively && fall.air.spiral > 0.02) {
      const skies = skyList(String(p.skies));
      const item = Array.from({ length: n }, (_, i) => i).find((i) => skies[i % skies.length].spiral > 0) ?? 0;
      tunnel = await picture(item, clamp(p.tunnelPicture, 1, 40, 1) - 1, false);
    }

    const image = drawFreeFall(ctx.gpu, { width, height, unit, fall, screens, figure, things, phase, loopSeconds, title, tag, tunnel, lively: p.lively });
    if (open < 0.5) image.spots = fallSpots(fall, (i) => names[i]?.split('|')[0] || (assets.length ? `Item ${i + 1}` : DEMO_FALL[i % DEMO_FALL.length]));
    return fall.life ? { image, state: fall.life } : { image };
  },
});
