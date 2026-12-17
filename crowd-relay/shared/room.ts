/**
 * Crowd Cameras: the rules of one room, shared by the Cloudflare relay (crowd-relay/) and the local stand-in (vite-plugins/crowd-relay.ts).
 * Pure logic: no Node or Cloudflare APIs. The caller wraps each socket in a Peer and feeds events in.
 */
import { TouchLimiter, checkDelay, checkLink, checkPeer, checkPlace, checkShow, checkSize, checkTouch, checkTree } from './wall';
import {
  CLOSE,
  RATE_BURST,
  RATE_PER_SEC,
  isClientId,
  isRouteWant,
  KEY_HEX_LEN,
  MAX_MESSAGE_BYTES,
  MAX_NAME,
  MAX_PHONES,
  MAX_SCREENS,
  isRoomKind,
  type RoomKind,
  ROOM_ALPHABET,
  ROOM_IDLE_MS,
  ROOM_LEN,
  parseMessage,
  type FromOperator,
  type PhoneStatus,
  type RoomInfo,
  type ToOperator,
  type ToPhone,
  type ToScreen,
} from './protocol';

export interface Peer {
  send(text: string): void;
  close(code: number, reason: string): void;
}

/** Longest room title kept. */
export const MAX_TITLE = 80;

/** random bytes source, for example (n) => crypto.getRandomValues(new Uint8Array(n)) */
export type RandomBytes = (n: number) => Uint8Array;

/** A new room code: ROOM_LEN characters of ROOM_ALPHABET, every character equally likely. */
export function newRoomCode(randomBytes: RandomBytes): string {
  const limit = 256 - (256 % ROOM_ALPHABET.length);
  let out = '';
  while (out.length < ROOM_LEN) {
    for (const b of randomBytes(ROOM_LEN * 2)) {
      if (b < limit && out.length < ROOM_LEN) out += ROOM_ALPHABET[b % ROOM_ALPHABET.length];
    }
  }
  return out;
}

/** A new operator key: 16 random bytes as hex. */
export function newKey(randomBytes: RandomBytes): string {
  let out = '';
  for (const b of randomBytes(KEY_HEX_LEN / 2)) out += b.toString(16).padStart(2, '0');
  return out;
}

/** Compare two strings without stopping at the first difference. */
export function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/** What a room keeps between wake-ups (the Cloudflare relay stores this). */
export interface RoomState {
  code: string;
  key: string;
  info: RoomInfo;
  nextId: number;
  /** when the operator was last seen (or the room was made) */
  idleSince: number;
  closed: boolean;
  /** client ids of removed phones (a removed person cannot rejoin with the same tab) */
  kicked: string[];
  /** 'wall' = a Screen Wall room (screens, no phones); missing in older saved rooms = 'cameras' */
  kind?: RoomKind;
}

/** Most removed client ids remembered. */
const MAX_KICKED = 500;
/** Messages dropped in a row before the socket is closed. */
const MAX_DROPPED_IN_A_ROW = 400;
/** Candidates in one signal; SDP is at most a few KB. */
const MAX_SDP = 32 * 1024;

const STATUSES: PhoneStatus[] = ['waiting', 'approved', 'live'];
const CAMERAS = ['user', 'environment', 'none'];
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const cleanTitle = (v: unknown): string => (typeof v === 'string' ? v.slice(0, MAX_TITLE) : '');

interface PhoneSlot {
  peer: Peer;
  name: string;
  client?: string;
  /** a Screen Wall screen (ids start with 's'; phones' with 'p') */
  screen: boolean;
  /** rate limit of this screen's `touch` messages (made on the first one) */
  touch?: TouchLimiter;
}

/** A signalling payload that is well formed: {sdp: {type, sdp}} or {candidate: object | null}. */
export function validSignal(d: unknown): boolean {
  if (!isObj(d)) return false;
  if ('sdp' in d) return isObj(d.sdp) && typeof d.sdp.type === 'string' && typeof d.sdp.sdp === 'string' && d.sdp.sdp.length <= MAX_SDP;
  if ('candidate' in d) return d.candidate === null || isObj(d.candidate);
  return false;
}

export class Room {
  readonly code: string;
  readonly key: string;
  info: RoomInfo;
  closed: boolean;
  private nextId: number;
  private idleSince: number;
  private operator: Peer | null = null;
  private phones = new Map<string, PhoneSlot>();
  private byPeer = new Map<Peer, string>();
  /** operator sockets that have not sent {t:'auth'} yet */
  private pendingOps = new Set<Peer>();
  readonly kind: RoomKind;
  private kicked: string[];
  private buckets = new Map<Peer, { tokens: number; at: number; dropped: number }>();

