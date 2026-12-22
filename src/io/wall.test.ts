import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHOTO_CHUNK, photoMessages } from '../../crowd-relay/shared/wall';
import { WALL_RELAY_OLD } from './wall-compose';
import { WallService } from './wall';
import type { WallScreen } from '../engine/lib/wall-layout';

class FakeWS {
  static OPEN = 1;
  static all: FakeWS[] = [];
  OPEN = 1;
  readyState = 1;
  sent: any[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) { FakeWS.all.push(this); queueMicrotask(() => this.onopen?.()); }
  send(t: string) { this.sent.push(JSON.parse(t)); }
  close() { this.readyState = 3; }
  recv(m: object) { this.onmessage?.({ data: JSON.stringify(m) }); }
}
class FakeDC { label = 'wall'; binaryType = ''; onmessage: ((e: { data: unknown }) => void) | null = null; }
class FakePC {
  static all: FakePC[] = [];
  signalingState = 'stable';
  remoteDescription: unknown = null;
  connectionState = 'new';
  dcs: FakeDC[] = [];
  transceivers: any[] = [];
  onicecandidate: unknown = null;
  onconnectionstatechange: (() => void) | null = null;
  constructor(public cfg: unknown) { FakePC.all.push(this); }
  createDataChannel() { const d = new FakeDC(); this.dcs.push(d); return d; }
  addTransceiver(t: unknown, o: unknown) { this.transceivers.push({ t, o }); }
  async createOffer() { return { type: 'offer', sdp: 'v=0 offer' }; }
  async setLocalDescription() { this.signalingState = 'have-local-offer'; }
  async setRemoteDescription(d: unknown) { this.remoteDescription = d; this.signalingState = 'stable'; }
  async addIceCandidate() {}
  getSenders() { return []; }
  close() { this.connectionState = 'closed'; }
}
const store = new Map<string, string>();
const CLIENT = '0123456789abcdef';
const flush = () => new Promise((r) => setTimeout(r, 0));
const entry = (id: string, code: number, extra: Partial<WallScreen> = {}): WallScreen => ({ id, name: id, code, quad: [[0, 0], [1, 0], [1, 1], [0, 1]], w: 390, h: 844, on: true, ...extra });

function stubFetch(health: object, create: object | number = { room: 'abcdefghjk', key: 'a'.repeat(32), kind: 'wall' }) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    if (url.endsWith('/api/health')) return { ok: true, status: 200, json: async () => health };
    if (url.endsWith('/api/rooms')) return typeof create === 'number' ? { ok: false, status: create, json: async () => ({}) } : { ok: true, status: 200, json: async () => create, body: init?.body };
    return { ok: true, status: 200, json: async () => ({ iceServers: [] }) };
  }));
}

beforeEach(() => {
  FakeWS.all = [];
  FakePC.all = [];
  store.clear();
  vi.stubGlobal('WebSocket', FakeWS);
  vi.stubGlobal('RTCPeerConnection', FakePC);
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
});
afterEach(() => vi.unstubAllGlobals());

const make = () => new WallService({ pickRelay: async () => ({ base: 'http://relay.test', from: 'node' }) });

async function joined() {
  stubFetch({ ok: true, version: '2', features: ['wall'] });
  const svc = make();
  const room = await svc.create();
  await flush();
  const ws = FakeWS.all[0];
  ws.recv({ t: 'welcome', room, info: { title: '' }, expiresAt: 0, phones: [], kind: 'wall' });
  ws.recv({ t: 'joined', id: 's1' });
  ws.recv({ from: 's1', t: 'hello', name: 'Phone', client: CLIENT, w: 390, h: 844, dpr: 3 });
  await flush();
  return { svc, room, ws };
}

