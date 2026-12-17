/**
 * Crowd Cameras: audience phones join a "room" by scanning a QR code and stream their camera live to the operator's app.
 *
 * Three parts share this file (it is the contract between them, keep it dependency-free):
 *  - the relay (crowd-relay/: a Cloudflare Worker + one Durable Object per room; vite-plugins/crowd-relay.ts is a local stand-in with the
 *    same HTTP and WebSocket API, both built on crowd-relay/shared/room.ts), which only passes small JSON messages around and never sees video;
 *  - the phone page (crowd-relay/phone/), which the QR code opens;
 *  - the operator side in the app (src/io/crowd.ts + the Crowd Cameras node).
 * Video goes phone -> operator with WebRTC (the phone offers, send-only video, no sound), through TURN when a direct path fails.
 *
 * HTTP API of a relay (base URL = the relay's origin, e.g. https://rsmps-crowd.example.workers.dev):
 *   POST /api/rooms            body {title?: string, kind?: 'cameras' | 'wall'} -> 200 {room, key, expiresAt, kind}   (makes a room; key = operator secret; kind defaults to 'cameras')
 *   GET  /api/ice?room=<room>[&turn=1]                       -> 200 {iceServers, turn: boolean, capped?: true}; STUN only unless turn=1 (a phone whose direct connection failed),
 *                                                               then 3 h TURN credentials, only while the safety cap allows (TURN_SAFE_GB, default 500 GB per rolling 30 days, 0..900;
 *                                                               Cloudflare itself has no spending cap); 404 when the room does not exist
 *   GET  /j/<room>                                           -> the phone page (crowd.html), which reads the room from its path
 *   GET  /w/<room>                                           -> the Screen Wall page (wall.html), same
 *   GET  /api/health                                         -> 200 {ok: true, version, features?: string[], turn?: boolean, turnUsedGB?: number, turnCapGB?: number}   (features has 'wall' from relay version 2 on)
 * WebSocket:
 *   /api/rooms/<room>/ws?role=op              the operator (one at a time; a second operator socket replaces the first, and the first is closed with
 *                                             CLOSE.kicked). Its first message must be {t:'auth', key} within AUTH_TIMEOUT_MS (keys stay out of URLs and logs).
 *   /api/rooms/<room>/ws?role=phone           an audience phone (cameras rooms only)
 *   /api/rooms/<room>/ws?role=screen          a Screen Wall screen (wall rooms only, at most MAX_SCREENS)
 * The relay closes a socket with a CLOSE code below when the request is refused.
 */

/** Room codes are short (they go into a QR code): 10 characters from an alphabet without look-alikes. */
export const ROOM_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const ROOM_LEN = 10;
/** Operator key: 128 bits as 32 hex characters. */
export const KEY_HEX_LEN = 32;
/** A room with no operator connected is forgotten after this long (the operator may reload the page meanwhile). */
export const ROOM_IDLE_MS = 15 * 60_000;
/** Phones connected to one room at most (waiting + approved + live). Further phones get CLOSE.full. */
export const MAX_PHONES = 60;
/** Screens in one wall room at most (the number of wall codes). Further screens get CLOSE.full. */
export const MAX_SCREENS = 48;
/** The relay's own version: 2 = knows Screen Wall rooms. */
export const RELAY_VERSION = '2';
/** What a room is for. */
export type RoomKind = 'cameras' | 'wall';
export const isRoomKind = (v: unknown): v is RoomKind => v === 'cameras' || v === 'wall';
/** The operator must send {t:'auth', key} this soon after its socket opens, else the relay closes it with CLOSE.badKey. */
export const AUTH_TIMEOUT_MS = 5000;
/** Per socket: messages per second the relay accepts, and the burst size. Excess messages are dropped; sustained excess closes the socket. */
export const RATE_PER_SEC = 50;
export const RATE_BURST = 200;
/** Biggest single message the relay accepts (SDP offers are a few KB). */
export const MAX_MESSAGE_BYTES = 64 * 1024;
/** Phone names are cut to this many characters. */
export const MAX_NAME = 24;

