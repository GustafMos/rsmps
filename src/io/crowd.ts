/**
 * Crowd Cameras, operator side: makes a room on a relay, keeps the operator WebSocket, answers each audience phone's WebRTC offer
 * (receive-only), keeps one hidden <video> per phone and draws the picture the Crowd Cameras node shows.
 * The wire format is crowd-relay/shared/protocol.ts. Pure decisions (who is drawn, layout, relay choice) live in crowd-compose.ts.
 *
 * Nothing here reaches the screen before the operator approves a phone: only `approved` / `live` phones are ever drawn.
 */
import type { BuiltInRelay } from './builtin-relay';
import { CLOSE, parseMessage, type FromOperator, type PhoneStatus, type Signal, type ToOperator } from '../../crowd-relay/shared/protocol';
import { CROWD_DEFAULTS, NO_RELAY_MESSAGE, chooseRelay, drawnIds, eligible, gridCells, joinUrl, liveUnion, lookOf, normalizeRelay, parseRelayAddress, pictureSize, placePicture, relayHint, resolveAlias, summaryLine, type CrowdLook, type RelayChoice } from './crowd-compose';
import { qrMatrix } from './qr';
import { LinkMonitor, type LinkHealth } from './link-health';
import { validSignal } from '../../crowd-relay/shared/room';

export type CrowdLinkState = 'connecting' | 'open' | 'offline' | 'ended';

export interface CrowdPhone {
  id: string;
  name: string;
  status: PhoneStatus;
  /** A picture is arriving. */
  connected: boolean;
  /** The hidden video that holds the phone's picture (draw it into a canvas for a thumbnail). */
  video: HTMLVideoElement;
  /** Route and delay of the picture's link (null until measured). */
  link: LinkHealth | null;
}

export interface CrowdRoomView {
  room: string;
  relay: string;
  joinUrl: string;
  title: string;
  link: CrowdLinkState;
  /** Plain words about a problem ('' = none). */
  error: string;
  /** Only phones whose owner pressed Start. */
  phones: CrowdPhone[];
  /** People who opened the join page but have not pressed Start yet. */
  lookers: number;
  /** Changes whenever anything in the room changes. */
  version: number;
}

export interface CrowdApi {
  /** Make a new room (on the node's relay, else the hosted one, else this page's own). Throws plain words when there is no relay. */
  create(opts?: { relay?: string; title?: string }): Promise<string>;
  /** Keep (or take up again after a reload) the connection to a room. False when its operator key is not known any more. */
  open(room: string): boolean;
  room(room: string): CrowdRoomView | null;
  /** Rooms this page knows. */
  subscribe(fn: () => void): () => void;
  approve(room: string, id: string): void;
  approveAll(room: string): void;
  kick(room: string, id: string): void;
  /** Phones that are drawn right now get status "live"; the ones that were live and are not any more go back to "approved". */
  setLive(room: string, ids: string[]): void;
  setTitle(room: string, title: string): void;
  /** New phones: wait for approval (default) or let everyone in at once. */
  setPolicy(room: string, policy: 'ask' | 'all'): void;
  close(room: string): void;
  /** Draw the picture of a node into `canvas` (sized by the caller). Also tells the phones which of them are on screen. */
  draw(room: string, look: CrowdLook, canvas: HTMLCanvasElement | OffscreenCanvas, now: number): void;
  /** One-line state for the node face. `relay` is the node's own relay address (to say "needs your relay" when there is no room). */
  summary(room: string, relay?: string): string;
  /** What a node without a room is waiting for: 'making' (a room is being made), 'setup' (no relay at all), 'make' (an address this app does not know yet). */
  hint(relay: string): 'making' | 'setup' | 'make';
  /** The relay a node would use now (this page's own stand-in, or the node's address; there is no shared one). */
  pickRelay(param: string): Promise<RelayChoice | null>;
  /** The relay address this person set up (remembered in this browser/app), or ''. */
  remembered(): string;
  /** Check what was typed: is it a relay that answers? On success it is remembered and returned. */
  connectRelay(input: string): Promise<{ ok: true; base: string } | { ok: false; why: string }>;
  /** Forget the remembered relay. */
  forgetRelay(): void;
  /** Desktop app: is this computer's built-in relay (no Cloudflare) available at all? */
  builtInAvailable(): boolean;
  /** Does a node with this Relay address use the built-in relay (desktop app, empty address, no relay of the person's own remembered)? */
  usesBuiltIn(relay: string): boolean;
  /** The address phones and screens use for a room on `base` (the computer's Wi-Fi address for the built-in relay, else `base`). */
  publicRelay(base: string): string;
  /** `base` is the built-in relay of this app (its loopback address) and that relay is not running now: such a room is gone. */
  builtInGone(base: string): boolean;
  /** Can phones on mobile data connect through this relay (does it have a TURN key)? 'unknown' for an old relay or before it was asked. */
  turnStatus(relay: string): 'on' | 'off' | 'unknown';
  /** TURN use in the last 30 days and the safety cap, in GB (null when the relay did not say). */
  turnUsage(relay: string): { used: number; cap: number } | null;
  /** Ask the relay once (cached per relay address; `again` asks again). Notifies when the answer changes. */
  checkTurn(relay: string, again?: boolean): Promise<void>;
}

