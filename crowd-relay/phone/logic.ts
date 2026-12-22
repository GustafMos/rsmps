/** Pure logic of the phone page (no DOM, no network), so it can be tested. */
import { CLOSE, QUALITY, ROOM_ALPHABET, ROOM_LEN, isClientId, isRoomCode, parseMessage, type PhoneStatus, type RoomInfo, type Signal, type ToPhone } from '../shared/protocol';

export const DEFAULT_TITLE = 'Share your camera live';
export const INTRO = 'Your camera picture can be shown live on the screen here. No sound is sent. Nothing is shown until the organiser picks you, and you can stop any time.';
export const KEEP_OPEN = 'Keep this page open and the screen on.';

export interface PhoneLocation { room: string; relay: string }

/** Room from ?room= or the last path segment (/j/<room>); relay from ?relay= or the page's own origin. Null room = not a valid code. */
export function parseLocation(loc: { origin: string; pathname: string; search: string }): PhoneLocation {
  const q = new URLSearchParams(loc.search);
  const segs = loc.pathname.split('/').filter(Boolean);
  const raw = (q.get('room') ?? segs[segs.length - 1] ?? '').trim().toLowerCase();
  const relay = (q.get('relay') ?? '').trim().replace(/\/+$/, '') || loc.origin;
  return { room: isRoomCode(raw) ? raw : '', relay };
}

export const iceUrl = (relay: string, room: string, turn = false): string => `${relay}/api/ice?room=${encodeURIComponent(room)}${turn ? '&turn=1' : ''}`;

/** The servers in an /api/ice answer, or null when it has none. */
export const iceFrom = (j: unknown): RTCIceServer[] | null => {
  const l = (j as { iceServers?: unknown } | null)?.iceServers;
  return Array.isArray(l) && l.length ? (l as RTCIceServer[]) : null;
};
/** True when an /api/ice answer really carries TURN (not the STUN-only answer of a missing key or a used-up budget). */
export const iceHasTurn = (j: unknown): boolean => (j as { turn?: unknown } | null)?.turn === true && iceFrom(j) !== null;
/** The route a relay message asks for ({t:'route', want}), or null for any other text. */
export const routeWant = (text: string): 'turn' | 'direct' | null => {
  try {
    const m = JSON.parse(text) as { t?: unknown; want?: unknown };
    return m && m.t === 'route' && (m.want === 'turn' || m.want === 'direct') ? m.want : null;
  } catch { return null; }
};
/** STUN only: what a phone or screen uses for a direct route. */
export const STUN_ONLY: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
export const wsUrl = (relay: string, room: string): string =>
  `${relay.replace(/^http/i, 'ws')}/api/rooms/${encodeURIComponent(room)}/ws?role=phone`;

/** Reconnect delay: 1s doubling up to 15s. attempt starts at 0. */
export const reconnectDelay = (attempt: number): number => Math.min(15_000, 1000 * 2 ** Math.max(0, attempt));

export function statusText(status: PhoneStatus, operatorPresent: boolean): string {
  if (!operatorPresent) return 'The organiser is not connected right now. Stay on this page.';
  if (status === 'live') return "You're on screen now";
  if (status === 'approved') return "You're in. You may be shown at any moment.";
  return 'Connected. Waiting for the organiser.';
}

export function closeText(code: number): string | null {
  if (code === CLOSE.unknownRoom || code === CLOSE.roomClosed) return 'This code has ended. Scan the code on the screen again.';
  if (code === CLOSE.full) return 'This room is full right now. Try again in a little while.';
  if (code === CLOSE.kicked) return 'The organiser removed you. Your camera is off.';
  if (code === CLOSE.badKey || code === CLOSE.badMessage) return 'Something went wrong with this link. Scan the code on the screen again.';
  return null;
}
/** A new random id for this tab (16 hex characters), from a source of random bytes. */
export function newClientId(randomBytes: (n: number) => Uint8Array): string {
  let out = '';
  for (const b of randomBytes(8)) out += b.toString(16).padStart(2, '0');
  return out;
}
/** The id kept for this tab, or a new one when what was kept is not valid. */
export const clientIdOr = (kept: string | null, randomBytes: (n: number) => Uint8Array): string => (isClientId(kept) ? kept : newClientId(randomBytes));