  constructor(state: { code: string; key: string; info?: RoomInfo; nextId?: number; idleSince: number; closed?: boolean; kicked?: string[]; kind?: RoomKind }) {
    this.kind = isRoomKind(state.kind) ? state.kind : 'cameras';
    this.code = state.code;
    this.key = state.key;
    this.info = { title: cleanTitle(state.info?.title) };
    this.nextId = state.nextId ?? 1;
    this.idleSince = state.idleSince;
    this.closed = state.closed ?? false;
    this.kicked = (state.kicked ?? []).filter(isClientId).slice(-MAX_KICKED);
  }

  state(): RoomState {
    return { code: this.code, key: this.key, info: this.info, nextId: this.nextId, idleSince: this.idleSince, closed: this.closed, kicked: [...this.kicked], ...(this.kind === 'wall' ? { kind: this.kind } : {}) };
  }

  /** The operator is away and has been for ROOM_IDLE_MS (or the room was closed). */
  expired(now: number): boolean {
    return this.closed || (!this.operator && now - this.idleSince > ROOM_IDLE_MS);
  }

  /** When the room dies if the operator stays away. */
  expiresAt(now: number): number {
    return (this.operator ? now : this.idleSince) + ROOM_IDLE_MS;
  }

  hasOperator(): boolean {
    return !!this.operator;
  }

  phoneCount(): number {
    return this.phones.size;
  }

  phoneName(id: string): string | undefined {
    return this.phones.get(id)?.name;
  }

  idOf(peer: Peer): string | undefined {
    return this.byPeer.get(peer);
  }

  /** An operator socket opened: it must authenticate with its first message (see authTimeout). */
  awaitOperator(peer: Peer): void {
    if (this.closed) {
      refuse(peer, CLOSE.unknownRoom, 'room closed');
      return;
    }
    this.pendingOps.add(peer);
  }

  isPending(peer: Peer): boolean {
    return this.pendingOps.has(peer);
  }

  isOperator(peer: Peer): boolean {
    return peer === this.operator;
  }

  /** The AUTH_TIMEOUT_MS timer fired: a socket that has still not authenticated is closed. */
  authTimeout(peer: Peer): void {
    if (this.pendingOps.delete(peer)) close(peer, CLOSE.badKey, 'no key');
  }

  phoneClient(id: string): string | undefined {
    return this.phones.get(id)?.client;
  }

  /** Operator socket opened. Wrong key or closed room: the peer is closed and false returned. */
  openOperator(key: string, peer: Peer, now: number): boolean {
    if (this.closed) return refuse(peer, CLOSE.unknownRoom, 'room closed');
    if (!safeEqual(key, this.key)) return refuse(peer, CLOSE.badKey, 'bad key');
    this.pendingOps.delete(peer);
    this.restoreOperator(peer);
    this.idleSince = now;
    this.sendOperator({ t: 'welcome', room: this.code, info: this.info, expiresAt: this.expiresAt(now), phones: [...this.phones].map(([id, p]) => ({ id, name: p.name })), ...(this.kind === 'wall' ? { kind: this.kind } : {}) });
    for (const p of this.phones.values()) send(p.peer, { t: 'operator', present: true } satisfies ToPhone);
    return true;
  }

  /** Phone socket opened (cameras rooms). Returns its id, or null when the room is full, closed or a wall room (the peer is closed). */
  openPhone(peer: Peer, now: number): string | null {
    return this.openMember(peer, false);
  }

  /** Screen socket opened (wall rooms). Same as openPhone for the other kind of room. */
  openScreen(peer: Peer, now: number): string | null {
    return this.openMember(peer, true);
  }

  private openMember(peer: Peer, screen: boolean): string | null {
    if (this.closed) {
      refuse(peer, CLOSE.unknownRoom, 'room closed');
      return null;
    }
    if ((this.kind === 'wall') !== screen) {
      refuse(peer, CLOSE.badMessage, screen ? 'not a wall room' : 'this is a wall room');
      return null;
    }
    if (this.phones.size >= (screen ? MAX_SCREENS : MAX_PHONES)) {
      refuse(peer, CLOSE.full, 'room full');
      return null;
    }
    const id = `${screen ? 's' : 'p'}${this.nextId++}`;
    this.restorePhone(id, peer, '');
    send(peer, { t: 'welcome', id, room: this.info, operator: !!this.operator } satisfies ToPhone);
    this.sendOperator({ t: 'joined', id });
    return id;
  }

  /** Put a socket that survived a restart back in place (no messages are sent). */
  restoreOperator(peer: Peer): void {
    if (this.operator && this.operator !== peer) {
      const old = this.operator;
      this.operator = null;
      try {
        old.close(CLOSE.kicked, 'replaced by another operator');
      } catch {
        /* already gone */
      }
    }
    this.operator = peer;
  }

