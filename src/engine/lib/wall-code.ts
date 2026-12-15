/**
 * The codes of Screen Wall (pure). Same 6 x 6 look as the Marker Camera marker (black border, 4 x 4 data cells, 1 = white, read row by
 * row from the top-left, most significant bit first) but a larger dictionary, so a wall can have dozens of screens.
 *
 * `WALL_CODES` was found by `searchWallCodes()` (a deterministic greedy search; the unit test runs it again and compares):
 *  - candidates are taken in a fixed pseudo-random order over all 16-bit values;
 *  - a candidate is kept when it has 5 to 11 white cells, differs in at least 4 cells from its own other three rotations (so
 *    "which side is up" is certain), from every kept code in every rotation, and from every Marker Camera code in every rotation
 *    (so a Marker Camera sheet lying on the table is never mistaken for a screen);
 *  - it stops at 48 codes.
 * The search can give 139 codes at most with these rules; 48 are used. With 4 cells between any two readings, one wrongly read cell is corrected safely. No mirror matching: a screen is never seen mirrored.
 */
import { MARKER_CELLS, MARKER_CODES, MARKER_DATA, bitCount, rotateCode, type CodeMatch } from './marker-code';

export const WALL_MAX_ERRORS = 1;
/** Smallest difference (cells) between any two readings of the dictionary. */
export const WALL_MIN_DISTANCE = 4;
const WANT = 48;

const rotations = (c: number): number[] => {
  const out = [c];
  for (let i = 1; i < 4; i++) out.push(rotateCode(out[i - 1]));
  return out;
};

/** The greedy search (deterministic). Exported for the unit test; the app uses the literal list below. */
export function searchWallCodes(count = WANT): number[] {
  // fixed pseudo-random order (xorshift32 permutation of 0..65535), so the kept codes look varied, not a counting sequence
  const order = Array.from({ length: 65536 }, (_, i) => i);
  let s = 0x2f6e2b1;
  for (let i = order.length - 1; i > 0; i--) {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    const j = s % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const kept: number[] = [];
  const keptRots: number[][] = [];
  const marker = MARKER_CODES.map(rotations);
  for (const c of order) {
    const w = bitCount(c);
    if (w < 5 || w > 11) continue;
    const r = rotations(c);
    let ok = true;
    for (let i = 1; i < 4 && ok; i++) if (bitCount(r[i] ^ c) < WALL_MIN_DISTANCE) ok = false;
    for (const list of [...keptRots, ...marker]) {
      if (!ok) break;
      for (const a of r) for (const b of list) if (bitCount(a ^ b) < WALL_MIN_DISTANCE) ok = false;
    }
    if (!ok) continue;
    kept.push(c);
    keptRots.push(r);
    if (kept.length >= count) break;
  }
  return kept;
}

export const WALL_CODES: readonly number[] = [0xfc86, 0xae9f, 0x27f5, 0xf8de, 0x80d2, 0x94f7, 0x55a9, 0x0d52, 0xc45e, 0x1d48, 0x773e, 0x256f, 0x11e0, 0x6621, 0x77d9, 0x9c15, 0xa50e, 0x2390, 0x6bf4, 0xa4af, 0xd367, 0x2cd1, 0x1647, 0x1385, 0x0bac, 0x7e15, 0x82a5, 0xe182, 0xf088, 0x4ac6, 0x183e, 0xe9b8, 0xadfa, 0x453a, 0x994d, 0x7149, 0x629a, 0x3901, 0x6015, 0x520b, 0x3f9c, 0x23af, 0x9b56, 0xfa79, 0xd2b6, 0x02d1, 0xe913, 0x0a07];
export const WALL_COUNT = WALL_CODES.length;

const bitAt = (code: number, x: number, y: number): number => (code >> (15 - (y * 4 + x))) & 1;

/** Is cell (x, y) of wall code `id` white? (0, 0) is the top-left cell of the 6 x 6 grid; the border is black. */
export function wallCellWhite(id: number, x: number, y: number): boolean {
  if (x < 1 || y < 1 || x > MARKER_DATA || y > MARKER_DATA) return false;
  return bitAt(WALL_CODES[((id % WALL_COUNT) + WALL_COUNT) % WALL_COUNT], x - 1, y - 1) === 1;
}

export interface WallMatch {
  id: number;
  /** Quarter turns clockwise by which the read grid is turned against the upright code (0..3). */
  rotation: number;
  errors: number;
}

let table: { id: number; rotation: number; code: number }[] | null = null;
function variants() {
  if (table) return table;
  table = [];
  WALL_CODES.forEach((c, id) => rotations(c).forEach((code, rotation) => table!.push({ id, rotation, code })));
  return table;
}

/** Which wall code is this 16-bit grid (read row by row from the picture)? Null when it is not one of ours (more than 1 cell wrong). */
export function matchWallCode(read: number): WallMatch | null {
  let best: WallMatch | null = null;
  for (const v of variants()) {
    const errors = bitCount(v.code ^ read);
    if (errors <= WALL_MAX_ERRORS && (!best || errors < best.errors)) best = { id: v.id, rotation: v.rotation, errors };
  }
  return best;
}

/** `matchWallCode` in the shape the detector wants (`DetectOptions.match`): never mirrored. */
export function wallMatch(read: number, _allowMirror?: boolean): CodeMatch | null {
  const m = matchWallCode(read);
  return m ? { id: m.id, turns: m.rotation, mirrored: false, errors: m.errors } : null;
}

/** The code as a greyscale picture (0 = black, 255 = white), `cell` pixels per cell, `quiet` white cells around it. */
export function wallCodeBitmap(id: number, cell: number, quiet = 1): { data: Uint8Array; size: number } {
  const n = MARKER_CELLS + quiet * 2;
  const size = n * cell;
  const data = new Uint8Array(size * size).fill(255);
  for (let cy = 0; cy < MARKER_CELLS; cy++)
    for (let cx = 0; cx < MARKER_CELLS; cx++) {
      if (wallCellWhite(id, cx, cy)) continue;
      for (let y = 0; y < cell; y++) data.fill(0, ((cy + quiet) * cell + y) * size + (cx + quiet) * cell, ((cy + quiet) * cell + y) * size + (cx + quiet + 1) * cell);
    }
  return { data, size };
}
