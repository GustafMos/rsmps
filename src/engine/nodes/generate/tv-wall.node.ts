import { defineNode } from '../../define';
import { demoPicture } from '../../lib/fall/demo';
import { rgb } from '../../lib/tvwall/models';
import { autoSets, framing, parseSets, placeSets } from '../../lib/tvwall/layout';
import { drawWall, have, mipped, neonSign, painted, type SetState } from '../../lib/tvwall/render';
import { plan } from '../../lib/tvwall/play';
import type { ColorValue, ImageValue } from '../../types';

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
      'For a web page wire Page Input Hover, Open, Open project and Picture number, then its picture into a Page.',
    ],
    seeAlso: ['page', 'page-input'],
  },
  inputs: {},
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['pictures', 'sets', 'open'],
  params: {
    pictures: { type: 'assets', default: [] as string[], accept: 'image-video', batch: false, label: 'Pictures', hint: 'The stills of every project, one project after the other.' },
    counts: { type: 'string', default: '', label: 'Per item', hint: 'How many pictures each project has: "3 2 4". One number means all have that many. Empty = one each.' },
    names: { type: 'string', multiline: true, default: '', label: 'Names', hint: 'One line per project. A set shows its name when pointed at.' },
    sets: { type: 'string', multiline: true, default: '', label: 'Sets', hint: 'One line per set: model (trin wide wood port combo cube toy), project number, then a letter, c1, dx=0.2, lean=0.1, side, roll. Empty lines split rows, bottom first. "stack x z turn" starts a tower aside. Empty = a pile is built.' },
    tallSets: { type: 'string', multiline: true, default: '', label: 'Tall sets', hint: 'The pile for tall screens. Empty = a tall pile of its own, or the same text if Sets is written.' },
    position: { type: 'number', default: 0, min: -100000, max: 100000, softMin: 0, softMax: 8, step: 0.01, label: 'Position', wire: 'basic', hint: 'Each whole step moves every set on to its next picture. Wire Page Input Position.' },
    cut: { type: 'number', default: 6, min: 0, max: 120, softMax: 20, step: 0.5, label: 'Cut every', hint: 'Seconds a set stays on a picture. 0 = never changes by itself.' },
    pointerX: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Pointer X', hint: 'Looks left and right. Wire Page Input Pointer X.' },
    pointerY: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Pointer Y', hint: 'Looks up and down.' },
    turn: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Turn', hint: 'Walks round the pile, to the towers at the sides.' },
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
    const open = clamp(p.open, 0, 1);
    const show = plan(slots, {
      phase,
      loopSeconds,
      position: clamp(p.position, -1e6, 1e6, 0),
      cut: clamp(p.cut, 0, 120, 6),
      letters: clamp(p.letters, 0, 1),
      assets: assets.length,
      counts,
      items,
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
      states.push({ slot, tex: pic?.tex ?? null, aspect: pic?.aspect ?? 0, hue, letter, title, osd: s.zap && name ? 1 : 0, tear: s.tear, roll: s.roll, light: s.light });
    }

    // the open set: the first one showing that project
    let openSet = -1;
    if (open > 0) openSet = Math.max(0, show.primary.get(openItem % Math.max(1, items)) ?? 0);
    const hoverItem = Math.round(clamp(p.hover, -1, 1000, -1));
    let large: Pic | null = null;
    let depth: Pic | null = null;
    let openHue = 0;
    if (openSet >= 0) {
      const slot = slots[openSet];
      const at = show.of(slot.item, Math.round(clamp(p.picture, 0, 1e6)));
      if (!assets.length) {
        large = demo((slot.item + Math.round(p.picture)) % 3);
        openHue = states[openSet].hue;
      } else {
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
    const { image, spots } = drawWall(ctx.gpu, {
      width,
      height,
      unit,
      sets: states,
      frame: view,
      tall,
      hoverItem: open > 0.02 ? -1 : hoverItem,
      pointer: [clamp(p.pointerX, -1, 1, 0) * 0.5 + 0.5, 0.5 - clamp(p.pointerY, -1, 1, 0) * 0.5],
      primary: show.primary,
      open: openSet,
      fly: smooth(k),
      tube: smooth(clamp((open - 0.82) / 0.18, 0, 1)),
      yaw: clamp(p.turn, -1, 1, 0) * 0.44 + clamp(p.pointerX, -1, 1, 0) * 0.085,
      pitch: clamp(p.pointerY, -1, 1, 0) * 0.035,
      phase,
      loopSeconds,
      loopFrames,
      signTex: sign,
      signColor: straight(p.signColor as ColorValue),
      signLit: show.signLit,
      tint: straight(p.room as ColorValue),
      reflection: p.reflection,
      bloom: clamp(p.bloom, 0, 2, 1),
      dust: p.dust,
      cables: p.cables,
      picture: { tex: large?.tex ?? null, aspect: large?.aspect ?? 0, depth: depth?.tex ?? null, hue: openHue },
      shade: ['none', 'left', 'bottom', 'all', 'ends'].indexOf(String(p.shade)),
      collapse: clamp(p.collapse, 0, 1),
      // one css pixel of a page about 800 high
      css: Math.min(width, height) / 800,
    });
    const out: ImageValue = image;
    if (open < 0.5) out.spots = spots.map((s) => ({ ...s, label: names[s.item] || `Item ${s.item + 1}` }));
    return { image: out };
  },
});

