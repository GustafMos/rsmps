/**
 * Crowd Cameras, the picture: which phones are drawn for each "Show" choice, how they are laid out, and which relay to use.
 * Pure helpers (no DOM), so they are easy to test. The drawing itself is in crowd.ts.
 *
 * Privacy rule that everything here follows: a phone that is still `waiting` (not approved by the operator) is NEVER drawn.
 */
import type { PhoneStatus } from '../../crowd-relay/shared/protocol';

export type CrowdShow = 'qr' | 'one' | 'grid' | 'auto';
export type CrowdFit = 'fill' | 'fit';

/** What the picture needs to know about the node's choices. */
export interface CrowdLook {
  show: CrowdShow;
  /** The phone the operator picked for "One phone" ('' = none: the newest phone). */
  pick: string;
  /** Seconds between phones for "Switch automatically". */
  every: number;
  fit: CrowdFit;
  /** Most phones drawn in the grid. */
  max: number;
  /** The node's own relay address (only used to say what is missing while there is no room). */
  relay?: string;
}

/** The part of a phone the picture decisions need. `order` grows with join time (newest = biggest). */
export interface CrowdPhoneInfo {
  id: string;
  status: PhoneStatus;
  /** A picture is arriving (the video connection is up). */
  connected: boolean;
}

export const CROWD_DEFAULTS = { show: 'qr', pick: '', every: 5, fit: 'fill', max: 9 } as const satisfies CrowdLook;

export function lookOf(p: Readonly<Record<string, unknown>>): CrowdLook {
  const show = p.show === 'one' || p.show === 'grid' || p.show === 'auto' ? p.show : 'qr';
  const every = Number(p.every);
  const max = Number(p.maxShown);
  return {
    show,
    pick: typeof p.pick === 'string' ? p.pick : '',
    every: Number.isFinite(every) ? Math.min(600, Math.max(1, every)) : CROWD_DEFAULTS.every,
    fit: p.fit === 'fit' ? 'fit' : 'fill',
    max: Number.isFinite(max) ? Math.min(60, Math.max(1, Math.round(max))) : CROWD_DEFAULTS.max,
  };
}

/** Phones that may be shown: approved by the operator (or already on screen) and sending a picture. Join order is kept. */
export function eligible(phones: readonly CrowdPhoneInfo[]): CrowdPhoneInfo[] {
  return phones.filter((p) => (p.status === 'approved' || p.status === 'live') && p.connected);
}

/** For "Switch automatically": which of `n` phones is up at time `now` (seconds). */
export function autoIndex(n: number, now: number, every: number): number {
  if (n <= 0) return -1;
  return Math.floor(Math.max(0, now) / Math.max(0.1, every)) % n;
}

/**
 * The phones that are drawn (and so get status "live"), in drawing order. Empty = the join code is drawn instead.
 * One: the picked phone, else the newest phone. Grid: the first `max` phones. Switch automatically: one at a time.
 */