/** After these codes "Join again" is pointless (the code is dead or the organiser sent this person away). */
export const canJoinAgain = (code: number): boolean => closeText(code) === null;

/** Close codes after which reconnecting is pointless. */
export const isFinalClose = (code: number): boolean => closeText(code) !== null;

export const qualityParams = (s: PhoneStatus) => QUALITY[s];

export type PhoneState =
  /** `operator`: whether the organiser is connected, learned from the socket that is open before Start (to read the title) */
  | { phase: 'intro'; operator?: boolean }
  | { phase: 'live'; status: PhoneStatus; operator: boolean; connected: boolean }
  | { phase: 'stopped'; message: string; /** show "Join again" */ again: boolean };

export type PhoneEvent =
  | { type: 'start' }
  | { type: 'socket-open' }
  | { type: 'socket-close'; code: number }
  | { type: 'message'; text: string }
  | { type: 'stop' };

export interface Effects {
  /** a signal from the operator to apply */
  signal?: Signal;
  /** status changed: re-apply video quality */
  status?: PhoneStatus;
  title?: string;
  /** vibrate briefly */
  vibrate?: boolean;
  /** stop camera and connections */
  teardown?: boolean;
  /** schedule a reconnect */
  reconnect?: boolean;
}

export const initialState = (): PhoneState => ({ phase: 'intro' });

/** State machine for the phone page. Returns the new state and what the caller must do. */
export function reduce(state: PhoneState, ev: PhoneEvent): { state: PhoneState; fx: Effects } {
  const none: Effects = {};
  switch (ev.type) {
    case 'start':
      return { state: { phase: 'live', status: 'waiting', operator: state.phase === 'intro' && state.operator === true, connected: false }, fx: none };
    case 'stop':
      return { state: { phase: 'stopped', message: 'Stopped. Your camera is off.', again: true }, fx: { teardown: true } };
    case 'socket-open':
      return { state: state.phase === 'live' ? { ...state, connected: true } : state, fx: none };
    case 'socket-close': {
      const final = closeText(ev.code);
      if (final !== null) return { state: { phase: 'stopped', message: final, again: canJoinAgain(ev.code) }, fx: { teardown: true } };
      if (state.phase === 'stopped') return { state, fx: none };
      return { state: state.phase === 'live' ? { ...state, connected: false } : state, fx: { reconnect: true } };
    }
    case 'message': {
      const m = parseMessage(ev.text) as (ToPhone & { t: string }) | null;
      if (!m) return { state, fx: none };
      if (m.t === 'welcome') {
        const fx: Effects = { title: roomTitle(m.room), status: 'waiting' };
        if (state.phase === 'intro') return { state: { ...state, operator: !!m.operator }, fx: { title: fx.title } };
        if (state.phase !== 'live') return { state, fx: { title: fx.title } };
        return { state: { ...state, status: 'waiting', operator: !!m.operator, connected: true }, fx };
      }
      if (state.phase === 'intro' && m.t === 'operator') return { state: { ...state, operator: !!m.present }, fx: none };
      if (state.phase !== 'live') return { state, fx: none };
      if (m.t === 'operator') return { state: { ...state, operator: !!m.present }, fx: none };
      if (m.t === 'room') return { state, fx: { title: roomTitle(m.room) } };
      if (m.t === 'status') {
        if (!(m.status in QUALITY)) return { state, fx: none };
        return { state: { ...state, status: m.status }, fx: { status: m.status, vibrate: m.status === 'live' && state.status !== 'live' } };
      }
      if (m.t === 'signal') return { state, fx: { signal: m.data } };
      return { state, fx: none };
    }
  }
}

export const roomTitle = (r: RoomInfo | undefined): string => (r && typeof r.title === 'string' && r.title.trim() ? r.title.trim() : DEFAULT_TITLE);

// Silence unused import warnings for constants kept for documentation of valid codes.
void ROOM_ALPHABET; void ROOM_LEN;