export const CLOSE = {
  unknownRoom: 4404,
  badKey: 4401,
  full: 4429,
  kicked: 4403,
  roomClosed: 4410,
  badMessage: 4400,
} as const;

export const isRoomCode = (s: string): boolean => s.length === ROOM_LEN && [...s].every((c) => ROOM_ALPHABET.includes(c));
/** A phone page's random id for its tab (16 hex characters), the same after a reconnect or page reload. */
export const isClientId = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{16}$/.test(s);
export const isKey = (s: string): boolean => /^[0-9a-f]{32}$/.test(s);

/** What the operator decided about a phone. The phone shows it to its owner. */
export type PhoneStatus =
  /** joined, the operator has not decided yet (the operator sees a small preview, nothing is on the screen) */
  | 'waiting'
  /** accepted: may be put on screen at any moment */
  | 'approved'
  /** on the screen right now (the phone sends its best picture and says "You're on screen") */
  | 'live';

/** Text the operator sets for the room, shown on the phone before the person presses Start. */
export interface RoomInfo {
  /** e.g. "Live at the Concert Hall". Empty = a neutral default on the phone. */
  title: string;
}

/** WebRTC signalling payload, passed through untouched. */
export type Signal = { sdp: RTCSessionDescriptionInit } | { candidate: RTCIceCandidateInit | null };

// ---- relay -> phone ------------------------------------------------------------------------------------------------
export type ToPhone =
  /** first message after the socket opens: the phone's id in this room and the room text */
  | { t: 'welcome'; id: string; room: RoomInfo; operator: boolean }
  /** the operator connected / disconnected (the phone keeps its socket and waits) */
  | { t: 'operator'; present: boolean }
  /** from the operator: */
  | { t: 'status'; status: PhoneStatus }
  | { t: 'signal'; data: Signal }
  | { t: 'room'; room: RoomInfo }
  /** the operator asks this phone to switch route and offer again: 'turn' = fetch TURN first, 'direct' = back to STUN only */
  | { t: 'route'; want: RouteWant };

/** What the operator asks a device to do about its route (delay manager). */
export type RouteWant = 'turn' | 'direct';
export const isRouteWant = (v: unknown): v is RouteWant => v === 'turn' || v === 'direct';

// ---- phone -> relay (forwarded to the operator with `from` added) ---------------------------------------------------------
export type FromPhone =
  /**
   * after the person pressed Start (and again after a reconnect). `camera`: front ('user') or back ('environment').
   * `client`: the tab's random id, so that a phone that reconnects (new phone id) is recognised, and a removed person stays removed.
   */
  | { t: 'hello'; name: string; camera: 'user' | 'environment' | 'none'; client?: string }
  | { t: 'signal'; data: Signal }
  /** the person pressed Stop: the operator drops the picture at once (the socket is closed right after) */
  | { t: 'bye' }
  /** answer to a `route` request: did this device get TURN servers (false = no key or budget used up)? */
  | { t: 'route-result'; turn: boolean };

// ---- relay -> operator ----------------------------------------------------------------------------------------------
export type ToOperator =
  /** first message: who is in the room now (also after an operator reconnect) */
  | { t: 'welcome'; room: string; info: RoomInfo; expiresAt: number; phones: { id: string; name: string }[]; /** only in wall rooms (the "phones" are screens then) */ kind?: RoomKind }
  | { t: 'joined'; id: string }
  | { t: 'left'; id: string }
  /** a phone's message, with the relay-assigned sender id */
  | ({ from: string } & (FromPhone | FromScreen));

