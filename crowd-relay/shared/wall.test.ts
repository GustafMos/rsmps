import { describe, expect, it } from 'vitest';
import { CLOSE, MAX_SCREENS } from './protocol';
import { Room, type Peer } from './room';
import { MAX_PHOTO_BYTES, MAX_TOUCH_POINTS, PHOTO_CHUNK, PhotoAssembler, TOUCH_RELAY_BURST, TouchLimiter, WALL_COUNT, checkPlace, checkTouch, checkShow, checkSize, codeRectOnScreen, matrixCss, photoKind, photoMessages, wallCellWhite } from './wall';

class Fake implements Peer {
  got: any[] = [];
  closed: { code: number; reason: string } | null = null;
  send(t: string) { this.got.push(JSON.parse(t)); }
  close(code: number, reason: string) { this.closed = { code, reason }; }
  last() { return this.got[this.got.length - 1]; }
}
const KEY = 'a'.repeat(32);
const wall = () => new Room({ code: 'abcdefghjk', key: KEY, idleSince: 0, kind: 'wall' });
const cameras = () => new Room({ code: 'abcdefghjk', key: KEY, idleSince: 0 });
const op = (r: Room) => { const p = new Fake(); expect(r.openOperator(KEY, p, 0)).toBe(true); return p; };
const CLIENT = '0123456789abcdef';
const hello = (r: Room, p: Fake, over: Record<string, unknown> = {}) => r.message(p, JSON.stringify({ t: 'hello', name: 'Ann', client: CLIENT, w: 390, h: 844, dpr: 3, ...over }), 0);
const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

