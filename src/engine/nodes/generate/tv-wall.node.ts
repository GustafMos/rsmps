import { defineNode } from '../../define';
import { demoPicture } from '../../lib/fall/demo';
import { rgb } from '../../lib/tvwall/models';
import { autoSets, framing, parseSets, placeSets } from '../../lib/tvwall/layout';
import { drawWall, have, mipped, neonSign, painted, type SetState } from '../../lib/tvwall/render';
import { plan } from '../../lib/tvwall/play';
import { stepWall, type WallState } from '../../lib/tvwall/feel';
import { pageSignal } from '../../lib/fall/page-signal';
import { parsePoints, pointAt } from '../../lib/subject-points';
import type { ColorValue, ImageValue } from '../../types';
import { VISITOR_HINT } from '../../lib/visitor';
import { tvProjects } from '../../lib/project-list';
import { listInput } from '../../lib/project-list-port';

/** Longest side of the small pictures on all tubes, of the open set's, and of its depth picture. */
export const TV_SIDES = { small: 384, large: 1280, depth: 512 };
/** Made-up sets' items when there are no pictures. */
const DEMO_ITEMS = 9;

const clamp = (v: number, lo: number, hi: number, d = lo) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const smooth = (v: number) => v * v * (3 - 2 * v);
const straight = (c: ColorValue): [number, number, number] => [c[0], c[1], c[2]];

interface Pic {
  tex: GPUTexture;
  aspect: number;
}