  restorePhone(id: string, peer: Peer, name: string, client?: string): void {
    this.phones.set(id, { peer, name: name.slice(0, MAX_NAME), client: isClientId(client) ? client : undefined, screen: id.startsWith('s') });
    this.byPeer.set(peer, id);
    const n = Number(id.slice(1));
    if (Number.isInteger(n) && n >= this.nextId) this.nextId = n + 1;
  }

  /** A socket closed (by itself or by us). */
  disconnect(peer: Peer, now: number): void {
    this.pendingOps.delete(peer);
    this.buckets.delete(peer);
    if (peer === this.operator) {
      this.operator = null;
      this.idleSince = now;
      for (const p of this.phones.values()) send(p.peer, { t: 'operator', present: false } satisfies ToPhone);
      return;
    }
    const id = this.byPeer.get(peer);
    if (id === undefined) return;
    this.byPeer.delete(peer);
    this.phones.delete(id);
    this.sendOperator({ t: 'left', id });
  }

  /** A text message arrived from a socket. */
  message(peer: Peer, text: string, now: number): void {
    if (!this.allow(peer, now)) return;
    const msg = parseMessage(text);
    if (!msg) {
      // Only text that is not JSON at all (or is far too long) costs the sender its socket; other junk is ignored.
      if (text.length > MAX_MESSAGE_BYTES || !isJson(text)) close(peer, CLOSE.badMessage, 'bad message');
      return;
    }
    if (this.pendingOps.has(peer)) {
      if (msg.t === 'auth' && typeof msg.key === 'string') this.openOperator(msg.key, peer, now);
      else {
        this.pendingOps.delete(peer);
        close(peer, CLOSE.badKey, 'no key');
      }
    } else if (peer === this.operator) this.fromOperator(msg, now);
    else {
      const id = this.byPeer.get(peer);
      if (id !== undefined) this.fromPhone(id, msg, now);
    }
  }

  /** Token bucket per socket: RATE_PER_SEC messages a second, bursts up to RATE_BURST. Excess is dropped; a long run of excess closes the socket. */
  private allow(peer: Peer, now: number): boolean {
    let b = this.buckets.get(peer);
    if (!b) {
      b = { tokens: RATE_BURST, at: now, dropped: 0 };
      this.buckets.set(peer, b);
    }
    b.tokens = Math.min(RATE_BURST, b.tokens + ((now - b.at) / 1000) * RATE_PER_SEC);
    b.at = now;
    if (b.tokens >= 1) {
      b.tokens -= 1;
      b.dropped = 0;
      return true;
    }
    if (++b.dropped > MAX_DROPPED_IN_A_ROW) close(peer, CLOSE.badMessage, 'too many messages');
    return false;
  }

  private fromPhone(id: string, msg: { t: string; [k: string]: unknown }, now: number): void {
    const slot = this.phones.get(id);
    if (!slot) return;
    if (slot.screen) return this.fromScreen(id, slot, msg, now);
    switch (msg.t) {
      case 'hello': {
        if (typeof msg.name !== 'string' || typeof msg.camera !== 'string' || !CAMERAS.includes(msg.camera)) return;
        const client = isClientId(msg.client) ? msg.client : undefined;
        if (client && this.kicked.includes(client)) {
          this.phones.delete(id);
          this.byPeer.delete(slot.peer);
          close(slot.peer, CLOSE.kicked, 'removed');
          this.sendOperator({ t: 'left', id });
          return;
        }
        slot.name = msg.name.slice(0, MAX_NAME);
        slot.client = client;
        this.sendOperator({ from: id, t: 'hello', name: slot.name, camera: msg.camera as 'user' | 'environment' | 'none', ...(client ? { client } : {}) });
        return;
      }
      case 'signal':
        if (validSignal(msg.data)) this.sendOperator({ from: id, t: 'signal', data: msg.data as never });
        return;
      case 'bye':
        this.sendOperator({ from: id, t: 'bye' });
        return;
      case 'route-result':
        if (typeof msg.turn === 'boolean') this.sendOperator({ from: id, t: 'route-result', turn: msg.turn });
        return;
    }
  }

