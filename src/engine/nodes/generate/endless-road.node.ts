import { defineNode } from '../../define';
import { demoPic, loadPic } from '../../lib/gallery/pictures';
import { lightDevice } from '../../lib/device-class';
import { pageSignal } from '../../lib/fall/page-signal';
import type { Pic } from '../../lib/gallery/draw';
import { stepPicture, stepTime, type DriveState } from '../../lib/road/drive';
import { drawRoad, signTexture, type Screen, type Word } from '../../lib/road/draw';
import { EVENT_WORDS, parseEvents, unknownWords } from '../../lib/road/events';
import { lookList, ROAD_LOOKS } from '../../lib/road/looks';
import { dressRoad, step, type RoadsideState } from '../../lib/road/roadside';
import { demoCut, roadsidePass, type Cut, type Shape } from '../../lib/road/roadside-draw';
import { mod, parseLengths, roadScene, roadSpots, type Board } from '../../lib/road/scene';
import { colorOf } from '../../lib/rooms/looks';
import { painted } from '../../lib/tvwall/render';
import { VISITOR_HINT } from '../../lib/visitor';
import { roadProjects } from '../../lib/project-list';
import { listInput } from '../../lib/project-list-port';
import { partsInput } from '../../lib/part-port';

const num = (v: number, d = 0): number => (Number.isFinite(v) ? v : d);
const clamp = (v: number, lo: number, hi: number, d = lo) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** Made-up projects while no pictures are added. */
export const DEMO_ROAD = ['Night ferry|The Tin Owls, 2025', 'Salt flats|Mara Vell, 2024', 'Glass orchard|North Window, 2025', 'Low tide|June & Pilot, 2023', 'Signal fire|The Long Stair, 2024', 'Quiet engines|Amber Road, 2025'];

/** "Title|Second line, 2026" as the three words of a sign: a year at the end stands in its own badge. */
export function signWords(line: string): { title: string; sub: string; year: string } {
  const [title = '', ...rest] = line.split('|');
  let sub = rest.join(' ').trim();
  const year = /(?:^|[,\s])((?:19|20)\d\d)$/.exec(sub)?.[1] ?? '';
  if (year) sub = sub.slice(0, -4).replace(/[,\s]+$/, '');
  return { title: title.trim(), sub, year };
}