export function drawnIds(look: CrowdLook, phones: readonly CrowdPhoneInfo[], now: number): string[] {
  if (look.show === 'qr') return [];
  const ok = eligible(phones);
  if (ok.length === 0) return [];
  if (look.show === 'one') {
    const picked = ok.find((p) => p.id === look.pick);
    return [(picked ?? ok[ok.length - 1]).id];
  }
  if (look.show === 'grid') return ok.slice(0, look.max).map((p) => p.id);
  return [ok[autoIndex(ok.length, now, look.every)].id];
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** An even grid for `n` pictures in a `w` x `h` canvas: the column count that gives the biggest 16:9 cells. Row-major, centred. */
export function gridCells(n: number, w: number, h: number, aspect = 16 / 9): Rect[] {
  if (n <= 0 || w <= 0 || h <= 0) return [];
  let best = { cols: 1, area: -1 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const cw = Math.min(w / cols, (h / rows) * aspect);
    const area = cw * (cw / aspect);
    if (area > best.area + 1e-9) best = { cols, area };
  }
  const cols = best.cols;
  const rows = Math.ceil(n / cols);
  // cells fill the canvas evenly (the picture inside each cell is fitted or cropped by the drawing)
  const cw = w / cols;
  const ch = h / rows;
  const out: Rect[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const inRow = r === rows - 1 ? n - r * cols : cols; // the last row may be short: centre it
    const offset = r === rows - 1 ? ((cols - inRow) * cw) / 2 : 0;
    out.push({ x: offset + c * cw, y: r * ch, w: cw, h: ch });
  }
  return out;
}

/** Where a `sw` x `sh` picture is drawn inside `cell`: cover (fill, cropped) or contain (fit, bars). Returns the source crop and the destination. */
export function placePicture(sw: number, sh: number, cell: Rect, fit: CrowdFit): { sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number } {
  if (sw <= 0 || sh <= 0) return { sx: 0, sy: 0, sw: 0, sh: 0, dx: cell.x, dy: cell.y, dw: cell.w, dh: cell.h };
  const ks = sw / sh;
  const kc = cell.w / cell.h;
  if (fit === 'fill') {
    // crop the source to the cell's shape
    if (ks > kc) {
      const w = sh * kc;
      return { sx: (sw - w) / 2, sy: 0, sw: w, sh, dx: cell.x, dy: cell.y, dw: cell.w, dh: cell.h };
    }
    const h = sw / kc;
    return { sx: 0, sy: (sh - h) / 2, sw, sh: h, dx: cell.x, dy: cell.y, dw: cell.w, dh: cell.h };
  }
  if (ks > kc) {
    const h = cell.w / ks;
    return { sx: 0, sy: 0, sw, sh, dx: cell.x, dy: cell.y + (cell.h - h) / 2, dw: cell.w, dh: h };
  }
  const w = cell.h * ks;
  return { sx: 0, sy: 0, sw, sh, dx: cell.x + (cell.w - w) / 2, dy: cell.y, dw: w, dh: cell.h };
}

/** Canvas size for the picture: 16:9, at most `maxSide` on the long side (0 = 1280). */
export function pictureSize(maxSide: number): { width: number; height: number } {
  const long = maxSide > 0 ? Math.min(maxSide, 3840) : 1280;
  const width = Math.max(64, Math.round(long / 2) * 2);
  return { width, height: Math.max(36, Math.round((width * 9) / 16 / 2) * 2) };
}

/* ------------------------------------------- relay ------------------------------------------- */

export interface RelayChoice {
  base: string;
  /** Where the choice came from, for the inspector. */
  from: 'node' | 'page' | 'builtin';
}

export function normalizeRelay(s: string): string {
  const t = s.trim().replace(/\/+$/, '');
  if (!t) return '';
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

/**
 * The relay to use: the node's own address, else this page's own origin when it answers /api/health (the dev server), else the desktop
 * app's built-in relay (`builtIn`: its loopback address; only when the person has no relay of their own remembered). null = none. There is no shared relay.
 */
export function chooseRelay(opts: { param: string; origin: string; originHasRelay: boolean; builtIn?: string }): RelayChoice | null {
  const own = normalizeRelay(opts.param);
  if (own) return { base: own, from: 'node' };
  if (opts.originHasRelay && opts.origin) return { base: opts.origin.replace(/\/+$/, ''), from: 'page' };
  if (opts.builtIn) return { base: opts.builtIn, from: 'builtin' };
  return null;
}

/** Local addresses may use plain http (the dev server, a relay on the home network). */
const isLocalHost = (h: string): boolean => h === 'localhost' || h.endsWith('.local') || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || h === '[::1]';

/** What the person pasted, turned into a relay address (just the site part), or the reason in plain words why it cannot be one. */
export function parseRelayAddress(input: string): { ok: true; base: string } | { ok: false; why: string } {
  const t = input.trim();
  if (!t) return { ok: false, why: 'Paste the address first. It ends in .workers.dev.' };
  if (/\s/.test(t)) return { ok: false, why: 'That has spaces in it. Paste just the address, for example https://rsmps-crowd.yourname.workers.dev' };
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`);
  } catch {
    return { ok: false, why: 'That does not look like an address. It should look like https://rsmps-crowd.yourname.workers.dev' };
  }
  if (u.protocol === 'http:' && !isLocalHost(u.hostname)) return { ok: false, why: 'The address starts with http://. Use https:// instead: change the start of the address.' };
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, why: 'The address should start with https://' };
  if (!u.hostname.includes('.') && !isLocalHost(u.hostname)) return { ok: false, why: 'That does not look like an address. It should end in .workers.dev' };
  return { ok: true, base: u.origin };
}

/**
 * What a node with no room should say. 'making' = a room is being made; 'setup' = there is no relay at all, the one-time setup is needed;
 * 'make' = the node points at an address this app does not know, so nothing is contacted until the person presses "Make a new room".
 * `standIn`: does this page's own address answer as a relay (the dev server)? null = not asked yet.
 * `builtIn`: the desktop app, whose phone link server is a relay too (no setup, no Cloudflare).
 */
export function relayHint(opts: { param: string; remembered: string; origin: string; standIn: boolean | null; builtIn?: boolean }): 'making' | 'setup' | 'make' {
  const own = normalizeRelay(opts.param);
  // The desktop app's built-in relay needs no setup: a node with no address and no relay of the person's own just makes its room there.
  if (!own && opts.builtIn && !opts.remembered) return 'making';
  if (!own) return opts.standIn === false ? (opts.remembered ? 'make' : 'setup') : 'making';
  return own === normalizeRelay(opts.remembered) || (opts.origin !== '' && own === opts.origin.replace(/\/+$/, '')) ? 'making' : 'make';
}

export const NO_RELAY_MESSAGE = 'No relay yet. Follow the two setup steps in this panel: it is free and takes about a minute.';

export function joinUrl(relay: string, room: string): string {
  return `${relay.replace(/\/+$/, '')}/j/${room}`;
}

/* ------------------------------------------ words -------------------------------------------- */

/** The line on the node: what is going on, in plain words. */
export function summaryLine(s: { room: string; ended?: boolean; offline?: boolean; waiting: number; approved: number; live: number; norelay?: boolean; needsRoom?: boolean }): string {
  if (!s.room && s.norelay) return 'Needs your relay: one-time setup in the inspector';
  if (!s.room && s.needsRoom) return 'Needs a new room: select this node';
  if (!s.room) return 'making the room…';
  if (s.ended) return 'room ended: make a new one';
  if (s.offline) return 'reconnecting…';
  const total = s.waiting + s.approved + s.live;
  if (total === 0) return 'No phones yet: show the QR code';
  const plural = (n: number) => `${n} phone${n === 1 ? '' : 's'}`;
  const parts: string[] = [];
  if (s.waiting) parts.push(`${plural(s.waiting)} waiting for you`);
  if (s.live) parts.push(`${s.live} on screen`);
  else if (s.approved) parts.push(`${s.approved} let in`);
  return parts.join(', ');
}

/* ------------------------------------------ rooms: pure helpers ------------------------------------------ */

/** A node that draws a room reports itself at least this often; one that has been silent longer is not "drawing" any more. */
export const DRAW_TTL_MS = 2000;
/** A room nothing refers to is closed after this long (Undo of a delete within it brings the node and its room back). */
export const ROOM_GRACE_MS = 10_000;

/** Phones that are on screen in any of the drawers that drew recently (sorted, no duplicates). */
export function liveUnion(drawers: Iterable<{ at: number; ids: string[] }>, now: number, ttl = DRAW_TTL_MS): string[] {
  const out = new Set<string>();
  for (const d of drawers) if (now - d.at <= ttl) for (const id of d.ids) out.add(id);
  return [...out].sort();
}

/** Follow "this phone came back as that one" links (a phone that reconnects gets a new id). Bounded, so a loop cannot hang. */
export function resolveAlias(alias: ReadonlyMap<string, string>, id: string): string {
  let cur = id;
  for (let i = 0; i < 8; i++) {
    const next = alias.get(cur);
    if (next === undefined || next === cur) break;
    cur = next;
  }
  return cur;
}

/**
 * Which rooms to close: rooms the installer owns that no node refers to. `since` holds when each owned room was first seen unreferenced
 * (the caller keeps it between calls). Returns the rooms to close now; rooms that are referenced again are removed from `since`.
 */
export function roomsToClose(owned: Iterable<string>, referenced: ReadonlySet<string>, since: Map<string, number>, now: number, grace = ROOM_GRACE_MS): string[] {
  const out: string[] = [];
  for (const room of owned) {
    if (referenced.has(room)) {
      since.delete(room);
      continue;
    }
    const t = since.get(room);
    if (t === undefined) since.set(room, now);
    else if (now - t >= grace) out.push(room);
  }
  return out;
}