export default defineNode({
  id: 'tv-wall',
  title: 'TV Wall',
  category: 'generate',
  description:
    'A pile of old tube televisions in a dim shop, each playing its own pictures and lighting the room. Point at one and it glows; open it and you fly into its picture. A made-up pile shows at once.',
  keywords: ['crt', 'television', 'video wall', 'showroom', 'stack', 'monitors', 'tv', 'retro', 'menu', 'web', 'screens', 'neon'],
  guide: {
    does: 'Builds a wall of old televisions that play your pictures.',
    steps: [
      'Add it: a made-up pile appears. Drag Open to fly into one set.',
      'Add your files to Pictures. Per item says how many belong to each project.',
      'For a web page wire Page Input Visitor in, then its picture into a Page.',
    ],
    seeAlso: ['page', 'page-input'],
  },
  projects: tvProjects,
  visitor: { position: 'position', turn: 'lookX', lift: 'lookY', fingerX: 'fingerX', fingerY: 'fingerY', taps: 'taps', tapX: 'tapX', tapY: 'tapY', menuView: 'menuView', pointerX: 'pointerX', pointerY: 'pointerY', hover: 'hover', open: 'open', openItem: 'openItem', picture: 'picture', windowHeight: 'windowHeight' },
  inputs: { visitor: { type: 'visitor', label: 'Visitor', hint: VISITOR_HINT }, list: listInput() },
  outputs: { image: { type: 'image', label: 'Image' } },
  keepsState: true,
  keepsStateAcrossLoop: true,
  defaultPins: ['pictures', 'sets', 'open'],
  params: {
    pictures: { type: 'assets', hideWhenWired: 'list', default: [] as string[], accept: 'image-video', batch: false, label: 'Pictures', hint: 'The stills of every project, one project after the other.' },
    counts: { type: 'string', hideWhenWired: 'list', default: '', label: 'Per item', hint: 'How many pictures each project has: "3 2 4". One number means all have that many. Empty = one each.' },
    names: { type: 'string', hideWhenWired: 'list', multiline: true, default: '', label: 'Names', hint: 'One line per project. A set shows its name when pointed at.' },
    sets: { type: 'string', multiline: true, default: '', label: 'Sets', hint: 'One line per set: model (trin wide wood port combo cube toy), project number, then a letter, c1, dx=0.2, lean=0.1, side, roll. Empty lines split rows, bottom first. "stack x z turn" starts a tower aside. Empty = a pile is built.' },
    tallSets: { type: 'string', multiline: true, default: '', label: 'Tall sets', hint: 'The pile for tall screens. Empty = a tall pile of its own, or the same text if Sets is written.' },
    position: { type: 'number', default: 0, min: -100000, max: 100000, softMin: 0, softMax: 8, step: 0.01, label: 'Position', wire: 'basic', hint: 'Each whole step moves every set on to its next picture. Wire Page Input Position.' },
    cut: { type: 'number', default: 6, min: 0, max: 120, softMax: 20, step: 0.5, label: 'Cut every', hint: 'Seconds a set stays on a picture. 0 = never changes by itself.' },
    pointerX: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Pointer X', hint: 'Looks left and right. Wire Page Input Pointer X.' },
    pointerY: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Pointer Y', hint: 'Looks up and down.' },
    turn: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Turn', hint: 'Walks round the pile, to the towers at the sides.' },
    turnReach: { type: 'number', default: 0.44, min: 0, max: 1.2, step: 0.01, label: 'Turn reach', hint: 'How far Turn 1 goes round, in radians.', advanced: true },
    lift: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Lift', hint: 'Raises or lowers the camera. Wire Page Input Look Y.' },
    fingerX: { type: 'number', default: -1, min: -1, max: 1, step: 0.01, label: 'Finger X', hint: 'Wire Page Input Finger X and Finger Y: Open flies into the very set that was tapped.', advanced: true },
    fingerY: { type: 'number', default: -1, min: -1, max: 1, step: 0.01, label: 'Finger Y', advanced: true },
    taps: { type: 'number', default: 0, min: 0, max: 1000000, softMax: 10, step: 1, integer: true, label: 'Taps', hint: 'Wire Page Input Taps, Tap X and Tap Y for Tap fixes roll.', advanced: true },
    tapX: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Tap X', advanced: true },
    tapY: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Tap Y', advanced: true },
    repair: { type: 'bool', default: false, label: 'Tap fixes roll', hint: 'On a web page the first tap on a rolling set only steadies its picture.', advanced: true },
    menuView: { type: 'number', default: 0, min: 0, max: 4, step: 1, integer: true, label: 'Menu view', hint: 'Wire Page Input Menu view: scenes and credits darken, one scene shows clear.', advanced: true },
    windowHeight: { type: 'number', default: 0, min: 0, max: 100000, softMax: 1200, step: 1, label: 'Window height', hint: 'Wire Page Input Window height: the case round an open set fits the words of the page. 0 = guessed.', advanced: true },
    shades: { type: 'string', default: '', label: 'Shade per item', hint: 'Text shade of each project: left bottom ends all none. Empty = Text shade for all.', advanced: true },
    hover: { type: 'number', default: -1, min: -1, max: 1000, step: 1, integer: true, label: 'Hover', hint: 'The project pointed at, 0 = the first, -1 = none. Wire Page Input Hover.' },
    open: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Open', hint: '1 flies into one set until its picture fills the frame.' },
    openItem: { type: 'number', default: 0, min: 0, max: 1000, step: 1, integer: true, label: 'Open item', hint: 'Which project Open flies into, 0 = the first.' },
    picture: { type: 'number', default: 0, min: 0, max: 100000, softMax: 8, step: 1, integer: true, label: 'Open picture', hint: 'Which picture of the open project shows.' },
    letters: { type: 'number', default: 0, min: 0, max: 1, step: 0.001, label: 'Letters until', hint: 'Share of the loop the screens with a letter show it before they tune in one by one.' },
    sign: { type: 'string', default: 'ON AIR', label: 'Neon sign', hint: 'Words over the pile. Empty = no sign.' },
    signColor: { type: 'color', default: [...rgb('#ff336b'), 1] as ColorValue, label: 'Sign colour', advanced: true },
    room: { type: 'color', default: [1, 1, 1, 1] as ColorValue, label: 'Room colour', hint: 'Tints the walls and the floor. White = as built.', advanced: true },
    reflection: { type: 'bool', default: true, label: 'Floor reflection' },
    bloom: { type: 'number', default: 1, min: 0, max: 2, step: 0.05, label: 'Bloom' },
    dust: { type: 'bool', default: true, label: 'Dust', advanced: true },
    cables: { type: 'bool', default: true, label: 'Cables', hint: 'Cables, a remote and tapes on the floor.', advanced: true },
    shade: { type: 'enum', default: 'none', label: 'Text shade', hint: 'Darkens part of an open picture, under words laid over it.', options: [{ value: 'none', label: 'None' }, { value: 'left', label: 'Left' }, { value: 'bottom', label: 'Bottom' }, { value: 'all', label: 'All over' }, { value: 'ends', label: 'Top and bottom' }], advanced: true },
    collapse: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Switch off', hint: 'Folds the open picture to a line.', advanced: true },
    depths: { type: 'assets', default: [] as string[], accept: 'image-video', batch: false, label: 'Depth pictures', hint: 'One per picture, white = near: the open picture sways in depth.', advanced: true },
    focus: { type: 'string', hideWhenWired: 'list', multiline: true, default: '', label: 'Subjects', hint: 'Where the subject is in each picture, from the left and from the top: 0.53 0.27, 0.22 0.42, - (a dash = the middle). An open set crops to it. Subject Points sets them by tapping.', advanced: true },
    framing: { type: 'string', default: '', label: 'Framing', hint: 'Width, height, middle height, sign height, sign width. Empty = fitted to the pile.', advanced: true },
    tallFraming: { type: 'string', default: '', label: 'Tall framing', advanced: true },
    letterFont: { type: 'assets', default: [] as string[], accept: 'font', batch: false, label: 'Screen font', hint: 'For letters and names (.woff2 or .ttf).', advanced: true },
    signFont: { type: 'assets', default: [] as string[], accept: 'font', batch: false, label: 'Sign font', advanced: true },
  },
  summary: (p) => {
    const n = ((p as Record<string, unknown>).pictures as string[] | undefined)?.length ?? 0;
    return n ? `${n} pictures` : 'made-up pictures: add yours';
  },
  async render(ctx) {
    const p = ctx.params;
    const { width, height, unit } = ctx.canvas;
    const tall = width / height <= 0.8;
    const assets = (p.pictures as string[]).filter(Boolean);
    const counts = String(p.counts).split(/[\s,]+/).filter(Boolean).map((v) => clamp(Math.round(Number(v)), 0, 999, 1));
    const items = !assets.length ? DEMO_ITEMS : counts.length > 1 ? counts.length : counts.length === 1 && counts[0] > 0 ? Math.ceil(assets.length / counts[0]) : assets.length;
    const text = tall ? p.tallSets || p.sets : p.sets;
    let blocks = parseSets(String(text));
    if (!blocks.length) blocks = autoSets(tall, items);
    const slots = placeSets(blocks);
    const view = framing(slots, tall, String(tall ? p.tallFraming : p.framing));
    const { phase, loopSeconds, loopFrames, seconds } = ctx.time;

    const openItem = Math.round(clamp(p.openItem, 0, 1000));
    const raw = clamp(p.open, 0, 1);
    const read = pageSignal(ctx.host, seconds);
    const present = read('present') > 0.5;
    const feel = stepWall(present ? (ctx.lastState<WallState>()?.state ?? null) : null, {
      present,
      seconds,
      open: raw,
      item: openItem % Math.max(1, items),
      count: slots.length,
    });
    const open = feel.open;
    const show = plan(slots, {
      phase,
      loopSeconds,
      position: clamp(p.position, -1e6, 1e6, 0),
      cut: clamp(p.cut, 0, 120, 6),
      letters: clamp(p.letters, 0, 1),
      assets: assets.length,
      counts,
      items,
      ...(present ? { age: feel.state.age } : {}),
    });

    /* pictures: the small one of every set, never holding up a live frame */
    const demo = (index: number): Pic => {
      const key = `tv demo ${index}`;
      const tex = have(ctx.gpu, `${key}|384x288`) ?? mipped(ctx.gpu, key, demoPicture(ctx.gpu, { width: 384, height: 288, unit }, index));
      return { tex, aspect: 4 / 3 };
    };
    const load = async (id: string | undefined, side: number): Promise<Pic | null> => {
      const info = id ? ctx.host.assetInfo(id) : null;
      if (!id || !info?.width || !info.height) return null;
      const now = info.kind === 'image' ? ctx.host.assetFrameNow?.bind(ctx.host) : undefined;
      const image = now ? now(id, side) : await ctx.host.assetFrame(id, seconds, side);
      if (!image) return null;
      const moving = info.kind === 'video' ? `|${Math.round(seconds * 30)}` : '';
      return { tex: mipped(ctx.gpu, `tv ${id}|${ctx.host.assetVersion?.(id) ?? 0}${moving}`, image), aspect: info.width / info.height };
    };

    /* words painted by the host (a browser); a run without one has none */
    const family = async (ids: unknown, fallback: string) => {
      const list = (ids as string[]).filter(Boolean);
      const name = list.length ? await ctx.host.fontFamily?.(list) : null;
      return name ? { font: `"${name}", ${fallback}`, own: true } : { font: fallback, own: false };
    };
    const word = (key: string, value: string, font: { font: string; own: boolean }, sizePx: number, weight: number, box = 0) => {
      const raster = ctx.host.rasterizeText?.bind(ctx.host);
      if (!raster || !value) return null;
      return painted(ctx.gpu, `tv word ${key}|${value}|${font.font}|${sizePx}`, () => raster({ text: value, font: font.font, sizePx, weight: font.own ? 400 : weight, italic: false, align: 'center', lineHeight: 1, maxWidthPx: box }));
    };
    const screenFont = await family(p.letterFont, 'monospace');
    const names = String(p.names).split('\n').map((s) => s.trim());

    const states: SetState[] = [];
    for (const [i, slot] of slots.entries()) {
      const s = show.sets[i];
      let pic: Pic | null = null;
      let hue = 0;
      if (!assets.length) {
        pic = demo(s.index % 3);
        hue = (Math.floor(slot.item / 3) * 2.1 + slot.item * 0.3) % 6.28;
      } else {
        pic = (await load(assets[s.index], TV_SIDES.small)) ?? (s.before === s.index ? null : await load(assets[s.before], TV_SIDES.small));
        // the next one is asked for ahead, so a cut does not wait
        if (s.next !== s.index && ctx.host.assetFrameNow) await load(assets[s.next], TV_SIDES.small);
      }
      const letter = s.letter ? { color: s.letter.color, glyph: word('glyph', slot.letter!, screenFont, 196, 700, 256) } : null;
      const name = names[slot.item] || '';
      const title = name ? word('name', name.length > 26 ? `${name.slice(0, 25)}\u2026` : name, screenFont, 34, 400) : null;
      states.push({ slot, tex: pic?.tex ?? null, aspect: pic?.aspect ?? 0, hue, letter, title, osd: s.zap && name && !(p.hover >= 0) ? 1 : 0, tear: s.tear, roll: s.roll, light: s.light });
    }

    // the open set: the first one showing that project
    let openSet = -1;
    if (open > 0) openSet = feel.state.set >= 0 && feel.state.set < slots.length && slots[feel.state.set].item === openItem % Math.max(1, items) ? feel.state.set : Math.max(0, show.primary.get(openItem % Math.max(1, items)) ?? 0);
    const hoverItem = Math.round(clamp(p.hover, -1, 1000, -1));
    let large: Pic | null = null;
    let depth: Pic | null = null;
    let openHue = 0;
    let subject: readonly [number, number] = [0.5, 0.5];
    if (openSet >= 0) {
      const slot = slots[openSet];
      const at = show.of(slot.item, Math.round(clamp(p.picture, 0, 1e6)));
      if (!assets.length) {
        large = demo((slot.item + Math.round(p.picture)) % 3);
        openHue = states[openSet].hue;
      } else {
        subject = pointAt(parsePoints(p.focus), at);
        large = (await load(assets[at], TV_SIDES.large)) ?? (await load(assets[at], TV_SIDES.small));
        depth = await load((p.depths as string[])[at], TV_SIDES.depth);
      }
    } else if (assets.length && ctx.host.assetFrameNow) {
      // the large picture of the set pointed at is fetched while the visitor makes up their mind; the last one asked is what a page fetches in full
      await load(assets[hoverItem >= 0 ? show.of(hoverItem % Math.max(1, items), 0) : 0], TV_SIDES.large);
    }

    const signText = String(p.sign).trim();
    let sign: GPUTexture | null = null;
    if (signText) {
      const font = await family(p.signFont, 'sans-serif');
      const w = word('sign', signText, font, 116, 700);
      if (w) sign = neonSign(ctx.gpu, `${signText}|${font.font}`, w);
    }

    const k = clamp(open / 0.85, 0, 1);
    // the set that rolls until it is hit
    const roller = p.repair && present ? slots.findIndex((q) => q.roll) : -1;
    if (roller >= 0) feel.repair(roller, states[roller], { taps: p.taps, at: [clamp(p.tapX, -1, 1, 0) * 0.5 + 0.5, 0.5 - clamp(p.tapY, -1, 1, 0) * 0.5] });
    const hoverSet = open > 0.02 ? -1 : hoverItem;
    feel.hit(states);
    const view_ = Math.round(clamp(p.menuView, 0, 4, 0));
    const shades = String(p.shades).split(/[\s,]+/).filter(Boolean);
    const shadeName = openSet < 0 ? String(p.shade) : view_ === 2 ? 'none' : view_ > 0 ? 'all' : shades[slots[openSet].item % Math.max(1, shades.length)] || String(p.shade);
    // a slow machine sheds, step by step
    const light = present ? (ctx.host.lightness?.() ?? 1) : 1;
    const { image, spots, opened, quads } = drawWall(ctx.gpu, {
      lift: clamp(p.lift, -1, 1, 0),
      lean: present ? feel.state.lean : undefined,
      dim: present ? feel.state.dim : undefined,
      shake: feel.shake(),
      find: feel.opening ? { item: openItem % Math.max(1, items), at: [clamp(p.fingerX, -1, 1, -1) * 0.5 + 0.5, 0.5 - clamp(p.fingerY, -1, 1, -1) * 0.5] } : undefined,
      samples: light < 1 ? 1 : 4,

      width,
      height,
      unit,
      sets: states,
      frame: view,
      tall,
      hoverItem: hoverSet,
      pointer: [clamp(p.pointerX, -1, 1, 0) * 0.5 + 0.5, 0.5 - clamp(p.pointerY, -1, 1, 0) * 0.5],
      primary: show.primary,
      open: openSet,
      fly: smooth(k),
      tube: smooth(clamp((open - 0.82) / 0.18, 0, 1)),
      yaw: clamp(p.turn, -1, 1, 0) * clamp(p.turnReach, 0, 1.2, 0.44) + clamp(p.pointerX, -1, 1, 0) * 0.085,
      pitch: clamp(p.pointerY, -1, 1, 0) * 0.035,
      phase,
      loopSeconds,
      loopFrames,
      signTex: sign,
      signColor: straight(p.signColor as ColorValue),
      signLit: show.signLit,
      tint: straight(p.room as ColorValue),
      reflection: p.reflection && light >= 0.6,
      bloom: light >= 0.6 ? clamp(p.bloom, 0, 2, 1) : 0,
      dust: p.dust && light >= 1,
      cables: p.cables,
      picture: { tex: large?.tex ?? null, aspect: large?.aspect ?? 0, depth: depth?.tex ?? null, hue: openHue, at: subject },
      shade: Math.max(0, ['none', 'left', 'bottom', 'all', 'ends'].indexOf(shadeName)),
      collapse: Math.max(clamp(p.collapse, 0, 1), feel.collapse),
      // one css pixel; unwired, that of a page about 800 high
      css: p.windowHeight > 0 ? height / p.windowHeight : Math.min(width, height) / 800,
    });
    const out: ImageValue = image;
    if (feel.opening) feel.state.set = opened;
    // the pointer's set springs toward you from the next picture on
    feel.lean(hoverSet < 0 ? -1 : hoverSet, quads, slots, show.primary, [clamp(p.pointerX, -1, 1, 0) * 0.5 + 0.5, 0.5 - clamp(p.pointerY, -1, 1, 0) * 0.5]);
    // (a set that still rolls opens nothing: a tap on it is a tap, which steadies it)
    const still = roller >= 0 && !feel.state.fixed ? quads[roller] : null;
    if (open < 0.5) out.spots = spots.map((s) => ({ ...s, item: s.quad === still ? -1 : s.item, label: names[s.item] || `Item ${s.item + 1}` }));
    return present ? { image: out, state: feel.state } : { image: out };
  },
});

