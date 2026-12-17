import { describe, expect, it, vi, afterEach } from 'vitest';
import { CrowdService } from './crowd';
import type { BuiltInRelay } from './builtin-relay';
import { autoIndex, chooseRelay, parseRelayAddress, relayHint, drawnIds, eligible, gridCells, joinUrl, liveUnion, resolveAlias, roomsToClose, lookOf, normalizeRelay, pictureSize, placePicture, summaryLine, type CrowdLook, type CrowdPhoneInfo } from './crowd-compose';

const look = (o: Partial<CrowdLook> = {}): CrowdLook => ({ show: 'grid', pick: '', every: 5, fit: 'fill', max: 9, ...o });
const ph = (id: string, status: CrowdPhoneInfo['status'], connected = true): CrowdPhoneInfo => ({ id, status, connected });

describe('which phones are drawn', () => {
  const phones = [ph('a', 'waiting'), ph('b', 'approved'), ph('c', 'live'), ph('d', 'approved', false), ph('e', 'approved')];
  it('never draws a waiting phone, nor one without a picture', () => {
    expect(eligible(phones).map((p) => p.id)).toEqual(['b', 'c', 'e']);
    for (const show of ['one', 'grid', 'auto'] as const) for (let t = 0; t < 30; t += 1) expect(drawnIds(look({ show, pick: 'a' }), phones, t)).not.toContain('a');
  });
  it('qr draws no phone', () => expect(drawnIds(look({ show: 'qr' }), phones, 0)).toEqual([]));
  it('one: the picked phone, else the newest', () => {
    expect(drawnIds(look({ show: 'one', pick: 'b' }), phones, 0)).toEqual(['b']);
    expect(drawnIds(look({ show: 'one', pick: 'a' }), phones, 0)).toEqual(['e']); // waiting: not allowed
    expect(drawnIds(look({ show: 'one', pick: '' }), phones, 0)).toEqual(['e']);
  });
  it('one with nobody falls back to the QR code (empty list)', () => expect(drawnIds(look({ show: 'one' }), [ph('a', 'waiting')], 0)).toEqual([]));
  it('grid: all let-in phones, at most max', () => {
    expect(drawnIds(look({ show: 'grid' }), phones, 0)).toEqual(['b', 'c', 'e']);
    expect(drawnIds(look({ show: 'grid', max: 2 }), phones, 0)).toEqual(['b', 'c']);
  });
  it('auto: one phone at a time, switching every N seconds', () => {
    const l = look({ show: 'auto', every: 4 });
    expect(drawnIds(l, phones, 0)).toEqual(['b']);
    expect(drawnIds(l, phones, 3.9)).toEqual(['b']);
    expect(drawnIds(l, phones, 4)).toEqual(['c']);
    expect(drawnIds(l, phones, 8)).toEqual(['e']);
    expect(drawnIds(l, phones, 12)).toEqual(['b']);
  });
  it('autoIndex', () => {
    expect(autoIndex(0, 5, 2)).toBe(-1);
    expect(autoIndex(3, 5, 2)).toBe(2);
  });
});

describe('grid layout', () => {
  it('one cell fills the canvas', () => expect(gridCells(1, 1280, 720)).toEqual([{ x: 0, y: 0, w: 1280, h: 720 }]));
  it('4 phones make 2 x 2', () => {
    const c = gridCells(4, 1280, 720);
    expect(c).toHaveLength(4);
    expect(c.map((r) => [r.x, r.y])).toEqual([[0, 0], [640, 0], [0, 360], [640, 360]]);
  });
  it('9 phones make 3 x 3, cells never overlap and stay inside', () => {
    const c = gridCells(9, 1280, 720);
    expect(c[0].w).toBeCloseTo(1280 / 3);
    for (const r of c) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(1280.0001);
      expect(r.y + r.h).toBeLessThanOrEqual(720.0001);
    }
  });
  it('a short last row is centred', () => {
    const c = gridCells(5, 1200, 600); // 3 + 2
    expect(c).toHaveLength(5);
    expect(c[3].x).toBeGreaterThan(0);
    expect(c[3].y).toBe(c[4].y);
  });
  it('a tall canvas stacks phones', () => {
    const c = gridCells(2, 400, 1200);
    expect(c[0].x).toBe(c[1].x);
  });
  it('nothing for no phones', () => expect(gridCells(0, 100, 100)).toEqual([]));
});

describe('placing a picture in a cell', () => {
  const cell = { x: 0, y: 0, w: 160, h: 90 };
  it('fill crops a tall phone picture to the cell shape', () => {
    const p = placePicture(720, 1280, cell, 'fill');
    expect(p.sw / p.sh).toBeCloseTo(160 / 90);
    expect([p.dx, p.dy, p.dw, p.dh]).toEqual([0, 0, 160, 90]);
  });
  it('fit keeps the whole picture with bars', () => {
    const p = placePicture(720, 1280, cell, 'fit');
    expect([p.sx, p.sy, p.sw, p.sh]).toEqual([0, 0, 720, 1280]);
    expect(p.dh).toBe(90);
    expect(p.dw / p.dh).toBeCloseTo(720 / 1280);
    expect(p.dx).toBeGreaterThan(0);
  });
});

