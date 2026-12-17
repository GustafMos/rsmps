/**
 * Screen Wall: the pure pieces both sides share (the relay, the wall page in phone/, and the app).
 * Dependency-free. The wall codes themselves (one source) are here: src/engine/lib/wall-code.ts re-exports them.
 *  - validators for every message a screen or the operator can send (numbers finite and bounded, strings short);
 *  - `codeRectOnScreen`: where the code is drawn on a screen page;
 *  - the photo that travels over the WebRTC data channel (chunks, size limit, magic bytes).
 */

/** A grid of 6 x 6 cells: a black border and 4 x 4 data cells (same look as Marker Camera's marker, see src/engine/lib/marker-code.ts). */
export const WALL_GRID = 6;
export const WALL_DATA = 4;

/** The 48 wall codes (found by `searchWallCodes()` in src/engine/lib/wall-code.ts; its unit test runs the search again and compares). */
export const WALL_CODES: readonly number[] = [0xfc86, 0xae9f, 0x27f5, 0xf8de, 0x80d2, 0x94f7, 0x55a9, 0x0d52, 0xc45e, 0x1d48, 0x773e, 0x256f, 0x11e0, 0x6621, 0x77d9, 0x9c15, 0xa50e, 0x2390, 0x6bf4, 0xa4af, 0xd367, 0x2cd1, 0x1647, 0x1385, 0x0bac, 0x7e15, 0x82a5, 0xe182, 0xf088, 0x4ac6, 0x183e, 0xe9b8, 0xadfa, 0x453a, 0x994d, 0x7149, 0x629a, 0x3901, 0x6015, 0x520b, 0x3f9c, 0x23af, 0x9b56, 0xfa79, 0xd2b6, 0x02d1, 0xe913, 0x0a07];
export const WALL_COUNT = WALL_CODES.length;

const bitAt = (code: number, x: number, y: number): number => (code >> (15 - (y * 4 + x))) & 1;

/** Is cell (x, y) of wall code `id` white? (0, 0) is the top-left cell of the 6 x 6 grid; the border is black. */
export function wallCellWhite(id: number, x: number, y: number): boolean {
  if (x < 1 || y < 1 || x > WALL_DATA || y > WALL_DATA) return false;
  return bitAt(WALL_CODES[((id % WALL_COUNT) + WALL_COUNT) % WALL_COUNT], x - 1, y - 1) === 1;
}

/** Where the code is drawn on a screen page: a centred square, side 70% of the shorter side. In screen pixels. */
export function codeRectOnScreen(w: number, h: number): { x: number; y: number; size: number } {
  const size = Math.min(w, h) * 0.7;
  return { x: (w - size) / 2, y: (h - size) / 2, size };
}

// ---- validation ---------------------------------------------------------------------------------------------------
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isNum = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const isInt = (v: unknown, lo: number, hi: number): v is number => isNum(v, lo, hi) && Number.isInteger(v);

/** Biggest page a screen may report (CSS px), and the biggest wall picture. */
export const MAX_PAGE = 20000;
export const MAX_PICTURE = 16384;
/** Matrix entries are CSS matrix3d numbers: perspective terms can be tiny, translations a few thousand pixels. */
export const MAX_MATRIX_ENTRY = 1e7;

/** Screens a screen may pass the picture on to, and the longest delay the operator may ask for (ms). */
export const MAX_CHILDREN = 2;
export const MAX_WALL_DELAY_MS = 400;
const isPeerId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9]{1,12}$/.test(v);
/** A screen id as the relay hands them out ('s1', 's2', ...). */
export const isScreenId = isPeerId;

/** {parent, children} of a `tree` message, or null when malformed. */
export function checkTree(m: Record<string, unknown>): { parent: string | null; children: string[] } | null {
  const parent = m.parent === null ? null : isPeerId(m.parent) ? m.parent : undefined;
  if (parent === undefined || !Array.isArray(m.children) || m.children.length > MAX_CHILDREN) return null;
  if (!m.children.every(isPeerId) || new Set(m.children).size !== m.children.length) return null;
  return { parent, children: [...m.children] as string[] };
}