// ---- operator -> relay ----------------------------------------------------------------------------------------------
export type FromOperator =
  /** the first message of an operator socket */
  | { t: 'auth'; key: string }
  | { t: 'status'; to: string; status: PhoneStatus }
  | { t: 'signal'; to: string; data: Signal }
  /** remove a phone from the room (its socket is closed with CLOSE.kicked; the room remembers its `client` id and refuses it again with CLOSE.kicked) */
  | { t: 'kick'; to: string }
  | { t: 'room'; info: RoomInfo }
  /** wall rooms only, to one screen (see ToScreen) */
  | { t: 'show'; to: string; what: 'code' | 'picture' | 'blank'; code?: number; n?: number }
  | { t: 'place'; to: string; m: number[] | null; pw: number; ph: number }
  | { t: 'camera'; to: string; on: boolean }
  /** to one phone or screen: switch route (see RouteWant) */
  | { t: 'route'; to: string; want: RouteWant }
  /** wall rooms only: who this screen gets the picture from (null = the operator) and who it passes it on to (screen ids of this room) */
  | { t: 'tree'; to: string; parent: string | null; children: string[] }
  /** wall rooms only: signalling between two screens, passed on by the operator. `peer` = the screen it is for (the relay swaps it to the sender on delivery) */
  | { t: 'peer-signal'; to: string; peer: string; data: Signal }
  /** wall rooms only: play the picture this many ms later than you receive it, so all screens show the same moment (see wall-tree.ts) */
  | { t: 'delay'; to: string; ms: number }
  /** end the room for everyone */
  | { t: 'close' };

// ---- Screen Wall (wall rooms): a screen is a phone-like peer with its own messages -------------------------------------
/** screen -> operator (forwarded with `from` added). w, h = the page's size in CSS px, dpr = device pixel ratio; sent again on resize / rotate. */
export type FromScreen =
  | { t: 'hello'; name: string; client: string; w: number; h: number; dpr: number }
  | { t: 'signal'; data: Signal }
  | { t: 'bye' }
  | { t: 'route-result'; turn: boolean }
  /** signalling for another screen (its parent or one of its children in the tree); `peer` = that screen's id */
  | { t: 'peer-signal'; peer: string; data: Signal }
  /**
   * every 5 s: how this screen's own incoming link is doing (from its getStats). The "got it" feedback for links the operator cannot see.
   * `delayMs` = this hop only (half the round trip); the operator adds the hops up the tree. `lan` = the pair of addresses in use is on one local network.
   */
  | { t: 'link'; rttMs: number | null; lossPct: number; fps: number; delayMs: number; lan?: boolean }
  /**
   * fingers on this screen while it shows the picture: `p` = at most 10 {id 0..9, x, y 0..1 of the page, down}; `down: false` = lifted.
   * Sent at once on down and up, moves at most 30 a second, and every 400 ms for held fingers. Over the data channel to the operator when the
   * screen has one, else over this socket. The relay validates it and rate-limits it per screen.
   */
  | { t: 'touch'; p: { id: number; x: number; y: number; down: boolean }[] };

/** operator -> screen. `show.code` = which wall code to draw (0-based), `n` = the screen's number (1-based) for the small corner label. */
export type ToScreen =
  | { t: 'welcome'; id: string; room: RoomInfo; operator: boolean }
  | { t: 'operator'; present: boolean }
  | { t: 'show'; what: 'code' | 'picture' | 'blank'; code?: number; n?: number }
  /** the CSS matrix3d (16 numbers) for the picture element and the wall picture's pixel size; null = this screen is not in the picture */
  | { t: 'place'; m: number[] | null; pw: number; ph: number }
  | { t: 'camera'; on: boolean }
  | { t: 'signal'; data: Signal }
  | { t: 'room'; room: RoomInfo }
  | { t: 'route'; want: RouteWant }
  | { t: 'tree'; parent: string | null; children: string[] }
  /** `peer` = the screen the signal comes from */
  | { t: 'peer-signal'; peer: string; data: Signal }
  | { t: 'delay'; ms: number };

/** Video sent by a phone, by status. `scale` = scaleResolutionDownBy of the 1280x720 capture. */
export const QUALITY: Record<PhoneStatus, { maxBitrate: number; scale: number; maxFramerate: number }> = {
  waiting: { maxBitrate: 150_000, scale: 4, maxFramerate: 10 },
  approved: { maxBitrate: 350_000, scale: 2, maxFramerate: 20 },
  live: { maxBitrate: 1_500_000, scale: 1, maxFramerate: 30 },
};

/** Parse a message from text; null when it is not JSON or not an object with a string `t`. */
export function parseMessage(text: string): { t: string; [k: string]: unknown } | null {
  if (text.length > MAX_MESSAGE_BYTES) return null;
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) && typeof v.t === 'string' ? v : null;
  } catch {
    return null;
  }
}