export default defineNode({
  id: 'endless-road',
  title: 'Endless Road',
  category: 'generate',
  description:
    'A low poly road without end with a car on it, past billboards with your pictures and road signs with your names. Each project drives through its own landscape. Made-up pictures show at once.',
  keywords: ['highway', 'road trip', 'driving', 'car', 'billboard', 'synthwave', 'landscape', 'low poly', 'portfolio', 'endless', 'web', 'sunset', 'night drive'],
  guide: {
    does: 'Drives a car down an endless road past your pictures on billboards.',
    steps: [
      'Add it: the car is already driving past made-up billboards. Add your own to Pictures and one line each to Names.',
      'Wire Page Input Visitor in for a web page: the visitor drives, and a click on a billboard pulls the car over.',
      'Car, Landscape, Events and Signs: add each with its + button under Parts.',
    ],
    seeAlso: ['page-input', 'page', 'disc-gallery', 'tv-wall'],
  },
  projects: roadProjects,
  visitor: { position: 'position', speed: 'speed', steer: 'aim', lane: 'lane', gas: 'gas', brake: 'brake', tap: 'taps', hover: 'hover', open: 'open', openItem: 'openItem', picture: 'picture', drive: { is: false } },
  inputs: { visitor: { type: 'visitor', label: 'Visitor', hint: VISITOR_HINT }, list: listInput(), parts: partsInput() },
  outputs: { image: { type: 'image', label: 'Image' } },
  keepsState: true,
  keepsStateAcrossLoop: true,
  defaultPins: ['pictures', 'position', 'open'],
  params: {
    pictures: { type: 'assets', hideWhenWired: 'list', default: [] as string[], accept: 'image-video', batch: false, label: 'Pictures', hint: 'One or more per project, one project after the other.' },
    names: { type: 'string', hideWhenWired: 'list', multiline: true, default: '', label: 'Names', hint: 'One line per project, for the road signs: Title|Second line, 2026.' },
    counts: { type: 'string', hideWhenWired: 'list', default: '', label: 'Per item', hint: 'How many pictures each project has: "3 2 4". One number means all have that many. Empty = one each.' },
    position: { type: 'number', default: 0, min: -100000, max: 100000, softMin: 0, softMax: 6, step: 0.01, label: 'Position', wire: 'basic', hint: 'How many projects the car has passed. Wire Page Input Position.' },
    drive: { type: 'bool', hideWhenWired: 'visitor', default: true, label: 'Drive by itself', hint: 'The car drives one project length in each loop. Turn off when Position moves it.' },
    speed: { type: 'number', default: 0, min: -60, max: 60, softMin: -3, softMax: 3, step: 0.05, label: 'Speed', hint: 'Projects per second: streaks and a wider view. Wire Page Input Scroll speed.' },
    steer: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Steer', hint: 'Moves the car left and right. Wire Page Input Pointer X.' },
    lane: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Lane', hint: 'Which side the car drives, -1 left to 1 right. Wire Page Input Lane.' },
    gas: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 1, label: 'Gas', hint: 'Engine hum and squat while held. Wire Page Input Gas.' },
    brake: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 1, label: 'Brake', hint: 'Lights the brake lamps. Wire Page Input Brake.' },
    tap: { advanced: true, type: 'number', default: 0, min: 0, max: 1000000000, softMax: 100, step: 1, integer: true, label: 'Tap', hint: 'Each new count makes the car squat. Wire Page Input Taps.' },
    hover: { type: 'number', default: -1, min: -1, max: 1000, step: 1, integer: true, label: 'Hover', hint: 'The project pointed at, 0 = the first, -1 = none. Wire Page Input Hover.' },
    open: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Open', hint: '1 = the car has pulled over at a billboard.' },
    openItem: { type: 'number', default: 0, min: 0, max: 1000, step: 1, integer: true, label: 'Open project', hint: 'Which project Open pulls over at, 0 = the first.' },
    picture: { type: 'number', default: 0, min: 0, max: 100000, softMax: 8, step: 1, integer: true, label: 'Open picture', hint: 'Which picture of the open project is on its billboard.' },
    looks: { type: 'string', multiline: true, default: '', label: 'Looks', hint: `Landscape of each project, one name per line, taken in turn. Empty = all. ${ROAD_LOOKS.map((l) => l.name).join(', ')}.` },
    figures: { type: 'assets', default: [] as string[], accept: 'image-video', batch: false, label: 'Cut-outs', hint: 'Transparent pictures for Events, numbered from 1.' },
    events: {
      type: 'string',
      multiline: true,
      default: '',
      label: 'Events',
      hint: 'One line per project, commas between: tunnel rings 1, tunnel rainbow, sky 2 spin (badge, float, sit), train, plane 3, fall 4, figures 5 6, cones, balloons, ramps, fly, moon.',
    },
    car: { type: 'bool', default: true, label: 'Car' },
    paint: { type: 'color', default: colorOf('#e51f18'), label: 'Car colour', visibleIf: (p) => p.car !== false },
    plate: { type: 'string', default: 'GO', label: 'Number plate', visibleIf: (p) => p.car !== false },
    camera: { type: 'number', default: 1, min: 0.5, max: 2.5, step: 0.05, label: 'Camera height' },
    bend: { type: 'number', default: 1, min: 0, max: 2, step: 0.05, label: 'Road bend' },
    scenery: { type: 'number', default: 1, min: 0, max: 1, step: 0.05, label: 'Scenery' },
    stretch: { advanced: true, type: 'number', default: 240, min: 80, max: 800, step: 8, label: 'Stretch length', hint: 'Metres of road for each project.' },
    lengths: { advanced: true, type: 'string', default: '', label: 'Lengths', hint: 'How long each project\'s road is compared with the others: "1.35 1 1". 1.9:0.6 keeps 0.6 of it for after the last billboard. Empty = all the same.' },
    openAt: { advanced: true, type: 'vec2', default: [0.7, 0.5], min: 0, max: 1, step: 0.005, unit: 'norm', label: 'Open: place' },
    openSize: { advanced: true, type: 'vec2', default: [0.5, 0.64], min: 0.1, max: 1, step: 0.005, unit: 'norm', label: 'Open: size' },
    tallAt: { advanced: true, type: 'vec2', default: [0.5, 0.24], min: 0, max: 1, step: 0.005, unit: 'norm', label: 'Tall: open place', hint: 'On a tall picture, such as a phone.' },
    tallSize: { advanced: true, type: 'vec2', default: [0.93, 0.36], min: 0.1, max: 1, step: 0.005, unit: 'norm', label: 'Tall: open size' },
    signsWait: { advanced: true, type: 'bool', default: false, label: 'Signs wait', hint: 'On a live page the overhead signs stay away until the visitor first drives, or nine seconds pass, and a little beyond.' },
    font: { advanced: true, type: 'assets', default: [] as string[], accept: 'font', batch: false, label: 'Sign font', hint: 'For signs and the plate (.woff2 or .ttf).' },
  },
  summary: (p, wired) => {
    if (wired?.has('list')) return 'from the project list';
    const n = ((p as Record<string, unknown>).pictures as string[] | undefined)?.length ?? 0;
    return n ? `${n} pictures` : 'made-up billboards: add your pictures';
  },
  async render(ctx) {
    const p = ctx.params;
    const { width, height, unit } = ctx.canvas;
    const { phase, loopSeconds, seconds } = ctx.time;
    const assets = (p.pictures as string[]).filter(Boolean);
    const names = String(p.names).split('\n').map((s) => s.trim()).filter(Boolean);
    const lines = names.length || assets.length ? names : DEMO_ROAD;
    const counts = String(p.counts).split(/[\s,]+/).filter(Boolean).map((v) => clamp(Math.round(Number(v)), 0, 999, 1));
    const each = counts.length === 1 && counts[0] > 0 ? counts[0] : 1;
    const n = !assets.length ? Math.max(DEMO_ROAD.length, names.length) : counts.length > 1 ? counts.length : Math.ceil(assets.length / each);
    const ofItem = (i: number) => (counts.length > 1 ? counts[i] : each) ?? 0;
    const starts: number[] = [];
    for (let i = 0, at = 0; i < n; i++) {
      starts.push(at);
      at += ofItem(i);
    }
    const frames = (i: number) => (assets.length ? Math.max(1, Math.min(ofItem(i), assets.length - starts[i])) : 1);
    const assetOf = (i: number, k: number) => assets[Math.min(assets.length - 1, starts[i] + mod(k, frames(i)))];
    const aspects = Array.from({ length: n }, (_, i) => {
      const info = assets.length ? ctx.host.assetInfo(assetOf(i, 0)) : null;
      return info?.width && info.height ? info.width / info.height : assets.length ? 1.5 : demoPic(ctx.gpu, i).aspect;
    });

    const tall = width < height;
    const open = clamp(p.open, 0, 1);
    const events = parseEvents(String(p.events), n);
    const unknown = unknownWords(parseEvents(String(p.events), 1000));
    if (unknown.length) ctx.note(`Events does not know: ${unknown.join(', ')}. Words: ${EVENT_WORDS.join(', ')}`);
    const lengths = parseLengths(String(p.lengths));
    // the car has a memory only on a live page: in the editor the picture is the same at the same moment
    const present = pageSignal(ctx.host, seconds)('present') > 0.5;
    const last = present ? (ctx.lastState<DriveState>()?.state ?? null) : null;
    const road = roadScene({
      width,
      height,
      count: n,
      looks: lookList(String(p.looks)),
      aspects,
      stretch: clamp(p.stretch, 80, 800, 240),
      position: clamp(p.position, -1e5, 1e5, 0),
      speed: clamp(p.speed, -60, 60, 0),
      steer: clamp(p.steer, -1, 1, 0),
      drive: p.drive,
      signsWait: p.signsWait,
      open,
      openItem: clamp(p.openItem, 0, 1000, 0),
      openAt: (tall ? p.tallAt : p.openAt) as [number, number],
      openSize: (tall ? p.tallSize : p.openSize) as [number, number],
      camera: num(p.camera, 1),
      bend: num(p.bend, 1),
      // (fewer things beside the road on a phone)
      amount: num(p.scenery, 1) * (lightDevice() ? 0.55 : 1),
      events,
      lengths,
      lane: clamp(p.lane, -1, 1, 0),
      gas: clamp(p.gas, 0, 1, 0),
      brake: clamp(p.brake, 0, 1, 0),
      taps: clamp(p.tap, 0, 1e9, 0),
      live: present ? { last, seconds } : undefined,
      car: p.car,
      phase,
      loopSeconds,
    });

    /* the big events: tunnels, sky pictures, train, plane, faller and cut-outs */
    const side = dressRoad(road, events, { count: n, drive: p.drive, position: clamp(p.position, -1e5, 1e5, 0), phase, loopSeconds });
    let remembered: RoadsideState | null = null;
    if (present && events.some((list) => list.some((e) => e.word === 'figures' || e.word === 'fall'))) {
      const last = ctx.lastState<{ roadside?: RoadsideState }>()?.state?.roadside ?? null;
      const dt = last && seconds > last.seconds ? Math.min(0.1, seconds - last.seconds) : 1 / 60;
      const went = last ? mod(road.s - last.s + road.length / 2, road.length) - road.length / 2 : 0;
      remembered = step(last, road.car.x, road.s, went / dt, dt, { figures: side.figures, length: road.length, fall: !!side.fall, narrow: tall, seconds });
    }

    const openItem = mod(Math.round(clamp(p.openItem, 0, 1000, 0)), n);
    const hover = Math.round(clamp(p.hover, -1, 1000, -1));
    const at = () => seconds;
    const picture = async (item: number, k: number, large: boolean): Promise<Pic | null> => {
      if (!assets.length) return demoPic(ctx.gpu, item + k);
      const id = assetOf(item, k);
      return (await loadPic(ctx.gpu, ctx.host, id, large, at)) ?? (large ? loadPic(ctx.gpu, ctx.host, id, false, at) : null);
    };
    // the nearest big billboard is sharp; a billboard with several pictures moves on to the next with a wipe
    const nearest = road.boards.reduce<Board | null>((best, b) => (b.hero && b.d > 4 && b.d < 90 && (!best || b.d < best.d) ? b : best), null);
    const screens: ({ a: Screen; b: Screen; wipe: number; bright: number } | null)[] = [];
    const dt = stepTime(last, seconds);
    const state = road.state;
    if (state) state.screens = {};
    for (const b of road.boards) {
      const opened = open > 0.5 && b.hero && b.item === openItem && b.d < 80;
      const large = opened || b === nearest;
      const count = frames(b.item);
      let k = b.turn;
      let to = k + 1;
      let wipe = 0;
      const asked = opened ? Math.round(clamp(p.picture, 0, 1e5, 0)) : null;
      const near = b.hero && b.d < 90;
      if (state) {
        const shown = stepPicture(last?.screens[b.key], count, asked, near, b.turn, dt);
        state.screens[b.key] = shown;
        [k, to, wipe] = [shown.cur, shown.next, shown.fade];
      } else if (asked !== null) k = asked;
      else if (near && count > 1) {
        const rounds = Math.max(1, Math.round(loopSeconds / (2.4 * count)));
        const t = ((phase * rounds) % 1) * count;
        k = Math.floor(t);
        to = k + 1;
        wipe = Math.max(0, Math.min(1, (t - k - 0.82) / 0.18));
      }
      const a = await picture(b.item, k, large);
      const next = wipe > 0 ? await picture(b.item, to, large) : a;
      // on a live page the one after is asked for in time, so it is sharp when its turn comes
      if (opened && state && count > 1 && wipe === 0) await picture(b.item, k + 1, true);
      screens.push(a ? { a, b: next ?? a, wipe: next ? wipe : 0, bright: b.item === hover && b.hero && open < 0.5 ? 1.14 : 1 } : null);
    }

    const cutOuts = (p.figures as string[]).filter(Boolean);
    const cuts = new Map<string, Cut | null>();
    const wanted: [number, Shape, boolean][] = [
      ...side.figures.map((f): [number, Shape, boolean] => [f.n, 'figure', false]),
      ...(remembered?.flyers ?? []).map((f): [number, Shape, boolean] => [f.n, 'figure', false]),
      ...side.tunnels.filter((t) => t.face >= 0).map((t): [number, Shape, boolean] => [t.face, 'face', true]),
    ];
    if (side.sky) wanted.push([side.sky.n, side.sky.kind === 'badge' || side.sky.kind === 'spin' ? 'badge' : 'figure', true]);
    if (side.plane) wanted.push([side.plane.n, 'plane', true]);
    if (side.fall) wanted.push([side.fall.n, 'figure', false]);
    for (const [k, shape, large] of wanted) {
      const key = `${k} ${shape}`;
      if (!cuts.has(key)) cuts.set(key, k >= 0 && k < cutOuts.length ? await loadPic(ctx.gpu, ctx.host, cutOuts[k], large, at) : demoCut(ctx.gpu, shape, k));
    }
    const windows: Cut[] = [];
    if (side.train) {
      for (let k = 0; k < Math.min(7, assets.length ? frames(side.train.item) : 7); k++) {
        const shown = await picture(side.train.item, k, false);
        if (shown) windows.push(shown);
      }
    }

    /* words painted by the host (a browser); a run without one has blank signs */
    const fonts = (p.font as string[]).filter(Boolean);
    const own = fonts.length ? await ctx.host.fontFamily?.(fonts) : null;
    const family = own ? `"${own}", sans-serif` : 'sans-serif';
    const word = (text: string, sizePx: number, weight: number): Word | null => {
      const raster = ctx.host.rasterizeText?.bind(ctx.host);
      if (!raster || !text) return null;
      let size = { width: 1, height: 1 };
      const tex = painted(ctx.gpu, `road word ${text}|${family}|${sizePx}|${weight}`, () => {
        const bmp = raster({ text, font: family, sizePx, weight, italic: false, align: 'left', lineHeight: 1.2, maxWidthPx: 0 });
        // words the host has not drawn yet (the first still of an export) are asked for again, never kept
        return (bmp as { pending?: boolean } | null)?.pending ? null : bmp;
      });
      if (tex) size = { width: tex.width, height: tex.height };
      return tex ? { tex, ...size } : null;
    };
    // the words that are there are part of the key: a sign painted without one is painted again when it comes
    const sign = (line: string, words: (Word | null)[], plate: boolean) => signTexture(ctx.gpu, `${line}|${family}|${words.map((w) => w?.width ?? 0).join()}`, words, plate);
    const signs = road.signs.map((s) => {
      const line = lines[mod(s.item, lines.length || 1)] ?? '';
      if (!line) return null;
      const w = signWords(line);
      return sign(line, [word(w.title, 124, 900), word(w.sub, 60, 600), word(w.year, 52, 900)], false);
    });
    const plateText = String(p.plate).trim().slice(0, 10);
    const [pr, pg, pb] = p.paint;
    const paint = `#${[pr, pg, pb].map((v) => Math.round(clamp(v, 0, 1, 0) * 255).toString(16).padStart(2, '0')).join('')}`;
    const image = drawRoad(ctx.gpu, {
      width,
      height,
      unit,
      road,
      screens,
      signs,
      roadside: events.some((list) => list.length) ? roadsidePass(ctx.gpu, { scene: side, road, state: remembered, cut: (k, shape) => cuts.get(`${k} ${shape}`) ?? null, windows, phase, loopSeconds }) : undefined,
      plate: p.car ? sign(plateText, [word(plateText, 80, 900)], true) : null,
      car: p.car,
      paint,
      phase,
      loopSeconds,
    });
    if (open < 0.5) image.spots = roadSpots(road, (i) => signWords(lines[mod(i, lines.length || 1)] ?? '').title || `Item ${i + 1}`);
    return state || remembered ? { image, state: { ...state, roadside: remembered } } : { image };
  },
});
