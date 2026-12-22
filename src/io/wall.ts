/**
 * Screen Wall, operator side: makes a wall room on the relay (same relay and address memory as Crowd Cameras), keeps the operator WebSocket,
 * and for every screen that joins keeps one WebRTC connection: this side OFFERS (one send-only video track = the wall picture, plus one
 * data channel 'wall' that carries a photo from a phone), the screen answers. Each screen crops the same picture with its own CSS matrix.
 * The wire format is crowd-relay/shared/protocol.ts + shared/wall.ts; the decisions (codes, show, place, words) are in wall-compose.ts.
 *
 * Wires are the only connections: this service knows nothing about nodes. The store (ui/store/wallRooms.ts) makes the room for a node,
 * writes joined screens into the node's list, and calls `apply` with the node's list; the stream is the node's own `wall` feed.
 */
import { LinkMonitor, type LinkHealth } from './link-health';
import { DIRECT_MAX_DEFAULT, TREE_DEFAULTS, childrenOf, delayChanged, emptyPlan, forwarding, pathDelays, planTree, screenInput, syncDelays, viaLabel, type Routing, type TreePlan, type TreeScreen } from './wall-tree';
import { CLOSE, parseMessage, type FromOperator, type Signal, type ToOperator } from '../../crowd-relay/shared/protocol';
import { validSignal } from '../../crowd-relay/shared/room';
import { PhotoAssembler, checkTouch, type TouchPoint } from '../../crowd-relay/shared/wall';
import { WallTouchState } from './wall-touch';
import type { WallScreen } from '../engine/lib/wall-layout';
import type { CrowdApi } from './crowd';
import { WALL_RELAY_OLD, bitrateFor, placeFor, showFor, throttleWait, type JoinInfo, type PlaceMsg, type ScreenState, type WallMode } from './wall-compose';
import { joinUrl, NO_RELAY_MESSAGE } from './crowd-compose';
import { isClientId } from '../../crowd-relay/shared/protocol';

export type WallLinkState = 'connecting' | 'open' | 'offline' | 'ended';

export interface WallScreenView extends ScreenState {
  /** Route and delay of the picture's link (null until measured). For a screen that gets the picture from another screen: what that screen reported. */
  link?: LinkHealth | null;
  /** "via Screen 2 · 80 ms" when another screen passes the picture on to this one; '' when this computer sends it directly */
  via?: string;
  /** the relay's id for this connection (changes on a reconnect) */
  id: string;
  client: string;
  name: string;
  w: number;
  h: number;
  dpr: number;
}

export interface WallRoomView {
  room: string;
  relay: string;
  joinUrl: string;
  link: WallLinkState;
  error: string;
  /** Only screens that said hello (the person tapped to join). */
  screens: WallScreenView[];
  version: number;
}

/** What the store hands over: the node's own layout. */
export interface WallLayout {
  screens: readonly WallScreen[];
  aspect: number;
  /** pixel size of the wall picture */
  pw: number;
  ph: number;
  mode: WallMode;
  /** how the picture is laid on the wall (default 'fill'): the touches need it */
  fit?: 'fill' | 'stretch';
  /** how the picture reaches the screens (default 'auto') and how many this computer feeds itself (default 4) */
  routing?: Routing;
  directMax?: number;
}

export interface WallPhoto { bytes: Uint8Array; kind: 'jpeg' | 'png'; client: string }