describe('WallService', () => {
  it('makes a wall room: asks the relay what it can do, then makes a room of kind wall, connects with the key as first message', async () => {
    stubFetch({ ok: true, version: '2', features: ['wall'] });
    const svc = make();
    const room = await svc.create();
    expect(room).toBe('abcdefghjk');
    const post = (fetch as any).mock.calls.find((c: any[]) => String(c[0]).endsWith('/api/rooms'));
    expect(JSON.parse(post[1].body)).toEqual({ kind: 'wall' });
    await flush();
    expect(FakeWS.all[0].url).toBe('ws://relay.test/api/rooms/abcdefghjk/ws?role=op');
    expect(FakeWS.all[0].sent[0]).toEqual({ t: 'auth', key: 'a'.repeat(32) });
    expect(svc.room(room)?.joinUrl).toBe('http://relay.test/w/abcdefghjk');
  });
  it('says the relay is too old: no wall feature, a 400 for the kind, or a cameras room handed back', async () => {
    for (const [health, create] of [[{ ok: true, version: '1' }, undefined], [{ ok: true, features: ['wall'] }, 400], [{ ok: true, features: ['wall'] }, { room: 'abcdefghjk', key: 'a'.repeat(32) }]] as const) {
      stubFetch(health, create as never);
      const svc = make();
      await expect(svc.create()).rejects.toThrow(WALL_RELAY_OLD);
      expect(svc.tooOld()).toBe(true);
    }
  });
  it('a screen that says hello is listed, offered a video connection with a data channel, and told what to show once it is in the list', async () => {
    const { svc, room, ws } = await joined();
    expect(svc.room(room)?.screens).toMatchObject([{ id: 's1', client: CLIENT, name: 'Phone', w: 390, h: 844, rtc: false }]);
    await flush();
    expect(FakePC.all).toHaveLength(1);
    expect(FakePC.all[0].dcs).toHaveLength(1);
    expect(ws.sent.find((m) => m.t === 'signal')).toMatchObject({ to: 's1', data: { sdp: { type: 'offer' } } });
    // not in the node's list yet: nothing is shown
    expect(ws.sent.some((m) => m.t === 'show')).toBe(false);
    svc.apply(room, { screens: [entry(CLIENT, 4, { found: false })], aspect: 2, pw: 1920, ph: 960, mode: 'picture' });
    expect(ws.sent.filter((m) => m.t === 'show')).toEqual([{ t: 'show', to: 's1', what: 'code', code: 4, n: 1 }]); // not found yet: its code
    expect(ws.sent.filter((m) => m.t === 'place')).toEqual([{ t: 'place', to: 's1', m: null, pw: 1920, ph: 960 }]);
    // found in a photo: picture + matrix; same layout again sends nothing
    const found = entry(CLIENT, 4, { found: undefined });
    svc.apply(room, { screens: [found], aspect: 2, pw: 1920, ph: 960, mode: 'picture' });
    await new Promise((r) => setTimeout(r, 150)); // the second place message waits for its 10-a-second slot
    const shows = ws.sent.filter((m) => m.t === 'show');
    expect(shows[shows.length - 1]).toMatchObject({ what: 'picture', code: 4 });
    expect(ws.sent.filter((m) => m.t === 'place').pop().m).toHaveLength(16);
    const n = ws.sent.length;
    svc.apply(room, { screens: [found], aspect: 2, pw: 1920, ph: 960, mode: 'picture' });
    expect(ws.sent.length).toBe(n);
  });
  it('answers and ice from the screen are applied; a screen that reconnects (same client) replaces its old connection', async () => {
    const { svc, room, ws } = await joined();
    ws.recv({ from: 's1', t: 'signal', data: { sdp: { type: 'answer', sdp: 'v=0 answer' } } });
    await flush();
    expect(FakePC.all[0].remoteDescription).toMatchObject({ type: 'answer' });
    ws.recv({ t: 'joined', id: 's2' });
    ws.recv({ from: 's2', t: 'hello', name: 'Phone', client: CLIENT, w: 390, h: 844, dpr: 3 });
    await flush();
    expect(svc.room(room)?.screens.map((s) => s.id)).toEqual(['s2']);
    expect(FakePC.all[0].connectionState).toBe('closed');
  });
  it('hello calls the store, so it can write the screen into the node', async () => {
    stubFetch({ ok: true, features: ['wall'] });
    const svc = make();
    const room = await svc.create();
    await flush();
    const seen: unknown[] = [];
    svc.onHello(room, (j) => seen.push(j));
    const ws = FakeWS.all[0];
    ws.recv({ t: 'joined', id: 's1' });
    ws.recv({ from: 's1', t: 'hello', name: 'Phone', client: CLIENT, w: 390, h: 844, dpr: 3 });
    ws.recv({ from: 's1', t: 'hello', name: 'Phone', client: 'nothex', w: 1, h: 1, dpr: 1 }); // a bad client id is ignored
    expect(seen).toEqual([{ client: CLIENT, name: 'Phone', w: 390, h: 844 }]);
  });
  it('a photo counts only from the phone asked to be the camera, then that phone goes back to its code', async () => {
    const { svc, room, ws } = await joined();
    const dc = FakePC.all[0].dcs[0];
    const photos: unknown[] = [];
    svc.onPhoto(room, (p) => photos.push(p));
    const jpeg = new Uint8Array(PHOTO_CHUNK + 5);
    jpeg.set([0xff, 0xd8, 0xff]);
    for (const m of photoMessages(jpeg)) dc.onmessage?.({ data: typeof m === 'string' ? m : m.buffer.slice(m.byteOffset, m.byteOffset + m.length) });
    expect(photos).toHaveLength(0); // not the camera: ignored
    svc.setCamera(room, CLIENT);
    expect(ws.sent.filter((m) => m.t === 'camera')).toEqual([{ t: 'camera', to: 's1', on: true }]);
    expect(svc.room(room)?.screens[0].camera).toBe(true);
    for (const m of photoMessages(jpeg)) dc.onmessage?.({ data: typeof m === 'string' ? m : m.buffer.slice(m.byteOffset, m.byteOffset + m.length) });
    expect(photos).toHaveLength(1);
    expect((photos[0] as { kind: string }).kind).toBe('jpeg');
    expect(ws.sent.filter((m) => m.t === 'camera').pop()).toEqual({ t: 'camera', to: 's1', on: false });
    // a junk header from the camera phone is ignored
    svc.setCamera(room, CLIENT);
    dc.onmessage?.({ data: 'not json' });
    dc.onmessage?.({ data: new Uint8Array(10).buffer });
    expect(photos).toHaveLength(1);
  });
  it('kick sends the screen away; closing ends the room on the relay', async () => {
    const { svc, room, ws } = await joined();
    svc.kick(room, CLIENT);
    expect(ws.sent.pop()).toEqual({ t: 'kick', to: 's1' });
    expect(svc.room(room)?.screens).toEqual([]);
    svc.close(room);
    expect(ws.sent.pop()).toEqual({ t: 'close' });
    expect(svc.room(room)).toBeNull();
  });
  it('place messages for a screen dragged by hand go out at most 10 a second, the last one always arrives', async () => {
    vi.useFakeTimers();
    try {
      const { svc, room, ws } = await joinedFake();
      const base = { aspect: 2, pw: 1000, ph: 500, mode: 'picture' as const };
      for (let i = 0; i < 20; i++) {
        svc.apply(room, { ...base, screens: [entry(CLIENT, 1, { found: undefined, quad: [[0, 0], [0.5 + i / 100, 0], [0.5 + i / 100, 1], [0, 1]] })] });
        vi.advanceTimersByTime(10);
      }
      const early = ws.sent.filter((m) => m.t === 'place').length;
      expect(early).toBeLessThanOrEqual(4); // 200 ms: about 2-3
      vi.advanceTimersByTime(300);
      const places = ws.sent.filter((m) => m.t === 'place');
      expect(places.length).toBeLessThan(8);
      // the last one is the final position
      const last = places[places.length - 1].m;
      svc.apply(room, { ...base, screens: [entry(CLIENT, 1, { found: undefined, quad: [[0, 0], [0.69, 0], [0.69, 1], [0, 1]] })] });
      vi.advanceTimersByTime(200);
      expect(ws.sent.filter((m) => m.t === 'place').pop().m).toEqual(last);
    } finally {
      vi.useRealTimers();
    }
  });
});