describe('picture size and look', () => {
  it('16:9 and capped', () => {
    expect(pictureSize(0)).toEqual({ width: 1280, height: 720 });
    expect(pictureSize(640)).toEqual({ width: 640, height: 360 });
  });
  it('look reads params with defaults', () => {
    expect(lookOf({})).toEqual({ show: 'qr', pick: '', every: 5, fit: 'fill', max: 9 });
    expect(lookOf({ show: 'grid', every: 0, maxShown: 99, fit: 'fit' })).toMatchObject({ show: 'grid', every: 1, max: 60, fit: 'fit' });
  });
});

describe('relay choice', () => {
  const base = { param: '', origin: 'http://localhost:5173', originHasRelay: false };
  it('the node address wins', () => expect(chooseRelay({ ...base, param: 'relay.example.com/', originHasRelay: true })).toEqual({ base: 'https://relay.example.com', from: 'node' }));
  it('then this page, only when it answers /api/health', () => {
    expect(chooseRelay({ ...base, originHasRelay: true })).toEqual({ base: 'http://localhost:5173', from: 'page' });
    expect(chooseRelay(base)).toBeNull(); // there is no shared relay
  });
  it('urls', () => {
    expect(normalizeRelay('  ')).toBe('');
    expect(joinUrl('https://x.dev/', 'abc')).toBe('https://x.dev/j/abc');
  });
});

describe('relay address typed by a person', () => {
  it('keeps just the site part', () => {
    expect(parseRelayAddress(' https://rsmps-crowd.me.workers.dev/api/health ')).toEqual({ ok: true, base: 'https://rsmps-crowd.me.workers.dev' });
    expect(parseRelayAddress('rsmps-crowd.me.workers.dev/')).toEqual({ ok: true, base: 'https://rsmps-crowd.me.workers.dev' });
  });
  it('explains what is wrong', () => {
    expect(parseRelayAddress('')).toMatchObject({ ok: false, why: expect.stringMatching(/Paste/) });
    expect(parseRelayAddress('http://rsmps-crowd.me.workers.dev')).toMatchObject({ ok: false, why: expect.stringMatching(/https/) });
    expect(parseRelayAddress('two words')).toMatchObject({ ok: false });
    expect(parseRelayAddress('nodots')).toMatchObject({ ok: false });
  });
  it('allows plain http on the home network', () => expect(parseRelayAddress('http://192.168.1.5:8787')).toEqual({ ok: true, base: 'http://192.168.1.5:8787' }));
});

describe('what a node without a room waits for', () => {
  const o = { remembered: '', origin: 'http://localhost:5173', standIn: null as boolean | null };
  it('asks for the one-time setup only when nothing can make a room', () => {
    expect(relayHint({ ...o, param: '' })).toBe('making');
    expect(relayHint({ ...o, param: '', standIn: true })).toBe('making');
    expect(relayHint({ ...o, param: '', standIn: false })).toBe('setup');
    expect(relayHint({ ...o, param: '', standIn: false, remembered: 'https://a.workers.dev' })).toBe('make');
  });
  it('makes a room by itself only at the remembered address or this page', () => {
    expect(relayHint({ ...o, param: 'a.workers.dev/', remembered: 'https://a.workers.dev' })).toBe('making');
    expect(relayHint({ ...o, param: 'http://localhost:5173' })).toBe('making');
    expect(relayHint({ ...o, param: 'https://stranger.example', remembered: 'https://a.workers.dev' })).toBe('make');
  });
});

describe('summary line', () => {
  const z = { room: 'r', waiting: 0, approved: 0, live: 0 };
  it('says what is going on', () => {
    expect(summaryLine(z)).toBe('No phones yet: show the QR code');
    expect(summaryLine({ ...z, waiting: 3, live: 2 })).toBe('3 phones waiting for you, 2 on screen');
    expect(summaryLine({ ...z, waiting: 1, approved: 2 })).toBe('1 phone waiting for you, 2 let in');
    expect(summaryLine({ ...z, room: '', norelay: true })).toMatch(/Needs your relay/);
  });
});

describe('live phones across several drawers', () => {
  it('is the union of the drawers that drew lately', () => {
    const d = [{ at: 1000, ids: ['b', 'a'] }, { at: 1500, ids: ['c'] }, { at: 100, ids: ['old'] }];
    expect(liveUnion(d, 2200)).toEqual(['a', 'b', 'c']);
    expect(liveUnion(d, 4000)).toEqual([]); // nothing drew for over 2 s: nobody is on screen
    expect(liveUnion([], 0)).toEqual([]);
  });
});