describe('wall rooms: roles and kinds', () => {
  it('a cameras room refuses a screen, a wall room refuses a phone', () => {
    const c = cameras();
    const s = new Fake();
    expect(c.openScreen(s, 0)).toBeNull();
    expect(s.closed?.code).toBe(CLOSE.badMessage);
    const w = wall();
    const p = new Fake();
    expect(w.openPhone(p, 0)).toBeNull();
    expect(p.closed?.code).toBe(CLOSE.badMessage);
  });
  it('rooms are cameras rooms unless made as wall rooms; the kind survives a restart and is told to the operator', () => {
    expect(cameras().kind).toBe('cameras');
    expect(cameras().state().kind).toBeUndefined(); // saved cameras rooms look exactly as before
    const w = wall();
    expect(new Room(w.state()).kind).toBe('wall');
    const o = op(w);
    expect(o.last().kind).toBe('wall');
    const c = cameras();
    expect(op(c).last().kind).toBeUndefined(); // the Crowd Cameras operator sees what it always saw
  });
  it('welcomes a screen, tells the operator, forwards a validated hello', () => {
    const r = wall();
    const o = op(r);
    const s = new Fake();
    const id = r.openScreen(s, 0)!;
    expect(id).toMatch(/^s\d+$/);
    expect(s.got[0]).toMatchObject({ t: 'welcome', id, operator: true });
    expect(o.last()).toEqual({ t: 'joined', id });
    hello(r, s);
    expect(o.last()).toEqual({ from: id, t: 'hello', name: 'Ann', client: CLIENT, w: 390, h: 844, dpr: 3 });
  });
  it('drops hellos with bad numbers or no client id', () => {
    const r = wall();
    const o = op(r);
    const s = new Fake();
    r.openScreen(s, 0);
    const n = o.got.length;
    for (const bad of [{ w: 0 }, { w: -5 }, { w: 1e9 }, { h: 'x' }, { dpr: 0 }, { dpr: NaN }, { client: 'nope' }, { name: 5 }]) hello(r, s, bad);
    expect(o.got.length).toBe(n);
  });
  it('limits screens to 48 and tells the 49th it is full', () => {
    const r = wall();
    for (let i = 0; i < MAX_SCREENS; i++) expect(r.openScreen(new Fake(), 0)).not.toBeNull();
    const extra = new Fake();
    expect(r.openScreen(extra, 0)).toBeNull();
    expect(extra.closed?.code).toBe(CLOSE.full);
  });
  it('relays show / place / camera from the operator to one screen only, validated', () => {
    const r = wall();
    const o = op(r);
    const a = new Fake(), b = new Fake();
    const ia = r.openScreen(a, 0)!;
    r.openScreen(b, 0);
    const send = (m: object) => r.message(o, JSON.stringify(m), 0);
    const na = a.got.length, nb = b.got.length;
    send({ t: 'show', to: ia, what: 'code', code: 7, n: 2 });
    send({ t: 'place', to: ia, m: IDENT, pw: 1920, ph: 1080 });
    send({ t: 'place', to: ia, m: null, pw: 1920, ph: 1080 });
    send({ t: 'camera', to: ia, on: true });
    expect(a.got.slice(na)).toEqual([
      { t: 'show', what: 'code', code: 7, n: 2 },
      { t: 'place', m: IDENT, pw: 1920, ph: 1080 },
      { t: 'place', m: null, pw: 1920, ph: 1080 },
      { t: 'camera', on: true },
    ]);
    expect(b.got.length).toBe(nb);
    // invalid ones are dropped
    const n2 = a.got.length;
    send({ t: 'show', to: ia, what: 'explode' });
    send({ t: 'show', to: ia, what: 'code', code: 99 });
    send({ t: 'show', to: ia, what: 'code', code: 1.5 });
    send({ t: 'place', to: ia, m: IDENT.slice(0, 15), pw: 10, ph: 10 });
    send({ t: 'place', to: ia, m: IDENT.map((x, i) => (i === 3 ? 1e12 : x)), pw: 10, ph: 10 });
    send({ t: 'place', to: ia, m: IDENT, pw: 0, ph: 10 });
    send({ t: 'camera', to: ia, on: 'yes' });
    expect(a.got.length).toBe(n2);
  });
  it('wall messages never reach a phone in a cameras room, and status never reaches a screen', () => {
    const c = cameras();
    const oc = op(c);
    const p = new Fake();
    const ip = c.openPhone(p, 0)!;
    const n = p.got.length;
    c.message(oc, JSON.stringify({ t: 'show', to: ip, what: 'picture' }), 0);
    c.message(oc, JSON.stringify({ t: 'camera', to: ip, on: true }), 0);
    c.message(oc, JSON.stringify({ t: 'place', to: ip, m: null, pw: 10, ph: 10 }), 0);
    expect(p.got.length).toBe(n);
    const r = wall();
    const o = op(r);
    const s = new Fake();
    const is = r.openScreen(s, 0)!;
    const ns = s.got.length;
    r.message(o, JSON.stringify({ t: 'status', to: is, status: 'live' }), 0);
    expect(s.got.length).toBe(ns);
  });
  it('a removed screen cannot rejoin with the same tab id', () => {
    const r = wall();
    const o = op(r);
    const s = new Fake();
    const id = r.openScreen(s, 0)!;
    hello(r, s);
    r.message(o, JSON.stringify({ t: 'kick', to: id }), 0);
    expect(s.closed?.code).toBe(CLOSE.kicked);
    const s2 = new Fake();
    r.openScreen(s2, 0);
    hello(r, s2);
    expect(s2.closed?.code).toBe(CLOSE.kicked);
  });
  it('forwards screen signals and bye, and a screen id comes back after a restart', () => {
    const r = wall();
    const o = op(r);
    const s = new Fake();
    const id = r.openScreen(s, 0)!;
    r.message(s, JSON.stringify({ t: 'signal', data: { candidate: null } }), 0);
    r.message(s, JSON.stringify({ t: 'signal', data: { nope: 1 } }), 0);
    r.message(s, JSON.stringify({ t: 'bye' }), 0);
    expect(o.got.slice(-2)).toEqual([{ from: id, t: 'signal', data: { candidate: null } }, { from: id, t: 'bye' }]);
    const r2 = new Room(r.state());
    const o2 = new Fake();
    r2.restoreOperator(o2);
    const s2 = new Fake();
    r2.restorePhone(id, s2, 'Ann', CLIENT);
    r2.message(o2, JSON.stringify({ t: 'show', to: id, what: 'blank' }), 0);
    expect(s2.last()).toEqual({ t: 'show', what: 'blank' });
  });
});