const STORE = 'rsmps.crowd.';
const RELAY_KEY = 'rsmps.crowd.relay';
const BACKOFF = [1000, 2000, 4000, 8000, 15000];
const ENDED_CODES: number[] = [CLOSE.unknownRoom, CLOSE.badKey, CLOSE.roomClosed, CLOSE.kicked];
/** Phones remembered after they left (by client id), and "came back as" links, at most. */
const MAX_REMEMBERED = 100;
const MAX_PENDING = 50;

interface Stored {
  relay: string;
  key: string;
  title: string;
  policy: 'ask' | 'all';
  /** Statuses by phone id, so that a page reload does not put phones that are on screen back to waiting. */
  statuses: Record<string, PhoneStatus>;
}

interface PhoneRec {
  id: string;
  name: string;
  status: PhoneStatus;
  video: HTMLVideoElement;
  pc: RTCPeerConnection | null;
  connected: boolean;
  /** The person pressed Start (sent hello). Until then the phone is not listed or counted. */
  started: boolean;
  /** Candidates that arrived before the offer was applied. */
  pending: RTCIceCandidateInit[];
  chain: Promise<void>;
  /** The phone page's id for its tab (same after a reconnect). */
  client: string;
  /** Dropped: a negotiation that is still running must stop and close its connection. */
  dead: boolean;
}

interface RoomRec {
  room: string;
  relay: string;
  key: string;
  title: string;
  policy: 'ask' | 'all';
  link: CrowdLinkState;
  error: string;
  ws: WebSocket | null;
  attempt: number;
  timer: ReturnType<typeof setTimeout> | null;
  phones: Map<string, PhoneRec>;
  iceServers: RTCIceServer[] | null;
  version: number;
  lastLive: string;
  closed: boolean;
  /** What each drawer (a canvas of a node) drew last, and when: a phone is "live" while some drawer shows it. */
  drawers: Map<unknown, { at: number; ids: string[] }>;
  sweep: ReturnType<typeof setInterval> | null;
  /** client id -> the phone id it has now */
  clients: Map<string, string>;
  /** phones that left (network blip): client id -> what they were, for the phone that comes back */
  memory: Map<string, { status: PhoneStatus; name: string }>;
  /** old phone id -> the id it came back as (the node's "picked phone" keeps showing the same person) */
  alias: Map<string, string>;
  /** Delay manager: measures each phone's link and asks it to switch route when it is slow. */
  monitor: LinkMonitor;
}

const wsUrl = (relay: string, room: string): string => `${relay.replace(/^http/i, 'ws')}/api/rooms/${room}/ws?role=op`;

export class CrowdService implements CrowdApi {
  /** `builtIn`: the desktop app's own relay (undefined in the web version). */
  constructor(private builtIn?: BuiltInRelay) {}

  builtInAvailable(): boolean {
    return !!this.builtIn;
  }

  usesBuiltIn(relay: string): boolean {
    return !!this.builtIn && !normalizeRelay(relay) && !this.remembered();
  }

  publicRelay(base: string): string {
    return this.builtIn?.publicOf(base) ?? base;
  }

  builtInGone(base: string): boolean {
    return !!this.builtIn?.owns(base) && !this.builtIn.running();
  }

  private rooms = new Map<string, RoomRec>();
  private listeners = new Set<() => void>();
  private host: HTMLElement | null = null;
  private qrCache = new Map<string, boolean[][]>();
  private view = new Map<string, { version: number; v: CrowdRoomView }>();

  /* ------------------------------------------ relay + rooms ------------------------------------------ */

  /** Does this page's own address answer as a relay (the dev server)? null = not asked yet. */
  private standIn: boolean | null = null;

  private origin(): string {
    return typeof location !== 'undefined' && /^https?:$/.test(location.protocol) ? location.origin : '';
  }

