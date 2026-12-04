import { describe, expect, it } from 'vitest';
import { CLOSE, KEY_HEX_LEN, MAX_NAME, MAX_PHONES, ROOM_ALPHABET, ROOM_IDLE_MS, ROOM_LEN, isKey, isRoomCode } from './protocol';
import { Room, newKey, newRoomCode, safeEqual, type Peer } from './room';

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