  private fromScreen(id: string, slot: PhoneSlot, msg: { t: string; [k: string]: unknown }, now: number): void {
    switch (msg.t) {
      case 'hello': {
        const size = checkSize(msg.w, msg.h, msg.dpr);
        if (typeof msg.name !== 'string' || !isClientId(msg.client) || !size) return;
        if (this.kicked.includes(msg.client)) {
          this.phones.delete(id);
          this.byPeer.delete(slot.peer);
          close(slot.peer, CLOSE.kicked, 'removed');
          this.sendOperator({ t: 'left', id });
          return;
        }
        slot.name = msg.name.slice(0, MAX_NAME);
        slot.client = msg.client;
        this.sendOperator({ from: id, t: 'hello', name: slot.name, client: msg.client, ...size });
        return;
      }
      case 'signal':
        if (validSignal(msg.data)) this.sendOperator({ from: id, t: 'signal', data: msg.data as never });
        return;
      case 'bye':
        this.sendOperator({ from: id, t: 'bye' });
        return;
      case 'route-result':
        if (typeof msg.turn === 'boolean') this.sendOperator({ from: id, t: 'route-result', turn: msg.turn });
        return;
      case 'peer-signal': {
        const peer = checkPeer(msg.peer);
        if (peer && validSignal(msg.data)) this.sendOperator({ from: id, t: 'peer-signal', peer, data: msg.data as never });
        return;
      }
      case 'link': {
        const v = checkLink(msg);
        if (v) this.sendOperator({ from: id, t: 'link', ...v });
        return;
      }
      case 'touch': {
        const p = slot.client ? checkTouch(msg) : null; // only a screen that said hello
        if (!p || !p.length) return;
        const limiter = (slot.touch ??= new TouchLimiter());
        if (limiter.allow(now, p.some((x) => !x.down))) this.sendOperator({ from: id, t: 'touch', p });
        return;
      }
    }
  }

  private fromOperator(msg: { t: string; [k: string]: unknown }, now: number): void {
    const to = typeof msg.to === 'string' ? this.phones.get(msg.to) : undefined;
    switch (msg.t) {
      case 'show': {
        const v = to?.screen ? checkShow(msg) : null;
        if (to && v) send(to.peer, { t: 'show', ...v } satisfies ToScreen);
        return;
      }
      case 'place': {
        const v = to?.screen ? checkPlace(msg) : null;
        if (to && v) send(to.peer, { t: 'place', ...v } satisfies ToScreen);
        return;
      }
      case 'camera':
        if (to?.screen && typeof msg.on === 'boolean') send(to.peer, { t: 'camera', on: msg.on } satisfies ToScreen);
        return;
      case 'route':
        if (to && isRouteWant(msg.want)) send(to.peer, { t: 'route', want: msg.want } satisfies ToPhone | ToScreen);
        return;
      case 'tree': {
        const v = to?.screen ? checkTree(msg) : null;
        if (to && v) send(to.peer, { t: 'tree', ...v } satisfies ToScreen);
        return;
      }
      case 'peer-signal': {
        const peer = checkPeer(msg.peer);
        if (to?.screen && peer && this.phones.get(peer)?.screen && validSignal(msg.data)) send(to.peer, { t: 'peer-signal', peer, data: msg.data as never } satisfies ToScreen);
        return;
      }
      case 'delay': {
        const ms = to?.screen ? checkDelay(msg) : null;
        if (to && ms !== null) send(to.peer, { t: 'delay', ms } satisfies ToScreen);
        return;
      }
      case 'status':
        if (to && !to.screen && typeof msg.status === 'string' && STATUSES.includes(msg.status as PhoneStatus)) send(to.peer, { t: 'status', status: msg.status as PhoneStatus } satisfies ToPhone);
        return;
      case 'signal':
        if (to && validSignal(msg.data)) send(to.peer, { t: 'signal', data: msg.data as never } satisfies ToPhone);
        return;
      case 'kick': {
        if (!to) return;
        const id = msg.to as string;
        if (to.client && !this.kicked.includes(to.client)) {
          this.kicked.push(to.client);
          if (this.kicked.length > MAX_KICKED) this.kicked.shift();
        }
        this.phones.delete(id);
        this.byPeer.delete(to.peer);
        close(to.peer, CLOSE.kicked, 'removed');
        this.sendOperator({ t: 'left', id });
        return;
      }
      case 'room': {
        if (!isObj(msg.info)) return;
        this.info = { title: cleanTitle(msg.info.title) };
        for (const p of this.phones.values()) send(p.peer, { t: 'room', room: this.info } satisfies ToPhone);
        return;
      }
      case 'close':
        this.closeAll(now);
        return;
    }
  }

  /** End the room for everyone. */
  closeAll(now: number): void {
    this.closed = true;
    this.idleSince = now;
    const peers = [...this.phones.values()].map((p) => p.peer).concat([...this.pendingOps]);
    if (this.operator) peers.push(this.operator);
    this.pendingOps.clear();
    this.phones.clear();
    this.byPeer.clear();
    this.operator = null;
    for (const p of peers) close(p, CLOSE.roomClosed, 'room closed');
  }

  private sendOperator(msg: ToOperator): void {
    if (this.operator) send(this.operator, msg);
  }
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function send(peer: Peer, msg: unknown): void {
  try {
    peer.send(JSON.stringify(msg));
  } catch {
    /* socket already gone */
  }
}

function close(peer: Peer, code: number, reason: string): void {
  try {
    peer.close(code, reason);
  } catch {
    /* socket already gone */
  }
}

function refuse(peer: Peer, code: number, reason: string): false {
  close(peer, code, reason);
  return false;
}
