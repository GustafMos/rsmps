/** Pure logic of the Screen Wall page (no DOM, no network), so it can be tested. Every message is untrusted: it is validated here. */
import { CLOSE, isClientId, isRoomCode, parseMessage, type Signal } from '../shared/protocol';
import { checkPlace, checkShow, matrixCss, WALL_COUNT } from '../shared/wall';
import { validSignal } from '../shared/room';

export interface WallLocation { room: string; relay: string }

/** Room from ?room= or the last path segment (/w/<room>); relay from ?relay= or the page's own origin. */
export function parseWallLocation(loc: { origin: string; pathname: string; search: string }): WallLocation {
  const q = new URLSearchParams(loc.search);
  const segs = loc.pathname.split('/').filter(Boolean);
  const raw = (q.get('room') ?? segs[segs.length - 1] ?? '').trim().toLowerCase();
  const relay = (q.get('relay') ?? '').trim().replace(/\/+$/, '') || loc.origin;
  return { room: isRoomCode(raw) ? raw : '', relay };
}

export const wallWsUrl = (relay: string, room: string): string => `${relay.replace(/^http/i, 'ws')}/api/rooms/${encodeURIComponent(room)}/ws?role=screen`;

export const WALL_TEXT = {
  join: 'Tap to join the wall',
  joinHint: 'This screen will show a code, then a part of the picture. Keep this page open.',
  waiting: 'Joined. Waiting for the organiser…',
  noOperator: 'The organiser is not connected right now. Stay on this page.',
  lost: 'Connection lost. Trying again…',
  moved: 'Moved? Ask for a new photo.',
  camera: 'Take the photo',
  cameraHint: 'This phone takes the photo of the wall, so it is not part of the wall.',
  notFound: 'Not in the photo yet. Ask for a new photo.',
} as const;

/** Reconnect delay: 1s doubling up to 15s. */
export const wallReconnectDelay = (attempt: number): number => Math.min(15_000, 1000 * 2 ** Math.max(0, attempt));

export function closeMessage(code: number): string | null {
  if (code === CLOSE.unknownRoom || code === CLOSE.roomClosed) return 'This wall has ended. Scan the code on the organiser\'s screen again.';
  if (code === CLOSE.full) return 'This wall is full (48 screens). Try again in a little while.';
  if (code === CLOSE.kicked) return 'The organiser removed this screen.';
  if (code === CLOSE.badKey || code === CLOSE.badMessage) return 'Something went wrong with this link. Scan the code on the organiser\'s screen again.';
  return null;
}

export type WallPhase = 'join' | 'live' | 'stopped';
export interface WallState {
  phase: WallPhase;
  /** the relay socket is open */
  connected: boolean;
  operator: boolean;
  /** what the organiser asked for */
  what: 'wait' | 'code' | 'picture' | 'blank';
  /** which wall code (0-based) and this screen's number (1-based, 0 = not given) */
  code: number;
  n: number;
  /** where the picture goes on this screen; null = this screen is not in the photo (so it keeps its code) */
  place: { m: number[] | null; pw: number; ph: number } | null;
  /** this phone takes the photo: no code, a button */
  camera: boolean;
  /** the page was resized or turned since the organiser last placed it */
  moved: boolean;
  message: string;
}
export const initialWall = (): WallState => ({ phase: 'join', connected: false, operator: false, what: 'wait', code: 0, n: 0, place: null, camera: false, moved: false, message: '' });

/** What the page draws. */
export type WallView = 'join' | 'wait' | 'code' | 'picture' | 'blank' | 'camera' | 'stopped';
export function viewOf(s: WallState): WallView {
  if (s.phase === 'join') return 'join';
  if (s.phase === 'stopped') return 'stopped';
  if (s.camera) return 'camera';
  if (s.what === 'wait') return 'wait';
  if (s.what === 'blank') return 'blank';
  if (s.what === 'picture' && s.place?.m && !s.moved) return 'picture';
  return 'code'; // asked for the picture but not placed (not found in the photo, or moved): the code stays
}

/** The style of the picture element, or null when there is no picture to show. */
export function pictureStyle(s: WallState): { width: string; height: string; transform: string } | null {
  if (!s.place?.m) return null;
  return { width: `${s.place.pw}px`, height: `${s.place.ph}px`, transform: matrixCss(s.place.m) };
}

export type WallEvent =
  | { type: 'tap' }
  | { type: 'socket-open' }
  | { type: 'socket-close'; code: number }
  | { type: 'message'; text: string }
  | { type: 'resized' };

export interface WallEffects {
  /** send hello (name, client, size) */
  hello?: boolean;
  signal?: Signal;
  teardown?: boolean;
  reconnect?: boolean;
  /** the camera duty changed */
  camera?: boolean;
}

/** State machine of the wall page. Returns the new state and what the caller must do. */
export function reduceWall(s: WallState, ev: WallEvent): { state: WallState; fx: WallEffects } {
  const none: WallEffects = {};
  switch (ev.type) {
    case 'tap':
      if (s.phase !== 'join') return { state: s, fx: none };
      return { state: { ...s, phase: 'live' }, fx: { hello: s.connected } };
    case 'socket-open':
      return { state: { ...s, connected: true }, fx: { hello: s.phase === 'live' } };
    case 'socket-close': {
      const final = closeMessage(ev.code);
      if (final !== null) return { state: { ...s, phase: 'stopped', connected: false, message: final }, fx: { teardown: true } };
      if (s.phase === 'stopped') return { state: s, fx: none };
      // keeps the last state (what it showed), retries
      return { state: { ...s, connected: false }, fx: { reconnect: true } };
    }
    case 'resized':
      if (s.phase !== 'live') return { state: s, fx: none };
      // the place is no longer known: show the code again until a new photo
      return { state: { ...s, moved: true, place: null, what: s.what === 'picture' ? 'code' : s.what }, fx: { hello: true } };
    case 'message': {
      const m = parseMessage(ev.text);
      if (!m) return { state: s, fx: none };
      switch (m.t) {
        case 'welcome':
          return { state: { ...s, operator: m.operator === true }, fx: none };
        case 'operator':
          return { state: { ...s, operator: m.present === true }, fx: none };
        case 'show': {
          const v = checkShow(m);
          if (!v) return { state: s, fx: none };
          const code = v.code !== undefined ? v.code : s.code;
          const next: WallState = { ...s, what: v.what, code: code % WALL_COUNT, n: v.n ?? s.n };
          if (v.what === 'code') next.moved = false;
          return { state: next, fx: none };
        }
        case 'place': {
          const v = checkPlace(m);
          if (!v) return { state: s, fx: none };
          return { state: { ...s, place: v, moved: false }, fx: none };
        }
        case 'camera':
          if (typeof m.on !== 'boolean') return { state: s, fx: none };
          return { state: { ...s, camera: m.on }, fx: { camera: m.on } };
        case 'signal':
          return validSignal(m.data) ? { state: s, fx: { signal: m.data as Signal } } : { state: s, fx: none };
        default:
          return { state: s, fx: none };
      }
    }
  }
}

/** A name for a screen that has none: Screen + the last digits of its tab id are not shown; only the device kind is guessed from the size. */
export function defaultName(w: number, h: number): string {
  const short = Math.min(w, h);
  return short < 600 ? 'Phone' : short < 1000 ? 'Tablet' : 'Screen';
}

/** Longest side of the photo a phone sends, and the JPEG quality. */
export const PHOTO_MAX_SIDE = 1600;
export function photoSize(w: number, h: number, max = PHOTO_MAX_SIDE): { width: number; height: number } {
  const k = Math.min(1, max / Math.max(1, w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

export { isClientId };