export interface WallApi {
  /** Make a wall room (on the node's relay, else the remembered one, else this page's own). Throws plain words (the relay may be too old). */
  create(opts?: { relay?: string }): Promise<string>;
  open(room: string): boolean;
  room(room: string): WallRoomView | null;
  subscribe(fn: () => void): () => void;
  close(room: string): void;
  /** A screen said hello (also again after a reconnect or a resize). */
  onHello(room: string, fn: (join: JoinInfo) => void): () => void;
  /** A photo arrived from a phone that was asked to be the camera. */
  onPhoto(room: string, fn: (photo: WallPhoto) => void): () => void;
  /** Tell every screen what to show and where the picture is, from the node's list. Only changes are sent. */
  apply(room: string, layout: WallLayout): void;
  /** The one video of the wall picture (a canvas stream), or null. `quality` = the node's picture size setting (sets the bitrate). */
  setStream(room: string, stream: MediaStream | null, quality: unknown): void;
  /** Ask one screen (by client id) to take the photo, or null to stop. Only one at a time. */
  setCamera(room: string, client: string | null): void;
  /** Send this device away (it cannot rejoin with the same tab). */
  kick(room: string, client: string): void;
  /** Fingers on a screen of this room, as its page reports them (0..1 of the page). `screenId` = the screen's id in the node's list. Wired windows call this; phones arrive by themselves. */
  touch(room: string, screenId: string, points: readonly TouchPoint[]): void;
  /** One reading of the room's touches for the signal bridge (`wall.<room>`, see wall-touch.ts); 0 for an unknown room or name, `live` 0 when there is no such room open here. */
  touchSignal(room: string, name: string): number;
  /** The relay of this room is from before Screen Wall? Only known after a failed make. */
  tooOld(): boolean;
}

const STORE = 'rsmps.wall.';
const BACKOFF = [1000, 2000, 4000, 8000, 15000];
const ENDED_CODES: number[] = [CLOSE.unknownRoom, CLOSE.badKey, CLOSE.roomClosed, CLOSE.kicked];
const MAX_PENDING = 50;
const PLACE_PER_SECOND = 10;

interface Stored { relay: string; key: string }

interface ScreenRec {
  id: string;
  client: string;
  name: string;
  w: number;
  h: number;
  dpr: number;
  hello: boolean;
  pc: RTCPeerConnection | null;
  dc: RTCDataChannel | null;
  rtc: boolean;
  camera: boolean;
  pending: RTCIceCandidateInit[];
  chain: Promise<void>;
  photo: PhotoAssembler;
  /** what was sent last (JSON), so only changes go out */
  sentShow: string;
  sentPlace: string;
  placeAt: number;
  placeTimer: ReturnType<typeof setTimeout> | null;
  stream: MediaStream | null;
  dead: boolean;
  /** the screen was asked for TURN and has not answered yet */
  awaitTurn: boolean;
  /** which screen passes the picture on to this one (relay id), null = this computer sends it */
  parent: string | null;
  /** the last `tree` message sent (JSON), so only changes go out */
  sentTree: string;
  /** the last extra wait sent (ms) */
  sentDelay: number | undefined;
  /** what the screen said about its own incoming link (every 5 s) */
  reported: { health: LinkHealth; lan: boolean; delayMs: number; at: number } | null;
}

const NO_TREE = JSON.stringify({ parent: null, children: [] });
const REPLAN_MS = 5000;
const REPORT_STALE_MS = 15_000;

interface RoomRec {
  room: string;
  relay: string;
  key: string;
  link: WallLinkState;
  error: string;
  ws: WebSocket | null;
  attempt: number;
  timer: ReturnType<typeof setTimeout> | null;
  screens: Map<string, ScreenRec>;
  iceServers: RTCIceServer[] | null;
  version: number;
  closed: boolean;
  layout: WallLayout | null;
  stream: MediaStream | null;
  bitrate: number;
  cameraClient: string | null;
  monitor: LinkMonitor;
  hellos: Set<(j: JoinInfo) => void>;
  photos: Set<(p: WallPhoto) => void>;
  routing: Routing;
  directMax: number;
  plan: TreePlan;
  /** delay from this computer to each screen through the tree (ms), for the screen list */
  pathMs: Map<string, number>;
  treeTimer: ReturnType<typeof setInterval> | null;
  /** fingers on the screens */
  touches: WallTouchState;
}

const wsUrl = (relay: string, room: string): string => `${relay.replace(/^http/i, 'ws')}/api/rooms/${room}/ws?role=op`;

export class WallService implements WallApi {
  private rooms = new Map<string, RoomRec>();
  private listeners = new Set<() => void>();
  private view = new Map<string, { version: number; v: WallRoomView }>();
  private old = false;

  /** `crowd` only lends its relay choice and address memory (one relay for both features). */
  constructor(private crowd: Pick<CrowdApi, 'pickRelay'> & Partial<Pick<CrowdApi, 'publicRelay' | 'builtInGone'>>) {}

  tooOld(): boolean {
    return this.old;
  }

