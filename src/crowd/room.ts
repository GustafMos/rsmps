/**
 * Crowd Cameras: the rules of one room, shared by the Cloudflare relay (crowd-relay/) and the local stand-in (vite-plugins/crowd-relay.ts).
 * Pure logic: no Node or Cloudflare APIs. The caller wraps each socket in a Peer and feeds events in.
 */
import {
  CLOSE,
  KEY_HEX_LEN,
  MAX_MESSAGE_BYTES,
  MAX_NAME,
  MAX_PHONES,
  ROOM_ALPHABET,
  ROOM_IDLE_MS,
  ROOM_LEN,
  parseMessage,
  type FromOperator,
  type PhoneStatus,
  type RoomInfo,
  type ToOperator,
  type ToPhone,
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
}

const STATUSES: PhoneStatus[] = ['waiting', 'approved', 'live'];
const CAMERAS = ['user', 'environment', 'none'];
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const cleanTitle = (v: unknown): string => (typeof v === 'string' ? v.slice(0, MAX_TITLE) : '');

interface PhoneSlot {
  peer: Peer;
  name: string;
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

  constructor(state: { code: string; key: string; info?: RoomInfo; nextId?: number; idleSince: number; closed?: boolean }) {
    this.code = state.code;
    this.key = state.key;
    this.info = { title: cleanTitle(state.info?.title) };
    this.nextId = state.nextId ?? 1;
    this.idleSince = state.idleSince;
    this.closed = state.closed ?? false;
  }

  state(): RoomState {
    return { code: this.code, key: this.key, info: this.info, nextId: this.nextId, idleSince: this.idleSince, closed: this.closed };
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

  /** Operator socket opened. Wrong key or closed room: the peer is closed and false returned. */
  openOperator(key: string, peer: Peer, now: number): boolean {
    if (this.closed) return refuse(peer, CLOSE.unknownRoom, 'room closed');
    if (!safeEqual(key, this.key)) return refuse(peer, CLOSE.badKey, 'bad key');
    this.restoreOperator(peer);
    this.idleSince = now;
    this.sendOperator({ t: 'welcome', room: this.code, info: this.info, expiresAt: this.expiresAt(now), phones: [...this.phones].map(([id, p]) => ({ id, name: p.name })) });
    for (const p of this.phones.values()) send(p.peer, { t: 'operator', present: true } satisfies ToPhone);
    return true;
  }

  /** Phone socket opened. Returns its id, or null when the room is full or closed (the peer is closed). */
  openPhone(peer: Peer, now: number): string | null {
    if (this.closed) {
      refuse(peer, CLOSE.unknownRoom, 'room closed');
      return null;
    }
    if (this.phones.size >= MAX_PHONES) {
      refuse(peer, CLOSE.full, 'room full');
      return null;
    }
    const id = `p${this.nextId++}`;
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

  restorePhone(id: string, peer: Peer, name: string): void {
    this.phones.set(id, { peer, name: name.slice(0, MAX_NAME) });
    this.byPeer.set(peer, id);
    const n = Number(id.slice(1));
    if (Number.isInteger(n) && n >= this.nextId) this.nextId = n + 1;
  }

  /** A socket closed (by itself or by us). */
  disconnect(peer: Peer, now: number): void {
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
    const msg = parseMessage(text);
    if (!msg) {
      // Only text that is not JSON at all (or is far too long) costs the sender its socket; other junk is ignored.
      if (text.length > MAX_MESSAGE_BYTES || !isJson(text)) close(peer, CLOSE.badMessage, 'bad message');
      return;
    }
    if (peer === this.operator) this.fromOperator(msg, now);
    else {
      const id = this.byPeer.get(peer);
      if (id !== undefined) this.fromPhone(id, msg);
    }
  }

  private fromPhone(id: string, msg: { t: string; [k: string]: unknown }): void {
    const slot = this.phones.get(id);
    if (!slot) return;
    switch (msg.t) {
      case 'hello': {
        if (typeof msg.name !== 'string' || typeof msg.camera !== 'string' || !CAMERAS.includes(msg.camera)) return;
        slot.name = msg.name.slice(0, MAX_NAME);
        this.sendOperator({ from: id, t: 'hello', name: slot.name, camera: msg.camera as 'user' | 'environment' | 'none' });
        return;
      }
      case 'signal':
        if (isObj(msg.data)) this.sendOperator({ from: id, t: 'signal', data: msg.data as never });
        return;
      case 'bye':
        this.sendOperator({ from: id, t: 'bye' });
        return;
    }
  }

  private fromOperator(msg: { t: string; [k: string]: unknown }, now: number): void {
    const to = typeof msg.to === 'string' ? this.phones.get(msg.to) : undefined;
    switch (msg.t) {
      case 'status':
        if (to && typeof msg.status === 'string' && STATUSES.includes(msg.status as PhoneStatus)) send(to.peer, { t: 'status', status: msg.status as PhoneStatus } satisfies ToPhone);
        return;
      case 'signal':
        if (to && isObj(msg.data)) send(to.peer, { t: 'signal', data: msg.data as never } satisfies ToPhone);
        return;
      case 'kick': {
        if (!to) return;
        const id = msg.to as string;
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
    const peers = [...this.phones.values()].map((p) => p.peer);
    if (this.operator) peers.push(this.operator);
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