describe('wall validators', () => {
  it('checkSize / checkShow / checkPlace / matrixCss', () => {
    expect(checkSize(390.4, 844, 2.999)).toEqual({ w: 390, h: 844, dpr: 3 });
    expect(checkSize(Infinity, 1, 1)).toBeNull();
    expect(checkShow({ what: 'picture' })).toEqual({ what: 'picture' });
    expect(checkShow({ what: 'code', code: WALL_COUNT })).toBeNull();
    expect(checkPlace({ m: IDENT, pw: 5, ph: 5 })).toEqual({ m: IDENT, pw: 5, ph: 5 });
    expect(checkPlace({ m: [...IDENT.slice(1), NaN], pw: 5, ph: 5 })).toBeNull();
    expect(matrixCss([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 0, 1])).toBe('matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,5,6,0,1)');
    expect(matrixCss([NaN, ...IDENT.slice(1)])).toMatch(/^matrix3d\(0,/);
  });
  it('the code sits in the middle at 70 percent of the short side', () => {
    expect(codeRectOnScreen(400, 800)).toEqual({ x: 60, y: 260, size: 280 });
    expect(wallCellWhite(0, 0, 0)).toBe(false);
  });
});

describe('photo over the data channel', () => {
  const jpeg = (n: number) => { const b = new Uint8Array(n); b.set([0xff, 0xd8, 0xff, 0xe0]); for (let i = 4; i < n; i++) b[i] = i % 251; return b; };
  it('detects JPEG and PNG by magic bytes only', () => {
    expect(photoKind(jpeg(10))).toBe('jpeg');
    expect(photoKind(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('png');
    expect(photoKind(Uint8Array.from([0x47, 0x49, 0x46, 0x38]))).toBeNull();
    expect(photoKind(new Uint8Array(0))).toBeNull();
  });
  it('chunks and reassembles a photo', () => {
    const src = jpeg(PHOTO_CHUNK * 2 + 123);
    const msgs = photoMessages(src);
    expect(msgs.length).toBe(4);
    const a = new PhotoAssembler();
    let done = null;
    for (const m of msgs) done = a.push(m as never) ?? done;
    expect(done?.kind).toBe('jpeg');
    expect(Array.from(done!.bytes)).toEqual(Array.from(src));
  });
  it('refuses too big, wrong type, overflow and data without a header', () => {
    expect(() => photoMessages(new Uint8Array(MAX_PHOTO_BYTES + 1))).toThrow();
    const a = new PhotoAssembler();
    expect(a.push(JSON.stringify({ t: 'photo', size: MAX_PHOTO_BYTES + 1 }))).toBeNull();
    expect(a.error).toMatch(/header/);
    expect(a.push(jpeg(10))).toBeNull();
    expect(a.error).toMatch(/without a header/);
    a.push(JSON.stringify({ t: 'photo', size: 100 }));
    a.push(Uint8Array.from([1, 2, 3, 4]));
    expect(a.error).toMatch(/JPEG or PNG/);
    a.push(JSON.stringify({ t: 'photo', size: 10 }));
    a.push(jpeg(20));
    expect(a.error).toMatch(/does not fit/);
    // a photo that starts right works after errors
    a.push(JSON.stringify({ t: 'photo', size: 10 }));
    expect(a.push(jpeg(10))?.kind).toBe('jpeg');
  });
});

describe('touch validation', () => {
  it('accepts up to ten fingers inside the page', () => {
    const p = Array.from({ length: MAX_TOUCH_POINTS }, (_, i) => ({ id: i, x: i / 10, y: 1 - i / 10, down: i % 2 === 0 }));
    expect(checkTouch({ p })).toEqual(p);
    expect(checkTouch({ p: [{ id: 0, x: 0, y: 1, down: false, extra: 'ignored' }] })).toEqual([{ id: 0, x: 0, y: 1, down: false }]);
  });
  it('refuses anything out of bounds, not finite, twice, or too many', () => {
    expect(checkTouch({})).toBeNull();
    expect(checkTouch({ p: 'x' })).toBeNull();
    expect(checkTouch({ p: [{ id: 0, x: -0.01, y: 0, down: true }] })).toBeNull();
    expect(checkTouch({ p: [{ id: 0, x: 0, y: Infinity, down: true }] })).toBeNull();
    expect(checkTouch({ p: [{ id: 0.5, x: 0, y: 0, down: true }] })).toBeNull();
    expect(checkTouch({ p: [null] })).toBeNull();
    expect(checkTouch({ p: Array.from({ length: MAX_TOUCH_POINTS + 1 }, (_, i) => ({ id: i % 10, x: 0, y: 0, down: true })) })).toBeNull();
  });
});

describe('TouchLimiter', () => {
  it('lets a burst through, then refills with time, and never refuses a lift', () => {
    const l = new TouchLimiter();
    let ok = 0;
    for (let i = 0; i < 100; i++) if (l.allow(0, false)) ok++;
    expect(ok).toBe(TOUCH_RELAY_BURST);
    expect(l.allow(0, true)).toBe(true);
    expect(l.allow(1000, false)).toBe(true); // a second later there is room again
  });
});