  async create(opts: { relay?: string } = {}): Promise<string> {
    const choice = await this.crowd.pickRelay(opts.relay ?? '');
    if (!choice) throw new Error(NO_RELAY_MESSAGE);
    // an old relay ignores the unknown "kind" and would hand back a Crowd Cameras room: ask what it can do first
    let health: { ok?: boolean; features?: unknown } | null = null;
    try {
      const res = await fetch(`${choice.base}/api/health`, { cache: 'no-store' });
      health = res.ok ? ((await res.json()) as { ok?: boolean; features?: unknown }) : null;
    } catch {
      throw new Error(`The relay at ${choice.base} cannot be reached. Check the address and your internet connection.`);
    }
    if (!health?.ok || !Array.isArray(health.features) || !health.features.includes('wall')) {
      this.old = true;
      this.notify();
      throw new Error(WALL_RELAY_OLD);
    }
    let res: Response;
    try {
      res = await fetch(`${choice.base}/api/rooms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'wall' }) });
    } catch {
      throw new Error(`The relay at ${choice.base} cannot be reached. Check the address and your internet connection.`);
    }
    if (!res.ok) {
      if (res.status === 400) {
        this.old = true;
        this.notify();
        throw new Error(WALL_RELAY_OLD);
      }
      throw new Error(`The relay refused to make a room (${res.status}). Try again in a moment.`);
    }
    const j = (await res.json()) as { room: string; key: string; kind?: string };
    if (j.kind !== 'wall') {
      this.old = true;
      this.notify();
      throw new Error(WALL_RELAY_OLD);
    }
    this.old = false;
    this.save(j.room, { relay: choice.base, key: j.key });
    this.open(j.room);
    return j.room;
  }

  open(room: string): boolean {
    const have = this.rooms.get(room);
    if (have && !have.closed) return true;
    const s = this.load(room);
    if (!s || this.crowd.builtInGone?.(s.relay)) return false; // a room on the built-in relay does not outlive it
    const rec: RoomRec = { room, relay: s.relay, key: s.key, link: 'connecting', error: '', ws: null, attempt: 0, timer: null, screens: new Map(), iceServers: null, version: 0, closed: false, layout: null, stream: null, bitrate: 8_000_000, cameraClient: null, hellos: new Set(), photos: new Set(), monitor: null as unknown as LinkMonitor, routing: 'auto', directMax: DIRECT_MAX_DEFAULT, plan: emptyPlan(), pathMs: new Map(), treeTimer: null, touches: new WallTouchState() };
    rec.monitor = new LinkMonitor((id, want) => this.changeRoute(rec, id, want), () => this.bump(rec));
    rec.treeTimer = setInterval(() => this.replan(rec), REPLAN_MS);
    this.rooms.set(room, rec);
    this.connect(rec);
    this.bump(rec);
    return true;
  }

  room(room: string): WallRoomView | null {
    const r = this.rooms.get(room);
    if (!r) return null;
    const cached = this.view.get(room);
    if (cached && cached.version === r.version) return cached.v;
    const v: WallRoomView = {
      room,
      relay: r.relay,
      joinUrl: wallUrl(this.crowd.publicRelay?.(r.relay) ?? r.relay, room),
      link: r.link,
      error: r.error,
      screens: [...r.screens.values()].filter((s) => s.hello).map((s) => ({ id: s.id, client: s.client, name: s.name, w: s.w, h: s.h, dpr: s.dpr, here: true, rtc: s.rtc, camera: s.camera, link: s.parent !== null ? (s.reported?.health ?? null) : r.monitor.health(s.id), via: this.viaOf(r, s) })),
      version: r.version,
    };
    this.view.set(room, { version: r.version, v });
    return v;
  }

  /** "via Screen 2 · 80 ms" for a screen that gets the picture from another screen. */
  private viaOf(r: RoomRec, s: ScreenRec): string {
    if (s.parent === null) return '';
    const p = r.screens.get(s.parent);
    if (!p) return '';
    const i = r.layout?.screens.findIndex((x) => x.id === p.client) ?? -1;
    return viaLabel(i >= 0 ? `Screen ${i + 1}` : p.name, r.pathMs.get(s.id) ?? null);
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onHello(room: string, fn: (join: JoinInfo) => void): () => void {
    const r = this.rooms.get(room);
    r?.hellos.add(fn);
    return () => r?.hellos.delete(fn);
  }

  onPhoto(room: string, fn: (photo: WallPhoto) => void): () => void {
    const r = this.rooms.get(room);
    r?.photos.add(fn);
    return () => r?.photos.delete(fn);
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

  /* ------------------------------------------- what the screens show ------------------------------------------- */

  apply(room: string, layout: WallLayout): void {
    const r = this.rooms.get(room);
    if (!r || r.closed) return;
    r.layout = layout;
    r.touches.setLayout({ screens: layout.screens, aspect: layout.aspect, pw: layout.pw, ph: layout.ph, fit: layout.fit === 'stretch' ? 'stretch' : 'fill' });
    for (const s of r.screens.values()) this.tell(r, s);
    const routing = layout.routing ?? 'auto';
    const directMax = layout.directMax ?? DIRECT_MAX_DEFAULT;
    if (routing !== r.routing || directMax !== r.directMax) {
      r.routing = routing;
      r.directMax = directMax;
      this.replan(r);
    }
  }

  private tell(r: RoomRec, s: ScreenRec): void {
    const layout = r.layout;
    if (!layout || !s.hello || s.dead || s.camera) return;
    const i = layout.screens.findIndex((x) => x.id === s.client);
    if (i < 0) return; // not in the list yet: the screen waits
    const entry = layout.screens[i];
    const show = JSON.stringify(showFor(entry, i + 1, layout.mode));
    if (show !== s.sentShow) {
      s.sentShow = show;
      this.send(r, { t: 'show', to: s.id, ...showFor(entry, i + 1, layout.mode) });
    }
    const place = placeFor(entry, layout.aspect, layout.pw, layout.ph);
    this.sendPlace(r, s, place);
  }

  /** Place messages go out at most 10 a second per screen (a screen dragged by hand makes many); the last one always arrives. */
  private sendPlace(r: RoomRec, s: ScreenRec, place: PlaceMsg): void {
    const key = JSON.stringify(place);
    if (key === s.sentPlace) return;
    const wait = throttleWait(s.placeAt, Date.now(), PLACE_PER_SECOND);
    const go = () => {
      s.placeTimer = null;
      if (s.dead || r.closed) return;
      s.sentPlace = key;
      s.placeAt = Date.now();
      this.send(r, { t: 'place', to: s.id, ...place });
    };
    if (s.placeTimer) clearTimeout(s.placeTimer);
    if (wait <= 0) go();
    else s.placeTimer = setTimeout(go, wait);
  }

  setCamera(room: string, client: string | null): void {
    const r = this.rooms.get(room);
    if (!r) return;
    r.cameraClient = client;
    for (const s of r.screens.values()) {
      const on = !!client && s.client === client;
      if (on !== s.camera) {
        s.camera = on;
        if (s.hello) this.send(r, { t: 'camera', to: s.id, on });
        if (!on) {
          // back to its code or picture
          s.sentShow = '';
          s.sentPlace = '';
          this.tell(r, s);
        }
      }
    }
    this.replan(r);
    this.bump(r);
  }

  kick(room: string, client: string): void {
    const r = this.rooms.get(room);
    if (!r) return;
    for (const s of [...r.screens.values()]) if (s.client === client) {
      this.send(r, { t: 'kick', to: s.id });
      this.dropScreen(r, s.id);
    }
  }

  /* --------------------------------------------------- video --------------------------------------------------- */

  setStream(room: string, stream: MediaStream | null, quality: unknown): void {
    const r = this.rooms.get(room);
    if (!r) return;
    const bitrate = bitrateFor(quality);
    const changed = r.stream !== stream;
    r.stream = stream;
    r.bitrate = bitrate;
    for (const s of r.screens.values()) {
      if (!s.hello || s.parent !== null) continue; // a screen that gets the picture from another screen is not sent it from here
      if (changed || !s.pc) void this.offer(r, s);
      else void this.applyRate(r, s);
    }
  }

  private async applyRate(r: RoomRec, s: ScreenRec): Promise<void> {
    const sender = s.pc?.getSenders().find((x) => x.track?.kind === 'video');
    if (!sender) return;
    try {
      const p = sender.getParameters();
      if (!p.encodings || !p.encodings.length) p.encodings = [{}];
      p.encodings[0].maxBitrate = r.bitrate;
      (p as RTCRtpSendParameters & { degradationPreference?: string }).degradationPreference = 'maintain-resolution';
      await sender.setParameters(p);
    } catch {
      /* before negotiation setParameters can fail: retried when connected */
    }
  }

  /** This side offers: a send-only video of the wall picture and the data channel. A newer offer replaces the older connection. */
  private async offer(r: RoomRec, s: ScreenRec): Promise<void> {
    if (s.dead || r.closed) return;
    if (!r.iceServers) r.iceServers = await this.fetchIce(r);
    if (s.dead || r.closed || s.parent !== null) return;
    this.closePc(s);
    const pc = new RTCPeerConnection({ iceServers: r.iceServers });
    s.pc = pc;
    s.stream = r.stream;
    s.rtc = false;
    s.pending.length = 0;
    const dc = pc.createDataChannel('wall', { ordered: true });
    dc.binaryType = 'arraybuffer';
    s.dc = dc;
    dc.onmessage = (ev) => this.onChannel(r, s, ev.data as string | ArrayBuffer);
    const track = r.stream?.getVideoTracks()[0];
    if (track && r.stream) pc.addTransceiver(track, { direction: 'sendonly', streams: [r.stream] });
    else pc.addTransceiver('video', { direction: 'sendonly' });
    pc.onicecandidate = (ev) => {
      if (!s.dead && s.pc === pc) this.send(r, { t: 'signal', to: s.id, data: { candidate: ev.candidate ? ev.candidate.toJSON() : null } });
    };
    pc.onconnectionstatechange = () => {
      if (s.pc !== pc) return;
      const ok = pc.connectionState === 'connected';
      if (ok) void this.applyRate(r, s);
      if (s.rtc !== ok && (ok || pc.connectionState === 'failed' || pc.connectionState === 'closed' || pc.connectionState === 'disconnected')) {
        s.rtc = ok;
        this.bump(r);
      }
      if (pc.connectionState === 'failed') void this.offer(r, s); // try once more with fresh candidates
    };
    try {
      const offer = await pc.createOffer();
      if (s.pc !== pc || s.dead) return;
      await pc.setLocalDescription(offer);
      if (s.pc !== pc || s.dead) return;
      this.send(r, { t: 'signal', to: s.id, data: { sdp: { type: 'offer', sdp: offer.sdp } } });
      void this.applyRate(r, s);
    } catch {
      /* a later hello or stream change offers again */
    }
  }

  private closePc(s: ScreenRec): void {
    try {
      s.pc?.close();
    } catch {
      /* ignore */
    }
    s.pc = null;
    s.dc = null;
    s.rtc = false;
  }

  private async onSignal(r: RoomRec, s: ScreenRec, data: Signal): Promise<void> {
    const pc = s.pc;
    if (!pc) return;
    if ('candidate' in data) {
      if (pc.remoteDescription && data.candidate) await pc.addIceCandidate(data.candidate).catch(() => undefined);
      else if (data.candidate && s.pending.length < MAX_PENDING) s.pending.push(data.candidate);
      return;
    }
    if (data.sdp.type !== 'answer' || pc.signalingState !== 'have-local-offer') return;
    await pc.setRemoteDescription(data.sdp);
    for (const c of s.pending.splice(0)) await pc.addIceCandidate(c).catch(() => undefined);
  }

  /** Fingers a screen reported (validated again here: the data channel does not pass the relay). */
  private onTouch(r: RoomRec, s: ScreenRec, msg: Record<string, unknown>): void {
    const p = s.hello && !s.dead && !s.camera ? checkTouch(msg) : null;
    if (p && s.client) r.touches.apply(this.layoutId(r, s), p, Date.now());
  }

  /** The id this screen has in the node's list (a phone's id is its client id). */
  private layoutId(r: RoomRec, s: ScreenRec): string {
    return r.layout?.screens.find((x) => x.id === s.client)?.id ?? s.client;
  }

  touch(room: string, screenId: string, points: readonly TouchPoint[]): void {
    const r = this.rooms.get(room);
    if (!r || r.closed) return;
    const p = checkTouch({ p: points });
    if (p) r.touches.apply(screenId, p, Date.now());
  }

  touchSignal(room: string, name: string): number {
    const r = this.rooms.get(room);
    if (!r || r.closed) return 0;
    return r.touches.signal(name, Date.now());
  }

  private onChannel(r: RoomRec, s: ScreenRec, data: string | ArrayBuffer): void {
    if (typeof data === 'string' && data.length < 2048 && data.startsWith('{"t":"touch"')) {
      const m = parseMessage(data);
      if (m && m.t === 'touch') this.onTouch(r, s, m);
      return;
    }
    if (!s.camera) return; // a photo only counts from the phone that was asked for one
    const done = s.photo.push(typeof data === 'string' ? data : new Uint8Array(data));
    if (!done) return;
    const photo: WallPhoto = { bytes: done.bytes, kind: done.kind, client: s.client };
    this.setCamera(r.room, null); // one photo, then the phone goes back to its code
    for (const fn of [...r.photos]) fn(photo);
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

  /* ------------------------------------------------- connection ------------------------------------------------- */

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
      if (r.ws === ws) ws.send(JSON.stringify({ t: 'auth', key: r.key } satisfies FromOperator));
    };
    ws.onmessage = (ev) => {
      const m = typeof ev.data === 'string' ? parseMessage(ev.data) : null;
      if (m) this.onMessage(r, m as unknown as ToOperator);
    };
    ws.onclose = (ev) => {
      if (r.ws !== ws || r.closed) return;
      r.ws = null;
      if (ENDED_CODES.includes(ev.code)) {
        const elsewhere = ev.code === CLOSE.kicked;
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
    const ws = r.ws;
    r.ws = null;
    try {
      ws?.close();
    } catch {
      /* ignore */
    }
    r.monitor.stop();
    if (r.treeTimer) clearInterval(r.treeTimer);
    r.treeTimer = null;
    for (const id of [...r.screens.keys()]) this.dropScreen(r, id, true);
  }

  /** Delay manager: ask a screen to switch route. 'turn' waits for its answer (it may have no TURN); 'direct' offers again at once (messages arrive in order). */
  private changeRoute(r: RoomRec, id: string, want: 'turn' | 'direct'): void {
    const s = r.screens.get(id);
    if (!s || !s.hello) return;
    this.send(r, { t: 'route', to: id, want });
    if (want === 'turn') s.awaitTurn = true;
    else if (s.parent === null) void this.offer(r, s);
  }

  private send(r: RoomRec, msg: FromOperator): void {
    if (r.ws?.readyState === WebSocket.OPEN) r.ws.send(JSON.stringify(msg));
  }

  private screen(r: RoomRec, id: string): ScreenRec {
    let s = r.screens.get(id);
    if (!s) {
      s = { id, client: '', name: 'Screen', w: 0, h: 0, dpr: 1, hello: false, pc: null, dc: null, rtc: false, camera: false, pending: [], chain: Promise.resolve(), photo: new PhotoAssembler(), sentShow: '', sentPlace: '', placeAt: 0, placeTimer: null, stream: null, dead: false, awaitTurn: false, parent: null, sentTree: NO_TREE, sentDelay: undefined, reported: null };
      r.screens.set(id, s);
      const rec = s;
      r.monitor.watch(id, () => rec.pc, 'out');
    }
    return s;
  }

  private dropScreen(r: RoomRec, id: string, quiet = false): void {
    const s = r.screens.get(id);
    if (!s) return;
    s.dead = true;
    if (s.client) r.touches.release(this.layoutId(r, s), Date.now());
    r.monitor.unwatch(id);
    if (s.placeTimer) clearTimeout(s.placeTimer);
    this.closePc(s);
    r.screens.delete(id);
    if (!quiet) {
      this.replan(r); // its children get another parent at once
      this.bump(r);
    }
  }

  private onMessage(r: RoomRec, m: ToOperator): void {
    if (m.t === 'welcome' && 'phones' in m) {
      r.link = 'open';
      r.error = '';
      r.attempt = 0;
      const known = new Set(m.phones.map((p) => p.id));
      for (const id of [...r.screens.keys()]) if (!known.has(id)) this.dropScreen(r, id, true);
      for (const p of m.phones) this.screen(r, p.id);
      this.replan(r);
      this.bump(r);
      return;
    }
    if (!('t' in m)) return;
    if (m.t === 'joined') {
      this.screen(r, m.id);
    } else if (m.t === 'left') {
      this.dropScreen(r, m.id);
    } else if (m.t === 'hello' && 'from' in m && 'client' in m && 'w' in m) {
      const s = r.screens.get(m.from);
      if (!s || !isClientId(m.client)) return;
      // the same device again (a reconnect: new relay id, same client id): the older connection is dropped
      for (const o of [...r.screens.values()]) if (o !== s && o.client === m.client) this.dropScreen(r, o.id, true);
      const resized = s.hello && (s.w !== m.w || s.h !== m.h);
      s.client = m.client;
      s.name = String(m.name).slice(0, 24);
      s.w = m.w;
      s.h = m.h;
      s.dpr = m.dpr;
      const first = !s.hello;
      s.hello = true;
      if (resized) {
        s.sentShow = '';
        s.sentPlace = '';
      }
      if (r.cameraClient === s.client) {
        s.camera = true;
        this.send(r, { t: 'camera', to: s.id, on: true });
      }
      for (const fn of [...r.hellos]) fn({ client: s.client, name: s.name, w: s.w, h: s.h });
      this.replan(r);
      if (s.parent === null && (first || !s.pc)) void this.offer(r, s);
      this.tell(r, s);
      this.bump(r);
    } else if (m.t === 'route-result' && 'from' in m && typeof m.turn === 'boolean') {
      const s = r.screens.get(m.from);
      if (!s) return;
      r.monitor.turnResult(s.id, m.turn);
      if (s.awaitTurn) {
        s.awaitTurn = false;
        if (m.turn) void this.offer(r, s); // a new connection that can use TURN
      }
    } else if (m.t === 'link' && 'from' in m) {
      this.onLink(r, m as unknown as { from: string; rttMs: number | null; lossPct: number; fps: number; delayMs: number; lan?: boolean });
    } else if (m.t === 'peer-signal' && 'from' in m) {
      this.onPeerSignal(r, m as unknown as { from: string; peer: string; data: Signal });
    } else if (m.t === 'touch' && 'from' in m) {
      const s = r.screens.get(m.from);
      if (s) this.onTouch(r, s, m as unknown as Record<string, unknown>);
    } else if (m.t === 'bye' && 'from' in m) {
      this.dropScreen(r, m.from);
    } else if (m.t === 'signal' && 'from' in m) {
      const s = r.screens.get(m.from);
      if (!s || !s.hello || !validSignal(m.data)) return;
      s.chain = s.chain.then(() => this.onSignal(r, s, m.data)).catch(() => undefined);
    }
  }

  /* ------------------------------------------- the forwarding tree ------------------------------------------- */

  /** A screen's own report of the link that brings it its picture (this computer cannot see links between screens). */
  private onLink(r: RoomRec, m: { from: string; rttMs: number | null; lossPct: number; fps: number; delayMs: number; lan?: boolean }): void {
    const s = r.screens.get(m.from);
    if (!s || !s.hello || typeof m.lossPct !== 'number' || typeof m.fps !== 'number' || typeof m.delayMs !== 'number') return;
    const lan = m.lan === true;
    const health: LinkHealth = { route: lan ? 'wifi' : 'internet', rttMs: m.rttMs, lossPct: m.lossPct, fps: m.fps, stalledMs: 0, sameLan: lan };
    const was = s.reported?.health;
    s.reported = { health, lan, delayMs: m.delayMs, at: Date.now() };
    if (s.parent !== null) {
      const changed = !s.rtc || !was || was.rttMs !== health.rttMs || was.lossPct !== health.lossPct;
      s.rtc = true;
      this.replan(r);
      if (changed) this.bump(r);
    }
  }

  /** Signalling between two screens goes through here, and only along the edges this computer assigned (parent <-> child). */
  private onPeerSignal(r: RoomRec, m: { from: string; peer: string; data: Signal }): void {
    const a = r.screens.get(m.from);
    const b = r.screens.get(m.peer);
    if (!a || !b || a === b || !a.hello || !b.hello || !validSignal(m.data)) return;
    if (a.parent !== b.id && b.parent !== a.id) return;
    this.send(r, { t: 'peer-signal', to: b.id, peer: a.id, data: m.data });
  }

  /** Decide who passes the picture to whom (pure planning in wall-tree.ts), tell the screens what changed, keep the wall in step. */
  private replan(r: RoomRec): void {
    if (r.closed) return;
    const now = Date.now();
    const all = [...r.screens.values()].filter((s) => s.hello && !s.dead);
    const list = all.filter((s) => !s.camera);
    const forward = forwarding(r.routing, list.length, r.directMax);
    const lanMemo = new Map<string, boolean>();
    const lanOf = (s: ScreenRec, depth = 0): boolean => {
      const have = lanMemo.get(s.id);
      if (have !== undefined) return have;
      const p = s.parent !== null && depth < 6 ? r.screens.get(s.parent) : undefined;
      const v = s.parent === null || !p ? (r.monitor.health(s.id)?.sameLan ?? false) : (s.reported?.lan ?? false) && lanOf(p, depth + 1);
      lanMemo.set(s.id, v);
      return v;
    };
    const inputs: TreeScreen[] = list.map((s) => {
      const p = s.parent !== null ? r.screens.get(s.parent) : undefined;
      const fromScreen = s.parent !== null && s.reported ? { health: s.reported.health, lan: s.reported.lan } : null;
      return screenInput(s.id, fromScreen, r.monitor.health(s.id), p ? lanOf(p) : false);
    });
    const plan = planTree(inputs, r.plan, now, forward, { ...TREE_DEFAULTS, directMax: r.directMax });
    r.plan = plan;
    const kids = childrenOf(plan, list.map((s) => s.id));
    let changed = false;
    const became: { s: ScreenRec; from: string | null }[] = [];
    for (const s of all) {
      const np = list.includes(s) ? (plan.parent.get(s.id) ?? null) : null;
      if (np !== s.parent) {
        became.push({ s, from: s.parent });
        s.parent = np;
        s.reported = null;
        changed = true;
      }
    }
    // tree messages first (a message to one screen arrives in order), then the connections that follow from them
    for (const s of all) {
      const msg = JSON.stringify({ parent: s.parent, children: kids.get(s.id) ?? [] });
      if (msg !== s.sentTree) {
        s.sentTree = msg;
        this.send(r, { t: 'tree', to: s.id, ...JSON.parse(msg) });
      }
    }
    for (const { s, from } of became) {
      if (s.parent !== null) {
        this.closePc(s); // it gets the picture from a screen now
        s.rtc = false;
      } else if (from !== null) void this.offer(r, s); // back to this computer
    }
    // the wall shows one moment: every screen waits for the slowest one (only while pictures are passed on)
    const hop = (id: string): number | null => {
      const s = r.screens.get(id);
      if (!s) return null;
      if (s.reported && s.reported.health.rttMs !== null) return s.reported.delayMs;
      const rtt = r.monitor.health(id)?.rttMs ?? null;
      return rtt === null ? null : rtt / 2;
    };
    r.pathMs = forward ? pathDelays(plan.parent, hop) : new Map();
    const sync = forward ? syncDelays(r.pathMs) : new Map<string, number>();
    for (const s of list) {
      const ms = sync.get(s.id) ?? 0;
      if (delayChanged(s.sentDelay, ms)) {
        s.sentDelay = ms;
        this.send(r, { t: 'delay', to: s.id, ms });
      }
    }
    for (const s of list) if (s.parent !== null && s.reported && now - s.reported.at > REPORT_STALE_MS && s.rtc) { s.rtc = false; changed = true; }
    if (changed) this.bump(r);
  }

  /* --------------------------------------------- storage + events --------------------------------------------- */

  private load(room: string): Stored | null {
    try {
      const raw = sessionStorage.getItem(STORE + room);
      if (!raw) return null;
      const s = JSON.parse(raw) as Partial<Stored>;
      return typeof s.key === 'string' && typeof s.relay === 'string' ? { relay: s.relay, key: s.key } : null;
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

  private bump(r: RoomRec): void {
    r.version++;
    this.notify();
  }

  private notify(): void {
    for (const fn of [...this.listeners]) fn();
  }
}

/** The link on the QR code and under it: the wall page of the relay. */
export function wallUrl(relay: string, room: string): string {
  return joinUrl(relay, room).replace('/j/', '/w/');
}