/** The numbers of a `link` message (a screen's own incoming link), bounded; null when malformed. */
export function checkLink(m: Record<string, unknown>): { rttMs: number | null; lossPct: number; fps: number; delayMs: number; lan: boolean } | null {
  const rttMs = m.rttMs === null ? null : isNum(m.rttMs, 0, 60_000) ? Math.round(m.rttMs) : undefined;
  if (rttMs === undefined || !isNum(m.lossPct, 0, 100) || !isNum(m.fps, 0, 1000) || !isNum(m.delayMs, 0, 60_000)) return null;
  return { rttMs, lossPct: m.lossPct, fps: m.fps, delayMs: Math.round(m.delayMs), lan: m.lan === true };
}

/** ms of a `delay` message, or null. */
export const checkDelay = (m: Record<string, unknown>): number | null => (isNum(m.ms, 0, MAX_WALL_DELAY_MS) ? Math.round(m.ms) : null);

/** The other screen a peer-signal names, or null. */
export const checkPeer = (v: unknown): string | null => (isPeerId(v) ? v : null);

// ---- touches: fingers on a screen, sent back to the operator -----------------------------------------------------
/** Fingers (pointers) one message may carry, and the pointer ids the screen page hands out (0..MAX_TOUCH_POINTS - 1, reused). */
export const MAX_TOUCH_POINTS = 10;
/** Most `touch` messages per second a screen sends for movement (down and up always go at once). */
export const TOUCH_MOVES_PER_SEC = 30;
/** A screen repeats its held fingers this often (a still finger sends no move), and the operator forgets a finger this long after the last news of it. */
export const TOUCH_HEARTBEAT_MS = 400;
export const TOUCH_STALE_MS = 1500;
/** The relay lets one screen send this many `touch` messages a second (a little above what the page sends), with a small burst. A message that lifts a finger always passes. */
export const TOUCH_RELAY_PER_SEC = 40;
export const TOUCH_RELAY_BURST = 20;

/** One finger: `id` 0..9 (stable while it is down), `x` and `y` 0..1 of the screen page (left to right, top to bottom), `down` false = the finger lifted. */
export interface TouchPoint { id: number; x: number; y: number; down: boolean }

/** The fingers of a `touch` message, or null when anything is off (not a list, too long, an id twice, a number out of range or not finite). */
export function checkTouch(m: Record<string, unknown>): TouchPoint[] | null {
  const p = m.p;
  if (!Array.isArray(p) || p.length > MAX_TOUCH_POINTS) return null;
  const seen = new Set<number>();
  const out: TouchPoint[] = [];
  for (const e of p) {
    if (!isObj(e) || !isInt(e.id, 0, MAX_TOUCH_POINTS - 1) || !isNum(e.x, 0, 1) || !isNum(e.y, 0, 1) || typeof e.down !== 'boolean' || seen.has(e.id)) return null;
    seen.add(e.id);
    out.push({ id: e.id, x: e.x, y: e.y, down: e.down });
  }
  return out;
}

