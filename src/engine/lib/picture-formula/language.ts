/**
 * Image Expression, the words. The little language is the one Point Expression reads (same parser, `lib/point-formula/parse.ts`);
 * only the list of words differs. Everything here is plain data: the WGSL for each word lives in compile.ts.
 */
import { FUNCTIONS, type FnTable } from '../point-formula/parse';

/** Values of this pixel that can be read and changed. They start as picture A's colour here (straight, 0..1). */
export const PIXEL_WORDS = ['r', 'g', 'b', 'a'] as const;
/** Words that can be read but never changed. */
export const READ_ONLY = ['x', 'y', 'px', 'py', 'width', 'height', 'time', 'frame', 'phase', 'bright', 'v1', 'v2', 'v3', 'v4', 'pi', 'tau'] as const;
/** Read-only words that follow the project clock (a formula using one is drawn again every frame). */
export const TIME_WORDS: readonly string[] = ['time', 'frame', 'phase'];

export const PICTURES = ['A', 'B', 'C', 'D'] as const;
export type Picture = (typeof PICTURES)[number];
/** What a picture reader gives back: red, green, blue, alpha (straight, 0..1) or brightness. */
export const CHANNELS = ['red', 'green', 'blue', 'alpha', 'bright'] as const;

/** Reader words, e.g. redB. Each takes (x, y): where in the picture to look, 0..1 across and down. */
export const READERS: FnTable = Object.fromEntries(
  PICTURES.flatMap((pic) => CHANNELS.map((ch) => [`${ch}${pic}`, { min: 2, max: 2, args: 'two numbers (x, y: where to look, 0 to 1 across and down)' }] as const)),
);

/** Every function of the shared language, plus the picture readers. */
export const PICTURE_FUNCTIONS: FnTable = { ...FUNCTIONS, ...READERS };

/** `redB` -> { channel: 'red', pic: 'B' }, or null when the word is not a reader. */
export function readerOf(fn: string): { channel: (typeof CHANNELS)[number]; pic: Picture } | null {
  if (!Object.prototype.hasOwnProperty.call(READERS, fn)) return null;
  const pic = fn.slice(-1) as Picture;
  return { channel: fn.slice(0, -1) as (typeof CHANNELS)[number], pic };
}

export const ALL_WORDS: readonly string[] = [...PIXEL_WORDS, ...READ_ONLY];
const PIXEL_SET = new Set<string>(PIXEL_WORDS);
const READ_ONLY_SET = new Set<string>(READ_ONLY);
export const isPixelWord = (w: string): boolean => PIXEL_SET.has(w);
export const isReadOnlyWord = (w: string): boolean => READ_ONLY_SET.has(w);
export const isTempName = (w: string): boolean => w.startsWith('_');
/** A name a user may give to a value of their own. Never a word the language has, never a name every object has. */
export function isCustomName(w: string): boolean {
  return /^[a-z][a-z0-9_]{0,31}$/.test(w) && !(w in Object.prototype) && !PIXEL_SET.has(w) && !READ_ONLY_SET.has(w) && !Object.prototype.hasOwnProperty.call(PICTURE_FUNCTIONS, w);
}