describe('a phone that came back', () => {
  it('follows the links, and does not hang on a loop', () => {
    expect(resolveAlias(new Map([['p1', 'p4'], ['p4', 'p7']]), 'p1')).toBe('p7');
    expect(resolveAlias(new Map(), 'p1')).toBe('p1');
    expect(resolveAlias(new Map([['a', 'b'], ['b', 'a']]), 'a')).toMatch(/^[ab]$/);
  });
});

describe('closing rooms that no node uses', () => {
  it('waits for the grace, keeps a room whose node came back', () => {
    const since = new Map<string, number>();
    const owned = ['r1', 'r2'];
    expect(roomsToClose(owned, new Set(['r1']), since, 0, 10_000)).toEqual([]); // r2 unreferenced since 0
    expect(roomsToClose(owned, new Set(['r1']), since, 9_999, 10_000)).toEqual([]);
    expect(roomsToClose(owned, new Set(['r1', 'r2']), since, 9_999, 10_000)).toEqual([]); // Undo: back
    expect(roomsToClose(owned, new Set(['r1']), since, 12_000, 10_000)).toEqual([]); // the clock started again
    expect(roomsToClose(owned, new Set(['r1']), since, 22_000, 10_000)).toEqual(['r2']);
  });
});

describe('TURN status of a relay', () => {
  afterEach(() => vi.unstubAllGlobals());
  const base = 'https://rsmps-crowd.me.workers.dev';
  const mockHealth = (body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => body })));
  it('on, off and unknown (old relay without the field)', async () => {
    for (const [body, want] of [[{ ok: true, turn: true }, 'on'], [{ ok: true, turn: false }, 'off'], [{ ok: true }, 'unknown']] as const) {
      mockHealth(body);
      const c = new CrowdService();
      expect(c.turnStatus(base)).toBe('unknown');
      await c.checkTurn(base);
      expect(c.turnStatus(base)).toBe(want);
    }
  });
  it('asks once per relay, and again when told to', async () => {
    mockHealth({ ok: true, turn: false });
    const c = new CrowdService();
    await c.checkTurn(base);
    await c.checkTurn(base);
    expect(fetch).toHaveBeenCalledTimes(1);
    mockHealth({ ok: true, turn: true });
    await c.checkTurn(base, true);
    expect(c.turnStatus(base)).toBe('on');
  });
});

describe('the desktop app built-in relay', () => {
  const o = { remembered: '', origin: '', standIn: null as boolean | null };
  const fake = (running = true): BuiltInRelay => ({
    ensure: async () => ({ base: 'https://127.0.0.1:47831', publicBase: 'https://192.168.1.20:47831' }),
    owns: (b) => b === 'https://127.0.0.1:47831',
    publicOf: (b) => (b === 'https://127.0.0.1:47831' ? 'https://192.168.1.20:47831' : b),
    running: () => running,
  });
  it('chooseRelay: the node address and this page still win, then the built-in relay', () => {
    const b = { param: '', origin: '', originHasRelay: false, builtIn: 'https://127.0.0.1:47831' };
    expect(chooseRelay(b)).toEqual({ base: 'https://127.0.0.1:47831', from: 'builtin' });
    expect(chooseRelay({ ...b, param: 'a.workers.dev' })).toEqual({ base: 'https://a.workers.dev', from: 'node' });
    expect(chooseRelay({ ...b, origin: 'http://localhost:5173', originHasRelay: true })).toEqual({ base: 'http://localhost:5173', from: 'page' });
  });
  it('relayHint: no setup in the desktop app unless the person has their own relay', () => {
    expect(relayHint({ ...o, param: '', standIn: false, builtIn: true })).toBe('making');
    expect(relayHint({ ...o, param: '', standIn: false, builtIn: false })).toBe('setup');
    expect(relayHint({ ...o, param: '', standIn: false, builtIn: true, remembered: 'https://a.workers.dev' })).toBe('make'); // the remembered Cloudflare relay wins
    expect(relayHint({ ...o, param: 'https://stranger.example', builtIn: true })).toBe('make');
  });
  it('a node with no address uses it; a remembered relay or a typed address does not', async () => {
    const c = new CrowdService(fake());
    expect(c.usesBuiltIn('')).toBe(true);
    expect(c.usesBuiltIn('a.workers.dev')).toBe(false);
    expect((await c.pickRelay(''))?.base).toBe('https://127.0.0.1:47831');
    expect((await c.pickRelay('a.workers.dev'))?.from).toBe('node');
    expect(new CrowdService().usesBuiltIn('')).toBe(false); // the web version
  });
  it('the join link uses the Wi-Fi address, rooms of a stopped relay are gone', () => {
    const c = new CrowdService(fake());
    expect(c.publicRelay('https://127.0.0.1:47831')).toBe('https://192.168.1.20:47831');
    expect(c.publicRelay('https://a.workers.dev')).toBe('https://a.workers.dev');
    expect(c.builtInGone('https://127.0.0.1:47831')).toBe(false);
    expect(new CrowdService(fake(false)).builtInGone('https://127.0.0.1:47831')).toBe(true);
    expect(new CrowdService(fake(false)).builtInGone('https://a.workers.dev')).toBe(false);
  });
});
