/**
 * Where the sets of a TV Wall stand. Pure: the text of the Sets setting (or an automatic pile) becomes places in the room,
 * each set dropped onto what is under it, with a little seeded jitter so it looks stacked by hand.
 *
 * One line per set: `model item` and, if wanted, a single letter for its screen, `c1` (the other cabinet colour), `dx=0.2`
 * (shove), `lean=0.1`, `side` (lying on its side), `roll` (broken vertical hold). Empty lines split rows, bottom row first.
 * A block that starts with `stack x z turn` is a tower standing apart, bottom set first.
 */
import { KINDS, MODELS, type Kind } from './models';

export interface Entry {
  m: Kind;
  /** Which item, 0 = the first. */
  item: number;
  letter?: string;
  col: number;
  dx: number;
  lean: number;
  side: boolean;
  roll: boolean;
}

export interface Block {
  /** A tower of its own at [x, z, turn]; null = a row of the pile. */
  stack: [number, number, number] | null;
  sets: Entry[];
}

export interface Slot extends Entry {
  /** Middle x, bottom y, z of the front, width and height as it stands, turn and lean. */
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  ry: number;
  rz: number;
  row: number;
  stacked: boolean;
}

/** More than this and the rest is left out. */
export const MAX_SETS = 40;

const num = (s: string | undefined, d: number) => {
  const v = Number(s);
  return s !== undefined && s !== '' && Number.isFinite(v) ? Math.max(-20, Math.min(20, v)) : d;
};

export function parseSets(text: string): Block[] {
  const blocks: Block[] = [];
  let open: Block | null = null;
  let next = 0;
  let count = 0;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) {
      open = null;
      continue;
    }
    if (line.startsWith('#')) continue;
    const words = line.split(/\s+/);
    if (words[0].toLowerCase() === 'stack') {
      open = { stack: [num(words[1], 0), num(words[2], -0.3), num(words[3], 0)], sets: [] };
      blocks.push(open);
      continue;
    }
    if (count >= MAX_SETS) break;
    if (!open) blocks.push((open = { stack: null, sets: [] }));
    const model = words[0].toLowerCase() as Kind;
    const item = Number(words[1]);
    const e: Entry = { m: KINDS.includes(model) ? model : 'trin', item: Number.isInteger(item) && item > 0 ? item - 1 : next, col: 0, dx: 0, lean: 0, side: false, roll: false };
    next = e.item + 1;
    for (const word of words.slice(Number.isInteger(item) && item > 0 ? 2 : 1)) {
      const [k, v] = word.split('=');
      if (k === 'side') e.side = true;
      else if (k === 'roll') e.roll = true;
      else if (k === 'dx') e.dx = num(v, 0);
      else if (k === 'lean') e.lean = num(v, 0);
      else if (k === 'l' && v) e.letter = [...v][0];
      else if (k === 'col' || /^c\d$/.test(k)) e.col = num(v ?? k.slice(1), 0) % 2;
      else if ([...word].length === 1) e.letter = word;
    }
    open.sets.push(e);
    count++;
  }
  return blocks.filter((b) => b.sets.length);
}

const sizeOf = (e: Entry): [number, number] => (e.side ? [MODELS[e.m].h, MODELS[e.m].w] : [MODELS[e.m].w, MODELS[e.m].h]);

/** Stand the sets up: rows fall onto whatever is below them, stacks stand where they say. The same numbers every time. */
export function placeSets(blocks: readonly Block[]): Slot[] {
  const out: Slot[] = [];
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  const drop = (x: number, w: number) => {
    let y = 0;
    for (const o of out) if (!o.stacked && Math.min(x + w / 2, o.x + o.w / 2) - Math.max(x - w / 2, o.x - o.w / 2) > 0.12) y = Math.max(y, o.y + o.h);
    return y;
  };
  blocks
    .filter((b) => !b.stack)
    .forEach((row, ri) => {
      const gap = 0.015;
      let x = -row.sets.reduce((a, e) => a + sizeOf(e)[0] + gap, -gap) / 2;
      const placed: Slot[] = [];
      for (const e of row.sets) {
        const [w, h] = sizeOf(e);
        const cx = x + w / 2 + e.dx + rnd() * 0.012;
        x += w + gap;
        const z = e.letter ? rnd() * 0.06 : rnd() * 0.16;
        const y = drop(cx, w);
        placed.push({ ...e, x: cx, y, z, w, h, row: ri, ry: e.letter ? rnd() * 0.035 : rnd() * 0.11, rz: e.lean, stacked: false });
      }
      out.push(...placed);
    });
  for (const b of blocks) {
    if (!b.stack) continue;
    const [sx, sz, yaw] = b.stack;
    let y = 0;
    b.sets.forEach((e, i) => {
      const [w, h] = sizeOf(e);
      out.push({ ...e, x: sx + rnd() * 0.12, y, z: sz + rnd() * 0.12, w, h, row: 0, ry: yaw + rnd() * 0.16, rz: e.lean, col: i % 2, stacked: true });
      y += h;
    });
  }
  return out.slice(0, MAX_SETS);
}

