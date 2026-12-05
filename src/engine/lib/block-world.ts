import type { BlocksValue } from '../types';

/**
 * A 2D block world for dig-and-build games. Pure: the world is a function of its seed (`makeWorld`), and everything the player
 * changes is a small list of edits kept by the Block World node (`applyEdits`), so the saved state stays compact.
 * Cells: `cells[y * w + x]`, row 0 is the bottom of the world.
 */

export const AIR = 0;
export const GRASS = 1;
export const DIRT = 2;
export const STONE = 3;
export const CRYSTAL = 4;
export const BUILT = 5;
export const BEDROCK = 6;

export const WORLD_W = 256;
export const WORLD_H = 96;

export interface WorldLook {
  grass: number[];
  dirt: number[];
  stone: number[];
  crystal: number[];
  built: number[];
  bedrock: number[];
  /** The darker wall behind a tunnel (not a block: only the drawing uses it). */
  back: number[];
}

export const DEFAULT_LOOK: WorldLook = {
  grass: [0.5, 0.93, 0.32, 1],
  dirt: [0.8, 0.38, 0.26, 1],
  stone: [0.36, 0.31, 0.55, 1],
  crystal: [0.2, 1, 0.88, 1],
  built: [1, 0.74, 0.28, 1],
  bedrock: [0.1, 0.07, 0.18, 1],
  back: [0.15, 0.09, 0.24, 1],
};

/** The block colors in id order (index 0 is air, unused). */
export const lookColors = (l: WorldLook): number[][] => [[0, 0, 0, 0], l.grass, l.dirt, l.stone, l.crystal, l.built, l.bedrock, l.back];