  async pickRelay(param: string): Promise<RelayChoice | null> {
    const origin = this.origin();
    let originHasRelay = false;
    if (!param.trim() && origin) {
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        const j = res.ok ? ((await res.json()) as { ok?: boolean }) : null;
        originHasRelay = j?.ok === true;
      } catch {
        originHasRelay = false;
      }
      if (this.standIn !== originHasRelay) {
        this.standIn = originHasRelay;
        this.notify();
      }
    }
    let builtIn: string | undefined;
    if (!param.trim() && !originHasRelay && this.builtIn && !this.remembered()) builtIn = (await this.builtIn.ensure()).base; // throws plain words (declined, no network)
    return chooseRelay({ param, origin, originHasRelay, builtIn });
  }

  remembered(): string {
    try {
      return normalizeRelay(localStorage.getItem(RELAY_KEY) ?? '');
    } catch {
      return '';
    }
  }

  private turn = new Map<string, 'on' | 'off' | 'unknown'>();
  private turnAsked = new Set<string>();
  private usage = new Map<string, { used: number; cap: number }>();

  private noteUsage(base: string, j: { turnUsedGB?: unknown; turnCapGB?: unknown } | null): boolean {
    const u = typeof j?.turnUsedGB === 'number' && typeof j?.turnCapGB === 'number' ? { used: j.turnUsedGB, cap: j.turnCapGB } : null;
    const old = this.usage.get(base);
    if (!u) return this.usage.delete(base);
    this.usage.set(base, u);
    return !old || old.used !== u.used || old.cap !== u.cap;
  }

  turnUsage(relay: string): { used: number; cap: number } | null {
    return this.usage.get(this.relayBase(relay)) ?? null;
  }

  /** The address a node's Relay setting means right now, or ''. */
  private relayBase(relay: string): string {
    const own = normalizeRelay(relay);
    if (own) return own;
    const remembered = this.remembered();
    if (remembered) return remembered;
    return this.standIn ? this.origin() : '';
  }

  turnStatus(relay: string): 'on' | 'off' | 'unknown' {
    return this.turn.get(this.relayBase(relay)) ?? 'unknown';
  }

  async checkTurn(relay: string, again = false): Promise<void> {
    const base = this.relayBase(relay);
    if (!base || (!again && this.turnAsked.has(base))) return;
    this.turnAsked.add(base);
    let status: 'on' | 'off' | 'unknown' = 'unknown';
    let usageChanged = false;
    try {
      const res = await fetch(`${base}/api/health`, { cache: 'no-store' });
      const j = res.ok ? ((await res.json()) as { turn?: unknown; turnUsedGB?: unknown; turnCapGB?: unknown }) : null;
      status = typeof j?.turn === 'boolean' ? (j.turn ? 'on' : 'off') : 'unknown';
      usageChanged = this.noteUsage(base, j);
    } catch {
      status = 'unknown';
    }
    if (this.turn.get(base) !== status || usageChanged) {
      this.turn.set(base, status);
      this.notify();
    }
  }

  forgetRelay(): void {
    try {
      localStorage.removeItem(RELAY_KEY);
    } catch {
      /* private mode */
    }
    this.notify();
  }

  async connectRelay(input: string): Promise<{ ok: true; base: string } | { ok: false; why: string }> {
    const a = parseRelayAddress(input);
    if (!a.ok) return a;
    let res: Response;
    try {
      res = await fetch(`${a.base}/api/health`, { cache: 'no-store' });
    } catch {
      return { ok: false, why: `Could not reach ${a.base}. Check the address for typos and that you are online. A new relay can take a minute to start: wait a little and press Connect again.` };
    }
    let j: { ok?: boolean; turn?: unknown; turnUsedGB?: unknown; turnCapGB?: unknown } | null = null;
    try {
      j = res.ok ? ((await res.json()) as { ok?: boolean; turn?: unknown; turnUsedGB?: unknown; turnCapGB?: unknown }) : null;
    } catch {
      j = null;
    }
    if (j?.ok !== true) return { ok: false, why: `${a.base} answers, but it is not your relay (it did not say it is a Crowd Cameras relay). Copy the address Cloudflare shows after Deploy.` };
    this.turnAsked.add(a.base);
    this.turn.set(a.base, typeof j.turn === 'boolean' ? (j.turn ? 'on' : 'off') : 'unknown');
    this.noteUsage(a.base, j);
    try {
      localStorage.setItem(RELAY_KEY, a.base);
    } catch {
      /* private mode: the node still keeps the address in its own Relay address */
    }
    this.notify();
    return { ok: true, base: a.base };
  }

  hint(relay: string): 'making' | 'setup' | 'make' {
    return relayHint({ param: relay, remembered: this.remembered(), origin: this.origin(), standIn: this.standIn, builtIn: !!this.builtIn });
  }

  async create(opts: { relay?: string; title?: string } = {}): Promise<string> {
    const choice = await this.pickRelay(opts.relay ?? '');
    if (!choice) throw new Error(NO_RELAY_MESSAGE);
    let res: Response;
    try {
      res = await fetch(`${choice.base}/api/rooms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: opts.title ?? '' }) });
    } catch {
      throw new Error(`The relay at ${choice.base} cannot be reached. Check the address and your internet connection.`);
    }
    if (!res.ok) throw new Error(`The relay refused to make a room (${res.status}). Try again in a moment.`);
    const j = (await res.json()) as { room: string; key: string };
    const stored: Stored = { relay: choice.base, key: j.key, title: opts.title ?? '', policy: 'ask', statuses: {} };
    this.save(j.room, stored);
    this.open(j.room);
    return j.room;
  }

  open(room: string): boolean {
    const have = this.rooms.get(room);
    if (have && !have.closed) return true;
    const s = this.load(room);
    if (!s || this.builtInGone(s.relay)) return false; // a room on this computer's built-in relay does not outlive the relay
    const rec: RoomRec = { room, relay: s.relay, key: s.key, title: s.title, policy: s.policy, link: 'connecting', error: '', ws: null, attempt: 0, timer: null, phones: new Map(), iceServers: null, version: 0, lastLive: '', closed: false, drawers: new Map(), sweep: null, clients: new Map(), memory: new Map(), alias: new Map(), monitor: null as unknown as LinkMonitor };
    rec.monitor = new LinkMonitor((id, want) => this.send(rec, { t: 'route', to: id, want }), () => this.bump(rec));
    rec.sweep = setInterval(() => this.applyLive(rec), 1000);
    this.rooms.set(room, rec);
    this.connect(rec);
    this.bump(rec);
    return true;
  }

  room(room: string): CrowdRoomView | null {
    const r = this.rooms.get(room);
    if (!r) return null;
    const cached = this.view.get(room);
    if (cached && cached.version === r.version) return cached.v;
    const v: CrowdRoomView = {
      room,
      relay: r.relay,
      joinUrl: joinUrl(this.publicRelay(r.relay), room),
      title: r.title,
      link: r.link,
      error: r.error,
      phones: [...r.phones.values()].filter((p) => p.started).map((p) => ({ id: p.id, name: p.name, status: p.status, connected: p.connected, video: p.video, link: r.monitor.health(p.id) })),
      lookers: [...r.phones.values()].filter((p) => !p.started).length,
      version: r.version,
    };
    this.view.set(room, { version: r.version, v });
    return v;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  summary(room: string, relay = ''): string {
    const h = this.hint(relay);
    const v = this.room(room);
    const count = (st: PhoneStatus) => v?.phones.filter((p) => p.status === st).length ?? 0;
    return summaryLine({ room: v ? room : '', norelay: h === 'setup' && !v, needsRoom: h === 'make' && !v, ended: v?.link === 'ended', offline: v?.link === 'offline' || v?.link === 'connecting', waiting: count('waiting'), approved: count('approved'), live: count('live') });
  }

  /* ------------------------------------------- operator actions ------------------------------------------- */

  approve(room: string, id: string): void {
    const r = this.rooms.get(room);
    const p = r?.phones.get(id);
    if (!r || !p || p.status !== 'waiting') return;
    this.setStatus(r, p, 'approved');
  }

  approveAll(room: string): void {
    const r = this.rooms.get(room);
    if (!r) return;
    for (const p of r.phones.values()) if (p.started && p.status === 'waiting') this.setStatus(r, p, 'approved');
  }

  kick(room: string, id: string): void {
    const r = this.rooms.get(room);
    if (!r) return;
    this.send(r, { t: 'kick', to: id });
    this.dropPhone(r, id);
  }

  setLive(room: string, ids: string[]): void {
    const r = this.rooms.get(room);
    if (!r) return;
    const want = new Set(ids);
    for (const p of r.phones.values()) {
      if (want.has(p.id) && p.status === 'approved') this.setStatus(r, p, 'live');
      else if (!want.has(p.id) && p.status === 'live') this.setStatus(r, p, 'approved');
    }
  }

  setTitle(room: string, title: string): void {
    const r = this.rooms.get(room);
    if (!r) return;
    r.title = title.slice(0, 80);
    this.send(r, { t: 'room', info: { title: r.title } });
    this.persist(r);
    this.bump(r);
  }

  setPolicy(room: string, policy: 'ask' | 'all'): void {
    const r = this.rooms.get(room);
    if (!r || r.policy === policy) return;
    r.policy = policy;
    this.persist(r);
    if (policy === 'all') this.approveAll(room);
  }

  close(room: string): void {
    const r = this.rooms.get(room);
    if (r) {
      this.send(r, { t: 'close' });
      this.teardown(r);
      r.link = 'ended';
      this.bump(r);
    }
    try {
      sessionStorage.removeItem(STORE + room);
    } catch {
      /* private mode */
    }
    this.rooms.delete(room);
    this.view.delete(room);
    this.notify();
  }

  /* ----------------------------------------------- the picture ----------------------------------------------- */

  draw(room: string, look: CrowdLook, canvas: HTMLCanvasElement | OffscreenCanvas, now: number): void {
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const v = this.room(room);
    const phones = v?.phones ?? [];
    const r = this.rooms.get(room);
    if (r && look.pick) look = { ...look, pick: resolveAlias(r.alias, look.pick) };
    const ids = v ? drawnIds(look, phones, now) : [];
    // only the phones that are drawn are "on screen" (a node that is not wired or not shown does not call draw)
    if (r) {
      r.drawers.set(canvas, { at: Date.now(), ids });
      this.applyLive(r);
    }
    if (!v || ids.length === 0) {
      this.drawJoin(ctx, w, h, v, eligible(phones).length > 0 && look.show !== 'qr', room ? undefined : look.relay ?? '');
      return;
    }
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    const cells = ids.length === 1 ? [{ x: 0, y: 0, w, h }] : gridCells(ids.length, w, h);
    ids.forEach((id, i) => {
      const p = phones.find((x) => x.id === id);
      const vid = p?.video;
      if (!vid || vid.readyState < 2 || vid.videoWidth === 0) return;
      const pl = placePicture(vid.videoWidth, vid.videoHeight, cells[i], look.fit);
      ctx.drawImage(vid, pl.sx, pl.sy, pl.sw, pl.sh, pl.dx, pl.dy, pl.dw, pl.dh);
    });
  }

  /** Phones drawn by any node that drew lately are live, the others go back to approved (a node that stopped drawing is not "on screen"). */
  private applyLive(r: RoomRec): void {
    const now = Date.now();
    const ids = liveUnion(r.drawers.values(), now);
    for (const [k, d] of r.drawers) if (now - d.at > 2000) r.drawers.delete(k);
    const sig = ids.join(',');
    if (sig === r.lastLive) return;
    r.lastLive = sig;
    this.setLive(r.room, ids);
  }

  /** The big join code (good on a big screen): QR on the left, the words on the right; stacked on a tall picture. */
  private drawJoin(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, w: number, h: number, v: CrowdRoomView | null, nobody: boolean, relay?: string): void {
    ctx.fillStyle = '#0b0b10';
    ctx.fillRect(0, 0, w, h);
    if (!v) {
      const hint = relay === undefined ? 'making' : this.hint(relay);
      if (hint === 'making') {
        this.centerText(ctx, 'Making the room…', w / 2, h / 2, Math.round(h * 0.06), '#aab');
      } else {
        const big = Math.round(Math.min(h * 0.09, w * 0.06));
        const maxW = w * 0.86;
        this.fitText(ctx, hint === 'setup' ? 'Set up your relay first' : 'Make a new room first', w / 2, h * 0.38, maxW, big, '#fff', 'center', true);
        this.fitText(ctx, hint === 'setup' ? '(one time, free): select this node' : 'Select this node and press Make a new room', w / 2, h * 0.38 + big * 1.4, maxW, Math.round(big * 0.7), '#cfd0ff', 'center', false);
        this.fitText(ctx, hint === 'setup' ? 'Press Deploy to Cloudflare, then paste the address it shows' : 'This node points at a relay this app does not know yet', w / 2, h * 0.38 + big * 2.5, maxW, Math.round(big * 0.5), '#99a', 'center', false);
      }
      return;
    }
    let m = this.qrCache.get(v.joinUrl);
    if (!m) {
      m = qrMatrix(v.joinUrl);
      if (this.qrCache.size > 8) this.qrCache.clear();
      this.qrCache.set(v.joinUrl, m);
    }
    const wide = w >= h * 1.2;
    const qr = Math.floor(wide ? Math.min(h * 0.84, w * 0.46) : Math.min(w * 0.84, h * 0.5));
    const qx = wide ? Math.round(w * 0.05) : Math.round((w - qr) / 2);
    const qy = wide ? Math.round((h - qr) / 2) : Math.round(h * 0.05);
    const quiet = 3;
    const cell = qr / (m.length + quiet * 2);
    ctx.fillStyle = '#fff';
    ctx.fillRect(qx, qy, qr, qr);
    ctx.fillStyle = '#000';
    for (let y = 0; y < m.length; y++) for (let x = 0; x < m.length; x++) if (m[y][x]) ctx.fillRect(Math.floor(qx + (x + quiet) * cell), Math.floor(qy + (y + quiet) * cell), Math.ceil(cell), Math.ceil(cell));
    const tx = wide ? qx + qr + w * 0.04 : w / 2;
    const tw = wide ? w - tx - w * 0.04 : w * 0.9;
    const ty = wide ? h * 0.36 : qy + qr + h * 0.08;
    const big = Math.round(Math.min(tw / 11, wide ? h * 0.1 : h * 0.06));
    const align = wide ? 'left' : 'center';
    this.fitText(ctx, 'Scan to share your camera', tx, ty, tw, big, '#fff', align, true);
    if (v.title) this.fitText(ctx, v.title, tx, ty + big * 1.5, tw, Math.round(big * 0.7), '#cfd0ff', align, false);
    this.fitText(ctx, nobody ? 'Waiting for someone to be shown…' : v.joinUrl.replace(/^https?:\/\//, ''), tx, ty + big * (v.title ? 2.7 : 1.7), tw, Math.round(big * 0.5), '#99a', align, false);
  }

  private centerText(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string): void {
    ctx.fillStyle = color;
    ctx.font = `600 ${size}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  }

  private fitText(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, size: number, color: string, align: 'left' | 'center', bold: boolean): void {
    let s = Math.max(8, size);
    ctx.font = `${bold ? 700 : 500} ${s}px system-ui, sans-serif`;
    const mw = ctx.measureText(text).width;
    if (mw > maxW) {
      s = Math.max(8, Math.floor((s * maxW) / mw));
      ctx.font = `${bold ? 700 : 500} ${s}px system-ui, sans-serif`;
    }
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  }

  /* --------------------------------------------- connection --------------------------------------------- */

  private connect(r: RoomRec): void {
    if (r.closed) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl(r.relay, r.room));
    } catch {
      this.retry(r);
      return;
    }
    r.ws = ws;
    ws.onopen = () => {
      if (r.ws === ws) ws.send(JSON.stringify({ t: 'auth', key: r.key } satisfies FromOperator)); // the key is the first message, never part of the URL
    };
    ws.onmessage = (ev) => {
      const m = typeof ev.data === 'string' ? parseMessage(ev.data) : null;
      if (m) this.onMessage(r, m as unknown as ToOperator);
    };
    ws.onclose = (ev) => {
      if (r.ws !== ws || r.closed) return;
      r.ws = null;
      if (ENDED_CODES.includes(ev.code)) {
        const elsewhere = ev.code === CLOSE.kicked; // the relay lets one operator in: a newer window took over, this one must not fight for it
        r.link = 'ended';
        r.error = elsewhere ? 'This room is open in another window.' : 'This room has ended. Make a new one.';
        this.teardown(r);
        if (!elsewhere) {
          try {
            sessionStorage.removeItem(STORE + r.room);
          } catch {
            /* ignore */
          }
        }
        this.bump(r);
        return;
      }
      r.link = 'offline';
      this.bump(r);
      this.retry(r);
    };
    ws.onerror = () => undefined;
  }

  private retry(r: RoomRec): void {
    if (r.closed || r.timer) return;
    const wait = BACKOFF[Math.min(r.attempt++, BACKOFF.length - 1)];
    r.timer = setTimeout(() => {
      r.timer = null;
      this.connect(r);
    }, wait);
  }

  private teardown(r: RoomRec): void {
    r.closed = true;
    if (r.timer) clearTimeout(r.timer);
    r.timer = null;
    if (r.sweep) clearInterval(r.sweep);
    r.sweep = null;
    r.monitor.stop();
    r.drawers.clear();
    const ws = r.ws;
    r.ws = null;
    try {
      ws?.close();
    } catch {
      /* ignore */
    }
    for (const id of [...r.phones.keys()]) this.dropPhone(r, id, true);
  }

  private send(r: RoomRec, msg: FromOperator): void {
    if (r.ws?.readyState === WebSocket.OPEN) r.ws.send(JSON.stringify(msg));
  }

  private onMessage(r: RoomRec, m: ToOperator): void {
    if (m.t === 'welcome' && 'phones' in m) {
      r.link = 'open';
      r.error = '';
      r.attempt = 0;
      if (m.info && typeof m.info.title === 'string' && !r.title) r.title = m.info.title;
      else this.send(r, { t: 'room', info: { title: r.title } });
      const known = new Set(m.phones.map((p) => p.id));
      for (const id of [...r.phones.keys()]) if (!known.has(id)) this.dropPhone(r, id, false, true);
      const saved = this.load(r.room)?.statuses ?? {};
      for (const p of m.phones) {
        const rec = this.ensurePhone(r, p.id);
        rec.name = p.name || rec.name;
        if (p.name) rec.started = true;
        const st = saved[p.id] ?? 'waiting';
        this.setStatus(r, rec, r.policy === 'all' && st === 'waiting' ? 'approved' : st, true);
      }
      this.bump(r);
      return;
    }
    if (!('t' in m)) return;
    if (m.t === 'joined') {
      const rec = this.ensurePhone(r, m.id);
      this.setStatus(r, rec, r.policy === 'all' ? 'approved' : 'waiting');
      this.bump(r);
    } else if (m.t === 'left') {
      this.dropPhone(r, m.id, false, true);
    } else if (m.t === 'hello' && 'from' in m) {
      const rec = r.phones.get(m.from); // phones are created by `joined` / `welcome` only
      if (!rec) return;
      rec.name = (m.name || rec.name || 'Phone').slice(0, 24);
      if (typeof m.client === 'string' && /^[0-9a-f]{16}$/.test(m.client)) this.recognise(r, rec, m.client);
      rec.started = true;
      this.send(r, { t: 'status', to: rec.id, status: rec.status }); // the phone shows it to its owner
      this.bump(r);
    } else if (m.t === 'bye' && 'from' in m) {
      this.dropPhone(r, m.from);
    } else if (m.t === 'route-result' && 'from' in m && typeof m.turn === 'boolean') {
      r.monitor.turnResult(m.from, m.turn);
    } else if (m.t === 'signal' && 'from' in m) {
      const rec = r.phones.get(m.from);
      if (!rec || !rec.started || !validSignal(m.data)) return; // no signal from a phone that has not said hello
      rec.chain = rec.chain.then(() => this.onSignal(r, rec, m.data)).catch(() => undefined);
    }
  }

  private ensurePhone(r: RoomRec, id: string): PhoneRec {
    let p = r.phones.get(id);
    if (p) return p;
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    this.mount(video);
    p = { id, name: 'Phone', status: 'waiting', video, pc: null, connected: false, started: false, pending: [], chain: Promise.resolve(), client: '', dead: false };
    r.phones.set(id, p);
    r.monitor.watch(id, () => p!.pc, 'in');
    return p;
  }

  private mount(video: HTMLVideoElement): void {
    if (typeof document === 'undefined') return;
    if (!this.host || !this.host.isConnected) {
      const h = document.createElement('div');
      h.setAttribute('aria-hidden', 'true');
      h.style.cssText = 'position:fixed;left:-9999px;top:0;width:2px;height:2px;overflow:hidden;opacity:0;pointer-events:none';
      document.body.appendChild(h);
      this.host = h;
    }
    this.host.appendChild(video);
  }

  /** A phone that reconnected after a network blip (same client id, new phone id) gets its place back: let in, name, and "One phone" picks. */
  private recognise(r: RoomRec, rec: PhoneRec, client: string): void {
    if (rec.client === client) return;
    rec.client = client;
    const prevId = r.clients.get(client);
    r.clients.set(client, rec.id);
    if (!prevId || prevId === rec.id) return;
    const prev = r.phones.get(prevId);
    const was = prev ? { status: prev.status, name: prev.name } : r.memory.get(client);
    if (prev) this.dropPhone(r, prevId, true); // the relay has not noticed that its socket died yet
    r.memory.delete(client);
    r.alias.set(prevId, rec.id);
    if (r.alias.size > MAX_REMEMBERED) r.alias.delete(r.alias.keys().next().value as string);
    if (!was) return;
    if (!rec.started && was.status !== 'waiting') this.setStatus(r, rec, was.status === 'live' ? 'approved' : was.status, true); // live again once a node draws it
    r.lastLive = '\0'; // re-decide who is live
  }

  private dropPhone(r: RoomRec, id: string, quiet = false, remember = false): void {
    const p = r.phones.get(id);
    if (!p) return;
    p.dead = true;
    r.monitor.unwatch(id);
    p.pending.length = 0;
    if (remember && p.started && p.client) {
      r.memory.set(p.client, { status: p.status, name: p.name });
      if (r.memory.size > MAX_REMEMBERED) r.memory.delete(r.memory.keys().next().value as string);
    }
    try {
      p.pc?.close();
    } catch {
      /* ignore */
    }
    p.video.pause();
    p.video.srcObject = null;
    p.video.remove();
    r.phones.delete(id);
    if (!quiet) {
      this.persist(r);
      this.bump(r);
    }
  }

  private setStatus(r: RoomRec, p: PhoneRec, status: PhoneStatus, quiet = false): void {
    p.status = status;
    this.send(r, { t: 'status', to: p.id, status });
    if (!quiet) {
      this.persist(r);
      this.bump(r);
    }
  }

  /** The phone offers (send-only video); this side answers, receive-only. */
  private async onSignal(r: RoomRec, p: PhoneRec, data: Signal): Promise<void> {
    if ('candidate' in data) {
      if (p.pc?.remoteDescription && data.candidate) await p.pc.addIceCandidate(data.candidate).catch(() => undefined);
      else if (data.candidate && p.pending.length < MAX_PENDING) p.pending.push(data.candidate);
      return;
    }
    if (data.sdp.type !== 'offer') return;
    p.pending.length = 0;
    if (!r.iceServers) r.iceServers = await this.fetchIce(r);
    if (p.dead || r.closed) return; // dropped while the relay's ICE servers were being fetched
    try {
      p.pc?.close();
    } catch {
      /* ignore */
    }
    const pc = new RTCPeerConnection({ iceServers: r.iceServers });
    p.pc = pc;
    p.connected = false;
    // after every await: stop (and close the connection) when the phone was dropped or a newer offer took over
    const stale = (): boolean => {
      if (p.dead || r.closed) {
        try {
          pc.close();
        } catch {
          /* ignore */
        }
        return true;
      }
      return p.pc !== pc;
    };
    pc.ontrack = (ev) => {
      if (p.dead) return;
      const stream = ev.streams[0] ?? new MediaStream([ev.track]);
      p.video.srcObject = stream;
      void p.video.play().catch(() => undefined);
      p.connected = true;
      this.bump(r);
    };
    pc.onicecandidate = (ev) => {
      if (!p.dead) this.send(r, { t: 'signal', to: p.id, data: { candidate: ev.candidate ? ev.candidate.toJSON() : null } });
    };
    pc.onconnectionstatechange = () => {
      const ok = pc.connectionState === 'connected';
      if (p.pc === pc && p.connected !== ok && (ok || pc.connectionState === 'failed' || pc.connectionState === 'closed' || pc.connectionState === 'disconnected')) {
        p.connected = ok;
        this.bump(r);
      }
    };
    await pc.setRemoteDescription(data.sdp);
    if (stale()) return;
    for (const c of p.pending.splice(0)) {
      await pc.addIceCandidate(c).catch(() => undefined);
      if (stale()) return;
    }
    const answer = await pc.createAnswer();
    if (stale()) return;
    await pc.setLocalDescription(answer);
    if (stale()) return;
    this.send(r, { t: 'signal', to: p.id, data: { sdp: { type: 'answer', sdp: answer.sdp } } });
  }

  private async fetchIce(r: RoomRec): Promise<RTCIceServer[]> {
    try {
      const res = await fetch(`${r.relay}/api/ice?room=${encodeURIComponent(r.room)}`, { cache: 'no-store' });
      const j = (await res.json()) as { iceServers?: RTCIceServer[] };
      if (Array.isArray(j.iceServers)) return j.iceServers;
    } catch {
      /* fall through to a public STUN server */
    }
    return [{ urls: 'stun:stun.l.google.com:19302' }];
  }

  /* --------------------------------------------- storage + events --------------------------------------------- */

  private load(room: string): Stored | null {
    try {
      const raw = sessionStorage.getItem(STORE + room);
      if (!raw) return null;
      const s = JSON.parse(raw) as Partial<Stored>;
      return typeof s.key === 'string' && typeof s.relay === 'string' ? { relay: s.relay, key: s.key, title: s.title ?? '', policy: s.policy === 'all' ? 'all' : 'ask', statuses: s.statuses ?? {} } : null;
    } catch {
      return null;
    }
  }

  private save(room: string, s: Stored): void {
    try {
      sessionStorage.setItem(STORE + room, JSON.stringify(s));
    } catch {
      /* private mode: the room still works until the page is closed */
    }
  }

  private persist(r: RoomRec): void {
    const statuses: Record<string, PhoneStatus> = {};
    for (const p of r.phones.values()) statuses[p.id] = p.status;
    this.save(r.room, { relay: r.relay, key: r.key, title: r.title, policy: r.policy, statuses });
  }

  private bump(r: RoomRec): void {
    r.version++;
    this.notify();
  }

  private notify(): void {
    for (const fn of [...this.listeners]) fn();
  }
}

export { CROWD_DEFAULTS, lookOf, pictureSize };