/** Token bucket for the `touch` messages of ONE screen (pure; `now` in ms). A message that lifts a finger is never refused, so a finger cannot get stuck. */
export class TouchLimiter {
  private tokens = TOUCH_RELAY_BURST;
  private at = -1;
  allow(now: number, hasLift: boolean): boolean {
    if (this.at >= 0) this.tokens = Math.min(TOUCH_RELAY_BURST, this.tokens + (Math.max(0, now - this.at) / 1000) * TOUCH_RELAY_PER_SEC);
    this.at = now;
    if (hasLift) return true;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

export interface ScreenHello { name: string; client: string; w: number; h: number; dpr: number }

/** A screen's size report: w and h 1..MAX_PAGE (whole CSS px), dpr 0.25..10. Null when anything is off. */
export function checkSize(w: unknown, h: unknown, dpr: unknown): { w: number; h: number; dpr: number } | null {
  if (!isNum(w, 1, MAX_PAGE) || !isNum(h, 1, MAX_PAGE) || !isNum(dpr, 0.25, 10)) return null;
  return { w: Math.round(w), h: Math.round(h), dpr: Math.round(dpr * 100) / 100 };
}

export type ShowMsg = { what: 'code' | 'picture' | 'blank'; code?: number; n?: number };
/** `show` fields (`what`, optional `code` 0..47 and `n` 1..99), or null. */
export function checkShow(m: Record<string, unknown>): ShowMsg | null {
  if (m.what !== 'code' && m.what !== 'picture' && m.what !== 'blank') return null;
  const out: ShowMsg = { what: m.what };
  if (m.code !== undefined) {
    if (!isInt(m.code, 0, WALL_COUNT - 1)) return null;
    out.code = m.code;
  }
  if (m.n !== undefined) {
    if (!isInt(m.n, 1, 99)) return null;
    out.n = m.n;
  }
  return out;
}

export type PlaceMsg = { m: number[] | null; pw: number; ph: number };
/** `place` fields: 16 finite numbers (or null) and the picture's pixel size. */
export function checkPlace(m: Record<string, unknown>): PlaceMsg | null {
  if (!isInt(m.pw, 1, MAX_PICTURE) || !isInt(m.ph, 1, MAX_PICTURE)) return null;
  if (m.m === null) return { m: null, pw: m.pw, ph: m.ph };
  if (!Array.isArray(m.m) || m.m.length !== 16 || !m.m.every((x) => isNum(x, -MAX_MATRIX_ENTRY, MAX_MATRIX_ENTRY))) return null;
  return { m: m.m.slice() as number[], pw: m.pw, ph: m.ph };
}

/** The CSS `transform` value for a place matrix ("matrix3d(...)"); numbers only, so nothing can be injected. */
export function matrixCss(m: readonly number[]): string {
  return `matrix3d(${m.map((x) => (Number.isFinite(x) ? Number(x.toPrecision(10)) : 0)).join(',')})`;
}

// ---- the photo over the data channel ------------------------------------------------------------------------------
/** Biggest photo accepted, and the size of one chunk. */
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
export const PHOTO_CHUNK = 16 * 1024;

/** 'jpeg' or 'png' by the first bytes (a file's name or claimed type is never trusted), else null. */
export function photoKind(b: Uint8Array): 'jpeg' | 'png' | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
  return null;
}

/** The messages that send `bytes`: first a text header {t:'photo', size}, then binary chunks of PHOTO_CHUNK. Throws when it is too big. */
export function photoMessages(bytes: Uint8Array): (string | Uint8Array)[] {
  if (bytes.length === 0 || bytes.length > MAX_PHOTO_BYTES) throw new Error('photo size');
  const out: (string | Uint8Array)[] = [JSON.stringify({ t: 'photo', size: bytes.length })];
  for (let i = 0; i < bytes.length; i += PHOTO_CHUNK) out.push(bytes.subarray(i, Math.min(bytes.length, i + PHOTO_CHUNK)));
  return out;
}

/** Collects one photo from data channel messages. Anything wrong ends it (`error` set); it never holds more than MAX_PHOTO_BYTES. */
export class PhotoAssembler {
  private want = 0;
  private got = 0;
  private parts: Uint8Array[] = [];
  error = '';

  /** Feed a message. Returns the finished photo, or null while more is expected (or after an error: see `error`). */
  push(data: string | ArrayBuffer | Uint8Array): { bytes: Uint8Array; kind: 'jpeg' | 'png' } | null {
    if (typeof data === 'string') {
      let v: unknown;
      try { v = data.length < 200 ? JSON.parse(data) : null; } catch { v = null; }
      if (!isObj(v) || v.t !== 'photo' || !isInt(v.size, 1, MAX_PHOTO_BYTES)) return this.fail('bad photo header');
      this.error = '';
      this.want = v.size;
      this.got = 0;
      this.parts = [];
      return null;
    }
    if (this.want === 0) return this.fail('photo data without a header');
    const chunk = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (chunk.length === 0 || chunk.length > PHOTO_CHUNK || this.got + chunk.length > this.want) return this.fail('photo data does not fit its size');
    if (this.got === 0 && !photoKind(chunk)) return this.fail('that is not a JPEG or PNG picture');
    this.parts.push(chunk);
    this.got += chunk.length;
    if (this.got < this.want) return null;
    const bytes = new Uint8Array(this.want);
    let at = 0;
    for (const p of this.parts) { bytes.set(p, at); at += p.length; }
    const kind = photoKind(bytes);
    this.reset();
    return kind ? { bytes, kind } : this.fail('that is not a JPEG or PNG picture');
  }

  private reset(): void { this.want = 0; this.got = 0; this.parts = []; }
  private fail(why: string): null { this.reset(); this.error = why; return null; }
}