/** The pile when nothing is written: seven kinds of set in rows that narrow upwards, items going round. */
export function autoSets(tall: boolean, items: number): Block[] {
  const rows: Kind[][] = tall
    ? [['combo', 'cube', 'toy', 'port'], ['wide', 'trin', 'trin'], ['toy', 'port', 'cube', 'port'], ['trin', 'wood', 'cube'], ['cube', 'wide', 'trin'], ['port', 'toy']]
    : [['combo', 'trin', 'wide', 'wood', 'cube', 'wide', 'trin'], ['trin', 'cube', 'toy', 'wide', 'trin', 'wood'], ['port', 'trin', 'toy', 'wood', 'cube', 'toy'], ['port', 'trin', 'combo', 'wood', 'toy']];
  const n = Math.max(1, items);
  let k = 0;
  const entry = (m: Kind, extra: Partial<Entry> = {}): Entry => ({ m, item: (k++ * 5) % n, col: k % 7 === 3 ? 1 : 0, dx: 0, lean: 0, side: false, roll: false, ...extra });
  const blocks: Block[] = rows.map((row, r) => ({
    stack: null,
    sets: row.map((m, i) => entry(m, r === rows.length - 1 ? { lean: i === 0 ? 0.015 : i === row.length - 1 ? -0.12 : 0, dx: (i - (row.length - 1) / 2) * 0.12, side: !tall && i === 1, roll: i === 2 } : {})),
  }));
  const x = tall ? 2.75 : 5.12;
  blocks.push({ stack: [-x, -0.3, 0.52], sets: (['wide', 'trin', 'port'] as Kind[]).map((m) => entry(m)) });
  blocks.push({ stack: [x, -0.3, -0.52], sets: (['wood', 'cube', 'toy'] as Kind[]).map((m) => entry(m)) });
  return blocks;
}

export interface Framing {
  /** World units kept inside the picture, the height of its middle, vertical field of view in degrees. */
  ww: number;
  wh: number;
  cy: number;
  fov: number;
  sign: { y: number; z: number; w: number };
}

/** A frame round the pile (the towers to the sides are left to be found by turning). `text`: "width height middle sign-height sign-width". */
export function framing(slots: readonly Slot[], tall: boolean, text = ''): Framing {
  const pile = slots.filter((s) => !s.stacked);
  const used = pile.length ? pile : slots;
  const left = Math.min(-1, ...used.map((s) => s.x - s.w / 2));
  const right = Math.max(1, ...used.map((s) => s.x + s.w / 2));
  const top = Math.max(1, ...used.map((s) => s.y + s.h));
  const signY = top + (tall ? 0.68 : 0.55);
  const bottom = tall ? -0.7 : -0.92;
  const roof = signY + (tall ? 0.22 : 0.38);
  const ww = 2 * Math.max(-left, right) + (tall ? 0.24 : 0.35);
  const auto = [ww, roof - bottom, (roof + bottom) / 2, signY, tall ? Math.min(3.5, ww * 0.9) : Math.min(4.6, ww * 0.55)];
  const own = text.split(/[\s,]+/).filter(Boolean);
  const v = auto.map((d, i) => num(own[i], d));
  return { ww: Math.max(0.5, v[0]), wh: Math.max(0.5, v[1]), cy: v[2], fov: tall ? 30 : 24, sign: { y: v[3], z: tall ? -0.5 : -0.7, w: v[4] } };
}

/** Where the glass of the open set stands in the window, in CSS pixels: x, y from the top, w, h. The words of a page stand in the same box (io/site/live-tv.ts). */
export function tubeBox(w: number, h: number): [number, number, number, number] {
  if (w / h <= 0.8) return [10, 12, Math.max(1, w - 20), Math.max(1, h - 58)];
  const low = h < 500;
  const bh = Math.max(1, h - (low ? 56 : 82));
  const bw = Math.max(1, Math.min(w - 60, bh * 1.55));
  return [(w - bw) / 2, low ? 8 : 24, bw, bh];
}