async function joinedFake() {
  stubFetch({ ok: true, version: '2', features: ['wall'] });
  const svc = make();
  const room = await svc.create();
  await vi.advanceTimersByTimeAsync(5);
  const ws = FakeWS.all[0];
  ws.recv({ t: 'joined', id: 's1' });
  ws.recv({ from: 's1', t: 'hello', name: 'Phone', client: CLIENT, w: 390, h: 844, dpr: 3 });
  await vi.advanceTimersByTimeAsync(5);
  return { svc, room, ws };
}

describe('WallService: screens pass the picture on', () => {
  const clientOf = (i: number) => `000000000000000${i.toString(16)}`;
  async function many(n: number, opts: { routing?: 'auto' | 'direct' | 'tree'; directMax?: number } = {}) {
    stubFetch({ ok: true, version: '2', features: ['wall'] });
    const svc = make();
    const room = await svc.create();
    await flush();
    const ws = FakeWS.all[0];
    ws.recv({ t: 'welcome', room, info: { title: '' }, expiresAt: 0, phones: [], kind: 'wall' });
    if (opts.routing || opts.directMax) svc.apply(room, { screens: [], aspect: 2, pw: 1000, ph: 500, mode: 'picture', ...opts });
    for (let i = 1; i <= n; i++) {
      ws.recv({ t: 'joined', id: `s${i}` });
      ws.recv({ from: `s${i}`, t: 'hello', name: 'Phone', client: clientOf(i), w: 390, h: 844, dpr: 3 });
    }
    await flush();
    return { svc, room, ws };
  }
  const trees = (ws: FakeWS) => {
    const last = new Map<string, { parent: string | null; children: string[] }>();
    for (const m of ws.sent) if (m.t === 'tree') last.set(m.to, { parent: m.parent, children: m.children });
    return last;
  };

  it('up to four screens: everything direct, no tree messages', async () => {
    const { ws } = await many(4);
    expect(trees(ws).size).toBe(0);
    expect(FakePC.all).toHaveLength(4);
  });

  it('a fifth screen is fed by another screen: tree messages, no offer from here for it', async () => {
    const { svc, room, ws } = await many(5);
    const t = trees(ws);
    const kid = [...t].find(([, v]) => v.parent !== null)!;
    expect(kid[0]).toBe('s5');
    expect(t.get(kid[1].parent!)!.children).toEqual(['s5']);
    expect(ws.sent.filter((m) => m.t === 'signal' && m.to === 's5')).toHaveLength(0);
    expect(FakePC.all).toHaveLength(4);
    expect(svc.room(room)!.screens.find((s) => s.id === 's5')!.via).toMatch(/^via .+ · \d+ ms$/);
    expect(svc.room(room)!.screens.find((s) => s.id === 's1')!.via).toBe('');
  });

  it('direct mode never passes on; the number fed directly is a setting', async () => {
    expect(trees((await many(8, { routing: 'direct' })).ws).size).toBe(0);
    FakeWS.all = []; FakePC.all = [];
    const t = trees((await many(4, { routing: 'tree', directMax: 2 })).ws);
    expect([...t.values()].filter((v) => v.parent === null && v.children.length >= 0).length).toBeGreaterThan(0);
    expect([...t.values()].filter((v) => v.parent !== null).length).toBe(2);
  });

  it('forwards peer signals only between a screen and its parent or child, and swaps the sender', async () => {
    const { ws } = await many(5);
    const parent = trees(ws).get('s5')!.parent!;
    const sig = { sdp: { type: 'offer', sdp: 'v=0' } };
    ws.recv({ from: parent, t: 'peer-signal', peer: 's5', data: sig });
    expect(ws.sent.filter((m) => m.t === 'peer-signal').pop()).toEqual({ t: 'peer-signal', to: 's5', peer: parent, data: sig });
    ws.recv({ from: 's5', t: 'peer-signal', peer: parent, data: { candidate: null } });
    expect(ws.sent.filter((m) => m.t === 'peer-signal').pop()).toMatchObject({ to: parent, peer: 's5' });
    const n = ws.sent.length;
    const other = ['s1', 's2', 's3', 's4'].find((x) => x !== parent)!;
    ws.recv({ from: other, t: 'peer-signal', peer: 's5', data: sig }); // not its parent
    ws.recv({ from: 's5', t: 'peer-signal', peer: 's99', data: sig });
    ws.recv({ from: 's5', t: 'peer-signal', peer: parent, data: { sdp: 5 } });
    expect(ws.sent.length).toBe(n);
  });

  it('shows what the screen reported about its link, and makes the wall wait for the slowest', async () => {
    const { svc, room, ws } = await many(5);
    const parent = trees(ws).get('s5')!.parent!;
    ws.recv({ from: 's5', t: 'link', rttMs: 160, lossPct: 1, fps: 30, delayMs: 80, lan: true });
    const v = svc.room(room)!.screens.find((s) => s.id === 's5')!;
    expect(v.link).toMatchObject({ rttMs: 160, route: 'wifi' });
    expect(v.rtc).toBe(true);
    // the child is the slowest (hop + forwarding); the others wait for it
    const delays = new Map(ws.sent.filter((m) => m.t === 'delay').map((m) => [m.to, m.ms]));
    expect(delays.get(parent)).toBeGreaterThan(0);
    expect(delays.has('s5')).toBe(false); // the slowest waits for nobody
  });

  it('a bad forwarded link moves the screen elsewhere after a while', async () => {
    vi.useFakeTimers();
    try {
      stubFetch({ ok: true, version: '2', features: ['wall'] });
      const svc = make();
      const room = await svc.create();
      await vi.advanceTimersByTimeAsync(5);
      const ws = FakeWS.all[0];
      ws.recv({ t: 'welcome', room, info: { title: '' }, expiresAt: 0, phones: [], kind: 'wall' });
      for (let i = 1; i <= 6; i++) {
        ws.recv({ t: 'joined', id: `s${i}` });
        ws.recv({ from: `s${i}`, t: 'hello', name: 'Phone', client: clientOf(i), w: 390, h: 844, dpr: 3 });
      }
      await vi.advanceTimersByTimeAsync(5);
      const before = trees(ws).get('s5')!.parent!;
      vi.advanceTimersByTime(25_000);
      ws.recv({ from: 's5', t: 'link', rttMs: 900, lossPct: 0, fps: 30, delayMs: 450, lan: false });
      expect(trees(ws).get('s5')!.parent).not.toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a screen that leaves hands its children to another parent at once', async () => {
    const { ws } = await many(5);
    const parent = trees(ws).get('s5')!.parent!;
    ws.recv({ t: 'left', id: parent });
    await flush();
    expect(trees(ws).get('s5')!.parent).not.toBe(parent);
  });
});

describe('WallService: touches', () => {
  const found = entry(CLIENT, 4, { found: undefined, quad: [[0.1, 0.2], [0.3, 0.2], [0.3, 0.8], [0.1, 0.8]] });
  const layout = { screens: [found], aspect: 2, pw: 1920, ph: 960, mode: 'picture' as const, fit: 'stretch' as const };
  const down = (x: number, y: number) => ({ t: 'touch', p: [{ id: 0, x, y, down: true }] });

  it('a finger that arrives through the relay is put on the wall (the page 0..1 turned back through its place) and read by the signal bridge', async () => {
    const { svc, room, ws } = await joined();
    svc.apply(room, layout);
    ws.recv({ from: 's1', ...down(0.5, 0.5) });
    expect(svc.touchSignal(room, 'live')).toBe(1);
    expect(svc.touchSignal(room, 'count')).toBe(1);
    expect(svc.touchSignal(room, 'x')).toBeCloseTo(0.2, 5);
    expect(svc.touchSignal(room, 'y')).toBeCloseTo(0.5, 5);
    expect(svc.touchSignal(room, 'screen.0')).toBe(1);
    expect(svc.touchSignal(room, 'fit')).toBe(1);
    ws.recv({ from: 's1', t: 'touch', p: [{ id: 0, x: 0.5, y: 0.5, down: false }] });
    expect(svc.touchSignal(room, 'count')).toBe(0);
  });

  it('a finger that arrives over the data channel counts the same, and the channel only counts for a screen that said hello', async () => {
    const { svc, room } = await joined();
    svc.apply(room, layout);
    await flush();
    const dc = FakePC.all[0].dcs[0];
    dc.onmessage?.({ data: JSON.stringify(down(0, 0)) });
    expect(svc.touchSignal(room, 'count')).toBe(1);
    expect(svc.touchSignal(room, 'x')).toBeCloseTo(0.1, 5);
    expect(svc.touchSignal(room, 'y')).toBeCloseTo(0.2, 5);
  });

  it('refuses what is not a valid touch (out of range, too many, wrong shape) and fingers from a screen that is not in the list', async () => {
    const { svc, room, ws } = await joined();
    svc.apply(room, layout);
    ws.recv({ from: 's1', ...down(1.5, 0.5) });
    ws.recv({ from: 's1', t: 'touch', p: 'nope' });
    ws.recv({ from: 's1', t: 'touch', p: Array.from({ length: 11 }, (_, i) => ({ id: i, x: 0.5, y: 0.5, down: true })) });
    ws.recv({ from: 's9', ...down(0.5, 0.5) });
    expect(svc.touchSignal(room, 'count')).toBe(0);
    svc.touch(room, CLIENT, [{ id: 0, x: 2, y: 0, down: true }]);
    expect(svc.touchSignal(room, 'count')).toBe(0);
  });

  it('wired windows report through touch(); a finger on a screen that leaves the room lifts; an unknown room answers 0', async () => {
    const { svc, room, ws } = await joined();
    svc.apply(room, layout);
    svc.touch(room, CLIENT, [{ id: 1, x: 0.5, y: 0.5, down: true }]);
    expect(svc.touchSignal(room, 'count')).toBe(1);
    ws.recv({ t: 'left', id: 's1' });
    expect(svc.touchSignal(room, 'count')).toBe(0);
    expect(svc.touchSignal('zzzzzzzzzz', 'live')).toBe(0);
    expect(svc.touchSignal('zzzzzzzzzz', 'count')).toBe(0);
  });
});