/** A small deterministic random in 0..1 for a pair of whole numbers. */
export function hash2(seed: number, x: number, y: number): number {
  let h = (Math.imul(seed | 0, 374761393) + Math.imul(x | 0, 668265263) + Math.imul(y | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Smooth 2D value noise, 0..1. */
function noise2(seed: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const a = hash2(seed, x0, y0);
  const b = hash2(seed, x0 + 1, y0);
  const c = hash2(seed, x0, y0 + 1);
  const d = hash2(seed, x0 + 1, y0 + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

export interface BaseWorld {
  w: number;
  h: number;
  cells: Uint8Array;
  surface: number[];
}

export interface WorldOptions {
  /** 0..1: how many caves. */
  caves: number;
  /** 0..1: how many crystals. */
  crystals: number;
}

const baseCache = new Map<string, BaseWorld>();

/** The world as made from the seed, before any digging. Cached (it never changes for the same settings): never write into the result. */
export function makeWorld(seed: number, opt: WorldOptions = { caves: 0.5, crystals: 0.5 }, w = WORLD_W, h = WORLD_H): BaseWorld {
  const key = `${seed}|${opt.caves}|${opt.crystals}|${w}|${h}`;
  const hit = baseCache.get(key);
  if (hit) return hit;
  const cells = new Uint8Array(w * h);
  const surface: number[] = [];
  const top = Math.round(h * 0.66);
  for (let x = 0; x < w; x++) {
    // rolling hills: two soft waves of different sizes
    const hill = (noise2(seed, x / 28, 7) - 0.5) * 12 + (noise2(seed + 1, x / 9, 3) - 0.5) * 4;
    surface.push(Math.max(8, Math.min(h - 10, Math.round(top + hill))));
  }
  const caveCut = 0.78 - opt.caves * 0.22; // noise above this is empty (a smaller number = more cave)
  const crystalChance = 0.004 + opt.crystals * 0.03;
  for (let x = 0; x < w; x++) {
    const s = surface[x];
    for (let y = 0; y <= s; y++) {
      let id: number;
      if (y <= 1) id = BEDROCK;
      else if (y === s) id = GRASS;
      else if (y >= s - 3 - Math.floor(hash2(seed, x, 91) * 3)) id = DIRT;
      else id = STONE;
      if (id === STONE || id === DIRT) {
        // caves start a few blocks under the grass, and not in the bottom bedrock
        if (y < s - 5 && y > 3) {
          const n = noise2(seed + 5, x / 9, y / 7) * 0.65 + noise2(seed + 6, x / 4, y / 4) * 0.35;
          if (n > caveCut) id = AIR;
        }
      }
      cells[y * w + x] = id;
    }
  }
  // crystals: in the stone, more of them against the wall of a cave, and a few near the start so the first dig pays
  for (let x = 1; x < w - 1; x++) {
    for (let y = 3; y < surface[x] - 6; y++) {
      if (cells[y * w + x] !== STONE) continue;
      const open = cells[(y + 1) * w + x] === AIR || cells[(y - 1) * w + x] === AIR || cells[y * w + x + 1] === AIR || cells[y * w + x - 1] === AIR;
      if (hash2(seed + 9, x, y) < crystalChance * (open ? 4 : 1)) cells[y * w + x] = CRYSTAL;
    }
  }
  const mid = w >> 1;
  for (const [dx, dy] of [[-3, 7], [2, 9], [5, 8], [-6, 10]]) {
    const x = mid + dx;
    const y = surface[x] - dy;
    if (cells[y * w + x] !== BEDROCK) cells[y * w + x] = CRYSTAL;
  }
  const out = { w, h, cells, surface };
  baseCache.set(key, out);
  while (baseCache.size > 3) baseCache.delete(baseCache.keys().next().value as string);
  return out;
}

/** What the player changed: a cell key "x,y" to the block now there (0 = dug away). */
export type Edits = Record<string, number>;
export const cellKey = (x: number, y: number): string => `${x},${y}`;

export const inWorld = (b: { w: number; h: number }, x: number, y: number): boolean => x >= 0 && y >= 0 && x < b.w && y < b.h;

const looks = new Map<string, number[][]>();
/** The last few pictures of the world: the same settings and number of changes are the same picture, so it is made once. */
const pictures = new Map<string, BlocksValue>();

/** The whole world a frame sees: the generated one with the edits laid on top. `version` counts the edits made (it names this picture). */
export function applyEdits(base: BaseWorld, edits: Edits, version: number, seedKey: string, look: WorldLook, sum = 0): BlocksValue {
  const lk = JSON.stringify(look);
  const ck = `${seedKey}|${lk}|${version}|${sum}`;
  const hit = pictures.get(ck);
  if (hit && hit.w === base.w && hit.h === base.h) return hit;
  const cells = base.cells.slice();
  for (const k in edits) {
    const i = k.indexOf(',');
    const x = Number(k.slice(0, i));
    const y = Number(k.slice(i + 1));
    if (inWorld(base, x, y)) cells[y * base.w + x] = edits[k];
  }
  let colors = looks.get(lk);
  if (!colors) {
    colors = lookColors(look);
    looks.set(lk, colors);
    while (looks.size > 6) looks.delete(looks.keys().next().value as string);
  }
  const out: BlocksValue = { kind: 'blocks', w: base.w, h: base.h, cells, surface: base.surface, colors, key: ck };
  pictures.set(ck, out);
  while (pictures.size > 3) pictures.delete(pictures.keys().next().value as string);
  return out;
}

export const blockAt = (b: { w: number; h: number; cells: Uint8Array }, x: number, y: number): number => (inWorld(b, x, y) ? b.cells[y * b.w + x] : y >= b.h ? AIR : BEDROCK);
export const isSolid = (b: { w: number; h: number; cells: Uint8Array }, x: number, y: number): boolean => blockAt(b, x, y) !== AIR;

export interface WorldState {
  edits: Edits;
  /** How many edits were ever made (names the picture of the world). */
  version: number;
  /** A running checksum of the edits (with `version`, it identifies them: two different histories do not share a picture). */
  sum: number;
  collected: number;
  /** The second the last dig or build happened (they repeat while the button is held). */
  lastAct: number;
}

export const REPEAT_SECONDS = 0.14;

export interface WorldStep {
  digAt?: readonly number[] | null;
  buildAt?: readonly number[] | null;
  dig: number;
  build: number;
  seconds: number;
}

/** Dig or build, if a button is held and the pause since the last one is over. Returns a new state (the old one is not changed). */
const editSum = (sum: number, x: number, y: number, id: number): number => (Math.imul(sum ^ (x * 73856093) ^ (y * 19349663) ^ (id * 83492791), 16777619) >>> 0);

export function stepWorld(prev: WorldState | null, base: BaseWorld, s: WorldStep): WorldState {
  const was: WorldState = prev ?? { edits: {}, version: 0, sum: 0, collected: 0, lastAct: -1e9 };
  const lastAct = was.lastAct > s.seconds ? -1e9 : was.lastAct; // time went back
  if (s.seconds - lastAct < REPEAT_SECONDS || (s.dig <= 0.5 && s.build <= 0.5)) return lastAct === was.lastAct ? was : { ...was, lastAct };
  const now = (x: number, y: number): number => was.edits[cellKey(x, y)] ?? blockAt(base, x, y);
  const cell = (v: readonly number[] | null | undefined): [number, number] | null => (v && Number.isFinite(v[0]) && Number.isFinite(v[1]) ? [Math.floor(v[0]), Math.floor(v[1])] : null);
  const d = s.dig > 0.5 ? cell(s.digAt) : null;
  if (d && inWorld(base, d[0], d[1])) {
    const id = now(d[0], d[1]);
    if (id !== AIR && id !== BEDROCK) {
      return {
        edits: { ...was.edits, [cellKey(d[0], d[1])]: AIR },
        version: was.version + 1,
        sum: editSum(was.sum, d[0], d[1], AIR),
        collected: was.collected + (id === CRYSTAL ? 1 : 0),
        lastAct: s.seconds,
      };
    }
  }
  const b = s.build > 0.5 ? cell(s.buildAt) : null;
  if (b && inWorld(base, b[0], b[1]) && now(b[0], b[1]) === AIR) {
    return { edits: { ...was.edits, [cellKey(b[0], b[1])]: BUILT }, version: was.version + 1, sum: editSum(was.sum, b[0], b[1], BUILT), collected: was.collected, lastAct: s.seconds };
  }
  return lastAct === was.lastAct ? was : { ...was, lastAct };
}
