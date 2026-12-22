import { describe, expect, it } from 'vitest';
import { CLOSE, RATE_BURST, KEY_HEX_LEN, MAX_NAME, MAX_PHONES, ROOM_ALPHABET, ROOM_IDLE_MS, ROOM_LEN, isKey, isRoomCode } from './protocol';
import { Room, validSignal, newKey, newRoomCode, safeEqual, type Peer } from './room';

class Fake implements Peer {
  got: any[] = [];
  closed: { code: number; reason: string } | null = null;
  send(t: string) {
    this.got.push(JSON.parse(t));
  }
  close(code: number, reason: string) {
    this.closed = { code, reason };
  }
  last() {
    return this.got[this.got.length - 1];
  }
}

const mk = () => new Room({ code: 'abcdefghjk', key: 'a'.repeat(32), idleSince: 0 });
const op = (r: Room) => {
  const p = new Fake();
  expect(r.openOperator('a'.repeat(32), p, 0)).toBe(true);
  return p;
};
const hello = (r: Room, p: Fake, name = 'Ann') => r.message(p, JSON.stringify({ t: 'hello', name, camera: 'user' }), 0);

describe('random helpers', () => {
  const rnd = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) % 256);
  it('makes valid codes and keys', () => {
    expect(isRoomCode(newRoomCode(rnd))).toBe(true);
    expect(newRoomCode(rnd)).toHaveLength(ROOM_LEN);
    expect(isKey(newKey(rnd))).toBe(true);
    expect(newKey(rnd)).toHaveLength(KEY_HEX_LEN);
  });
  it('skips biased bytes and keeps asking', () => {
    const calls: number[] = [];
    const code = newRoomCode((n) => {
      calls.push(n);
      return new Uint8Array(n).fill(calls.length === 1 ? 255 : 0);
    });
    expect(code).toBe(ROOM_ALPHABET[0].repeat(ROOM_LEN));
    expect(calls.length).toBe(2);
  });
  it('safeEqual', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('Room', () => {
  it('refuses a wrong operator key', () => {
    const r = mk();
    const p = new Fake();
    expect(r.openOperator('b'.repeat(32), p, 0)).toBe(false);
    expect(p.closed?.code).toBe(CLOSE.badKey);
  });

  it('welcomes the operator with phones and their names, and tells phones', () => {
    const r = mk();
    const ph = new Fake();
    const id = r.openPhone(ph, 0)!;
    expect(id).toBe('p1');
    expect(ph.got[0]).toEqual({ t: 'welcome', id: 'p1', room: { title: '' }, operator: false });
    hello(r, ph, 'Ann');
    const o = op(r);
    expect(o.got[0]).toMatchObject({ t: 'welcome', room: 'abcdefghjk', phones: [{ id: 'p1', name: 'Ann' }] });
    expect(ph.last()).toEqual({ t: 'operator', present: true });
    r.disconnect(o, 5);
    expect(ph.last()).toEqual({ t: 'operator', present: false });
  });

  it('assigns ids, announces joins and leaves', () => {
    const r = mk();
    const o = op(r);
    const a = new Fake();
    const b = new Fake();
    expect(r.openPhone(a, 0)).toBe('p1');
    expect(r.openPhone(b, 0)).toBe('p2');
    expect(o.last()).toEqual({ t: 'joined', id: 'p2' });
    r.disconnect(a, 0);
    expect(o.last()).toEqual({ t: 'left', id: 'p1' });
  });

  it('enforces MAX_PHONES', () => {
    const r = mk();
    for (let i = 0; i < MAX_PHONES; i++) expect(r.openPhone(new Fake(), 0)).not.toBeNull();
    const extra = new Fake();
    expect(r.openPhone(extra, 0)).toBeNull();
    expect(extra.closed?.code).toBe(CLOSE.full);
  });

  it('forwards phone messages to the operator with from, and cuts names', () => {
    const r = mk();
    const o = op(r);
    const ph = new Fake();
    r.openPhone(ph, 0);
    hello(r, ph, 'x'.repeat(100));
    expect(o.last()).toEqual({ from: 'p1', t: 'hello', name: 'x'.repeat(MAX_NAME), camera: 'user' });
    r.message(ph, JSON.stringify({ t: 'signal', data: { sdp: { type: 'offer', sdp: 'v=0' } } }), 0);
    expect(o.last()).toMatchObject({ from: 'p1', t: 'signal' });
    r.message(ph, JSON.stringify({ t: 'bye' }), 0);
    expect(o.last()).toEqual({ from: 'p1', t: 'bye' });
  });

  it('drops bad phone messages; only non-JSON closes the socket', () => {
    const r = mk();
    const o = op(r);
    const ph = new Fake();
    r.openPhone(ph, 0);
    const n = o.got.length;
    r.message(ph, JSON.stringify({ t: 'status', to: 'p1', status: 'live' }), 0); // operator-only
    r.message(ph, JSON.stringify({ t: 'hello', name: 5, camera: 'user' }), 0);
    r.message(ph, JSON.stringify({ t: 'hello', name: 'a', camera: 'rear' }), 0);
    r.message(ph, JSON.stringify({ t: 'signal', data: 'x' }), 0);
    r.message(ph, JSON.stringify([1]), 0);
    expect(o.got.length).toBe(n);
    expect(ph.closed).toBeNull();
    r.message(ph, 'not json', 0);
    expect(ph.closed?.code).toBe(CLOSE.badMessage);
  });

  it('sends operator messages to the one phone only', () => {
    const r = mk();
    const o = op(r);
    const a = new Fake();
    const b = new Fake();
    r.openPhone(a, 0);
    r.openPhone(b, 0);
    const nb = b.got.length;
    r.message(o, JSON.stringify({ t: 'status', to: 'p1', status: 'approved' }), 0);
    expect(a.last()).toEqual({ t: 'status', status: 'approved' });
    r.message(o, JSON.stringify({ t: 'signal', to: 'p1', data: { candidate: null } }), 0);
    expect(a.last()).toEqual({ t: 'signal', data: { candidate: null } });
    r.message(o, JSON.stringify({ t: 'status', to: 'p1', status: 'bogus' }), 0);
    r.message(o, JSON.stringify({ t: 'status', to: 'p9', status: 'live' }), 0);
    expect(b.got.length).toBe(nb);
    expect(a.got.length).toBe(3);
  });

  it('ignores operator messages from a phone', () => {
    const r = mk();
    const o = op(r);
    const a = new Fake();
    r.openPhone(a, 0);
    r.message(a, JSON.stringify({ t: 'close' }), 0);
    expect(r.closed).toBe(false);
    expect(o.closed).toBeNull();
  });

  it('kick closes that phone and its id is not reused', () => {
    const r = mk();
    const o = op(r);
    const a = new Fake();
    r.openPhone(a, 0);
    r.message(o, JSON.stringify({ t: 'kick', to: 'p1' }), 0);
    expect(a.closed?.code).toBe(CLOSE.kicked);
    expect(o.last()).toEqual({ t: 'left', id: 'p1' });
    const n = o.got.length;
    r.message(a, JSON.stringify({ t: 'bye' }), 0);
    r.disconnect(a, 0);
    expect(o.got.length).toBe(n);
    expect(r.openPhone(new Fake(), 0)).toBe('p2');
  });

  it('room updates info and broadcasts', () => {
    const r = mk();
    const o = op(r);
    const a = new Fake();
    r.openPhone(a, 0);
    r.message(o, JSON.stringify({ t: 'room', info: { title: 'Live!' } }), 0);
    expect(r.info.title).toBe('Live!');
    expect(a.last()).toEqual({ t: 'room', room: { title: 'Live!' } });
  });

  it('close ends the room for everyone', () => {
    const r = mk();
    const o = op(r);
    const a = new Fake();
    r.openPhone(a, 0);
    r.message(o, JSON.stringify({ t: 'close' }), 0);
    expect(a.closed?.code).toBe(CLOSE.roomClosed);
    expect(o.closed?.code).toBe(CLOSE.roomClosed);
    expect(r.expired(0)).toBe(true);
    const late = new Fake();
    expect(r.openPhone(late, 0)).toBeNull();
    expect(late.closed?.code).toBe(CLOSE.unknownRoom);
  });

  it('a second operator replaces the first', () => {
    const r = mk();
    const o1 = op(r);
    const o2 = op(r);
    expect(o1.closed).not.toBeNull();
    r.disconnect(o1, 1); // the old socket's close event must not count
    expect(r.hasOperator()).toBe(true);
    expect(o2.closed).toBeNull();
  });

  it('expires only without an operator after ROOM_IDLE_MS', () => {
    const r = mk();
    expect(r.expired(ROOM_IDLE_MS)).toBe(false);
    expect(r.expired(ROOM_IDLE_MS + 1)).toBe(true);
    const o = op(r);
    expect(r.expired(10 * ROOM_IDLE_MS)).toBe(false);
    r.disconnect(o, 1000);
    expect(r.expired(1000 + ROOM_IDLE_MS)).toBe(false);
    expect(r.expired(1001 + ROOM_IDLE_MS)).toBe(true);
  });

  it('can be rebuilt from saved state', () => {
    const r = mk();
    r.message(op(r), JSON.stringify({ t: 'room', info: { title: 'T' } }), 0);
    r.openPhone(new Fake(), 0);
    const r2 = new Room(r.state());
    const ph = new Fake();
    r2.restorePhone('p1', ph, 'Ann');
    expect(r2.openPhone(new Fake(), 0)).toBe('p2');
    expect(r2.info.title).toBe('T');
    const o = op(r2);
    expect(o.got[0].phones[0]).toEqual({ id: 'p1', name: 'Ann' });
  });
});

describe('operator key as the first message', () => {
  const key = 'a'.repeat(32);
  it('opens after {t:auth, key}, and not before', () => {
    const r = mk();
    const o = new Fake();
    r.awaitOperator(o);
    expect(r.hasOperator()).toBe(false);
    r.message(o, JSON.stringify({ t: 'auth', key }), 0);
    expect(r.hasOperator()).toBe(true);
    expect(o.got[0].t).toBe('welcome');
  });
  it('a wrong key, another first message or a late socket is closed', () => {
    const r = mk();
    const a = new Fake();
    r.awaitOperator(a);
    r.message(a, JSON.stringify({ t: 'auth', key: 'b'.repeat(32) }), 0);
    expect(a.closed?.code).toBe(CLOSE.badKey);
    const b = new Fake();
    r.awaitOperator(b);
    r.message(b, JSON.stringify({ t: 'close' }), 0);
    expect(b.closed?.code).toBe(CLOSE.badKey);
    expect(r.closed).toBe(false);
    const c = new Fake();
    r.awaitOperator(c);
    r.authTimeout(c);
    expect(c.closed?.code).toBe(CLOSE.badKey);
  });
  it('authTimeout leaves an authenticated operator alone', () => {
    const r = mk();
    const o = new Fake();
    r.awaitOperator(o);
    r.message(o, JSON.stringify({ t: 'auth', key }), 0);
    r.authTimeout(o);
    expect(o.closed).toBeNull();
  });
});

describe('signal validation', () => {
  it('accepts offers, answers and candidates, refuses the rest', () => {
    expect(validSignal({ sdp: { type: 'offer', sdp: 'v=0' } })).toBe(true);
    expect(validSignal({ candidate: null })).toBe(true);
    expect(validSignal({ candidate: { candidate: 'x' } })).toBe(true);
    expect(validSignal({ sdp: 'x' })).toBe(false);
    expect(validSignal({ sdp: { type: 1, sdp: 'v' } })).toBe(false);
    expect(validSignal({ candidate: 'x' })).toBe(false);
    expect(validSignal({})).toBe(false);
    expect(validSignal(null)).toBe(false);
  });
  it('the relay does not pass a bad signal on', () => {
    const r = mk();
    const o = op(r);
    const p = new Fake();
    const id = r.openPhone(p, 0)!;
    o.got.length = 0;
    r.message(p, JSON.stringify({ t: 'signal', data: { sdp: 'nope' } }), 0);
    r.message(p, JSON.stringify({ t: 'signal', data: { candidate: 5 } }), 0);
    expect(o.got).toEqual([]);
    r.message(p, JSON.stringify({ t: 'signal', data: { candidate: null } }), 0);
    expect(o.got).toEqual([{ from: id, t: 'signal', data: { candidate: null } }]);
  });
});

describe('rate limit', () => {
  it('drops messages over the burst, refills over time, closes a flood', () => {
    const r = mk();
    const o = op(r);
    const p = new Fake();
    r.openPhone(p, 0);
    o.got.length = 0;
    for (let i = 0; i < RATE_BURST + 10; i++) r.message(p, JSON.stringify({ t: 'bye' }), 0);
    expect(o.got).toHaveLength(RATE_BURST);
    expect(p.closed).toBeNull();
    r.message(p, JSON.stringify({ t: 'bye' }), 1000); // a second later: 50 more tokens
    expect(o.got).toHaveLength(RATE_BURST + 1);
    for (let i = 0; i < 1000; i++) r.message(p, JSON.stringify({ t: 'bye' }), 1000);
    expect(p.closed?.code).toBe(CLOSE.badMessage);
  });
});

describe('client ids', () => {
  const cid = '0123456789abcdef';
  const helloC = (r: Room, p: Fake, client?: string) => r.message(p, JSON.stringify({ t: 'hello', name: 'Ann', camera: 'user', client }), 0);
  it('forwards a valid client id and drops an invalid one', () => {
    const r = mk();
    const o = op(r);
    const p = new Fake();
    const id = r.openPhone(p, 0)!;
    helloC(r, p, 'zz');
    expect(o.last()).toEqual({ from: id, t: 'hello', name: 'Ann', camera: 'user' });
    helloC(r, p, cid);
    expect(o.last()).toMatchObject({ client: cid });
  });
  it('a removed client is refused again, also after the room is rebuilt', () => {
    const r = mk();
    const o = op(r);
    const p = new Fake();
    const id = r.openPhone(p, 0)!;
    helloC(r, p, cid);
    r.message(o, JSON.stringify({ t: 'kick', to: id }), 0);
    expect(p.closed?.code).toBe(CLOSE.kicked);
    for (const room of [r, new Room(r.state())]) {
      const o2 = room === r ? o : op(room);
      const q = new Fake();
      room.openPhone(q, 0);
      o2.got.length = 0;
      helloC(room, q, cid);
      expect(q.closed?.code).toBe(CLOSE.kicked);
      expect(o2.got.some((m) => m.t === 'hello')).toBe(false);
    }
  });
});

describe('route messages (delay manager)', () => {
  it('passes route operator -> one phone or screen, and route-result back, validated', () => {
    const r = mk();
    const o = op(r);
    const ph = new Fake();
    const id = r.openPhone(ph, 0)!;
    hello(r, ph);
    r.message(o, JSON.stringify({ t: 'route', to: id, want: 'turn' }), 0);
    expect(ph.last()).toEqual({ t: 'route', want: 'turn' });
    r.message(o, JSON.stringify({ t: 'route', to: id, want: 'direct' }), 0);
    expect(ph.last()).toEqual({ t: 'route', want: 'direct' });
    const n = ph.got.length;
    r.message(o, JSON.stringify({ t: 'route', to: id, want: 'bogus' }), 0);
    r.message(o, JSON.stringify({ t: 'route', to: 'nobody', want: 'turn' }), 0);
    expect(ph.got.length).toBe(n);
    r.message(ph, JSON.stringify({ t: 'route-result', turn: false }), 0);
    expect(o.last()).toEqual({ from: id, t: 'route-result', turn: false });
    const m = o.got.length;
    r.message(ph, JSON.stringify({ t: 'route-result', turn: 'yes' }), 0);
    expect(o.got.length).toBe(m);
  });
  it('works for screens in wall rooms too', () => {
    const r = new Room({ code: 'abcdefghjk', key: 'a'.repeat(32), idleSince: 0, kind: 'wall' });
    const o = op(r);
    const s = new Fake();
    const id = r.openScreen(s, 0)!;
    r.message(o, JSON.stringify({ t: 'route', to: id, want: 'turn' }), 0);
    expect(s.last()).toEqual({ t: 'route', want: 'turn' });
    r.message(s, JSON.stringify({ t: 'route-result', turn: true }), 0);
    expect(o.last()).toEqual({ from: id, t: 'route-result', turn: true });
  });
});

describe('wall tree messages', () => {
  const wall = () => {
    const r = new Room({ code: 'abcdefghjk', key: 'a'.repeat(32), idleSince: 0, kind: 'wall' });
    const o = op(r);
    const a = new Fake();
    const b = new Fake();
    const ia = r.openScreen(a, 0)!;
    const ib = r.openScreen(b, 0)!;
    return { r, o, a, b, ia, ib };
  };
  it('passes tree and delay operator -> screen, validated', () => {
    const { r, o, a, ia, ib } = wall();
    r.message(o, JSON.stringify({ t: 'tree', to: ia, parent: null, children: [ib] }), 0);
    expect(a.last()).toEqual({ t: 'tree', parent: null, children: [ib] });
    const n = a.got.length;
    r.message(o, JSON.stringify({ t: 'tree', to: ia, parent: null, children: ['s1', 's2', 's3'] }), 0);
    r.message(o, JSON.stringify({ t: 'tree', to: ia, parent: 5, children: [] }), 0);
    r.message(o, JSON.stringify({ t: 'tree', to: ia, parent: null, children: ['x', 'x'] }), 0);
    expect(a.got.length).toBe(n);
    r.message(o, JSON.stringify({ t: 'delay', to: ia, ms: 120.4 }), 0);
    expect(a.last()).toEqual({ t: 'delay', ms: 120 });
    const m = a.got.length;
    r.message(o, JSON.stringify({ t: 'delay', to: ia, ms: 5000 }), 0);
    r.message(o, JSON.stringify({ t: 'delay', to: ia, ms: 'x' }), 0);
    expect(a.got.length).toBe(m);
  });
  it('passes peer-signal both ways, only to screens, and swaps `peer` to the sender', () => {
    const { r, o, a, b, ia, ib } = wall();
    const sig = { sdp: { type: 'offer', sdp: 'v=0' } };
    r.message(a, JSON.stringify({ t: 'peer-signal', peer: ib, data: sig }), 0);
    expect(o.last()).toEqual({ from: ia, t: 'peer-signal', peer: ib, data: sig });
    r.message(o, JSON.stringify({ t: 'peer-signal', to: ib, peer: ia, data: sig }), 0);
    expect(b.last()).toEqual({ t: 'peer-signal', peer: ia, data: sig });
    const n = b.got.length;
    r.message(o, JSON.stringify({ t: 'peer-signal', to: ib, peer: 'nobody', data: sig }), 0);
    r.message(o, JSON.stringify({ t: 'peer-signal', to: ib, peer: ia, data: { sdp: 1 } }), 0);
    expect(b.got.length).toBe(n);
    const m = o.got.length;
    r.message(a, JSON.stringify({ t: 'peer-signal', peer: '../x', data: sig }), 0);
    r.message(a, JSON.stringify({ t: 'peer-signal', peer: ib, data: { bad: 1 } }), 0);
    expect(o.got.length).toBe(m);
  });
  it('passes link screen -> operator, bounded', () => {
    const { r, o, a, ia } = wall();
    r.message(a, JSON.stringify({ t: 'link', rttMs: 40.2, lossPct: 1.5, fps: 29, delayMs: 60, lan: true }), 0);
    expect(o.last()).toEqual({ from: ia, t: 'link', rttMs: 40, lossPct: 1.5, fps: 29, delayMs: 60, lan: true });
    r.message(a, JSON.stringify({ t: 'link', rttMs: null, lossPct: 0, fps: 0, delayMs: 0 }), 0);
    expect(o.last()).toMatchObject({ rttMs: null });
    const n = o.got.length;
    r.message(a, JSON.stringify({ t: 'link', rttMs: 1, lossPct: 500, fps: 1, delayMs: 1 }), 0);
    r.message(a, JSON.stringify({ t: 'link', rttMs: 'a', lossPct: 1, fps: 1, delayMs: 1 }), 0);
    expect(o.got.length).toBe(n);
  });
});

describe('wall touch messages', () => {
  const CLIENT = '0123456789abcdef';
  const wall = (hello = true) => {
    const r = new Room({ code: 'abcdefghjk', key: 'a'.repeat(32), idleSince: 0, kind: 'wall' });
    const o = op(r);
    const a = new Fake();
    const ia = r.openScreen(a, 0)!;
    if (hello) r.message(a, JSON.stringify({ t: 'hello', name: 'Ann', client: CLIENT, w: 390, h: 844, dpr: 3 }), 0);
    o.got.length = 0;
    return { r, o, a, ia };
  };
  const touch = (p: unknown) => JSON.stringify({ t: 'touch', p });
  it('passes touch screen -> operator with the sender added, validated', () => {
    const { r, o, a, ia } = wall();
    r.message(a, touch([{ id: 0, x: 0.25, y: 0.5, down: true }, { id: 3, x: 1, y: 0, down: true }]), 0);
    expect(o.last()).toEqual({ from: ia, t: 'touch', p: [{ id: 0, x: 0.25, y: 0.5, down: true }, { id: 3, x: 1, y: 0, down: true }] });
    const n = o.got.length;
    for (const bad of [
      [{ id: 0, x: 1.5, y: 0, down: true }],
      [{ id: 0, x: 'a', y: 0, down: true }],
      [{ id: 0, x: NaN, y: 0, down: true }],
      [{ id: 10, x: 0, y: 0, down: true }],
      [{ id: 0, x: 0, y: 0, down: 1 }],
      [{ id: 0, x: 0, y: 0, down: true }, { id: 0, x: 0, y: 0, down: true }],
      Array.from({ length: 11 }, (_, i) => ({ id: i, x: 0, y: 0, down: true })),
      [],
      'x',
    ]) r.message(a, touch(bad), 0);
    expect(o.got.length).toBe(n);
  });
  it('ignores touch from a screen that has not said hello, and from phones in a camera room', () => {
    const { r, o, a } = wall(false);
    r.message(a, touch([{ id: 0, x: 0, y: 0, down: true }]), 0);
    expect(o.got.length).toBe(0);
    const c = new Room({ code: 'abcdefghjk', key: 'a'.repeat(32), idleSince: 0 });
    const oc = op(c);
    const p = new Fake();
    c.openPhone(p, 0);
    hello(c, p);
    oc.got.length = 0;
    c.message(p, touch([{ id: 0, x: 0, y: 0, down: true }]), 0);
    expect(oc.got.length).toBe(0);
  });
  it('rate-limits moves per screen but always lets a lift through', () => {
    const { r, o, a } = wall();
    const move = touch([{ id: 0, x: 0.5, y: 0.5, down: true }]);
    for (let i = 0; i < 100; i++) r.message(a, move, 0); // 100 in one instant: only the burst passes
    const passed = o.got.filter((m) => m.t === 'touch').length;
    expect(passed).toBeLessThan(30);
    expect(passed).toBeGreaterThan(0);
    const n = o.got.length;
    r.message(a, touch([{ id: 0, x: 0.5, y: 0.5, down: false }]), 0);
    expect(o.got.length).toBe(n + 1);
    expect(o.last().p[0].down).toBe(false);
  });
});
